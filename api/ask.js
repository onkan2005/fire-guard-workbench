// AI for the Ask panel (Vercel serverless function at /api/ask). The page sends the question plus the matching
// project notes; this passes them to a chat model and returns { text, via }.
// Works with no setup: Pollinations' free text API (no key, no account; 16,000 characters per question,
// 1 answer per 45 s). Their API only takes keyless calls from servers, which is why this goes through here.
// No waiting: add free keys in the Vercel project's Environment Variables (neither asks for a card). Every
// provider with a key is tried in order; if one is busy or down the next one answers, Pollinations last:
//   GROQ_API_KEY    free at https://console.groq.com/keys      (model: llama-3.3-70b-versatile, override with GROQ_MODEL)
//   GEMINI_API_KEY  free at https://aistudio.google.com/apikey (model: gemini-2.5-flash, override with GEMINI_MODEL)
// Keys stay on the server; the page never sees them.
const KEYED = [
  { env: 'GROQ_API_KEY', url: 'https://api.groq.com/openai/v1/chat/completions', model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile', via: 'groq' },
  { env: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', via: 'gemini' },
];
const FREE = { url: 'https://text.pollinations.ai/openai', model: 'openai', via: 'free', limit: 16000 };
const hits = new Map(); // best effort: 20 questions a minute per visitor on one warm instance

async function call(p, messages) {
  const keyed = !!p.env;
  if (!keyed) { // the free tier counts every character of every message
    const over = messages.reduce((s, m) => s + m.content.length, 0) - (FREE.limit - 200);
    if (over > 0 && messages[0].role === 'system') messages = [{ ...messages[0], content: messages[0].content.slice(0, Math.max(2000, messages[0].content.length - over)) }, ...messages.slice(1)];
  }
  const r = await fetch(p.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(keyed ? { Authorization: `Bearer ${process.env[p.env]}` } : {}) },
    body: JSON.stringify(keyed ? { model: p.model, messages, max_tokens: 700, temperature: 0.5 } : { model: p.model, messages }),
  });
  if (r.status === 402 || r.status === 429) { // busy; the free tier says "Retry after 33s"
    const t = await r.text();
    return { busy: +r.headers.get('retry-after') || +((/(\d+)\s*s\b/.exec(t) || [])[1]) || 45 };
  }
  if (!r.ok) return { error: 'provider ' + r.status };
  const d = await r.json(), text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
  return text ? { text } : { error: 'empty' };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 20) return res.status(429).json({ error: 'slow down', retryAfter: 20 });
  hits.set(ip, [...recent, now]);
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-12).filter(m => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, 20000) })) : [];
  if (!messages.length) return res.status(400).json({ error: 'no messages' });
  let busy = 0, error = '';
  for (const p of [...KEYED.filter(x => process.env[x.env]), FREE]) {
    try {
      const r = await call(p, messages);
      if (r.text) return res.status(200).json({ text: r.text, via: p.via, ...(p === FREE ? { every: 45 } : {}) });
      if (r.busy) busy = busy ? Math.min(busy, r.busy) : r.busy; else error = r.error;
    } catch (e) { error = String((e && e.message) || e); }
  }
  return busy ? res.status(429).json({ error: 'busy', retryAfter: busy }) : res.status(502).json({ error });
}
