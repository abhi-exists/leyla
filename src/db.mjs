import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

try {
  dns.setDefaultResultOrder?.('ipv4first');
} catch {
  // ignore if unsupported
}

const { Pool } = pg;

function toPgParams(sql) {
  let index = 0;
  let inSingle = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingle) {
      index++;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT,
    salt TEXT,
    auth_provider TEXT NOT NULL DEFAULT 'local',
    theme_preference TEXT NOT NULL DEFAULT 'auto',
    consent_at TEXT,
    consent_version TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip_hash TEXT,
    user_agent TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS journal_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    mood TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mood_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entry_date TEXT NOT NULL,
    score INTEGER NOT NULL,
    label TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, entry_date)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    meta TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS breathing_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pattern TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    cycles INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS safety_plans (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    warning_signs TEXT NOT NULL DEFAULT '',
    coping_strategies TEXT NOT NULL DEFAULT '',
    trusted_contacts TEXT NOT NULL DEFAULT '',
    safe_environment TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS consent_log (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consent_version TEXT NOT NULL,
    accepted INTEGER NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_journal_user ON journal_entries(user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mood_user ON mood_entries(user_id, entry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_breathing_user ON breathing_sessions(user_id, created_at)`
];

function ensureSqliteColumns(sqliteDb) {
  const migrations = [
    ['users', 'display_name', "ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''"],
    ['users', 'auth_provider', "ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local'"],
    ['users', 'theme_preference', "ALTER TABLE users ADD COLUMN theme_preference TEXT NOT NULL DEFAULT 'auto'"],
    ['journal_entries', 'title', "ALTER TABLE journal_entries ADD COLUMN title TEXT NOT NULL DEFAULT ''"],
    ['mood_entries', 'note', "ALTER TABLE mood_entries ADD COLUMN note TEXT NOT NULL DEFAULT ''"],
    ['mood_entries', 'tags', "ALTER TABLE mood_entries ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'"],
    ['mood_entries', 'updated_at', "ALTER TABLE mood_entries ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"]
  ];
  for (const [table, col, alterSql] of migrations) {
    const cols = sqliteDb.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === col)) {
      sqliteDb.exec(alterSql);
    }
  }
}

function decodeSafe(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

function sanitizePostgresUrl(rawUrl, stripSslMode) {
  let s = String(rawUrl || '').trim();
  if (/^DATABASE_URL\s*=/i.test(s)) {
    s = s.slice(s.indexOf('=') + 1).trim();
  }
  if (/^psql\s+/i.test(s)) {
    const m = s.match(/postgres(?:ql)?:\/\/[^\s'"]+/i);
    if (m) s = m[0];
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  if (!s) return s;
  try {
    const parsed = new URL(s);
    if (stripSslMode) parsed.searchParams.delete('sslmode');
    return parsed.toString();
  } catch {
    const schemeIdx = s.indexOf('://');
    if (schemeIdx > 0) {
      const scheme = s.slice(0, schemeIdx);
      const rest = s.slice(schemeIdx + 3);
      const slashIdx = rest.indexOf('/');
      const authority = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
      const pathAndQuery = slashIdx >= 0 ? rest.slice(slashIdx) : '';
      const atIdx = authority.lastIndexOf('@');
      if (atIdx > 0) {
        const creds = authority.slice(0, atIdx);
        const hostPort = authority.slice(atIdx + 1);
        const colonIdx = creds.indexOf(':');
        const user = colonIdx >= 0 ? creds.slice(0, colonIdx) : creds;
        const pass = colonIdx >= 0 ? creds.slice(colonIdx + 1) : '';
        const encodedCreds =
          colonIdx >= 0
            ? `${encodeURIComponent(decodeSafe(user))}:${encodeURIComponent(decodeSafe(pass))}`
            : encodeURIComponent(decodeSafe(user));
        const rebuilt = `${scheme}://${encodedCreds}@${hostPort}${pathAndQuery}`;
        try {
          const parsed = new URL(rebuilt);
          if (stripSslMode) parsed.searchParams.delete('sslmode');
          return parsed.toString();
        } catch {
          return rebuilt;
        }
      }
    }
    return s;
  }
}

export async function createDatabase({ databaseUrl, dataDir, dbPath }) {
  let postgresError = null;
  if (databaseUrl) {
    let pool = null;
    try {
      const isLocal = /localhost|127\.0\.0\.1/i.test(databaseUrl);
      const useSsl =
        process.env.DATABASE_SSL === 'false'
          ? false
          : process.env.DATABASE_SSL === 'true' || !isLocal
            ? { rejectUnauthorized: false }
            : false;

      const defaultMax = process.env.VERCEL ? 3 : 10;
      const cleanDatabaseUrl = sanitizePostgresUrl(databaseUrl, !!useSsl);
      pool = new Pool({
        connectionString: cleanDatabaseUrl,
        ssl: useSsl,
        max: Number(process.env.PG_POOL_MAX || defaultMax),
        idleTimeoutMillis: 20_000,
        connectionTimeoutMillis: 10_000
      });

      let initPromise = null;
      const adapter = {
        mode: 'postgres',
        postgresErrorCode: null,
        async init() {
          if (initPromise) return initPromise;
          initPromise = (async () => {
            const client = await pool.connect();
            try {
              const migrationSql = [
                ...SCHEMA_STATEMENTS,
                `ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT ''`,
                `ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'local'`,
                `ALTER TABLE users ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'auto'`,
                `ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`,
                `ALTER TABLE users ALTER COLUMN salt DROP NOT NULL`,
                `ALTER TABLE users ALTER COLUMN consent_at DROP NOT NULL`,
                `ALTER TABLE users ALTER COLUMN consent_version DROP NOT NULL`,
                `ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''`,
                `ALTER TABLE mood_entries ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT ''`,
                `ALTER TABLE mood_entries ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '[]'`,
                `ALTER TABLE mood_entries ADD COLUMN IF NOT EXISTS updated_at TEXT NOT NULL DEFAULT ''`
              ].join(';\n');
              await client.query(migrationSql);
            } finally {
              client.release();
            }
          })();
          return initPromise;
        },
        async get(sql, ...params) {
          const { rows } = await pool.query(toPgParams(sql), params);
          return rows[0] || null;
        },
        async all(sql, ...params) {
          const { rows } = await pool.query(toPgParams(sql), params);
          return rows;
        },
        async run(sql, ...params) {
          const res = await pool.query(toPgParams(sql), params);
          return { changes: res.rowCount || 0 };
        },
        async ping() {
          await pool.query('SELECT 1');
          return true;
        },
        async close() {
          await pool.end();
        }
      };
      await adapter.init();
      return adapter;
    } catch (err) {
      postgresError = err;
      if (pool) await pool.end().catch(() => {});
      if (!process.env.VERCEL) throw err;
      console.error('Postgres unavailable on Vercel, falling back to /tmp SQLite:', err?.code || err?.message);
    }
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });

  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const stmt of SCHEMA_STATEMENTS) {
    sqlite.exec(stmt);
  }
  ensureSqliteColumns(sqlite);

  return {
    mode: 'sqlite',
    postgresErrorCode: postgresError?.code || null,
    async init() {},
    async get(sql, ...params) {
      return sqlite.prepare(sql).get(...params) || null;
    },
    async all(sql, ...params) {
      return sqlite.prepare(sql).all(...params);
    },
    async run(sql, ...params) {
      const info = sqlite.prepare(sql).run(...params);
      return { changes: Number(info.changes || 0) };
    },
    async ping() {
      sqlite.prepare('SELECT 1').get();
      return true;
    },
    async close() {
      sqlite.close();
    }
  };
}
