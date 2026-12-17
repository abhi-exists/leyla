const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;

document.body.classList.remove('nojs');

const state = { user: null };
const toastEl = $('#toast');

function showToast(msg, ms = 2400) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove('show'), ms);
}

function setStatus(id, msg, type = '') {
  const el = $(id);
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'status' + (type ? ' ' + type : '');
}

async function api(path, opts = {}) {
  return window.LeylaAuth.api(path, opts);
}

/* Auth modal & tab state */
function switchAuthTab(mode) {
  const isSignup = mode === 'signup';
  const isReset = mode === 'reset';
  $('#tabLogin')?.setAttribute('aria-selected', String(!isSignup));
  $('#tabSignup')?.setAttribute('aria-selected', String(isSignup));
  const lf = $('#loginForm');
  const sf = $('#signupForm');
  const rf = $('#resetForm');
  if (lf) lf.hidden = isSignup || isReset;
  if (sf) sf.hidden = !isSignup;
  if (rf) rf.hidden = !isReset;
  setStatus('#authStatus', '');
  setTimeout(() => {
    (isSignup ? $('#signupName') : isReset ? $('#resetEmail') : $('#loginEmail'))?.focus();
  }, 40);
}

function openAuthModal(mode = 'login') {
  if (state.user) {
    location.href = '/dashboard';
    return;
  }
  switchAuthTab(mode);
  const m = $('#authModal');
  if (!m) return;
  m.classList.add('open');
  m.setAttribute('aria-hidden', 'false');
}

function closeAuthModal() {
  const m = $('#authModal');
  if (!m) return;
  m.classList.remove('open');
  m.setAttribute('aria-hidden', 'true');
}

function updateHeaderUI() {
  const chip = $('#userChip');
  const loginBtn = $('#headerLoginBtn');
  const signupBtn = $('#headerSignupBtn');
  const dashBtn = $('#headerDashBtn');
  const heroStart = $('#heroStartBtn');
  const wsCta = $('#workspaceCtaBtn');
  const wsLogin = $('#workspaceLoginBtn');
  const finBtn = $('#finAuthBtn');

  if (state.user) {
    if (chip) {
      chip.textContent = state.user.displayName || state.user.email;
      chip.hidden = false;
    }
    if (loginBtn) loginBtn.hidden = true;
    if (signupBtn) signupBtn.hidden = true;
    if (dashBtn) dashBtn.hidden = false;
    if (heroStart) heroStart.textContent = 'Go to your Dashboard';
    if (wsCta) wsCta.textContent = 'Open Dashboard';
    if (wsLogin) wsLogin.hidden = true;
    if (finBtn) finBtn.textContent = 'Open Dashboard';
  } else {
    if (chip) chip.hidden = true;
    if (loginBtn) loginBtn.hidden = false;
    if (signupBtn) signupBtn.hidden = false;
    if (dashBtn) dashBtn.hidden = true;
    if (heroStart) heroStart.textContent = 'Open your Leyla space';
    if (wsCta) wsCta.textContent = 'Create free account';
    if (wsLogin) wsLogin.hidden = false;
    if (finBtn) finBtn.textContent = 'Open your Leyla space';
  }
}

$('#headerLoginBtn')?.addEventListener('click', () => openAuthModal('login'));
$('#headerSignupBtn')?.addEventListener('click', () => openAuthModal('signup'));
$('#heroStartBtn')?.addEventListener('click', () => openAuthModal('signup'));
$('#workspaceCtaBtn')?.addEventListener('click', () => openAuthModal('signup'));
$('#workspaceLoginBtn')?.addEventListener('click', () => openAuthModal('login'));
$('#finAuthBtn')?.addEventListener('click', () => openAuthModal('signup'));
$('#closeAuthBtn')?.addEventListener('click', closeAuthModal);
$('#authModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'authModal') closeAuthModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAuthModal();
});
$('#tabLogin')?.addEventListener('click', () => switchAuthTab('login'));
$('#tabSignup')?.addEventListener('click', () => switchAuthTab('signup'));
$('#forgotPwLink')?.addEventListener('click', () => switchAuthTab('reset'));
$('#backToLoginBtn')?.addEventListener('click', () => switchAuthTab('login'));

