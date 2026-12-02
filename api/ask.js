// AI for the Ask panel (Vercel serverless function at /api/ask). The page sends the question plus the matching
// project notes; this passes them to a chat model and returns { text, via }.
// Works with no setup: Pollinations' free text API (no key, no account; 16,000 characters per question,
// 1 answer per 45 s). Their API only takes keyless calls from servers, which is why this goes through here.
// Faster and without the wait, if a free key is set in the Vercel project's Environment Variables:
//   GROQ_API_KEY    free at https://console.groq.com/keys      (model: llama-3.3-70b-versatile, override with GROQ_MODEL)
//   GEMINI_API_KEY  free at https://aistudio.google.com/apikey (model: gemini-2.5-flash, override with GEMINI_MODEL)
// Keys stay on the server; the page never sees them.
const KEYED = [
  { env: 'GROQ_API_KEY', url: 'https://api.groq.com/openai/v1/chat/completions', model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile', via: 'groq' },
  { env: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', via: 'gemini' },
];
const FREE = { url: 'https://text.pollinations.ai/openai', model: 'openai', via: 'free', limit: 16000 };
const hits = new Map(); // best effort: 10 questions a minute per visitor on one warm instance

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x', now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 10) return res.status(429).json({ error: 'slow down', retryAfter: 30 });
  hits.set(ip, [...recent, now]);
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  let messages = Array.isArray(body.messages) ? body.messages.slice(-12).filter(m => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, 20000) })) : [];
  if (!messages.length) return res.status(400).json({ error: 'no messages' });
  const keyed = KEYED.find(x => process.env[x.env]), p = keyed || FREE;
  if (!keyed) { // the free tier counts every character of every message
    let over = messages.reduce((s, m) => s + m.content.length, 0) - (FREE.limit - 200);
    if (over > 0 && messages[0].role === 'system') messages[0] = { ...messages[0], content: messages[0].content.slice(0, Math.max(2000, messages[0].content.length - over)) };
  }
  try {
    const r = await fetch(p.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(keyed ? { Authorization: `Bearer ${process.env[keyed.env]}` } : {}) },
      body: JSON.stringify(keyed ? { model: p.model, messages, max_tokens: 700, temperature: 0.3 } : { model: p.model, messages }),
    });
    if (r.status === 402 || r.status === 429) { // free tier: "Retry after 33s"
      const t = await r.text(), s = +r.headers.get('retry-after') || +((/(\d+)\s*s\b/.exec(t) || [])[1]) || 45;
      return res.status(429).json({ error: 'busy', retryAfter: s });
    }
    if (!r.ok) return res.status(502).json({ error: 'provider ' + r.status });
    const d = await r.json(), text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    return text ? res.status(200).json({ text, via: p.via, ...(keyed ? {} : { every: 45 }) }) : res.status(502).json({ error: 'empty' });
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e) });
  }
}
