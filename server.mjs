import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './src/db.mjs';
import { generateCompanionReply, getAiProvider } from './src/companion.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}
loadEnvFile();

const IS_SERVERLESS = !!process.env.VERCEL;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || (IS_SERVERLESS ? '/tmp/leyla-data' : path.join(__dirname, 'data'));
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'leyla.db');
const DATABASE_URL = process.env.DATABASE_URL || '';
const SESSION_DAYS = Math.max(1, Number(process.env.SESSION_DAYS || 30));
const RETENTION_DAYS = Math.max(7, Number(process.env.RETENTION_DAYS || 90));
const APP_NAME = 'Leyla';
const CONSENT_VERSION = 'v2-2026-12-17';
const IS_PROD = process.env.NODE_ENV === 'production';
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'privacy@leyla.care';
const APP_URL = process.env.APP_URL || '';

const RAW_SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_URL = RAW_SUPABASE_URL.replace(/\/(rest|auth|storage|functions)\/v1$/i, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_ENABLED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const GOOGLE_AUTH_ENABLED = false;

let dbInstance = null;
let dbPromise = null;
async function getDb() {
  if (dbInstance) return dbInstance;
  if (!dbPromise) {
    dbPromise = createDatabase({
      databaseUrl: DATABASE_URL,
      dataDir: DATA_DIR,
      dbPath: DB_PATH
    })
      .then((adapter) => {
        dbInstance = adapter;
        return adapter;
      })
      .catch((err) => {
        dbPromise = null;
        throw err;
      });
  }
  return dbPromise;
}

const db = {
  get mode() {
    return dbInstance ? dbInstance.mode : DATABASE_URL ? 'postgres' : 'sqlite';
  },
  get postgresErrorCode() {
    return dbInstance?.postgresErrorCode || null;
  },
  async get(sql, ...params) {
    return (await getDb()).get(sql, ...params);
  },
  async all(sql, ...params) {
    return (await getDb()).all(sql, ...params);
  },
  async run(sql, ...params) {
    return (await getDb()).run(sql, ...params);
  },
  async ping() {
    return (await getDb()).ping();
  },
  async close() {
    if (dbInstance) {
      await dbInstance.close();
      dbInstance = null;
      dbPromise = null;
    }
  }
};

const nowISO = () => new Date().toISOString();
const uid = (prefix = 'id') => `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function securityHeaders() {
  const connectExtra = SUPABASE_URL ? ` ${SUPABASE_URL} wss://${new URL(SUPABASE_URL).host}` : '';
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy':
      `default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'self'; connect-src 'self'${connectExtra}; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
  };
  if (IS_PROD) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...securityHeaders(),
    ...extraHeaders
  });
  res.end(body);
}

function text(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    ...securityHeaders()
  });
  res.end(body);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(/;\s*/)) {
    if (!part) continue;
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    try {
      out[decodeURIComponent(part.slice(0, idx))] = decodeURIComponent(part.slice(idx + 1));
    } catch {
      // ignore malformed cookie pair
    }
  }
  return out;
}

function shouldUseSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (!IS_PROD) return false;
  const host = String(req.headers.host || '').toLowerCase();
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if ((host.startsWith('localhost:') || host.startsWith('127.0.0.1:')) && proto !== 'https') {
    return false;
  }
  return true;
}

function setCookie(res, req, name, value, opts = {}) {
  const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path || '/'}`);
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${opts.sameSite || 'Lax'}`);
  if (opts.secure ?? shouldUseSecureCookie(req)) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.expires) parts.push(`Expires=${opts.expires.toUTCString()}`);
  const existing = res.getHeader('Set-Cookie');
  const v = parts.join('; ');
  if (!existing) res.setHeader('Set-Cookie', v);
  else if (Array.isArray(existing)) res.setHeader('Set-Cookie', [...existing, v]);
  else res.setHeader('Set-Cookie', [existing, v]);
}

function clearCookie(res, req, name) {
  setCookie(res, req, name, '', { maxAge: 0, expires: new Date(0) });
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const out = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (out.length !== expected.length) return false;
  return crypto.timingSafeEqual(out, expected);
}

function getClientIp(req) {
  if (process.env.TRUST_PROXY === 'true' || IS_PROD || IS_SERVERLESS) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return String(req.socket?.remoteAddress || 'unknown');
}

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.DATABASE_URL ||
  process.env.SUPABASE_ANON_KEY ||
  crypto.createHash('sha256').update(__dirname).digest('hex');

function signUserToken(user, expiresDate) {
  const payload = {
    id: user.id,
    email: user.email,
    display_name: user.display_name || '',
    theme_preference: user.theme_preference || 'auto',
    consent_at: user.consent_at || nowISO(),
    consent_version: user.consent_version || CONSENT_VERSION,
    created_at: user.created_at || nowISO(),
    exp: expiresDate.getTime()
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyUserToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.id || !payload?.email || Number(payload.exp || 0) < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

async function createSession(userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const ip = getClientIp(req);
  await db.run(
    'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, ip_hash, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    uid('ses'),
    userId,
    tokenHash,
    created.toISOString(),
    expires.toISOString(),
    ip ? sha256(ip) : null,
    String(req.headers['user-agent'] || '').slice(0, 300)
  );
  return { token, expires };
}

/* Supabase Auth token verification + 30s cache */
const tokenCache = new Map();
let customSupabaseVerifier = null;
export function setSupabaseVerifier(fn) {
  customSupabaseVerifier = fn;
}

async function verifySupabaseToken(token) {
  if (!token) return null;
  const cacheKey = sha256(token);
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) {
    return cached.user;
  }

  let sbUser = null;
  if (customSupabaseVerifier) {
    sbUser = await customSupabaseVerifier(token);
  } else if (SUPABASE_ENABLED) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`
      }
    });
    if (res.ok) {
      sbUser = await res.json();
    }
  }

  if (!sbUser || !sbUser.id || !sbUser.email) {
    tokenCache.delete(cacheKey);
    return null;
  }

  if (tokenCache.size > 1000) tokenCache.clear();
  tokenCache.set(cacheKey, { user: sbUser, exp: Date.now() + 30_000 });
  return sbUser;
}