$('#googleAuthBtn')?.addEventListener('click', async () => {
  try {
    setStatus('#authStatus', 'Redirecting to Google...');
    await window.LeylaAuth.signInWithGoogle();
  } catch (err) {
    setStatus('#authStatus', err.message || 'Could not start Google sign-in.', 'err');
  }
});

$('#loginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginSubmitBtn');
  try {
    btn.disabled = true;
    setStatus('#authStatus', 'Signing in...');
    const email = $('#loginEmail').value.trim();
    const password = $('#loginPassword').value;
    const d = await window.LeylaAuth.signInWithEmail(email, password);
    state.user = d.user;
    setStatus('#authStatus', 'Signed in. Opening your dashboard...', 'ok');
    location.href = '/dashboard';
  } catch (err) {
    setStatus('#authStatus', err.message || 'Could not sign in.', 'err');
    btn.disabled = false;
  }
});

$('#resetForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#resetSubmitBtn');
  try {
    btn.disabled = true;
    setStatus('#authStatus', 'Sending reset link...');
    const email = $('#resetEmail').value.trim();
    await window.LeylaAuth.sendPasswordReset(email);
    setStatus('#authStatus', 'Reset email sent. Check your inbox and open the link.', 'ok');
  } catch (err) {
    setStatus('#authStatus', err.message || 'Could not send reset email.', 'err');
  } finally {
    btn.disabled = false;
  }
});

$('#signupForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#signupSubmitBtn');
  try {
    if (!$('#consentBox').checked) {
      setStatus('#authStatus', 'Please accept the privacy consent to continue.', 'err');
      return;
    }
    btn.disabled = true;
    setStatus('#authStatus', 'Creating your account...');
    const displayName = $('#signupName').value.trim();
    const email = $('#signupEmail').value.trim();
    const password = $('#signupPassword').value;
    const d = await window.LeylaAuth.signUpWithEmail({ displayName, email, password, consent: true });
    if (d.needsEmailConfirmation) {
      setStatus('#authStatus', 'Account created! Please confirm the link sent to your email, then sign in.', 'ok');
      btn.disabled = false;
      return;
    }
    state.user = d.user;
    setStatus('#authStatus', 'Account ready. Opening your dashboard...', 'ok');
    location.href = '/dashboard';
  } catch (err) {
    setStatus('#authStatus', err.message || 'Could not create account.', 'err');
    btn.disabled = false;
  }
});

/* Hero interactive mood faces */
const HERO_MOODS = [
  ['Terrible', 9, 'That sounds really heavy. Come here. One breath at a time.'],
  ['Sad', 5, "I'm sorry it hurts today. You don't have to explain it all."],
  ['Okay', 1, 'Okay is a real answer. Want to talk, or just take a quiet breath?'],
  ['Good', 4, 'Good. Hold onto what made it feel steady today.'],
  ['Great', 7, 'Yes! Hold onto that feeling and celebrate the good moments.']
];

$$('#hf button').forEach((b) => {
  b.addEventListener('click', async () => {
    const k = Number(b.dataset.score);
    const m = HERO_MOODS[k];
    if (!m) return;
    $$('#hf button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true');
    const h = $('#hm');
    if (h) {
      h.src = `/assets/leyla-${m[1]}.webp`;
      h.classList.remove('pop');
      void h.offsetWidth;
      h.classList.add('pop');
    }
    $('#hn2').textContent = m[2];
    $('#hn1').textContent = 'I feel ' + m[0].toLowerCase() + '...';
    const nudge = $('#nudge');
    if (nudge) nudge.hidden = k > 1;
    navigator.vibrate?.(12);

    if (state.user) {
      try {
        await api('/api/mood', {
          method: 'POST',
          body: JSON.stringify({ score: k, entry_date: new Date().toISOString().slice(0, 10) })
        });
        showToast('Saved to your mood log');
      } catch {
        // ignore silent error on hero preview
      }
    }
  });
});

