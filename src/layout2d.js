// 2D top-down drawing of the team's real build. It is drawn from the same numbers as the 3D "Our build" layout
// (part poses, breadboard holes, resistor columns), so the two always agree. The control box is drawn to scale;
// the house, the tanks and the lid (opened, seen from inside, like the photo) sit around it.
// Every wire is visible: no cable covers. Wires run in straight lanes with right-angle turns.
import { PARTS } from './parts.js';
import { isTouchpad, px as wpx, zoomFactor } from './wheel.js';
import { OUR_POSE, ourPinTargets, DIVIDERS, colX, hole } from './ourbuild.js';

const NS = 'http://www.w3.org/2000/svg';
const S = 3.2;                                    // px per mm inside the control box
const X = x => 40 + (x + 132) * S, Y = z => 400 + (z + 66) * S;
const BOX = { x0: X(-132), x1: X(136), y0: Y(-66), y1: Y(136) };
const GX = X(-60);                                // the cable hole in the back wall
const LID = { x0: 965, x1: 1410, y0: 400, y1: BOX.y1 };
const PITCH = 2.54 * S;

function el(tag, attrs = {}, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) { if (k === 'fill' && tag === 'text') e.style.fill = v; else e.setAttribute(k, v); }
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const RAIL_ROWS = { A: ['tp', 'tn'], B: ['bp', 'bn'] };
const ROWS = 'abcdefghij'.split('');

// ---------- where every pin is in the drawing ----------
function pinMap() {
  const P = {}, T = ourPinTargets();
  for (const [id, t] of Object.entries(T)) P[id] = { x: X(t.pos.x), y: Y(t.pos.z), zone: 'box' };
  // relay, battery, servo shield: their real pin positions from the part definitions + their Our build pose
  for (const id of ['relay', 'psu', 'pcas']) {
    const def = PARTS.find(d => d.id === id), pose = OUR_POSE[id], th = pose.rot[1], c = Math.cos(th), s = Math.sin(th);
    for (const p of def.pins) P[id + '.' + p.id] = { x: X(pose.pos[0] + p.x * c + p.z * s), y: Y(pose.pos[2] - p.x * s + p.z * c), zone: 'box' };
  }
  // house (sensors + buzzer): pins on the bottom edge of each module
  const house = [['dht', ['VCC', 'DATA', 'GND'], 55], ['mq2', ['VCC', 'GND', 'DO', 'AO'], 160], ['flame', ['VCC', 'GND', 'DO'], 285], ['buzz', ['P', 'N'], 385]];
  for (const [id, pins, x0] of house) pins.forEach((n, i) => { P[id + '.' + n] = { x: x0 + 12 + i * 22, y: 292, zone: 'remote' }; });
  // tanks: the HC-SR04 cable and the two pump leads end on a row at the bottom of the panel
  ['VCC', 'TRIG', 'ECHO', 'GND'].forEach((n, i) => { P['us.' + n] = { x: 500 + i * 20, y: 292, zone: 'remote' }; });
  [['pumpS.P', 600], ['pumpS.N', 618], ['pumpR.P', 650], ['pumpR.N', 668]].forEach(([id, x]) => { P[id] = { x, y: 292, zone: 'remote' }; });
  // lid, opened beside the box and seen from inside: LCD backpack header, then the LED perfboard's 16 pins
  ['SCL', 'SDA', 'VCC', 'GND'].forEach((n, i) => { P['lcd.' + n] = { x: LID.x0 + 40, y: 452 + i * 14, zone: 'lid' }; });
  const order = ['GND', 'B4', 'G4', 'R4', 'B3', 'G3', 'R3', 'B2', 'G2', 'R2', 'B1', 'G1', 'R1', 'B0', 'G0', 'R0'];
  order.forEach((n, i) => { P['rgb.' + n] = { x: LID.x0 + 40, y: 600 + i * 14, zone: 'lid' }; });
  return P;
}

