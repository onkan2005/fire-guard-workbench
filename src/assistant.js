// "Ask" panel: questions about the build, the wiring and the app.
// Answers come from a free AI (no account, no key, no cost) that is handed the parts of this project that match the
// question: parts, build-guide wiring, the Calibration / Tests / Shopping / Box wiring pages and what is on screen now.
//   /api/ask on this site's server (api/ask.js on Vercel, serve.py locally) asks Pollinations' free text API
//   (no key; 1 answer per 45 s), or Groq / Gemini when a free GROQ_API_KEY / GEMINI_API_KEY is set on the server.
//   Offline: a keyword matcher over the same project data (no internet, or while the free AI is cooling down)
// Wiring answers come with a "Play demo" that walks through each connection in the 3D view.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = s => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const squash = s => s.replace(/\s+/g, ' ').trim();

const STOP = new Set('a an the to of and or in on at for is are be do does did how what why which where when who my our your i me we you it its this that these those with from into by can could should would will please about connect connected connecting wire wired wiring hook plug put go goes going use using show tell explain me demo play'.split(' '));
// words people use for each part (ids from parts.js)
const ALIAS = {
  psu: 'battery batteries aaa cells holder 6v power supply psu pump power',
  pumpS: 'sprinkler pump sprinklers spray spraying',
  pumpR: 'refill pump refilling source fill',
  relay: 'relay relays coil switch jd-vcc jdvcc in1 in2 com no',
  lcd: 'lcd display screen 20x4 i2c text',
  buzz: 'buzzer beep beeper alarm sound',
  dht: 'dht dht22 temperature humidity temp',
  mq2: 'mq2 mq-2 gas smoke fumes fume',
  flame: 'flame fire ir infrared',
  us: 'ultrasonic hc-sr04 hcsr04 sr04 sonar distance level tank echo trig',
  div: 'divider voltage-divider 10k 20k',
  div2: 'echo-divider 1k resistors',
  esp: 'esp esp32 microcontroller brain devkit board gpio',
  rail: 'breadboard rails rail strip rows ground gnd 3v3 5v',
  pcas: 'servo shield pca9685 pca pwm driver',
  pca: 'pca9685 pca pwm breakout driver',
  rgb: 'rgb led leds indicators lights colour color panel',
  sr: '74hc595 shift register driver',
  panel: 'led leds indicator panel',
  probe: 'probe probes wire-probes', pull: 'pull-up pullup 470k',
};
// questions about the app itself. intent: words that make this the answer even when a part is named too
const FAQ = [
  { k: 'run upload start simulate simulation sketch', intent: 'run upload simulate simulation', a: 'Press <b>▶ Upload &amp; run</b> (on a phone: the orange <b>Run</b> button). The sketch is compiled in the browser and runs on the simulated ESP32. Then use <b>Simulate</b> to ignite a fire, add gas or drain the tank.' },
  { k: 'add new wire jumper make connection tap pin', a: 'Tap (or click) a pin, then a second pin: a jumper appears between them. In the <b>Guide</b>, <b>Wire this step</b> adds a whole step for you, <b>Wire everything</b> adds all of them.' },
  { k: 'delete remove wrong wire', intent: 'delete remove', a: 'Tap the wire, then <b>Delete</b> in the bar that appears (or press <kbd>Del</kbd>). <b>Clear all wires</b> in the Guide removes every wire.' },
  { k: 'reset default start over', intent: 'reset', a: '<b>⟲ Reset</b> (View on a phone) puts every board and wire back to the default wiring. Your code is kept.' },
  { k: 'calibrate calibration calibrating offset empty full adjust accurate accuracy', intent: 'calibrate calibration calibrating offset adjust accurate accuracy', a: 'The <b>Calibration</b> page walks through each sensor on the real build (tank empty/full distance, MQ-2 clean air, DHT22 offset), using commands typed in the Serial monitor.', page: 'cal' },
  { k: 'test tests testing dry check before water', intent: 'test tests testing dry', a: 'The <b>Tests</b> page has the dry-test sketch and a checklist to run on the real build before adding water.', page: 'test' },
  { k: 'buy shopping price cost parts list photo', intent: 'buy shopping price cost photo', a: 'The <b>Shopping &amp; photos</b> page lists every part with prices, and lets you add photos of what you bought.', page: 'shop' },
  { k: 'criteria grade rubric requirements', intent: 'criteria grade rubric requirements', a: 'The <b>Criteria</b> page checks every workshop criterion in the simulator and lets you tick them off on the real build.', page: 'crit' },
  { k: 'box control layout real enclosure lid our build', a: '<b>Control box</b> (View → Layout on a phone) shows the real box in 3D: two breadboards with the ESP32 across the gap, LCD and RGB LEDs on the lid. The <b>Box wiring</b> page is the matching rewire checklist, hole by hole.', page: 'layout' },
  { k: 'inspect inside x-ray traces internal', a: 'Tap a board, then <b>Inspect</b> (or double-click it): the camera flies in and shows its internal connections with live voltages.' },
  { k: 'slow lag laggy smooth quality performance phone', a: 'Set <b>Quality</b> to <b>Low</b> (View on a phone): fewer pixels, no shadows and 30 fps. Auto already picks Low on most phones.' },
];
const PAGES = { cal: 'Calibration', test: 'Tests', shop: 'Shopping & photos', layout: 'Box wiring', crit: 'Criteria' };
const THIS = /\b(this|it|that|the selected|selected one|this one|this part|this board)\b/;

