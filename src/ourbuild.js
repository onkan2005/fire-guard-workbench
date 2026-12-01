// "Our build" 3D layout: the team's real control box, wired tidy.
// Same parts, same pins, same wires as the build guide. Only where things sit changes:
//  - two 830-point breadboards with the ESP32 straddling the gap between them (a 38-pin DevKit is too wide
//    for one breadboard: its left pin row goes in BB-A row j, its right pin row in BB-B row a, and the
//    jumpers go in the free holes of the same columns)
//  - BB-A keeps only its top rails (3V3 + and GND −), BB-B only its bottom rails (5V + and GND −)
//  - relay and battery on the left, servo shield in front, LCD + RGB LED board on the open lid
//  - DHT22, MQ-2, flame sensor and the buzzer in the house
import * as THREE from 'three';
import { mat, box, canvasTex, txt, tag } from './helpers.js';

const P = 2.54;
export const BB_TOP = 8.5;                 // breadboard top surface
const BBX = 40;                            // centre column (32) of both boards
export const ESP_Z = 0;                    // the ESP32 sits over the gap between the boards
const ROWS_A = { j: 18.415, i: 15.875, h: 13.335, g: 10.795, f: 8.255, e: 0.635, d: -1.905, c: -4.445, b: -6.985, a: -9.525, tp: -15.875, tn: -18.415 };
const ROWS_B = { a: -18.415, b: -15.875, c: -13.335, d: -10.795, e: -8.255, f: -0.635, g: 1.905, h: 4.445, i: 6.985, j: 9.525, bp: 15.875, bn: 18.415 };
const BB = { A: { z: ESP_Z - 12.7 - 18.415, rows: ROWS_A, rails: [['tp', '3V3', '#f08a24'], ['tn', 'GND', '#2b6fd6']] },
  B: { z: ESP_Z + 12.7 + 18.415, rows: ROWS_B, rails: [['bp', '5V', '#e5392f'], ['bn', 'GND', '#2b6fd6']] } };
export const colX = c => BBX + (c - 32) * P;
export const hole = (b, c, r) => new THREE.Vector3(colX(c), BB_TOP + 0.4, BB[b].z + BB[b].rows[r]);

// where each part goes (world mm). Parts not listed keep their Assembled / bench pose.
export const OUR_POSE = {
  esp: { pos: [BBX, BB_TOP + 0.5, ESP_Z], rot: [0, -Math.PI / 2, 0], where: 'straddling the two breadboards' },
  relay: { pos: [-95, 0, -40], rot: [0, 0, 0], where: 'control box, back left' },
  psu: { pos: [-95, 0, 38], rot: [0, Math.PI, 0], where: 'control box, left' },
  pcas: { pos: [62, 0, 98], rot: [0, 0, 0], where: 'control box, front' },
  // mounted under the lid: LED tips and the LCD screen show through holes on top, pins face down into the box
  rgb: { pos: [-40, 31.5, 34], rot: [0, Math.PI / 2, 0], where: 'under the lid, LEDs through its holes' },
  lcd: { pos: [70, 34.5, 70], rot: [0, 0, 0], where: 'under the lid, screen in its window' },
  buzz: { pos: [70, 6.5, -318], rot: [0, 0, 0], where: 'on the house floor, with the sensors' },
};
// which harness a part's wires leave the box through in this layout
export const OUR_ZONE = { buzz: 'house', lcd: 'lid', rgb: 'lid' };
// parts hanging under the lid: their pins point down into the box, so the jumpers plug in from below
export const OUR_FLIP = ['rgb', 'lcd'];
export const LID_Y = 42; // underside of the closed lid (= top of the box walls)
// The lid swings on a hinge along the box's front edge (top of the front wall). Open = flipped over and lying
// on the table in front of the box, inside facing up, like the photo. lidMatrix(a) moves anything fixed to the lid.
export const HINGE = new THREE.Vector3(0, LID_Y + 3, 136);
export function lidMatrix(a) {
  const t = Math.min(1, Math.max(0, (a / Math.PI - 0.6) / 0.4)), drop = -(LID_Y + 3) * t * t * (3 - 2 * t); // lowered onto the table as it flips over
  return new THREE.Matrix4().makeTranslation(HINGE.x, HINGE.y + drop, HINGE.z).multiply(new THREE.Matrix4().makeRotationX(a)).multiply(new THREE.Matrix4().makeTranslation(-HINGE.x, -HINGE.y, -HINGE.z));
}
const LED_X = [-64, -52, -41, -30, -16], LED_Z = 34, LED_NAMES = ['Sprinkler pump', 'Refill pump', 'Tank level', 'Fire class', 'FUME'];