async function ensureSupabaseUserRow(sbUser) {
  const email = String(sbUser.email || '').toLowerCase().trim();
  let user = await db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', sbUser.id);
  if (!user && email) {
    user = await db.get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', email);
  }

  const meta = sbUser.user_metadata || {};
  const metaName = sanitizeText(meta.display_name || meta.full_name || meta.name || '', 60);
  const fallbackName = email.split('@')[0] || 'Friend';
  const t = nowISO();

  if (!user) {
    const consentAt = t;
    const provider = sbUser.app_metadata?.provider || 'supabase';
    await db.run(
      `INSERT INTO users (id, email, display_name, password_hash, salt, auth_provider, theme_preference, consent_at, consent_version, created_at, updated_at)
       VALUES (?, ?, ?, NULL, NULL, ?, 'auto', ?, ?, ?, ?)`,
      sbUser.id,
      email,
      metaName || fallbackName,
      provider,
      consentAt,
      CONSENT_VERSION,
      t,
      t
    );
    await db.run(
      'INSERT INTO consent_log (id, user_id, consent_version, accepted, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      uid('cns'),
      sbUser.id,
      CONSENT_VERSION,
      1,
      JSON.stringify({ source: `supabase:${provider}` }),
      t
    );
    user = await db.get('SELECT * FROM users WHERE id = ?', sbUser.id);
  } else if (!user.consent_at) {
    await db.run('UPDATE users SET consent_at = ?, consent_version = ?, updated_at = ? WHERE id = ?', t, CONSENT_VERSION, t, user.id);
    user.consent_at = t;
    user.consent_version = CONSENT_VERSION;
  }
  return user;
}

async function deleteSupabaseAuthUser(userId) {
  if (!SUPABASE_ENABLED || !SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`
      }
    });
  } catch (err) {
    console.error('Supabase admin user delete error:', err);
  }
}

async function getAuth(req) {
  const authHeader = String(req.headers.authorization || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (bearerToken && (SUPABASE_ENABLED || customSupabaseVerifier)) {
    const sbUser = await verifySupabaseToken(bearerToken);
    if (!sbUser) return null;
    const user = await ensureSupabaseUserRow(sbUser);
    return user ? { user, sessionId: null, provider: 'supabase', token: bearerToken } : null;
  }

  const cookies = parseCookies(req);
  const token = cookies.leyla_session;
  if (!token) return null;
  const tokenHash = sha256(token);
  const row = await db.get(
    `SELECT s.id AS session_id, s.expires_at, u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND u.deleted_at IS NULL`,
    tokenHash
  );
  if (!row) {
    if (IS_SERVERLESS && db.mode === 'sqlite' && cookies.leyla_user_token) {
      const tokenUser = verifyUserToken(cookies.leyla_user_token);
      if (tokenUser) {
        const t = nowISO();
        await db.run(
          `INSERT INTO users (id, email, display_name, password_hash, salt, auth_provider, theme_preference, consent_at, consent_version, created_at, updated_at)
           VALUES (?, ?, ?, NULL, NULL, 'local', ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          tokenUser.id,
          tokenUser.email,
          tokenUser.display_name || '',
          tokenUser.theme_preference || 'auto',
          tokenUser.consent_at || t,
          tokenUser.consent_version || CONSENT_VERSION,
          tokenUser.created_at || t,
          t
        );
        const restored = await db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', tokenUser.id);
        if (restored) return { user: restored, sessionId: null, provider: 'local' };
      }
    }
    return null;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.run('DELETE FROM sessions WHERE id = ?', row.session_id);
    return null;
  }
  return { user: row, sessionId: row.session_id, provider: 'local' };
}