/* Breathing lamp */
let breathOn = false;
let breathTimer = null;
const PHASES = [
  ['Breathe in', 4000, 1],
  ['Hold', 4000, 1],
  ['Breathe out', 6000, 0]
];
function breathStep(i = 0) {
  if (!breathOn) return;
  const [label, dur, expand] = PHASES[i % 3];
  const lamp = $('#lamp');
  if (lamp) {
    lamp.style.setProperty('--t', dur + 'ms');
    lamp.classList.toggle('in', !!expand);
  }
  const bt = $('#bt');
  if (bt) bt.textContent = label;
  navigator.vibrate?.(25);
  breathTimer = setTimeout(() => breathStep(i + 1), dur);
}
const bb = $('#bb');
if (bb) {
  bb.addEventListener('click', () => {
    breathOn = !breathOn;
    clearTimeout(breathTimer);
    bb.textContent = breathOn ? 'Stop' : 'Start breathing';
    bb.setAttribute('aria-pressed', String(breathOn));
    if (breathOn) {
      breathStep(0);
    } else {
      $('#lamp')?.classList.remove('in');
      const bt = $('#bt');
      if (bt) bt.textContent = 'Ready?';
    }
  });
}

/* Print & Share */
$('#printHelpBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  window.print();
});

$('#share')?.addEventListener('click', async () => {
  const msg =
    "How are you, really? It's okay to talk. Free mental health support in India: Tele-MANAS 14416 or 1-800-891-4416. Emergency: 112. " +
    location.origin;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Leyla — Mental health support in India', text: msg, url: location.origin });
    } else {
      await navigator.clipboard.writeText(msg);
      $('#shm').textContent = 'Message copied. Paste it to someone you care about.';
      showToast('Copied');
    }
  } catch (e) {
    if (e.name !== 'AbortError') $('#shm').textContent = msg;
  }
});

/* Scroll tones, reveals & stars */
const root = document.documentElement;
const toneObserver = new IntersectionObserver(
  (es) => es.forEach((e) => e.isIntersecting && (root.dataset.tone = e.target.dataset.tone)),
  { rootMargin: '-48% 0px -48% 0px' }
);
$$('[data-tone]').forEach((s) => {
  if (s !== root) toneObserver.observe(s);
});

const revealObserver = new IntersectionObserver(
  (es) =>
    es.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        revealObserver.unobserve(e.target);
      }
    }),
  { threshold: 0.15 }
);
$$('.rv').forEach((e) => revealObserver.observe(e));

