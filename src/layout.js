// "Our layout" page: the SAME wiring as the build guide (same pins, same parts), redrawn as a tidy plan of the
// team's real build: the sensor house (cardboard box), the two bottles, the control box with its two
// breadboards, relay, battery and servo shield, and the lid with the 5 RGB LEDs and the 20×4 LCD.
// Wires run in straight lanes and cable looms; pick a scenario to see which wires carry what.
const NS = 'http://www.w3.org/2000/svg';
const KEY = 'fireguard-layout-ticks-v1';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- geometry ----------
// two 30-column breadboards: BB-A (top: power rails, battery rows, dividers), BB-B (bottom: ESP32)
const col = c => 640 + 18 * c;                       // column 1 → x 658 … column 30 → x 1180
const ROW = { tp: 14, tn: 30, a: 58, b: 76, c: 94, d: 112, e: 130, f: 166, g: 184, h: 202, i: 220, j: 238, bp: 268, bn: 284 };
const BBA = { id: 'A', y: 80, name: 'Breadboard A (top)' }, BBB = { id: 'B', y: 440, name: 'Breadboard B (ESP32)' };
const hole = (bb, c, r) => [col(c), bb.y + ROW[r]];
const RAILNAME = { A: { tp: '3V3 rail (top +)', tn: 'GND rail (top −)', bp: '5V rail (bottom +)', bn: 'GND rail (bottom −)' },
  B: { tp: 'top + rail (unused)', tn: 'top − rail (unused)', bp: '5V rail (bottom +)', bn: 'GND rail (bottom −)' } };
const holeName = (bb, c, r) => `${bb.id === 'A' ? 'BB-A' : 'BB-B'} · ` + (RAILNAME[bb.id][r] ? `${RAILNAME[bb.id][r]}, col ${c}` : `col ${c} row ${r}`);

// ESP32 38-pin DevKit straddling BB-B, USB to the left: top pin row in row b, bottom pin row in row i.
// Jumpers go in the free hole of the same column: row a (top side) or row j (bottom side).
const ESP_TOP = { 24: '3V3', 23: 'EN', 22: 'VP', 21: 'VN', 20: '34', 19: '35', 18: '32', 17: '33', 16: '25', 15: '26', 14: '27', 13: '14', 12: '12', 11: 'GND', 10: '13', 9: 'SD2', 8: 'SD3', 7: 'CMD', 6: '5V' };
const ESP_BOT = { 24: 'GND', 23: '23', 22: '22', 21: 'TX', 20: 'RX', 19: '21', 18: 'GND', 17: '19', 16: '18', 15: '5', 14: '17', 13: '16', 12: '4', 11: '0', 10: '2', 9: '15', 8: 'SD1', 7: 'SD0', 6: 'CLK' };

// ---------- pins (named end points) ----------
const P = {};
const pin = (id, x, y, label, where) => (P[id] = { x, y, label, where });
for (const [c, n] of Object.entries(ESP_TOP)) pin('esp.T' + c, ...hole(BBB, +c, 'a'), (/^\d/.test(n) ? 'GPIO' : '') + n, `ESP32 ${/^\d/.test(n) ? 'GPIO' : ''}${n} → ${holeName(BBB, +c, 'a')}`);
for (const [c, n] of Object.entries(ESP_BOT)) pin('esp.B' + c, ...hole(BBB, +c, 'j'), (/^\d/.test(n) ? 'GPIO' : '') + n, `ESP32 ${/^\d/.test(n) ? 'GPIO' : ''}${n} → ${holeName(BBB, +c, 'j')}`);
const H = (bb, c, r) => { const id = `${bb.id}.${c}${r}`; if (!P[id]) pin(id, ...hole(bb, c, r), '', holeName(bb, c, r)); return id; };

// sensor house (cardboard box): sensors with their pins on the right edge
const SENS = [
  { id: 'dht', name: 'DHT22', x: 70, y: 76, w: 110, h: 92, body: '#f1f1ec', pins: ['GND', 'VCC', 'DAT'] },
  { id: 'mq2', name: 'MQ-2', x: 70, y: 192, w: 110, h: 104, body: '#2156a8', pins: ['VCC', 'GND', 'DO', 'AO'] },
  { id: 'flame', name: 'Flame', x: 70, y: 318, w: 110, h: 92, body: '#2156a8', pins: ['VCC', 'GND', 'DO'] },
];
for (const s of SENS) s.pins.forEach((n, i) => pin(s.id + '.' + n, s.x + s.w, s.y + 24 + i * 20, n, `${s.name} ${n}`));
// HC-SR04 above the tank (pins on top), pumps in the bottles (two leads each)
const US = { x: 70, y: 600, w: 130, h: 46 };
['VCC', 'TRIG', 'ECHO', 'GND'].forEach((n, i) => pin('us.' + n, US.x + 22 + i * 28, US.y, n, `HC-SR04 ${n}`));
pin('pumpS.R', 150, 905, 'red', 'Sprinkler pump red lead'); pin('pumpS.K', 160, 905, 'black', 'Sprinkler pump black lead');
pin('pumpR.R', 320, 905, 'red', 'Refill pump red lead'); pin('pumpR.K', 330, 905, 'black', 'Refill pump black lead');
// relay: input header on the left (towards the box wall), screw terminals on the right (towards the breadboards)
const RLY = { x: 470, y: 85, w: 110, h: 150 };
[['GND', 118], ['IN1', 136], ['IN2', 154], ['VCC', 172]].forEach(([n, y]) => pin('relay.' + n, RLY.x, y, n, `Relay ${n}`));
[['NC1', 100], ['COM1', 116], ['NO1', 132], ['NC2', 182], ['COM2', 198], ['NO2', 214]].forEach(([n, y]) => pin('relay.' + n, RLY.x + RLY.w, y, n, `Relay ${n}`));
// battery holder (4×AAA, 6 V)
const BAT = { x: 476, y: 300, w: 100, h: 150 };
pin('bat.R', BAT.x + BAT.w, 318, 'red', 'Battery red lead (+6 V)'); pin('bat.K', BAT.x + BAT.w, 334, 'black', 'Battery black lead (−)');
// buzzer on BB-B (cols 27 and 29, row f)
pin('buzz.P', ...hole(BBB, 27, 'f'), '+', 'Buzzer + (long leg) → BB-B col 27 row f'); pin('buzz.N', ...hole(BBB, 29, 'f'), '−', 'Buzzer − (short leg) → BB-B col 29 row f');
// servo shield (PCA9685): I2C/power header on top, PWM pins of the servo headers down the right edge
const SH = { x: 860, y: 806, w: 340, h: 180 };
[['GND', col(26)], ['VCC', col(28)], ['SDA', 928], ['SCL', 1054]].forEach(([n, x]) => pin('pcas.' + n, x, SH.y, n, `Servo shield ${n}`));
for (let k = 0; k < 16; k++) pin('pcas.PWM' + k, SH.x + SH.w, SH.y + 14 + k * 10, k < 15 ? 'PWM' + k : 'GND', k < 15 ? `Servo shield channel ${k} (signal pin)` : 'Servo shield header GND');
// lid: LCD (I2C backpack header on its left edge) and the perfboard with the 5 RGB LEDs
const LCD = { x: 1330, y: 40, w: 255, h: 150 };
['SCL', 'SDA', 'VCC', 'GND'].forEach((n, i) => pin('lcd.' + n, LCD.x, 78 + i * 20, n, `LCD backpack ${n}`));
const LEDNAMES = ['Sprinkler pump', 'Refill pump', 'Tank level', 'Fire class', 'FUME'];
const LEDB = { x: 1330, y: 240, w: 255, h: 560 };
for (let i = 0; i < 5; i++) ['R', 'G', 'B'].forEach((c, k) => pin(`rgb.${c}${i}`, LEDB.x, 262 + i * 100 + k * 18, c, `${LEDNAMES[i]} LED, ${({ R: 'red', G: 'green', B: 'blue' })[c]} leg`));
pin('rgb.GND', LEDB.x, 776, 'GND', 'LED board common-cathode bus (−)');

