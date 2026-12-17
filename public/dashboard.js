const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const MOOD_LABELS = ['Terrible', 'Sad', 'Okay', 'Good', 'Great'];
const CHAT_FACE = { crisis: 9, anxious: 5, tired: 8, low: 9, lonely: 9, good: 7, neutral: 2 };

const state = {
  user: null,
  stats: null,
  moodEntries: [],
  journalEntries: [],
  breathingSessions: [],
  safetyPlan: null,
  selectedMoodScore: null,
  selectedMoodTags: new Set(),
  editingJournalId: null,
  insightsRange: 7,
  chatLoaded: false,
  chatBusy: false
};

const toastEl = $('#toast');
function showToast(msg, ms = 2300) {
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

function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    credentials: 'same-origin',
    ...opts
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function applyTheme(pref) {
  const root = document.documentElement;
  if (pref === 'light' || pref === 'dark') {
    root.setAttribute('data-theme', pref);
  } else {
    root.removeAttribute('data-theme');
  }
  const btn = $('#themeToggleBtn');
  if (btn) {
    const label = pref === 'dark' ? 'Dark' : pref === 'light' ? 'Light' : 'Auto';
    btn.textContent = `Theme: ${label}`;
  }
}

/* Navigation */
function openTab(tabName) {
  $$('#sideNav button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tabName ? 'page' : 'false'));
  $$('.panel').forEach((p) => {
    p.hidden = p.id !== `panel-${tabName}`;
  });
  if (tabName === 'talk' && !state.chatLoaded) {
    loadChatHistory();
  }
  $('#sidebar')?.classList.remove('open');
  $('#sideBackdrop')?.classList.remove('open');
  history.replaceState(null, '', `#${tabName}`);
}

$$('#sideNav button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
$$('[data-jump]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.jump)));
$('#openSideBtn')?.addEventListener('click', () => {
  $('#sidebar')?.classList.add('open');
  $('#sideBackdrop')?.classList.add('open');
});
$('#closeSideBtn')?.addEventListener('click', () => {
  $('#sidebar')?.classList.remove('open');
  $('#sideBackdrop')?.classList.remove('open');
});
$('#sideBackdrop')?.addEventListener('click', () => {
  $('#sidebar')?.classList.remove('open');
  $('#sideBackdrop')?.classList.remove('open');
});

/* Greeting & KPIs */
function renderHeaderAndKpis() {
  const u = state.user;
  const s = state.stats || {};
  if (!u) return;

  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = u.displayName || u.email.split('@')[0];
  $('#greetingHeading').textContent = `${part}, ${name}`;
  $('#todayDateLabel').textContent = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  $('#dashUserChip').textContent = u.email;
  applyTheme(u.themePreference || 'auto');

  const streak = Number(s.streakDays || 0);
  $('#kpiStreak').textContent = `${streak} ${streak === 1 ? 'day' : 'days'}`;

  if (s.avgMood7d !== null && s.avgMood7d !== undefined) {
    const idx = Math.max(0, Math.min(4, Math.round(Number(s.avgMood7d))));
    $('#kpiAvgMood').textContent = `${(Number(s.avgMood7d) + 1).toFixed(1)} / 5`;
    $('#kpiAvgNote').textContent = `Mostly ${MOOD_LABELS[idx].toLowerCase()} this week`;
  } else {
    $('#kpiAvgMood').textContent = '—';
    $('#kpiAvgNote').textContent = 'No check-ins in the last 7 days';
  }

  const totalJ = Number(s.totalJournals || 0);
  $('#kpiJournals').textContent = String(totalJ);
  $('#kpiJournalNote').textContent = totalJ ? 'Saved in your private notebook' : 'Write your first entry';

  const mins = Number(s.breathingMinutes || 0);
  const sessCount = Number(s.breathingSessions || 0);
  $('#kpiBreath').textContent = `${mins} min`;
  $('#kpiBreathNote').textContent = `${sessCount} ${sessCount === 1 ? 'session' : 'sessions'} completed`;
}

/* Today's Mood Check-in */
function hydrateTodayMood() {
  const today = todayISO();
  const existing = state.moodEntries.find((m) => m.entry_date === today);
  if (existing) {
    state.selectedMoodScore = Number(existing.score);
    state.selectedMoodTags = new Set(Array.isArray(existing.tags) ? existing.tags : []);
    $('#moodNoteInput').value = existing.note || '';
    $('#todayMoodBadge').textContent = `Logged: ${existing.label}`;
  } else {
    state.selectedMoodScore = null;
    state.selectedMoodTags = new Set();
    $('#moodNoteInput').value = '';
    $('#todayMoodBadge').textContent = 'Not logged today';
  }
  syncMoodPickerUI();
}

function syncMoodPickerUI() {
  $$('#overviewMoodPicker button').forEach((b) => {
    const s = Number(b.dataset.score);
    b.setAttribute('aria-pressed', String(s === state.selectedMoodScore));
  });
  $$('#moodTagPills button').forEach((b) => {
    b.setAttribute('aria-pressed', String(state.selectedMoodTags.has(b.dataset.tag)));
  });
  const nudge = $('#overviewMoodNudge');
  if (nudge) nudge.hidden = !(state.selectedMoodScore !== null && state.selectedMoodScore <= 1);
}

$$('#overviewMoodPicker button').forEach((b) => {
  b.addEventListener('click', () => {
    state.selectedMoodScore = Number(b.dataset.score);
    syncMoodPickerUI();
    navigator.vibrate?.(10);
  });
});

$$('#moodTagPills button').forEach((b) => {
  b.addEventListener('click', () => {
    const tag = b.dataset.tag;
    if (state.selectedMoodTags.has(tag)) state.selectedMoodTags.delete(tag);
    else state.selectedMoodTags.add(tag);
    syncMoodPickerUI();
  });
});

$('#saveMoodBtn')?.addEventListener('click', async () => {
  if (state.selectedMoodScore === null) {
    setStatus('#moodSaveStatus', 'Pick a mood face first.', 'err');
    return;
  }
  const btn = $('#saveMoodBtn');
  try {
    btn.disabled = true;
    setStatus('#moodSaveStatus', 'Saving...');
    await api('/api/mood', {
      method: 'POST',
      body: JSON.stringify({
        score: state.selectedMoodScore,
        entry_date: todayISO(),
        note: $('#moodNoteInput').value.trim(),
        tags: [...state.selectedMoodTags]
      })
    });
    setStatus('#moodSaveStatus', 'Saved.', 'ok');
    showToast('Mood check-in saved');
    await loadDashboard();
  } catch (err) {
    setStatus('#moodSaveStatus', err.message || 'Could not save mood.', 'err');
  } finally {
    btn.disabled = false;
  }
});

/* Mood Chart & Insights */
function renderMoodChart(containerId, daysCount) {
  const box = $(containerId);
  if (!box) return;

  const cutoff = new Date(Date.now() - (daysCount - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const points = state.moodEntries
    .filter((m) => m.entry_date >= cutoff)
    .slice()
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date));

  if (!points.length) {
    box.innerHTML = `<div class="empty-box"><p>No mood check-ins recorded in the last ${daysCount} days yet.</p><p class="mu" style="font-size:.9rem;margin-top:4px">Pick how you feel today in Overview to start your real mood timeline.</p></div>`;
    return;
  }

  const W = 560;
  const H = 220;
  const left = 54;
  const right = 540;
  const yOf = (score) => 182 - Number(score) * 38;
  const xOf = (idx) => (points.length === 1 ? (left + right) / 2 : left + idx * ((right - left) / (points.length - 1)));

  const grid = MOOD_LABELS.map(
    (lbl, i) =>
      `<text x="0" y="${yOf(i) + 4}">${lbl.slice(0, 3)}</text><line x1="46" x2="548" y1="${yOf(i)}" y2="${yOf(i)}" stroke="var(--ln)" stroke-dasharray="3 6"/>`
  ).join('');

  const xLabels = points
    .filter((_, idx) => points.length <= 8 || idx === 0 || idx === points.length - 1 || idx % Math.ceil(points.length / 6) === 0)
    .map((pt) => {
      const idx = points.indexOf(pt);
      const shortDate = new Date(pt.entry_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      return `<text x="${xOf(idx) - 16}" y="210">${escapeHtml(shortDate)}</text>`;
    })
    .join('');

  let pathD = '';
  if (points.length > 1) {
    pathD = `M${xOf(0)} ${yOf(points[0].score)}`;
    for (let i = 1; i < points.length; i++) {
      const h = (xOf(i) - xOf(i - 1)) / 2;
      pathD += `C${xOf(i - 1) + h} ${yOf(points[i - 1].score)} ${xOf(i) - h} ${yOf(points[i].score)} ${xOf(i)} ${yOf(points[i].score)}`;
    }
  }

  const circles = points
    .map((pt, idx) => {
      const d = new Date(pt.entry_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      return `<circle cx="${xOf(idx)}" cy="${yOf(pt.score)}" r="6" fill="var(--card)" stroke="var(--ac)" stroke-width="3"><title>${escapeHtml(d)}: ${escapeHtml(pt.label)}${pt.note ? ' — ' + escapeHtml(pt.note) : ''}</title></circle>`;
    })
    .join('');

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mood history chart">
    ${grid}
    ${xLabels}
    ${pathD ? `<path d="${pathD}" fill="none" stroke="var(--ink)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${circles}
  </svg>`;
}

function renderInsights() {
  renderMoodChart('#insightsChartBox', state.insightsRange);

  const distBox = $('#moodDistList');
  const logBox = $('#moodLogList');
  const total = state.moodEntries.length;

  if (distBox) {
    if (!total) {
      distBox.innerHTML = '<div class="empty-box">Log check-ins to see your mood breakdown.</div>';
    } else {
      const counts = [0, 0, 0, 0, 0];
      state.moodEntries.forEach((m) => {
        if (m.score >= 0 && m.score <= 4) counts[m.score]++;
      });
      distBox.innerHTML = [4, 3, 2, 1, 0]
        .map((score) => {
          const c = counts[score];
          const pct = Math.round((c / total) * 100);
          return `<div class="dist-row">
            <span>${MOOD_LABELS[score]}</span>
            <div class="dist-track"><div class="dist-fill" style="width:${pct}%"></div></div>
            <span>${c}</span>
          </div>`;
        })
        .join('');
    }
  }

  if (logBox) {
    if (!total) {
      logBox.innerHTML = '<div class="empty-box">No mood check-ins recorded yet.</div>';
    } else {
      logBox.innerHTML = state.moodEntries
        .slice(0, 15)
        .map((m) => {
          const tagsHtml = (m.tags || []).map((t) => `<span class="badge">${escapeHtml(t)}</span>`).join(' ');
          return `<div class="entry-item">
            <div class="entry-item-head">
              <strong>${escapeHtml(m.label)} · ${escapeHtml(m.entry_date)}</strong>
              <button class="btn sm ghost" type="button" data-del-mood="${escapeHtml(m.entry_date)}">Remove</button>
            </div>
            ${m.note ? `<p class="mu">${escapeHtml(m.note)}</p>` : ''}
            ${tagsHtml ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${tagsHtml}</div>` : ''}
          </div>`;
        })
        .join('');
      logBox.querySelectorAll('[data-del-mood]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api(`/api/mood/${encodeURIComponent(btn.dataset.delMood)}`, { method: 'DELETE' });
          showToast('Check-in removed');
          await loadDashboard();
        });
      });
    }
  }
}

$('#range7Btn')?.addEventListener('click', () => {
  state.insightsRange = 7;
  renderMoodChart('#insightsChartBox', 7);
});
$('#range30Btn')?.addEventListener('click', () => {
  state.insightsRange = 30;
  renderMoodChart('#insightsChartBox', 30);
});

/* Journal */
function updateWordCount() {
  const txt = $('#journalBodyInput')?.value.trim() || '';
  const words = txt ? txt.split(/\s+/).length : 0;
  const el = $('#journalWordCount');
  if (el) el.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
}
$('#journalBodyInput')?.addEventListener('input', updateWordCount);

$$('#journalPrompts button').forEach((b) => {
  b.addEventListener('click', () => {
    const body = $('#journalBodyInput');
    if (!body) return;
    body.value = body.value ? `${body.value.trim()}\n\n${b.dataset.prompt} ` : `${b.dataset.prompt} `;
    body.focus();
    updateWordCount();
  });
});

function resetJournalEditor() {
  state.editingJournalId = null;
  $('#journalEditorHeading').textContent = 'New journal page';
  $('#journalTitleInput').value = '';
  $('#journalMoodSelect').value = '';
  $('#journalBodyInput').value = '';
  $('#journalSaveBtn').textContent = 'Save page';
  $('#journalCancelEditBtn').hidden = true;
  updateWordCount();
}

$('#journalCancelEditBtn')?.addEventListener('click', resetJournalEditor);

function renderJournalList() {
  const list = $('#journalList');
  if (!list) return;
  const query = ($('#journalSearchInput')?.value || '').trim().toLowerCase();
  const filtered = state.journalEntries.filter(
    (e) =>
      !query ||
      (e.title || '').toLowerCase().includes(query) ||
      (e.content || '').toLowerCase().includes(query) ||
      (e.mood || '').toLowerCase().includes(query)
  );
  $('#journalCountBadge').textContent = `${state.journalEntries.length} ${state.journalEntries.length === 1 ? 'entry' : 'entries'}`;

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-box">${query ? 'No entries match your search.' : 'Your notebook is ready. Write your first page on the left.'}</div>`;
    return;
  }

  list.innerHTML = filtered
    .map((e) => {
      const dt = new Date(e.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      return `<article class="entry-item">
        <div class="entry-item-head">
          <div>
            <strong>${escapeHtml(e.title || 'Untitled entry')}</strong>
            <div class="dash-sub">${escapeHtml(dt)} ${e.mood ? `· <span class="badge">${escapeHtml(e.mood)}</span>` : ''}</div>
          </div>
          <div class="entry-actions">
            <button class="btn sm ghost" type="button" data-edit-jnl="${escapeHtml(e.id)}">Edit</button>
            <button class="btn sm ghost" type="button" data-del-jnl="${escapeHtml(e.id)}">Delete</button>
          </div>
        </div>
        <p style="white-space:pre-wrap;margin-top:8px">${escapeHtml(e.content)}</p>
      </article>`;
    })
    .join('');

  list.querySelectorAll('[data-edit-jnl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = state.journalEntries.find((x) => x.id === btn.dataset.editJnl);
      if (!entry) return;
      state.editingJournalId = entry.id;
      $('#journalEditorHeading').textContent = 'Edit journal page';
      $('#journalTitleInput').value = entry.title || '';
      $('#journalMoodSelect').value = entry.mood || '';
      $('#journalBodyInput').value = entry.content || '';
      $('#journalSaveBtn').textContent = 'Update page';
      $('#journalCancelEditBtn').hidden = false;
      updateWordCount();
      $('#journalBodyInput').focus();
    });
  });

  list.querySelectorAll('[data-del-jnl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/journal/${encodeURIComponent(btn.dataset.delJnl)}`, { method: 'DELETE' });
      if (state.editingJournalId === btn.dataset.delJnl) resetJournalEditor();
      showToast('Entry deleted');
      await loadDashboard();
    });
  });
}

$('#journalSearchInput')?.addEventListener('input', renderJournalList);

$('#journalSaveBtn')?.addEventListener('click', async () => {
  const title = $('#journalTitleInput').value.trim();
  const mood = $('#journalMoodSelect').value;
  const content = $('#journalBodyInput').value.trim();
  if (!content) {
    setStatus('#journalFormStatus', 'Write something before saving.', 'err');
    return;
  }
  const btn = $('#journalSaveBtn');
  try {
    btn.disabled = true;
    setStatus('#journalFormStatus', 'Saving...');
    if (state.editingJournalId) {
      await api(`/api/journal/${encodeURIComponent(state.editingJournalId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, mood, content })
      });
      showToast('Journal updated');
    } else {
      await api('/api/journal', { method: 'POST', body: JSON.stringify({ title, mood, content }) });
      showToast('Journal saved');
    }
    resetJournalEditor();
    setStatus('#journalFormStatus', 'Saved.', 'ok');
    await loadDashboard();
  } catch (err) {
    setStatus('#journalFormStatus', err.message || 'Could not save entry.', 'err');
  } finally {
    btn.disabled = false;
  }
});

$('#quickJournalSaveBtn')?.addEventListener('click', async () => {
  const content = $('#quickJournalInput').value.trim();
  if (!content) {
    setStatus('#quickJournalStatus', 'Write a quick reflection first.', 'err');
    return;
  }
  const btn = $('#quickJournalSaveBtn');
  try {
    btn.disabled = true;
    await api('/api/journal', { method: 'POST', body: JSON.stringify({ title: 'Daily reflection', content }) });
    $('#quickJournalInput').value = '';
    setStatus('#quickJournalStatus', 'Saved to your journal.', 'ok');
    showToast('Reflection saved');
    await loadDashboard();
  } catch (err) {
    setStatus('#quickJournalStatus', err.message || 'Save failed.', 'err');
  } finally {
    btn.disabled = false;
  }
});

/* Talk with Leyla */
function appendChatMessage(role, content, createdAt, isCrisis = false) {
  const log = $('#chatLog');
  if (!log) return;
  const div = document.createElement('div');
  div.className = `msg ${role === 'user' ? 'usr' : 'bot'}`;
  const timeStr = createdAt
    ? new Date(createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    : '';
  div.innerHTML = `${escapeHtml(content)}${timeStr ? `<span class="msg-time">${escapeHtml(timeStr)}</span>` : ''}`;
  log.append(div);

  if (isCrisis) {
    const crisis = document.createElement('div');
    crisis.className = 'msg bot crisis-card';
    crisis.innerHTML = `<strong style="display:block;margin-bottom:8px">Immediate human support (India, free &amp; verified)</strong>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn sm" href="tel:14416">Call Tele-MANAS 14416</a>
        <a class="btn sm q" href="tel:18008914416">1-800-891-4416</a>
        <a class="btn sm danger" href="tel:112">Call 112</a>
      </div>`;
    log.append(crisis);
  }
  log.scrollTop = log.scrollHeight;
}

async function loadChatHistory() {
  try {
    const d = await api('/api/chat');
    state.chatLoaded = true;
    const log = $('#chatLog');
    log.innerHTML = '';
    const msgs = d.messages || [];
    if (!msgs.length) {
      appendChatMessage('assistant', "Hi, I'm Leyla. Take your time—what's on your mind today?", new Date().toISOString(), false);
      return;
    }
    msgs.forEach((m) => {
      const crisis = !!(m.meta && m.meta.crisis);
      appendChatMessage(m.role, m.content, m.created_at, crisis);
    });
    const lastBot = [...msgs].reverse().find((m) => m.role === 'assistant');
    if (lastBot && lastBot.meta && lastBot.meta.mood) {
      $('#chatLeylaImg').src = `/assets/leyla-${CHAT_FACE[lastBot.meta.mood] || 2}.webp`;
    }
  } catch {
    showToast('Could not load chat history');
  }
}

async function sendChatMessage(text) {
  const clean = text.trim();
  if (!clean || state.chatBusy) return;
  state.chatBusy = true;
  $('#chatSendBtn').disabled = true;
  appendChatMessage('user', clean, new Date().toISOString(), false);
  $('#chatLeylaImg').src = '/assets/leyla-3.webp';
  try {
    const d = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message: clean }) });
    $('#chatLeylaImg').src = `/assets/leyla-${CHAT_FACE[d.mood] || 2}.webp`;
    appendChatMessage('assistant', d.reply, d.created_at, !!d.crisis);
  } catch (err) {
    showToast(err.message || 'Message failed');
  } finally {
    state.chatBusy = false;
    $('#chatSendBtn').disabled = false;
  }
}

$('#chatForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chatInput');
  const val = input.value;
  input.value = '';
  sendChatMessage(val);
});

$$('#chatPrompts button').forEach((b) => {
  b.addEventListener('click', () => sendChatMessage(b.dataset.msg));
});

$('#clearChatBtn')?.addEventListener('click', async () => {
  await api('/api/chat', { method: 'DELETE' });
  $('#chatLog').innerHTML = '';
  appendChatMessage('assistant', "Thread cleared. Whenever you're ready, I'm listening.", new Date().toISOString(), false);
  showToast('Conversation cleared');
});

/* Breathing & Grounding */
const BREATH_PATTERNS = {
  '4-4-6': [
    ['Breathe in', 4000, 1],
    ['Hold', 4000, 1],
    ['Breathe out', 6000, 0]
  ],
  '4-4-4-4': [
    ['Breathe in', 4000, 1],
    ['Hold', 4000, 1],
    ['Breathe out', 4000, 0],
    ['Hold', 4000, 0]
  ],
  '4-7-8': [
    ['Breathe in', 4000, 1],
    ['Hold', 7000, 1],
    ['Breathe out', 8000, 0]
  ]
};

let breathRunning = false;
let breathTimeout = null;
let breathTick = null;
let breathStartedAt = 0;
let breathCycles = 0;

function playSoftChime() {
  if (!$('#breathChimeToggle')?.checked) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!playSoftChime._ctx) playSoftChime._ctx = new AudioCtx();
    const ctx = playSoftChime._ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 396;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch {
    // ignore audio errors
  }
}

function runBreathStep(patternKey, stepIdx = 0) {
  if (!breathRunning) return;
  const steps = BREATH_PATTERNS[patternKey] || BREATH_PATTERNS['4-4-6'];
  if (stepIdx > 0 && stepIdx % steps.length === 0) breathCycles++;
  const [label, ms, expand] = steps[stepIdx % steps.length];
  const lamp = $('#dashLamp');
  lamp.style.setProperty('--t', ms + 'ms');
  lamp.classList.toggle('in', !!expand);
  $('#dashBreathText').textContent = label;
  playSoftChime();
  navigator.vibrate?.(20);
  breathTimeout = setTimeout(() => runBreathStep(patternKey, stepIdx + 1), ms);
}

async function stopAndSaveBreathing() {
  breathRunning = false;
  clearTimeout(breathTimeout);
  clearInterval(breathTick);
  $('#dashLamp').classList.remove('in');
  $('#dashBreathText').textContent = 'Ready?';
  $('#dashBreathBtn').textContent = 'Start session';
  const elapsed = Math.round((Date.now() - breathStartedAt) / 1000);
  if (elapsed >= 10) {
    try {
      const pattern = $('#breathPatternSelect').value;
      await api('/api/breathing', {
        method: 'POST',
        body: JSON.stringify({ pattern, durationSeconds: elapsed, cycles: Math.max(1, breathCycles) })
      });
      setStatus('#breathStatus', `Saved ${elapsed}s breathing session.`, 'ok');
      showToast('Breathing session logged');
      await loadDashboard();
    } catch (err) {
      setStatus('#breathStatus', err.message || 'Could not log session.', 'err');
    }
  }
}

$('#dashBreathBtn')?.addEventListener('click', () => {
  if (breathRunning) {
    stopAndSaveBreathing();
    return;
  }
  breathRunning = true;
  breathCycles = 0;
  breathStartedAt = Date.now();
  $('#dashBreathBtn').textContent = 'Finish & save session';
  setStatus('#breathStatus', '');
  const patternKey = $('#breathPatternSelect').value;
  breathTick = setInterval(() => {
    const sec = Math.round((Date.now() - breathStartedAt) / 1000);
    $('#dashBreathMeta').textContent = `${breathCycles} ${breathCycles === 1 ? 'cycle' : 'cycles'} · ${sec}s`;
  }, 500);
  runBreathStep(patternKey, 0);
});

$('#resetGroundBtn')?.addEventListener('click', () => {
  $$('#groundChecklist input[type=checkbox]').forEach((c) => {
    c.checked = false;
  });
});

function renderBreathingHistory() {
  const box = $('#breathingHistoryList');
  if (!box) return;
  if (!state.breathingSessions.length) {
    box.innerHTML = '<div class="empty-box">Complete a 10+ second breathing session to record your mindful minutes.</div>';
    return;
  }
  box.innerHTML = state.breathingSessions
    .slice(0, 6)
    .map((s) => {
      const dt = new Date(s.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      return `<div class="entry-item">
        <strong>${escapeHtml(s.pattern)} · ${s.duration_seconds}s</strong>
        <div class="dash-sub">${escapeHtml(dt)} · ${s.cycles} cycles</div>
      </div>`;
    })
    .join('');
}

/* Safety Plan */
function renderSafetyPlan() {
  const sp = state.safetyPlan || {};
  $('#spWarnings').value = sp.warning_signs || '';
  $('#spCoping').value = sp.coping_strategies || '';
  $('#spContacts').value = sp.trusted_contacts || '';
  $('#spEnvironment').value = sp.safe_environment || '';
}

$('#saveSafetyPlanBtn')?.addEventListener('click', async () => {
  const btn = $('#saveSafetyPlanBtn');
  try {
    btn.disabled = true;
    setStatus('#safetyPlanStatus', 'Saving...');
    const d = await api('/api/safety-plan', {
      method: 'PUT',
      body: JSON.stringify({
        warning_signs: $('#spWarnings').value.trim(),
        coping_strategies: $('#spCoping').value.trim(),
        trusted_contacts: $('#spContacts').value.trim(),
        safe_environment: $('#spEnvironment').value.trim()
      })
    });
    state.safetyPlan = d.safetyPlan;
    setStatus('#safetyPlanStatus', 'Safety plan saved.', 'ok');
    showToast('Safety plan saved');
  } catch (err) {
    setStatus('#safetyPlanStatus', err.message || 'Save failed.', 'err');
  } finally {
    btn.disabled = false;
  }
});

$('#dashPrintCardBtn')?.addEventListener('click', () => window.print());

/* Account & Privacy */
function renderSettings() {
  if (!state.user) return;
  $('#profEmail').value = state.user.email || '';
  $('#profName').value = state.user.displayName || '';
  $('#profTheme').value = state.user.themePreference || 'auto';
}

$('#themeToggleBtn')?.addEventListener('click', async () => {
  if (!state.user) return;
  const order = ['auto', 'light', 'dark'];
  const cur = state.user.themePreference || 'auto';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  try {
    const d = await api('/api/me', { method: 'PATCH', body: JSON.stringify({ themePreference: next }) });
    state.user = d.user;
    applyTheme(next);
    renderSettings();
    showToast(`Theme set to ${next}`);
  } catch {
    showToast('Could not save theme');
  }
});

$('#profileForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const d = await api('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: $('#profName').value.trim(),
        themePreference: $('#profTheme').value
      })
    });
    state.user = d.user;
    renderHeaderAndKpis();
    setStatus('#profileStatus', 'Profile updated.', 'ok');
    showToast('Profile saved');
  } catch (err) {
    setStatus('#profileStatus', err.message || 'Update failed.', 'err');
  }
});

$('#passwordForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: $('#curPwInput').value,
        newPassword: $('#newPwInput').value
      })
    });
    $('#curPwInput').value = '';
    $('#newPwInput').value = '';
    setStatus('#pwStatus', 'Password updated. Other sessions signed out.', 'ok');
    showToast('Password updated');
  } catch (err) {
    setStatus('#pwStatus', err.message || 'Could not update password.', 'err');
  }
});

$('#exportBtn')?.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/export', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'leyla-data-export.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Export downloaded');
  } catch (err) {
    showToast(err.message || 'Export failed');
  }
});

$('#logoutBtn')?.addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  location.href = '/';
});

$('#logoutAllBtn')?.addEventListener('click', async () => {
  await api('/api/auth/logout-all', { method: 'POST' });
  location.href = '/';
});

$('#deleteAccountBtn')?.addEventListener('click', async () => {
  if ($('#deleteConfirmInput').value.trim() !== 'DELETE') {
    setStatus('#deleteStatus', 'Please type DELETE in all caps to confirm.', 'err');
    return;
  }
  try {
    await api('/api/me', { method: 'DELETE' });
    location.href = '/';
  } catch (err) {
    setStatus('#deleteStatus', err.message || 'Deletion failed.', 'err');
  }
});

/* Initial data load */
async function loadDashboard() {
  try {
    const d = await api('/api/dashboard');
    state.user = d.user;
    state.stats = d.stats;
    state.moodEntries = d.moodEntries || [];
    state.journalEntries = d.journalEntries || [];
    state.breathingSessions = d.breathingSessions || [];
    state.safetyPlan = d.safetyPlan || {};

    renderHeaderAndKpis();
    hydrateTodayMood();
    renderMoodChart('#overviewChartBox', 7);
    renderJournalList();
    renderInsights();
    renderBreathingHistory();
    renderSafetyPlan();
    renderSettings();
  } catch (err) {
    if (err.status === 401) {
      location.replace('/?auth=login');
      return;
    }
    showToast(err.message || 'Failed to load dashboard');
  }
}

async function init() {
  const hashTab = (location.hash || '').replace('#', '');
  const validTabs = new Set(['overview', 'talk', 'journal', 'mood', 'breathe', 'safety', 'settings']);
  await loadDashboard();
  if (validTabs.has(hashTab)) {
    openTab(hashTab);
  }
}

init();