async function requireAuth(req, res) {
  const auth = await getAuth(req);
  if (!auth) {
    json(res, 401, { error: 'unauthorized', message: 'Please sign in to continue.' });
    return null;
  }
  return auth;
}

function requireConsent(auth, res) {
  if (!auth.user.consent_at) {
    json(res, 403, { error: 'consent_required', message: 'Privacy consent is required.' });
    return false;
  }
  return true;
}

let lastCleanupAt = 0;
async function cleanup() {
  try {
    lastCleanupAt = Date.now();
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await db.run('DELETE FROM sessions WHERE expires_at < ?', nowISO());
    await db.run('DELETE FROM chat_messages WHERE created_at < ?', cutoff);
    await db.run('DELETE FROM journal_entries WHERE created_at < ?', cutoff);
    await db.run('DELETE FROM mood_entries WHERE created_at < ?', cutoff);
    await db.run('DELETE FROM breathing_sessions WHERE created_at < ?', cutoff);
  } catch (err) {
    console.error('Cleanup error:', err);
  }
}

let cleanupTimer = null;
if (!IS_SERVERLESS) {
  cleanupTimer = setInterval(cleanup, 6 * 60 * 60 * 1000);
  cleanupTimer.unref();
  cleanup();
}

async function readBody(req, limit = 1024 * 64) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (!req.body) return {};
      try {
        return JSON.parse(req.body);
      } catch {
        throw Object.assign(new Error('Invalid JSON'), { status: 400 });
      }
    }
    if (typeof req.body === 'object' && req.body !== null) return req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

function validEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+$/.test(email) && email.length <= 254;
}

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8 && pw.length <= 128;
}

function sanitizeText(s, max = 2000) {
  return String(s || '').replace(/\u0000/g, '').trim().slice(0, max);
}

function safeParse(s, fallback = null) {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

function getUserPublic(user) {
  const fallbackName = (user.email || '').split('@')[0] || 'Friend';
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name || fallbackName,
    authProvider: user.auth_provider || 'local',
    themePreference: user.theme_preference || 'auto',
    consentAt: user.consent_at,
    consentVersion: user.consent_version,
    createdAt: user.created_at
  };
}

function verifyOrigin(req) {
  const method = req.method || 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.host === host) return true;
    if (APP_URL) {
      const parsedApp = new URL(APP_URL);
      if (parsedOrigin.origin === parsedApp.origin) return true;
    }
    return false;
  } catch {
    return false;
  }
}

const hits = new Map();
function rateLimit(ip, pathname) {
  const now = Date.now();
  const isAuth = pathname.startsWith('/api/auth/login') || pathname.startsWith('/api/auth/signup');
  const windowMs = isAuth ? 15 * 60_000 : 60_000;
  const max = isAuth ? 25 : 180;
  const bucket = isAuth ? 'auth' : pathname.split('/').slice(0, 3).join('/');
  const key = `${ip}:${bucket}`;
  const entry = hits.get(key) || { count: 0, reset: now + windowMs };
  if (now > entry.reset) {
    entry.count = 0;
    entry.reset = now + windowMs;
  }
  entry.count++;
  hits.set(key, entry);
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (v.reset < now) hits.delete(k);
    }
  }
  if (entry.count > max) {
    throw Object.assign(new Error('Too many requests. Please wait a moment and try again.'), { status: 429 });
  }
}