// ---------- wires ----------
// [from, to, colour, kind, step, route]. route: list of ['h', x] / ['v', y] moves from the start; the rest is filled in.
const RED = '#e5392f', BLK = '#2a2d33', ORG = '#f08a24';
const STEPS = ['Power rails', 'Sensor house', 'Tank sensor', 'Relay, battery and pumps', 'LCD', 'Servo shield and RGB LEDs', 'Buzzer'];
const W = [];
const w = (a, b, color, kind, step, route = [], note = '') => W.push({ a, b, color, kind, step, route, note });

// 1. power
w('esp.T6', H(BBA, 6, 'bp'), RED, 'pwr', 0, [], 'Straight up: ESP32 5V feeds the bottom + rail of BB-A.');
w('esp.T11', H(BBA, 11, 'bn'), BLK, 'gnd', 0, [], 'Straight up: ESP32 GND feeds the bottom − rail of BB-A.');
w('esp.T24', H(BBA, 30, 'tp'), ORG, 'pwr', 0, [['v', 432], ['h', 1198], ['v', 94]], 'Up the right edge to the top + rail: that rail is 3.3 V only.');
w(H(BBA, 30, 'tn'), H(BBA, 30, 'bn'), BLK, 'gnd', 0, [['h', 1192], ['v', 364]], 'Joins the two GND rails of BB-A.');
w(H(BBA, 1, 'bp'), H(BBB, 1, 'bp'), RED, 'pwr', 0, [['h', 634], ['v', 708]], '5 V bridge: BB-A bottom + rail → BB-B bottom + rail (for the shield, LCD, HC-SR04).');
w('esp.B18', H(BBB, 18, 'bn'), BLK, 'gnd', 0, [], 'Straight down: ESP32 GND feeds the bottom − rail of BB-B.');

// 2. sensor house: one 9-wire cable through the hole in the box, then straight drops onto BB-A
const LOOM_H = [[230, 0], [262, 0]]; // house wires gather at x 262 and leave by the cable hole (top right of the house)
const house = (a, b, color, kind, laneY, tail, note) => w(a, b, color, kind, 1, [['h', 240], ['v', laneY], ...tail], note);
house('mq2.AO', H(BBA, 16, 'f'), '#b06ee0', 'sig', 30, [['h', col(16)]], 'MQ-2 AO into the top of the 10k/20k divider (col 16).');
house('flame.GND', H(BBA, 11, 'tn'), BLK, 'gnd', 35, [['h', col(11)]]);
house('mq2.GND', H(BBA, 10, 'tn'), BLK, 'gnd', 40, [['h', col(10)]]);
house('dht.GND', H(BBA, 9, 'tn'), BLK, 'gnd', 45, [['h', col(9)]]);
house('flame.VCC', H(BBA, 7, 'tp'), ORG, 'pwr', 50, [['h', col(7)]], 'Flame sensor on 3.3 V.');
house('dht.VCC', H(BBA, 6, 'tp'), ORG, 'pwr', 55, [['h', col(6)]], 'DHT22 on 3.3 V so DATA never goes above 3.3 V.');
house('flame.DO', 'esp.T14', '#f2c230', 'sig', 60, [['h', col(14)]], 'Flame DO → GPIO27: one long straight jumper over BB-A.');
house('mq2.VCC', H(BBA, 4, 'bp'), RED, 'pwr', 65, [['h', col(4)]], 'MQ-2 heater needs 5 V.');
house('dht.DAT', 'esp.B12', '#2fbf5b', 'sig', 70, [['h', 610], ['v', 748], ['h', col(12)]], 'DHT22 DATA → GPIO4: down the left lane, under BB-B.');

// 3. tank: HC-SR04 cable (4 wires) into the box at the lower left
const tank = (a, b, color, kind, laneX, enterY, tail, note) => w(a, b, color, kind, 2, [['v', 560 - (laneX - 380) * 0.4], ['h', laneX], ['v', enterY], ['h', 440], ...tail], note);
tank('us.VCC', H(BBB, 2, 'bp'), RED, 'pwr', 404, 640, [['h', 622], ['v', 708]], 'HC-SR04 needs 5 V: BB-B bottom + rail.');
tank('us.TRIG', 'esp.T16', '#2fa8a8', 'sig', 396, 632, [['h', 616], ['v', 416], ['h', col(16)]], 'TRIG → GPIO25, through the gap between the breadboards.');
tank('us.ECHO', H(BBA, 23, 'f'), '#2b8fd6', 'sig', 388, 624, [['h', 604], ['v', 396], ['h', col(23)]], 'ECHO (5 V) into the top of the 1k / 1k+1k divider (col 23), never straight to the ESP32.');
tank('us.GND', H(BBB, 3, 'bn'), BLK, 'gnd', 412, 648, [['h', 628], ['v', 724]]);

// divider outputs: two straight jumpers from BB-A down to the ESP32
w(H(BBA, 20, 'j'), 'esp.T20', '#b06ee0', 'sig', 1, [], 'MQ-2 divider OUT (col 20) → GPIO34. Straight down.');
w(H(BBA, 19, 'j'), 'esp.T19', '#2b8fd6', 'sig', 2, [], 'Echo divider OUT (col 19) → GPIO35. Straight down.');

