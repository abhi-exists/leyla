import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'leyla.db');
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const RETENTION_DAYS = Number(process.env.RETENTION_DAYS || 90);
const APP_NAME = 'Leyla';
const IS_PROD = process.env.NODE_ENV === 'production';

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password_hash TEXT,
  salt TEXT,
  is_guest INTEGER NOT NULL DEFAULT 1,
  consent_at TEXT,
  consent_version TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT
);
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  mood TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mood_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date TEXT NOT NULL,
  score INTEGER NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, entry_date)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  meta TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS consent_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_version TEXT NOT NULL,
  accepted INTEGER NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_journal_user ON journal_entries(user_id);
CREATE INDEX IF NOT EXISTS idx_mood_user ON mood_entries(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id);
`);

const nowISO = () => new Date().toISOString();
const uid = (p='id') => p + '_' + crypto.randomBytes(12).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const json = (res, status, data, extraHeaders={}) => {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...securityHeaders(),
    ...extraHeaders,
  });
  res.end(body);
};
const text = (res, status, body, type='text/plain; charset=utf-8') => {
  res.writeHead(status, {'Content-Type': type, 'Content-Length': Buffer.byteLength(body), ...securityHeaders()});
  res.end(body);
};
const securityHeaders = () => ({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
});
function parseCookies(req){
  const out = {}; const raw = req.headers.cookie || '';
  raw.split(/;\s*/).forEach(p=>{ if(!p) return; const i=p.indexOf('='); if(i<0) return; out[decodeURIComponent(p.slice(0,i))]=decodeURIComponent(p.slice(i+1)); });
  return out;
}
function setCookie(res, name, value, opts={}){
  const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path||'/'}`);
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${opts.sameSite||'Lax'}`);
  if (opts.secure ?? IS_PROD) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.expires) parts.push(`Expires=${opts.expires.toUTCString()}`);
  const existing = res.getHeader('Set-Cookie');
  const v = parts.join('; ');
  if (!existing) res.setHeader('Set-Cookie', v);
  else if (Array.isArray(existing)) res.setHeader('Set-Cookie', [...existing, v]);
  else res.setHeader('Set-Cookie', [existing, v]);
}
function clearCookie(res, name){ setCookie(res, name, '', {maxAge:0, expires:new Date(0)}); }

function hashPassword(password, salt=crypto.randomBytes(16).toString('hex')){
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, hash){
  const out = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (out.length !== expected.length) return false;
  return crypto.timingSafeEqual(out, expected);
}

function createSession(userId, req){
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS*24*60*60*1000);
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  db.prepare('INSERT INTO sessions (id,user_id,token_hash,created_at,expires_at,ip_hash,user_agent) VALUES (?,?,?,?,?,?,?)')
    .run(uid('ses'), userId, tokenHash, created.toISOString(), expires.toISOString(), ip?sha256(ip):null, String(req.headers['user-agent']||'').slice(0,300));
  return { token, expires };
}
function getAuth(req){
  const cookies = parseCookies(req);
  const token = cookies.leyla_session;
  if (!token) return null;
  const tokenHash = sha256(token);
  const row = db.prepare(`SELECT s.id as session_id, s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND u.deleted_at IS NULL`).get(tokenHash);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id=?').run(row.session_id);
    return null;
  }
  return { user: row, sessionId: row.session_id };
}
function requireAuth(req, res){
  const auth = getAuth(req);
  if (!auth) { json(res, 401, {error:'unauthorized', message:'Please sign in or continue as guest.'}); return null; }
  return auth;
}
function requireConsent(auth, res){
  if (!auth.user.consent_at) { json(res, 403, {error:'consent_required', message:'Consent is required before storing personal data.'}); return false; }
  return true;
}

function cleanup(){
  const cutoff = new Date(Date.now() - RETENTION_DAYS*24*60*60*1000).toISOString();
  // delete old guest data and expired sessions; keep accounts but remove stale content
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowISO());
  db.prepare('DELETE FROM chat_messages WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM journal_entries WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM mood_entries WHERE created_at < ?').run(cutoff);
  // remove guest users with no recent session
  db.prepare(`DELETE FROM users WHERE is_guest=1 AND deleted_at IS NULL AND id NOT IN (SELECT user_id FROM sessions) AND created_at < ?`).run(cutoff);
}
setInterval(cleanup, 6*60*60*1000).unref();
cleanup();

async function readBody(req, limit=1024*64){
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), {status:413});
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('Invalid JSON'), {status:400}); }
}

function validEmail(email){ return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254; }
function validPassword(pw){ return typeof pw === 'string' && pw.length >= 8 && pw.length <= 128; }
function sanitizeText(s, max=2000){ return String(s||'').replace(/\u0000/g,'').trim().slice(0,max); }

const CRISIS = /suicid|kill myself|end my life|want to die|self[\s-]?harm|hurt(ing)? myself|end it all|don'?t want to (live|be alive)|can'?t go on|no reason to live/i;
const ANX = /anxi|stress|worr|nervous|panic|overthink|scared|afraid|overwhelm|exam|study/i;
const SLEEP = /sleep|tired|insomnia|awake|exhaust|can't sleep|cant sleep/i;
const LONELY = /lonely|alone|no one|isolat|left out|nobody/i;
const LOW = /\bsad\b|cry|hopeless|empty|bad day|\blow\b|depress|broken|hurt/i;
const GOOD = /happy|great|good|excited|proud|better|relief|relieved|calm|grateful/i;

function makeReply(message){
  const m = String(message||'');
  if (CRISIS.test(m)) {
    return {
      reply: "I'm really sorry you're carrying this much pain. You deserve real human support right now. If you are in India, please call Tele-MANAS at 14416 or 1-800-891-4416 (free, 24/7). If there is immediate danger, call 112 now. If you can, please reach out to someone you trust and stay with them.",
      crisis: true,
      mood: 'crisis'
    };
  }
  if (ANX.test(m)) return {reply:"That sounds heavy. Let's slow down together: breathe in for 4, hold for 4, out for 6. What's weighing on you most right now?", crisis:false, mood:'anxious'};
  if (SLEEP.test(m)) return {reply:"A tired mind can get loud at night. If you can, loosen your shoulders, dim the screen, and take a slow breath. What's keeping you awake?", crisis:false, mood:'tired'};
  if (LONELY.test(m)) return {reply:"Feeling alone can hurt deeply. You deserve connection and care. Would it help to tell me what kind of support you need right now?", crisis:false, mood:'lonely'};
  if (LOW.test(m)) return {reply:"I'm really glad you told me. You don't have to explain it all perfectly. What was the hardest part of today?", crisis:false, mood:'low'};
  if (GOOD.test(m)) return {reply:"That's lovely to hear. What made it feel good? Let's hold onto that for a moment.", crisis:false, mood:'good'};
  return {reply:"I'm listening. Take your time and tell me a little more about what's on your mind.", crisis:false, mood:'neutral'};
}

function getUserPublic(user){
  return { id: user.id, email: user.email, isGuest: !!user.is_guest, consentAt: user.consent_at, consentVersion: user.consent_version, createdAt: user.created_at };
}

async function handleApi(req, res, url){
  const method = req.method || 'GET';
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString();
  // very small in-memory rate limit
  rateLimit(ip, url.pathname);

  if (method === 'GET' && url.pathname === '/api/health') return json(res, 200, {ok:true, service:APP_NAME, time: nowISO()});

  if (method === 'POST' && url.pathname === '/api/session/guest') {
    const body = await readBody(req);
    const consent = !!body.consent;
    const consentVersion = 'v1-2026-12-17';
    if (!consent) return json(res, 400, {error:'consent_required', message:'Please accept the privacy notice to continue.'});
    const id = uid('usr');
    const t = nowISO();
    db.prepare('INSERT INTO users (id,is_guest,consent_at,consent_version,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id,1,t,consentVersion,t,t);
    db.prepare('INSERT INTO consent_log (id,user_id,consent_version,accepted,details,created_at) VALUES (?,?,?,?,?,?)').run(uid('cns'), id, consentVersion, 1, JSON.stringify({source:'guest',lang:body.lang||'en'}), t);
    const sess = createSession(id, req);
    setCookie(res, 'leyla_session', sess.token, {httpOnly:true, sameSite:'Lax', secure: IS_PROD, expires: sess.expires, path:'/'});
    return json(res, 201, {ok:true, user:{id, isGuest:true, consentAt:t, consentVersion}});
  }

  if (method === 'POST' && url.pathname === '/api/auth/signup') {
    const body = await readBody(req);
    const email = String(body.email||'').toLowerCase().trim();
    const password = String(body.password||'');
    const consent = !!body.consent;
    if (!validEmail(email)) return json(res, 400, {error:'invalid_email'});
    if (!validPassword(password)) return json(res, 400, {error:'invalid_password', message:'Password must be 8-128 characters.'});
    if (!consent) return json(res, 400, {error:'consent_required'});
    const existing = db.prepare('SELECT id FROM users WHERE email=? AND deleted_at IS NULL').get(email);
    if (existing) return json(res, 409, {error:'email_exists'});
    const {salt, hash} = hashPassword(password);
    const id = uid('usr'); const t = nowISO();
    db.prepare('INSERT INTO users (id,email,password_hash,salt,is_guest,consent_at,consent_version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id,email,hash,salt,0,t,'v1-2026-12-17',t,t);
    db.prepare('INSERT INTO consent_log (id,user_id,consent_version,accepted,details,created_at) VALUES (?,?,?,?,?,?)').run(uid('cns'), id, 'v1-2026-12-17', 1, JSON.stringify({source:'signup'}), t);
    const sess = createSession(id, req);
    setCookie(res, 'leyla_session', sess.token, {httpOnly:true, sameSite:'Lax', secure: IS_PROD, expires: sess.expires, path:'/'});
    return json(res, 201, {ok:true, user:{id,email,isGuest:false,consentAt:t}});
  }

  if (method === 'POST' && url.pathname === '/api/auth/login') {
    const body = await readBody(req);
    const email = String(body.email||'').toLowerCase().trim();
    const password = String(body.password||'');
    const user = db.prepare('SELECT * FROM users WHERE email=? AND deleted_at IS NULL').get(email);
    if (!user || !user.password_hash || !user.salt || !verifyPassword(password, user.salt, user.password_hash)) {
      return json(res, 401, {error:'invalid_credentials'});
    }
    const sess = createSession(user.id, req);
    setCookie(res, 'leyla_session', sess.token, {httpOnly:true, sameSite:'Lax', secure: IS_PROD, expires: sess.expires, path:'/'});
    db.prepare('UPDATE users SET updated_at=? WHERE id=?').run(nowISO(), user.id);
    return json(res, 200, {ok:true, user:getUserPublic(user)});
  }

  if (method === 'POST' && url.pathname === '/api/auth/logout') {
    const auth = getAuth(req);
    if (auth) db.prepare('DELETE FROM sessions WHERE id=?').run(auth.sessionId);
    clearCookie(res, 'leyla_session');
    return json(res, 200, {ok:true});
  }

  if (method === 'GET' && url.pathname === '/api/me') {
    const auth = getAuth(req);
    if (!auth) return json(res, 200, {ok:true, user:null});
    return json(res, 200, {ok:true, user:getUserPublic(auth.user)});
  }

  if (method === 'GET' && url.pathname === '/api/export') {
    const auth = requireAuth(req,res); if(!auth) return;
    const user = getUserPublic(auth.user);
    const journal = db.prepare('SELECT id,content,mood,created_at,updated_at FROM journal_entries WHERE user_id=? ORDER BY created_at DESC').all(auth.user.id);
    const moods = db.prepare('SELECT id,entry_date,score,label,created_at FROM mood_entries WHERE user_id=? ORDER BY entry_date DESC').all(auth.user.id);
    const chat = db.prepare('SELECT id,role,content,created_at FROM chat_messages WHERE user_id=? ORDER BY created_at ASC').all(auth.user.id);
    const payload = { exportedAt: nowISO(), service: APP_NAME, user, journal, moods, chat };
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="leyla-data-export.json"', ...securityHeaders()});
    return res.end(body);
  }

  if (method === 'DELETE' && url.pathname === '/api/me') {
    const auth = requireAuth(req,res); if(!auth) return;
    db.prepare('DELETE FROM chat_messages WHERE user_id=?').run(auth.user.id);
    db.prepare('DELETE FROM journal_entries WHERE user_id=?').run(auth.user.id);
    db.prepare('DELETE FROM mood_entries WHERE user_id=?').run(auth.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(auth.user.id);
    db.prepare('DELETE FROM consent_log WHERE user_id=?').run(auth.user.id);
    db.prepare('DELETE FROM users WHERE id=?').run(auth.user.id);
    clearCookie(res,'leyla_session');
    return json(res, 200, {ok:true, deleted:true});
  }

  if (url.pathname === '/api/journal') {
    const auth = requireAuth(req,res); if(!auth) return;
    if (!requireConsent(auth,res)) return;
    if (method === 'GET') {
      const rows = db.prepare('SELECT id,content,mood,created_at,updated_at FROM journal_entries WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(auth.user.id);
      return json(res, 200, {ok:true, entries: rows});
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const content = sanitizeText(body.content, 5000);
      if (!content) return json(res, 400, {error:'content_required'});
      const mood = sanitizeText(body.mood||'', 40) || null;
      const t = nowISO(); const id = uid('jnl');
      db.prepare('INSERT INTO journal_entries (id,user_id,content,mood,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id, auth.user.id, content, mood, t, t);
      return json(res, 201, {ok:true, entry:{id,content,mood,created_at:t,updated_at:t}});
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM journal_entries WHERE user_id=?').run(auth.user.id);
      return json(res, 200, {ok:true});
    }
  }

  if (url.pathname.startsWith('/api/journal/')) {
    const auth = requireAuth(req,res); if(!auth) return;
    const id = url.pathname.split('/').pop();
    if (method === 'DELETE') {
      db.prepare('DELETE FROM journal_entries WHERE id=? AND user_id=?').run(id, auth.user.id);
      return json(res, 200, {ok:true});
    }
  }

  if (url.pathname === '/api/mood') {
    const auth = requireAuth(req,res); if(!auth) return;
    if (!requireConsent(auth,res)) return;
    if (method === 'GET') {
      const rows = db.prepare('SELECT entry_date,score,label,created_at FROM mood_entries WHERE user_id=? ORDER BY entry_date DESC LIMIT 60').all(auth.user.id);
      return json(res, 200, {ok:true, entries: rows});
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const score = Number(body.score);
      if (!Number.isInteger(score) || score < 0 || score > 4) return json(res, 400, {error:'invalid_score'});
      const labels = ['Terrible','Sad','Okay','Good','Great'];
      const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.entry_date||'')) ? String(body.entry_date) : nowISO().slice(0,10);
      const t = nowISO(); const id = uid('mood');
      db.prepare(`INSERT INTO mood_entries (id,user_id,entry_date,score,label,created_at) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id,entry_date) DO UPDATE SET score=excluded.score,label=excluded.label,created_at=excluded.created_at`).run(id, auth.user.id, entryDate, score, labels[score], t);
      return json(res, 201, {ok:true, entry:{entry_date:entryDate,score,label:labels[score]}});
    }
  }

  if (url.pathname === '/api/chat') {
    const auth = requireAuth(req,res); if(!auth) return;
    if (!requireConsent(auth,res)) return;
    if (method === 'GET') {
      const rows = db.prepare('SELECT id,role,content,created_at,meta FROM chat_messages WHERE user_id=? ORDER BY created_at ASC LIMIT 100').all(auth.user.id);
      return json(res, 200, {ok:true, messages: rows.map(r=>({...r, meta: safeParse(r.meta)}))});
    }
    if (method === 'DELETE') {
      db.prepare('DELETE FROM chat_messages WHERE user_id=?').run(auth.user.id);
      return json(res, 200, {ok:true});
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const message = sanitizeText(body.message, 1000);
      if (!message) return json(res, 400, {error:'message_required'});
      const t = nowISO();
      db.prepare('INSERT INTO chat_messages (id,user_id,role,content,meta,created_at) VALUES (?,?,?,?,?,?)').run(uid('msg'), auth.user.id, 'user', message, null, t);
      const out = makeReply(message);
      const meta = JSON.stringify({crisis:out.crisis,mood:out.mood});
      const replyId = uid('msg');
      db.prepare('INSERT INTO chat_messages (id,user_id,role,content,meta,created_at) VALUES (?,?,?,?,?,?)').run(replyId, auth.user.id, 'assistant', out.reply, meta, nowISO());
      return json(res, 200, {ok:true, reply: out.reply, crisis: out.crisis, mood: out.mood, id: replyId});
    }
  }

  return json(res, 404, {error:'not_found'});
}

function safeParse(s){ try { return s?JSON.parse(s):null; } catch { return null; } }

const hits = new Map();
function rateLimit(ip, pathname){
  // basic protection; not a full WAF
  const key = `${ip}:${pathname.split('/').slice(0,3).join('/')}`;
  const now = Date.now();
  const windowMs = 60_000;
  const max = pathname.includes('/auth/') ? 30 : 120;
  const entry = hits.get(key) || {count:0, reset: now + windowMs};
  if (now > entry.reset) { entry.count=0; entry.reset = now + windowMs; }
  entry.count++;
  hits.set(key, entry);
  if (hits.size > 5000) {
    for (const [k,v] of hits) if (v.reset < now) hits.delete(k);
  }
  if (entry.count > max) throw Object.assign(new Error('Too many requests'), {status:429});
}

const MIME = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml',
  '.ico':'image/x-icon', '.txt':'text/plain; charset=utf-8', '.webmanifest':'application/manifest+json'
};

function serveStatic(req, res, url){
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.normalize(path.join(__dirname, reqPath));
  if (!filePath.startsWith(__dirname)) return text(res, 403, 'Forbidden');
  let stat;
  try { stat = fs.statSync(filePath); } catch { return null; }
  if (stat.isDirectory()) return null;
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Content-Length': stat.size, ...securityHeaders() };
  if (ext === '.html') headers['Cache-Control'] = 'no-cache';
  else headers['Cache-Control'] = 'public, max-age=3600';
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, res, url);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method Not Allowed');
    const served = serveStatic(req, res, url);
    if (served === null) return text(res, 404, 'Not found');
  } catch (err) {
    const status = err.status || 500;
    const message = status >= 500 ? 'Internal server error' : err.message;
    if (status >= 500) console.error(err);
    return json(res, status, {error: err.code || 'error', message});
  }
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  server.listen(PORT, HOST, () => {
    console.log(`${APP_NAME} server running on http://${HOST}:${PORT}`);
  });
}

export default server;