// ESP32 pins: ESP_LEFT (3V3 … 5V) in BB-A row j, ESP_RIGHT (GND … CLK) in BB-B row a, both columns 41 → 23.
// The jumper goes in the same column, a few holes out: BB-A row g, BB-B row c.
const ESP_LEFT = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', 'GND1', '13', 'SD2', 'SD3', 'CMD', '5V'];
const ESP_RIGHT = ['GND2', '23', '22', 'TX', 'RX', '21', 'GND3', '19', '18', '5', '17', '16', '4', '0', '2', '15', 'SD1', 'SD0', 'CLK'];

// every relocated pin: breadboard holes for the rail strips and the ESP32
export function ourPinTargets() {
  const t = {}, put = (id, b, c, r) => { t[id] = { pos: hole(b, c, r), where: `${b === 'A' ? 'BB-A' : 'BB-B'} col ${c} ${r.length > 1 ? (r.endsWith('p') ? '+ rail' : '− rail') : 'row ' + r}` }; };
  ESP_LEFT.forEach((n, i) => put('esp.' + n, 'A', 41 - i, 'g'));
  ESP_RIGHT.forEach((n, i) => put('esp.' + n, 'B', 41 - i, 'c'));
  // BB-A top + rail: 3.3 V
  put('rail.3V3_0', 'A', 41, 'tp'); put('rail.3V3_1', 'A', 6, 'tp'); put('rail.3V3_2', 'A', 8, 'tp');
  for (let k = 3; k < 12; k++) put('rail.3V3_' + k, 'A', 12 + k, 'tp');
  // BB-A top − rail: GND for the ESP32, the house, the relay, the battery link and the dividers
  const gA = { 0: 28, 1: 7, 2: 9, 4: 10, 9: 11, 6: 2, 10: 4, 3: 50, 12: 62, 13: 15, 14: 16, 15: 17 };
  for (const [k, c] of Object.entries(gA)) put('rail.GND_' + k, 'A', c, 'tn');
  // BB-B bottom + rail: 5 V; bottom − rail: GND for the tank sensor, shield and lid
  const vB = { 0: 20, 1: 3, 2: 2, 3: 55, 4: 37, 5: 45, 6: 6, 7: 46, 8: 47, 9: 48, 10: 49, 11: 50 };
  for (const [k, c] of Object.entries(vB)) put('rail.5V_' + k, 'B', c, 'bp');
  const gB = { 5: 7, 7: 56, 8: 39, 11: 57 };
  for (const [k, c] of Object.entries(gB)) put('rail.GND_' + k, 'B', c, 'bn');
  // battery rows on BB-A column 2: 6V+ in the top half (a–e), 6V− in the bottom half (f–j)
  ['a', 'b', 'c', 'd', 'e'].forEach((r, k) => put('rail.BATP_' + [1, 2, 0, 3, 4][k], 'A', 2, r));
  ['f', 'g', 'h', 'i', 'j'].forEach((r, k) => put('rail.BATN_' + [3, 0, 1, 2, 4][k], 'A', 2, r));
  // the dividers are bare resistors in BB-A's top half (see DIVIDERS): each jumper goes in row a of its column
  for (const d of DIVIDERS) for (const [pin, c] of Object.entries(d.pins)) put(d.part + '.' + pin, 'A', c, 'a');
  return t;
}

