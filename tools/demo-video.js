// Records the edited demo video of the MAIN sketch on the simulator: title card, a tour of the build, standby,
// a fire (sprinkler volume, fire classes, fume LED), fire out with the temperature before / during / after, a gas
// leak, a tank refill, and a closing checklist. Camera moves give the close-ups; panels show the LCD, the five RGB
// LEDs, the buzzer and the Serial Monitor; a criteria list ticks itself as each criterion is shown.
// Run it on the workbench page (the Browser pane must be visible: it records in real time, about 2 minutes):
//   const m = await import('/tools/demo-video.js'); await m.record();
// The video is posted to http://127.0.0.1:5191/save (a small local receiver) or, if none runs, downloaded.
import * as THREE from 'three';
import { DEFAULT_SKETCH } from '../src/firmware.js';

const W = 1280, H = 720;
const COLORS = { Green: '#2fd65f', Blue: '#3d8bff', Yellow: '#ffd83a', Orange: '#ff8a1f', Red: '#ff3b30', White: '#ffffff', off: '#2a2f36' };
const STORY = [ // criteria ticked during the video, in the order they are shown
  ['S1', 'Sprinkler ON for a fire, OFF after'], ['S2', 'Specific water volume per class'], ['S3', 'Fire classes: green → red'],
  ['F1', 'Fume: normal (green)'], ['F2', 'Fume: gas (orange)'], ['F3', 'Fume: fire (red)'],
  ['R1', 'Refill pump ON / OFF'], ['R2', 'Tank: red · orange · blue · green'], ['R3', 'Refilling: ⅓ red · ⅔ blue · full green'],
  ['L1', 'LCD: sprinkler state'], ['L2', 'LCD: refill state'], ['L3', 'LCD: water level & volume'], ['L4', 'LCD: temperature'],
  ['I1', 'Sprinkler LED: green / blue'], ['W1', 'Real-time water level'],
  ['T1', 'Real-time temperature'], ['T2', 'Temperature from fire intensity'], ['T3', 'Fire classification'], ['T4', 'Before · during · after'],
];