const words = s => s.toLowerCase().replace(/[^a-z0-9+\-.]+/g, ' ').split(' ').filter(w => w && !STOP.has(w));

// a little Markdown (what chat models write) -> safe HTML
function md(src) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of src.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd(); let m;
    if (!line.trim()) { close(); continue; }
    if ((m = /^\s*#{1,6}\s+(.*)$/.exec(line))) { close(); out.push(`<h5>${inline(m[1])}</h5>`); }
    else if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return out.join('');
}

// ctx: { parts: () => [{ id, name, short, info }], steps: () => guide steps, pinName, play(step), showPart(id), showPage(name),
//        state: () => { part, page, layout, running, wired, total, missing: [titles], hud }, pageEl(name) -> rendered page element }
export function createAssistant(ctx) {
  function partScores(q) {
    const ws = words(q), out = [];
    for (const p of ctx.parts()) {
      const alias = (ALIAS[p.id] || '').split(' '), name = words(p.name + ' ' + p.short);
      let s = 0;
      for (const w of ws) {
        if (alias.includes(w)) s += 3;
        if (name.includes(w)) s += 2;
        else if (w.length > 3 && (p.info || '').toLowerCase().includes(w)) s += 0.5;
      }
      if (s) out.push([s, p]);
    }
    return out.sort((a, b) => b[0] - a[0]);
  }
  // the guide step for a part, or the step(s) with wires that touch it
  function stepFor(id) {
    const steps = ctx.steps();
    const own = steps.find(s => s.part === id);
    if (own) return own;
    const touch = steps.filter(s => s.wires.some(([a, b]) => a.startsWith(id + '.') || b.startsWith(id + '.')));
    if (!touch.length) return null;
    return { title: touch.map(s => s.title).join(' + '), why: touch.map(s => s.why).join(' '), part: id,
      wires: touch.flatMap(s => s.wires.filter(([a, b]) => a.startsWith(id + '.') || b.startsWith(id + '.'))) };
  }
  const conn = ([a, b, c]) => `<li><i class="wdot" style="background:${c || '#9aa3ab'}"></i>${esc(ctx.pinName(a))} <span class="mu">→</span> ${esc(ctx.pinName(b))}</li>`;
  const partById = id => ctx.parts().find(p => p.id === id);

  // ---------- project notes, cut into chunks the question can be matched against ----------
  // docs/assistant-knowledge.md: hand-written notes per component ("## Title {partId}", "Keywords: ...", text).
  // Anyone can teach the helper more by editing that file.
  let docs = [];
  const docsReady = fetch(new URL('../docs/assistant-knowledge.md', import.meta.url)).then(r => r.ok ? r.text() : '').then(md => {
    docs = md.split(/^## /m).slice(1).map(sec => {
      const lines = sec.split('\n'), head = lines.shift(), m = /\{(\w+)\}\s*$/.exec(head);
      const kw = lines.findIndex(l => /^Keywords:/i.test(l)), k = kw >= 0 ? lines.splice(kw, 1)[0].replace(/^Keywords:\s*/i, '') : '';
      return { title: head.replace(/\{\w+\}\s*$/, '').trim(), part: m ? m[1] : undefined, k, text: squash(lines.join(' ')).slice(0, 2000), doc: true };
    }).filter(c => c.text);
  }).catch(() => { });
  let pageChunks = null;
  function pagesKB() {
    if (pageChunks) return pageChunks;
    pageChunks = [];
    for (const [name, label] of Object.entries(PAGES)) {
      let el; try { el = ctx.pageEl && ctx.pageEl(name); } catch { el = null; }
      if (!el) continue;
      const heads = [...el.querySelectorAll('h2,h3')];
      let h2 = '';
      heads.forEach((h, i) => {
        if (h.tagName === 'H2') h2 = squash(h.textContent);
        const r = document.createRange(); r.setStartAfter(h);
        if (heads[i + 1]) r.setEndBefore(heads[i + 1]); else r.setEndAfter(el.lastChild);
        const frag = r.cloneContents(); frag.querySelectorAll('p,li,h4,h5,div,tr,td,br,pre,label').forEach(e => e.after(' ')); // keep words of blocks apart
        const text = squash(frag.textContent), title = h.tagName === 'H3' ? `${h2} › ${squash(h.textContent)}` : h2;
        if (text.length > 20) pageChunks.push({ title: `${label} page › ${title}`, text: text.slice(0, 1800), page: name });
      });
    }
    return pageChunks;
  }
  function kb() {
    const out = [];
    for (const p of ctx.parts()) {
      const st = stepFor(p.id);
      out.push({ part: p.id, title: `Part ${p.id}: ${p.name}`, text: squash(`${p.info || ''}${st ? ` Wiring (${st.title}): ${st.wires.map(([a, b]) => `${ctx.pinName(a)} -> ${ctx.pinName(b)}`).join('; ')}. ${st.why || ''}` : ''}`) });
    }
    for (const s of ctx.steps()) out.push({ part: s.part, title: `Build guide step: ${s.title}`, text: squash(`${s.why || ''} Wires: ${s.wires.map(([a, b]) => `${ctx.pinName(a)} -> ${ctx.pinName(b)}`).join('; ')}`) });
    for (const f of FAQ) out.push({ title: 'Using the app', text: strip(f.a), page: f.page, k: f.k });
    return out.concat(docs, pagesKB());
  }
  // the chunks that best match the question, up to `budget` characters
  function notesFor(q, cur, budget) {
    const ws = [...new Set(words(q).filter(w => w.length > 1))], hit = new Set(partScores(q).slice(0, 3).map(([, p]) => p.id));
    if (cur.part && (THIS.test(q.toLowerCase()) || !hit.size)) hit.add(cur.part);
    const aliasWords = [...hit].flatMap(id => (ALIAS[id] || '').split(' ').filter(w => w.length > 2));
    const scored = kb().map(c => {
      const t = (c.title + ' ' + c.text + ' ' + (c.k || '')).toLowerCase(), head = (c.title + ' ' + (c.k || '')).toLowerCase(); // title + keywords count most
      let s = 0;
      for (const w of ws) if (t.includes(w)) s += head.includes(w) ? 3 : 1;
      for (const w of aliasWords) if (head.includes(w)) { s += 2; break; }
      if (c.part && hit.has(c.part)) s += 6;
      if (s && c.doc) s += 2; // the hand-written knowledge file beats raw page text
      return [s, c];
    }).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]);
    const picked = []; let used = 0;
    for (const [, c] of scored) {
      const line = `## ${c.title}\n${c.text}\n`;
      if (used + line.length > budget) { if (budget - used > 400) { picked.push(line.slice(0, budget - used - 4) + '…\n'); used = budget; } continue; }
      picked.push(line); used += line.length;
    }
    return { notes: picked.join('\n'), hit };
  }

  // ---------- offline answers (no internet / AI busy) ----------
  function answer(q, cur = ctx.state ? ctx.state() : {}) {
    const t = q.toLowerCase();
    // off-topic about the people behind it: a grumpy little joke, then back to the build
    if (/\b(who|whose)\b.*\b(own|owns|owner|made|make|created|create|built|build|wrote|coded|code|developer|author|behind)\b|\bwho are you\b|\bare you (an? )?(ai|bot|human|chatgpt|claude)\b/.test(t) && !partScores(q).length) {
      const quips = /\b(who are you|are you)\b/.test(t) ? [
        'Who am I? A very tired helper living inside an ESP32 simulator. Ask me something about the project before I overheat like the DHT22 in a fire test.',
        'I’m the voice in the breadboard. That’s all you need to know. Now ask me something about the wiring.',
      ] : [
        'I don’t know, it was vibe coded by someone for their project and I just got dragged in here to answer your questions. Please stick to the project or I’m just gonna start beeping like the buzzer on GPIO19.',
        'No idea. Somebody vibe coded this for their project and left me here guarding the wires. Ask me about the build, or I’ll set off the sprinkler. Just kidding. Mostly.',
      ];
      return { html: `<p>${esc(quips[Math.floor(Math.random() * quips.length)])}</p><p class="mu">Try one of these instead:</p>`, suggest: true, quip: true };
    }
    // "what is on GPIO 17" / "pin 17"
    const g = /(?:gpio|pin|io)\s*(\d{1,2})\b/.exec(t);
    if (g) {
      const pin = 'esp.' + g[1], ws = ctx.steps().flatMap(s => s.wires.filter(([a, b]) => a === pin || b === pin).map(w => [w, s]));
      if (!ws.length) return { html: `<p>Nothing in this build is wired to <b>GPIO${g[1]}</b>.</p>`, sure: true };
      const step = { title: 'GPIO' + g[1], why: '', wires: ws.map(([w]) => w) };
      return { html: `<p><b>GPIO${g[1]}</b> goes to:</p><ul class="conns">${ws.map(([w]) => conn(w)).join('')}</ul><p class="mu">${esc(ws[0][1].why)}</p>`, step, sure: true };
    }
    let scored = partScores(q);
    if (cur.part && THIS.test(t) && (!scored.length || scored[0][0] < 3)) { const p = partById(cur.part); if (p) scored = [[9, p]]; } // "what is this"
    const wantsHow = /\b(connect|wire|wiring|hook|plug|attach|install|setup|set up|demo|show)\b/.test(t), qw = words(q);
    const faq = FAQ.map(f => [qw.filter(w => f.k.split(' ').includes(w)).length, f, f.intent && qw.some(w => f.intent.split(' ').includes(w))]).sort((a, b) => (b[2] - a[2]) || (b[0] - a[0]))[0];
    // "how do I calibrate the DHT22": the page's own section for that part
    if (faq && faq[2] && faq[1].page) {
      const p = scored[0] && scored[0][1], words2 = p ? (ALIAS[p.id] || '').split(' ').concat(words(p.name)).filter(w => w.length > 2) : [];
      const sec = p && pagesKB().filter(c => c.page === faq[1].page).map(c => [words2.filter(w => c.title.toLowerCase().includes(w)).length, c]).sort((a, b) => b[0] - a[0])[0];
      if (sec && sec[0] > 0) return { html: `<h4>${esc(sec[1].title.split('›').pop().trim())}</h4><p>${esc(sec[1].text.slice(0, 900))}${sec[1].text.length > 900 ? '…' : ''}</p>`, page: faq[1].page, part: p.id, sure: true };
      return { html: `<p>${faq[1].a}</p>`, page: faq[1].page };
    }
    if (faq && faq[0] >= 1 && (!scored.length || (faq[0] >= 2 && scored[0][0] < 4))) return { html: `<p>${faq[1].a}</p>`, page: faq[1].page };
    if (!scored.length) { // a topic from the knowledge file ("tupperware", "serial monitor", "fire class")
      const ws = words(q).filter(w => w.length > 2), best = docs.map(c => { const h = (c.title + ' ' + c.k).toLowerCase(); return [ws.filter(w => h.includes(w)).length, c]; }).sort((a, b) => b[0] - a[0])[0];
      if (best && best[0] > 0) return { html: `<h4>${esc(best[1].title)}</h4><p>${esc(best[1].text.slice(0, 900))}${best[1].text.length > 900 ? '…' : ''}</p>`, part: best[1].part, sure: best[0] >= 2 };
    }
    if (!scored.length) return { html: '<p>Hmm, that has nothing to do with wires, pumps or fire, and those are the only things I care about. Try naming a part (battery, relay, LCD, buzzer, pump, flame sensor…), a pin (“what is on GPIO 17”), or ask how to run, wire, delete or calibrate.</p>', suggest: true };
    const p = scored[0][1], step = stepFor(p.id);
    let html = `<h4>${esc(p.name)}</h4><p>${esc(p.info || '')}</p>`;
    if (step) {
      html += `<h5>${wantsHow ? 'How to connect it' : 'Its connections'}${step.title ? ` <span class="mu">· ${esc(step.title)}</span>` : ''}</h5>`;
      if (step.why) html += `<p>${esc(step.why)}</p>`;
      html += `<ol class="conns">${step.wires.map(conn).join('')}</ol>`;
    }
    const also = scored.slice(1, 3).filter(([s]) => s >= scored[0][0] * 0.6).map(([, x]) => x);
    return { html, step, part: p.id, also, sure: scored[0][0] >= 3 };
  }

  // ---------- free AI ----------
  const LIMIT = 15500; // the free tier takes 16,000 characters per question
  let freeAt = 0; // the free tier answers once every 45 s
  // ---------- memory: the chat is kept on this device (localStorage), so it survives a reload ----------
  const MEM = 'fireguard-ask-memory', MAX = 30;
  let mem = [];
  try { mem = JSON.parse(localStorage.getItem(MEM) || '[]'); if (!Array.isArray(mem)) mem = []; } catch { mem = []; }
  const save = () => { mem = mem.slice(-MAX); try { localStorage.setItem(MEM, JSON.stringify(mem)); } catch { } };
  const keyOf = (q, cur) => q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + (THIS.test(q.toLowerCase()) ? '@' + (cur.part || '') : '');
  // the earlier turn this question repeats (same words, or nearly: "how do i connect the battery" ~ "connect battery how")
  function repeatOf(q, cur) {
    const k = keyOf(q, cur), ws = new Set(words(q));
    for (let i = mem.length - 1; i >= 0; i--) {
      const m = mem[i]; if (!m.html) continue;
      if (m.key === k) return m;
      if (THIS.test(q.toLowerCase()) || !ws.size) continue;
      const o = new Set(words(m.q)), inter = [...ws].filter(w => o.has(w)).length;
      if (o.size && inter / (ws.size + o.size - inter) >= 0.8) return m;
    }
    return null;
  }
  const history = () => mem.slice(-6).flatMap(m => [{ role: 'user', content: m.q }, { role: 'assistant', content: (m.text || strip(m.html || '')).slice(0, 500) }]);
  function system(cur) {
    const ids = ctx.parts().map(p => `${p.id} (${p.short})`).join(', ');
    return `You are the helper inside "Fire Guard Workbench", a web app for a school workshop project: an ESP32 fire guard with a DHT22, an MQ-2 gas sensor, an IR flame sensor, an HC-SR04 tank level sensor, a 2-channel relay switching a sprinkler pump and a refill pump from a 4xAAA 6 V pack, a 20x4 I2C LCD, a PCA9685 driving RGB LEDs and an active buzzer. The app shows the build in 3D, simulates it, and has pages: 3D workbench, Box wiring, Shopping & photos, Calibration, Tests, Criteria.
Answer using the PROJECT NOTES; they are the truth for pins, wiring and values of this build. Never invent pins or values; if the notes do not cover something, say so in one sentence and give short general advice. "This", "it" or "that" usually means the selected part in STATE.
Personality: helpful and clear about the project, but a little grumpy and funny about anything else. If the question is off-topic or about things the notes cannot know (who owns or made the project, who you are, school gossip, homework for other subjects, random trivia), reply in one or two short, playful, mock-irritated sentences, then pull them back to the project with a concrete suggestion. Example for "who owns this project": "I don't know, it was vibe coded by someone for their project and I just got dragged in here to answer your questions. Please stick to the project or I'm just gonna start beeping like the buzzer on GPIO19. Ask me how to wire the relay instead." Vary the wording, keep it friendly (never insulting or rude), and never refuse real project questions. You remember the earlier messages of this chat: if the user asks again something you already answered (even reworded), open with a short grumpy-funny remark ("Didn't you ask me that already?") and then answer again briefly; if they refer to an earlier answer, use it.
Be brief and practical: at most about 150 words, short bullets or numbered steps, plain Markdown (no tables, no headings bigger than ###). Reply in the user's language.
After the answer you may add control lines, each on its own line:
DEMO: <part id>  - when the user wants to see or do the wiring of a part (the app then animates each connection in 3D)
PART: <part id>  - to offer showing that part in 3D
PAGE: <cal|test|shop|layout|crit>  - when an app page has the full details
Part ids: ${ids}.
STATE: page ${cur.page || 'bench'}; layout ${cur.layout || 'bench'}; selected part ${cur.part ? `${cur.part} (${(partById(cur.part) || {}).name || ''})` : 'none'}; sketch ${cur.running ? 'running' : 'stopped'}; ${cur.wired}/${cur.total} guide wires connected${cur.missing && cur.missing.length ? `; steps with missing wires: ${cur.missing.slice(0, 6).join(', ')}` : ''}${cur.hud ? `; simulator: ${cur.hud.slice(0, 300)}` : ''}.`;
  }
  async function post(url, body, ms) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal }); }
    finally { clearTimeout(to); }
  }
  async function askAI(q, cur, hint = '') {
    await docsReady;
    const sys0 = system(cur) + (hint ? '\n' + hint : ''), past = history().slice(-8).map(m => ({ role: m.role, content: m.content.slice(0, 500) }));
    const fixed = sys0.length + past.reduce((s, m) => s + m.content.length, 0) + q.length + 200;
    const { notes } = notesFor(q + ' ' + past.filter(m => m.role === 'user').slice(-1).map(m => m.content).join(' '), cur, Math.max(1500, LIMIT - fixed));
    const messages = [{ role: 'system', content: `${sys0}\n\nPROJECT NOTES:\n${notes}` }, ...past, { role: 'user', content: q }];
    const now = Date.now();
    if (now < freeAt) throw { wait: freeAt - now };
    const r = await post('/api/ask', { messages }, 60000);
    const d = await r.json().catch(() => ({}));
    if (r.status === 429) { const s = d.retryAfter || 45; freeAt = Date.now() + s * 1000; throw { wait: s * 1000 }; }
    if (!r.ok || !d.text) throw new Error('HTTP ' + r.status); // e.g. a static host without the /api/ask function
    if (d.via === 'free') freeAt = now + (d.every || 45) * 1000; // free tier: one answer per 45 s
    return { text: d.text, via: d.via || 'ai' };
  }
  // DEMO: / PART: / PAGE: lines -> buttons
  function controls(text) {
    const r = { also: [] }, ids = new Set(ctx.parts().map(p => p.id));
    const body = text.replace(/^[ \t>*_`-]*(DEMO|PART|PAGE)\s*:\s*`?([\w-]+)`?.*$/gim, (_, k, v) => {
      k = k.toUpperCase();
      if (k === 'DEMO' && ids.has(v) && !r.step) { r.step = stepFor(v); r.part = r.part || v; }
      else if (k === 'PART' && ids.has(v)) r.part = r.part || v;
      else if (k === 'PAGE' && PAGES[v]) r.page = v;
      return '';
    }).trim();
    return { ...r, html: md(body) };
  }

  // ---------- UI ----------
  const el = document.getElementById('askPanel'), log = el.querySelector('.asklog'), form = el.querySelector('form'), input = form.querySelector('input');
  const SUGGEST = ['How do I connect the battery?', 'What is this?', 'How do I calibrate the DHT22?', 'Why does the MQ-2 need a divider?', 'What is on GPIO 19?', 'Why is my pump not running?'];
  const chips = () => `<div class="askchips">${SUGGEST.map(s => `<button type="button" class="sm" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  const add = (cls, html) => { const d = document.createElement('div'); d.className = 'askmsg ' + cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = cls.includes('bot') ? d.offsetTop - 8 : log.scrollHeight; return d; }; // answers are read from their top
  add('bot', '<p>Ask anything about the build, a part, a pin, the code or the app. Wiring answers have a <b>▶ Play demo</b> that shows each connection in 3D.</p><p class="mu small">Answered by a free AI (no account or cost; your question and this project’s notes are sent to a free AI service). Offline it answers from the project data.</p>' + chips());
  function button(acts, label, cls, fn) { const b = document.createElement('button'); b.type = 'button'; b.className = 'sm' + (cls ? ' ' + cls : ''); b.textContent = label; b.onclick = fn; acts.appendChild(b); return b; }
  function render(d, r, foot) {
    d.innerHTML = r.html + (r.suggest ? chips() : '') + (foot ? `<p class="askvia mu small">${foot}</p>` : '');
    const acts = document.createElement('div'); acts.className = 'askacts';
    if (r.step && r.step.wires.length) button(acts, '▶ Play demo', 'primary', () => ctx.play(r.step));
    if (r.part) button(acts, 'Show in 3D', '', () => ctx.showPart(r.part));
    if (r.page) button(acts, 'Open ' + PAGES[r.page], '', () => ctx.showPage(r.page));
    for (const x of r.also || []) button(acts, 'About: ' + x.short, '', () => ask('How do I connect the ' + x.short + '?'));
    if (acts.children.length) { const h = d.querySelector('h4'); if (h) h.after(acts); else d.insertBefore(acts, d.querySelector('.askvia')); } // buttons up top: no scrolling to find Play
    log.scrollTop = d.offsetTop - 8;
    return acts;
  }
  const WAIT = '<p class="askwait"><i></i><i></i><i></i> <span class="mu">Thinking…</span></p>';
  const viaText = via => via === 'free' ? 'free AI · may be wrong, check the Guide' : via ? `AI (${via}) · may be wrong, check the Guide` : '';
  // remember a turn (the parts of the answer that can be stored: html, the demo's wires, part, page)
  function remember(turn, r, extra = {}) {
    Object.assign(turn, { html: r.html, step: r.step ? { title: r.step.title, why: r.step.why || '', wires: r.step.wires } : null, part: r.part || null, page: r.page || null, suggest: !!r.suggest, t: Date.now() }, extra);
    if (!mem.includes(turn)) mem.push(turn);
    save();
  }
  const ago = t => { const s = (Date.now() - t) / 1000; return s < 90 ? 'like a minute ago' : s < 3600 ? `${Math.round(s / 60)} minutes ago` : s < 86400 ? `${Math.round(s / 3600)} hours ago` : 'the other day'; };
  // repeated questions: a grumpy remark built from what was asked, how often and how long ago
  const PART_JOKE = {
    psu: 'It’s still four AAA cells making 6 V. They didn’t change while you blinked.',
    pumpS: 'The sprinkler pump keeps cycling, and apparently so does this question.',
    pumpR: 'The refill pump refills the tank, not my patience.',
    relay: 'The relay still clicks exactly the way it did last time.',
    lcd: 'If the LCD could roll its pixels at you, it would right now.',
    buzz: 'Keep this up and I’ll let the buzzer on GPIO19 answer instead.',
    dht: 'Even the DHT22 is sweating at how often you ask this.',
    mq2: 'The MQ-2 could smell this repeat coming from across the room.',
    flame: 'This question is on fire. Not the good kind.',
    us: 'The HC-SR04 literally bounces things back, and even it is tired of this one.',
    div: 'The divider still divides. Math didn’t change since last time.',
    div2: 'Three 1 kΩ resistors, same as before. They didn’t multiply.',
    esp: 'The ESP32 has 520 KB of RAM and it remembers this better than you do.',
    rail: 'Same rails, same holes, same answer.',
    pcas: 'The PCA9685 has 16 channels and you’re stuck on this one.',
    pca: 'The PCA9685 has 16 channels and you’re stuck on this one.',
    rgb: 'My LEDs are blinking red at this repeat.',
    panel: 'My LEDs are blinking red at this repeat.',
  };
  const OPEN = [
    [ // second time
      'Didn’t you ask me about {topic} {ago}?',
      '{topic} again? We literally just did this {ago}.',
      'Déjà vu. You asked about {topic} {ago}.',
      'Hold on, {topic}? I answered that {ago}. Were you even reading?',
      'Ah yes, {topic}. A classic. From {ago}.',
    ],
    [ // third time
      'Third time asking about {topic}. Are you testing my memory? Because mine works fine.',
      '{topic}, round three. I’m starting to think you just like hearing me talk.',
      'Okay, {topic} for the third time. Should I tattoo it on the breadboard?',
    ],
    [ // more
      'I’m printing the {topic} answer on the LCD so you stop asking.',
      '{topic} again. I’m not mad, I’m just disappointed. And a little overheated.',
      'At this point {topic} is our song. Fine. One more time.',
      'You and {topic}, name a more iconic duo. I’ll wait.',
    ],
  ];
  const CLOSE = ['Fine, here it is again:', 'Same answer, still correct:', 'Here, read it slowly this time:', 'One more time, with feeling:', 'Copy-paste from my memory:'];
  let lastGrump = '';
  function grump(q, prev) {
    const p = partScores(q)[0], f = FAQ.find(x => x.intent && words(q).some(w => x.intent.split(' ').includes(w)));
    const short = p && (/^[A-Z][a-z]/.test(p[1].short) ? p[1].short[0].toLowerCase() + p[1].short.slice(1) : p[1].short); // "the relay", but "the DHT22"
    const topic = p ? 'the ' + short : f && f.page ? PAGES[f.page].toLowerCase() : `“${q.length > 40 ? q.slice(0, 38) + '…' : q}”`;
    const pick = a => { const opts = a.filter(x => x !== lastGrump); return opts[Math.floor(Math.random() * opts.length)] || a[0]; };
    const tpl = pick(OPEN[Math.min(prev.repeats, 3) - 1]); lastGrump = tpl; // never the same opener twice in a row
    let s = tpl.replace('{topic}', topic).replace('{ago}', ago(prev.t));
    s = s[0].toUpperCase() + s.slice(1);
    const joke = p && PART_JOKE[p[1].id] && Math.random() < 0.7 ? ' ' + PART_JOKE[p[1].id] : '';
    return `${s}${joke} ${pick(CLOSE)}`;
  }
  let busy = false;
  async function ask(q, { offlineOnly = false } = {}) {
    q = q.trim().slice(0, 500); if (!q || busy) return;
    if (!offlineOnly) add('me', esc(q));
    const cur = ctx.state ? ctx.state() : {};
    const d = add('bot', WAIT);
    const quick = answer(q, cur), turn = { q, key: keyOf(q, cur) };
    const prev = !offlineOnly && repeatOf(q, cur);
    if (quick.quip && !prev) { setTimeout(() => { render(d, quick); remember(turn, quick, { text: strip(quick.html) }); }, 500); return; } // "who owns this": no need to bother the AI
    if (prev) { // asked before: a grumpy remark about it, then the answer again
      const n = (prev.repeats || 0) + 1; prev.repeats = n; save();
      const local = () => {
        const acts = render(d, { ...prev, html: `<p class="askgrump">${esc(grump(q, prev))}</p><div class="askprev">${prev.html}</div>` }, prev.via ? viaText(prev.via) + ' · from earlier' : 'from earlier');
        button(acts, '↻ Ask the AI anyway', '', e => { e.currentTarget.remove(); retry(d, q, turn); });
      };
      // the AI, when it is free, writes its own remark about this exact topic (it sees the earlier turns)
      if (navigator.onLine && Date.now() >= freeAt && !busy) {
        busy = true; form.classList.add('busy');
        try {
          const a = await askAI(q, cur, `REPEAT: the user already asked this ${n === 1 ? 'once' : n + ' times'} before (last time ${ago(prev.t)}). Open with one fresh, specific, grumpy-funny remark about being asked again that mentions the topic (not a generic "didn't you ask that already"), then answer again briefly.`), r = controls(a.text);
          render(d, r, viaText(a.via));
          remember(turn, r, { text: a.text, via: a.via, repeats: n });
        } catch { local(); } finally { busy = false; form.classList.remove('busy'); }
      } else setTimeout(local, 600);
      return;
    }
    if (offlineOnly) { render(d, quick); return; }
    if (!navigator.onLine) { render(d, quick, 'offline answer (no internet)'); remember(turn, quick); return; }
    await retry(d, q, turn, quick);
  }
  // ask the AI for one turn; on failure show the offline answer with a way to try again
  async function retry(d, q, turn, offline) {
    if (busy) return;
    busy = true; form.classList.add('busy'); d.innerHTML = WAIT;
    const cur = ctx.state ? ctx.state() : {};
    let queued = false;
    try {
      const a = await askAI(q, cur), r = controls(a.text);
      render(d, r, viaText(a.via));
      remember(turn, r, { text: a.text, via: a.via });
    } catch (e) {
      const wait = e && e.wait, r = offline || answer(q, cur);
      // the free AI is cooling down. A confident project answer (a part, a pin, a calibration section) is shown now;
      // anything vague ("what about tupperware", "what is that ngani") waits for the AI instead of getting a canned reply
      if (wait && !r.sure && (turn.tries || 0) < 2) {
        turn.tries = (turn.tries || 0) + 1; queued = true;
        const end = Date.now() + wait + 400;
        d.innerHTML = '<p class="askwait"><i></i><i></i><i></i> <span class="mu">The free AI is catching its breath (one answer every 45 s). Your answer comes in <b class="cd"></b> s…</span></p>';
        const cd = d.querySelector('.cd');
        const tick = () => { if (!d.isConnected) { busy = false; form.classList.remove('busy'); return; } const s = Math.ceil((end - Date.now()) / 1000); if (s > 0) { cd.textContent = s; setTimeout(tick, 500); } else { busy = false; retry(d, q, turn, r); } };
        tick();
        return;
      }
      const acts = render(d, r, wait ? 'The free AI answers once every 45 s; this answer is from the project data.' : 'The AI could not be reached; this answer is from the project data.');
      if (!turn.html) remember(turn, r);
      const b = button(acts, '↻ Ask the AI', '', () => { b.remove(); retry(d, q, turn, r); });
      if (wait) {
        b.disabled = true; const end = Date.now() + wait;
        const tick = () => { const s = Math.ceil((end - Date.now()) / 1000); if (!b.isConnected) return; if (s <= 0) { b.disabled = false; b.textContent = '↻ Ask the AI'; } else { b.textContent = `↻ Ask the AI (${s} s)`; setTimeout(tick, 1000); } };
        tick();
      }
    } finally { if (!queued) { busy = false; form.classList.remove('busy'); } }
  }
  // the earlier chat, shown again after a reload
  mem = mem.filter(m => m && m.q && m.html);
  if (mem.length) {
    add('note', `<span>Earlier chat (remembered on this device)</span>`);
    for (const m of mem.slice(-10)) { add('me', esc(m.q)); render(add('bot', ''), m, m.via ? viaText(m.via) : ''); }
  }
  const forget = document.getElementById('askForget');
  if (forget) forget.onclick = () => {
    mem = []; save();
    [...log.children].slice(1).forEach(c => c.remove());
    add('bot', '<p>Memory wiped. Who are you again? Kidding. Ask away.</p>');
  };
  form.onsubmit = e => { e.preventDefault(); if (busy) return; const q = input.value; input.value = ''; ask(q); };
  log.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) ask(b.dataset.q); });
  return { answer, ask, notesFor: (q, cur = ctx.state ? ctx.state() : {}) => notesFor(q, cur, LIMIT - 3000), md, controls, get history() { return history(); }, get memory() { return mem; } };
}
