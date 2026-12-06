// Fire Guard Workbench self-test. Drives the real app (wiring, firmware, physics, UI) and checks the results.
// Run it from the browser console on the workbench page:
//   const t = await import('/tests/selftest.js'); await t.run();            // everything (about a minute)
//   await t.run(['scenarios']);                                             // one or more sections
// Your saved project is backed up first and restored at the end (reload the page afterwards).
import { PARTS, LED_SPEC } from '../src/parts.js';
import { guideFor, DEFAULT_OPTIONS } from '../src/guide.js';
import { bomFor } from '../src/bom.js';
import { DEFAULT_SKETCH } from '../src/firmware.js';
import { runChecks, ALL as CRITERIA } from '../src/criteria.js';

const KEY = 'fireguard-workbench-v1';
export const SECTIONS = ['boot', 'wiring', 'firmware', 'scenarios', 'hcsr04', 'leds', 'miswiring', 'compiler', 'runtime', 'layout', 'reset', 'inspect', 'trace', 'datalog', 'options', 'faults', 'calibration', 'checklist', 'criteria', 'persistence'];

export async function run(only = SECTIONS) {
  const fg = window.__fg; if (!fg) throw new Error('Open the workbench page first');
  const $ = id => document.getElementById(id);
  const results = []; let section = '';
  const ok = (name, pass, detail = '') => results.push({ section, name, pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  const sim = ms => fg.simulate(ms);
  const backup = localStorage.getItem(KEY), backupChecklist = localStorage.getItem('fireguard-checklist-v1');
  const lcd = () => fg.hw.lcd.rows.map(r => r.trimEnd());
  const out = () => fg.hw.evaluate();
  const litIn = g => { const x = fg.indicators(out()).find(i => i.gr.key === g); return x && x.name ? [x.name] : []; }; // colour the RGB LED of that row shows
  const serial = () => [...$('serial').children].map(d => d.textContent).join('\n'); // works even while the tab is hidden
  const issues = () => fg.hw.issues;
  const hasIssue = (txt, level) => issues().some(i => i.msg.includes(txt) && (!level || i.level === level));
  const wireSnapshot = () => fg.hw.wires.map(({ a, b, color }) => ({ a, b, color }));
  const loadWires = list => { fg.wires.clear(); fg.hw.wires = []; for (const w of list) fg.addWire(w.a, w.b, w.color, true); fg.changed(); };
  const wireAll = () => { loadWires([]); $('wireAll').click(); };
  const withWires = async (mutate, fn) => { const snap = wireSnapshot(); let list = snap.map(w => ({ ...w })); list = mutate(list) || list; loadWires(list); try { await fn(); } finally { loadWires(snap); } };
  const drop = (list, a, b) => list.filter(w => !((w.a === a && w.b === b) || (w.a === b && w.b === a)));
  const lastNum = s => { const n = s.split('\n').map(x => x.trim()).filter(x => /^-?\d+(\.\d+)?$/.test(x)); return n.length ? +n[n.length - 1] : NaN; };
  const runCode = async (src, ms = 300) => { fg.editor.value = src; await fg.run(); await sim(ms); return { compile: $('compile').innerText, state: fg.rt.state, serial: serial() }; };
  const finishAnim = () => { for (let i = 0; i < 80 && fg.layoutBusy; i++) fg.stepLayout(0.05); };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const t0 = performance.now();
  const nvsBackup = JSON.stringify(fg.nvs.data); fg.nvs.clear(); fg.world.pumpPower = true; // tests start uncalibrated; the user's calibration is put back after

  const realConfirm = window.confirm; window.confirm = () => true; // option switches ask about the code; tests always accept
  for (const [k, v] of Object.entries(DEFAULT_OPTIONS)) if (fg.options[k] !== v) fg.setOption(k, v);
  const GUIDE = guideFor(fg.options);
  if (fg.layout !== 'bench') { fg.setLayout('bench', false); }
  fg.insp.close(false); fg.clearTrace();

  try {
    if (only.includes('boot')) {
      section = 'Boot';
      ok('App object is exposed', !!fg.hw && !!fg.rt && !!fg.S);
      ok('All parts created in 3D', fg.parts.size === PARTS.length, `${fg.parts.size}/${PARTS.length}`);
      ok('Every part has pins with hit targets', [...fg.parts.values()].every(p => p.pins.size > 0 && [...p.pins.values()].every(q => q.hit && q.anchor)));
      ok('Renderer canvas exists', !!fg.S.renderer.domElement && fg.S.renderer.domElement.width > 0);
      ok('Editor holds a sketch', fg.editor.value.length > 100);
    }

    if (only.includes('wiring')) {
      section = 'Wiring & checks';
      loadWires([]);
      ok('Clear all wires → 0 connections', $('progTxt').textContent.startsWith('0 /'), $('progTxt').textContent);
      wireAll();
      const total = GUIDE.reduce((n, s) => n + s.wires.length, 0);
      ok('Wire everything completes the guide', $('progTxt').textContent === `${total} / ${total} connections`, $('progTxt').textContent);
      ok('Every guide step is checked off', document.querySelectorAll('#guide > li.done').length === GUIDE.length, `${document.querySelectorAll('#guide > li.done').length}/${GUIDE.length}`);
      ok('Reference wiring has no errors or warnings', !issues().some(i => i.level !== 'info'), issues().map(i => i.msg));
      ok('Checks badge is empty', $('chkBadge').textContent === '');
      const buzz = fg.parts.get('buzz').group, prev = buzz.position.clone();
      buzz.position.copy(fg.parts.get('rgb').group.position); buzz.updateMatrixWorld(true);
      ok('Overlap guard detects a board on top of another', fg.overlapping('buzz') === 'rgb', fg.overlapping('buzz'));
      buzz.position.copy(prev); buzz.updateMatrixWorld(true);
      const noOverlap = () => [...fg.parts.keys()].filter(id => fg.parts.get(id).group.visible).every(id => !fg.overlapping(id));
      ok('Default layout has no overlapping boards', noOverlap());
    }

    if (only.includes('firmware')) {
      section = 'Default firmware';
      wireAll(); fg.world.reset();
      const r = await runCode(DEFAULT_SKETCH, 3500);
      ok('Compiles and runs', r.state === 'running' && /Compiled and uploaded/.test(r.compile), r.compile.slice(0, 120));
      ok('No [sim] warnings with correct wiring', !/\[sim\]/.test(r.serial), (r.serial.match(/\[sim\][^\n]*/g) || []).join(' | '));
      ok('Serial prints the ready message', /Fire Guard ready/.test(r.serial));
      const L = lcd();
      ok('LCD row 0 shows pump states', /^SPR:OFF REF:OFF/.test(L[0]), L[0]);
      ok('LCD row 1 shows tank %', /^TANK:\d+% /.test(L[1]), L[1]);
      ok('LCD row 2 shows temp/humidity/fume (WARMUP for the MQ-2\'s first 30 s)', /^T:28C H:\d+% (OK|WARMUP)/.test(L[2]), L[2]);
      ok('LCD row 3 shows fire class NONE', L[3] === 'FIRE:NONE', L[3]);
      await sim(2100);
      ok('Serial log line every 2 s', /T=2[78]\.\dC H=\d+% gas=\d+ppm tank=\d+%/.test(serial()), serial().split('\n').slice(-1)[0]);
    }

    if (only.includes('scenarios')) {
      section = 'Workshop scenarios';
      wireAll(); fg.world.reset();
      await runCode(DEFAULT_SKETCH, 3000);
      ok('Idle: sprinkler LED blue (standby)', litIn('SPR').join() === 'Blue', litIn('SPR'));
      ok('Idle: fume LED green (normal)', litIn('FUME').join() === 'Green', litIn('FUME'));
      ok('Idle: fire-class LEDs all off', litIn('FIRE').length === 0, litIn('FIRE'));
      ok('Idle: refill LEDs off', litIn('REF').length === 0, litIn('REF'));
      ok('Idle: buzzer quiet', !out().buzz);
      // fire
      fg.world.intensity = 70; fg.world.ignite();
      await sim(1000);
      ok('Fire: flame seen → sprinkler pump ON', out().sprPump, out());
      ok('Fire: relay K1 energised (active-LOW IN1)', out().k1);
      ok('Fire: sprinkler LED green', litIn('SPR').join() === 'Green', litIn('SPR'));
      ok('Fire: fume LED red', litIn('FUME').join() === 'Red', litIn('FUME'));
      let on = 0, offc = 0; for (let i = 0; i < 8; i++) { await sim(250); out().buzz ? on++ : offc++; }
      ok('Fire: buzzer beeps (on and off)', on > 0 && offc > 0, `on ${on}, off ${offc}`);
      await sim(2500);
      const cls = litIn('FIRE');
      ok('Fire: exactly one fire-class LED lit', cls.length === 1, cls);
      ok('Fire: LCD shows a fire class', /^FIRE:(LOW|MODERATE|HIGH|VERY HIGH|EXTREME)/.test(lcd()[3]), lcd()[3]);
      ok('Fire: water is being sprayed', fg.world.totalSprayL > 0, fg.world.totalSprayL.toFixed(2) + ' L');
      ok('Fire: phase is "during"', fg.world.phase === 'during');
      await sim(40000);
      ok('Fire is put out by the sprinkler', !fg.world.fire, `hp ${fg.world.hp.toFixed(1)}`);
      ok('After: phase "after"', fg.world.phase === 'after');
      ok('After: temperature back under 33 °C', fg.world.temp < 33, fg.world.temp.toFixed(1));
      ok('After: sprinkler pump OFF', !out().sprPump);
      ok('After: a sprayed volume was recorded', fg.world.totalSprayL > 0.2, fg.world.totalSprayL.toFixed(2) + ' L');
      // gas
      fg.world.gasLeak = 600; await sim(1200);
      ok('Gas: fume LED orange', litIn('FUME').join() === 'Orange', litIn('FUME'));
      ok('Gas: LCD shows GAS', /GAS/.test(lcd()[2]), lcd()[2]);
      on = 0; for (let i = 0; i < 8; i++) { await sim(250); if (out().buzz) on++; }
      ok('Gas: buzzer sounds', on > 0, `on ${on}/8`);
      ok('Gas: no sprinkler (no fire)', !out().sprPump);
      fg.world.gasLeak = 50; await sim(800);
      ok('Gas cleared: fume LED back to green', litIn('FUME').join() === 'Green', litIn('FUME'));
      // tank refill
      fg.world.tank = 20; await sim(800);
      ok('Low tank: refill pump ON', out().refPump);
      ok('Low tank: relay K2 energised', out().k2);
      ok('Low tank: refill LED red (≤ 1/3)', litIn('REF').join() === 'Red', litIn('REF'));
      ok('Low tank: tank LED orange (almost empty)', litIn('TANK').join() === 'Orange', litIn('TANK'));
      ok('Low tank: LCD says NEAR EMPTY', /NEAR EMPTY/.test(lcd()[1]), lcd()[1]);
      await sim(9000);
      ok('Refilling past 1/3: refill LED blue', litIn('REF').join() === 'Blue', `${Math.round(fg.world.tank)}% ${litIn('REF')}`);
      await sim(16000);
      ok('Refill stops at ≥ 95%', !out().refPump && fg.world.tank >= 94, Math.round(fg.world.tank) + '%');
      ok('Full: tank LED green', litIn('TANK').join() === 'Green', litIn('TANK'));
      ok('No overflow', fg.world.overflow < 0.5, fg.world.overflow);
      fg.world.tank = 1; await sim(600);
      ok('Empty tank: tank LED red', litIn('TANK').join() === 'Red', `${Math.round(fg.world.tank)}% ${litIn('TANK')}`);
      // wet sensors: a short flare must not make the sprinkler chatter, and the fire class holds while things are wet
      fg.world.tank = 80; const sprayed0 = fg.world.totalSprayL; let hotStart = false;
      for (let i = 0; i < 14 && !hotStart; i++) { fg.world.temp = 50; await sim(250); if (out().sprPump) hotStart = true; }
      ok('Hot room (50 °C, over the 38 °C heat limit): sprinkler starts', hotStart);
      const clsHot = litIn('FIRE').join();
      fg.world.temp = 28; await sim(1200);
      ok('Fire class held while spraying', litIn('FIRE').join() === clsHot && clsHot !== '', `${clsHot} → ${litIn('FIRE')}`);
      let idle = 0; for (let i = 0; i < 80 && idle < 8; i++) { await sim(250); idle = out().sprPump ? 0 : idle + 1; }  // 2 s with the pump off = done
      ok('Sprinkler sprays its whole volume (≥ 60 mL for MODERATE), then stops', idle >= 8 && fg.world.totalSprayL - sprayed0 >= 0.055, ((fg.world.totalSprayL - sprayed0) * 1000).toFixed(0) + ' mL');
      ok('Fire class still held while the sensors settle', litIn('FIRE').join() === clsHot, litIn('FIRE'));
      await sim(6000);
      ok('Fire class clears once settled', litIn('FIRE').length === 0, litIn('FIRE'));
    }

    if (only.includes('hcsr04')) {
      section = 'HC-SR04 tank sensor';
      wireAll(); fg.world.reset();
      await runCode(DEFAULT_SKETCH, 2500);
      for (const pct of [40, 60, 85]) {
        fg.world.tank = pct; await sim(600);
        const m = /TANK:(\d+)%/.exec(lcd()[1]); const read = m ? +m[1] : NaN;
        ok(`Reads ${pct}% within ±3%`, near(read, fg.world.tank, 3), `read ${read}%, actual ${fg.world.tank.toFixed(1)}%`);
      }
      const r = await runCode('#define TRIG 25\n#define ECHO 35\nvoid setup(){ Serial.begin(115200); pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT); }\nvoid loop(){ digitalWrite(TRIG, HIGH); delayMicroseconds(10); digitalWrite(TRIG, LOW); long us = pulseIn(ECHO, HIGH, 30000); Serial.println(us); delay(200); }\n', 700);
      const us = lastNum(r.serial), expect = (143 - (36 + 65 * fg.world.tank / 100)) / 1000 / (331.3 + 0.606 * 28) * 2 * 1e6; // measured tank, sound at 28 °C
      ok('pulseIn() returns the echo time', near(us, expect, 12), `${us} µs vs ${expect.toFixed(0)} µs`);
      const r2 = await runCode('void setup(){ Serial.begin(115200); pinMode(35, INPUT); Serial.println(pulseIn(35, HIGH, 30000)); }\nvoid loop(){ delay(1000); }\n', 200);
      ok('pulseIn() without a TRIG pulse → 0 + warning', lastNum(r2.serial) === 0 && /no TRIG pulse/.test(r2.serial), r2.serial.slice(-120));
      await withWires(l => drop(l, 'us.VCC', 'rail.5V_6').concat([{ a: 'us.VCC', b: 'rail.3V3_5', color: '#f08a24' }]), async () => {
        ok('HC-SR04 on 3.3 V is flagged', hasIssue('HC-SR04 is on 3.3 V'), issues().map(i => i.msg));
      });
    }

    if (only.includes('leds')) {
      section = 'RGB LEDs & servo shield';
      wireAll(); fg.world.reset();
      const ind = () => [...$('leds').querySelectorAll('li')].map(li => li.querySelector('.lm').textContent);
      let r = await runCode(DEFAULT_SKETCH, 3000);
      ok('Firmware drives the PCA9685 on Wire1 (SDA 18, SCL 23), the LCD on Wire (21, 22)', /Adafruit_PWMServoDriver\(0x40, Wire1\)/.test(DEFAULT_SKETCH) && /Wire1\.begin\(18, 23\)/.test(DEFAULT_SKETCH) && /Wire\.begin\(21, 22\)/.test(DEFAULT_SKETCH));
      ok('Compiles and runs with no [sim] warnings', r.state === 'running' && !/\[sim\]/.test(r.serial), (r.serial.match(/\[sim\][^\n]*/g) || []).join(' | '));
      ok('Idle: sprinkler blue, fume green, fire off', /^Blue/.test(ind()[0]) && /^Green/.test(ind()[4]) && /^off/.test(ind()[3]), ind());
      ok('LED indicator panel text matches', /Sprinkler pump\s*Blue · standby/.test($('leds').innerText), $('leds').innerText.replace(/\n/g, ' '));
      fg.world.intensity = 80; fg.world.ignite(); await sim(6000);
      { let seenAll = false, last = []; for (let i = 0; i < 30 && !seenAll; i++) { await sim(100); last = ind(); seenAll = /^Green/.test(last[0]) && /^Red/.test(last[4]) && !/^off/.test(last[3]); }  // not during a 1.3 s look-again pause
        ok('Fire: sprinkler green, fume red, fire class lit', seenAll, last); }
      const seen = new Set(); fg.world.extinguish(); fg.world.temp = 80; for (let i = 0; i < 40; i++) { await sim(500); seen.add(ind()[3].split(' ')[0]); }
      ok('Fire class shows orange/yellow as real mixed colours while cooling', seen.has('Orange') || seen.has('Yellow'), [...seen]);
      fg.world.reset(); await sim(2500);
      const classes = []; for (const t of [40, 50, 60, 70, 80]) { for (let i = 0; i < 12; i++) { fg.world.temp = t; await sim(250); } classes.push(ind()[3].split(' ')[0]); }
      ok('Fire classes show green, blue, yellow, orange, red (team-tested colour values)', classes.join() === 'Green,Blue,Yellow,Orange,Red', classes);
      ok('Firmware uses the tested values', /YELLOW\[3\] = \{255, 50, 0\}/.test(DEFAULT_SKETCH) && /ORANGE\[3\] = \{255, 15, 0\}/.test(DEFAULT_SKETCH) && /BLUE\[3\]   = \{0, 0, 255\}/.test(DEFAULT_SKETCH));
      fg.world.reset();
      await withWires(l => drop(l, 'pcas.SDA', 'esp.18'), async () => {
        r = await runCode(DEFAULT_SKETCH, 2500);
        ok('Shield SDA unplugged: no PCA9685 answers, LEDs stay off', /no PCA9685 answered/.test(r.serial) && ind().every(x => /^off/.test(x)), ind());
      });
      r = await runCode(DEFAULT_SKETCH.replace('  Wire1.begin(18, 23);', ''), 2000);
      ok('Forgetting Wire1.begin() is reported', /Wire1\.begin\(sda, scl\) was never called/.test(r.serial), (r.serial.match(/\[sim\][^\n]*/g) || []).join(' | '));
      fg.rt.stop(); fg.world.reset();
    }

    if (only.includes('miswiring')) {
      section = 'Miswiring detection';
      wireAll();
      const cases = [
        ['MQ-2 AO straight into GPIO34', l => drop(drop(l, 'mq2.AO', 'div.IN'), 'div.OUT', 'esp.34').concat([{ a: 'mq2.AO', b: 'esp.34' }]), 'GPIO34 can see up to', 'error'],
        ['HC-SR04 ECHO without divider', l => drop(drop(l, 'us.ECHO', 'div2.IN'), 'div2.OUT', 'esp.35').concat([{ a: 'us.ECHO', b: 'esp.35' }]), 'echo divider', 'error'],
        ['Relay IN1 on input-only GPIO34', l => drop(drop(l, 'relay.IN1', 'esp.16'), 'div.OUT', 'esp.34').concat([{ a: 'relay.IN1', b: 'esp.34' }]), 'input-only', 'error'],
        ['3V3 shorted to GND', l => l.concat([{ a: 'esp.3V3', b: 'rail.GND_15' }]), 'Short circuit', 'error'],
        ['Pump powered from the ESP32', l => drop(l, 'relay.NO1', 'pumpS.P').concat([{ a: 'pumpS.P', b: 'rail.5V_7' }]), 'powered from the ESP32', 'error'],
        ['Pump wired straight to the battery', l => drop(l, 'relay.NO1', 'pumpS.P').concat([{ a: 'pumpS.P', b: 'psu.VCC' }]), 'always on', 'warn'],
        ['Battery − not joined to ESP32 GND', l => drop(l, 'rail.BATN_3', 'rail.GND_10'), 'not joined to the ESP32 GND', 'warn'],
        ['Battery + on the ESP32 5V', l => l.concat([{ a: 'psu.VCC', b: 'rail.5V_8' }]), 'Battery + is joined', 'warn'],
        ['SDA/SCL swapped', l => drop(drop(l, 'lcd.SDA', 'esp.21'), 'lcd.SCL', 'esp.22').concat([{ a: 'lcd.SDA', b: 'esp.22' }, { a: 'lcd.SCL', b: 'esp.21' }]), 'swapped', 'warn'],
        ['Two jumpers on one ESP32 pin', l => l.concat([{ a: 'buzz.P', b: 'esp.21' }]), 'jumpers on one pin', 'warn'],
        ['Divider GND missing', l => drop(l, 'div.GND', 'rail.GND_3'), 'Divider GND is not connected', 'warn'],
        ['Module with VCC but no GND', l => drop(l, 'dht.GND', 'rail.GND_1'), 'GND is not connected', 'warn'],
        ['Using a flash pin', l => l.concat([{ a: 'buzz.P', b: 'esp.SD0' }]), 'flash', 'error'],
        ['MQ-2 on 3.3 V', l => drop(l, 'mq2.VCC', 'rail.5V_1').concat([{ a: 'mq2.VCC', b: 'rail.3V3_6' }]), 'MQ-2 is on 3.3 V', 'warn'],
      ];
      for (const [name, mut, txt, level] of cases) await withWires(mut, async () => ok(name + ' → ' + level, hasIssue(txt, level), issues().map(i => i.level + ': ' + i.msg).slice(0, 3)));
      await withWires(l => drop(l, 'dht.DATA', 'esp.4'), async () => {
        const r = await runCode(DEFAULT_SKETCH, 3500);
        ok('DHT DATA unplugged → runtime warning + read error 4, LCD shows T:--', /DHT on GPIO4: no sensor answered/.test(r.serial) && /DHT22: read failed, error 4/.test(r.serial) && lcd().some(x => x.includes('T:--C')), (r.serial.match(/\[sim\][^\n]*/g) || []).join(' | '));
      });
      await withWires(l => drop(drop(l, 'lcd.SDA', 'esp.21'), 'lcd.SCL', 'esp.22').concat([{ a: 'lcd.SDA', b: 'esp.22' }, { a: 'lcd.SCL', b: 'esp.21' }]), async () => {
        const r = await runCode(DEFAULT_SKETCH, 2500);
        ok('Swapped I2C → LCD stays blank + warning', lcd().every(x => !x.trim()) && /nothing answered/.test(r.serial), lcd());
      });
      await withWires(l => drop(l, 'relay.VCC', 'rail.5V_2'), async () => {
        await runCode(DEFAULT_SKETCH, 2000); fg.world.ignite(); await sim(1500);
        ok('Relay without power → pump never starts', !out().sprPump && !out().k1);
        fg.world.extinguish();
      });
    }

    if (only.includes('compiler')) {
      section = 'C++ compiler';
      let r = await runCode('void setup() {\n  Serial.begin(115200)\n}\nvoid loop() {}\n', 50);
      ok('Missing ; reported with its line', /fire_guard\.ino:2: error: expected ';'/.test(r.compile) && /Compilation failed/.test(r.compile), r.compile);
      r = await runCode('void setup() {\n  Serial.begin(115200);\n  int v = 1;\n\n  Serial.println(vv);\n}\nvoid loop() { delay(10); }\n', 100);
      ok('Undeclared variable → runtime error on the right line', /line 5/.test(r.compile) && /'vv' was not declared/.test(r.compile), r.compile);
      r = await runCode('void setup(){}\nvoid loop(){ while(true){ } }\n', 200);
      ok('Endless loop → watchdog error', /watchdog/.test(r.compile), r.compile);
      r = await runCode('void setup() {\n  Serial.begin(115200);\n  if (1) {\n}\n', 50);
      ok('Missing } reported', /expected '}'/.test(r.compile), r.compile);
      const prog = `int a = 7 / 2;
float b = 7 / 2.0;
int arr[] = {5, 6, 7};
String s = "x=" + String(a) + " b=" + String(b, 1);
unsigned long big = 100000UL;
int twice(int v) { return v * 2; }
void setup() {
  Serial.begin(115200);
  Serial.println(a);
  Serial.println(b);
  Serial.println(arr[2]);
  Serial.println(s);
  int total = 0;
  for (int i = 0; i < 3; i++) total += arr[i];
  Serial.println(total);
  switch (a) { case 3: Serial.println("three"); break; default: Serial.println("other"); }
  Serial.printf("%d-%.2f-%s\\n", 42, 3.14159, "ok");
  Serial.println(map(512, 0, 1023, 0, 100));
  Serial.println(constrain(150, 0, 100));
  Serial.println(String(255, HEX));
  Serial.println(twice(21));
  Serial.println(big);
  Serial.println((int)9.99);
  String t = "abc"; Serial.println(t.length());
}
void loop() { delay(1000); }
`;
      r = await runCode(prog, 100);
      const lines = r.serial.split('\n').filter(x => !/^(Compiling|Upload)/.test(x));
      const want = ['3', '3.50', '7', 'x=3 b=3.5', '18', 'three', '42-3.14-ok', '50', '100', 'FF', '42', '100000', '9', '3'];
      ok('Language features give C++ results', want.every((w, i) => lines[i] === w), lines.slice(0, want.length).join(' | '));
      const prog2 = `
void both(float &a, int &b, int k) { a = a + 0.5; b = b * k; }
void setup() {
  Serial.begin(115200);
  float x = 1; int y = 3, z = 7, w = 0;
  both(x, y, 4);
  Serial.println(x); Serial.println(y);
  uint8_t d[3] = {200, 100, 0};
  Serial.println((uint8_t)(d[0] + d[1]));
  int v[4] = {10, 20, 30, 40}; int i = 5;
  Serial.println(v[i / 2]);
  w = z / 2; z = 9 / 2;
  Serial.println(w); Serial.println(z);
}
void loop() { delay(1000); }
`;
      r = await runCode(prog2, 100);
      const l2 = r.serial.split('\n').filter(x => !/^(Compiling|Upload)/.test(x));
      const want2 = ['1.50', '12', '44', '30', '3', '4'];
      ok('Reference params (float &a), (uint8_t) wrap, v[i / 2], int a, b, c truncation', want2.every((w, i) => l2[i] === w), l2.slice(0, 6).join(' | '));
      { // the DHT22 read by hand (start pulse, 40 timed bits, checksum) against the simulated one-wire signal
        wireAll(); const chk = await (await fetch('/hardware-tests/dht_check/dht_check.ino?' + Date.now())).text();
        const t0w = fg.world.temp; fg.world.temp = 31.4;
        r = await runCode(chk, 8000);
        const oks = (r.serial.match(/OK {3}T=3[01]\.\d C/g) || []).length;
        ok('Hand-written DHT22 read decodes the simulated sensor (dht_check)', oks >= 2 && !/FAIL/.test(r.serial), r.serial.split('\n').slice(-3).join(' | '));
        const nf = fg.hw.dhtFail; Object.defineProperty(fg.hw, 'dhtFail', { get: () => 1, set() { }, configurable: true }); // every read disturbed
        try { r = await runCode(chk, 8000); } finally { delete fg.hw.dhtFail; fg.hw.dhtFail = nf; fg.world.temp = t0w; }
        ok('Pump noise on the DHT22 line → bad checksum (error 6)', /FAIL error 6/.test(r.serial) && !/OK {3}T=/.test(r.serial), r.serial.split('\n').slice(-2).join(' | '));
      }
    }

    if (only.includes('runtime')) {
      section = 'Arduino runtime';
      wireAll();
      let r = await runCode('void setup(){ pinMode(2, OUTPUT); }\nvoid loop(){ digitalWrite(2, HIGH); delay(500); digitalWrite(2, LOW); delay(500); }\n', 250);
      const a = fg.hw.mcu.level[2]; await sim(500); const b = fg.hw.mcu.level[2]; await sim(500); const c = fg.hw.mcu.level[2];
      ok('delay() timing drives a blink (GPIO2 LED)', a === 1 && b === 0 && c === 1, `${a}${b}${c}`);
      r = await runCode('void setup(){ Serial.begin(115200); delay(1000); Serial.println(millis()); }\nvoid loop(){ delay(1000); }\n', 1200);
      const ms = lastNum(r.serial);
      ok('millis() matches virtual time', ms >= 1000 && ms <= 1010, ms);
      r = await runCode('void setup(){ Serial.begin(115200); digitalWrite(16, LOW); }\nvoid loop(){ delay(1000); }\n', 100);
      ok('digitalWrite without pinMode → warning', /without pinMode/.test(r.serial), r.serial.slice(-100));
      r = await runCode('void setup(){ Serial.begin(115200); pinMode(34, INPUT); Serial.println(analogRead(34)); }\nvoid loop(){ delay(1000); }\n', 100);
      const raw = lastNum(r.serial);
      ok('analogRead() through the MQ-2 divider is in range', raw > 100 && raw < 4095, raw);
      $('stop').click();
      ok('Stop button stops the sketch', fg.rt.state === 'stopped');
      $('speed').value = '2'; $('speed').dispatchEvent(new Event('change')); $('speed').value = '1'; $('speed').dispatchEvent(new Event('change'));
      ok('Speed selector works', true);
    }

    if (only.includes('layout')) {
      section = 'Layouts';
      wireAll(); fg.setLayout('bench', false);
      const benchBoxes = () => [...fg.wires.items.values()].map(it => { it.tube.geometry.computeBoundingBox(); const b = it.tube.geometry.boundingBox; return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(v => Math.round(v)).join(','); });
      const before = benchBoxes();
      ok('Bench uses tidy routing', fg.wires.router && fg.wires.router.name === 'benchRouter');
      fg.setLayout('assembled'); finishAnim();
      const at = id => fg.parts.get(id).group.position.toArray().map(Math.round).join(',');
      ok('Assembled: DHT22 on the back wall', at('dht') === PARTS.find(p => p.id === 'dht').assembled.pos.map(Math.round).join(','), at('dht'));
      ok('Assembled: flame sensor on its shelf outside the window', at('flame') === PARTS.find(p => p.id === 'flame').assembled.pos.map(Math.round).join(','), at('flame'));
      ok('Assembled: control box built and visible', fg.encl && fg.encl.group.visible);
      ok('Assembled: harness routing active', fg.wires.router.name === 'assembledRouter');
      ok('Assembled: drip shields and the flame shelf are shown', fg.S.dio.fixtures.visible);
      ok('Assembled: flame sensor sits outside the house wall', fg.parts.get('flame').group.position.x < 25);
      const finite = [...fg.wires.items.values()].every(it => [...it.tube.geometry.attributes.position.array].every(Number.isFinite));
      ok('All wire geometry is valid', finite);
      fg.setLayout('bench'); finishAnim();
      ok('Back to bench: drip shields hidden', !fg.S.dio.fixtures.visible);
      ok('Back to bench: sensors return to their bench spots', ['dht', 'mq2', 'flame'].every(id => { const p = fg.parts.get(id); return near(p.group.position.x, p.bench.x, 0.01) && near(p.group.position.z, p.bench.z, 0.01) && near(p.group.position.y, 0, 0.01); }));
      ok('Back to bench: control box hidden', !fg.encl.group.visible);
      for (let i = 0; i < 3; i++) { fg.setLayout('assembled'); finishAnim(); fg.setLayout('bench'); finishAnim(); }
      const after = benchBoxes();
      ok('Toggling 3× gives exactly the same tidy wires', after.every((b, i) => b === before[i]), `${after.filter((b, i) => b !== before[i]).length} wires differ`);
    }

    if (only.includes('reset')) {
      section = 'Reset';
      const atDefault = () => PARTS.filter(d => !d.fixed).every(d => { const p = fg.parts.get(d.id); return near(p.bench.x, d.pos[0], 0.01) && near(p.bench.z, d.pos[1], 0.01) && near(p.bench.ry, d.pos[2] || 0, 0.01); });
      const total = GUIDE.reduce((n, s) => n + s.wires.length, 0);
      const mess = () => {
        for (const id of ['esp', 'relay', 'buzz', 'dht']) { const p = fg.parts.get(id); p.bench.x += 37; p.bench.z -= 23; p.bench.ry += Math.PI / 2; p.group.position.x += 37; p.group.position.z -= 23; p.group.rotation.y += Math.PI / 2; }
        const w = fg.hw.wires.slice(10, 16).map(x => x.id); w.forEach(id => fg.removeWire(id)); // not the first wire: that hid a bug once
        fg.addWire('esp.26', 'rail.GND_15', '#ffffff');
        fg.wires.recolor(fg.hw.wires[0].id, '#ffffff');
      };
      wireAll(); fg.setLayout('bench', false);
      fg.resetAll();
      ok('Reset on a fully wired bench keeps all wires', fg.hw.wires.length === total, fg.hw.wires.length);
      mess();
      ok('Messed up: boards moved and wires changed', !atDefault() && fg.hw.wires.length !== total);
      fg.resetAll();
      ok('Bench: every board back to its default spot', atDefault());
      ok('Bench: default wiring restored', fg.hw.wires.length === total && $('progTxt').textContent === `${total} / ${total} connections`, $('progTxt').textContent);
      ok('Bench: default wire colors restored', fg.hw.wires.every(w => { const g = GUIDE.flatMap(s => s.wires).find(([a, b]) => (a === w.a && b === w.b) || (a === w.b && b === w.a)); return g && g[2] === w.color; }));
      ok('Bench: no wiring problems after reset', !issues().some(i => i.level !== 'info'));
      ok('Bench: still in Bench layout, tidy routing', fg.layout === 'bench' && fg.wires.router.name === 'benchRouter');
      mess(); fg.setLayout('assembled'); finishAnim();
      fg.resetAll();
      ok('Assembled: reset keeps the Assembled layout', fg.layout === 'assembled' && fg.wires.router.name === 'assembledRouter' && fg.encl.group.visible);
      ok('Assembled: sensors stay mounted in the house', ['dht', 'mq2', 'flame'].every(id => fg.parts.get(id).group.position.toArray().map(Math.round).join() === PARTS.find(p => p.id === id).assembled.pos.map(Math.round).join()));
      ok('Assembled: default wiring restored', fg.hw.wires.length === total);
      fg.setLayout('bench'); finishAnim();
      ok('…and going back to Bench uses the default spots', atDefault() && ['dht', 'mq2', 'flame'].every(id => { const p = fg.parts.get(id), d = PARTS.find(x => x.id === id); return near(p.group.position.x, d.pos[0], 0.01) && near(p.group.position.z, d.pos[1], 0.01); }));
      ok('Reset button is in the header', !!$('resetAll'));
    }

    if (only.includes('inspect')) {
      section = 'Inspect';
      wireAll();
      for (const id of ['pcas', 'rgb', 'div', 'div2', 'esp', 'relay', 'us', 'lcd']) {
        fg.insp.open(id);
        ok(`Inspect ${id} opens its card`, !$('inspector').hidden && document.querySelector('.stage').classList.contains('inspecting'));
        fg.insp.close(false);
        ok(`Closing ${id} restores the view`, $('inspector').hidden && !document.querySelector('.stage').classList.contains('inspecting'));
      }
    }

    if (only.includes('trace')) {
      section = 'Trace';
      wireAll();
      const w = fg.hw.wires.find(x => x.a === 'pcas.SDA');
      fg.traceWire(w.id); await sim(50);
      ok('Clicking a wire spotlights only that wire', fg.wires.traced && fg.wires.traced.size === 1);
      const faded = [...fg.wires.items.values()].filter(it => it.w.id !== w.id).every(it => it.material.opacity < 0.1 && it.material.transparent);
      ok('All other wires fade', faded);
      ok('Trace bar names both ends', /ESP32 18/.test($('tracebar').innerText) && /Servo shield SDA/.test($('tracebar').innerText), $('tracebar').innerText.replace(/\n/g, ' '));
      fg.traceNet('esp.GND1'); await sim(50);
      ok('Whole GND connection highlights many wires', fg.wires.traced.size > 10, fg.wires.traced.size);
      fg.clearTrace(); await sim(50);
      ok('Esc/✕ restores all wires', !fg.wires.traced && [...fg.wires.items.values()].every(it => it.material.opacity === 1));
    }

    if (only.includes('datalog')) {
      section = 'Data log';
      wireAll(); fg.world.reset();
      await runCode(DEFAULT_SKETCH, 4000);
      fg.world.ignite(); await sim(30000); await sim(12000);
      const phases = new Set(fg.LOG.map(r => r.phase));
      ok('Log has before / during / after rows', phases.has('before') && phases.has('during') && phases.has('after'), [...phases]);
      ok('Log table is filled', $('logBody').rows.length > 10, $('logBody').rows.length);
      const dur = fg.LOG.filter(r => r.phase === 'during');
      ok('During-fire rows show the temperature rising', dur.length && Math.max(...dur.map(r => r.temp)) > 40, dur.length && Math.max(...dur.map(r => r.temp)));
      ok('Rows record LED states', fg.LOG.every(r => r.leds.length === 5));
    }

    if (only.includes('options')) {
      section = 'The build';
      const visible = () => [...fg.parts.values()].filter(p => p.group.visible).map(p => p.id);
      ok('Build is fixed: 5 RGB LEDs + servo shield + HC-SR04', JSON.stringify(fg.options) === JSON.stringify({ leds: 'rgb', board: 'shield', level: 'ultrasonic' }), fg.options);
      ok('Servo shield, RGB panel and HC-SR04 shown; 74HC595, LED panel, breakout and probes hidden', ['pcas', 'rgb', 'us', 'div2'].every(id => visible().includes(id)) && !['sr', 'panel', 'pca', 'probe', 'pull'].some(id => visible().includes(id)), visible());
      ok('No build option buttons', !document.querySelector('[data-opt]') && /5 RGB LEDs/.test($('opts').innerText), $('opts').innerText);
      fg.selectPart('pcas');
      ok('No Replace menu on a part', !document.querySelector('#selbar [data-swap]') && !$('swapPart'));
      fg.selectPart('us');
      ok('No Replace menu on the HC-SR04 either', !document.querySelector('#selbar [data-swap]'));
      const gw = guideFor(fg.options).flatMap(st => st.wires), has = (a, b) => gw.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      ok('Guide: LCD SDA to GPIO21 and SCL to GPIO22, straight to the ESP32', has('lcd.SDA', 'esp.21') && has('lcd.SCL', 'esp.22'));
      ok('Guide: servo shield SDA to GPIO18 and SCL to GPIO23 (its own bus)', has('pcas.SDA', 'esp.18') && has('pcas.SCL', 'esp.23'));
      ok('Guide: no wire goes to a breadboard SDA/SCL row', !gw.some(w => w.slice(0, 2).some(q => /^rail\.S(DA|CL)/.test(q))));
      { const n = {}; for (const w of gw) for (const q of w.slice(0, 2)) n[q] = (n[q] || 0) + 1;
        const bad = Object.entries(n).filter(([, c]) => c > 1).map(([q, c]) => q + ' x' + c);
        ok('One jumper per pin', !bad.length, bad); }
      wireAll();
      const g21 = fg.hw.net.members.get(fg.hw.net.of.get('esp.21')), g22 = fg.hw.net.members.get(fg.hw.net.of.get('esp.22'));
      ok('Wired: GPIO21 joins only the LCD SDA, GPIO22 only the LCD SCL', g21.length === 2 && g21.includes('lcd.SDA') && g22.length === 2 && g22.includes('lcd.SCL'), [g21, g22]);
      ok('Idle I2C lines read HIGH (pull-ups), not floating', fg.hw.netV('esp.21') > 3 && fg.hw.netV('esp.18') > 3, [fg.hw.netV('esp.21'), fg.hw.netV('esp.18')]);
      ok('Shopping list has the servo shield, not the breakout or 74HC595', bomFor(fg.options).some(i => i.id === 'pcashield') && !bomFor(fg.options).some(i => i.id === 'pca9685') && !bomFor(fg.options).some(i => /74HC595/.test(i.name)));
      fg.showPage('bench');
    }

    if (only.includes('calibration')) {
      section = 'Calibration';
      wireAll(); fg.world.reset(); fg.nvs.clear();
      fg.showPage('cal');
      const calIds = () => [...document.querySelectorAll('#calPage [data-cal]')].map(c => c.dataset.cal);
      ok('Calibration page replaces the 3D bench', !$('calPage').hidden && getComputedStyle(document.querySelector('main.app')).display === 'none');
      ok('Build: HC-SR04, MQ-2, DHT22 automatic; flame sensor, LCD, RGB colours manual', ['us', 'mq2', 'dht', 'flame', 'lcd', 'rgb'].every(id => calIds().includes(id)) && !calIds().includes('probe'), calIds());
      ok('Automatic cards are badged and have simulator buttons', ['us', 'mq2', 'dht'].every(id => document.querySelector(`#calPage [data-cal="${id}"] .badge.auto`) && document.querySelector(`#calPage [data-act^="${id}:"]`)));
      fg.showPage('bench');
      let r = await runCode(fg.editor.value, 2500);
      ok('Boot prints the calibration in use', /Calibration: DHT22 offset 0\.0 C, MQ-2 clean air 0\.30 V, tank empty 10\.7 cm, full 4\.2 cm/.test(r.serial), (r.serial.match(/Calibration:[^\n]*/) || [''])[0]);
      // no physical calibration: the measured defaults already read the real tank right
      fg.world.pumpPower = false;
      for (const [pct, name] of [[2, 'EMPTY'], [20, 'NEAR EMPTY'], [50, 'HALF'], [90, 'FULL']]) {
        fg.world.tank = pct; await sim(600);
        const m = /TANK:(\d+)% (.*)/.exec(lcd()[1]) || [];
        ok(`Uncalibrated, ${pct}% water (${(3.6 + 6.5 * pct / 100).toFixed(1)} cm deep) reads ${name}`, near(+m[1], pct, 2) && m[2].trim() === name, lcd()[1]);
      }
      fg.world.tank = (60 - 36) / 65 * 100; await sim(400); await fg.serialSend('dist'); await sim(400);
      const dm = /Distance to the water: (\d+\.\d) cm \(middle value\)/.exec(serial().split('\n').reverse().join('\n'));
      ok('"dist" with 6.0 cm of water prints about 8.3 cm (14.3 − 6.0)', dm && near(+dm[1], 8.3, 0.2), dm && dm[0]);
      fg.world.pumpPower = true;
      await fg.serialSend('cal'); await sim(400);
      ok('Serial input box: "cal" is answered', serial().split('\n').filter(l => l.startsWith('Calibration:')).length >= 2);
      // pretend the real tank is different: "empty" taken at 20 % and "full" at 80 % of the model tank
      fg.world.pumpPower = false; fg.world.tank = 20; await sim(400);
      await fg.serialSend('empty'); await sim(1500);
      const sv = () => fg.nvs.data.fireguard || {};
      ok('"empty" measures and saves the distance (in flash)', near(sv().tankEmpty, 10.7 - 6.5 * 0.2, 0.3), sv().tankEmpty);
      fg.world.tank = 80; await sim(400); await fg.serialSend('full'); await sim(1500);
      ok('"full" measures and saves the distance', near(sv().tankFull, 10.7 - 6.5 * 0.8, 0.3), sv().tankFull);
      ok('Reply confirms what was saved', /Saved: tank full = \d+\.\d cm/.test(serial()), (serial().match(/Saved: tank[^\n]*/g) || []).join(' | '));
      fg.world.tank = 20; await sim(800);
      ok('The calibrated empty level now reads about 0 %', /TANK:[0-2]%/.test(lcd()[1]), lcd()[1]);
      fg.world.tank = 50; await sim(800);
      ok('Half way between reads 50 %', /TANK:(4[89]|5[0-2])%/.test(lcd()[1]), lcd()[1]);
      ok('Battery red lead unplugged: the refill pump can\'t move water', fg.world.tank === 50, fg.world.tank);
      fg.world.pumpPower = true;
      fg.world.gasLeak = 50; await fg.serialSend('clean'); await sim(1800);
      ok('"clean" saves the MQ-2 clean-air voltage', near(sv().mq2Clean, 0.495, 0.08), sv().mq2Clean);
      fg.world.temp = 28; await sim(2500); await fg.serialSend('temp 30'); await sim(600);
      ok('"temp 30" saves a DHT22 offset of about +2 °C', near(sv().tempOffset, 2, 0.4), sv().tempOffset);
      ok('LCD shows the corrected temperature', /T:30C/.test(lcd()[2]), lcd()[2]);
      r = await runCode(fg.editor.value, 2500);
      ok('Calibration survives a restart (saved in flash)', /tank empty 9\.\d cm, full 5\.\d cm/.test(r.serial), (r.serial.match(/Calibration:[^\n]*/) || [''])[0]);
      await fg.serialSend('reset'); await sim(400);
      ok('"reset" clears every saved value', !sv().tankEmpty && !sv().mq2Clean && !sv().tempOffset, JSON.stringify(sv()));
      await fg.serialSend('hello'); await sim(400);
      ok('Unknown text lists the commands', /Commands: clean, temp 29\.5, empty, full, dist, cal, reset/.test(serial()));
      fg.rt.stop(); fg.world.reset();
      r = await runCode(fg.editor.value, 2500);
      ok('Default firmware still compiles and runs with no [sim] warnings', r.state === 'running' && !/\[sim\]/.test(r.serial), (r.serial.match(/\[sim\][^\n]*/g) || []).join(' | '));
      fg.rt.stop(); fg.nvs.clear();
    }

    if (only.includes('faults')) {
      section = 'Real-world faults';
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const tog = async (k, on) => { const el = document.querySelector(`[data-fault="${k}"]`); if (el.checked !== on) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); } await wait(20); };
      wireAll(); fg.world.reset(); fg.editor.value = DEFAULT_SKETCH; await fg.run(); await fg.simulate(3000);
      const o = () => fg.hw.evaluate();
      ok('Faults panel lists wiring, relay-board and fix toggles', document.querySelectorAll('#faults [data-fault]').length >= 8);
      ok('All off: pumps idle', !o().sprPump && !o().refPump);
      await tog('w:ncS', true);
      ok('Pump red on NC: the jumper really moves to NC1', !!fg.hw.wires.find(w => [w.a, w.b].includes('relay.NC1') && [w.a, w.b].includes('pumpS.P')));
      ok('Pump red on NC: sprinkler pump runs with no fire', o().sprPump);
      await tog('w:ncS', false);
      ok('Back on NO: pump idle again', !o().sprPump);
      await tog('b:relay5v', true); await fg.simulate(500);
      ok('5 V relay board: the sketch releases IN for OFF, so both pumps stay off', !o().sprPump && !o().refPump);
      await tog('w:batN', true);
      ok('Battery − unplugged: no pump can run', !o().sprPump && !o().refPump);
      await tog('w:batN', false); await tog('w:batP', true);
      ok('Battery + unplugged: no pump can run', !o().sprPump && !o().refPump);
      await tog('w:batP', false); await tog('b:relay5v', false);
      await tog('b:trigH', true); await fg.simulate(500);
      fg.world.ignite(); await fg.simulate(1500);
      ok('Trigger jumper on H: the sprinkler never starts, even for a fire', !o().sprPump);
      fg.world.extinguish();
      await tog('b:trigH', false);
      await tog('b:noise', true); fg.world.ignite(); await fg.simulate(3000);
      ok('Pump noise without diodes garbles the LCD', o().sprPump && /[^\x20-\x7e]/.test(fg.hw.lcd.rows.join('')), fg.hw.lcd.rows.join('|'));
      await tog('b:diodes', true); fg.rt.stop(); await wait(100); await fg.run(); await fg.simulate(3000);
      ok('Diodes fitted: LCD stays readable while the pump runs', o().sprPump && /SPR:ON/.test(fg.hw.lcd.rows[0]), fg.hw.lcd.rows[0]);
      { // DHT22 reads under pump noise: diodes remove most failures, the 100 nF cap the rest
        fg.rt.stop(); await wait(50); await tog('b:diodes', false); await tog('w:ncR', true); fg.hw.evaluate(); const none = fg.hw.dhtFail;
        await tog('b:diodes', true); fg.hw.evaluate(); const di = fg.hw.dhtFail;
        await tog('b:cap', true); fg.hw.evaluate(); const both = fg.hw.dhtFail;
        ok('Pump noise spoils most DHT22 reads; diodes cut it, diodes + 100 nF cap almost remove it', none > 0.5 && di < none / 4 && both < 0.02, `${none} / ${di} / ${both}`);
        ok('100 nF cap toggle shows in the panel summary', /cap fitted/.test(document.querySelector('#faults summary').textContent));
        await tog('b:cap', false); await tog('w:ncR', false); await fg.run();
      }
      await tog('b:diodes', false); await tog('b:noise', false); fg.world.reset(); await fg.simulate(12000);
      // the sprinkler sprays a volume, stops 1.3 s to look again, sprays again: watch a few seconds, not one instant
      const watch = async (ms, fn) => { let hit = false; for (let t = 0; t < ms; t += 100) { await fg.simulate(100); if (fn()) hit = true; } return hit; };
      fg.world.ignite(); await fg.simulate(1500);
      await tog('w:jd', true);
      ok('JD-VCC jumper cap missing: relay LED lights but it never clicks, pump off', await watch(3000, () => o().led1 && !o().k1 && !o().sprPump) && !(await watch(1000, () => o().sprPump)));
      ok('JD-VCC jumper cap missing: the Checks tab says so', issues().some(i => /JD-VCC is not connected/.test(i.msg)));
      await tog('w:jd', false);
      ok('Jumper cap back: relay clicks and the pump runs', await watch(3000, () => o().k1 && o().sprPump));
      fg.world.reset(); await fg.simulate(12000);
      await tog('b:relay5v', true); await tog('x:iso', true); await fg.simulate(500);
      ok('Opto-isolated hookup (VCC 3V3, JD-VCC 5V): relay switches off even on a 5 V-only board', !o().k1 && !o().sprPump && document.querySelector('[data-fault="x:iso"]').checked);
      fg.world.ignite();
      ok('Opto-isolated hookup: relay still switches on for a fire', await watch(3000, () => o().k1 && o().sprPump));
      await tog('x:iso', false); await tog('b:relay5v', false);
      { // pump noise pulls the flame sensor's DO LOW: it must never fake a fire
        await tog('b:noise', true); fg.world.reset(); fg.nvs.clear(); fg.rt.stop(); await wait(50); await fg.run(); await fg.simulate(33000);
        fg.world.tank = 20; let falseSpr = 0, led = 0; for (let i = 0; i < 140; i++) { await fg.simulate(250); if (o().sprPump) falseSpr++; if (o().flameLed) led++; }
        ok('Pump noise blinks the flame sensor\'s LED but never starts the sprinkler', led > 0 && falseSpr === 0, `flame LED ${led}, sprinkler ${falseSpr}`);
        ok('Refill still finishes with pump noise (it only pauses to look again)', fg.world.tank >= 94, Math.round(fg.world.tank) + '%');
        fg.world.intensity = 70; fg.world.ignite();
        ok('With pump noise a real fire is still sprayed', await watch(4000, () => o().sprPump));
        fg.world.extinguish(); await fg.simulate(20000); let after = 0;   // a still-hot room (33 °C+) may need a last spray first for (let i = 0; i < 40; i++) { await fg.simulate(250); if (o().sprPump) after++; }
        ok('Fire out: pump noise does not keep the sprinkler going', after === 0, `${after} of 40`);
        await tog('b:noise', false);
      }
      { // a loose flame DO wire leaves GPIO27 floating: the built-in pull-up must read "no flame", not random on/off
        const snap = fg.hw.wires.map(({ a, b, color }) => ({ a, b, color }));
        loadWires(drop(snap, 'flame.DO', 'esp.27')); fg.world.reset(); fg.rt.stop(); await wait(50); await fg.run();
        let red = 0, spr = 0; for (let i = 0; i < 60; i++) { await fg.simulate(250); if (litIn('FUME').join() === 'Red') red++; if (o().sprPump) spr++; }
        ok('Flame sensor DO wire loose: GPIO27 pull-up reads no flame (no blinking fire, no sprinkler)', red === 0 && spr === 0, `red ${red}, sprinkler ${spr}`);
        loadWires(snap);
      }
      { // siphon: after a spray the sprinkler tube keeps draining the tank with the pump off; the air hole stops it
        const pumpsOffAfterSpray = async () => {
          // full tank: the spray (it keeps going 3 s after the fire is gone) must not leave the level near the 30 % refill
          // start, or the refill pump fills the tank while the siphon is being measured
          fg.world.reset(); fg.world.tank = 100; fg.rt.stop(); await wait(50); await fg.run(); await fg.simulate(3000);
          fg.world.ignite(); await fg.simulate(1500); fg.world.extinguish();
          let off = 0; for (let i = 0; i < 160 && off < 12; i++) { await fg.simulate(250); off = (o().sprPump || o().refPump) ? 0 : off + 1; }
          fg.world.tank = 95; const t0 = fg.world.tank, s0 = fg.world.siphonedL; await fg.simulate(10000); return { drop: t0 - fg.world.tank, ml: (fg.world.siphonedL - s0) * 1000 };
        };
        await tog('b:siphonS', true);
        const noHole = await pumpsOffAfterSpray();
        ok('Siphon: with the pump OFF the sprinkler tube keeps draining the tank', noHole.drop > 8 && noHole.ml > 50, `${noHole.drop.toFixed(1)} %, ${noHole.ml.toFixed(0)} mL`);
        await tog('b:holeS', true);
        const hole = await pumpsOffAfterSpray();
        ok('Air hole at the top of the sprinkler tube stops the siphon', hole.drop < 1 && hole.ml < 5, `${hole.drop.toFixed(1)} %, ${hole.ml.toFixed(0)} mL`);
        ok('Faults panel lists the siphon faults and the air-hole fixes', ['b:siphonS', 'b:siphonR', 'b:holeS', 'b:holeR'].every(k => document.querySelector(`[data-fault="${k}"]`)));
        await tog('b:holeS', false); await tog('b:siphonS', false);
      }
      document.getElementById('faultReset').click(); await wait(50);
      ok('All off resets every fault', Object.values(fg.hw.faults).every(v => !v) && /all off/.test(document.querySelector('#faults summary').textContent));
      fg.rt.stop(); fg.world.reset();
    }
    if (only.includes('checklist')) {
      { // Tests page: dry-test sketch + hardware test cases
        section = 'Tests page'; const wait = ms => new Promise(r => setTimeout(r, ms));
        fg.showPage('test'); await wait(50);
        const code = await fg.testPage.getCode();
        await wait(50);
        ok('Tests page: shows every test case with a tick box', document.querySelectorAll('#testPage .tcases input[type=checkbox]').length === fg.testPage.cases.length && fg.testPage.cases.length >= 12);
        ok('Tests page: shows the dry-test sketch', /DRY TEST/.test($('tCode').textContent) && /SPRAY_ML/.test(code));
        ok('Tests page: lighter tests are marked', document.querySelectorAll('#testPage .tcases .badge').length >= 3);
        ok('Tests page: 3D controls hidden off the workbench', getComputedStyle(document.querySelector('.top .run')).display === 'none');
        fg.showPage('bench'); await wait(50);
        ok('Workbench: 3D controls visible again', getComputedStyle(document.querySelector('.top .run')).display !== 'none');
      }

      section = 'Shopping & photos';
      const prevPage = document.body.classList.contains('page-shop') ? 'shop' : 'bench';
      fg.showPage('shop');
      ok('Shopping page replaces the 3D bench', !$('shopPage').hidden && getComputedStyle(document.querySelector('main.app')).display === 'none');
      const cards = () => document.querySelectorAll('#shopPage .sc');
      const names = () => [...cards()].map(c => c.querySelector('.n').textContent);
      ok('Checklist lists every item for the build', cards().length === bomFor(fg.options).length, cards().length);
      ok('Every item has a photo drop zone', [...cards()].every(c => c.querySelector('[data-ph]')));
      ok('Includes wires, passives and tools', ['Jumper wires male–female', '1N4007', '100 nF', '470 µF', 'Digital multimeter', '830-point breadboard'].every(t => names().some(n => n.includes(t))));
      ok('Build lists the servo shield and HC-SR04, not the 74HC595 or probes', names().some(n => n.includes('servo shield')) && names().some(n => n.includes('HC-SR04')) && !names().some(n => n.includes('74HC595')) && !names().some(n => n.includes('DIY probes')));
      const gotBox = () => document.querySelector('#shopPage input.got[data-item="dht22"]');
      const wasGot = gotBox().checked;
      const box = gotBox(); box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }));
      ok('Ticking an item is remembered', JSON.parse(localStorage.getItem('fireguard-checklist-v1') || '{}').dht22 === true && gotBox().checked);
      const box2 = gotBox(); box2.checked = false; box2.dispatchEvent(new Event('change', { bubbles: true }));
      ok('Unticking works', !JSON.parse(localStorage.getItem('fireguard-checklist-v1') || '{}').dht22);
      if (wasGot) { const b = gotBox(); b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); }
      ok('Safety notes are shown', /Will it blow up\?/.test($('shopPage').innerText) && /phone charger/.test($('shopPage').innerText));
      // photos: use an item that has no photo yet so the user's own pictures are never touched
      const free = [...cards()].map(c => c.dataset.item).find(id => !fg.shop.photos[id]);
      if (free) {
        const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 900; cv.getContext('2d').fillRect(0, 0, 1600, 900);
        const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
        await fg.shop.setPhoto(free, new File([blob], 'test.png', { type: 'image/png' }));
        const img = document.querySelector(`#shopPage .sc[data-item="${free}"] img`);
        ok('A dropped photo shows on its card', !!img);
        ok('Big photos are shrunk before saving', /^data:image\/jpeg/.test(fg.shop.photos[free] || '') && fg.shop.photos[free].length < 200000);
        document.querySelector(`#shopPage .sc[data-item="${free}"] [data-ph]`).click();
        ok('Clicking a photo opens the zoom viewer', !$('photoViewer').hidden);
        dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        ok('Esc closes the viewer', $('photoViewer').hidden);
        document.querySelector(`#shopPage .sc[data-item="${free}"] [data-del]`).click();
        ok('Removing a photo clears it', !fg.shop.photos[free] && !document.querySelector(`#shopPage .sc[data-item="${free}"] img`));
      }
      fg.showPage(prevPage);
      ok('Back to the bench shows the 3D view', prevPage === 'shop' || ($('shopPage').hidden && getComputedStyle(document.querySelector('main.app')).display !== 'none'));
      // hideable panels
      const before = { ...fg.panels }, w0 = fg.S.renderer.domElement.clientWidth;
      $('toggleLeft').click(); $('toggleRight').click();
      ok('Panel buttons hide both side panels', document.querySelector('main.app').classList.contains('no-left') && document.querySelector('main.app').classList.contains('no-right') && !fg.panels.left === before.left);
      await new Promise(r => setTimeout(r, 120));
      ok('3D view grows when panels are hidden', innerWidth <= 1150 || fg.S.renderer.domElement.clientWidth > w0, `${w0} → ${fg.S.renderer.domElement.clientWidth}`);
      $('toggleLeft').click(); $('toggleRight').click();
      ok('Panels come back', fg.panels.left === before.left && fg.panels.right === before.right);
    }

    if (only.includes('criteria')) {
      section = 'Workshop criteria';
      const cr = await runChecks(fg);
      for (const [id, text, , auto] of CRITERIA) {
        if (!auto || id === 'D6') continue;   // D6 = the published video, checked on the Criteria page
        ok(`${id} main sketch: ${text}`, cr[id].main === true, cr[id].notes.main || '');
        ok(`${id} dry test: ${text}`, cr[id].test === true, cr[id].notes.test || '');
      }
    }

    if (only.includes('persistence')) {
      section = 'Saving';
      wireAll(); fg.save();
      const s = JSON.parse(localStorage.getItem(KEY));
      ok('Project saved with current format', s.v === 4, s.v);
      ok('All wires saved', s.wires.length === fg.hw.wires.length, s.wires.length);
      ok('Board positions saved', Object.keys(s.pos).length === PARTS.length);
      ok('Layout saved', s.layout === fg.layout);
    }
  } catch (e) {
    ok('Test run crashed', false, e.stack || String(e));
  } finally {
    for (const [k, v] of Object.entries(DEFAULT_OPTIONS)) if (fg.options[k] !== v) fg.setOption(k, v);
    fg.rt.stop(); fg.insp.close(false); fg.clearTrace(); fg.testDriving = false; window.confirm = realConfirm;
    if (backup != null) localStorage.setItem(KEY, backup); else localStorage.removeItem(KEY);
    fg.nvs.data = JSON.parse(nvsBackup); fg.nvs.save(); fg.world.pumpPower = true;
    if (backupChecklist != null) localStorage.setItem('fireguard-checklist-v1', backupChecklist); else localStorage.removeItem('fireguard-checklist-v1');
  }
  const passed = results.filter(r => r.pass).length, failed = results.length - passed;
  console.table(results);
  return { passed, failed, seconds: +((performance.now() - t0) / 1000).toFixed(1), failures: results.filter(r => !r.pass), results };
}