// ---------- routing ----------
function routeAll(wires, P) {
  const out = new Map();
  const remote = [], lid = [];
  wires.forEach(([a, b], i) => {
    const za = P[a].zone, zb = P[b].zone;
    if (za === 'remote' || zb === 'remote') remote.push(i);
    else if (za === 'lid' || zb === 'lid') lid.push(i);
    else {
      const A = P[a], B = P[b];
      if (Math.abs(A.x - B.x) < 0.5 || Math.abs(A.y - B.y) < 0.5) out.set(i, [[A.x, A.y], [B.x, B.y]]);
      else { const ym = B.y + (B.y > A.y ? -1 : 1) * (5 + (i % 4) * 2.2); out.set(i, [[A.x, A.y], [A.x, ym], [B.x, ym], [B.x, B.y]]); }
    }
  });
  // remote wires: pin → down to the bus → along to the cable hole → into the box along the back wall → down to the hole
  const rem = remote.map(i => { const [a, b] = wires[i], r = P[a].zone === 'remote'; return { i, R: P[r ? a : b], D: P[r ? b : a], flip: !r }; });
  rem.sort((p, q) => p.D.x - q.D.x);
  const n = rem.length, step = 3;
  rem.forEach((w, k) => { w.gx = GX - (n - 1) * step / 2 + k * step; });
  // inside the box: wires that turn right take back-wall lanes from the top down in order of their hole (right first)
  const right = rem.filter(w => w.D.x >= w.gx).sort((p, q) => q.gx - p.gx), left = rem.filter(w => w.D.x < w.gx).sort((p, q) => p.gx - q.gx);
  [...left, ...right].forEach((w, k) => { w.yb = BOX.y0 + 5 + k * 1.75; });
  // outside: the bus under the house and tank panels, farther pins lower
  [...rem].sort((p, q) => Math.abs(p.R.x - GX) - Math.abs(q.R.x - GX)).forEach((w, k) => { w.bus = 318 + k * 3.2; });
  for (const w of rem) {
    const pts = [[w.R.x, w.R.y], [w.R.x, w.bus], [w.gx, w.bus], [w.gx, w.yb], [w.D.x, w.yb], [w.D.x, w.D.y]];
    out.set(w.i, w.flip ? pts.reverse() : pts);
  }
  // lid wires: out of the box to the right in their own lanes, then up to the lid pins
  const lw = lid.map(i => { const [a, b] = wires[i], l = P[a].zone === 'lid'; return { i, L: P[l ? a : b], O: P[l ? b : a], flip: l }; });
  const pwm = lw.filter(w => w.O.y > Y(90)).sort((p, q) => p.O.x - q.O.x); // the ribbon from the servo headers
  const lcd = lw.filter(w => w.O.y <= Y(90)).sort((p, q) => p.L.y - q.L.y);
  pwm.forEach((w, k) => { w.yd = Y(104) + (pwm.length - 1 - k) * 2.4; w.lx = 930 + (pwm.length - 1 - k) * 2; });
  lcd.forEach((w, k) => { w.yd = Y(59) + k * 3; w.lx = 905 + k * 3.5; });
  for (const w of [...pwm, ...lcd]) {
    const pts = [[w.O.x, w.O.y], [w.O.x, w.yd], [w.lx, w.yd], [w.lx, w.L.y], [w.L.x, w.L.y]];
    out.set(w.i, w.flip ? pts.reverse() : pts);
  }
  return out;
}
function pathD(pts, r = 4) {
  const P = pts.filter((p, i) => !i || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  let d = `M${P[0][0]},${P[0][1]}`;
  for (let i = 1; i < P.length; i++) {
    const [x, y] = P[i];
    if (i === P.length - 1) { d += `L${x},${y}`; break; }
    const [px, py] = P[i - 1], [nx, ny] = P[i + 1], l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y), rr = Math.min(r, l1 / 2, l2 / 2);
    d += `L${x - (x - px) / l1 * rr},${y - (y - py) / l1 * rr}Q${x},${y} ${x + (nx - x) / l2 * rr},${y + (ny - y) / l2 * rr}`;
  }
  return d;
}