const stars = $('#stars');
if (stars && !stars.dataset.ready) {
  stars.dataset.ready = '1';
  for (let i = 0; i < 46; i++) {
    const s = document.createElement('i');
    s.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 100}%;animation-delay:${-Math.random() * 4}s;opacity:${0.3 + Math.random() * 0.6};transform:scale(${0.6 + Math.random()})`;
    stars.append(s);
  }
}

/* Helpline finder */
const FINDER_ITEMS = [
  ['I want to talk now', ['14416', '14416', 'Tele-MANAS (Govt of India). 24/7, free, 20+ languages'], 'I have been feeling low and need someone to talk to.'],
  ['I feel anxious / stressed', ['14416', '14416', 'Tele-MANAS. Counselling and referrals'], 'I am feeling anxious and overwhelmed lately.'],
  ['Thoughts of self-harm', ['112', '112', 'Emergency number. If you can, also call 14416'], 'I need urgent help. I am not safe right now.'],
  ['Substance / alcohol', ['14416', '14416', 'Tele-MANAS: counselling and links to care (or 14446 Nasha Mukt)'], 'I want help with alcohol or substance use.'],
  ['Child or student', ['14416', '14416', 'Tele-MANAS for young people and parents (or Manodarpan 844 844 0632)'], 'I am a student and stressed about studies and my mood.'],
  ['Unsafe at home (woman)', ['181', '181', 'Women Helpline. In immediate danger, call 112'], "I don't feel safe and I need support."],
  ['A child needs help', ['1098', '1098', 'Child Helpline (24 hours)'], "I'm worried about a child’s safety."],
  ['An older person', ['14567', '14567', 'Elderline, 8 am to 8 pm'], 'An older person needs support and someone to talk to.']
];

const fs = $('#fs');
if (fs) {
  fs.innerHTML = '';
  FINDER_ITEMS.forEach(([label, [dial, view, desc], quote], idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    const select = () => {
      $$('#fs button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const fr = $('#fr');
      if (fr) {
        fr.innerHTML = `<a class="num1" href="tel:${dial}">${view}</a><p>${desc}</p><p class="mu" style="margin-top:8px">You could begin with:</p><q>${quote}</q>`;
      }
    };
    b.addEventListener('click', select);
    fs.append(b);
    if (idx === 0) select();
  });
}

/* Word reveal */
const h1 = $('#h1');
if (h1) {
  h1.setAttribute('aria-label', h1.textContent.trim());
  let i = 0;
  (function walk(node) {
    [...node.childNodes].forEach((c) => {
      if (c.nodeType === 3) {
        const frag = document.createDocumentFragment();
        c.textContent.split(/(\s+)/).forEach((tok) => {
          if (!tok.trim()) {
            frag.append(tok);
            return;
          }
          const sp = document.createElement('span');
          sp.className = 'w';
          sp.style.setProperty('--i', i++);
          sp.setAttribute('aria-hidden', 'true');
          sp.textContent = tok;
          frag.append(sp);
        });
        c.replaceWith(frag);
      } else if (c.nodeType === 1 && c.tagName.toLowerCase() !== 'svg') {
        walk(c);
      }
    });
  })(h1);
}

/* Draggable stickers */
$$('.drag').forEach((el) => {
  let sx = 0, sy = 0, ox = 0, oy = 0;
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    sx = e.clientX;
    sy = e.clientY;
    el.classList.add('on');
    navigator.vibrate?.(8);
  });
  el.addEventListener('pointermove', (e) => {
    if (!el.classList.contains('on')) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    el.style.translate = `${ox + dx}px ${oy + dy}px`;
    el.style.rotate = Math.max(-14, Math.min(14, dx * 0.05)) + 'deg';
  });
  const up = (e) => {
    if (!el.classList.contains('on')) return;
    ox += e.clientX - sx;
    oy += e.clientY - sy;
    el.classList.remove('on');
    el.style.rotate = '';
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
});

/* Init session & URL params */
async function init() {
  try {
    const cfg = await window.LeylaAuth.getConfig();
    if (cfg.authMode === 'supabase') {
      await window.LeylaAuth.getSupabase();
      const forgotLink = $('#forgotPwLink');
      if (forgotLink) forgotLink.hidden = false;
      const oauthBlock = $('#oauthBlock');
      if (oauthBlock && cfg.googleAuthEnabled) oauthBlock.hidden = false;
    }
    const d = await api('/api/me');
    state.user = d.user;
    if (state.user && state.user.themePreference && state.user.themePreference !== 'auto') {
      root.setAttribute('data-theme', state.user.themePreference);
    }
  } catch {
    state.user = null;
  }
  updateHeaderUI();

  const params = new URLSearchParams(location.search);
  const authMode = params.get('auth');
  if (!state.user && (authMode === 'login' || authMode === 'signup')) {
    openAuthModal(authMode);
  }
}

init();
