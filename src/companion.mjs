const CRISIS_RE =
  /suicid|kill myself|end my life|want to die|self[\s-]?harm|hurt(ing)? myself|cut(ting)? myself|end it all|don'?t want to (live|be alive)|can'?t go on|no reason to live|better off dead|overdose|marna chaht|jeene ka mann/i;

const TOPIC_RULES = [
  {
    mood: 'neutral',
    re: /^(hi|hello|hey|namaste|good morning|good afternoon|good evening|hii+|yo|hola)\b/i,
    replies: [
      "Hi, I'm Leyla. I'm glad you're here—how has your day been feeling so far?",
      "Hello! Take a slow breath and settle in. What's on your mind right now—stress, sleep, something that happened today, or just checking in?",
      "Hey there. No need to have everything sorted out to start talking. How are you feeling in this moment?"
    ]
  },
  {
    mood: 'neutral',
    re: /how are you|who are you|what can you do|help me|what is leyla|features/i,
    replies: [
      "I'm Leyla, your calm wellness companion. You can talk through whatever's weighing on you, try a quick 4-4-6 breathing or 5-4-3-2-1 grounding exercise, log your daily mood, journal privately, or find verified free Indian helplines like Tele-MANAS (14416). What would feel most useful right now?",
      "I'm doing steady and I'm here to listen. Think of this space as a quiet corner to untangle thoughts, practise breathing, or build small daily habits. What's been taking up the most space in your head lately?"
    ]
  },
  {
    mood: 'anxious',
    re: /breath|ground|calm down|relax|exercise|technique|panic attack|chest tight/i,
    replies: [
      "Let's do a quick reset right now: breathe in slowly for 4 seconds, hold gently for 4 seconds, and exhale softly for 6 seconds. Repeat that three times—you can also open the Breathe & Ground tab for the guided lamp. How does your body feel after one round?",
      "Try the 5-4-3-2-1 grounding reset with me: name 5 things you can see, 4 things you can touch, 3 sounds you hear, 2 scents, and 1 slow sip of water or deep breath. Which sense feels easiest to notice right now?"
    ]
  },
  {
    mood: 'anxious',
    re: /anxi|stress|worr|nervous|panic|overthink|scared|afraid|overwhelm|exam|study|deadline|pressure|heart racing|work|job|career|office/i,
    replies: [
      "That sounds heavy to carry. When everything piles up at once, your mind tries to solve tomorrow's problems tonight. Let's shrink it down: what is one small piece you can handle—or intentionally set down—for the next hour?",
      "Stress and pressure can make every thought feel urgent. Drop your shoulders, unclench your jaw, and take one slow 4-4-6 breath. What's the main thing creating pressure for you right now?",
      "You don't have to solve the whole week tonight. If you pick just one manageable step—even writing a 2-line plan or taking a 10-minute break—what would give you the most relief?"
    ]
  },
  {
    mood: 'tired',
    re: /sleep|tired|insomnia|awake|exhaust|can'?t sleep|fatigue|burnout|burnt out|drained|lazy|procrastinat|motivation/i,
    replies: [
      "A tired mind gets much louder at night. If you can, dim your screen, relax your shoulders, and try 4-7-8 breathing (in 4s, hold 7s, out 8s) without forcing sleep. What's still spinning in your head?",
      "Exhaustion and burnout make even tiny tasks feel like climbing a hill. You don't have to push at 100% today—what's one small basic care step (water, food, rest, or stepping away from screens) you can give yourself tonight?",
      "When energy is low, gentle action works better than self-criticism. What has been draining you most over the past few days?"
    ]
  },
  {
    mood: 'lonely',
    re: /lonely|alone|no one|isolat|left out|nobody|disconnected|miss(ing)? someone|abandoned|relationship|breakup|family|parents|friend/i,
    replies: [
      "Feeling disconnected or navigating strained relationships can hurt deeply. You deserve steady care and people who listen without lecturing. What happened—or what do you wish the people around you understood?",
      "I'm glad you said that out loud here instead of holding it in alone. Who is one person in your life—even if you haven't texted in a while—who feels safe for a low-pressure check-in?",
      "Relationship and family tension takes real emotional energy. Would it help to talk through what's weighing on you, or write down what you're feeling in your journal first?"
    ]
  },
  {
    mood: 'low',
    re: /angry|anger|mad|furious|frustrat|irritat|annoy|unfair|hate/i,
    replies: [
      "Frustration and anger usually mean a boundary was crossed or you've been carrying too much for too long. Before reacting, try shaking out your hands or taking three slow exhales. What triggered it today?",
      "It makes sense to feel frustrated when things feel unfair or out of your control. Want to vent here without filtering yourself, or look at one boundary you need right now?"
    ]
  },
  {
    mood: 'low',
    re: /\bsad\b|cry|hopeless|empty|bad day|\blow\b|depress|broken|hurt|grief|miss|guilt|shame|worthless|numb|helpline|therap|counsell/i,
    replies: [
      "I'm really glad you told me. You don't have to put on a brave face or explain everything neatly. What was the hardest moment of today?",
      "Heavy days take real energy just to get through. Be gentle with yourself tonight—even getting through today counts. Want to share a little more about what's hurting?",
      "It's okay if things feel tender or foggy right now. If this heaviness has been lingering for two weeks or more, talking free and confidentially with a counsellor on Tele-MANAS (14416 or 1-800-891-4416) can be a real relief."
    ]
  },
  {
    mood: 'good',
    re: /happy|great|good|excited|proud|better|relief|relieved|calm|grateful|peaceful|hopeful|thank|awesome|nice/i,
    replies: [
      "That's genuinely lovely to hear. Noticing what works helps build steadiness for harder days too—what helped create that lighter feeling today?",
      "I'm really glad things feel steadier right now. Would you like to save a quick note about this moment in your journal so future-you can look back on it?",
      "You're very welcome. Take care of yourself today, and remember this space is always here whenever you want to check in."
    ]
  },
  {
    mood: 'neutral',
    re: /^(yes|yeah|yep|ok|okay|sure|alright|tell me more|continue|go on|what should i do|maybe|idk|not sure)\b/i,
    replies: [
      "Let's take it one small step at a time. Try this right now: name the single biggest thing on your mind in one short sentence, then pick one tiny 5-minute action—a glass of water, writing three lines in your journal, or three slow 4-4-6 breaths. Which feels most doable?",
      "No rush at all. When things feel unclear, checking in with basics helps: have you had water, eaten recently, or stepped away from noise today? We can talk through whatever feels closest to the surface."
    ]
  }
];