function computeStreak(moodDates = [], journalDates = []) {
  const activeDates = new Set([...moodDates, ...journalDates].filter(Boolean));
  if (!activeDates.size) return 0;

  const today = new Date();
  const toIsoDate = (d) => d.toISOString().slice(0, 10);
  const cursor = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  if (!activeDates.has(toIsoDate(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!activeDates.has(toIsoDate(cursor))) return 0;
  }

  let streak = 0;
  while (activeDates.has(toIsoDate(cursor))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

const MOOD_LABELS = ['Terrible', 'Sad', 'Okay', 'Good', 'Great'];

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const ip = getClientIp(req);
  rateLimit(ip, url.pathname);

  if (IS_SERVERLESS && Date.now() - lastCleanupAt > 60 * 60_000) {
    cleanup().catch(() => {});
  }

  if (!verifyOrigin(req)) {
    return json(res, 403, { error: 'forbidden_origin', message: 'Cross-origin request blocked.' });
  }

  if (method === 'GET' && url.pathname === '/api/health') {
    try {
      await db.ping();
      return json(res, 200, {
        ok: true,
        service: APP_NAME,
        db: db.mode,
        postgresFallback: Boolean(db.postgresErrorCode),
        postgresErrorCode: db.postgresErrorCode || undefined,
        auth: 'local',
        ai: getAiProvider(),
        uptimeSeconds: Math.round(process.uptime()),
        time: nowISO()
      });
    } catch (err) {
      console.error('Health check DB error:', err);
      return json(res, 503, {
        ok: false,
        service: APP_NAME,
        db: db.mode,
        auth: 'local',
        error: 'database_unavailable',
        errorCode: err?.code || undefined,
        message: IS_PROD ? 'Database connection failed.' : err.message,
        time: nowISO()
      });
    }
  }

  if (method === 'GET' && url.pathname === '/api/config') {
    return json(res, 200, {
      ok: true,
      appName: APP_NAME,
      consentVersion: CONSENT_VERSION,
      retentionDays: RETENTION_DAYS,
      contactEmail: CONTACT_EMAIL,
      aiProvider: getAiProvider(),
      authMode: 'local',
      directAuthEnabled: true,
      supabaseUrl: null,
      supabaseAnonKey: null,
      googleAuthEnabled: GOOGLE_AUTH_ENABLED
    });
  }

  if (method === 'POST' && url.pathname === '/api/auth/signup') {
    const body = await readBody(req);
    const email = String(body.email || '').toLowerCase().trim();
    const password = String(body.password || '');
    const displayName = sanitizeText(body.displayName || '', 60) || email.split('@')[0] || 'Friend';
    const consent = !!body.consent;

    if (!validEmail(email)) {
      return json(res, 400, { error: 'invalid_email', message: 'Please enter a valid email address.' });
    }
    if (!validPassword(password)) {
      return json(res, 400, { error: 'invalid_password', message: 'Password must be 8-128 characters.' });
    }
    if (!consent) {
      return json(res, 400, { error: 'consent_required', message: 'Please accept the privacy consent to create your account.' });
    }

    const existing = await db.get('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL', email);
    if (existing) {
      return json(res, 409, { error: 'email_exists', message: 'An account with this email already exists. Please sign in.' });
    }

    const { salt, hash } = hashPassword(password);
    const id = uid('usr');
    const t = nowISO();
    await db.run(
      `INSERT INTO users (id, email, display_name, password_hash, salt, auth_provider, theme_preference, consent_at, consent_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'local', 'auto', ?, ?, ?, ?)`,
      id,
      email,
      displayName,
      hash,
      salt,
      t,
      CONSENT_VERSION,
      t,
      t
    );
    await db.run(
      'INSERT INTO consent_log (id, user_id, consent_version, accepted, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      uid('cns'),
      id,
      CONSENT_VERSION,
      1,
      JSON.stringify({ source: 'signup' }),
      t
    );

    const sess = await createSession(id, req);
    const user = await db.get('SELECT * FROM users WHERE id = ?', id);
    setCookie(res, req, 'leyla_session', sess.token, {
      httpOnly: true,
      sameSite: 'Lax',
      expires: sess.expires,
      path: '/'
    });
    if (IS_SERVERLESS && db.mode === 'sqlite' && user) {
      setCookie(res, req, 'leyla_user_token', signUserToken(user, sess.expires), {
        httpOnly: true,
        sameSite: 'Lax',
        expires: sess.expires,
        path: '/'
      });
    }
    return json(res, 201, { ok: true, user: getUserPublic(user) });
  }

  if (method === 'POST' && url.pathname === '/api/auth/login') {
    const body = await readBody(req);
    const email = String(body.email || '').toLowerCase().trim();
    const password = String(body.password || '');
    if (!validEmail(email) || !password) {
      return json(res, 400, { error: 'invalid_input', message: 'Enter your email and password.' });
    }
    const user = await db.get('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL', email);
    if (!user || !user.password_hash || !user.salt || !verifyPassword(password, user.salt, user.password_hash)) {
      return json(res, 401, { error: 'invalid_credentials', message: 'Incorrect email or password.' });
    }
    const sess = await createSession(user.id, req);
    setCookie(res, req, 'leyla_session', sess.token, {
      httpOnly: true,
      sameSite: 'Lax',
      expires: sess.expires,
      path: '/'
    });
    if (IS_SERVERLESS && db.mode === 'sqlite') {
      setCookie(res, req, 'leyla_user_token', signUserToken(user, sess.expires), {
        httpOnly: true,
        sameSite: 'Lax',
        expires: sess.expires,
        path: '/'
      });
    }
    await db.run('UPDATE users SET updated_at = ? WHERE id = ?', nowISO(), user.id);
    return json(res, 200, { ok: true, user: getUserPublic(user) });
  }

  if (method === 'POST' && url.pathname === '/api/auth/logout') {
    const auth = await getAuth(req);
    if (auth && auth.sessionId) await db.run('DELETE FROM sessions WHERE id = ?', auth.sessionId);
    clearCookie(res, req, 'leyla_session');
    clearCookie(res, req, 'leyla_user_token');
    return json(res, 200, { ok: true });
  }

  if (method === 'POST' && url.pathname === '/api/auth/logout-all') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    await db.run('DELETE FROM sessions WHERE user_id = ?', auth.user.id);
    clearCookie(res, req, 'leyla_session');
    clearCookie(res, req, 'leyla_user_token');
    return json(res, 200, { ok: true });
  }

  if (method === 'POST' && url.pathname === '/api/auth/change-password') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (auth.provider === 'supabase') {
      return json(res, 400, { error: 'managed_by_supabase', message: 'Password updates are handled directly through Supabase Auth.' });
    }
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (!verifyPassword(currentPassword, auth.user.salt, auth.user.password_hash)) {
      return json(res, 401, { error: 'invalid_password', message: 'Current password is incorrect.' });
    }
    if (!validPassword(newPassword)) {
      return json(res, 400, { error: 'invalid_new_password', message: 'New password must be 8-128 characters.' });
    }
    const { salt, hash } = hashPassword(newPassword);
    await db.run('UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?', hash, salt, nowISO(), auth.user.id);
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', auth.user.id, auth.sessionId);
    return json(res, 200, { ok: true });
  }

  if (url.pathname === '/api/me') {
    if (method === 'GET') {
      const auth = await getAuth(req);
      if (!auth) return json(res, 200, { ok: true, user: null });
      return json(res, 200, { ok: true, user: getUserPublic(auth.user) });
    }
    if (method === 'PATCH') {
      const auth = await requireAuth(req, res);
      if (!auth) return;
      const body = await readBody(req);
      const displayName =
        body.displayName !== undefined ? sanitizeText(body.displayName, 60) : auth.user.display_name;
      const themePreference = ['auto', 'light', 'dark'].includes(body.themePreference)
        ? body.themePreference
        : auth.user.theme_preference || 'auto';
      await db.run(
        'UPDATE users SET display_name = ?, theme_preference = ?, updated_at = ? WHERE id = ?',
        displayName,
        themePreference,
        nowISO(),
        auth.user.id
      );
      const updated = await db.get('SELECT * FROM users WHERE id = ?', auth.user.id);
      return json(res, 200, { ok: true, user: getUserPublic(updated) });
    }
    if (method === 'DELETE') {
      const auth = await requireAuth(req, res);
      if (!auth) return;
      const userId = auth.user.id;
      await db.run('DELETE FROM users WHERE id = ?', userId);
      if (auth.provider === 'supabase') {
        if (auth.token) tokenCache.delete(sha256(auth.token));
        await deleteSupabaseAuthUser(userId);
      }
      clearCookie(res, req, 'leyla_session');
      clearCookie(res, req, 'leyla_user_token');
      return json(res, 200, { ok: true, deleted: true });
    }
  }

  if (method === 'GET' && url.pathname === '/api/dashboard') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const userId = auth.user.id;

    const moodEntriesRaw = await db.all(
      'SELECT id, entry_date, score, label, note, tags, created_at, updated_at FROM mood_entries WHERE user_id = ? ORDER BY entry_date DESC LIMIT 90',
      userId
    );
    const moodEntries = moodEntriesRaw.map((m) => ({
      ...m,
      tags: safeParse(m.tags, [])
    }));

    const journalEntries = await db.all(
      'SELECT id, title, content, mood, created_at, updated_at FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
      userId
    );

    const breathingRows = await db.all(
      'SELECT id, pattern, duration_seconds, cycles, created_at FROM breathing_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
      userId
    );

    const chatCountRow = await db.get('SELECT COUNT(*) AS count FROM chat_messages WHERE user_id = ?', userId);
    const safetyPlan = await db.get(
      'SELECT warning_signs, coping_strategies, trusted_contacts, safe_environment, updated_at FROM safety_plans WHERE user_id = ?',
      userId
    );

    const last7Cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const recentMoods = moodEntries.filter((m) => m.entry_date >= last7Cutoff);
    const avgMood7d = recentMoods.length
      ? Number((recentMoods.reduce((sum, m) => sum + Number(m.score), 0) / recentMoods.length).toFixed(2))
      : null;

    const totalSeconds = breathingRows.reduce((s, r) => s + Number(r.duration_seconds || 0), 0);
    const streakDays = computeStreak(
      moodEntries.map((m) => m.entry_date),
      journalEntries.map((j) => String(j.created_at || '').slice(0, 10))
    );

    return json(res, 200, {
      ok: true,
      user: getUserPublic(auth.user),
      stats: {
        streakDays,
        avgMood7d,
        totalMoods: moodEntries.length,
        totalJournals: journalEntries.length,
        breathingSessions: breathingRows.length,
        breathingMinutes: Math.round(totalSeconds / 60),
        chatMessages: Number(chatCountRow?.count || 0)
      },
      moodEntries,
      journalEntries,
      breathingSessions: breathingRows.slice(0, 20),
      safetyPlan: safetyPlan || {
        warning_signs: '',
        coping_strategies: '',
        trusted_contacts: '',
        safe_environment: '',
        updated_at: null
      }
    });
  }

  if (method === 'GET' && url.pathname === '/api/export') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const userId = auth.user.id;
    const user = getUserPublic(auth.user);
    const journal = await db.all(
      'SELECT id, title, content, mood, created_at, updated_at FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC',
      userId
    );
    const moodsRaw = await db.all(
      'SELECT id, entry_date, score, label, note, tags, created_at FROM mood_entries WHERE user_id = ? ORDER BY entry_date DESC',
      userId
    );
    const moods = moodsRaw.map((m) => ({ ...m, tags: safeParse(m.tags, []) }));
    const chat = await db.all(
      'SELECT id, role, content, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC',
      userId
    );
    const breathing = await db.all(
      'SELECT id, pattern, duration_seconds, cycles, created_at FROM breathing_sessions WHERE user_id = ? ORDER BY created_at DESC',
      userId
    );
    const safetyPlan = await db.get(
      'SELECT warning_signs, coping_strategies, trusted_contacts, safe_environment, updated_at FROM safety_plans WHERE user_id = ?',
      userId
    );

    const payload = {
      exportedAt: nowISO(),
      service: APP_NAME,
      user,
      journal,
      moods,
      chat,
      breathing,
      safetyPlan
    };
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Content-Disposition': 'attachment; filename="leyla-data-export.json"',
      ...securityHeaders()
    });
    return res.end(body);
  }

  if (url.pathname === '/api/journal') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!requireConsent(auth, res)) return;

    if (method === 'GET') {
      const rows = await db.all(
        'SELECT id, title, content, mood, created_at, updated_at FROM journal_entries WHERE user_id = ? ORDER BY created_at DESC LIMIT 200',
        auth.user.id
      );
      return json(res, 200, { ok: true, entries: rows });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const title = sanitizeText(body.title || '', 140);
      const content = sanitizeText(body.content, 8000);
      if (!content) return json(res, 400, { error: 'content_required', message: 'Please write something before saving.' });
      const mood = sanitizeText(body.mood || '', 40) || null;
      const t = nowISO();
      const id = uid('jnl');
      await db.run(
        'INSERT INTO journal_entries (id, user_id, title, content, mood, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id,
        auth.user.id,
        title,
        content,
        mood,
        t,
        t
      );
      return json(res, 201, {
        ok: true,
        entry: { id, title, content, mood, created_at: t, updated_at: t }
      });
    }
    if (method === 'DELETE') {
      await db.run('DELETE FROM journal_entries WHERE user_id = ?', auth.user.id);
      return json(res, 200, { ok: true });
    }
  }

  if (url.pathname.startsWith('/api/journal/')) {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const id = url.pathname.split('/').pop();
    if (!id) return json(res, 400, { error: 'invalid_id' });

    if (method === 'PATCH') {
      const body = await readBody(req);
      const existing = await db.get('SELECT * FROM journal_entries WHERE id = ? AND user_id = ?', id, auth.user.id);
      if (!existing) return json(res, 404, { error: 'not_found' });
      const title = body.title !== undefined ? sanitizeText(body.title, 140) : existing.title;
      const content = body.content !== undefined ? sanitizeText(body.content, 8000) : existing.content;
      const mood = body.mood !== undefined ? sanitizeText(body.mood, 40) || null : existing.mood;
      if (!content) return json(res, 400, { error: 'content_required' });
      const t = nowISO();
      await db.run(
        'UPDATE journal_entries SET title = ?, content = ?, mood = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        title,
        content,
        mood,
        t,
        id,
        auth.user.id
      );
      return json(res, 200, {
        ok: true,
        entry: { id, title, content, mood, created_at: existing.created_at, updated_at: t }
      });
    }

    if (method === 'DELETE') {
      await db.run('DELETE FROM journal_entries WHERE id = ? AND user_id = ?', id, auth.user.id);
      return json(res, 200, { ok: true });
    }
  }

  if (url.pathname === '/api/mood') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!requireConsent(auth, res)) return;

    if (method === 'GET') {
      const rows = await db.all(
        'SELECT id, entry_date, score, label, note, tags, created_at, updated_at FROM mood_entries WHERE user_id = ? ORDER BY entry_date DESC LIMIT 90',
        auth.user.id
      );
      return json(res, 200, {
        ok: true,
        entries: rows.map((r) => ({ ...r, tags: safeParse(r.tags, []) }))
      });
    }

    if (method === 'POST') {
      const body = await readBody(req);
      const score = Number(body.score);
      if (!Number.isInteger(score) || score < 0 || score > 4) {
        return json(res, 400, { error: 'invalid_score', message: 'Mood score must be between 0 and 4.' });
      }
      const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.entry_date || ''))
        ? String(body.entry_date)
        : nowISO().slice(0, 10);
      const note = sanitizeText(body.note || '', 500);
      const rawTags = Array.isArray(body.tags) ? body.tags : [];
      const tags = rawTags.map((t) => sanitizeText(t, 30)).filter(Boolean).slice(0, 8);
      const t = nowISO();
      const id = uid('mood');
      const label = MOOD_LABELS[score];

      await db.run(
        `INSERT INTO mood_entries (id, user_id, entry_date, score, label, note, tags, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, entry_date) DO UPDATE SET
           score = excluded.score,
           label = excluded.label,
           note = excluded.note,
           tags = excluded.tags,
           updated_at = excluded.updated_at`,
        id,
        auth.user.id,
        entryDate,
        score,
        label,
        note,
        JSON.stringify(tags),
        t,
        t
      );
      return json(res, 201, {
        ok: true,
        entry: { entry_date: entryDate, score, label, note, tags, updated_at: t }
      });
    }
  }

  if (url.pathname.startsWith('/api/mood/')) {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    const entryDate = url.pathname.split('/').pop();
    if (method === 'DELETE' && /^\d{4}-\d{2}-\d{2}$/.test(entryDate || '')) {
      await db.run('DELETE FROM mood_entries WHERE user_id = ? AND entry_date = ?', auth.user.id, entryDate);
      return json(res, 200, { ok: true });
    }
  }

  if (url.pathname === '/api/chat') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!requireConsent(auth, res)) return;

    if (method === 'GET') {
      const rows = await db.all(
        'SELECT id, role, content, created_at, meta FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 200',
        auth.user.id
      );
      return json(res, 200, {
        ok: true,
        messages: rows.map((r) => ({ ...r, meta: safeParse(r.meta) }))
      });
    }

    if (method === 'DELETE') {
      await db.run('DELETE FROM chat_messages WHERE user_id = ?', auth.user.id);
      return json(res, 200, { ok: true });
    }

    if (method === 'POST') {
      const body = await readBody(req);
      const message = sanitizeText(body.message, 1500);
      if (!message) {
        return json(res, 400, { error: 'message_required', message: 'Please write a message first.' });
      }
      const history = await db.all(
        'SELECT role, content FROM chat_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
        auth.user.id
      );
      const orderedHistory = history.reverse();

      const tUser = nowISO();
      const userMsgId = uid('msg');
      await db.run(
        'INSERT INTO chat_messages (id, user_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        userMsgId,
        auth.user.id,
        'user',
        message,
        null,
        tUser
      );

      const out = await generateCompanionReply(message, orderedHistory);
      const meta = JSON.stringify({ crisis: out.crisis, mood: out.mood, provider: out.provider });
      const replyId = uid('msg');
      const tBot = nowISO();
      await db.run(
        'INSERT INTO chat_messages (id, user_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        replyId,
        auth.user.id,
        'assistant',
        out.reply,
        meta,
        tBot
      );

      return json(res, 200, {
        ok: true,
        id: replyId,
        reply: out.reply,
        crisis: out.crisis,
        mood: out.mood,
        provider: out.provider,
        attempts: out.attempts,
        created_at: tBot
      });
    }
  }

  if (url.pathname === '/api/breathing') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!requireConsent(auth, res)) return;

    if (method === 'GET') {
      const rows = await db.all(
        'SELECT id, pattern, duration_seconds, cycles, created_at FROM breathing_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
        auth.user.id
      );
      return json(res, 200, { ok: true, sessions: rows });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const pattern = sanitizeText(body.pattern || '4-4-6', 40) || '4-4-6';
      const durationSeconds = Math.max(10, Math.min(3600, Math.round(Number(body.durationSeconds || 0))));
      const cycles = Math.max(1, Math.min(200, Math.round(Number(body.cycles || 1))));
      const id = uid('brt');
      const t = nowISO();
      await db.run(
        'INSERT INTO breathing_sessions (id, user_id, pattern, duration_seconds, cycles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        auth.user.id,
        pattern,
        durationSeconds,
        cycles,
        t
      );
      return json(res, 201, {
        ok: true,
        session: { id, pattern, duration_seconds: durationSeconds, cycles, created_at: t }
      });
    }
  }

  if (url.pathname === '/api/safety-plan') {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    if (!requireConsent(auth, res)) return;

    if (method === 'GET') {
      const plan = await db.get(
        'SELECT warning_signs, coping_strategies, trusted_contacts, safe_environment, updated_at FROM safety_plans WHERE user_id = ?',
        auth.user.id
      );
      return json(res, 200, {
        ok: true,
        safetyPlan: plan || {
          warning_signs: '',
          coping_strategies: '',
          trusted_contacts: '',
          safe_environment: '',
          updated_at: null
        }
      });
    }

    if (method === 'PUT') {
      const body = await readBody(req);
      const warningSigns = sanitizeText(body.warning_signs || '', 2000);
      const copingStrategies = sanitizeText(body.coping_strategies || '', 2000);
      const trustedContacts = sanitizeText(body.trusted_contacts || '', 2000);
      const safeEnvironment = sanitizeText(body.safe_environment || '', 2000);
      const t = nowISO();
      await db.run(
        `INSERT INTO safety_plans (user_id, warning_signs, coping_strategies, trusted_contacts, safe_environment, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           warning_signs = excluded.warning_signs,
           coping_strategies = excluded.coping_strategies,
           trusted_contacts = excluded.trusted_contacts,
           safe_environment = excluded.safe_environment,
           updated_at = excluded.updated_at`,
        auth.user.id,
        warningSigns,
        copingStrategies,
        trustedContacts,
        safeEnvironment,
        t
      );
      return json(res, 200, {
        ok: true,
        safetyPlan: {
          warning_signs: warningSigns,
          coping_strategies: copingStrategies,
          trusted_contacts: trustedContacts,
          safe_environment: safeEnvironment,
          updated_at: t
        }
      });
    }
  }

  return json(res, 404, { error: 'not_found', message: 'API endpoint not found.' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

function serveStatic(req, res, url) {
  let reqPath;
  try {
    reqPath = decodeURIComponent(url.pathname);
  } catch {
    return text(res, 400, 'Bad Request');
  }

  if (reqPath === '/') reqPath = '/index.html';
  else if (reqPath === '/privacy' || reqPath === '/privacy/') reqPath = '/privacy.html';
  else if (reqPath === '/terms' || reqPath === '/terms/') reqPath = '/terms.html';

  const normalized = path.posix.normalize(reqPath);
  if (normalized.split('/').some((seg) => seg.startsWith('.'))) {
    return text(res, 403, 'Forbidden');
  }

  const filePath = path.resolve(PUBLIC_DIR, '.' + normalized);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    return text(res, 403, 'Forbidden');
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return null;

  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'Content-Length': stat.size,
    ...securityHeaders()
  };

  if (ext === '.html') {
    headers['Cache-Control'] = 'no-cache';
  } else if (ext === '.webp' || ext === '.png' || ext === '.svg') {
    headers['Cache-Control'] = 'public, max-age=86400';
  } else {
    headers['Cache-Control'] = 'public, max-age=3600';
  }

  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function parseRequestUrl(req) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const rewrittenPath = url.searchParams.get('__api_path') ?? req.query?.__api_path ?? null;
  if (rewrittenPath !== null) {
    url.searchParams.delete('__api_path');
    if (url.pathname === '/api/index.js' || url.pathname === '/api/index') {
      const cleanPath = String(Array.isArray(rewrittenPath) ? rewrittenPath.join('/') : rewrittenPath).replace(/^\/+/, '');
      url.pathname = cleanPath ? `/api/${cleanPath}` : '/api';
    }
  }
  if (url.pathname.length > 5 && url.pathname.endsWith('/') && url.pathname.startsWith('/api/')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url;
}

function serveDashboardFile(req, res) {
  const filePath = path.join(PUBLIC_DIR, 'dashboard.html');
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return text(res, 404, 'Not Found');
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
    ...securityHeaders()
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
  return true;
}

export async function handleRequest(req, res) {
  try {
    const url = parseRequestUrl(req);
    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, res, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return text(res, 405, 'Method Not Allowed');
    }
    if (url.pathname === '/dashboard' || url.pathname === '/dashboard/' || url.pathname === '/dashboard.html') {
      const auth = await getAuth(req);
      if (!auth) {
        res.writeHead(302, {
          Location: '/?auth=login',
          'Cache-Control': 'no-store',
          ...securityHeaders()
        });
        return res.end();
      }
      return serveDashboardFile(req, res);
    }
    const served = serveStatic(req, res, url);
    if (served === null) return text(res, 404, 'Not Found');
  } catch (err) {
    const status = err.status || 500;
    const message = status >= 500 ? 'Internal server error' : err.message;
    if (status >= 500) console.error(err);
    if (!res.headersSent) {
      return json(res, status, { error: err.code || 'error', message });
    }
  }
}

const server = http.createServer(handleRequest);

async function shutdown(signal) {
  console.log(`Received ${signal}, closing ${APP_NAME} server...`);
  if (cleanupTimer) clearInterval(cleanupTimer);
  server.close(async () => {
    try {
      await db.close();
    } finally {
      process.exit(0);
    }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  server.listen(PORT, HOST, () => {
    console.log(
      `${APP_NAME} server running on http://${HOST}:${PORT} (db=${db.mode}, auth=${SUPABASE_ENABLED ? 'supabase' : 'local'}, ai=${getAiProvider()})`
    );
  });
}

export { db };
export default server;
