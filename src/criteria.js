// "Criteria" page: every criterion and guideline from the Team Workshop 2.30 brief (Team Workshop and Personal
// Reading v2.0, pages 5-12), checked automatically in the simulator for the MAIN sketch (tank with water) and the
// DRY TEST sketch (no water yet, pretend tank), plus a tick box per criterion for the real build.
import { DEFAULT_SKETCH } from './firmware.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'fireguard-criteria-v1', MANUAL_KEY = 'fireguard-criteria-manual-v1';
const DRY_URL = 'hardware-tests/fire_guard_dry_test.ino';
export const VIDEO_URL = 'media/fire-guard-demo.webm';
export const RESULTS_URL = 'media/criteria-results.json';
const SPRAY_ML = [0, 30, 60, 90, 120, 150];

// [id, criterion (from the brief), how it is met / checked, auto?]  auto = checked in the simulator
export const GROUPS = [
  ['Documentation requirements (2.00)', [
    ['D1', 'Use a simulator to design, develop and test the system and the interfacing of each sensor and actuator', 'This workbench: the real ESP32 sketches run on a simulated circuit with every sensor and actuator wired as built.', true],
    ['D2', 'Use equivalent components for parts the simulator lacks (e.g. LCD, LEDs)', 'The flame, water and gas are modelled; 5 RGB LEDs on a PCA9685 show every state, a 20×4 I2C LCD shows the readings.', false],
    ['D3', 'Develop the system architecture from the technical problem, its constraints and the solution', 'README "The build" + the 3D build guide (ESP32, I2C buses, relays, sensors).', false],
    ['D4', 'Source code', 'Main sketch (code panel / Restore default) and the dry-test sketch (Tests page), both compile for the ESP32.', true],
    ['D5', 'Schematic diagram', 'The 3D workbench wiring (trace any wire) and the wiring guide; export a screenshot for the GDrive.', false],
    ['D6', 'Video of the simulation and testing process', 'The demo video on this page (main sketch, step by step).', true],
    ['D7', 'Job roles assigned to each team member', 'Fill in your team\'s roles (not something the code can check).', false],
  ]],
  ['Sprinkler pump and fire classes', [
    ['S1', 'A motor turns the sprinkler water pump ON when fire is detected and OFF again', 'A steady flame (0.5 s) or heat 8 °C above the learned room temperature (at least 36 °C) → relay K1 → sprinkler pump; it stops once the fire is gone. A hot room alone is not a fire.', true],
    ['S2', 'The sprinkler diffuses a specific water volume', 'Each fire class sprays its own volume: LOW 30, MODERATE 60, HIGH 90, VERY HIGH 120, EXTREME 150 mL (25 mL/s), repeated while the fire is still there. The dry test sprays at most 3 s.', true],
    ['S3', 'Fire classes: Low (green), Moderate (blue), High (yellow), Very High (orange), Extreme (red)', 'Fire-class LED and LCD from the fire intensity (temperature): LOW once there is a fire, then 45 / 55 / 65 / 75 °C.', true],
  ]],
  ['Fume sensor', [
    ['F1', 'Fume sensor: structure and environs state, normal (green)', 'MQ-2 in clean air → fume LED green, LCD "OK".', true],
    ['F2', 'Fume sensor: gas (orange)', 'MQ-2 rises 0.5 V above clean air → fume LED orange, LCD "GAS", slow beeps, no sprinkler.', true],
    ['F3', 'Fume sensor: fire (red)', 'Flame (or smoke with heat) → fume LED red, LCD "FIRE".', true],
  ]],
  ['Refill pump and water tank', [
    ['R1', 'A motor turns the refill pump ON and OFF to refill the water tank', 'Tank ≤ 30 % → relay K2 → refill pump, OFF at 95 %.', true],
    ['R2', 'Tank level: empty (red), almost empty (orange), half empty (blue), full (green)', 'Tank LED: ≤ 5 % red, < 35 % orange, < 80 % blue, else green. (Page 11 of the brief says yellow for almost empty; page 8 says orange, which is used.)', true],
    ['R3', 'Level while refilling: one third (red), two thirds (blue), full (green)', 'Refill LED while refilling: < 33 % red, < 66 % blue, else green.', true],
  ]],
  ['LCD module', [
    ['L1', 'LCD shows the state of the sprinkler pump motor', 'Row 1: SPR:ON / SPR:OFF.', true],
    ['L2', 'LCD shows the state of the refill pump motor', 'Row 1: REF:ON / REF:OFF.', true],
    ['L3', 'LCD shows the water level volume in the tank', 'Row 2: TANK:% + EMPTY / NEAR EMPTY / HALF / FULL; row 4: WATER:mL of the 310 mL tank.', true],
    ['L4', 'LCD shows the environs temperature', 'Row 3: T:°C (and humidity), row 4 after a fire: before > peak > after.', true],
  ]],
  ['LED indicators', [
    ['I1', 'Sprinkler pump LED: activated (green), deactivated / normal / standby (blue)', 'Sprinkler RGB LED.', true],
    ['I2', 'Refill pump, water level, fire class (off when no fire) and fume LEDs follow the conditions above', 'See R2, R3, S3, F1–F3: five RGB LEDs, one per module.', true],
  ]],
  ['Water level sensor', [
    ['W1', 'Read and monitor the water volume in the tank: the current, real-time level', 'HC-SR04 10.7 cm above the 0 % water (pump just covered): % of 6.5 cm and mL of 310 mL, middle of 5 quick readings every 0.25 s. The dry test uses it after typing "real".', true],
  ]],
  ['Temperature / humidity sensor', [
    ['T1', 'Real-time temperature readings of the structure and its environs', 'DHT22 every 2 s on the LCD and Serial Monitor.', true],
    ['T2', 'The temperature when there is a fire, based on the real-time fire intensity', 'The temperature rises with the flame; the fire class follows it.', true],
    ['T3', 'The fire intensity\'s equivalent fire classification', 'NONE / LOW / MODERATE / HIGH / VERY HIGH / EXTREME on the LCD and fire-class LED.', true],
    ['T4', 'The temperature before, during and after the fire is out', 'FIRE REPORT on the Serial Monitor and "T:before>peak>after" on the LCD.', true],
  ]],
];
export const ALL = GROUPS.flatMap(([, items]) => items);