const GENERAL_REPLIES = [
  "I'm here and listening. Take your time—if you put what you're carrying right now into one honest sentence, what would it be?",
  "Thank you for sharing that with me. How has that been affecting your mood, sleep, or energy today?",
  "You don't have to edit your thoughts here. Would it help to talk through what happened, try a 4-4-6 breathing reset, or turn this into a short journal reflection?",
  "That makes sense to think about. What part of this feels most within your control right now, even if it's very small?"
];

const SYSTEM_PROMPT = `You are Leyla, a warm, calm, non-clinical mental wellness companion designed for people in India.
Guidelines:
- Keep responses concise (2-4 empathetic, grounded sentences), warm, and practical.
- Never claim to be a therapist, doctor, or counsellor, and never diagnose or prescribe medication.
- Validate feelings without lecturing, toxic positivity, or comparisons.
- Encourage small, gentle grounding steps or journaling when appropriate.
- If the user expresses ongoing distress (2+ weeks) or wants professional support, mention India's free 24/7 Tele-MANAS helpline (14416 or 1-800-891-4416).
- If there is any hint of self-harm or immediate danger, immediately provide Tele-MANAS (14416 / 1-800-891-4416) and Emergency (112).`;

function cleanEnv(name) {
  let v = String(process.env[name] || '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

export function getAiProvider() {
  if (cleanEnv('GEMINI_API_KEY')) return 'gemini';
  if (cleanEnv('OPENAI_API_KEY')) return 'openai';
  return 'builtin';
}

function classifyMood(text) {
  const m = String(text || '');
  if (CRISIS_RE.test(m)) return 'crisis';
  for (const rule of TOPIC_RULES) {
    if (rule.re.test(m)) return rule.mood;
  }
  return 'neutral';
}

function pickNonRepeating(options, lastReply) {
  if (!options.length) return GENERAL_REPLIES[0];
  const filtered = options.filter((o) => o !== lastReply);
  const pool = filtered.length ? filtered : options;
  return pool[Math.floor(Math.random() * pool.length)];
}

let cachedGeminiModel = null;
let cachedGeminiModelAt = 0;

async function discoverGeminiModels(apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    const list = (data?.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((name) => name && !/embedding|tts|image|imagen|veo|aqa|robotics|audio|computer-use/i.test(name));

    list.sort((a, b) => {
      const score = (n) =>
        (n === 'gemini-flash-latest' ? 100 : 0) +
        (/flash/i.test(n) ? 50 : 0) +
        (/lite/i.test(n) ? -5 : 0) +
        (/pro/i.test(n) ? 10 : 0) +
        (/exp|preview/i.test(n) ? -2 : 0);
      return score(b) - score(a) || b.localeCompare(a);
    });
    return list.slice(0, 8);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiModel(apiKey, model, message, history, { useThinkingConfig = true, timeoutMs = 5000 } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  for (const turn of history.slice(-8)) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(turn.content || '').slice(0, 1000) }]
    });
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  const isGemini3OrLatest = /gemini-(3|flash-latest|pro-latest)/i.test(model);
  const isGemini25 = /gemini-2\.5/i.test(model);
  const generationConfig = {
    temperature: 0.7,
    maxOutputTokens: isGemini3OrLatest || isGemini25 ? 700 : 500
  };
  if (useThinkingConfig) {
    if (isGemini3OrLatest) {
      generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    } else if (isGemini25) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        generationConfig
      })
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const reason = errBody?.error?.status || errBody?.error?.message?.slice(0, 80) || `HTTP_${res.status}`;
      console.warn(`Gemini API (${model}) returned status ${res.status}: ${reason}`);
      return { text: null, status: res.status, reason };
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    if (!text) {
      const finishReason = data?.candidates?.[0]?.finishReason || 'EMPTY_OUTPUT';
      console.warn(`Gemini API (${model}) returned empty text (${finishReason})`);
      return { text: null, status: 200, reason: finishReason };
    }
    return { text, status: res.status, reason: 'ok' };
  } catch (err) {
    const reason = err?.name || err?.message || 'network_error';
    console.warn(`Gemini API (${model}) error:`, reason);
    return { text: null, status: 0, reason };
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(message, history, attempts, deadlineMs) {
  const apiKey = cleanEnv('GEMINI_API_KEY');
  if (!apiKey) return null;

  const pinned = cleanEnv('GEMINI_MODEL');
  const freshCache = cachedGeminiModel && Date.now() - cachedGeminiModelAt < 30 * 60_000 ? cachedGeminiModel : null;
  const staticCandidates = [
    freshCache,
    pinned,
    'gemini-flash-latest',
    'gemini-3.6-flash',
    'gemini-3.5-flash'
  ].filter(Boolean);
  const tried = new Set();

  const tryModels = async (models) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      const remaining = deadlineMs - Date.now();
      if (remaining < 1200) return false;
      tried.add(model);
      const perAttemptMs = Math.min(4500, remaining);
      let out = await callGeminiModel(apiKey, model, message, history, {
        useThinkingConfig: true,
        timeoutMs: perAttemptMs
      });
      if (!out.text && out.status === 400 && /gemini-(2\.5|3|flash-latest|pro-latest)/i.test(model)) {
        const retryRemaining = deadlineMs - Date.now();
        if (retryRemaining >= 1200) {
          out = await callGeminiModel(apiKey, model, message, history, {
            useThinkingConfig: false,
            timeoutMs: Math.min(4500, retryRemaining)
          });
        }
      }
      if (out.text) {
        cachedGeminiModel = model;
        cachedGeminiModelAt = Date.now();
        return out.text;
      }
      attempts.push({ provider: 'gemini', model, status: out.status, reason: out.reason });
      if (out.status === 401 || out.status === 403) return false;
      if (out.status === 400 && /API_KEY_INVALID|API key not valid/i.test(String(out.reason))) return false;
    }
    return null;
  };

  const firstPass = await tryModels(staticCandidates);
  if (firstPass === false) return null;
  if (typeof firstPass === 'string') return firstPass;

  if (deadlineMs - Date.now() < 2000) return null;
  const discovered = await discoverGeminiModels(apiKey);
  if (discovered.length) {
    const secondPass = await tryModels(discovered);
    if (typeof secondPass === 'string') return secondPass;
  }
  return null;
}