// 4. relay, battery, pumps
w('relay.GND', H(BBA, 2, 'tn'), BLK, 'gnd', 3, [['h', 462], ['v', 76], ['h', 667], ['v', 110]], 'Relay GND → BB-A GND rail (over the top of the relay).');
w('relay.VCC', H(BBA, 3, 'bp'), RED, 'pwr', 3, [['h', 450], ['v', 470], ['h', 598], ['v', 348]], 'Relay VCC → 5 V. Keep the jumper cap on JD-VCC–VCC.');
w('relay.IN1', 'esp.B13', '#e0559a', 'sig', 3, [['h', 458], ['v', 772], ['h', col(13)]], 'IN1 → GPIO16 (sprinkler). Active LOW.');
w('relay.IN2', 'esp.B14', '#8bc34a', 'sig', 3, [['h', 454], ['v', 780], ['h', col(14)]], 'IN2 → GPIO17 (refill). Active LOW.');
w('relay.COM1', H(BBA, 1, 'a'), RED, 'pump', 3, [['h', 590]], '6V+ row (BB-A col 1 rows a–e) → COM1.');
w('relay.COM2', H(BBA, 1, 'b'), RED, 'pump', 3, [['h', 594]], '6V+ row → COM2.');
w('bat.R', H(BBA, 1, 'c'), RED, 'pump', 3, [['h', 586]], 'Battery red lead into the 6V+ row (unplug it here to switch the pumps off).');
w('bat.K', H(BBA, 1, 'f'), BLK, 'pump', 3, [['h', 588], ['v', 246]], 'Battery black lead into the 6V− row (BB-A col 1 rows f–j).');
w(H(BBA, 1, 'j'), H(BBA, 2, 'bn'), BLK, 'gnd', 3, [['h', 667], ['v', 364]], '6V− row → GND rail: the one common-ground link.');
const pumpW = (a, b, color, laneX, enterY, tail, note) => w(a, b, color, 'pump', 3, [['v', 580 - (laneX - 380) * 0.4], ['h', laneX], ['v', enterY], ['h', 440], ...tail], note);
pumpW('pumpS.R', 'relay.NO1', RED, 364, 584, [['h', 606], ['v', 132]], 'Sprinkler pump red → NO1.');
pumpW('pumpS.K', H(BBA, 1, 'g'), BLK, 372, 592, [['h', 612], ['v', 264]], 'Sprinkler pump black → 6V− row.');
pumpW('pumpR.R', 'relay.NO2', RED, 380, 600, [['h', 600], ['v', 214]], 'Refill pump red → NO2.');
pumpW('pumpR.K', H(BBA, 1, 'h'), BLK, 384, 608, [['h', 618], ['v', 282]], 'Refill pump black → 6V− row.');

// 5. LCD on the lid: I2C straight to GPIO21/22, power from BB-B's bottom rails
w('esp.B22', 'lcd.SCL', '#f2c230', 'i2c', 4, [['v', 752], ['h', 1224], ['v', 78]], 'LCD SCL → GPIO22.');
w('esp.B19', 'lcd.SDA', '#2b8fd6', 'i2c', 4, [['v', 760], ['h', 1230], ['v', 98]], 'LCD SDA → GPIO21.');
w(H(BBB, 30, 'bp'), 'lcd.VCC', RED, 'pwr', 4, [['h', 1206], ['v', 786], ['h', 1236], ['v', 118]], 'LCD on 5 V for proper contrast.');
w(H(BBB, 29, 'bn'), 'lcd.GND', BLK, 'gnd', 4, [['v', 794], ['h', 1242], ['v', 138]]);

// 6. servo shield (Wire1: GPIO18/23) and the lid ribbon to the RGB LEDs
w('esp.B16', 'pcas.SDA', '#2b8fd6', 'i2c', 5, [], 'Shield SDA → GPIO18 (its own I2C bus). Straight down.');
w('esp.B23', 'pcas.SCL', '#f2c230', 'i2c', 5, [], 'Shield SCL → GPIO23. Straight down.');
w(H(BBB, 28, 'bp'), 'pcas.VCC', RED, 'pwr', 5, [], 'Shield VCC from 5 V (VCC-select jumper on 5V). V+ screw terminal stays empty.');
w(H(BBB, 26, 'bn'), 'pcas.GND', BLK, 'gnd', 5, []);
const LC = ['#e5392f', '#2fbf5b', '#2f7de1'];
for (let n = 0; n < 15; n++) { const i = Math.floor(n / 3), c = 'RGB'[n % 3]; w('pcas.PWM' + n, `rgb.${c}${i}`, LC[n % 3], 'led', 5, [['h', 1256 + n * 4]], `Channel ${n} → ${LEDNAMES[i]} ${({ R: 'red', G: 'green', B: 'blue' })[c]} leg.`); }
w('pcas.PWM15', 'rgb.GND', BLK, 'gnd', 5, [['h', 1316]], 'A GND pin of the servo headers → the LEDs’ common cathode bus.');

// 7. buzzer on BB-B
w('esp.B17', H(BBB, 27, 'j'), '#b06ee0', 'sig', 6, [['v', 669], ['h', col(27)]], 'GPIO19 → buzzer + column (27).');
w(H(BBB, 29, 'g'), H(BBB, 29, 'bn'), BLK, 'gnd', 6, [['h', 1170], ['v', 724]], 'Buzzer − column (29) → GND rail.');

// ---------- routing ----------
function points(wr) {
  const a = P[wr.a], b = P[wr.b]; let x = a.x, y = a.y; const pts = [[x, y]];
  for (const [d, v] of wr.route) { if (d === 'h') x = v; else y = v; pts.push([x, y]); }
  const last = wr.route.length ? wr.route[wr.route.length - 1][0] : (a.x === b.x ? 'h' : 'v');
  if (last === 'h') { if (y !== b.y) pts.push([x, b.y]); if (x !== b.x) pts.push([b.x, b.y]); }
  else { if (x !== b.x) pts.push([b.x, y]); if (y !== b.y) pts.push([b.x, b.y]); }
  return pts.filter((p, i, s) => !i || p[0] !== s[i - 1][0] || p[1] !== s[i - 1][1]);
}
function pathD(pts, r = 5) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i === pts.length - 1) { d += `L${x},${y}`; break; }
    const [px, py] = pts[i - 1], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y), rr = Math.min(r, l1 / 2, l2 / 2);
    const ax = x - (x - px) / l1 * rr, ay = y - (y - py) / l1 * rr, bx = x + (nx - x) / l2 * rr, by = y + (ny - y) / l2 * rr;
    d += `L${ax},${ay}Q${x},${y} ${bx},${by}`;
  }
  return d;
}

