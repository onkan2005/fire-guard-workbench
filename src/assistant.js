// "Ask" panel: questions about the build, the wiring and the app, answered from the project's own data
// (parts, the build guide, the pin map). Runs entirely in the browser: free, offline, no account or API key.
// Wiring answers come with a "Play demo" that walks through each connection in the 3D view.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
// questions about the app itself
const FAQ = [
  { k: 'run upload start simulate simulation sketch', a: 'Press <b>▶ Upload &amp; run</b> (on a phone: the orange <b>Run</b> button). The sketch is compiled in the browser and runs on the simulated ESP32. Then use <b>Simulate</b> to ignite a fire, add gas or drain the tank.' },
  { k: 'add new wire jumper make connection tap pin', a: 'Tap (or click) a pin, then a second pin: a jumper appears between them. In the <b>Guide</b>, <b>Wire this step</b> adds a whole step for you, <b>Wire everything</b> adds all of them.' },
  { k: 'delete remove wrong wire', a: 'Tap the wire, then <b>Delete</b> in the bar that appears (or press <kbd>Del</kbd>). <b>Clear all wires</b> in the Guide removes every wire.' },
  { k: 'reset default start over', a: '<b>⟲ Reset</b> (View on a phone) puts every board and wire back to the default wiring. Your code is kept.' },
  { k: 'calibrate calibration offset empty full', a: 'The <b>Calibration</b> page walks through each sensor on the real build (tank empty/full distance, MQ-2 clean air, DHT22 offset), using commands typed in the Serial monitor.', page: 'cal' },
  { k: 'test tests dry check before water', a: 'The <b>Tests</b> page has the dry-test sketch and a checklist to run on the real build before adding water.', page: 'test' },
  { k: 'buy shopping price cost parts list photo', a: 'The <b>Shopping &amp; photos</b> page lists every part with prices, and lets you add photos of what you bought.', page: 'shop' },
  { k: 'criteria grade rubric requirements', a: 'The <b>Criteria</b> page checks every workshop criterion in the simulator and lets you tick them off on the real build.', page: 'crit' },
  { k: 'box control layout real enclosure lid our build', a: '<b>Control box</b> (View → Layout on a phone) shows the real box in 3D: two breadboards with the ESP32 across the gap, LCD and RGB LEDs on the lid. The <b>Box wiring</b> page is the matching rewire checklist, hole by hole.', page: 'layout' },
  { k: 'inspect inside x-ray traces internal', a: 'Tap a board, then <b>Inspect</b> (or double-click it): the camera flies in and shows its internal connections with live voltages.' },
  { k: 'slow lag laggy smooth quality performance phone', a: 'Set <b>Quality</b> to <b>Low</b> (View on a phone): fewer pixels, no shadows and 30 fps. Auto already picks Low on most phones.' },
];

const words = s => s.toLowerCase().replace(/[^a-z0-9+\-.]+/g, ' ').split(' ').filter(w => w && !STOP.has(w));