// ---------- drawing ----------
function breadboard(g, id) {
  const top = id === 'A' ? -53.2 : 9.2, h = 43.83;
  el('rect', { x: X(-42.55), y: Y(top), width: 165.1 * S, height: h * S, rx: 6, fill: '#efeee7', stroke: '#c8c6ba' }, g);
  const ch = hole(id, 1, id === 'A' ? 'e' : 'f').z + (id === 'A' ? 3.81 : -3.81);
  el('rect', { x: X(-40), y: Y(ch) - 4, width: 160 * S, height: 8, fill: '#dcdacf' }, g);
  for (const r of [...ROWS, ...RAIL_ROWS[id]]) {
    const rail = r.length > 1, y = Y(hole(id, 1, r).z);
    if (rail) el('line', { x1: X(-40), x2: X(120), y1: y + (r.endsWith('p') ? -4.5 : 4.5), y2: y + (r.endsWith('p') ? -4.5 : 4.5), stroke: r.endsWith('p') ? (id === 'A' ? '#f08a24' : '#e5392f') : '#2b6fd6', 'stroke-width': 1.3 }, g);
    for (let c = 1; c <= 63; c++) if (!rail || c % 6) el('rect', { x: X(colX(c)) - 1.5, y: y - 1.5, width: 3, height: 3, fill: '#8f8c80' }, g);
  }
  for (const c of [1, 10, 20, 30, 40, 50, 60]) el('text', { x: X(colX(c)), y: Y(hole(id, 1, id === 'A' ? 'j' : 'a').z) + (id === 'A' ? 13 : -7), class: 'lt bbn', 'text-anchor': 'middle' }, g, c);
  for (const r of ['a', 'e', 'f', 'j']) el('text', { x: X(colX(63)) + 9, y: Y(hole(id, 1, r).z) + 3, class: 'lt bbn', 'text-anchor': 'middle' }, g, r);
  for (const [r, n, col] of id === 'A' ? [['tp', '3V3 +', '#d9731a'], ['tn', 'GND −', '#2b6fd6']] : [['bp', '5V +', '#d33'], ['bn', 'GND −', '#2b6fd6']])
    el('text', { x: X(-42.55) - 4, y: Y(hole(id, 1, r).z) + 3, class: 'lt rl', fill: col, 'text-anchor': 'end' }, g, n);
  el('text', { x: X(122.55), y: Y(top) + (id === 'A' ? -5 : h * S + 13), class: 'lt bbt', 'text-anchor': 'end' }, g, id === 'A' ? 'BB-A · 3V3 / GND rails, battery rows (col 2), dividers' : 'BB-B · 5V / GND rails');
}
function resistor(g, c0, c1, r, bands, label) {
  const a = hole('A', c0, r), b = hole('A', c1, r), y = Y(a.z), x0 = X(a.x), x1 = X(b.x), mx = (x0 + x1) / 2;
  el('line', { x1: x0, x2: x1, y1: y, y2: y, stroke: '#9aa0a6', 'stroke-width': 1.4 }, g);
  el('rect', { x: mx - 9, y: y - 3.5, width: 18, height: 7, rx: 3, fill: '#d8c49a', stroke: '#a88a5d', 'stroke-width': 0.6 }, g);
  bands.forEach((c, i) => el('rect', { x: mx - 6 + i * 3.6, y: y - 3.5, width: 1.8, height: 7, fill: c }, g));
  for (const x of [x0, x1]) el('circle', { cx: x, cy: y, r: 2, fill: '#6b6f75' }, g);
  if (label) el('text', { x: mx, y: y - 6, class: 'lt rv', 'text-anchor': 'middle' }, g, label);
}
const partRect = (g, id, x0, z0, x1, z1, fill, stroke, name) => {
  el('rect', { x: X(x0), y: Y(z0), width: (x1 - x0) * S, height: (z1 - z0) * S, rx: 5, fill, stroke, 'data-part': id }, g);
  if (name) el('text', { x: X((x0 + x1) / 2), y: Y(z1) + 13, class: 'lt pn', 'text-anchor': 'middle' }, g, name);
};

// areas the jump buttons fly to (drawing units)
const AREAS = { all: [0, 0, 1430, 1070], house: [10, 10, 455, 300], tanks: [460, 10, 450, 300], box: [30, 385, 880, 670], esp: [X(-10), Y(-62), 330, 260], lid: [950, 390, 470, 670] };