// ---------- scenarios ----------
const C = { off: '#20262c', green: '#2fdc68', blue: '#3f8cff', red: '#ff3b30', orange: '#ff8a1e', yellow: '#ffd21e' };
const SCEN = {
  normal: { name: 'Standby', leds: ['blue', 'off', 'green', 'off', 'green'], lcd: ['SPR:OFF REF:OFF F0%', 'TANK:92% FULL', 'T:29C H:64% OK', 'FIRE:NONE'], tank: 0.92, k1: false, k2: false, buzz: false, fire: false, gas: false,
    live: ['flame.DO', 'dht.DAT'], say: 'Everything idle: sprinkler LED blue (standby), tank green, fume green. The ESP32 polls the sensors and keeps the I2C buses busy.' },
  fire: { name: 'Fire', leds: ['green', 'off', 'blue', 'yellow', 'red'], lcd: ['SPR:ON  REF:OFF F86%', 'TANK:61% HALF', 'T:58C H:41% FIRE', 'FIRE:HIGH 90mL'], tank: 0.61, k1: true, k2: false, buzz: true, fire: true, gas: true,
    live: ['flame.DO', 'dht.DAT', 'relay.IN1', 'mq2.AO'], say: 'Flame DO goes LOW → GPIO16 pulls relay IN1 LOW → K1 clicks → 6V+ through COM1/NO1 to the sprinkler pump. Fire class HIGH (yellow), fume red, fast beeps.' },
  gas: { name: 'Gas / smoke', leds: ['blue', 'off', 'green', 'off', 'orange'], lcd: ['SPR:OFF REF:OFF F0%', 'TANK:92% FULL', 'T:30C H:63% GAS', 'FIRE:NONE'], tank: 0.92, k1: false, k2: false, buzz: true, fire: false, gas: true,
    live: ['mq2.AO', 'dht.DAT'], say: 'MQ-2 AO rises → divider → GPIO34 reads it. Fume LED orange, slow beeps, no sprinkler.' },
  refill: { name: 'Tank low → refill', leds: ['blue', 'red', 'orange', 'off', 'green'], lcd: ['SPR:OFF REF:ON  F0%', 'TANK:24% NEAR EMPTY', 'T:29C H:64% OK', 'WATER:125/520mL'], tank: 0.24, k1: false, k2: true, buzz: false, fire: false, gas: false,
    live: ['dht.DAT', 'relay.IN2'], say: 'HC-SR04 sees the water low → GPIO17 pulls relay IN2 LOW → K2 clicks → refill pump runs until 95 %. Refill LED red → blue → green as it fills.' },
};
// which wires carry something in a scenario: pump circuit of the relay that is on, signals listed in `live`, data buses always
function liveSet(s) {
  const on = new Set();
  W.forEach((wr, i) => {
    const ends = wr.a + ' ' + wr.b;
    if (wr.kind === 'i2c' || wr.kind === 'led' || /us\.(TRIG|ECHO)|A\.19j|esp\.T19/.test(ends)) on.add(i);
    if (s.live.some(p => ends.includes(p))) on.add(i);
    if (/A\.20j/.test(ends) && s.live.includes('mq2.AO')) on.add(i);
    if (s.buzz && /esp\.B17/.test(ends)) on.add(i);
    const k = s.k1 ? 1 : s.k2 ? 2 : 0;
    if (k && wr.kind === 'pump') {
      const mine = k === 1 ? /COM1|pumpS|bat\./ : /COM2|pumpR|bat\./;
      if (mine.test(ends) || ends.includes('NO' + k)) on.add(i);
    }
    if (k && /A\.1j/.test(ends)) on.add(i);
  });
  return on;
}

// ---------- drawing ----------
function el(tag, attrs = {}, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) { if (k === 'fill' && tag === 'text') e.style.fill = v; else e.setAttribute(k, v); }
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function breadboard(g, bb, label) {
  const y = bb.y;
  el('rect', { x: 628, y, width: 582, height: 300, rx: 8, fill: '#ecebe3', stroke: '#c9c7bb' }, g);
  el('rect', { x: 634, y: y + 144, width: 570, height: 12, fill: '#d9d7cc' }, g); // centre channel
  const rails = bb.id === 'A' ? [['tp', ORG, '3V3'], ['tn', '#3a3f46', 'GND'], ['bp', RED, '5V'], ['bn', '#3a3f46', 'GND']] : [['tp', '#b9b6aa', ''], ['tn', '#b9b6aa', ''], ['bp', RED, '5V'], ['bn', '#3a3f46', 'GND']];
  for (const [r, c, n] of rails) {
    const ry = y + ROW[r];
    el('line', { x1: 650, x2: 1188, y1: ry + (r.endsWith('p') ? -7 : 7), y2: ry + (r.endsWith('p') ? -7 : 7), stroke: c, 'stroke-width': 1.6, opacity: 0.8 }, g);
    for (let k = 1; k <= 30; k++) el('rect', { x: col(k) - 2.2, y: ry - 2.2, width: 4.4, height: 4.4, rx: 1, fill: '#9d9a8e' }, g);
    if (n) el('text', { x: 642, y: ry + 3.5, class: 'lt rl', fill: c, 'text-anchor': 'end' }, g, n);
  }
  for (const r of 'abcdefghij') for (let k = 1; k <= 30; k++) el('rect', { x: col(k) - 2.2, y: y + ROW[r] - 2.2, width: 4.4, height: 4.4, rx: 1, fill: '#b3b0a4' }, g);
  for (const k of [1, 5, 10, 15, 20, 25, 30]) el('text', { x: col(k), y: y + 46, class: 'lt bbn', 'text-anchor': 'middle' }, g, k);
  for (const r of 'aj') el('text', { x: 1197, y: y + ROW[r] + 3.5, class: 'lt bbn', 'text-anchor': 'middle' }, g, r);
  el('text', { x: 1204, y: y + 296, class: 'lt bbt', 'text-anchor': 'end' }, g, label);
}
function resistor(g, x1, y1, x2, y2, bands, label) {
  el('line', { x1, y1, x2, y2, stroke: '#8a8f96', 'stroke-width': 1.4 }, g);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  const r = el('g', { transform: `translate(${mx},${my}) rotate(${ang})` }, g);
  el('rect', { x: -12, y: -4.5, width: 24, height: 9, rx: 4, fill: '#d8b98a', stroke: '#a88a5d', 'stroke-width': 0.6 }, r);
  bands.forEach((b, i) => el('rect', { x: -8 + i * 5, y: -4.5, width: 2.2, height: 9, fill: b }, r));
  for (const [x, y] of [[x1, y1], [x2, y2]]) el('circle', { cx: x, cy: y, r: 2.4, fill: '#6b6f75' }, g);
  if (label) el('text', { x: mx, y: my - 8, class: 'lt rv', 'text-anchor': 'middle' }, g, label);
}