// ---------- the checks ----------
// Runs both sketches on the simulator and returns { id: { main: bool|null, test: bool|null, notes: {main, test} } }.
export async function runChecks(fg, progress = () => { }) {
  const $ = id => document.getElementById(id);
  const res = {}; for (const [id] of ALL) res[id] = { main: null, test: null, notes: {} };
  const mark = (id, which, pass, note = '') => { const r = res[id]; r[which] = r[which] === false ? false : !!pass; if (!pass || !r.notes[which]) r.notes[which] = note; };
  const sim = ms => fg.simulate(ms);
  const lcd = () => fg.hw.lcd.rows.map(r => r.trimEnd());
  const led = k => { const x = fg.indicators(fg.hw.evaluate()).find(i => i.gr.key === k); return x && x.name ? x.name : 'off'; };
  const out = () => fg.hw.evaluate();
  const serialAll = () => [...$('serial').children].map(d => d.textContent).join('\n');
  let mark0 = 0; const serial = () => serialAll().slice(mark0);
  const W = fg.world;
  // keep the user's project: wires, saved calibration, editor code
  const wiresBefore = fg.hw.wires.map(({ a, b, color }) => ({ a, b, color })), nvsBefore = JSON.stringify(fg.nvs.data);
  const loadWires = list => { fg.wires.clear(); fg.hw.wires = []; for (const w of list) fg.addWire(w.a, w.b, w.color, true); fg.changed(); };
  const start = async code => { loadWires([]); $('wireAll').click(); W.reset(); fg.nvs.clear(); mark0 = serialAll().length; const r = await fg.rt.start(code); await sim(300); return r; };
  const until = async (fn, maxMs, step = 250) => { for (let t = 0; t < maxMs; t += step) { if (fn()) return true; await sim(step); } return fn(); };
  const seen = async (fn, ms, step = 100) => { const s = new Set(); for (let t = 0; t < ms; t += step) { s.add(fn()); await sim(step); } return s; };
  fg.testDriving = true;
  try {
    // ================= MAIN sketch (tank with water) =================
    progress('Main sketch: start-up');
    let r = await start(DEFAULT_SKETCH);
    await sim(2700);
    const noWarn = s => !/\[sim\]/.test(s);
    mark('D1', 'main', !r.error && fg.rt.state === 'running' && noWarn(serial()), r.error || '');
    mark('D4', 'main', !r.error, 'compiles');
    mark('L1', 'main', /^SPR:OFF/.test(lcd()[0]), lcd()[0]);
    mark('L2', 'main', /REF:OFF/.test(lcd()[0]), lcd()[0]);
    mark('I1', 'main', led('SPR') === 'Blue', 'standby ' + led('SPR'));
    mark('F1', 'main', led('FUME') === 'Green', 'normal ' + led('FUME'));
    mark('S3', 'main', led('FIRE') === 'off', 'no fire → ' + led('FIRE'));
    await sim(30000);                                                   // MQ-2 warm-up
    mark('F1', 'main', /OK$/.test(lcd()[2]), lcd()[2]);
    progress('Main sketch: temperature and water level');
    for (let i = 0; i < 12; i++) { W.temp = 31; await sim(250); }
    mark('T1', 'main', /T:31C/.test(lcd()[2]), lcd()[2]); mark('L4', 'main', /T:31C/.test(lcd()[2]), lcd()[2]);
    W.temp = 28; W.pumpPower = false; W.tank = 50; await sim(600);
    const tm = /TANK:(\d+)%/.exec(lcd()[1]);
    mark('W1', 'main', tm && Math.abs(+tm[1] - 50) <= 3, lcd()[1]);
    const waterRow = await until(() => /^WATER:\d+\/310mL/.test(lcd()[3]), 9000);
    const wm = /^WATER:(\d+)\//.exec(lcd()[3]);
    mark('L3', 'main', waterRow && /HALF/.test(lcd()[1]) && wm && Math.abs(+wm[1] - 155) <= 15, lcd()[1] + ' / ' + lcd()[3]);
    mark('W1', 'main', wm && Math.abs(+wm[1] - 155) <= 15, lcd()[3]);
    for (const [pct, col, name] of [[2, 'Red', 'EMPTY'], [20, 'Orange', 'NEAR EMPTY'], [50, 'Blue', 'HALF'], [90, 'Green', 'FULL']]) {
      W.tank = pct; await sim(600);
      mark('R2', 'main', led('TANK') === col && lcd()[1].endsWith(name), `${pct}% → ${led('TANK')} ${lcd()[1]}`);
    }
    progress('Main sketch: refill');
    W.pumpPower = true; W.tank = 20; await sim(600);
    mark('R1', 'main', out().refPump && /REF:ON/.test(lcd()[0]), 'at 20 %: ' + lcd()[0]); mark('L2', 'main', /REF:ON/.test(lcd()[0]), lcd()[0]);
    const refCols = await seen(() => led('REF'), 30000, 250);
    mark('R3', 'main', ['Red', 'Blue', 'Green'].every(c => refCols.has(c)), [...refCols].join(' → '));
    mark('R1', 'main', !out().refPump && W.tank >= 94, `stopped at ${Math.round(W.tank)} %`);
    mark('I2', 'main', ['Red', 'Blue', 'Green'].every(c => refCols.has(c)), 'refill LED ' + [...refCols].join(', '));
    progress('Main sketch: fire classes');
    W.pumpPower = false; W.tank = 80;
    const classes = [], names = [];
    for (const t of [40, 50, 60, 70, 80]) { for (let i = 0; i < 12; i++) { W.temp = t; await sim(250); } classes.push(led('FIRE')); names.push((/^FIRE:([A-Z ]+?)(?: \d+mL)?$/.exec(lcd()[3]) || [])[1]); }
    mark('S3', 'main', classes.join() === 'Green,Blue,Yellow,Orange,Red', classes.join(', '));
    mark('T3', 'main', names.join() === 'LOW,MODERATE,HIGH,VERY HIGH,EXTREME', names.join(', '));
    mark('I2', 'main', classes.join() === 'Green,Blue,Yellow,Orange,Red', 'fire LED ' + classes.join(', '));
    W.temp = 28; await sim(25000);
    progress('Main sketch: a fire');
    W.pumpPower = true; W.tank = 80; W.intensity = 70; mark0 = serialAll().length;
    W.ignite(); await sim(1200);
    mark('S1', 'main', out().sprPump && out().k1, 'pump on within 1.2 s');
    mark('I1', 'main', led('SPR') === 'Green', 'spraying ' + led('SPR'));
    mark('L1', 'main', /^SPR:ON/.test(lcd()[0]), lcd()[0]);
    mark('F3', 'main', led('FUME') === 'Red' && /FIRE$/.test(lcd()[2]), led('FUME') + ' ' + lcd()[2]);
    const sp = /spraying (\d+) mL/.exec(serial()), cls1 = /fire class (\d)/.exec(serial());
    mark('S2', 'main', sp && cls1 && +sp[1] === SPRAY_ML[+cls1[1]] && new RegExp(sp[1] + 'mL').test(lcd()[3]), sp ? `class ${cls1[1]} → ${sp[1]} mL, LCD ${lcd()[3]}` : 'no spray line');
    let peak = W.temp; for (let i = 0; i < 40 && W.fire; i++) { await sim(500); peak = Math.max(peak, W.temp); }
    mark('T2', 'main', peak > 40 && /T:\d+C/.test(lcd()[2]), `peak ${peak.toFixed(1)} °C`);
    const offOk = await until(() => /OFF, \d+ mL sprayed for this fire/.test(serial()) && !out().sprPump, 30000);  // after the last look-again
    mark('S1', 'main', !W.fire && offOk, 'fire out, pump off');
    const tot = /OFF, (\d+) mL sprayed/.exec(serial());
    mark('S2', 'main', tot && Math.abs(+tot[1] - W.totalSprayL * 1000) <= 0.15 * +tot[1] + 10, tot ? `${tot[1]} mL counted, ${(W.totalSprayL * 1000).toFixed(0)} mL measured` : 'no total');
    const rep = await until(() => /FIRE REPORT: before [\d.]+ C, during \(peak\) [\d.]+ C, after [\d.]+ C/.test(serial()), 90000);
    const repLine = (serial().match(/FIRE REPORT:[^\n]*/) || [''])[0];
    const lcdRep = await until(() => /^T:\d+>\d+>\d+C \d+mL/.test(lcd()[3]), 13000);
    mark('T4', 'main', rep && lcdRep, repLine + ' | LCD ' + lcd()[3]);
    mark('L4', 'main', lcdRep, lcd()[3]);
    progress('Main sketch: gas');
    W.gasLeak = 600; await sim(1500);
    mark('F2', 'main', led('FUME') === 'Orange' && /GAS$/.test(lcd()[2]) && !out().sprPump, `${led('FUME')} ${lcd()[2]}`);
    W.gasLeak = 50; await sim(1500);
    mark('F1', 'main', led('FUME') === 'Green', 'cleared → ' + led('FUME'));
    mark('I2', 'main', true, '');

    // ================= DRY TEST sketch (no water yet, pretend tank) =================
    progress('Dry test: start-up');
    const dry = await (await fetch(DRY_URL, { cache: 'no-cache' })).text();
    r = await start(dry);
    await sim(2700);
    mark('D1', 'test', !r.error && fg.rt.state === 'running' && noWarn(serial()), r.error || '');
    mark('D4', 'test', !r.error, 'compiles');
    mark('L1', 'test', /^SPR:OFF/.test(lcd()[0]), lcd()[0]); mark('L2', 'test', /REF:OFF/.test(lcd()[0]), lcd()[0]);
    mark('I1', 'test', led('SPR') === 'Blue', 'standby ' + led('SPR'));
    mark('S3', 'test', led('FIRE') === 'off', 'no fire → ' + led('FIRE'));
    await sim(30000);
    mark('F1', 'test', led('FUME') === 'Green' && /OK [\d.]+V$/.test(lcd()[2]), led('FUME') + ' ' + lcd()[2]);
    for (let i = 0; i < 12; i++) { W.temp = 31; await sim(250); }
    mark('T1', 'test', /T:31C/.test(lcd()[2]), lcd()[2]); mark('L4', 'test', /T:31C/.test(lcd()[2]), lcd()[2]);
    W.temp = 28; await sim(2600);
    progress('Dry test: water level (HC-SR04, "real")');
    await fg.serialSend('real'); W.pumpPower = false; W.tank = 50; await sim(1500);
    const dm = /TANK:(\d+)%/.exec(lcd()[1]);
    mark('W1', 'test', dm && Math.abs(+dm[1] - 50) <= 3, lcd()[1]);
    const dWater = await until(() => /^WATER:\d+\/310mL/.test(lcd()[3]), 9000);
    const dwm = /^WATER:(\d+)\//.exec(lcd()[3]);
    mark('L3', 'test', dWater && dwm && Math.abs(+dwm[1] - 155) <= 15, lcd()[1] + ' / ' + lcd()[3]);
    await fg.serialSend('tank 60'); W.pumpPower = true; await sim(600);
    progress('Dry test: pretend tank refill');
    await fg.serialSend('tank 2');
    const tankCols = new Set(), refCols2 = new Set(), tankNames = new Set(); let refOn = false;
    for (let t = 0; t < 4500; t += 50) { await sim(50); tankCols.add(led('TANK')); refCols2.add(led('REF')); tankNames.add(lcd()[1].replace(/^TANK:\d+% /, '').replace('*', '')); if (out().refPump) refOn = true; }
    mark('R1', 'test', refOn && !out().refPump, 'refill ran, then stopped');
    mark('R2', 'test', ['Red', 'Orange', 'Blue', 'Green'].every(c => tankCols.has(c)) && ['EMPTY', 'NEAR EMPTY', 'HALF', 'FULL'].every(n => tankNames.has(n)), [...tankCols].join(' → '));
    mark('R3', 'test', ['Red', 'Blue', 'Green'].every(c => refCols2.has(c)), [...refCols2].join(' → '));
    mark('L2', 'test', refOn, 'REF:ON shown while refilling');
    mark('I2', 'test', ['Red', 'Blue', 'Green'].every(c => refCols2.has(c)), 'refill LED ' + [...refCols2].join(', '));
    await fg.serialSend('tank 60'); await sim(6000);
    progress('Dry test: fire classes ("heat")');
    const dcls = [], dnames = [];
    for (const h of [10, 20, 30, 40, 50]) { await fg.serialSend('heat ' + h); await sim(3000); dcls.push(led('FIRE')); dnames.push((/^FIRE:([A-Z ]+?)(?: \d+mL)?$/.exec(lcd()[3]) || [])[1]); }
    mark('S3', 'test', dcls.join() === 'Green,Blue,Yellow,Orange,Red', dcls.join(', '));
    mark('T3', 'test', dnames.join() === 'LOW,MODERATE,HIGH,VERY HIGH,EXTREME', dnames.join(', '));
    mark('I2', 'test', dcls.join() === 'Green,Blue,Yellow,Orange,Red', 'fire LED ' + dcls.join(', '));
    await fg.serialSend('heat 0'); await sim(12000); await fg.serialSend('tank 60'); await sim(600);
    progress('Dry test: a fire');
    W.intensity = 70; mark0 = serialAll().length; W.ignite(); await sim(1200);
    mark('S1', 'test', out().sprPump && out().k1, 'pump on within 1.2 s');
    mark('I1', 'test', led('SPR') === 'Green', 'spraying ' + led('SPR'));
    mark('L1', 'test', /^SPR:ON/.test(lcd()[0]), lcd()[0]);
    mark('F3', 'test', led('FUME') === 'Red' && /FIRE$/.test(lcd()[2]), led('FUME') + ' ' + lcd()[2]);
    const dsp = /fire class (\d) -> spraying (\d+) mL/.exec(serial());
    mark('S2', 'test', dsp && +dsp[2] === SPRAY_ML[+dsp[1]] && new RegExp(dsp[2] + 'mL').test(lcd()[3]), dsp ? `class ${dsp[1]} → ${dsp[2]} mL, LCD ${lcd()[3]}` : 'no spray line');
    let dpeak = W.temp; for (let i = 0; i < 16; i++) { await sim(500); dpeak = Math.max(dpeak, W.temp); }
    mark('T2', 'test', dpeak > 40, `peak ${dpeak.toFixed(1)} °C`);
    W.extinguish(); const doff = await until(() => !out().sprPump && !out().refPump, 8000);
    mark('S1', 'test', doff, 'pumps off after the sequence');
    const drep = await until(() => /FIRE REPORT: before [\d.]+ C, during \(peak\) [\d.]+ C, after [\d.]+ C/.test(serial()), 90000);
    const dlcdRep = await until(() => /^T:\d+>\d+>\d+C \d+mL/.test(lcd()[3]), 13000);
    mark('T4', 'test', drep && dlcdRep, (serial().match(/FIRE REPORT:[^\n]*/) || [''])[0] + ' | LCD ' + lcd()[3]);
    progress('Dry test: gas');
    W.gasLeak = 600; await sim(1500);
    mark('F2', 'test', led('FUME') === 'Orange' && /GAS [\d.]+V$/.test(lcd()[2]) && !out().sprPump, `${led('FUME')} ${lcd()[2]}`);
    W.gasLeak = 50; await sim(1500);
    mark('F1', 'test', led('FUME') === 'Green', 'cleared → ' + led('FUME'));
  } finally {
    fg.rt.stop(); W.reset(); fg.nvs.data = JSON.parse(nvsBefore); fg.nvs.save && fg.nvs.save();
    loadWires(wiresBefore); fg.testDriving = false;
  }
  // the video (D6): there when the file is published
  try { const v = await fetch(VIDEO_URL, { method: 'HEAD', cache: 'no-cache' }); res.D6.main = v.ok; res.D6.notes.main = v.ok ? 'demo video published' : 'no video yet'; } catch { res.D6.main = false; }
  return res;
}

