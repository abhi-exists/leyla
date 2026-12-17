const CRISIS_RE =
  /suicid|kill myself|end my life|want to die|self[\s-]?harm|hurt(ing)? myself|cut(ting)? myself|end it all|don'?t want to (live|be alive)|can'?t go on|no reason to live|better off dead|overdose|marna chaht|jeene ka mann/i;

const TOPIC_RULES = [
  {
    mood: 'anxious',
    re: /anxi|stress|worr|nervous|panic|overthink|scared|afraid|overwhelm|exam|study|deadline|pressure|heart racing/i,
    replies: [
      "That sounds heavy to carry. Let's slow down together for a moment: breathe in for 4, hold for 4, and breathe out slowly for 6. What feels like the single biggest weight on your mind right now?",
      "When everything piles up at once, your mind tries to solve tomorrow's problems tonight. You only need to take the next small step. What's the part that feels most urgent right now?",
      "It makes sense that you're feeling tense. Drop your shoulders and unclench your jaw if you can. Would it help to break what's stressing you into one tiny thing you can control today?"
    ]
  },
  {
    mood: 'tired',
    re: /sleep|tired|insomnia|awake|exhaust|can'?t sleep|fatigue|burnout|burnt out|drained/i,
    replies: [
      "A tired mind gets much louder at night. If you can, dim your screen, take three slow breaths, and let yourself rest even without forcing sleep. What's still spinning in your head?",
      "Exhaustion makes every feeling sharper. You don't have to figure everything out while you're running on empty. What has been draining your energy most this week?"
    ]
  },
  {
    mood: 'lonely',
    re: /lonely|alone|no one|isolat|left out|nobody|disconnected|miss(ing)? someone|abandoned/i,
    replies: [
      "Feeling alone—even around other people—can hurt deeply. You deserve steady connection and care. What kind of support or company do you wish you had right now?",
      "I'm glad you said that out loud here instead of holding it in alone. Who is one person in your life—even if you haven't texted in a while—who feels safe to reach out to?"
    ]
  },
  {
    mood: 'low',
    re: /\bsad\b|cry|hopeless|empty|bad day|\blow\b|depress|broken|hurt|grief|miss|guilt|shame|worthless|numb/i,
    replies: [
      "I'm really glad you told me. You don't have to put on a brave face or explain it all neatly. What was the hardest moment of today?",
      "Heavy days take real energy just to get through. Be gentle with yourself tonight—even getting through today counts. Want to share a little more about what's hurting?",
      "It's okay if things feel tender or foggy right now. If you've been feeling this low for more than two weeks, reaching out to a counsellor on Tele-MANAS (14416) can really help too."
    ]
  },
  {
    mood: 'good',
    re: /happy|great|good|excited|proud|better|relief|relieved|calm|grateful|peaceful|hopeful|thank/i,
    replies: [
      "That's genuinely lovely to hear. What helped create that moment today? Taking a second to notice what works helps on harder days too.",
      "I'm really glad things feel lighter right now. Hold onto what felt steady or good today—would you like to save a quick note about it in your journal?"
    ]
  }
];

const GENERAL_REPLIES = [
  "I'm here and listening. Take your time—what's been sitting on your mind most today?",
  "Thank you for sharing that with me. How has that been affecting your energy or mood?",
  "You don't have to edit your thoughts here. If you put how you're feeling into one honest sentence right now, what would it be?"
];

const SYSTEM_PROMPT = `You are Leyla, a warm, calm, non-clinical mental wellness companion designed for people in India.
Guidelines:
- Keep responses concise (2-4 empathetic, grounded sentences), warm, and practical.
- Never claim to be a therapist, doctor, or counsellor, and never diagnose or prescribe medication.
- Validate feelings without lecturing, toxic positivity, or comparisons.
- Encourage small, gentle grounding steps or journaling when appropriate.
- If the user expresses ongoing distress (2+ weeks) or wants professional support, mention India's free 24/7 Tele-MANAS helpline (14416 or 1-800-891-4416).
- If there is any hint of self-harm or immediate danger, immediately provide Tele-MANAS (14416 / 1-800-891-4416) and Emergency (112).`;

export function getAiProvider() {
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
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

async function callGemini(message, history) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  for (const turn of history.slice(-8)) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(turn.content || '').slice(0, 1000) }]
    });
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 260 }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAI(message, history) {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  for (const turn of history.slice(-8)) {
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn.content || '').slice(0, 1000)
    });
  }
  messages.push({ role: 'user', content: message });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7,
        max_tokens: 260
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

  const provider = getAiProvider();
  if (provider === 'gemini') {
    const aiText = await callGemini(text, history);
    if (aiText) {
      const crisisFromReply = CRISIS_RE.test(text);
      return { reply: aiText, crisis: crisisFromReply, mood: detectedMood, provider: 'gemini' };
    }
  } else if (provider === 'openai') {
    const aiText = await callOpenAI(text, history);
    if (aiText) {
      return { reply: aiText, crisis: false, mood: detectedMood, provider: 'openai' };
    }
  }

  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant')?.content || '';
  const matched = TOPIC_RULES.find((r) => r.re.test(text));
  const reply = matched
    ? pickNonRepeating(matched.replies, lastAssistant)
    : pickNonRepeating(GENERAL_REPLIES, lastAssistant);

  return { reply, crisis: false, mood: detectedMood, provider: 'builtin' };
}