export function drawLayout2D(host, wires, describe, opts = {}) {
  host.innerHTML = '';
  const bar = document.createElement('div'); bar.className = 'lybar';
  bar.innerHTML = `<div class="lyjump" role="group" aria-label="Jump to">${[['all', 'All'], ['house', 'House'], ['tanks', 'Tanks'], ['box', 'Box'], ['esp', 'ESP32'], ['lid', 'Lid']].map(([k, n]) => `<button class="sm" data-area="${k}">${n}</button>`).join('')}</div>
    <div class="lyzoom"><button class="sm" data-z="out" aria-label="Zoom out">−</button><button class="sm" data-z="in" aria-label="Zoom in">+</button><button class="sm lyall" data-z="clear" hidden>Show all wires</button></div>`;
  host.appendChild(bar);
  const view = document.createElement('div'); view.className = 'lyview'; host.appendChild(view);
  const svg = el('svg', { viewBox: AREAS.all.join(' '), role: 'img', 'aria-label': 'Top-down wiring drawing of the real build', preserveAspectRatio: 'xMidYMid meet' }, view);
  const tip = document.createElement('div'); tip.className = 'lytip'; tip.hidden = true; view.appendChild(tip);
  const sheet = document.createElement('div'); sheet.className = 'lysheet'; sheet.hidden = true; view.appendChild(sheet);
  const hint = document.createElement('div'); hint.className = 'lyhint'; hint.textContent = 'Drag or two-finger swipe to move · pinch or +/− to zoom · tap a wire for its ends'; view.appendChild(hint);
  const P = pinMap(), routes = routeAll(wires, P);
  const gZ = el('g', {}, svg), gP = el('g', {}, svg), gW = el('g', {}, svg), gL = el('g', {}, svg);

  // zones
  const zone = (x0, y0, x1, y1, title, fill, stroke) => { el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 12, fill, stroke, 'stroke-width': 2 }, gZ); el('text', { x: x0 + 10, y: y0 + 18, class: 'lt zt' }, gZ, title); };
  zone(20, 20, 455, 305, 'HOUSE (cardboard box)', '#8e6640', '#5f4127');
  zone(470, 20, 900, 305, 'TANKS (outside)', '#16222b', '#2b3b47');
  zone(BOX.x0, BOX.y0, BOX.x1, BOX.y1, '', '#1a2229', '#7f8b96');
  el('text', { x: BOX.x0 + 10, y: BOX.y1 - 10, class: 'lt zt' }, gZ, 'CONTROL BOX (clear food container), to scale');
  zone(LID.x0, LID.y0, LID.x1, LID.y1, 'LID (opened, seen from inside)', '#2c3238', '#4a535c');
  el('rect', { x: GX - 34, y: BOX.y0 - 5, width: 68, height: 10, rx: 5, fill: '#0c0f12', stroke: '#555' }, gZ);
  el('text', { x: GX + 40, y: BOX.y0 - 6, class: 'lt zs' }, gZ, 'cable hole (back wall)');
  el('text', { x: 925, y: 1062, class: 'lt zs', 'text-anchor': 'middle' }, gZ, 'hinge side: leave slack here');

  // house modules
  const mod = (id, x0, w, name, fill, extra) => { el('rect', { x: x0, y: 60, width: w, height: 210, rx: 6, fill, stroke: '#0006', 'data-part': id }, gP); el('text', { x: x0 + w / 2, y: 88, class: 'lt pn', 'text-anchor': 'middle' }, gP, name); if (extra) extra(x0, w); };
  mod('dht', 45, 90, 'DHT22', '#f1f1ec', (x0) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) el('rect', { x: x0 + 16 + i * 16, y: 104 + j * 22, width: 10, height: 14, rx: 2, fill: '#d2d2c9', 'pointer-events': 'none' }, gP); });
  mod('mq2', 150, 110, 'MQ-2', '#2156a8', (x0, w) => el('circle', { cx: x0 + w / 2, cy: 175, r: 34, fill: '#a9adb3', stroke: '#777', 'stroke-width': 4, 'pointer-events': 'none' }, gP));
  mod('flame', 275, 85, 'Flame', '#2156a8', (x0, w) => { el('circle', { cx: x0 + w / 2, cy: 140, r: 12, fill: '#111', 'pointer-events': 'none' }, gP); });
  mod('buzz', 375, 65, 'Buzzer', '#151515', (x0, w) => el('circle', { cx: x0 + w / 2, cy: 170, r: 24, fill: '#222', stroke: '#444', 'pointer-events': 'none' }, gP));
  // tanks: HC-SR04 over the tank, pumps in the bottles; their own cables/leads come to the pin row
  el('rect', { x: 700, y: 70, width: 120, height: 32, rx: 4, fill: '#1f5fa8', stroke: '#0006', 'data-part': 'us' }, gP);
  for (const cx of [728, 792]) el('circle', { cx, cy: 86, r: 11, fill: '#c9ced3', stroke: '#888' }, gP);
  el('text', { x: 760, y: 64, class: 'lt pn', 'text-anchor': 'middle' }, gP, 'HC-SR04');
  const bottle = (x, label) => { el('rect', { x, y: 115, width: 110, height: 160, rx: 18, fill: '#2a6ea833', stroke: '#9cc4e8', 'stroke-width': 2 }, gP); el('text', { x: x + 55, y: 300, class: 'lt zs', 'text-anchor': 'middle' }, gP, label); };
  bottle(705, 'water tank'); bottle(780 + 50, 'water source');
  for (const [id, x] of [['pumpS', 745], ['pumpR', 870]]) el('rect', { x, y: 235, width: 32, height: 26, rx: 6, fill: '#eee', stroke: '#888', 'data-part': id }, gP);
  const lead = (pts, col) => el('path', { d: pathD(pts, 6), fill: 'none', stroke: col, 'stroke-width': 1.6, 'stroke-dasharray': '4 3', opacity: 0.75 }, gP);
  ['VCC', 'TRIG', 'ECHO', 'GND'].forEach((n, i) => lead([[704, 76 + i * 7], [560 - i * 3, 76 + i * 7], [560 - i * 3, 270], [P['us.' + n].x, 270], [P['us.' + n].x, 292]], '#9aa3ab'));
  lead([[755, 235], [755, 225], [690, 225], [690, 280], [P['pumpS.P'].x, 280], [P['pumpS.P'].x, 292]], '#c55'); lead([[765, 235], [765, 220], [694, 220], [694, 284], [P['pumpS.N'].x, 284], [P['pumpS.N'].x, 292]], '#666');
  lead([[880, 235], [880, 210], [698, 210], [698, 276], [P['pumpR.P'].x, 276], [P['pumpR.P'].x, 292]], '#c55'); lead([[890, 235], [890, 205], [702, 205], [702, 288], [P['pumpR.N'].x, 288], [P['pumpR.N'].x, 292]], '#666');
  el('text', { x: 584, y: 260, class: 'lt zs', 'text-anchor': 'middle' }, gP, 'sensor cable · pump leads');

  // control box: breadboards, ESP32 across the gap, resistors, relay, battery, servo shield
  breadboard(gP, 'A'); breadboard(gP, 'B');
  el('rect', { x: X(colX(2)) - 5, y: Y(hole('A', 2, 'a').z) - 5, width: 10, height: 4 * PITCH + 10, rx: 3, fill: 'none', stroke: '#e5392f', 'stroke-dasharray': '3 2' }, gP);
  el('rect', { x: X(colX(2)) - 5, y: Y(hole('A', 2, 'f').z) - 5, width: 10, height: 4 * PITCH + 10, rx: 3, fill: 'none', stroke: '#9aa3ab', 'stroke-dasharray': '3 2' }, gP);
  el('text', { x: X(colX(2)) + 9, y: Y(hole('A', 2, 'c').z) + 3, class: 'lt tag', fill: '#ff8a80' }, gP, '6V+');
  el('text', { x: X(colX(2)) + 9, y: Y(hole('A', 2, 'h').z) + 3, class: 'lt tag', fill: '#cfd6dc' }, gP, '6V−');
  for (const d of DIVIDERS) {
    d.res.forEach(([c0, c1, r, bands], k) => resistor(gP, c0, c1, r, bands, d.part === 'div' ? ['10k', '20k'][k] : '1k'));
    el('text', { x: X((colX(d.res[0][0]) + colX(d.res[d.res.length - 1][1])) / 2), y: Y(hole('A', 1, 'e').z) + 13, class: 'lt tag', fill: d.part === 'div' ? '#b06ee0' : '#2b8fd6', 'text-anchor': 'middle' }, gP, d.part === 'div' ? 'MQ-2 divider' : 'echo divider');
  }
  // ESP32: body over the gap, pin rows in BB-A row j and BB-B row a
  partRect(gP, 'esp', 12.5, -14, 67.5, 14, '#16171c', '#555', '');
  el('rect', { x: X(12.5) - 12, y: Y(-5), width: 14, height: 10 * S / 3.2 * 3.2, rx: 2, fill: '#bbb', 'pointer-events': 'none' }, gP);
  el('rect', { x: X(30), y: Y(-8), width: 30 * S, height: 16 * S, rx: 2, fill: '#b9bec4', 'pointer-events': 'none' }, gP);
  el('text', { x: X(45), y: Y(0) + 4, class: 'lt dark', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, 'ESP32');
  el('text', { x: X(14), y: Y(0) + 4, class: 'lt', fill: '#9aa3ab', 'pointer-events': 'none' }, gP, '← USB');
  const L = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', 'GND', '13', 'SD2', 'SD3', 'CMD', '5V'];
  const R = ['GND', '23', '22', 'TX', 'RX', '21', 'GND', '19', '18', '5', '17', '16', '4', '0', '2', '15', 'SD1', 'SD0', 'CLK'];
  for (const [list, r, dy] of [[L, 'j', 10], [R, 'a', -5]]) list.forEach((n, i) => {
    const h = hole(r === 'j' ? 'A' : 'B', 41 - i, r), x = X(h.x), y = Y(h.z);
    el('rect', { x: x - 2.5, y: y - 2.5, width: 5, height: 5, fill: '#c9a24a', 'pointer-events': 'none' }, gP);
    el('text', { x, y: y + dy, class: 'lt ep', 'text-anchor': 'middle', 'pointer-events': 'none' }, gP, n);
  });
  // GND bridge
  const ga = hole('A', 63, 'tn'), gb = hole('B', 63, 'bn');
  el('path', { d: pathD([[X(ga.x), Y(ga.z)], [X(ga.x) + 14, Y(ga.z)], [X(ga.x) + 14, Y(gb.z)], [X(gb.x), Y(gb.z)]]), fill: 'none', stroke: '#2b6fd6', 'stroke-width': 2.4 }, gP);
  el('text', { x: X(ga.x) + 18, y: Y(0), class: 'lt tag', fill: '#8cb7ff' }, gP, 'GND bridge');
  // relay (header on the left, screw terminals on the right), battery, servo shield
  partRect(gP, 'relay', -121, -60, -69, -20, '#1d4ea0', '#0d2f66', '2-ch relay');
  for (const z of [-50, -30]) el('rect', { x: X(-112), y: Y(z - 7), width: 26 * S, height: 15 * S, rx: 2, fill: '#2f6fe0', 'pointer-events': 'none' }, gP);
  el('rect', { x: X(-121) + 2, y: Y(-58.5), width: 6, height: 5.08 * S + 4, rx: 1, fill: '#f2c230', 'pointer-events': 'none' }, gP);
  partRect(gP, 'psu', -119, 8, -71, 68, '#17181b', '#444', '4×AAA 6 V');
  for (let k = 0; k < 4; k++) el('rect', { x: X(-116 + k * 10.4), y: Y(11), width: 8.5 * S, height: 54 * S, rx: 6, fill: k % 2 ? '#1c1c1c' : '#2a5fd0', 'pointer-events': 'none' }, gP);
  for (const [id, col] of [['psu.VCC', '#d22'], ['psu.GND', '#222']]) el('line', { x1: X(-71), y1: P[id].y, x2: P[id].x, y2: P[id].y, stroke: col, 'stroke-width': 2.4 }, gP);
  partRect(gP, 'pcas', 27.7, 71.35, 96.3, 124.65, '#1f6fb8', '#0d3f6a', 'Servo shield (PCA9685, HW-378)');
  for (let n = 0; n < 16; n++) { const p = P['pcas.PWM' + n]; for (const dz of [0, 2.54, 5.08]) el('rect', { x: p.x - 3, y: p.y - 3 + dz * S, width: 6, height: 6, fill: dz ? '#111' : '#222', stroke: '#555', 'stroke-width': 0.6, 'pointer-events': 'none' }, gP); }
  el('text', { x: P['pcas.PWM0'].x - 6, y: P['pcas.PWM0'].y + 4, class: 'lt ep', 'text-anchor': 'end' }, gP, 'PWM');
  el('text', { x: P['pcas.PWM0'].x - 6, y: P['pcas.PWM0'].y + 4 + 2.54 * S, class: 'lt ep', 'text-anchor': 'end' }, gP, 'V+');
  el('text', { x: P['pcas.PWM0'].x - 6, y: P['pcas.PWM0'].y + 4 + 5.08 * S, class: 'lt ep', 'text-anchor': 'end' }, gP, 'GND');
  el('rect', { x: X(28.5), y: Y(102), width: 10 * S, height: 9 * S, rx: 2, fill: '#3aa655', 'pointer-events': 'none' }, gP);
  el('rect', { x: X(80), y: Y(80), width: 12 * S, height: 12 * S, fill: '#111', 'pointer-events': 'none' }, gP);
  for (let x = 32; x < 74; x += 4) for (let z = 76; z < 90; z += 4) el('circle', { cx: X(x), cy: Y(z), r: 1.2, fill: '#c9a15a', 'pointer-events': 'none' }, gP);

  // lid inside: LCD back with its I2C backpack, LED perfboard (LED legs through the lid, pins inside)
  el('rect', { x: LID.x0 + 30, y: 425, width: 360, height: 120, rx: 4, fill: '#0e3b1c', stroke: '#245', 'data-part': 'lcd' }, gP);
  el('rect', { x: LID.x0 + 32, y: 440, width: 120, height: 70, rx: 3, fill: '#111', 'pointer-events': 'none' }, gP);
  el('rect', { x: LID.x0 + 128, y: 448, width: 16, height: 16, fill: '#2f7de1', 'pointer-events': 'none' }, gP);
  el('text', { x: LID.x0 + 210, y: 490, class: 'lt pn', 'pointer-events': 'none' }, gP, '20×4 LCD (back) + I2C backpack');
  el('text', { x: LID.x0 + 210, y: 506, class: 'lt zs', 'pointer-events': 'none' }, gP, 'screen faces out through the lid window');
  el('rect', { x: LID.x0 + 30, y: 585, width: 360, height: 245, rx: 4, fill: '#2d6b3a', stroke: '#1d4a27', 'data-part': 'rgb' }, gP);
  for (let gx = LID.x0 + 60; gx < LID.x0 + 385; gx += 9) for (let gy = 593; gy < 826; gy += 9) el('circle', { cx: gx, cy: gy, r: 1, fill: '#c9a24a66', 'pointer-events': 'none' }, gP);
  const names = ['FUME', 'Fire class', 'Tank level', 'Refill pump', 'Sprinkler pump'];
  names.forEach((nm, i) => {
    const y = P['rgb.B' + (4 - i)].y + 14;
    for (const [k, c] of [['R', '#e5392f'], ['G', '#2fbf5b'], ['B', '#2f7de1']]) { const p = P['rgb.' + k + (4 - i)]; el('path', { d: pathD([[p.x, p.y], [LID.x0 + 150 + (k === 'R' ? 0 : k === 'G' ? 6 : 12), p.y], [LID.x0 + 150 + (k === 'R' ? 0 : k === 'G' ? 6 : 12), y], [LID.x0 + 205, y]], 3), fill: 'none', stroke: c, 'stroke-width': 1.2, opacity: 0.8, 'pointer-events': 'none' }, gP); }
    el('circle', { cx: LID.x0 + 215, cy: y, r: 9, fill: '#e8eef2', stroke: '#fff8', 'pointer-events': 'none' }, gP);
    el('text', { x: LID.x0 + 232, y: y + 4, class: 'lt pn', 'pointer-events': 'none' }, gP, nm);
  });
  el('path', { d: pathD([[P['rgb.GND'].x, P['rgb.GND'].y], [LID.x0 + 370, P['rgb.GND'].y], [LID.x0 + 370, 818], [LID.x0 + 200, 818]], 4), fill: 'none', stroke: '#9aa3ab', 'stroke-width': 1.4, 'pointer-events': 'none' }, gP);
  el('text', { x: LID.x0 + 365, y: 812, class: 'lt zs', 'text-anchor': 'end' }, gP, 'common − bus');
  el('text', { x: LID.x0 + 210, y: 860, class: 'lt zs', 'text-anchor': 'middle' }, gP, 'LED perfboard (lid labels on the outside, mirrored here)');

  // wires
  const items = wires.map(([a, b, color], i) => {
    const d = pathD(routes.get(i)), g = el('g', { class: 'wire', 'data-k': a + '>' + b }, gW);
    el('path', { d, class: 'halo' }, g); el('path', { d, class: 'core', stroke: color }, g); el('path', { d, class: 'hit' }, g);
    for (const id of [a, b]) el('circle', { cx: P[id].x, cy: P[id].y, r: 2.6, class: 'end', stroke: color }, g);
    g.addEventListener('pointerenter', e => { if (e.pointerType !== 'mouse' || drag) return; g.classList.add('hl'); tip.hidden = false; tip.innerHTML = `${describe(a)}<br>→ ${describe(b)}`; move(e); });
    g.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !tip.hidden) move(e); });
    g.addEventListener('pointerleave', () => { if (sel !== i) g.classList.remove('hl'); tip.hidden = true; });
    return g;
  });
  function move(e) { const r = view.getBoundingClientRect(); tip.style.left = Math.max(4, Math.min(e.clientX - r.left + 14, r.width - 290)) + 'px'; tip.style.top = Math.min(e.clientY - r.top + 14, r.height - 70) + 'px'; }
  // tapped / clicked wire: a panel with both ends, Done and 3D
  let sel = null;
  function select(i) {
    if (sel != null) items[sel].classList.remove('hl', 'sel');
    sel = i; tip.hidden = true;
    if (i == null) { sheet.hidden = true; return; }
    const [a, b, color] = wires[i], k = a + '>' + b, done = opts.isDone ? opts.isDone(k) : false;
    items[i].classList.add('hl', 'sel');
    sheet.hidden = false;
    sheet.innerHTML = `<i class="sw" style="background:${color}"></i><div class="ends"><div>${describe(a)}</div><div>→ ${describe(b)}</div></div>
      <div class="acts">${opts.toggleDone ? `<label class="chk big"><input type="checkbox" ${done ? 'checked' : ''}> Done</label>` : ''}${opts.open3D ? '<button class="sm" data-3d>3D</button>' : ''}<button class="sm" data-x aria-label="Close">✕</button></div>`;
    const cb = sheet.querySelector('input'); if (cb) cb.onchange = () => opts.toggleDone(k, cb.checked);
    const b3 = sheet.querySelector('[data-3d]'); if (b3) b3.onclick = () => opts.open3D(a, b);
    sheet.querySelector('[data-x]').onclick = () => select(null);
  }

  // ---------- pan / zoom (mouse drag, touch drag, pinch, buttons, ctrl+wheel) ----------
  let vb = AREAS.all.slice(), anim = null, drag = null;
  const pts = new Map();
  const setVB = v => { vb = v; svg.setAttribute('viewBox', v.map(n => n.toFixed(1)).join(' ')); };
  const flyTo = to => {
    const from = vb.slice(), t0 = performance.now(); cancelAnimationFrame(anim);
    const step = now => { const t = Math.min(1, (now - t0) / 350), e = 1 - Math.pow(1 - t, 3); setVB(from.map((f, k) => f + (to[k] - f) * e)); if (t < 1) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  };
  // drawing units per screen pixel (the svg keeps its aspect ratio, so take the larger scale)
  const unit = () => { const r = svg.getBoundingClientRect(); return Math.max(vb[2] / r.width, vb[3] / r.height); };
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(), u = unit(); return [vb[0] + vb[2] / 2 + (cx - r.left - r.width / 2) * u, vb[1] + vb[3] / 2 + (cy - r.top - r.height / 2) * u]; };
  const zoomAt = (f, cx, cy) => {
    const [px, py] = toSvg(cx, cy), w = Math.min(1430 * 1.6, Math.max(120, vb[2] / f)), h = vb[3] * w / vb[2];
    setVB([px - (px - vb[0]) * w / vb[2], py - (py - vb[1]) * h / vb[3], w, h]);
  };
  svg.addEventListener('pointerdown', e => {
    cancelAnimationFrame(anim); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0, target: e.target, vb: vb.slice() };
    else drag = { pinch: true, moved: 99 };
    svg.setPointerCapture(e.pointerId); hint.classList.add('gone');
  });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size >= 2) {
      const [p1, p2] = [...pts.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
      const other = [...pts.entries()].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
      if (d0 > 0) zoomAt(d / d0, (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2);
      const u = unit(); setVB([vb[0] - (e.clientX - prev[0]) * u / 2, vb[1] - (e.clientY - prev[1]) * u / 2, vb[2], vb[3]]);
      return;
    }
    if (!drag || drag.pinch) return;
    drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
    if (drag.moved > 5) { const u = unit(); setVB([vb[0] - (e.clientX - prev[0]) * u, vb[1] - (e.clientY - prev[1]) * u, vb[2], vb[3]]); tip.hidden = true; }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size || !drag) { if (!pts.size) drag = null; return; }
    if (drag.moved <= 5) { // a tap or click: a wire opens its panel, a part shows only its wires, empty space closes both
      const w = drag.target.closest && drag.target.closest('.wire'), p = drag.target.closest && drag.target.closest('[data-part]');
      if (w) select(items.indexOf(w));
      else if (p) setFocus(focus === p.dataset.part ? null : p.dataset.part);
      else { select(null); }
    }
    drag = null;
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  // ctrl / cmd + wheel and touchpad pinch zoom at the cursor; a touchpad two-finger swipe pans; a plain mouse wheel scrolls the page
  svg.addEventListener('wheel', e => {
    const pad = isTouchpad(e);
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(zoomFactor(e, pad), e.clientX, e.clientY); }
    else if (pad) { e.preventDefault(); cancelAnimationFrame(anim); const u = unit(); setVB([vb[0] + wpx(e, e.deltaX) * u, vb[1] + wpx(e, e.deltaY) * u, vb[2], vb[3]]); hint.classList.add('gone'); }
  }, { passive: false });
  let g0 = 1; // Safari pinch
  svg.addEventListener('gesturestart', e => { e.preventDefault(); g0 = 1; });
  svg.addEventListener('gesturechange', e => { e.preventDefault(); zoomAt(e.scale / g0, e.clientX, e.clientY); g0 = e.scale; });
  bar.querySelectorAll('[data-area]').forEach(b => b.onclick = () => flyTo(AREAS[b.dataset.area]));
  bar.querySelector('[data-z=in]').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(1.5, r.left + r.width / 2, r.top + r.height / 2); };
  bar.querySelector('[data-z=out]').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(1 / 1.5, r.left + r.width / 2, r.top + r.height / 2); };
  bar.querySelector('[data-z=clear]').onclick = () => setFocus(null);
  // phones start on the control box, where most of the wiring is
  if (matchMedia('(max-width: 700px)').matches) setVB(AREAS.box.slice());
  // pin labels for the modules outside the box and on the lid
  for (const [id, p] of Object.entries(P)) {
    if (p.zone === 'box' && !/^(relay|psu)\./.test(id)) continue;
    if (/^(rgb)\./.test(id)) { el('text', { x: p.x - 5, y: p.y + 3, class: 'lt pl', 'text-anchor': 'end' }, gL, id.slice(4)); continue; }
    if (/^lcd\./.test(id)) { el('text', { x: p.x - 5, y: p.y + 3, class: 'lt pl', 'text-anchor': 'end' }, gL, id.slice(4)); continue; }
    if (/^relay\./.test(id)) { const right = p.x > X(-95); if (/^relay\.(JGND|JVCC)$/.test(id)) continue; el('text', { x: p.x + (right ? -4 : 4), y: p.y + 3, class: 'lt ep', 'text-anchor': right ? 'end' : 'start' }, gL, id.slice(6).replace('JDVCC', 'JD-VCC')); continue; }
    if (/^psu\./.test(id)) continue;
    el('text', { x: p.x, y: p.y - 6, class: 'lt pl', 'text-anchor': 'middle', transform: `rotate(-60 ${p.x} ${p.y - 6})` }, gL, id.split('.')[1]);
  }
  // tap a part: only its wires
  let focus = null;
  function setFocus(f) {
    focus = f; bar.querySelector('.lyall').hidden = !f;
    items.forEach((g, i) => { const [a, b] = wires[i]; g.classList.toggle('dim', !!focus && !a.startsWith(focus + '.') && !b.startsWith(focus + '.')); });
  }
  const find = k => items.findIndex(x => x.dataset.k === k);
  return {
    highlight(k, on) { const i = find(k); if (i >= 0 && sel !== i) items[i].classList.toggle('hl', on); },
    // from the checklist: open the wire's panel and fly to it
    show(k) {
      const i = find(k); if (i < 0) return;
      const bb = items[i].getBBox(), pad = 60, w = Math.max(bb.width + pad * 2, 380), h = Math.max(bb.height + pad * 2, 300);
      flyTo([bb.x + bb.width / 2 - w / 2, bb.y + bb.height / 2 - h / 2, w, h]); select(i);
      view.scrollIntoView({ block: 'center' });
    },
    setDone(k, d) { const i = find(k); if (i >= 0) items[i].classList.toggle('done', d); if (sel === i) { const cb = sheet.querySelector('input'); if (cb) cb.checked = d; } },
  };
}