// ---------- the page ----------
export function createCriteriaPage({ page, fg, onRun }) {
  let state = null, manual = {}, running = false;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { }
  try { manual = JSON.parse(localStorage.getItem(MANUAL_KEY) || '{}'); } catch { }
  // no check run on this device yet: show the results published with the site (the last full run)
  if (!state) fetch(RESULTS_URL, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.results && !state) { state = { ...j, published: true }; if (!page.hidden) render(); } }).catch(() => { });
  const cell = v => v === true ? '<span class="cok" title="Passed in the simulator">✔</span>' : v === false ? '<span class="cbad" title="Failed in the simulator">✘</span>' : '<span class="mu">—</span>';
  function render(msg = '') {
    const r = state && state.results || {};
    const autoIds = ALL.filter(x => x[3]).map(x => x[0]);
    const passMain = autoIds.filter(id => r[id] && r[id].main === true).length, passTest = autoIds.filter(id => r[id] && r[id].test === true).length;
    const testIds = autoIds.filter(id => !['D6'].includes(id));
    const real = ALL.filter(([id]) => manual[id]).length;
    page.innerHTML = `
      <div class="shoptop"><div><h1>Criteria</h1><small>Team Workshop 2.30 brief (Team Workshop and Personal Reading v2.0, pages 5–12): every criterion, checked in the simulator for the main sketch and the dry-test sketch, plus your tick for the real build.</small></div>
        <div class="row"><button class="sm primary" id="crRun" ${running ? 'disabled' : ''}>${running ? 'Checking…' : 'Run the checks'}</button></div></div>
      <div class="crsum">
        <div><b>${passMain} / ${autoIds.length}</b><span>main sketch (sim)</span></div>
        <div><b>${passTest} / ${testIds.length}</b><span>dry-test sketch (sim)</span></div>
        <div><b>${real} / ${ALL.length}</b><span>ticked on the real build</span></div>
        <div class="mu small" id="crMsg">${esc(msg || (state ? (state.published ? 'Published results, checked ' : 'Last checked on this device ') + new Date(state.at).toLocaleString() : 'Not checked yet: press “Run the checks” (about a minute).'))}</div>
      </div>
      <h2>Demo video <span class="mu small">(main sketch, simulated)</span></h2>
      <div class="crvideo"><video id="crVideo" controls preload="metadata" playsinline poster="media/fire-guard-demo.jpg" src="${VIDEO_URL}"></video>
        <p class="mu small">The full sequence: start-up, a fire (sprinkler volume, fire classes, fume LED), fire out with the temperature before / during / after, gas, and a tank refill. <a href="${VIDEO_URL}" download>Download the video</a> for the GDrive.</p></div>
      ${GROUPS.map(([title, items]) => `
        <h2>${esc(title)}</h2>
        <table class="ttable crtable"><thead><tr><th>#</th><th>Criterion</th><th>How it is met</th><th title="Main sketch, tank with water">Main</th><th title="Dry-test sketch, no water yet">Test</th><th title="Tick when you have seen it on the real build">Real</th></tr></thead><tbody>
          ${items.map(([id, text, how, auto]) => { const x = r[id] || {}; const note = [x.notes && x.notes.main && 'Main: ' + x.notes.main, x.notes && x.notes.test && 'Test: ' + x.notes.test].filter(Boolean).join('\n');
            return `<tr class="${manual[id] ? 'ok' : ''}"><td>${id}</td><td>${esc(text)}</td><td class="mu small" title="${esc(note)}">${esc(how)}</td>
              <td>${auto ? cell(x.main) : '<span class="mu" title="Manual">·</span>'}</td><td>${auto && id !== 'D6' ? cell(x.test) : '<span class="mu">·</span>'}</td>
              <td><input type="checkbox" data-crit="${id}" ${manual[id] ? 'checked' : ''} aria-label="${id} seen on the real build"></td></tr>`; }).join('')}
        </tbody></table>`).join('')}`;
    page.querySelector('#crRun').onclick = run;
    page.querySelectorAll('[data-crit]').forEach(cb => cb.onchange = () => { manual[cb.dataset.crit] = cb.checked; try { localStorage.setItem(MANUAL_KEY, JSON.stringify(manual)); } catch { } render(); });
  }
  async function run() {
    if (running) return; running = true; render('Checking… (the simulator runs both sketches; your wiring and code are put back after)');
    try {
      const results = await runChecks(fg, m => { const el = page.querySelector('#crMsg'); if (el) el.textContent = m + '…'; });
      state = { at: Date.now(), results }; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { }
      running = false; render(); onRun && onRun();
    } catch (e) { running = false; render('Check stopped: ' + e.message); }
    return state;
  }
  return { render, run, get state() { return state; } };
}