async function callOpenAIModel(apiKey, baseUrl, model, message, history, { useCompletionTokens = false, includeTemp = true } = {}) {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  for (const turn of history.slice(-8)) {
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn.content || '').slice(0, 1000)
    });
  }
  messages.push({ role: 'user', content: message });

  const payload = { model, messages };
  if (includeTemp) payload.temperature = 0.7;
  if (useCompletionTokens) payload.max_completion_tokens = 500;
  else payload.max_tokens = 500;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      const reason = errBody?.error?.code || errBody?.error?.message?.slice(0, 80) || `HTTP_${res.status}`;
      console.warn(`OpenAI API (${model}) returned status ${res.status}: ${reason}`);
      return { text: null, status: res.status, reason };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) return { text: null, status: 200, reason: 'EMPTY_OUTPUT' };
    return { text, status: res.status, reason: 'ok' };
  } catch (err) {
    const reason = err?.name || err?.message || 'network_error';
    console.warn(`OpenAI API (${model}) error:`, reason);
    return { text: null, status: 0, reason };
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAI(message, history, attempts) {
  const apiKey = cleanEnv('OPENAI_API_KEY');
  if (!apiKey) return null;
  const baseUrl = (cleanEnv('OPENAI_BASE_URL') || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const pinned = cleanEnv('OPENAI_MODEL');
  const models = [...new Set(pinned ? [pinned, 'gpt-4o-mini'] : ['gpt-4o-mini', 'gpt-4.1-mini'])];

  for (const model of models) {
    let out = await callOpenAIModel(apiKey, baseUrl, model, message, history);
    if (!out.text && out.status === 400) {
      out = await callOpenAIModel(apiKey, baseUrl, model, message, history, {
        useCompletionTokens: true,
        includeTemp: false
      });
    }
    if (out.text) return out.text;
    attempts.push({ provider: 'openai', model, status: out.status, reason: out.reason });
    if (out.status === 401 || out.status === 403) break;
  }
  return null;
}

export async function generateCompanionReply(message, history = []) {
  const text = String(message || '').trim();
  const detectedMood = classifyMood(text);

  if (detectedMood === 'crisis') {
    return {
      reply:
        "I'm really sorry you're carrying this much pain right now. You deserve immediate, real human support. If you are in India, please call Tele-MANAS at 14416 or 1-800-891-4416 (free, confidential, 24/7). If you are in immediate danger, call 112 right now and reach out to someone you trust to stay with you.",
      crisis: true,
      mood: 'crisis',
      provider: 'safety-guardrail'
    };
  }

  const attempts = [];
  const hasOpenAI = Boolean(cleanEnv('OPENAI_API_KEY'));
  const geminiDeadline = Date.now() + (hasOpenAI ? 5500 : 8000);

  if (cleanEnv('GEMINI_API_KEY')) {
    const aiText = await callGemini(text, history, attempts, geminiDeadline);
    if (aiText) {
      return { reply: aiText, crisis: false, mood: detectedMood, provider: 'gemini' };
    }
  }

  if (hasOpenAI) {
    const aiText = await callOpenAI(text, history, attempts);
    if (aiText) {
      return { reply: aiText, crisis: false, mood: detectedMood, provider: 'openai' };
    }
  }

  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant')?.content || '';
  const matched = TOPIC_RULES.find((r) => r.re.test(text));
  let reply;
  if (matched) {
    reply = pickNonRepeating(matched.replies, lastAssistant);
  } else {
    const recentUser = [...history].reverse().find((m) => m.role === 'user')?.content || '';
    const recentMatched = recentUser ? TOPIC_RULES.find((r) => r.re.test(recentUser)) : null;
    if (recentMatched && text.length < 80) {
      reply = pickNonRepeating(recentMatched.replies, lastAssistant);
    } else if (text.endsWith('?')) {
      reply =
        "That's a thoughtful question to sit with. I'm a supportive wellness companion rather than a clinician, so I can help you untangle how you're feeling, guide breathing or grounding exercises, or point you to free Tele-MANAS counsellors on 14416. What feels most helpful to explore right now?";
    } else {
      reply = pickNonRepeating(GENERAL_REPLIES, lastAssistant);
    }
  }

  return {
    reply,
    crisis: false,
    mood: detectedMood,
    provider: 'builtin',
    attempts: attempts.length ? attempts : undefined
  };
}