// ctx: { parts: () => [{ id, name, short, info }], steps: () => guide steps, pinName, play(step), showPart(id), showPage(name) }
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

  function answer(q) {
    const t = q.toLowerCase();
    // "what is on GPIO 17" / "pin 17"
    const g = /(?:gpio|pin|io)\s*(\d{1,2})\b/.exec(t);
    if (g) {
      const pin = 'esp.' + g[1], ws = ctx.steps().flatMap(s => s.wires.filter(([a, b]) => a === pin || b === pin).map(w => [w, s]));
      if (!ws.length) return { html: `<p>Nothing in this build is wired to <b>GPIO${g[1]}</b>.</p>` };
      const step = { title: 'GPIO' + g[1], why: '', wires: ws.map(([w]) => w) };
      return { html: `<p><b>GPIO${g[1]}</b> goes to:</p><ul class="conns">${ws.map(([w]) => conn(w)).join('')}</ul><p class="mu">${esc(ws[0][1].why)}</p>`, step };
    }
    const scored = partScores(q), wantsHow = /\b(connect|wire|wiring|hook|plug|attach|install|setup|set up|demo|show)\b/.test(t);
    const faq = FAQ.map(f => [words(q).filter(w => f.k.split(' ').includes(w)).length, f]).sort((a, b) => b[0] - a[0])[0];
    if (faq && faq[0] >= 1 && (!scored.length || (faq[0] >= 2 && scored[0][0] < 4))) return { html: `<p>${faq[1].a}</p>`, page: faq[1].page };
    if (!scored.length) return { html: '<p>I could not match that to a part or a step of the build. Try naming a part (battery, relay, LCD, buzzer, pump, flame sensor…), a pin (“what is on GPIO 17”), or ask how to run, wire, delete or calibrate.</p>', suggest: true };
    const p = scored[0][1], step = stepFor(p.id);
    let html = `<h4>${esc(p.name)}</h4><p>${esc(p.info || '')}</p>`;
    if (step) {
      html += `<h5>${wantsHow ? 'How to connect it' : 'Its connections'}${step.title ? ` <span class="mu">· ${esc(step.title)}</span>` : ''}</h5>`;
      if (step.why) html += `<p>${esc(step.why)}</p>`;
      html += `<ol class="conns">${step.wires.map(conn).join('')}</ol>`;
    }
    const also = scored.slice(1, 3).filter(([s]) => s >= scored[0][0] * 0.6).map(([, x]) => x);
    return { html, step, part: p.id, also };
  }

  // ---------- UI ----------
  const el = document.getElementById('askPanel'), log = el.querySelector('.asklog'), form = el.querySelector('form'), input = form.querySelector('input');
  const SUGGEST = ['How do I connect the battery?', 'How does the relay switch the pumps?', 'Wire the LCD', 'Why does the MQ-2 need a divider?', 'What is on GPIO 19?', 'How do I run the simulation?'];
  const chips = () => `<div class="askchips">${SUGGEST.map(s => `<button type="button" class="sm" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  const add = (cls, html) => { const d = document.createElement('div'); d.className = 'askmsg ' + cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = cls === 'bot' ? d.offsetTop - 8 : log.scrollHeight; return d; }; // answers are read from their top
  add('bot', '<p>Ask about the build, a part, a pin or the app. Wiring answers have a <b>▶ Play demo</b> that shows each connection in 3D.</p>' + chips());
  function ask(q) {
    q = q.trim(); if (!q) return;
    add('me', esc(q));
    const r = answer(q);
    const d = add('bot', r.html + (r.suggest ? chips() : ''));
    const acts = document.createElement('div'); acts.className = 'askacts';
    if (r.step && r.step.wires.length) { const b = document.createElement('button'); b.className = 'sm primary'; b.textContent = '▶ Play demo'; b.onclick = () => ctx.play(r.step); acts.appendChild(b); }
    if (r.part) { const b = document.createElement('button'); b.className = 'sm'; b.textContent = 'Show in 3D'; b.onclick = () => ctx.showPart(r.part); acts.appendChild(b); }
    if (r.page) { const b = document.createElement('button'); b.className = 'sm'; b.textContent = 'Open that page'; b.onclick = () => ctx.showPage(r.page); acts.appendChild(b); }
    for (const x of r.also || []) { const b = document.createElement('button'); b.className = 'sm'; b.textContent = 'About: ' + x.short; b.onclick = () => ask('How do I connect the ' + x.short + '?'); acts.appendChild(b); }
    if (acts.children.length) { const h = d.querySelector('h4'); if (h) h.after(acts); else d.appendChild(acts); } // buttons up top: no scrolling to find Play
  }
  form.onsubmit = e => { e.preventDefault(); const q = input.value; input.value = ''; ask(q); };
  log.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) ask(b.dataset.q); });
  return { answer, ask };
}