// Bare resistors pushed into BB-A (top half, rows a–e are one strip per column), no divider boards:
//  MQ-2:  AO → col 44 ─10k─ col 47 (OUT → GPIO34) ─20k─ col 50 (→ GND rail)
//  echo:  ECHO → col 53 ─1k─ col 56 (OUT → GPIO35) ─1k─ col 59 ─1k─ col 62 (→ GND rail)
const K1 = ['#8a4a1c', '#111', '#e5392f', '#c9a227'], K10 = ['#8a4a1c', '#111', '#f08a24', '#c9a227'], K20 = ['#e5392f', '#111', '#f08a24', '#c9a227'];
export const DIVIDERS = [
  { part: 'div', pins: { IN: 44, OUT: 47, GND: 50 }, res: [[44, 47, 'c', K10], [47, 50, 'd', K20]], label: 'MQ-2 divider 10k + 20k' },
  { part: 'div2', pins: { IN: 53, OUT: 56, GND: 62 }, res: [[53, 56, 'c', K1], [56, 59, 'd', K1], [59, 62, 'e', K1]], label: 'echo divider 1k + 1k + 1k' },
];
export const OUR_HIDE = ['rail', 'div', 'div2']; // replaced by the breadboards and bare resistors in this layout
function resistor(g, c0, c1, r, bands) {
  const a = hole('A', c0, r), b = hole('A', c1, r), y = BB_TOP + 2.6, len = b.x - a.x;
  const legM = mat('#c4c8cf', { metalness: 0.85, roughness: 0.3 });
  for (const x of [a.x, b.x]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.6, 6), legM); leg.position.set(x, BB_TOP + 1.3, a.z); g.add(leg); }
  const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, len, 6), legM); lead.rotation.z = Math.PI / 2; lead.position.set((a.x + b.x) / 2, y, a.z); g.add(lead);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, Math.min(5.6, len - 1.6), 14), mat('#d8c49a')); body.rotation.z = Math.PI / 2; body.position.set((a.x + b.x) / 2, y, a.z); body.castShadow = true; g.add(body);
  bands.forEach((c, i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.5, 14), mat(c)); m.rotation.z = Math.PI / 2; m.position.set((a.x + b.x) / 2 - 2 + i * 1.2, y, a.z); g.add(m); });
}