export function createLayoutPage({ page }) {
  let built = false, scen = 'normal', focus = null, filter = 'all', labels = true;
  let ticks = {}; try { ticks = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { }
  const saveTicks = () => { try { localStorage.setItem(KEY, JSON.stringify(ticks)); } catch { } };
  const refs = {};

  function build() {
    page.innerHTML = `
      <div class="shoptop"><div><h1>Our layout</h1><small>Your real build, wired tidy: same pins and same connections as the Build guide, just laid out in lanes so every jumper has its own path.</small></div></div>
      <div class="lyctl">
        <div class="seg" role="group" aria-label="Scenario">${Object.entries(SCEN).map(([k, s]) => `<button data-sc="${k}">${s.name}</button>`).join('')}</div>
        <div class="seg" role="group" aria-label="Show wires">${[['all', 'All wires'], ['pwr', 'Power'], ['sig', 'Signals'], ['pump', 'Pump circuit'], ['lid', 'Lid (LCD + LEDs)']].map(([k, n]) => `<button data-f="${k}">${n}</button>`).join('')}</div>
        <label class="chk"><input type="checkbox" id="lyLabels" checked> Pin labels</label>
      </div>
      <p class="lysay" id="lySay"></p>
      <div class="lywrap"><svg id="lySvg" viewBox="0 0 1600 1010" role="img" aria-label="Wiring layout of the Fire Guard build"></svg><div class="lytip" id="lyTip" hidden></div></div>
      <p class="mu small">Hover a wire to see both ends. Click a part to show only its wires (click empty space to clear). Long jumpers drawn straight across a breadboard simply pass over it: only the ringed ends are plugged in.</p>
      <h2>Rewire checklist <small class="mu" id="lyCount"></small></h2>
      <p class="mu small">Pull the old jumpers one group at a time and plug them back in this order. Ticks stay in this browser. <button class="sm" id="lyClear">Clear ticks</button></p>
      <div id="lyList" class="lylist"></div>`;
    const svg = page.querySelector('#lySvg');
    refs.svg = svg; refs.tip = page.querySelector('#lyTip'); refs.say = page.querySelector('#lySay');
    el('defs', {}, svg).innerHTML = `
      <pattern id="lyCard" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#a7784a"/><path d="M0 7h14" stroke="#9a6d41" stroke-width="1"/></pattern>
      <linearGradient id="lyWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fb7ff" stop-opacity=".75"/><stop offset="1" stop-color="#1f6fc4" stop-opacity=".9"/></linearGradient>
      <filter id="lyGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>`;
    const gZ = el('g', {}, svg), gP = el('g', {}, svg), gW = el('g', { class: 'lywires' }, svg), gT = el('g', {}, svg), gL = el('g', { class: 'lylabels' }, svg);
    refs.gL = gL;

    // zones
    const zone = (x, y, w, h, title, fill, stroke, sub) => { el('rect', { x, y, width: w, height: h, rx: 14, fill, stroke, 'stroke-width': 2 }, gZ); el('text', { x: x + 12, y: y + h - 10, class: 'lt zt' }, gZ, title); if (sub) el('text', { x: x + 12, y: y + h - 26, class: 'lt zs' }, gZ, sub); };
    zone(20, 20, 390, 452, 'SENSOR HOUSE (cardboard box)', 'url(#lyCard)', '#7a5634', 'DHT22 · MQ-2 · flame sensor inside');
    zone(20, 500, 390, 495, 'TANKS (outside)', '#152029', '#2a3a46');
    zone(440, 20, 815, 975, 'CONTROL BOX', '#1a2229', '#3b4a55', 'relay · battery · 2 breadboards · servo shield');
    zone(1300, 20, 290, 975, 'LID', '#2a2f35', '#4a535c', 'LCD + 5 RGB LEDs');
    el('rect', { x: 404, y: 22, width: 12, height: 56, rx: 6, fill: '#111', stroke: '#555' }, gZ); el('text', { x: 400, y: 92, class: 'lt zs', 'text-anchor': 'end' }, gZ, 'cable hole');

    // sensor house parts
    for (const s of SENS) {
      el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: 6, fill: s.body, stroke: '#0006', 'data-part': s.id, class: 'part' }, gP);
      if (s.id === 'dht') { for (let k = 0; k < 5; k++) for (let m = 0; m < 4; m++) el('rect', { x: s.x + 12 + k * 13, y: s.y + 12 + m * 16, width: 8, height: 10, rx: 2, fill: '#cfcfc6', 'pointer-events': 'none' }, gP); }
      if (s.id === 'mq2') el('circle', { cx: s.x + 44, cy: s.y + 52, r: 30, fill: '#a9adb3', stroke: '#777', 'stroke-width': 3, 'pointer-events': 'none' }, gP);
      if (s.id === 'flame') { el('circle', { cx: s.x + 30, cy: s.y + 46, r: 11, fill: '#111', 'pointer-events': 'none' }, gP); el('rect', { x: s.x + 52, y: s.y + 30, width: 20, height: 20, fill: '#2f7de1', stroke: '#fff8', 'pointer-events': 'none' }, gP); }
      el('text', { x: s.x + s.w / 2, y: s.y + s.h + 15, class: 'lt pn', 'text-anchor': 'middle' }, gP, s.name);
    }
    refs.fire = el('g', { 'pointer-events': 'none' }, gP);
    refs.fire.innerHTML = `<path d="M320 400c4 -22 22 -30 18 -56c14 12 24 30 22 52c6 -6 8 -12 8 -20c10 14 14 30 4 46c-8 14 -48 14 -52 -22z" fill="#ff7a2f" filter="url(#lyGlow)"/><path d="M322 404c4 -20 20 -28 16 -50c12 10 22 28 20 48c6 -6 8 -10 8 -18c8 12 12 26 2 40c-8 12 -42 12 -46 -20z" fill="#ffb02e"/><text x="345" y="448" class="lt zs" text-anchor="middle">flame</text>`;
    refs.smoke = el('g', { 'pointer-events': 'none' }, gP);
    refs.smoke.innerHTML = `<circle cx="300" cy="250" r="22" fill="#9aa3ab" opacity=".35"/><circle cx="330" cy="225" r="28" fill="#9aa3ab" opacity=".3"/><circle cx="355" cy="260" r="20" fill="#9aa3ab" opacity=".28"/>`;
    // sprinkler head on the house roof edge
    el('rect', { x: 24, y: 28, width: 40, height: 18, rx: 4, fill: '#f4f4f4', stroke: '#999' }, gP); el('text', { x: 70, y: 41, class: 'lt zs' }, gP, 'sprinkler');
    refs.spray = el('g', { 'pointer-events': 'none' }, gP);
    for (let k = 0; k < 7; k++) el('line', { x1: 44, y1: 48, x2: 190 + k * 22, y2: 300 + k * 18, stroke: '#7cc7ff', 'stroke-width': 2, 'stroke-dasharray': '3 7', class: 'flow' }, refs.spray);

    // tanks: the water tank (HC-SR04 above it, sprinkler pump inside) and the water source (refill pump)
    const bottle = (x, y, w, h, name) => { el('rect', { x, y, width: w, height: h, rx: 22, fill: '#cfe8ff14', stroke: '#9cc4e8', 'stroke-width': 2 }, gP); el('text', { x: x + w / 2, y: y + h + 18, class: 'lt pn', 'text-anchor': 'middle' }, gP, name); };
    bottle(70, 680, 130, 270, 'Water tank'); bottle(240, 680, 130, 270, 'Water source');
    refs.water = el('rect', { x: 73, width: 124, rx: 18, fill: 'url(#lyWater)' }, gP);
    el('rect', { x: 243, y: 760, width: 124, height: 187, rx: 18, fill: 'url(#lyWater)', opacity: 0.85 }, gP);
    el('rect', { x: US.x, y: US.y, width: US.w, height: US.h, rx: 5, fill: '#1f5fa8', stroke: '#0006', 'data-part': 'us', class: 'part' }, gP);
    for (const cx of [US.x + 32, US.x + 98]) el('circle', { cx, cy: US.y + 30, r: 14, fill: '#c9ced3', stroke: '#888', 'pointer-events': 'none' }, gP);
    el('rect', { x: US.x + 58, y: US.y + 46, width: 12, height: 40, fill: '#d9b77e' }, gP); // popsicle stick
    el('text', { x: US.x + US.w + 6, y: US.y + 34, class: 'lt pn' }, gP, 'HC-SR04');
    el('text', { x: US.x + US.w + 6, y: US.y + 48, class: 'lt zs' }, gP, '15 cm above floor');
    for (const [id, x, name] of [['pumpS', 120, 'sprinkler pump'], ['pumpR', 290, 'refill pump']]) {
      el('rect', { x, y: 905, width: 50, height: 34, rx: 8, fill: '#f2f2f2', stroke: '#888', 'data-part': id, class: 'part' }, gP);
      el('text', { x: x + 25, y: 928, class: 'lt zs dark', 'text-anchor': 'middle' }, gP, name.split(' ')[0]);
    }
    // hoses (black): refill pump → tank, sprinkler pump → sprinkler head
    refs.hoseR = el('path', { d: 'M300 905 C 300 640, 160 640, 160 690', fill: 'none', stroke: '#0c0c0c', 'stroke-width': 9, 'stroke-linecap': 'round' }, gP);
    refs.flowR = el('path', { d: 'M300 905 C 300 640, 160 640, 160 690', fill: 'none', stroke: '#6cc3ff', 'stroke-width': 3, 'stroke-dasharray': '6 10', class: 'flow' }, gP);
    const sprD = 'M140 905 V730 Q140 700 110 700 H24 Q10 700 10 686 V50 Q10 37 24 37';
    refs.hoseS = el('path', { d: sprD, fill: 'none', stroke: '#0c0c0c', 'stroke-width': 9, 'stroke-linecap': 'round', opacity: 0.9 }, gP);
    refs.flowS = el('path', { d: sprD, fill: 'none', stroke: '#6cc3ff', 'stroke-width': 3, 'stroke-dasharray': '6 10', class: 'flow' }, gP);

    // control box parts
    breadboard(gP, BBA, 'BB-A · power, battery rows, dividers'); breadboard(gP, BBB, 'BB-B · ESP32 + buzzer');
    // battery rows and dividers on BB-A
    el('rect', { x: col(1) - 7, y: BBA.y + ROW.a - 8, width: 14, height: 88, rx: 4, fill: 'none', stroke: RED, 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }, gP);
    el('rect', { x: col(1) - 7, y: BBA.y + ROW.f - 8, width: 14, height: 88, rx: 4, fill: 'none', stroke: '#9aa3ab', 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }, gP);
    el('text', { x: col(1) + 12, y: BBA.y + ROW.c + 4, class: 'lt tag', fill: '#ff8a80' }, gP, '6V+ row');
    el('text', { x: col(1) + 12, y: BBA.y + ROW.h + 4, class: 'lt tag', fill: '#cfd6dc' }, gP, '6V− row');
    const BRN = '#7a4a1f', BLKb = '#222', RD = '#d33', OR = '#f08a24', GD = '#c9a227';
    resistor(gP, ...hole(BBA, 16, 'g'), ...hole(BBA, 20, 'g'), [BRN, BLKb, OR, GD], '10k');
    resistor(gP, ...hole(BBA, 20, 'i'), ...hole(BBA, 21, 'bn'), [RD, BLKb, OR, GD], '');
    el('text', { x: col(21) + 8, y: BBA.y + ROW.j + 14, class: 'lt rv' }, gP, '20k');
    resistor(gP, ...hole(BBA, 23, 'h'), ...hole(BBA, 19, 'h'), [BRN, BLKb, RD, GD], '1k');
    resistor(gP, ...hole(BBA, 19, 'i'), ...hole(BBA, 17, 'i'), [BRN, BLKb, RD, GD], '');
    el('text', { x: col(18), y: BBA.y + ROW.i - 7, class: 'lt rv', 'text-anchor': 'middle' }, gP, '1k');
    resistor(gP, ...hole(BBA, 17, 'j'), ...hole(BBA, 17, 'bn'), [BRN, BLKb, RD, GD], '');
    el('text', { x: col(16) - 6, y: BBA.y + ROW.f - 10, class: 'lt tag', fill: '#d9a7ff' }, gP, 'MQ-2 divider');
    el('text', { x: col(23) + 6, y: BBA.y + ROW.f - 10, class: 'lt tag', fill: '#8cc8ff' }, gP, 'echo divider');
    el('text', { x: col(17) - 8, y: BBA.y + ROW.j + 14, class: 'lt rv', 'text-anchor': 'end' }, gP, '1k');
    // ESP32 on BB-B
    const ex = col(6) - 10, ew = col(24) - col(6) + 20, ey = BBB.y + ROW.b - 8, eh = ROW.i - ROW.b + 16;
    el('rect', { x: ex, y: ey, width: ew, height: eh, rx: 6, fill: '#16171c', stroke: '#444', 'data-part': 'esp', class: 'part' }, gP);
    el('rect', { x: ex + ew - 4, y: ey + 22, width: 30, height: eh - 44, rx: 3, fill: '#22252b', stroke: '#555', 'pointer-events': 'none' }, gP); // antenna end
    el('rect', { x: ex + ew - 190, y: ey + 30, width: 150, height: eh - 60, rx: 3, fill: '#b9bec4', 'pointer-events': 'none' }, gP);
    el('text', { x: ex + ew - 115, y: ey + eh / 2 + 4, class: 'lt dark', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, 'ESP32-WROOM-32');
    el('rect', { x: ex - 16, y: ey + eh / 2 - 12, width: 22, height: 24, rx: 3, fill: '#bbb', 'pointer-events': 'none' }, gP);
    el('text', { x: ex + 20, y: ey + eh / 2 + 4, class: 'lt', fill: '#9aa3ab', 'pointer-events': 'none' }, gP, 'USB ←  ESP32 DevKit');
    for (const [list, r, dy] of [[ESP_TOP, 'b', 13], [ESP_BOT, 'i', -7]]) for (const [c, n] of Object.entries(list)) {
      const [x, y] = hole(BBB, +c, r);
      el('rect', { x: x - 3, y: y - 3, width: 6, height: 6, fill: '#c9a24a', 'pointer-events': 'none' }, gP);
      el('text', { x, y: y + dy, class: 'lt ep', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, n);
    }
    // buzzer
    el('circle', { cx: (col(27) + col(29)) / 2, cy: BBB.y + ROW.g, r: 20, fill: '#151515', stroke: '#444', 'data-part': 'buzz', class: 'part' }, gP);
    el('text', { x: (col(27) + col(29)) / 2, y: BBB.y + ROW.g + 4, class: 'lt', fill: '#bbb', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, 'BUZZ');
    refs.buzzRing = el('circle', { cx: (col(27) + col(29)) / 2, cy: BBB.y + ROW.g, r: 28, fill: 'none', stroke: '#b06ee0', 'stroke-width': 2, class: 'pulse' }, gP);
    // relay module
    el('rect', { x: RLY.x, y: RLY.y, width: RLY.w, height: RLY.h, rx: 6, fill: '#121722', stroke: '#2a3a55', 'data-part': 'relay', class: 'part' }, gP);
    for (const [k, y] of [[1, 100], [2, 180]]) {
      el('rect', { x: RLY.x + 32, y: y - 6, width: 34, height: 40, rx: 3, fill: '#1e5fc8', 'pointer-events': 'none' }, gP);
      el('text', { x: RLY.x + 49, y: y + 18, class: 'lt', fill: '#dce9ff', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, 'K' + k);
      refs['rled' + k] = el('circle', { cx: RLY.x + 12, cy: k === 1 ? 100 : 196, r: 4, fill: '#331010' }, gP);
      el('rect', { x: RLY.x + RLY.w - 12, y: y - 6, width: 12, height: 46, rx: 2, fill: '#1d8a3a', 'pointer-events': 'none' }, gP);
    }
    el('rect', { x: RLY.x + 6, y: 210, width: 20, height: 8, rx: 2, fill: '#f2c230' }, gP);
    el('text', { x: RLY.x + RLY.w / 2, y: RLY.y + RLY.h + 16, class: 'lt pn', 'text-anchor': 'middle' }, gP, '2-ch relay');
    el('text', { x: RLY.x + RLY.w / 2, y: RLY.y + RLY.h + 30, class: 'lt zs', 'text-anchor': 'middle' }, gP, 'yellow cap on JD-VCC–VCC');
    // battery holder
    el('rect', { x: BAT.x, y: BAT.y, width: BAT.w, height: BAT.h, rx: 6, fill: '#1a1a1a', stroke: '#444', 'data-part': 'bat', class: 'part' }, gP);
    for (let k = 0; k < 4; k++) el('rect', { x: BAT.x + 8 + k * 23, y: BAT.y + 10, width: 18, height: BAT.h - 20, rx: 4, fill: k % 2 ? '#222' : '#f08a24', 'pointer-events': 'none' }, gP);
    el('text', { x: BAT.x + BAT.w / 2, y: BAT.y + BAT.h + 16, class: 'lt pn', 'text-anchor': 'middle' }, gP, '4×AAA 6 V');
    el('text', { x: BAT.x + BAT.w / 2, y: BAT.y + BAT.h + 30, class: 'lt zs', 'text-anchor': 'middle' }, gP, 'red +, black −');
    // servo shield
    el('rect', { x: SH.x, y: SH.y, width: SH.w, height: SH.h, rx: 6, fill: '#1765a8', stroke: '#0d3f6a', 'data-part': 'pcas', class: 'part' }, gP);
    el('rect', { x: SH.x + 120, y: SH.y + 70, width: 70, height: 46, rx: 3, fill: '#111', 'pointer-events': 'none' }, gP);
    el('text', { x: SH.x + 155, y: SH.y + 97, class: 'lt', fill: '#ccc', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, 'PCA9685');
    el('text', { x: SH.x + 14, y: SH.y + SH.h - 14, class: 'lt pn' }, gP, 'Servo shield (HW-378)');
    el('rect', { x: SH.x + 14, y: SH.y + 40, width: 36, height: 22, rx: 3, fill: '#1d8a3a' }, gP); el('text', { x: SH.x + 56, y: SH.y + 56, class: 'lt zs' }, gP, 'V+ terminal: leave empty');
    // lid: LCD and LED board
    el('rect', { x: LCD.x, y: LCD.y, width: LCD.w, height: LCD.h, rx: 6, fill: '#0e3b1c', stroke: '#245', 'data-part': 'lcd', class: 'part' }, gP);
    el('rect', { x: LCD.x + 14, y: LCD.y + 22, width: LCD.w - 28, height: 106, rx: 3, fill: '#2a5bd7' }, gP);
    refs.lcd = [0, 1, 2, 3].map(r => el('text', { x: LCD.x + 22, y: LCD.y + 44 + r * 24, class: 'lcdt' }, gP, ''));
    el('text', { x: LCD.x + LCD.w / 2, y: LCD.y + LCD.h + 16, class: 'lt pn', 'text-anchor': 'middle' }, gP, '20×4 I2C LCD');
    el('rect', { x: LEDB.x, y: LEDB.y, width: LEDB.w, height: LEDB.h, rx: 6, fill: '#2d6b3a', stroke: '#1d4a27', 'data-part': 'rgb', class: 'part' }, gP);
    for (let gx = LEDB.x + 10; gx < LEDB.x + LEDB.w; gx += 10) for (let gy = LEDB.y + 10; gy < LEDB.y + LEDB.h; gy += 10) el('circle', { cx: gx, cy: gy, r: 1.3, fill: '#c9a24a55', 'pointer-events': 'none' }, gP);
    refs.leds = [];
    for (let i = 0; i < 5; i++) {
      const cy = 280 + i * 100;
      el('line', { x1: LEDB.x, y1: cy, x2: LEDB.x + 140, y2: cy, stroke: '#0000', 'pointer-events': 'none' }, gP);
      for (let k = 0; k < 3; k++) el('path', { d: `M${LEDB.x} ${262 + i * 100 + k * 18}H${LEDB.x + 40 + k * 8}V${cy}H${LEDB.x + 96}`, fill: 'none', stroke: '#c9a24a', 'stroke-width': 1.4, opacity: 0.7, 'pointer-events': 'none' }, gP);
      el('path', { d: `M${LEDB.x + 120} ${cy}H${LEDB.x + 228}V776H${LEDB.x}`, fill: 'none', stroke: '#888', 'stroke-width': 1.4, opacity: i ? 0 : 0.7, 'pointer-events': 'none' }, gP);
      el('path', { d: `M${LEDB.x + 120} ${cy}H${LEDB.x + 228}`, fill: 'none', stroke: '#888', 'stroke-width': 1.4, opacity: 0.7, 'pointer-events': 'none' }, gP);
      refs.leds[i] = { glow: el('circle', { cx: LEDB.x + 108, cy, r: 22, filter: 'url(#lyGlow)', opacity: 0 }, gP), dot: el('circle', { cx: LEDB.x + 108, cy, r: 11, stroke: '#fff6', 'stroke-width': 1.5 }, gP) };
      el('rect', { x: LEDB.x + 136, y: cy + 14, width: 112, height: 20, rx: 3, fill: '#e9e6dc' }, gP);
      el('text', { x: LEDB.x + 192, y: cy + 28, class: 'lt dark', 'text-anchor': 'middle' }, gP, LEDNAMES[i]);
    }
    el('text', { x: LEDB.x + 228, y: 770, class: 'lt zs', 'text-anchor': 'end' }, gP, 'common − bus');
    el('text', { x: LEDB.x + LEDB.w / 2, y: LEDB.y + LEDB.h + 16, class: 'lt pn', 'text-anchor': 'middle' }, gP, 'RGB LED perfboard (lid)');
    // looms: the house cable and the tank cable, drawn over their wires
    const loom = (d, txt, tx, ty, wd = 26) => { el('path', { d, fill: 'none', stroke: '#0b0f12', 'stroke-width': wd, 'stroke-linecap': 'round', opacity: 0.9 }, gT); el('path', { d, fill: 'none', stroke: '#56636d', 'stroke-width': wd, 'stroke-linecap': 'round', 'stroke-dasharray': '2 9', opacity: 0.5 }, gT); el('text', { x: tx, y: ty, class: 'lt loomt', 'text-anchor': 'middle' }, gT, txt); };
    loom('M240 440 V64', '', 0, 0, 28); loom('M232 50 H425', 'house cable · 9 wires', 330, 18, 46);
    loom('M220 545 H425', 'tank cable · 8 wires', 320, 580);
    el('rect', { x: 1252, y: 20, width: 46, height: 975, fill: '#0c1014', opacity: 0.35, 'pointer-events': 'none' }, gT);
    el('text', { x: 1275, y: 1004, class: 'lt zs', 'text-anchor': 'middle' }, gT, 'hinge: lid cable');

    // wires
    refs.wires = W.map((wr, i) => {
      const d = pathD(points(wr));
      const g = el('g', { class: 'wire', 'data-i': i }, gW);
      el('path', { d, class: 'halo' }, g);
      el('path', { d, class: 'core', stroke: wr.color }, g);
      el('path', { d, class: 'live', stroke: wr.kind === 'gnd' ? '#9aa3ab' : '#fff' }, g);
      el('path', { d, class: 'hit' }, g);
      for (const id of [wr.a, wr.b]) el('circle', { cx: P[id].x, cy: P[id].y, r: 3.4, class: 'end', stroke: wr.color }, g);
      g.addEventListener('mouseenter', e => showTip(i, e)); g.addEventListener('mousemove', e => moveTip(e)); g.addEventListener('mouseleave', hideTip);
      return g;
    });
    // pin labels
    for (const [id, p] of Object.entries(P)) {
      if (!p.label || id.startsWith('esp.') || id.startsWith('rgb.') || id.startsWith('pcas.PWM') && id !== 'pcas.PWM0' && id !== 'pcas.PWM14' && id !== 'pcas.PWM15') continue;
      const right = /^(dht|mq2|flame|pcas\.PWM)/.test(id) || /relay\.(GND|IN|VCC)/.test(id), up = id.startsWith('us.') || /^pcas\.(GND|VCC|SDA|SCL)$/.test(id), left = /^(lcd|rgb)\./.test(id) || /relay\.(NC|NO|COM)/.test(id);
      if (/^(bat|pump)/.test(id)) continue;
      el('text', { x: p.x + (right ? 5 : left ? -5 : 0), y: p.y + (up ? -6 : -3), class: 'lt pl', 'text-anchor': up ? 'middle' : left ? 'end' : 'start' }, gL, p.label);
    }
    // ribbon note
    el('text', { x: 1290, y: SH.y + 186, class: 'lt zs', 'text-anchor': 'end' }, gL, '16-wire ribbon: ch 3n red, 3n+1 green, 3n+2 blue');

    svg.addEventListener('click', e => { const p = e.target.closest('[data-part]'); focus = p ? (focus === p.dataset.part ? null : p.dataset.part) : null; apply(); });
    page.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { scen = b.dataset.sc; apply(); });
    page.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; focus = null; apply(); });
    page.querySelector('#lyLabels').onchange = e => { labels = e.target.checked; apply(); };
    page.querySelector('#lyClear').onclick = () => { ticks = {}; saveTicks(); renderList(); };
    renderList();
    built = true;
  }

  const partOf = id => id.split('.')[0].replace(/^(A|B)$/, 'bb');
  function wireMatches(wr) {
    if (focus) return [wr.a, wr.b].some(p => partOf(p) === focus || (focus === 'pcas' && p.startsWith('pcas')) || (focus === 'rgb' && p.startsWith('rgb')));
    if (filter === 'all') return true;
    if (filter === 'pwr') return wr.kind === 'pwr' || wr.kind === 'gnd';
    if (filter === 'sig') return wr.kind === 'sig' || wr.kind === 'i2c';
    if (filter === 'pump') return wr.kind === 'pump' || /A\.1j/.test(wr.a);
    if (filter === 'lid') return wr.step === 4 || wr.step === 5;
    return true;
  }
  function apply() {
    const s = SCEN[scen], live = liveSet(s);
    page.querySelectorAll('[data-sc]').forEach(b => b.classList.toggle('on', b.dataset.sc === scen));
    page.querySelectorAll('[data-f]').forEach(b => b.classList.toggle('on', !focus && b.dataset.f === filter));
    refs.say.innerHTML = `<b>${esc(s.name)}:</b> ${esc(s.say)}` + (focus ? ` <span class="mu">· showing only the wires of the part you clicked (click empty space to show all)</span>` : '');
    refs.wires.forEach((g, i) => { const m = wireMatches(W[i]); g.classList.toggle('dim', !m); g.classList.toggle('on', m && live.has(i)); });
    refs.gL.style.display = labels ? '' : 'none';
    s.leds.forEach((c, i) => { refs.leds[i].dot.setAttribute('fill', C[c]); refs.leds[i].glow.setAttribute('fill', C[c]); refs.leds[i].glow.setAttribute('opacity', c === 'off' ? 0 : 0.8); });
    s.lcd.forEach((t, r) => refs.lcd[r].textContent = t.padEnd(20).replace(/ /g, ' '));
    const top = 683, bot = 947, wy = bot - (bot - top) * s.tank; refs.water.setAttribute('y', wy); refs.water.setAttribute('height', bot - wy);
    refs.rled1.setAttribute('fill', s.k1 ? '#ff3b30' : '#331010'); refs.rled2.setAttribute('fill', s.k2 ? '#ff3b30' : '#331010');
    refs.flowS.style.display = refs.spray.style.display = s.k1 ? '' : 'none'; refs.flowR.style.display = s.k2 ? '' : 'none';
    refs.fire.style.display = s.fire ? '' : 'none'; refs.smoke.style.display = s.gas ? '' : 'none'; refs.buzzRing.style.display = s.buzz ? '' : 'none';
  }

  const endName = id => P[id].where;
  function showTip(i, e) {
    const wr = W[i]; refs.tip.hidden = false;
    refs.tip.innerHTML = `<b style="color:${wr.color === BLK ? '#cfd6dc' : wr.color}">${esc(STEPS[wr.step])}</b><br>${esc(endName(wr.a))}<br>→ ${esc(endName(wr.b))}${wr.note ? `<br><span class="mu">${esc(wr.note)}</span>` : ''}`;
    refs.wires[i].classList.add('hl'); moveTip(e);
  }
  function moveTip(e) { const r = refs.svg.parentNode.getBoundingClientRect(); refs.tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 300) + 'px'; refs.tip.style.top = (e.clientY - r.top + 14) + 'px'; }
  function hideTip() { refs.tip.hidden = true; refs.wires.forEach(g => g.classList.remove('hl')); }

  function renderList() {
    const box = page.querySelector('#lyList');
    box.innerHTML = STEPS.map((st, si) => {
      const rows = W.map((wr, i) => [wr, i]).filter(([wr]) => wr.step === si);
      return `<section class="lystep"><h3>${si + 1}. ${esc(st)}</h3><table class="lyt"><tbody>${rows.map(([wr, i]) => {
        const k = wr.a + '>' + wr.b;
        return `<tr class="${ticks[k] ? 'done' : ''}" data-i="${i}"><td><input type="checkbox" data-k="${esc(k)}" ${ticks[k] ? 'checked' : ''} aria-label="Done"></td><td><i class="sw" style="background:${wr.color}"></i></td><td>${esc(endName(wr.a))}</td><td class="mu">→</td><td>${esc(endName(wr.b))}</td></tr>`;
      }).join('')}</tbody></table></section>`;
    }).join('');
    const n = Object.values(ticks).filter(Boolean).length;
    page.querySelector('#lyCount').textContent = `${n} / ${W.length} done`;
    box.querySelectorAll('input[data-k]').forEach(cb => cb.onchange = () => { ticks[cb.dataset.k] = cb.checked; saveTicks(); renderList(); });
    box.querySelectorAll('tr[data-i]').forEach(tr => { const i = +tr.dataset.i; tr.onmouseenter = () => refs.wires[i].classList.add('hl'); tr.onmouseleave = () => refs.wires[i].classList.remove('hl'); });
  }

  return { render() { if (!built) build(); apply(); }, wires: W, pins: P };
}