export async function record({ upload = 'http://127.0.0.1:5191/save?name=fire-guard-demo.webm' } = {}) {
  const fg = window.__fg, S = fg.S, Wd = fg.world, $ = id => document.getElementById(id);
  fg.showPage('bench');
  // ---- set the stage: main sketch, every wire, fresh world; the user's project is put back afterwards ----
  const wiresBefore = fg.hw.wires.map(({ a, b, color }) => ({ a, b, color })), codeBefore = fg.editor.value, nvsBefore = JSON.stringify(fg.nvs.data);
  const loadWires = list => { fg.wires.clear(); fg.hw.wires = []; for (const w of list) fg.addWire(w.a, w.b, w.color, true); fg.changed(); };
  loadWires([]); $('wireAll').click(); Wd.reset(); fg.nvs.clear(); fg.clearTrace(); fg.insp.close(false);
  fg.editor.value = DEFAULT_SKETCH; await fg.run();
  const serialLines = () => [...$('serial').children].map(d => d.textContent);
  const lcd = () => fg.hw.lcd.rows.map(r => r.padEnd(20).slice(0, 20));
  const leds = () => { const ind = fg.indicators(fg.hw.evaluate()); return ['SPR', 'REF', 'TANK', 'FIRE', 'FUME'].map(k => { const x = ind.find(i => i.gr.key === k); return x && x.name ? x.name : 'off'; }); };

  // ---- the frame: 3D view + overlays ----
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const rCanvas = S.renderer.domElement;
  const oldSize = new THREE.Vector2(); S.renderer.getSize(oldSize);
  S.renderer.setSize(W, H, false); S.camera.aspect = W / H; S.camera.updateProjectionMatrix();
  const ticked = new Map(); // id -> time ticked
  let card = null, cap = null, chapter = '', showPanels = false, flash = null, report = null, endList = false;
  const t0 = performance.now(); const now = () => (performance.now() - t0) / 1000;
  const tick = (...ids) => { for (const id of ids) if (!ticked.has(id)) ticked.set(id, now()); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const text = (s, x, y, size, color = '#fff', weight = 600, align = 'left', font = 'system-ui, Segoe UI, Roboto, sans-serif') => { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  function drawFrame() {
    S.render();
    g.drawImage(rCanvas, 0, 0, W, H);
    const t = now();
    // vignette
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
    if (chapter) { g.font = '700 15px system-ui'; const w = g.measureText(chapter).width + 28; rr(24, 22, w, 32, 8); g.fillStyle = 'rgba(232,89,12,0.92)'; g.fill(); text(chapter, 38, 44, 15, '#fff', 700); }
    if (showPanels) {
      // LCD close-up
      const L = lcd(); rr(W - 404, 22, 380, 132, 10); g.fillStyle = '#0d1a2b'; g.fill();
      rr(W - 394, 32, 360, 112, 6); g.fillStyle = '#1d4fd8'; g.fill();
      L.forEach((row, i) => text(row, W - 384, 60 + i * 24, 20, '#e8f1ff', 500, 'left', 'Consolas, "Courier New", monospace'));
      text('20×4 LCD', W - 398, 172, 12, '#9fb4c8', 600);
      // LEDs
      const names = ['Sprinkler', 'Refill', 'Tank', 'Fire class', 'Fume'], cols = leds();
      rr(W - 404, 184, 380, 86, 10); g.fillStyle = 'rgba(13,18,24,0.88)'; g.fill();
      cols.forEach((c, i) => { const x = W - 368 + i * 72, y = 216; const col = COLORS[c] || '#888';
        if (c !== 'off') { const gl = g.createRadialGradient(x, y, 2, x, y, 26); gl.addColorStop(0, col); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill(); }
        g.fillStyle = col; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke();
        text(names[i], x, 252, 11, '#c9d6e2', 600, 'center'); text(c === 'off' ? 'off' : c, x, 265, 10, '#8fa3b5', 500, 'center'); });
      // buzzer
      const bz = fg.hw.evaluate().buzz; rr(W - 404, 280, 120, 36, 8); g.fillStyle = bz ? 'rgba(255,59,48,0.9)' : 'rgba(13,18,24,0.88)'; g.fill(); text(bz ? '🔊 BEEP' : '🔈 quiet', W - 344, 304, 15, '#fff', 700, 'center');
      // serial ticker
      const sl = serialLines().filter(l => /SPRINKLER|FIRE|REFILL|MQ-2|ready/.test(l)).slice(-3);
      rr(24, H - 96, 760, 74, 8); g.fillStyle = 'rgba(8,12,16,0.85)'; g.fill(); text('Serial Monitor', 36, H - 76, 12, '#7cc3df', 700);
      sl.forEach((l, i) => text('> ' + l.slice(0, 92), 36, H - 56 + i * 17, 13, '#d7f5d0', 500, 'left', 'Consolas, monospace'));
      // criteria list
      rr(24, 70, 300, 30 + STORY.length * 21, 10); g.fillStyle = 'rgba(8,12,16,0.78)'; g.fill(); text('Workshop 2.30 criteria', 38, 92, 14, '#ffb37a', 700);
      STORY.forEach(([id, label], i) => { const on = ticked.has(id), age = on ? t - ticked.get(id) : 0; const y = 116 + i * 21;
        g.globalAlpha = on ? 1 : 0.45; text(on ? '✔' : '○', 40, y, 14, on ? '#2fd65f' : '#7d8a96', 800); text(`${id}  ${label}`, 60, y, 13, on && age < 1.2 ? '#fff6a8' : '#e3eaf0', on ? 600 : 500); g.globalAlpha = 1; });
    }
    if (report) { rr(W / 2 - 300, H / 2 - 70, 600, 140, 14); g.fillStyle = 'rgba(10,14,20,0.92)'; g.fill(); g.strokeStyle = '#ff8a1f'; g.lineWidth = 2; g.stroke();
      text('FIRE REPORT', W / 2, H / 2 - 30, 18, '#ffb37a', 800, 'center');
      text(report[0], W / 2, H / 2 + 8, 22, '#fff', 700, 'center'); text(report[1], W / 2, H / 2 + 42, 16, '#c9d6e2', 500, 'center'); }
    if (cap) { g.font = '600 24px system-ui'; const w = Math.min(W - 120, g.measureText(cap).width + 48); const x = (W - w) / 2, y = H - 150;
      rr(x, y, w, 50, 12); g.fillStyle = 'rgba(0,0,0,0.72)'; g.fill(); text(cap, W / 2, y + 33, 24, '#fff', 600, 'center'); }
    if (flash) { const a = Math.max(0, 1 - (t - flash) * 2.5); if (a > 0) { g.fillStyle = `rgba(255,255,255,${a * 0.5})`; g.fillRect(0, 0, W, H); } }
    if (card) { const a = Math.min(1, (t - card.at) * 2.5, card.out ? Math.max(0, 1 - (t - card.out) * 2.5) : 1);
      g.globalAlpha = a; const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0b0f14'); bg.addColorStop(1, '#2a1206'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      if (card.kicker) text(card.kicker, W / 2, H / 2 - 70, 18, '#ff8a1f', 700, 'center');
      text(card.title, W / 2, H / 2 - 10, card.big ? 72 : 50, '#fff', 800, 'center');
      (card.lines || []).forEach((l, i) => text(l, W / 2, H / 2 + 44 + i * 30, 21, '#c9d6e2', 500, 'center'));
      g.globalAlpha = 1; }
    if (endList) { g.fillStyle = 'rgba(8,10,14,0.9)'; g.fillRect(0, 0, W, H); text('Team Workshop 2.30 — every criterion shown', W / 2, 70, 32, '#fff', 800, 'center');
      STORY.forEach(([id, label], i) => { const col = i < 10 ? 0 : 1, row = i % 10; const x = 150 + col * 520, y = 130 + row * 44; const on = t - endList > i * 0.12;
        text(on ? '✔' : '○', x, y, 24, on ? '#2fd65f' : '#555', 800); text(`${id}  ${label}`, x + 36, y, 20, on ? '#e8eef3' : '#666', 600); });
      text('Fire Guard · ESP32 + RGB LEDs on a PCA9685 + HC-SR04 · main sketch, simulated', W / 2, H - 40, 16, '#8fa3b5', 500, 'center'); }
  }
  let running = true; (function loop() { if (!running) return; drawFrame(); requestAnimationFrame(loop); })();

  // ---- record ----
  const stream = cv.captureStream(30);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1800000 }); const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data); rec.start(1000);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fast = async ms => { rec.pause(); await fg.simulate(ms); fg.testDriving = false; rec.resume(); };    // skip time behind a title card (not recorded)
  const until = async (fn, ms) => { const end = performance.now() + ms; while (performance.now() < end) { if (fn()) return true; await wait(100); } return fn(); };
  const part = id => fg.parts.get(id).group;
  const closeUp = (id, dist = 110, up = 0.9) => { const c = new THREE.Vector3(); part(id).getWorldPosition(c); S.flyTo(c.clone().add(new THREE.Vector3(0, dist * up, dist)), c); };
  const setSpeed = v => { const el = $('speed'); el.value = String(v); el.dispatchEvent(new Event('change')); };
  try {
    setSpeed(1);
    // 0. title (the MQ-2 warms up behind it)
    S.goto('bench');
    card = { title: 'FIRE GUARD', big: true, kicker: 'TEAM WORKSHOP 2.30', lines: ['ESP32 fire detection · auto-sprinkler · tank refill', 'Simulation and testing of the main sketch'], at: now() };
    await wait(1500); await fast(31000); await wait(2600); card.out = now(); await wait(420); card = null;
    // 1. the build
    chapter = 'The build'; cap = 'An ESP32 reads the flame sensor, MQ-2, DHT22 and HC-SR04 …'; S.goto('esp'); await wait(3200);
    cap = '… and drives 2 pump relays, a 20×4 LCD and 5 RGB LEDs on a PCA9685'; S.goto('leds'); await wait(3200);
    cap = 'The tank: a 1 L bottle cut at 13.3 cm, 520 mL when full (11.5 cm of water)'; S.goto('diorama'); await wait(3400);
    // 2. standby
    chapter = '1 · Standby'; showPanels = true; S.goto('bench'); cap = 'Standby: sprinkler LED blue, fume LED green, fire LED off';
    tick('I1', 'F1', 'L1', 'L2'); await wait(3000);
    cap = 'LCD: pump states, tank level, temperature, water volume'; tick('L3', 'L4', 'W1', 'T1'); await wait(3600);
    // 3. fire
    chapter = '2 · Fire!'; cap = 'A fire starts in the house'; S.goto('house'); await wait(1200);
    Wd.intensity = 78; Wd.ignite(); flash = now(); await wait(1500);
    cap = 'Flame seen → fume LED red, sprinkler pump ON, fast beeps'; tick('F3', 'S1'); await wait(2500);
    closeUp('flame', 90); cap = 'Flame sensor (close-up)'; await wait(2200);
    S.goto('leds'); cap = 'Each fire class sprays its own volume: LOW 30 mL … EXTREME 150 mL'; tick('S2'); await wait(3200);
    cap = 'Hotter fire → higher class: green → blue → yellow …'; tick('S3', 'T2', 'T3'); await wait(3000);
    S.goto('house'); cap = 'The sprinkler keeps going while the fire is there'; await until(() => !Wd.fire, 20000); await wait(800);
    cap = 'Fire out → sprinkler stops after its volume'; await until(() => !fg.hw.evaluate().sprPump, 8000); await wait(1800);
    // 4. after (skip 30 s)
    card = { title: '30 seconds later', lines: ['the room has cooled down'], at: now() }; await wait(1200); await fast(31000); await wait(900); card.out = now(); await wait(420); card = null;
    chapter = '3 · Fire out'; S.goto('bench');
    const rep = (serialLines().reverse().find(l => /FIRE REPORT/.test(l)) || '');
    const m = /before ([\d.]+) C, during \(peak\) ([\d.]+) C, after ([\d.]+) C, class (\d), water (\d+) mL/.exec(rep);
    const cls = ['NONE', 'LOW', 'MODERATE', 'HIGH', 'VERY HIGH', 'EXTREME'];
    report = m ? [`Before ${(+m[1]).toFixed(1)} °C  ›  During ${(+m[2]).toFixed(1)} °C  ›  After ${(+m[3]).toFixed(1)} °C`, `Highest class ${cls[+m[4]]} · ${m[5]} mL of water sprayed`] : ['FIRE REPORT', rep];
    cap = 'Temperature before, during and after the fire'; tick('T4'); await wait(4200); report = null;
    // 5. gas
    chapter = '4 · Gas leak'; closeUp('mq2', 100); cap = 'Gas near the MQ-2 …'; await wait(1400);
    Wd.gasLeak = 650; await wait(1600); S.goto('leds');
    cap = '… fume LED orange, LCD "GAS", slow beeps — and no sprinkler (no fire)'; tick('F2'); await wait(3800);
    Wd.gasLeak = 50; cap = 'Air clears → back to green'; await wait(2400);
    // 6. refill
    chapter = '5 · Tank refill'; S.goto('diorama'); Wd.tank = 24; cap = 'Tank below 30 % → refill pump ON (tank LED orange)'; tick('R1'); await wait(2600);
    setSpeed(3); cap = 'Refilling (3× speed): refill LED red → blue → green'; tick('R2', 'R3');
    await until(() => !fg.hw.evaluate().refPump, 14000); setSpeed(1);
    cap = 'Full at 95 % → refill pump OFF, tank LED green'; await wait(3000);
    // 7. end
    showPanels = false; cap = null; chapter = ''; endList = now(); await wait(STORY.length * 120 + 3500);
    endList = false; card = { title: 'Fire Guard', kicker: 'TEAM WORKSHOP 2.30', lines: ['Source code, wiring and tests: Fire Guard Workbench'], at: now() }; await wait(2600);
  } finally {
    rec.stop(); await new Promise(r => rec.onstop = r); running = false;
    setSpeed(1); fg.rt.stop(); Wd.reset(); fg.nvs.data = JSON.parse(nvsBefore); fg.nvs.save && fg.nvs.save();
    loadWires(wiresBefore); fg.editor.value = codeBefore; fg.save();
    S.renderer.setSize(oldSize.x, oldSize.y, false); S.camera.aspect = oldSize.x / Math.max(1, oldSize.y); S.camera.updateProjectionMatrix();
    S.renderer.domElement.dispatchEvent(new Event('resize')); S.goto('bench');
  }
  const blob = new Blob(chunks, { type: 'video/webm' });
  try { const r = await fetch(upload, { method: 'POST', body: blob }); if (r.ok) return { saved: true, bytes: blob.size, seconds: now() }; } catch { }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'fire-guard-demo.webm'; a.click();
  return { saved: false, downloaded: true, bytes: blob.size };
}