// ---------- decor: breadboards, control box, lid ----------
function breadboard(g, id) {
  const B = BB[id], D = 43.83, L = 165.1;
  const body = box(g, L, BB_TOP, D, mat('#f1f0ea', { roughness: 0.7 }), BBX, 0, B.z); body.receiveShadow = true;
  const tex = canvasTex(L, D, c => {
    c.fillStyle = '#f1f0ea'; c.fillRect(-L / 2, -D / 2, L, D);
    c.fillStyle = '#dcdad0'; c.fillRect(-L / 2, (id === 'A' ? 4.45 : -4.45) - 1.4, L, 2.8); // centre channel
    for (const [r, , col] of B.rails) { const z = B.rows[r]; c.fillStyle = col; c.fillRect(-L / 2 + 3, z + (r.endsWith('p') ? -1.9 : 1.6), L - 6, 0.35); }
    c.fillStyle = '#5b5a55';
    for (const r of Object.keys(B.rows)) for (let k = 1; k <= 63; k++) { if (r.length > 1 && (k % 6 === 0)) continue; c.fillRect((k - 32) * P - 0.6, B.rows[r] - 0.6, 1.2, 1.2); }
    c.fillStyle = '#9a978b';
    for (const k of [1, 10, 20, 30, 40, 50, 60]) txt(c, String(k), (k - 32) * P, (id === 'A' ? B.rows.j + 2.2 : B.rows.a - 2.2), 1.4, '#9a978b');
    for (const [r, n, col] of B.rails) txt(c, n, -L / 2 + 2.4, B.rows[r], 1.5, col, 'left', 800);
    for (const r of ['a', 'e', 'f', 'j']) txt(c, r, L / 2 - 1.6, B.rows[r], 1.3, '#9a978b');
  }, 8);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(L, D), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }));
  top.rotation.x = -Math.PI / 2; top.position.set(BBX, BB_TOP + 0.02, B.z); top.receiveShadow = true; g.add(top);
  const t = tag(id === 'A' ? 'BB-A · 3V3 / GND rails · battery rows · dividers' : 'BB-B · 5V / GND rails', 5, '#1b2228', 'rgba(241,240,234,.95)', '#9a978b');
  t.position.set(BBX + 95, 14, B.z); g.add(t);
}
export function buildOurDecor(scene) {
  let g = new THREE.Group(); g.visible = false; scene.add(g);
  breadboard(g, 'A'); breadboard(g, 'B');
  for (const d of DIVIDERS) {
    for (const [c0, c1, r, bands] of d.res) resistor(g, c0, c1, r, bands);
    const t = tag(d.label, 3.4, '#1b2228', 'rgba(241,240,234,.95)', '#9a978b'); t.position.set((colX(d.res[0][0]) + colX(d.res[d.res.length - 1][1])) / 2, 17, hole('A', 1, 'e').z + 3); g.add(t);
  }
  // clear plastic food container (the control box)
  const E = { minX: -132, maxX: 136, minZ: -66, maxZ: 136, h: 42 };
  const w = E.maxX - E.minX, d = E.maxZ - E.minZ, cx = (E.minX + E.maxX) / 2, cz = (E.minZ + E.maxZ) / 2;
  const clear = new THREE.MeshStandardMaterial({ color: '#dfe7ee', transparent: true, opacity: 0.18, roughness: 0.15, depthWrite: false, side: THREE.DoubleSide });
  const floor = box(g, w, 1, d, new THREE.MeshStandardMaterial({ color: '#c9d2da', transparent: true, opacity: 0.35, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2 }), cx, 0.3, cz);
  floor.receiveShadow = true;
  for (const [ww, dd, x, z] of [[w, 2, cx, E.minZ], [w, 2, cx, E.maxZ], [2, d, E.minX, cz], [2, d, E.maxX, cz]]) { const m = box(g, ww, E.h, dd, clear, x, 0, z); m.renderOrder = 2; m.castShadow = false; }
  const rim = mat('#b8c3cc', { roughness: 0.4 });
  for (const [ww, dd, x, z] of [[w + 2, 2.5, cx, E.minZ], [w + 2, 2.5, cx, E.maxZ], [2.5, d, E.minX, cz], [2.5, d, E.maxX, cz]]) box(g, ww, 1.6, dd, rim, x, E.h, z);
  // the closed lid: dark grey and see-through here so the wiring stays visible. The LCD screen sits in a window,
  // the 5 RGB LEDs poke through holes, each with its tape label, like the real lid.
  const lidM = new THREE.MeshStandardMaterial({ color: '#2e343a', roughness: 0.55, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const W0 = { x0: 32, x1: 114, z0: 56, z1: 84 }, LY = LID_Y, box0 = g;
  const lidG = new THREE.Group(); lidG.matrixAutoUpdate = false; g.add(lidG); g = lidG; // everything below, up to the label, is part of the lid
  for (const [x0, x1, z0, z1] of [[E.minX, E.maxX, E.minZ, W0.z0], [E.minX, E.maxX, W0.z1, E.maxZ], [E.minX, W0.x0, W0.z0, W0.z1], [W0.x1, E.maxX, W0.z0, W0.z1]]) {
    const m = box(g, x1 - x0, 3, z1 - z0, lidM, (x0 + x1) / 2, LY, (z0 + z1) / 2); m.castShadow = false; m.renderOrder = 3;
  }
  const edge = mat('#22272c', { roughness: 0.5 });
  for (const [ww, dd, x, z] of [[w + 4, 3, cx, E.minZ], [w + 4, 3, cx, E.maxZ], [3, d, E.minX, cz], [3, d, E.maxX, cz]]) box(g, ww, 5, dd, edge, x, LY - 1, z);
  for (const [ww, dd, x, z] of [[W0.x1 - W0.x0 + 4, 2, (W0.x0 + W0.x1) / 2, W0.z0], [W0.x1 - W0.x0 + 4, 2, (W0.x0 + W0.x1) / 2, W0.z1], [2, W0.z1 - W0.z0, W0.x0, (W0.z0 + W0.z1) / 2], [2, W0.z1 - W0.z0, W0.x1, (W0.z0 + W0.z1) / 2]]) box(g, ww, 3.4, dd, edge, x, LY, z);
  LED_X.forEach((x, i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.7, 8, 20), edge); ring.rotation.x = Math.PI / 2; ring.position.set(x, LY + 3.1, LED_Z); g.add(ring);
    const lab = canvasTex(10, 22, c => { c.fillStyle = '#ece9df'; c.fillRect(-5, -11, 10, 22); c.save(); c.rotate(-Math.PI / 2); txt(c, LED_NAMES[i], 0, 0, 2.3, '#1b2228', 'center', 700); c.restore(); }, 16);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 22), new THREE.MeshBasicMaterial({ map: lab })); m.rotation.x = -Math.PI / 2; m.position.set(x, LY + 3.15, LED_Z + 17); g.add(m);
  });
  const lt = tag('LID: LCD + 5 RGB LEDs', 5, '#ffffff', 'rgba(15,20,25,.85)', '#9aa3ab'); lt.position.set(cx, LY + 16, E.maxZ - 30); g.add(lt);
  g = box0;
  const hinge = mat('#2a2f35'); for (const x of [-90, 90]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 18, 12), hinge); hg.rotation.z = Math.PI / 2; hg.position.copy(HINGE).setX(x); g.add(hg); }
  const bt = tag('CONTROL BOX', 6, '#ffd36b', 'rgba(15,20,25,.85)', '#ffd36b'); bt.position.set(cx, E.h + 14, E.minZ); g.add(bt);
  // GND bridge: BB-A top − rail ↔ BB-B bottom − rail, round the right end of the boards (part of the rail strip, always there)
  const a = hole('A', 63, 'tn'), b = hole('B', 63, 'bn');
  const path = new THREE.CatmullRomCurve3([a.clone().setY(BB_TOP + 1), a.clone().setY(BB_TOP + 6), new THREE.Vector3(a.x + 6, BB_TOP + 6, a.z), new THREE.Vector3(a.x + 6, BB_TOP + 6, b.z), b.clone().setY(BB_TOP + 6), b.clone().setY(BB_TOP + 1)], false, 'catmullrom', 0.1);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 60, 0.85, 8), mat('#2b6fd6')));
  const gt = tag('GND bridge BB-A ↔ BB-B', 3.6, '#ffffff', 'rgba(15,20,25,.8)', '#2b6fd6'); gt.position.set(a.x + 14, 20, ESP_Z); g.add(gt);
  // where the house / tank / pump cables leave the box: a hole in the back wall
  const gland = new THREE.Vector3(-60, E.h + 2, E.minZ);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 1.6, 10, 24), mat('#15181b')); ring.position.set(gland.x, E.h - 7, E.minZ); g.add(ring);
  const setLid = a => { lidG.matrix.copy(lidMatrix(a)); lidG.matrixWorldNeedsUpdate = true; };
  return { group: g, ...E, gland, setLid };
}
