import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyla-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';
process.env.PORT = '0';

const { default: server, db, setSupabaseVerifier } = await import('../server.mjs');
const { default: vercelHandler } = await import('../api/index.js');

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0];
}

test('Static security boundaries block backend files and dotfiles', async () => {
  for (const forbiddenPath of ['/server.mjs', '/package.json', '/.env', '/.gitignore', '/src/db.mjs', '/data/test.db']) {
    const res = await fetch(BASE + forbiddenPath);
    assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${forbiddenPath}, got ${res.status}`);
  }
});

test('Public pages and health endpoint respond cleanly without test/demo text', async () => {
  const healthRes = await fetch(BASE + '/api/health');
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.db, 'sqlite');

  for (const page of ['/', '/dashboard', '/privacy', '/terms', '/styles.css', '/app.js', '/dashboard.js']) {
    const r = await fetch(BASE + page);
    assert.equal(r.status, 200, `Expected 200 for ${page}`);
  }

  const landingHtml = await (await fetch(BASE + '/')).text();
  assert.equal(/private local mode|demo only|sample week|guest mode/i.test(landingHtml), false);
});

test('Protected endpoints reject unauthenticated requests', async () => {
  for (const p of ['/api/dashboard', '/api/journal', '/api/mood', '/api/chat', '/api/safety-plan', '/api/export']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 401, `Expected 401 for ${p}`);
  }
});

test('Full end-to-end user lifecycle, dashboard KPIs, crisis guardrail, export, and deletion', async () => {
  const email = 'ananya@example.com';
  const password = 'StrongPassword123!';

  // 1. Signup
  const signupRes = await fetch(BASE + '/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'Ananya', email, password, consent: true })
  });
  assert.equal(signupRes.status, 201);
  const signupBody = await signupRes.json();
  assert.equal(signupBody.user.displayName, 'Ananya');
  let cookie = extractCookie(signupRes);
  assert.ok(cookie.startsWith('leyla_session='));

  // 2. Mood check-in
  const today = new Date().toISOString().slice(0, 10);
  const moodRes = await fetch(BASE + '/api/mood', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ score: 3, entry_date: today, note: 'Walked outside', tags: ['Rest', 'Sleep'] })
  });
  assert.equal(moodRes.status, 201);

  // 3. Journal create + edit
  const jnlCreate = await fetch(BASE + '/api/journal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ title: 'Evening note', content: 'Felt calmer after breathing.', mood: 'Good' })
  });
  assert.equal(jnlCreate.status, 201);
  const jnlId = (await jnlCreate.json()).entry.id;

  const jnlEdit = await fetch(BASE + `/api/journal/${jnlId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ content: 'Felt calmer after breathing and tea.' })
  });
  assert.equal(jnlEdit.status, 200);

  // 4. Breathing session
  const brRes = await fetch(BASE + '/api/breathing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ pattern: '4-4-6', durationSeconds: 120, cycles: 8 })
  });
  assert.equal(brRes.status, 201);

  // 5. Chat normal & crisis guardrail
  const chatNormal = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ message: 'I feel anxious about my upcoming exams.' })
  });
  assert.equal(chatNormal.status, 200);
  const chatNormalBody = await chatNormal.json();
  assert.equal(chatNormalBody.crisis, false);
  assert.ok(chatNormalBody.reply.length > 10);

  const chatCrisis = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ message: 'I want to end my life right now' })
  });
  assert.equal(chatCrisis.status, 200);
  const crisisBody = await chatCrisis.json();
  assert.equal(crisisBody.crisis, true);
  assert.match(crisisBody.reply, /14416/);
  assert.match(crisisBody.reply, /112/);

  // 6. Safety plan
  const spRes = await fetch(BASE + '/api/safety-plan', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      warning_signs: 'Poor sleep',
      coping_strategies: '4-4-6 breathing',
      trusted_contacts: 'Sister',
      safe_environment: 'Stay with family'
    })
  });
  assert.equal(spRes.status, 200);

  // 7. Dashboard aggregation
  const dashRes = await fetch(BASE + '/api/dashboard', { headers: { Cookie: cookie } });
  assert.equal(dashRes.status, 200);
  const dash = await dashRes.json();
  assert.equal(dash.stats.streakDays, 1);
  assert.equal(dash.stats.avgMood7d, 3);
  assert.equal(dash.stats.totalJournals, 1);
  assert.equal(dash.stats.breathingMinutes, 2);
  assert.equal(dash.safetyPlan.warning_signs, 'Poor sleep');

  // 8. Export
  const expRes = await fetch(BASE + '/api/export', { headers: { Cookie: cookie } });
  assert.equal(expRes.status, 200);
  const expData = await expRes.json();
  assert.equal(expData.user.email, email);
  assert.equal(expData.journal.length, 1);
  assert.equal(expData.moods.length, 1);
  assert.equal(expData.breathing.length, 1);

  // 9. Logout & Login with password
  await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(loginRes.status, 200);
  cookie = extractCookie(loginRes);

  // 10. Delete account
  const delRes = await fetch(BASE + '/api/me', { method: 'DELETE', headers: { Cookie: cookie } });
  assert.equal(delRes.status, 200);

  const afterDel = await fetch(BASE + '/api/dashboard', { headers: { Cookie: cookie } });
  assert.equal(afterDel.status, 401);
});

test('Supabase Bearer token auto-provisions user and Vercel handler responds', async () => {
  assert.equal(typeof vercelHandler, 'function');

  setSupabaseVerifier(async (token) => {
    if (token === 'valid-sb-jwt') {
      return {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'rohan@example.com',
        app_metadata: { provider: 'google' },
        user_metadata: { full_name: 'Rohan Sharma' }
      };
    }
    return null;
  });

  try {
    const unauth = await fetch(BASE + '/api/dashboard', {
      headers: { Authorization: 'Bearer bad-token' }
    });
    assert.equal(unauth.status, 401);

    const dashRes = await fetch(BASE + '/api/dashboard', {
      headers: { Authorization: 'Bearer valid-sb-jwt' }
    });
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.user.email, 'rohan@example.com');
    assert.equal(dash.user.displayName, 'Rohan Sharma');
    assert.equal(dash.user.authProvider, 'google');

    const vendorRes = await fetch(BASE + '/vendor/supabase.js');
    assert.equal(vendorRes.status, 200);
  } finally {
    setSupabaseVerifier(null);
  }
});
