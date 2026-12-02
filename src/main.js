import * as THREE from 'three';
import { createScene } from './scene.js';
import { quality } from './quality.js';
import { createAssistant } from './assistant.js';
import { PARTS, createPart, espPinInfo, EXTRA_BUY, LED_GROUPS, LED_SPEC } from './parts.js';
import { WireLayer } from './wires.js';
import { createInspector, groupForPin } from './inspect.js';
import { Hardware } from './hardware.js';
import { World, TANK_LITRES } from './world.js';
import { Runtime, nvs } from './runtime.js';
import { GUIDE, autoColor, OPTIONS, DEFAULT_OPTIONS, inBuild, guideFor, optionKeys } from './guide.js';
import { createEditor } from './editor.js';
import { DEFAULT_SKETCH, buildSketch, isOldDefault } from './firmware.js';
import { createShop } from './shop.js';
import { createCalibration } from './calibrate.js';
import { createTestPage } from './testpage.js';
import { createCriteriaPage } from './criteria.js';
import { createLayoutPage } from './layout.js';
import { OUR_POSE, OUR_ZONE, OUR_HIDE, OUR_FLIP, ourPinTargets, buildOurDecor, lidMatrix } from './ourbuild.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'fireguard-workbench-v1';

// ---------- state ----------
const S = createScene($('view'));
const world = new World();
const hw = new Hardware(world);
const parts = new Map(), pinMap = new Map(), hitMeshes = [], bodyMeshes = [];
for (const def of PARTS) {
  const p = createPart(def); S.scene.add(p.group); parts.set(def.id, p);
  for (const [id, pin] of p.pins) { pinMap.set(id, pin); hitMeshes.push(pin.hit); }
  bodyMeshes.push(...p.bodies);
}
const wires = new WireLayer(S.scene, id => pinMap.get(id));
let lastO = null;
const insp = createInspector({ S, hw, parts, wires, pinName: id => hw.label[id] || id, getOutputs: () => lastO || hw.evaluate() });
let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { }
// Save format 2 = single-LED panel layout. Older saves used the WS2812 stick: their board positions
// overlap the new panel and their sketch drives LEDs that no longer exist, so upgrade them.
const SAVE_V = 4, migrated = []; // v3: bigger LED panel with per-LED lanes; v4: HC-SR04 replaces the water level sensor
if (saved.code !== undefined && saved.v !== SAVE_V) {
  if (saved.pos) { delete saved.pos; migrated.push('board positions were reset to the new layout'); }
  if (/WL_POWER_PIN|analogRead\(WL_PIN/.test(saved.code || '') && !/pulseIn/.test(saved.code || '')) { saved.oldCode = saved.code; saved.code = DEFAULT_SKETCH; migrated.push('your sketch was switched to the HC-SR04 tank firmware (the old one is kept in the browser console as __fg.oldSketch)'); }
  else if (/Adafruit_NeoPixel/.test(saved.code || '') && !/shiftOut/.test(saved.code || '')) { saved.oldCode = saved.code; saved.code = DEFAULT_SKETCH; migrated.push('your sketch was switched to the new 74HC595 LED firmware (the old one is kept in the browser console as __fg.oldSketch)'); }
}
for (const [id, pos] of Object.entries(saved.pos || {})) { const p = parts.get(id); if (p && !p.def.fixed) { p.group.position.x = pos[0]; p.group.position.z = pos[1]; p.group.rotation.y = pos[2] || 0; } }
// every part remembers its bench spot separately, so "Assembled" can move it away and bring it back
for (const p of parts.values()) p.bench = { x: p.group.position.x, z: p.group.position.z, ry: p.group.rotation.y };
let layout = ['assembled', 'ours'].includes(saved.layout) ? saved.layout : 'bench';
// ---------- build options (LED type, tank level sensor) ----------
// The build is fixed (5 RGB LEDs + PCA9685 servo shield + HC-SR04). A project saved with another build is moved onto it:
// wires to parts that are no longer in the build are dropped below, and "Wire everything" adds the missing ones.
let options = { ...DEFAULT_OPTIONS };
if (saved.options && Object.entries(DEFAULT_OPTIONS).some(([k, v]) => saved.options[k] !== undefined && saved.options[k] !== v))
  migrated.push('the build is now fixed to 5 RGB LEDs + PCA9685 servo shield + HC-SR04, so wires to the other parts were removed (Wire everything adds the missing ones)');
const isActive = p => inBuild(p.def.option, options);
const G = () => guideFor(options); // guide steps for the current build
function applyOptions() {
  hitMeshes.length = 0; bodyMeshes.length = 0; // only parts in the current build can be clicked
  for (const p of parts.values()) { const on = isActive(p); p.group.visible = on; if (on) { for (const pin of p.pins.values()) hitMeshes.push(pin.hit); bodyMeshes.push(...p.bodies); } }
  hw.active = new Set([...parts.values()].filter(isActive).map(p => p.id));
  S.dio.setLevelOption(options.level);
}
applyOptions();
S.scene.updateMatrixWorld(true);
let wid = 0;
function save() {
  try {
    const pos = {}; for (const [id, p] of parts) pos[id] = [p.bench.x, p.bench.z, p.bench.ry];
    localStorage.setItem(KEY, JSON.stringify({ v: SAVE_V, wires: hw.wires.map(({ a, b, color }) => ({ a, b, color })), code: editor.value, pos, layout, options }));
  } catch { }
}

// ---------- Bench layout / Assembled ----------
const mounted = p => layout !== 'bench'; // in Assembled / Control box everything is installed (sensors in the house, the rest in the box)
function poseFor(p, mode) {
  if (mode === 'ours' && OUR_POSE[p.id]) { const a = OUR_POSE[p.id]; return { pos: new THREE.Vector3(...a.pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.rot)) }; }
  if (mode !== 'bench' && p.def.assembled) { const a = p.def.assembled; return { pos: new THREE.Vector3(...a.pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.rot)) }; }
  return { pos: new THREE.Vector3(p.bench.x, (p.def.mount && p.def.mount.y) || 0, p.bench.z), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.bench.ry, 0)) };
}
let layoutAnim = null;
function setLayout(mode, animate = true) {
  layout = mode;
  document.querySelectorAll('[data-layout]').forEach(b => { b.classList.toggle('on', b.dataset.layout === mode); b.setAttribute('aria-pressed', b.dataset.layout === mode); });
  wires.router = benchRouter; if (encl) encl.group.visible = false; S.dio.setAssembled(false); if (ties) ties.visible = false;
  $('lidBtn').hidden = mode !== 'ours';
  placeOurPins(false); wires.refreshAll();
  const items = [...parts.values()].filter(p => !p.def.fixed && (p.def.assembled || OUR_POSE[p.id])).map(p => ({ p, from: { pos: p.group.position.clone(), quat: p.group.quaternion.clone() }, to: poseFor(p, mode) }));
  if (!animate) { items.forEach(({ p, to }) => { p.group.position.copy(to.pos); p.group.quaternion.copy(to.quat); p.group.updateMatrixWorld(true); }); finishLayout(); }
  else layoutAnim = { t: 0, items };
  save();
}
// once everything has landed: lay out the cable loom (and the box + harnesses when assembled), then re-route every wire
function finishLayout() {
  const ids = [...parts.values()].filter(p => isActive(p) && !p.def.fixed && (layout === 'bench' || zoneOf(p.id + '.') === 'box')).map(p => p.id);
  computeTrunk(ids);
  if (layout === 'assembled') { buildEnclosure(); wires.router = assembledRouter; }
  else if (layout === 'ours') { placeOurPins(true); wires.router = oursRouter; applyLid(lidA); }
  else wires.router = benchRouter;
  S.dio.setAssembled(layout !== 'bench'); // drip shields + the flame sensor's shelf
  buildTies(); if (layout === 'ours') ties.visible = false; wires.refreshAll();
}

// ---------- Control box layout: the team's real box (two breadboards, ESP32 across the gap, LCD + LEDs on the lid) ----------
// The connections never change: the rail strips and the ESP32 pins just get their real breadboard holes.
let ours = null, ourTargets = null;
const noRay = () => { };
function placeOurPins(on) {
  if (!ours) { ours = buildOurDecor(S.scene); ourTargets = ourPinTargets(); }
  ours.group.visible = on;
  for (const p of parts.values()) p.group.updateMatrixWorld(true);
  for (const [id, pin] of pinMap) {
    const a = pin.anchor;
    if (!a.userData.home) a.userData.home = a.position.clone();
    a.position.copy(a.userData.home);
    if (a.userData.homeRx === undefined) a.userData.homeRx = a.rotation.x;
    a.rotation.x = a.userData.homeRx;
    const t = on && ourTargets[id];
    if (t) a.position.copy(a.parent.worldToLocal(t.pos.clone()));
    // parts under the lid: the pin points down, so the jumper plugs in from inside the box
    if (on && OUR_FLIP.includes(pin.part)) { a.rotation.x = Math.PI; a.position.y = 0.6; }
  }
  // the LCD lies flat in the lid (no tilt, no desk stand)
  const lcd = parts.get('lcd');
  lcd.inner.rotation.x = on ? 0 : lcd.def.tilt || 0; lcd.inner.position.y = on ? 0 : lcd.def.tilt ? 14 : 0;
  for (const m of lcd.group.children) if (m.isMesh) m.visible = !on;
  // the simplified rail board is replaced by the two breadboards: hide it (and don't let it catch clicks)
  for (const hid of OUR_HIDE) parts.get(hid).group.traverse(m => { if (m.isMesh && !m.userData.pin) { m.visible = !on; m.raycast = on ? noRay : THREE.Mesh.prototype.raycast; } });
  for (const p of parts.values()) p.group.updateMatrixWorld(true);
}
// ---------- the lid: hinged at the box's front edge; the LCD and the LED board are fixed to it ----------
let lidA = 0, lidTo = 0, lidRaf = 0;
const LID_PARTS = ['rgb', 'lcd'];
function applyLid(a) {
  lidA = a;
  if (!ours || layout !== 'ours') return;
  ours.setLid(a);
  const L = lidMatrix(a), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const id of LID_PARTS) {
    const pose = OUR_POSE[id], p = parts.get(id);
    m.compose(new THREE.Vector3(...pose.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.rot)), new THREE.Vector3(1, 1, 1)).premultiply(L);
    m.decompose(p.group.position, q, s); p.group.quaternion.copy(q); p.group.updateMatrixWorld(true);
    wires.refreshPart(id);
  }
}
function setLidOpen(open, animate = true) {
  lidTo = open ? Math.PI : 0;
  const b = $('lidBtn'); b.textContent = open ? 'Close lid' : 'Open lid'; b.setAttribute('aria-pressed', open); b.classList.toggle('on', open);
  cancelAnimationFrame(lidRaf);
  if (!animate || layout !== 'ours') { applyLid(lidTo); return; }
  let last = performance.now();
  const step = now => { const d = Math.min(0.5, (now - last) / 1000); last = now; const dir = Math.sign(lidTo - lidA), n = lidA + dir * d * Math.PI / 0.9; applyLid(dir > 0 ? Math.min(lidTo, n) : Math.max(lidTo, n)); if (lidA !== lidTo) lidRaf = requestAnimationFrame(step); };
  lidRaf = requestAnimationFrame(step);
}
$('lidBtn').onclick = () => setLidOpen(lidTo === 0);
// Tidy right-angle runs: up out of the hole, across at one height, down into the other hole.
// Breadboard jumpers stay low; wires to the relay, battery or shield clear them; lid wires clear the box wall.
function oursRouter(w, a, b, seed) {
  const za = zoneOf(w.a), zb = zoneOf(w.b), off = ((seed % 5) - 2) * 1.3;
  const remote = z => z !== 'box' && z !== 'lid';
  if (remote(za) || remote(zb)) {
    if (remote(za) && remote(zb)) return null;
    const first = remote(za), boxE = first ? b : a, remE = first ? a : b, zone = first ? za : zb;
    const o = V3(((seed % 5) - 2) * 1.2, ((Math.floor(seed / 5) % 3) - 1) * 1.2, ((seed % 3) - 1) * 0.8);
    const b1 = lift(boxE, 4), Y = 30 + (seed % 6) * 1.3, G = ours.gland, zb2 = ours.minZ + 10 + (seed % 4) * 1.5;
    const pts = [boxE.start.clone(), b1, V3(b1.x, Y, b1.z), V3(b1.x, Y, zb2), V3(G.x + o.x, Y, zb2),
      ...harnessPath(zone, ours).map(p => p.clone().add(o)), lift(remE, 10), remE.start.clone()];
    return first ? pts.reverse() : pts;
  }
  const pa = w.a.split('.')[0], pb = w.b.split('.')[0];
  const lid = za === 'lid' || zb === 'lid', tall = [pa, pb].some(x => ['relay', 'psu', 'pcas'].includes(x));
  if (lid) {
    // up from the box pin, across just under the lid, then up into the pin that hangs from the lid
    const first = za === 'lid', L = first ? a : b, O = first ? b : a, o1 = lift(O, 3);
    if (L.up.y > -0.3) { // lid open (or opening): up and over the front wall, then down onto the pin
      const l1 = lift(L, 4), H2 = Math.max(54, o1.y + 3, l1.y + 3) + (seed % 6) * 1.3, xo2 = l1.x + off * 0.6;
      const pts = [O.start, o1, V3(o1.x, H2, o1.z), V3(xo2, H2, o1.z), V3(xo2, H2, l1.z), V3(l1.x, H2, l1.z), l1, L.start];
      return first ? pts.reverse() : pts;
    }
    const Hl = Math.max(o1.y + 2, L.start.y - 3 - (seed % 5) * 1.3), xo = L.start.x + off * 0.6;
    const pts = [O.start, o1, V3(o1.x, Hl, o1.z), V3(xo, Hl, o1.z), V3(xo, Hl, L.start.z), V3(L.start.x, Hl, L.start.z), L.start];
    return first ? pts.reverse() : pts;
  }
  const a1 = lift(a, 3), b1 = lift(b, 3);
  const H = Math.max(lid ? 50 : tall ? 27 : 17, a1.y + 3, b1.y + 3) + (seed % 5) * 1.2;
  if (Math.abs(a1.x - b1.x) < 0.5 || Math.abs(a1.z - b1.z) < 0.5) return [a.start, a1, V3(a1.x, H, a1.z), V3(b1.x, H, b1.z), b1, b.start];
  // lid wires: across (x) inside the box first, then straight out over the front wall
  if (lid) return [a.start, a1, V3(a1.x, H, a1.z), V3(b1.x + off, H, a1.z), V3(b1.x + off, H, b1.z), b1, b.start];
  return [a.start, a1, V3(a1.x, H, a1.z), V3(a1.x, H, b1.z), V3(b1.x, H, b1.z), b1, b.start];
}

// ---------- tidy wire routing ----------
// Every wire rises straight up from its pin to its own overhead lane, runs at right angles into one shared
// trunk line (the cable loom, held by cable ties), and drops straight down at the other end.
let trunk = { z: 0, x0: -100, x1: 200 }, ties = null;
const laneY = seed => 46 + (seed % 7) * 1.6, laneZ = seed => ((seed % 5) - 2) * 1.7;
function computeTrunk(ids) {
  const bb = new THREE.Box3(); ids.forEach(id => bb.union(footprint(id)));
  trunk = { z: Math.round((bb.min.z + bb.max.z) / 2), x0: bb.min.x + 10, x1: bb.max.x - 10 };
}
function buildTies() {
  if (ties) { S.scene.remove(ties); ties.traverse(o => o.geometry && o.geometry.dispose()); }
  ties = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: '#15181b', roughness: 0.6 }), geo = new THREE.TorusGeometry(7.5, 0.7, 6, 20);
  for (let x = trunk.x0; x <= trunk.x1; x += 45) { const t = new THREE.Mesh(geo, m); t.position.set(x, 51, trunk.z); t.rotation.y = Math.PI / 2; t.scale.set(1, 0.85, 1); ties.add(t); }
  S.scene.add(ties);
}
const lift = (e, n) => e.start.clone().addScaledVector(e.up, n);
function shortRoute(a, b, seed) {
  const a1 = lift(a, 4), b1 = lift(b, 4), y = Math.max(a1.y, b1.y) + 5 + (seed % 3) * 1.5;
  return [a.start, a1, V3(a1.x, y, a1.z), V3(b1.x, y, a1.z), V3(b1.x, y, b1.z), b1, b.start];
}
function trunkRoute(a, b, seed) {
  const Y = laneY(seed), zt = trunk.z + laneZ(seed), a1 = lift(a, 5), b1 = lift(b, 5);
  const ya = Math.max(Y, a1.y + 4), yb = Math.max(Y, b1.y + 4);
  return [a.start, a1, V3(a1.x, ya, a1.z), V3(a1.x, ya, zt), V3(b1.x, yb, zt), V3(b1.x, yb, b1.z), b1, b.start];
}
function benchRouter(w, a, b, seed) { return a.start.distanceTo(b.start) < 40 ? shortRoute(a, b, seed) : trunkRoute(a, b, seed); }

// ---------- control box + cable harnesses (Assembled layout) ----------
const ZONE = { dht: 'house', mq2: 'house', flame: 'flame', us: 'tank', probe: 'tank', pumpS: 'pumpS', pumpR: 'pumpR' };
const zoneOf = pin => { const id = pin.split('.')[0]; return (layout === 'ours' && OUR_ZONE[id]) || ZONE[id] || 'box'; };
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
let encl = null;
function buildEnclosure() {
  if (encl) { S.scene.remove(encl.group); encl.group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  const bb = new THREE.Box3();
  for (const p of parts.values()) if (isActive(p) && zoneOf(p.id + '.') === 'box') bb.union(footprint(p.id));
  const m = 12, minX = bb.min.x - m, maxX = bb.max.x + m, minZ = bb.min.z - m, maxZ = bb.max.z + m, h = 60; // tall enough to hide the loom
  const w = maxX - minX, d = maxZ - minZ, cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const g = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: '#cfd6dd', transparent: true, opacity: 0.25, roughness: 0.25, depthWrite: false, side: THREE.DoubleSide });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#7f8b96', roughness: 0.5 });
  // floor sits clearly above the mat (top at y = 0.8) and is nudged towards the camera in depth,
  // otherwise the two nearly-coplanar surfaces flicker through each other (z-fighting)
  const floorMat = new THREE.MeshStandardMaterial({ color: '#262c32', roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), floorMat); floor.position.set(cx, 0.3, cz); floor.receiveShadow = true; g.add(floor);
  for (const [ww, dd, x, z] of [[w, 3, cx, minZ], [w, 3, cx, maxZ], [3, d, minX, cz], [3, d, maxX, cz]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, h, dd), wallMat); wall.position.set(x, h / 2, z); wall.renderOrder = 2; g.add(wall);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.6, 1.8, dd + 0.6), rimMat); rim.position.set(x, h, z); rim.castShadow = true; g.add(rim);
  }
  const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 96; const lg = lc.getContext('2d');
  lg.fillStyle = 'rgba(20,26,32,.85)'; lg.fillRect(0, 0, 1024, 96); lg.fillStyle = '#ffd36b'; lg.font = 'bold 54px system-ui, sans-serif'; lg.textAlign = 'center'; lg.textBaseline = 'middle'; lg.fillText('FIRE GUARD CONTROL BOX', 512, 50);
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(120, 11.25), new THREE.MeshBasicMaterial({ map: lt, toneMapped: false })); label.position.set(cx, h / 2, maxZ + 1.7); g.add(label);
  const gland = V3(Math.max(minX + 25, Math.min(maxX - 25, -20)), h + 2, minZ);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 1.6, 10, 24), new THREE.MeshStandardMaterial({ color: '#15181b', roughness: 0.6 })); ring.position.copy(gland).setY(h - 6); g.add(ring);
  encl = { group: g, minX, maxX, minZ, maxZ, h, gland };
  // cable sleeves along each harness, plus the grommet where the house harness goes through the wall
  const sleeveMat = new THREE.MeshStandardMaterial({ color: '#1f2428', transparent: true, opacity: 0.55, roughness: 0.4, depthWrite: false });
  for (const z of ['house', 'flame', 'tank', 'pumpS', 'pumpR']) {
    const path = harnessPath(z);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, false, 'centripetal'), 160, z === 'house' ? 4.4 : 3.4, 10), sleeveMat); tube.renderOrder = 3; g.add(tube);
  }
  const hole = new THREE.Mesh(new THREE.TorusGeometry(5.5, 1.4, 10, 24), ring.material); hole.position.set(27, 24, -340); hole.rotation.y = Math.PI / 2; g.add(hole);
  S.scene.add(g);
}
// shared route of each harness, from the box's back grommet to where it reaches its sensors
function harnessPath(zone, E = encl) {
  const G = E.gland, up = V3(G.x, G.y + 6, G.z - 6), down = V3(G.x, 3, E.minZ - 12);
  if (zone === 'house') return [G, up, down, V3(12, 9.5, -185), V3(12, 9.5, -338), V3(24, 24, -340), V3(36, 24, -342), V3(40, 26, -356)];
  if (zone === 'flame') return [G, up, down, V3(12, 9.5, -185), V3(12, 9.5, -276), V3(-32, 9.5, -276), V3(-32, 30, -298)]; // outside the house, round the shelf's outer end to the sensor by the window
  if (zone === 'tank') return [G, up, down, V3(-24, 9.5, -185), V3(-24, 9.5, -248), V3(-32, 60, -258)];
  const p = parts.get(zone).group.position;
  return [G, up, down, V3(p.x + 6, 3, p.z + 14)];
}
function assembledRouter(w, a, b, seed) {
  const za = zoneOf(w.a), zb = zoneOf(w.b);
  if (za === 'box' && zb === 'box') return benchRouter(w, a, b, seed); // inside the box: through the loom
  if (za !== 'box' && zb !== 'box' || !encl) return null;
  const remoteFirst = za !== 'box', boxE = remoteFirst ? b : a, remE = remoteFirst ? a : b, zone = remoteFirst ? za : zb;
  const off = V3(((seed % 5) - 2) * 1.1, ((Math.floor(seed / 5) % 3) - 1) * 1.1, ((seed % 3) - 1) * 0.6); // keeps the bundle round
  const G = encl.gland, Y = laneY(seed), zt = trunk.z + laneZ(seed), b1 = lift(boxE, 5), yb = Math.max(Y, b1.y + 4);
  // pin → up → loom → along the loom to the grommet column → back wall → grommet → harness → sensor
  const pts = [boxE.start.clone(), b1, V3(b1.x, yb, b1.z), V3(b1.x, yb, zt), V3(G.x + off.x, yb, zt), V3(G.x + off.x, yb, encl.minZ + 8),
    ...harnessPath(zone).map(p => p.clone().add(off)), lift(remE, 10), remE.start.clone()];
  return remoteFirst ? pts.reverse() : pts;
}
function stepLayout(dt) {
  if (!layoutAnim) return;
  layoutAnim.t = Math.min(1, layoutAnim.t + dt / 1.4);
  const e = layoutAnim.t < 0.5 ? 4 * layoutAnim.t ** 3 : 1 - Math.pow(-2 * layoutAnim.t + 2, 3) / 2;
  for (const { p, from, to } of layoutAnim.items) {
    p.group.position.lerpVectors(from.pos, to.pos, e);
    p.group.position.y += Math.sin(Math.PI * e) * 60; // lift up and over while travelling
    p.group.quaternion.slerpQuaternions(from.quat, to.quat, e);
    p.group.updateMatrixWorld(true);
  }
  // wires follow the boards as coarse draft tubes, each rebuilt once per frame (every other frame on Low quality);
  // finishLayout() re-routes them in full detail once everything has landed
  layoutAnim.n = (layoutAnim.n || 0) + 1;
  if (layoutAnim.t < 1 && (quality.tier.name !== 'low' || layoutAnim.n % 2)) wires.refreshParts(layoutAnim.ids || (layoutAnim.ids = layoutAnim.items.map(x => x.p.id)), true);
  if (layoutAnim.t >= 1) { layoutAnim = null; finishLayout(); save(); }
}

// ---------- wires ----------
function addWire(a, b, color, quiet) {
  if (a === b || !pinMap.has(a) || !pinMap.has(b)) return;
  if (hw.wires.some(w => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return;
  const w = { id: 'w' + (++wid), a, b, color: color || autoColor(a, b) };
  hw.wires.push(w); wires.add(w); if (wires.focused) wires.focus(wires.focused);
  if (!quiet) changed();
}
function removeWire(id) { hw.wires = hw.wires.filter(w => w.id !== id); wires.remove(id); selWire(null); changed(); }
function changed() { hw.rebuild(); renderGuide(); renderChecks(); if (typeof renderFaults === 'function' && $('faults').innerHTML) renderFaults(); save(); if (typeof tracedWire !== 'undefined' && tracedWire) traceWire(tracedWire); else if (typeof tracedPin !== 'undefined' && tracedPin) traceNet(tracedPin); }
const pinInBuild = id => { const p = parts.get(id.split('.')[0]); return p && isActive(p); };
// I2C is wired straight to the ESP32 now: LCD SDA/SCL → GPIO21/22 (its own pins), servo shield SDA/SCL → GPIO18/23 (Wire1).
// The breadboard's shared SDA/SCL rows are gone, so replace any old I2C jumpers with the guide's.
{
  const i2c = p => /^(lcd|pcas?).S(DA|CL)$/.test(p) || /^rail.S(DA|CL)_/.test(p);
  const want = guideFor(options).flatMap(st => st.wires).filter(([x, y]) => i2c(x) || i2c(y));
  const has = (x, y) => (saved.wires || []).some(w => (w.a === x && w.b === y) || (w.a === y && w.b === x));
  if ((saved.wires || []).some(w => i2c(w.a) || i2c(w.b)) && !want.every(([x, y]) => has(x, y))) {
    saved.wires = saved.wires.filter(w => !i2c(w.a) && !i2c(w.b));
    saved.wires.push(...want.map(([x, y, color]) => ({ a: x, b: y, color })));
    migrated.push('the LCD now goes straight to its own ESP32 pins (SDA → GPIO21, SCL → GPIO22) and the servo shield to GPIO18/23, so the I2C jumpers were moved off the breadboard rows');
  }
}
// the relay gained its 3-pin JD-VCC header: older saves had no jumper cap, so fit it (as the guide does)
if ((saved.wires || []).some(w => w.a === 'relay.VCC' || w.b === 'relay.VCC') && !(saved.wires || []).some(w => [w.a, w.b].some(p => p.startsWith('relay.J')))) {
  saved.wires.push({ a: 'relay.JDVCC', b: 'relay.JVCC', color: '#f2c230' });
  migrated.push('the relay board now shows its JD-VCC / VCC / GND header; the jumper cap (JD-VCC–VCC) was fitted so the relays still click');
}
// the buzzer used to be a 3-pin module (VCC/SIG/GND); it is now a bare 2-pin buzzer: swap its old jumpers for the new ones
if ((saved.wires || []).some(w => /^buzz\.(VCC|SIG|GND)$/.test(w.a) || /^buzz\.(VCC|SIG|GND)$/.test(w.b))) {
  saved.wires = saved.wires.filter(w => !/^buzz\./.test(w.a) && !/^buzz\./.test(w.b));
  const st = GUIDE.find(x => x.part === 'buzz'); if (st) saved.wires.push(...st.wires.map(([a, b, color]) => ({ a, b, color })));
  migrated.push('the buzzer is now a 2-pin buzzer, so its jumpers were changed to long leg → GPIO19 and short leg → GND');
}
for (const w of saved.wires || []) if (pinInBuild(w.a) && pinInBuild(w.b)) addWire(w.a, w.b, w.color, true);
hw.rebuild();

// ---------- editor + runtime ----------
if (saved.code && isOldDefault(saved.code)) { saved.code = buildSketch(options); migrated.push('your unedited firmware was updated to the latest version (LCD on GPIO21/22, servo shield on Wire1 GPIO18/23)'); }
// a sketch for a build that no longer exists (74HC595 LEDs or wire probes) can't drive these parts: switch it, keep the old one
else if (saved.code && (/shiftOut\(/.test(saved.code) || /PROBE_PIN/.test(saved.code)) && !/Adafruit_PWMServoDriver/.test(saved.code)) { saved.oldCode = saved.code; saved.code = buildSketch(options); migrated.push('your sketch was for the removed 74HC595 / probe build, so it was switched to the RGB + servo shield firmware (the old one is in the browser console as __fg.oldSketch)'); }
// an edited RGB sketch that still drives the servo shield on the LCD's bus: tell the user what to change
else if (saved.code && /Adafruit_PWMServoDriver\(0x40\)/.test(saved.code) && !/Wire1/.test(saved.code)) migrated.push('your edited sketch still has the servo shield on the LCD’s bus: use Adafruit_PWMServoDriver(0x40, Wire1) and add Wire1.begin(18, 23); in setup() (Reset code does it for you)');
// The model tank was resized to the real one (13.3 cm, sensor tip 14.3 cm above the floor, 0 % = 10.7 cm and full = 4.2 cm below it): a tank calibration saved
// in the simulated flash for the old 9.3 cm model no longer fits, so drop it once and use the measured defaults.
{ const fg = nvs.data.fireguard, sim = nvs.data._sim || {};
  if (sim.tankGeom !== '107/42') { if (fg && (fg.tankEmpty !== undefined || fg.tankFull !== undefined)) { delete fg.tankEmpty; delete fg.tankFull; migrated.push('the old model tank’s saved calibration was cleared (the tank now uses your measurements)'); } nvs.data._sim = { ...sim, tankGeom: '107/42' }; nvs.save(); } }
const editor = createEditor($('editor'), saved.code || buildSketch(options), () => { clearTimeout(editor._t); editor._t = setTimeout(save, 400); });
const serialEl = $('serial');
const serialListeners = [];
function serialAdd(text, cls) {
  if (!cls) serialListeners.forEach(f => f(text));
  const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = text; serialEl.appendChild(d);
  while (serialEl.childNodes.length > 800) serialEl.firstChild.remove();
  // scroll once per frame, not once per line: reading scrollHeight forces a layout, which is slow on phones
  if (!serialScrollQ && $('autoscroll').checked) { serialScrollQ = true; requestAnimationFrame(() => { serialScrollQ = false; serialEl.scrollTop = serialEl.scrollHeight; }); }
}
let serialScrollQ = false;
const rt = new Runtime(hw, world, {
  serial: t => serialAdd(t),
  sys: (t, lvl) => serialAdd(t, lvl === 'warn' ? 'warn' : lvl === 'error' ? 'error' : 'sys'),
  onError: e => { editor.markError(e.line); compileMsg(`<span class="e">Runtime error${e.line ? ' on line ' + e.line : ''}: ${esc(e.msg)}</span>`); setStatus(); },
});
const compileMsg = html => { $('compile').innerHTML = html; };

function lint(src) {
  const lines = src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).split('\n').map(l => l.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/\/\/.*$/, '').trim());
  const errs = []; let depth = 0;
  lines.forEach((l, i) => {
    for (const c of l) { if (c === '{') depth++; else if (c === '}') depth--; }
    if (!l || l.startsWith('#')) return;
    if (/[;{},(\[+\-*/%&|=<>?:!^~]$/.test(l) || /^(if|else|for|while|switch|do)\b/.test(l) && /\)$|else$|do$/.test(l) || /\belse$/.test(l)) return;
    let j = i + 1; while (j < lines.length && !lines[j]) j++;
    const nx = lines[j] || '';
    if (/^[{.?:+\-*/%&|=<>)\]]/.test(nx) || nx.startsWith('<<')) return;
    errs.push({ line: i + 1, msg: `expected ';' at end of line ${i + 1}` });
  });
  if (depth > 0) errs.push({ line: lines.length, msg: `expected '}' at end of input (${depth} unclosed)` });
  if (depth < 0) errs.push({ line: null, msg: "extra '}' without a matching '{'" });
  return errs;
}

async function run() {
  save(); $('serial').innerHTML = '';
  const code = editor.value, errs = lint(code);
  serialAdd('Compiling sketch for ESP32 Dev Module…', 'sys');
  if (errs.length) {
    editor.markError(errs[0].line);
    compileMsg(errs.map(e => `<span class="e">fire_guard.ino${e.line ? ':' + e.line : ''}: error: ${esc(e.msg)}</span>`).join('\n') + '\n<span class="e">Compilation failed.</span>');
    serialAdd('Compilation failed.', 'error'); tab('right', 'code'); setStatus(); return;
  }
  editor.markError(null);
  LOG.length = 0; $('logBody').innerHTML = ''; lastLogVt = -1e9; lastSig = ''; logChartDirty = true;
  const r = await rt.start(code);
  if (/Adafruit_NeoPixel/.test(code) && !/shiftOut/.test(code)) r.warnings.unshift('This sketch drives a WS2812 LED stick, but the build now uses 17 single LEDs on 74HC595 shift registers, so no LED will light. Click "Restore default" for the shiftOut() firmware.');
  const warn = r.warnings.map(w => `<span class="w">warning: ${esc(w)}</span>`).join('\n');
  if (r.error) {
    compileMsg(`<span class="e">error: ${esc(r.error)}</span>${warn ? '\n' + warn : ''}\n<span class="e">Compilation failed.</span>`);
    serialAdd('Compilation failed.', 'error');
  } else if (rt.state !== 'error') {
    compileMsg(`<span class="o">Compiled and uploaded. Libraries: ${esc(r.includes.join(', ') || 'none')}.</span>${warn ? '\n' + warn : ''}`);
  }
  setStatus();
}
function setStatus() {
  const el = $('status'), cls = 'pill ' + (rt.state === 'running' ? 'running' : rt.state === 'error' ? 'error' : '');
  const txt = rt.state === 'running' ? 'Running ' + clock(rt.vt) : rt.state === 'error' ? 'Crashed' : 'Stopped';
  if (el.className !== cls) el.className = cls; if (el.textContent !== txt) el.textContent = txt; // untouched DOM = no style/layout work
  const ms = $('mStatus'); if (ms.className !== cls + ' mstatus') ms.className = cls + ' mstatus'; if (ms.textContent !== txt) ms.textContent = txt; // the phone's copy on the 3D view
}
const clock = ms => { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
$('run').onclick = run;
$('stop').onclick = () => { rt.stop(); hw.resetMCU(); serialAdd('Sketch stopped.', 'sys'); setStatus(); };
$('resetCode').onclick = () => { if (confirm('Replace your sketch with the default Fire Guard firmware for this build?')) { editor.value = buildSketch(options); save(); } };
$('dlIno').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([editor.value], { type: 'text/plain' })); a.download = 'fire_guard.ino'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
$('clrSerial').onclick = () => { serialEl.innerHTML = ''; };
// type into the simulated ESP32's Serial input (starts the sketch first if it isn't running)
async function serialSend(text) {
  text = String(text).trim(); if (!text) return;
  if (rt.state !== 'running') {
    let ready = false; const f = l => { if (/^Calibration:|Fire Guard ready/.test(l)) ready = true; }; serialListeners.push(f);
    await run(); const t0 = performance.now();
    while (!ready && rt.state === 'running' && performance.now() - t0 < 8000) await new Promise(r => setTimeout(r, 50));
    serialListeners.splice(serialListeners.indexOf(f), 1);
    if (rt.state !== 'running') return;
  }
  serialAdd('> ' + text, 'sys'); rt.serialIn = (rt.serialIn || '') + text + '\n';
}
$('serialForm').onsubmit = e => { e.preventDefault(); serialSend($('serialIn').value); $('serialIn').value = ''; };
let speed = 1; $('speed').onchange = e => { speed = +e.target.value; };
// render quality (Auto / High / Low): Low is for old phones. Antialiasing only changes after a reload.
$('quality').value = quality.choice;
$('quality').onchange = e => { S.applyQuality(quality.set(e.target.value)); wake(); };

// ---------- tabs / views ----------
function tab(side, name) {
  const panel = document.querySelector('.panel.' + side);
  panel.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  panel.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + name));
  if (name === 'log') drawLogChart();
}
document.querySelectorAll('.panel').forEach(p => p.querySelectorAll('.tabs button').forEach(b => b.onclick = () => tab(p.classList.contains('left') ? 'left' : 'right', b.dataset.tab)));
document.querySelectorAll('.views button').forEach(b => b.onclick = () => { document.querySelectorAll('.views button').forEach(x => x.classList.toggle('on', x === b)); S.goto(b.dataset.view); });

// ---------- build guide ----------
const same = (a, b) => hw.net.of.get(a) === hw.net.of.get(b);
const pinName = id => hw.label[id] || id;
function renderGuide() {
  let done = 0, total = 0;
  $('guide').innerHTML = G().map((st, i) => {
    const ok = st.wires.map(([a, b]) => same(a, b)); const n = ok.filter(Boolean).length; done += n; total += ok.length;
    return `<li class="${n === ok.length ? 'done' : ''}"><h3><span class="n">${n === ok.length ? '✓' : i + 1}</span>${esc(st.title)}</h3><p>${esc(st.why)}</p>
      <ul>${st.wires.map(([a, b, c], k) => `<li data-a="${a}" data-b="${b}" class="${ok[k] ? 'ok' : ''}"><span class="dot" style="background:${c}"></span>${esc(pinName(a))} → ${esc(pinName(b))}</li>`).join('')}</ul>
      ${n < ok.length ? `<button class="sm" data-step="${i}">Wire this step</button>` : ''}</li>`;
  }).join('');
  $('progTxt').textContent = `${done} / ${total} connections`; $('progBar').style.width = (100 * done / total) + '%';
  $('progSub').textContent = done === total ? 'All wired. Press Upload & run.' : done === 0 ? 'Start with the power rails.' : '';
}
$('guide').addEventListener('click', e => {
  const b = e.target.closest('button[data-step]');
  if (b) { for (const [a, c, col] of G()[+b.dataset.step].wires) if (!same(a, c)) addWire(a, c, col, true); changed(); return; }
  const li = e.target.closest('li[data-a]');
  if (li) { flash([li.dataset.a, li.dataset.b]); S.focus(pinMap.get(li.dataset.b).anchor, 160); }
});
$('wireAll').onclick = () => { for (const st of G()) for (const [a, b, c] of st.wires) if (!same(a, b)) { addWire(a, b, c, true); hw.rebuild(); } changed(); };
$('clearWires').onclick = () => { if (!hw.wires.length || confirm('Remove all ' + hw.wires.length + ' wires?')) { wires.clear(); hw.wires = []; selWire(null); changed(); } };

// ---------- Shopping & photos page (its own top-level page) ----------
const optionLabel = () => Object.entries(OPTIONS).filter(([, o]) => inBuild(o.when, options)).map(([k, o]) => o.choices[options[k]]).join(' · ');
const shop = createShop({
  getOptions: () => options, optionLabel, download,
  partCards: () => PARTS.filter(d => inBuild(d.option, options)).map(d => `<div class="pcard" data-part="${d.id}" tabindex="0"><h3>${esc(d.name)}</h3><p>${esc(d.info)}</p></div>`).join(''),
  onFindPart: id => { showPage('bench'); selectPart(id, true); },
});
const renderParts = () => shop.render();
const cal = createCalibration({ page: $('calPage'), getOptions: () => options, world, nvs, send: serialSend,
  onSerial: f => serialListeners.push(f), findPart: id => { showPage('bench'); if (parts.has(id) && isActive(parts.get(id))) selectPart(id, true); } });
const testPage = createTestPage({ page: $('testPage'), getOptions: () => options,
  loadIntoSimulator: code => {
    editor.value = buildSketch(options);              // so switching the build doesn't ask about edited code
    editor.value = code; save(); showPage('bench'); run();
  } });
const layoutPage = createLayoutPage({ page: $('layoutPage'), label: id => hw.label[id] || id, showWire: (a, b) => showOurWire(a, b) });
let critPage = null; // created once window.__fg exists (it drives the simulator)
function showPage(name) {
  const shopOn = name === 'shop', calOn = name === 'cal', testOn = name === 'test', critOn = name === 'crit', layOn = name === 'layout';
  $('shopPage').hidden = !shopOn; $('calPage').hidden = !calOn; $('testPage').hidden = !testOn; $('critPage').hidden = !critOn; $('layoutPage').hidden = !layOn; document.querySelector('main.app').hidden = shopOn || calOn || testOn || critOn || layOn;
  document.body.classList.toggle('page-shop', shopOn); document.body.classList.toggle('page-cal', calOn); document.body.classList.toggle('page-test', testOn || critOn); document.body.classList.toggle('page-layout', layOn);
  document.querySelectorAll('[data-page]').forEach(b => { b.classList.toggle('on', b.dataset.page === name); b.setAttribute('aria-selected', b.dataset.page === name); });
  if (layOn) layoutPage.render(); else if (shopOn) shop.render(); else if (calOn) cal.render(); else if (testOn) testPage.render(); else if (critOn) { critPage = critPage || createCriteriaPage({ page: $('critPage'), fg: window.__fg }); critPage.render(); } else S.renderer.domElement.dispatchEvent(new Event('resize'));
  try { localStorage.setItem('fireguard-page', name); } catch { }
}
document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => showPage(b.dataset.page));

// ---------- hideable side panels ----------
const PANELS_KEY = 'fireguard-panels';
let panels = { left: true, right: true }; try { panels = { ...panels, ...JSON.parse(localStorage.getItem(PANELS_KEY) || '{}') }; } catch { }
function applyPanels() {
  const app = document.querySelector('main.app');
  app.classList.toggle('no-left', !panels.left); app.classList.toggle('no-right', !panels.right);
  $('toggleLeft').textContent = panels.left ? '‹' : '›'; $('toggleLeft').title = (panels.left ? 'Hide' : 'Show') + ' the build guide panel ( [ )'; $('toggleLeft').setAttribute('aria-label', $('toggleLeft').title);
  $('toggleRight').textContent = panels.right ? '›' : '‹'; $('toggleRight').title = (panels.right ? 'Hide' : 'Show') + ' the code panel ( ] )'; $('toggleRight').setAttribute('aria-label', $('toggleRight').title);
  try { localStorage.setItem(PANELS_KEY, JSON.stringify(panels)); } catch { }
}
$('toggleLeft').onclick = () => { panels.left = !panels.left; applyPanels(); };
$('toggleRight').onclick = () => { panels.right = !panels.right; applyPanels(); };
applyPanels();
addEventListener('keydown', e => {
  if (/TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '[') $('toggleLeft').click();
  if (e.key === ']') $('toggleRight').click();
});
setTimeout(() => { try { const pg = localStorage.getItem('fireguard-page'); if (pg === 'shop' || pg === 'cal' || pg === 'test' || pg === 'crit' || pg === 'layout') showPage(pg); } catch { } });

// ---------- build options UI ----------
function renderOptions() {
  $('opts').innerHTML = `<b>Build</b><div class="optrow"><span class="mu">${esc(optionLabel())}</span></div>`; // fixed build: nothing to choose
}
function setOption(key, val) {
  if (options[key] === val || layoutAnim) return;
  const oldSketch = buildSketch(options), wasRunning = rt.state === 'running';
  insp.close(false); clearTrace(); selWire(null); pending = null; wires.showBand(null);
  options = { ...options, [key]: val };
  let removed = 0;
  for (const w of [...hw.wires]) if (!pinInBuild(w.a) || !pinInBuild(w.b)) { hw.wires = hw.wires.filter(x => x !== w); wires.remove(w.id); removed++; }
  applyOptions(); hw.rebuild();
  if (removed) for (const st of G()) if (optionKeys(st.option).includes(key)) for (const [a, b, c] of st.wires) if (hw.net.of.get(a) !== hw.net.of.get(b)) { addWire(a, b, c, true); hw.rebuild(); }
  let note = '';
  if (buildSketch(options) === oldSketch) { /* same firmware (e.g. breakout ↔ shield): nothing to change */ }
  else if (editor.value === oldSketch) { editor.value = buildSketch(options); note = ' The code was switched to match.'; }
  else if (confirm('Your code was edited. Replace it with the default firmware for the new build?\n\nOK = switch the code (recommended). Cancel = keep your code (it will need changes for the new parts).')) { editor.value = buildSketch(options); note = ' The code was switched to match.'; }
  setLayout(layout, false); changed(); renderOptions(); renderParts(); renderLedPanel();
  if (wasRunning) run(); else { rt.stop(); hw.resetMCU(); }
  notice(`${OPTIONS[key].title}: ${OPTIONS[key].choices[val]}.${removed ? ' Its wiring was added.' : ''}${note}`);
}
renderOptions(); renderParts();

// ---------- real-world faults & fixes (toggleable) ----------
// Wiring ones change the actual jumpers (so they show in 3D and stay in sync with hand wiring);
// board ones change how the relay board / pump noise behave in hw.evaluate() and the LCD.
const FAULTS_KEY = 'fireguard-faults';
try { Object.assign(hw.faults, JSON.parse(localStorage.getItem(FAULTS_KEY) || '{}')); } catch { }
const hasWire = (a, b) => hw.wires.find(w => (w.a === a && w.b === b) || (w.a === b && w.b === a));
const FAULT_WIRES = [
  { id: 'ncS', label: 'Sprinkler pump red on <b>NC</b> instead of NO', see: 'Pump runs whenever the relay is off, even with the ESP32 unplugged.', bad: ['relay.NC1', 'pumpS.P'], good: ['relay.NO1', 'pumpS.P'], color: '#e5392f' },
  { id: 'ncR', label: 'Refill pump red on <b>NC</b> instead of NO', see: 'Same for the refill pump.', bad: ['relay.NC2', 'pumpR.P'], good: ['relay.NO2', 'pumpR.P'], color: '#e5392f' },
  { id: 'batN', label: 'Battery black (−) lead unplugged', see: 'The pump circuit is open: no pump can run, whatever the relay does.', good: ['psu.GND', 'rail.BATN_0'], color: '#222428' },
  { id: 'jd', label: 'Relay <b>JD-VCC jumper cap</b> missing', see: 'The relay LEDs still light, but the coils get no power: no click, the pumps never run on NO.', good: ['relay.JDVCC', 'relay.JVCC'], color: '#f2c230' },
  { id: 'batP', label: 'Battery red (+) lead unplugged', see: 'Same: the safe way to cut pump power (the holder has no switch).', good: ['psu.VCC', 'rail.BATP_0'], color: '#e5392f' },
];
const FAULT_BOARD = [
  { id: 'relay5v', label: '5 V relay board needs ~5 V on IN to switch <b>off</b>', see: 'The ESP32’s 3.3 V HIGH leaves the relay ON, so the pump runs all the time. Fix in code: release the pin for OFF (the dry-test sketch on the Tests page does this).' },
  { id: 'trigH', label: 'Relay trigger jumper on <b>H</b> instead of L', see: 'HIGH = on, so the normal code runs the pumps at idle and switches them off on a fire. Move the jumper to L.' },
  { id: 'noise', label: 'Pump motor noise reaches the LCD', see: 'While a pump runs (or a relay clicks) the LCD text gets garbled until the LCD is re-initialised, and most DHT22 reads fail. The dry-test sketch re-syncs the LCD and keeps the last good temperature.' },
];
const FAULT_WATER = [
  { id: 'siphonS', label: 'Sprinkler tube end <b>below</b> the tank’s water line (siphon)', see: 'After the sprinkler pump has run once, water keeps dribbling out of the nozzle with the pump OFF: the tank drains by itself until the air hole is fitted.' },
  { id: 'siphonR', label: 'Refill water source <b>higher</b> than the tank (siphon)', see: 'After the refill pump has run once, water keeps flowing into the tank with the pump OFF, until it overflows.' },
];
const FAULT_FIX = [
  { id: 'holeS', label: '1 mm <b>air hole</b> at the top of the sprinkler tube (above the tank)', see: 'When the pump stops, air comes in, the water in the tube falls back and the siphon breaks within a second. While it pumps, a tiny squirt goes back into the tank.' },
  { id: 'holeR', label: '1 mm <b>air hole</b> at the top of the refill tube (above the water source)', see: 'Same for the refill side: the tank stops filling as soon as the refill pump stops.' },
  { id: 'iso', wire: true, label: 'Opto-isolated relay hookup: VCC → 3V3, JD-VCC → 5V, no jumper cap', see: 'The input side runs at the ESP32’s 3.3 V, so its HIGH really switches the relay off (fixes the 5 V relay board problem in hardware). The coils still get 5 V.',
    isOn: () => hw.supplies('relay.VCC').has('3V3') && hw.supplies('relay.JDVCC').has('5V') && !hasWire('relay.JDVCC', 'relay.JVCC'),
    apply(on) {
      for (const w of hw.wires.filter(w => [w.a, w.b].includes('relay.VCC') || [w.a, w.b].includes('relay.JDVCC') || [w.a, w.b].includes('relay.JVCC'))) { hw.wires = hw.wires.filter(x => x !== w); wires.remove(w.id); }
      if (on) { addWire('relay.VCC', 'rail.3V3_9', '#f08a24', true); addWire('relay.JDVCC', 'rail.5V_9', '#e5392f', true); }
      else { addWire('relay.VCC', 'rail.5V_2', '#e5392f', true); addWire('relay.JDVCC', 'relay.JVCC', '#f2c230', true); }
    } },
  { id: 'diodes', label: '1N4007 diode across each pump (stripe to red)', see: 'Soaks up the motor’s voltage spikes: the LCD no longer garbles and most DHT22 errors stop.' },
  { id: 'cap', label: '100 nF ceramic capacitor (“104”) across the DHT22’s VCC and GND', see: 'Smooths the sensor’s supply right at its pins: with the diodes too, no more DHT22 errors while a pump runs.' },
];
const faultWireOn = f => f.isOn ? f.isOn() : f.bad ? !!hasWire(...f.bad) : !hasWire(...f.good);
function setFaultWire(f, on) {
  if (f.apply) { f.apply(on); changed(); return; }
  const rm = on ? f.good : f.bad, add = on ? f.bad : f.good;
  if (rm) { const w = hasWire(...rm); if (w) { hw.wires = hw.wires.filter(x => x !== w); wires.remove(w.id); } }
  if (add) addWire(add[0], add[1], f.color, true);
  changed();
}
function renderFaults() {
  const el = $('faults'), open = el.open;
  const n = FAULT_WIRES.filter(faultWireOn).length + FAULT_BOARD.filter(f => hw.faults[f.id]).length + FAULT_WATER.filter(f => hw.faults[f.id]).length;
  const row = (f, on, kind) => `<label class="frow${on ? ' on' : ''}"><input type="checkbox" data-fault="${kind}:${f.id}" ${on ? 'checked' : ''}><span>${f.label}<small>${f.see}</small></span></label>`;
  el.innerHTML = `<summary><b>Real-world faults &amp; fixes</b> <span class="mu small">${n ? n + ' fault' + (n > 1 ? 's' : '') + ' on' : 'all off'}${hw.faults.diodes ? ' · diodes fitted' : ''}${hw.faults.cap ? ' · 100 nF cap fitted' : ''}</span></summary>
    <p class="mu small">Switch on the problems found on the real build to see what they do. Run the sketch, then plug things in, light a fire, or type pump1 in the Serial tab.</p>
    <h5>Wiring</h5>${FAULT_WIRES.map(f => row(f, faultWireOn(f), 'w')).join('')}
    <h5>Relay board &amp; noise</h5>${FAULT_BOARD.map(f => row(f, !!hw.faults[f.id], 'b')).join('')}
    <h5>Water (tubes)</h5>${FAULT_WATER.map(f => row(f, !!hw.faults[f.id], 'b')).join('')}
    <h5>Fixes</h5>${FAULT_FIX.map(f => f.wire ? row(f, faultWireOn(f), 'x') : row(f, !!hw.faults[f.id], 'b')).join('')}
    <div class="row wrap"><button class="sm" id="faultDry">Load the dry-test code (has the code fixes)</button><button class="sm" id="faultReset">All off</button></div>`;
  el.open = open;
}
$('faults').addEventListener('change', e => {
  const k = e.target.dataset.fault; if (!k) return;
  const [kind, id] = k.split(':');
  if (kind === 'w') setFaultWire(FAULT_WIRES.find(f => f.id === id), e.target.checked);
  else if (kind === 'x') setFaultWire(FAULT_FIX.find(f => f.id === id), e.target.checked);
  else {
    hw.faults[id] = e.target.checked;
    // ticking an air hole flies the camera to it, so you can see where it goes and what it does
    if (e.target.checked && (id === 'holeS' || id === 'holeR') && S.dio.holeAt) { const c = S.dio.holeAt[id === 'holeS' ? 'S' : 'R']; S.flyTo(c.clone().add(new THREE.Vector3(18, 22, 55)), c.clone()); }
    if (id === 'diodes' || id === 'noise') hw.lcd.desync = false; if (id === 'cap' || id === 'diodes' || id === 'noise') hw.evaluate(); try { localStorage.setItem(FAULTS_KEY, JSON.stringify(hw.faults)); } catch { } }
  renderFaults();
});
$('faults').addEventListener('click', async e => {
  if (e.target.id === 'faultReset') {
    for (const f of FAULT_WIRES) if (faultWireOn(f)) setFaultWire(f, false);
    for (const f of FAULT_FIX) if (f.wire && faultWireOn(f)) setFaultWire(f, false);
    for (const f of [...FAULT_BOARD, ...FAULT_WATER, ...FAULT_FIX]) if (!f.wire) hw.faults[f.id] = false;
    hw.lcd.desync = false; try { localStorage.setItem(FAULTS_KEY, JSON.stringify(hw.faults)); } catch { }
    renderFaults();
  }
  if (e.target.id === 'faultDry') testPage.tryInSimulator();
});
renderFaults();

// ---------- checks ----------
function renderChecks() {
  const is = hw.issues, e = is.filter(i => i.level === 'error').length, w = is.filter(i => i.level === 'warn').length;
  const b = $('chkBadge'); b.textContent = e || w || ''; b.className = 'badge ' + (e ? 'e' : w ? 'w' : '');
  const name = id => (PARTS.find(d => d.id === id) || {}).short || 'Wiring';
  $('checks').innerHTML = (is.length ? is : [{ level: 'ok', part: null, msg: 'No problems found.' }]).map(i => `<li class="${i.level}" data-part="${i.part || ''}"><small>${i.level === 'ok' ? 'OK' : i.level} · ${esc(name(i.part))}</small>${esc(i.msg)}</li>`).join('');
}
$('checks').addEventListener('click', e => { const li = e.target.closest('li[data-part]'); if (li && li.dataset.part) selectPart(li.dataset.part, true); });

// ---------- 3D interaction ----------
const canvas = S.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const tip = $('tip'), selbar = $('selbar');
let hoverPin = null, pending = null, drag = null, down = null, selPart = null, flashT = 0, flashPins = [];
const setNdc = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, S.camera); };
const pick = list => { const h = ray.intersectObjects(list, false); return h.length ? h[0] : null; };
// pins are tiny and their hit spheres overlap: pick the one whose centre is closest to the ray
const _c = new THREE.Vector3();
const pickPin = () => {
  const h = ray.intersectObjects(hitMeshes, false); if (!h.length) return null;
  let best = null, bd = Infinity;
  for (const x of h) { x.object.getWorldPosition(_c); const d = ray.ray.distanceSqToPoint(_c); if (d < bd) { bd = d; best = x; } }
  return best;
};
const plane = (y = 0) => { const p = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null; };

function flash(ids) { flashPins = ids; flashT = 2.2; }
function selWire(id) {
  wires.select(id);
  if (!id) { if (!selPart) selbar.style.display = 'none'; return; }
  selPart = null; const w = hw.wires.find(x => x.id === id);
  selbar.innerHTML = `<span>Wire: ${esc(pinName(w.a))} ↔ ${esc(pinName(w.b))}</span>` + wireActions();
  selbar.style.display = 'flex';
  bindWireActions(selbar, id);
}
const WIRE_COLS = ['#e5392f', '#f08a24', '#222428', '#2fbf5b', '#2b8fd6', '#f2c230', '#b06ee0', '#ffffff'];
const wireActions = () => `<span class="wacts">${WIRE_COLS.map(c => `<button class="sm" data-col="${c}" title="Colour" aria-label="Colour ${c}" style="width:22px;height:22px;padding:0;background:${c}"></button>`).join('')}<button class="sm" data-del>Delete</button></span>`;
function bindWireActions(el, id) {
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { clearTrace(); removeWire(id); });
  el.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { wires.recolor(id, b.dataset.col); save(); });
}

// ---------- trace a connection end to end ----------
const tracebar = $('tracebar');
let tracedPin = null, tracePins = null;
const prio = p => p.startsWith('esp.') ? 0 : p.startsWith('rail.') ? 2 : 1;
function traceNet(pin) {
  tracedPin = pin;
  const m = hw.members(pin); tracePins = new Set(m);
  const ids = new Set(hw.wires.filter(w => tracePins.has(w.a) || tracePins.has(w.b)).map(w => w.id));
  wires.trace(ids);
  const seen = new Set(), names = [];
  for (const p of [...m].sort((a, b) => prio(a) - prio(b))) {
    const lab = p.startsWith('rail.') ? 'Rails ' + p.split('.')[1].replace(/_\d+$/, '') : pinName(p);
    if (!seen.has(lab)) { seen.add(lab); names.push(lab); }
  }
  const follow = new Map();
  for (const p of m) { const part = p.split('.')[0], g = groupForPin(p); if (g && !follow.has(part)) follow.set(part, [p, g]); }
  const v = hw.netV(pin);
  tracebar.innerHTML = `<b>Traced</b><div class="path">${names.map(n => `<span>${esc(n)}</span>`).join('<i>⟷</i>')}</div>
    <span class="mu">${ids.size} wire${ids.size === 1 ? '' : 's'} · now ${v == null ? 'floating' : v.toFixed(2) + ' V'}</span>
    ${[...follow].map(([part, [p, g]]) => `<button class="sm primary" data-follow="${part}" data-g="${g}">Follow inside ${esc(parts.get(part).def.short)} →</button>`).join('')}
    <button class="sm" id="trClose" title="Stop tracing (Esc)">✕</button>`;
  tracebar.style.display = 'flex';
  tracebar.querySelectorAll('[data-follow]').forEach(b => b.onclick = () => { const part = b.dataset.follow, g = b.dataset.g; clearTrace(); selbar.style.display = 'none'; tip.style.display = 'none'; insp.open(part, g); });
  $('trClose').onclick = clearTrace;
}
// "Box wiring" checklist → the 3D Control box layout, with one wire highlighted
function showOurWire(a, b) {
  showPage('bench');
  if (layout !== 'ours' && !layoutAnim) { insp.close(false); clearTrace(); setLayout('ours'); }
  S.goto('ours');
  const w = a && hw.wires.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  if (w) setTimeout(() => traceWire(w.id), layoutAnim ? 1600 : 0);
  else if (a) notice('That wire is not on your bench yet: press Wire everything in the Build guide.');
}
function clearTrace() { tracedPin = null; tracedWire = null; tracePins = null; wires.trace(null); tracebar.style.display = 'none'; }
// Spotlight ONE wire: everything else fades out; its two pins pulse.
let tracedWire = null;
function traceWire(id) {
  const w = hw.wires.find(x => x.id === id); if (!w) { clearTrace(); return; }
  tracedWire = id; tracedPin = null; tracePins = new Set([w.a, w.b]);
  wires.trace(new Set([id]));
  const n = hw.wires.filter(x => { const m = new Set(hw.members(w.a)); return m.has(x.a) || m.has(x.b); }).length, v = hw.netV(w.a);
  tracebar.innerHTML = `<b>Wire</b><div class="path"><span>${esc(pinName(w.a))}</span><i>⟷</i><span>${esc(pinName(w.b))}</span></div>
    <span class="mu">now ${v == null ? 'floating' : v.toFixed(2) + ' V'}</span>
    ${n > 1 ? `<button class="sm" id="trNet" title="Also highlight every other wire on this same connection">Show whole connection (${n} wires)</button>` : ''}
    ${wires.selected === id ? wireActions() : ''}
    <button class="sm" id="trClose" title="Show all wires again (Esc)">✕</button>`;
  tracebar.style.display = 'flex';
  // the selected wire's colour + Delete live in this one bar, instead of a second bar saying the same thing
  if (wires.selected === id) { selbar.style.display = 'none'; bindWireActions(tracebar, id); }
  if ($('trNet')) $('trNet').onclick = () => traceNet(w.a);
  $('trClose').onclick = () => { clearTrace(); selWire(null); };
}
// ---------- replace a part with an alternative (switches the matching build option) ----------
// which build options a part belongs to, and which part to select after switching to each choice
const SWAP_KEYS = { sr: ['leds'], panel: ['leds'], pca: ['board', 'leds'], pcas: ['board', 'leds'], rgb: ['leds'], us: ['level'], div2: ['level'], probe: ['level'], pull: ['level'] };
const MAIN_PART = { leds: { single: () => 'sr', rgb: () => options.board === 'shield' ? 'pcas' : 'pca' }, board: { breakout: () => 'pca', shield: () => 'pcas' }, level: { ultrasonic: () => 'us', probes: () => 'probe' } };
function replacements(id) {
  return []; // the build is fixed: no part can be swapped for another option
  return (SWAP_KEYS[id] || []).filter(k => inBuild(OPTIONS[k].when, options)).flatMap(k => Object.entries(OPTIONS[k].choices).filter(([v]) => v !== options[k]).map(([v, label]) => ({ key: k, val: v, label: (k === 'board' ? 'PCA9685 ' : '') + label })));
}
function selectPart(id, focus) {
  wires.select(null); selPart = id; const p = parts.get(id);
  selbar.innerHTML = `<span><b>${esc(p.def.name)}</b></span><button class="sm primary" id="inspPart" title="Fly in close and see the internal connections (or double-click the part)">Inspect</button>${p.def.fixed ? '<span class="mu">fixed in place</span>' : mounted(p) ? `<span class="mu">${p.def.assembled ? 'mounted: ' + esc(p.def.assembled.where) : 'in the control box'}</span>` : '<button class="sm" id="rotPart">Rotate 90°</button>'}<button class="sm" id="infoPart">Info</button>${replacements(id).length ? `<span class="swapwrap"><button class="sm" id="swapPart" aria-haspopup="true" title="Swap this part for an alternative (changes the build option)">Replace ▾</button><div class="swapmenu" id="swapMenu" hidden>${replacements(id).map(r => `<button class="sm" data-swap="${r.key}:${r.val}">${esc(r.label)}</button>`).join('')}</div></span>` : ''}`;
  $('inspPart').onclick = () => { selbar.style.display = 'none'; insp.open(id); };
  selbar.style.display = 'flex';
  if ($('rotPart')) $('rotPart').onclick = () => rotatePart(id);
  $('infoPart').onclick = () => { showPage('shop'); const c = document.querySelector(`.pcard[data-part="${id}"]`); c && c.scrollIntoView({ block: 'center' }); c && c.focus(); };
  const alts = replacements(id);
  if (alts.length) {
    $('swapPart').onclick = e => { e.stopPropagation(); const m = $('swapMenu'); m.hidden = !m.hidden; };
    selbar.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.swap.split(':'); $('swapMenu').hidden = true; setOption(k, v); const to = MAIN_PART[k][v](); if (parts.has(to) && isActive(parts.get(to))) selectPart(to, true); });
  }
  if (focus) S.focus(p.group, id === 'lcd' || id === 'rail' ? 190 : 150);
}
// footprint on the bench (x/z only) of a part's own meshes, ignoring decorative leads
function footprint(id) {
  const p = parts.get(id), b = new THREE.Box3(), tmp = new THREE.Box3();
  p.group.updateMatrixWorld(true);
  p.bodies.forEach(m => { if (m.geometry.type === 'TubeGeometry') return; tmp.setFromObject(m); b.union(tmp); });
  return b.expandByScalar(-1);
}
function overlapping(id) {
  const a = footprint(id);
  for (const other of parts.keys()) {
    if (other === id || parts.get(other).def.fixed || mounted(parts.get(other)) || !isActive(parts.get(other))) continue;
    const b = footprint(other);
    if (a.min.x < b.max.x && a.max.x > b.min.x && a.min.z < b.max.z && a.max.z > b.min.z) return other;
  }
  return null;
}
let noticeT;
function notice(text) { const h = $('hint'); h.textContent = text; h.style.borderColor = 'var(--warn)'; clearTimeout(noticeT); noticeT = setTimeout(() => { h.innerHTML = 'Click a pin, then another pin, to connect a jumper. Drag a board to move it, double-click it to inspect. Right-drag pans, scroll zooms. Touchpad: two-finger swipe pans, <kbd>Shift</kbd>+swipe turns, pinch zooms. <kbd>Del</kbd> removes the selected wire, <kbd>Esc</kbd> cancels.'; h.style.borderColor = ''; }, 4500); }
function rotatePart(id) { const p = parts.get(id); if (p.def.fixed || mounted(p)) return; p.group.rotation.y += Math.PI / 2; p.bench.ry = p.group.rotation.y; p.group.updateMatrixWorld(true); wires.refreshPart(id); save(); }

function pinTip(id) {
  const pin = pinMap.get(id), part = parts.get(pin.part);
  const info = pin.part === 'esp' ? espPinInfo(id.split('.')[1]) : pin.def.tip || (pin.def.role || '').replace('out-', 'output, ').replace('in-', 'input, ').replace('vcc', 'power in').replace('gnd', 'ground');
  const others = [...new Set(hw.members(id).filter(x => x !== id).map(pinName))].filter(n => n !== pinName(id));
  const v = hw.netV(id);
  return `<b>${esc(part.def.short)} · ${esc(pin.label)}</b><span class="mu">${esc(info)}</span><br>${others.length ? 'Connected to: ' + esc(others.slice(0, 6).join(', ')) + (others.length > 6 ? '…' : '') : '<span class="mu">Not connected</span>'}<br>Now: <span class="v">${v == null ? 'floating' : v.toFixed(2) + ' V'}</span>${pending ? `<br><span class="mu">${pending === id ? 'Click another pin to finish' : 'Click to connect from ' + esc(pinName(pending))}</span>` : `<br><span class="mu">Click: start a wire · Shift+click or right-click: trace</span>`}`;
}
function showTip(e, html) { tip.innerHTML = html; tip.style.display = 'block'; const r = canvas.getBoundingClientRect(); let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14; if (x + 300 > r.width) x -= 320; if (y + 120 > r.height) y -= 130; tip.style.left = x + 'px'; tip.style.top = y + 'px'; }

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return; setNdc(e);
  const hp = pickPin(), hb = !hp && pick(bodyMeshes), hwv = !hp && pick(wires.meshes());
  down = { x: e.clientX, y: e.clientY, pin: hp && hp.object.userData.pin, wire: hwv && hwv.object.userData.wire, part: hb && hb.object.userData.part, dist: Math.min(hb ? hb.distance : 1e9, hwv ? hwv.distance : 1e9) };
  if (down.wire && hb && hb.distance < hwv.distance) down.wire = null;
  if (down.part && !down.pin && !pending && !down.wire && mounted(parts.get(down.part))) down.mountedPart = true;
  if (down.part && !down.pin && !pending && !(down.wire) && !parts.get(down.part).def.fixed && !mounted(parts.get(down.part)) && !layoutAnim) {
    const p = parts.get(down.part), pt = plane(0);
    if (pt) { drag = { p, off: p.group.position.clone().sub(pt), start: p.group.position.clone(), started: false }; S.controls.enabled = false; try { canvas.setPointerCapture(e.pointerId); } catch { } }
  }
}, { capture: true });

canvas.addEventListener('pointermove', e => {
  setNdc(e);
  if (drag) {
    if (!drag.started && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) drag.started = true;
    if (drag.started) {
      const pt = plane(0); if (pt) {
        const g = drag.p.group; g.position.x = Math.round((pt.x + drag.off.x) / 2.54) * 2.54; g.position.z = Math.round((pt.z + drag.off.z) / 2.54) * 2.54;
        g.position.x = Math.max(-390, Math.min(370, g.position.x)); g.position.z = Math.max(-170, Math.min(200, g.position.z));
        g.updateMatrixWorld(true); wires.refreshPart(drag.p.id);
      }
      tip.style.display = 'none'; return;
    }
  }
  // while you orbit/pan (a mouse button held), skip hover picking entirely: keeps camera moves smooth
  if (e.buttons && !pending) { tip.style.display = 'none'; hoverPin = null; wires.hover = null; return; }
  const hp = pickPin();
  hoverPin = hp ? hp.object.userData.pin : null;
  wires.hover = null;
  if (hoverPin) { showTip(e, pinTip(hoverPin)); canvas.style.cursor = 'crosshair'; }
  else {
    const hb = pick(bodyMeshes), hwv = !pending && pick(wires.meshes());
    if (hwv && (!hb || hwv.distance < hb.distance)) {
      const w = hw.wires.find(x => x.id === hwv.object.userData.wire), v = w && hw.netV(w.a);
      if (w) { wires.hover = w.id; showTip(e, `<b>Wire</b>${esc(pinName(w.a))} ⟷ ${esc(pinName(w.b))}<br>Now: <span class="v">${v == null ? 'floating' : v.toFixed(2) + ' V'}</span><br><span class="mu">Click to trace where it goes</span>`); canvas.style.cursor = 'pointer'; }
    } else { tip.style.display = 'none'; canvas.style.cursor = pending ? 'crosshair' : hb ? 'grab' : ''; }
  }
  if (pending) {
    let to;
    if (hoverPin) { to = wires.end(hoverPin).start; } else { const pt = plane(20); to = pt || wires.end(pending).start; }
    wires.showBand(pending, to);
  }
});

canvas.addEventListener('pointerup', e => {
  const wasDrag = drag && drag.started;
  if (drag) {
    S.controls.enabled = true;
    if (wasDrag) {
      const hit = overlapping(drag.p.id);
      if (hit) { drag.p.group.position.copy(drag.start); drag.p.group.updateMatrixWorld(true); wires.refreshPart(drag.p.id); notice(`${drag.p.def.short} would sit on top of ${parts.get(hit).def.short}, so it was moved back.`); }
      drag.p.bench.x = drag.p.group.position.x; drag.p.bench.z = drag.p.group.position.z;
      finishLayout(); // the loom follows the new arrangement
      save();
    }
    drag = null;
  }
  if (!down || wasDrag) { down = null; return; }
  const click = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5; const d = down; down = null;
  if (!click) return;
  if (d.pin && e.shiftKey && !pending) { traceNet(d.pin); return; }
  if (d.pin) {
    if (pending && pending !== d.pin) { addWire(pending, d.pin); flash([pending, d.pin]); pending = null; wires.showBand(null); }
    else if (pending === d.pin) { pending = null; wires.showBand(null); }
    else { pending = d.pin; selWire(null); }
    return;
  }
  if (pending) { pending = null; wires.showBand(null); return; }
  if (d.wire) { selWire(d.wire); traceWire(d.wire); return; }
  if (d.part) { selectPart(d.part, false); return; }
  selPart = null; selWire(null); selbar.style.display = 'none'; clearTrace();
});
canvas.addEventListener('pointerleave', () => { tip.style.display = 'none'; wires.hover = null; });
// safety net: if a board drag ends anywhere outside the 3D view, give the camera controls back
addEventListener('pointerup', e => { if (e.target !== canvas && !S.controls.enabled) { S.controls.enabled = true; if (drag && drag.started) { drag.p.bench.x = drag.p.group.position.x; drag.p.bench.z = drag.p.group.position.z; finishLayout(); save(); } drag = null; down = null; } });
addEventListener('blur', () => { S.controls.enabled = true; drag = null; down = null; });
// right-click (without dragging) on a pin or wire traces it; right-drag still pans
let rdown = null;
canvas.addEventListener('pointerdown', e => { if (e.button === 2) rdown = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (!rdown || Math.hypot(e.clientX - rdown.x, e.clientY - rdown.y) > 5) return;
  setNdc(e);
  const hp = pickPin(); if (hp) { traceNet(hp.object.userData.pin); return; }
  const hwv = pick(wires.meshes()); if (hwv) { const w = hw.wires.find(x => x.id === hwv.object.userData.wire); if (w) traceWire(w.id); }
});
canvas.addEventListener('dblclick', e => {
  setNdc(e); if (pickPin()) return;
  const hb = pick(bodyMeshes); if (!hb) return;
  selbar.style.display = 'none'; insp.open(hb.object.userData.part);
});

addEventListener('keydown', e => {
  const typing = /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); return; }
  if (typing) return;
  if (e.key === 'Escape' && (tracedPin || tracedWire) && !pending) { clearTrace(); selWire(null); return; }
  if (e.key === 'Escape' && insp.current && !pending) { insp.close(); return; }
  if (e.key === 'Escape') { pending = null; wires.showBand(null); selWire(null); selPart = null; selbar.style.display = 'none'; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && wires.selected) { e.preventDefault(); removeWire(wires.selected); }
  if ((e.key === 'r' || e.key === 'R') && selPart) rotatePart(selPart);
});

// ---------- environment HUD ----------
$('bFire').onclick = () => { world.flameVisible ? world.extinguish() : world.ignite(); };
$('int').oninput = e => { world.intensity = +e.target.value; $('vInt').textContent = e.target.value + ' °C'; };
$('gas').oninput = e => { world.gasLeak = +e.target.value; $('vGas').textContent = e.target.value + ' ppm'; };
$('bDrain').onclick = () => { world.tank = Math.max(0, world.tank - 25); };
$('bWorld').onclick = () => { world.reset(); $('int').value = 70; $('gas').value = 50; $('vInt').textContent = '70 °C'; $('vGas').textContent = '50 ppm'; };
let audio = null, buzzOsc = null, buzzGain = null;
$('bSound').onclick = e => {
  if (!audio) { try { audio = new AudioContext(); buzzOsc = audio.createOscillator(); buzzOsc.type = 'square'; buzzOsc.frequency.value = 2400; buzzGain = audio.createGain(); buzzGain.gain.value = 0; buzzOsc.connect(buzzGain).connect(audio.destination); buzzOsc.start(); } catch { audio = null; } }
  if (!audio) return;
  const on = audio.state !== 'running' || e.currentTarget.getAttribute('aria-pressed') !== 'true';
  if (on) audio.resume(); else audio.suspend();
  e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.textContent = on ? 'Sound on' : 'Sound off';
};
function click() {
  if (!audio || audio.state !== 'running') return;
  const b = audio.createBuffer(1, 600, audio.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 90);
  const s = audio.createBufferSource(); s.buffer = b; const g = audio.createGain(); g.gain.value = 0.25; s.connect(g).connect(audio.destination); s.start();
}

// ---------- per-frame visuals ----------
const C = new THREE.Color();
let lcdKey = '', prevK = [false, false];
function drawLcd(o) {
  const p = parts.get('lcd'), cv = p.refs.lcdCanvas, L = hw.lcd, on = o.lcdV >= 3;
  const key = [on, o.lcdV, L.backlight, L.init, ...L.rows].join('|'); if (key === lcdKey) return; lcdKey = key;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, cw = (W - 20) / 20, ch = (H - 16) / 4;
  g.fillStyle = !on ? '#0b1526' : L.backlight ? '#2350d8' : '#13254f'; g.fillRect(0, 0, W, H);
  if (on) {
    for (let r = 0; r < 4; r++) for (let c = 0; c < 20; c++) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(10 + c * cw + 2, 8 + r * ch + 3, cw - 4, ch - 6); }
    if (!L.init) { g.fillStyle = 'rgba(220,230,255,.55)'; for (const r of [0, 2]) for (let c = 0; c < 20; c++) g.fillRect(10 + c * cw + 2, 8 + r * ch + 3, cw - 4, ch - 6); }
    else {
      g.fillStyle = o.lcdV < 4.5 ? 'rgba(235,242,255,.3)' : '#eef4ff'; g.font = `bold ${Math.round(ch * 0.78)}px ui-monospace, Consolas, monospace`; g.textBaseline = 'middle'; g.textAlign = 'center';
      for (let r = 0; r < 4; r++) for (let c = 0; c < 20; c++) { const s = L.rows[r][c]; if (s && s !== ' ') g.fillText(s, 10 + c * cw + cw / 2, 8 + r * ch + ch / 2 + 1); }
    }
  }
  p.refs.lcdTex.needsUpdate = true; p.refs.lcdMat.emissiveIntensity = on && L.backlight ? 0.75 : 0.1;
}
function visuals(o, dt, time) {
  const R = id => parts.get(id).refs;
  const lit = (m, on, k = 2.2) => { m.material.emissiveIntensity = on ? k : 0; };
  lit(R('esp').led2, o.espLed, 3);
  R('pumpS').diode.visible = R('pumpR').diode.visible = !!hw.faults.diodes; R('dht').cap.visible = !!hw.faults.cap;
  lit(R('relay').pwr, o.relaySig || o.relayWeak, 1.8); lit(R('relay').k1, o.led1); lit(R('relay').k2, o.led2);
  if (o.k1 !== prevK[0] || o.k2 !== prevK[1]) { click(); prevK = [o.k1, o.k2]; }
  lit(R('mq2').dled, o.mqLed); lit(R('flame').dled, o.flameLed);
  R('panel').leds.forEach(({ m, h }, i) => {
    const on = o.leds[i], k = o.ledDim[i] ? 0.35 : 1;
    m.emissiveIntensity = on ? 1.1 * k : 0; m.opacity = on ? 0.95 : 0.6; h.material.opacity = on ? 0.85 * k : 0; h.visible = !!on;
  });
  R('rgb').rgb.forEach(({ m, h }, i) => {
    const c = o.rgb[i], mx = Math.max(...c);
    h.visible = mx >= 0.03;
    if (mx < 0.03) { m.emissive.set('#000000'); m.color.set('#e8eef2'); h.material.opacity = 0; return; }
    C.setRGB(...eyeRGB(c), THREE.SRGBColorSpace);
    m.color.copy(C); m.emissive.copy(C); m.emissiveIntensity = 0.6 + 0.8 * mx; h.material.color.copy(C); h.material.opacity = 0.5 + 0.4 * mx;
  });
  if (lp.dirty !== indicators(o).map(x => x.name).join()) renderLedPanel(o);
  const ring = R('buzz').ring; ring.material.opacity = o.buzz ? 0.7 * (1 - (time * 3 % 1)) : 0; const s = 1 + (time * 3 % 1) * 1.2; ring.scale.set(s, s, s); ring.visible = !!o.buzz;
  if (buzzGain) buzzGain.gain.setTargetAtTime(o.buzz ? 0.05 : 0, audio.currentTime, 0.005);
  drawLcd(o);
  const pinsOn = pending ? 0.12 : 0;
  for (const [id, pin] of pinMap) {
    let op = pinsOn, col = '#36e2ff';
    if (id === hoverPin) op = 0.6;
    if (id === pending) { op = 0.85; col = '#ffd24a'; }
    if (tracePins && tracePins.has(id) && !id.startsWith('rail.')) { op = 0.55 + 0.3 * Math.sin(time * 5); col = '#7cff9a'; }
    if (flashT > 0 && flashPins.includes(id)) { op = 0.4 + 0.4 * Math.sin(time * 12); col = '#7cff9a'; }
    pin.hit.material.opacity = op; pin.hit.material.color.set(col); pin.hit.visible = op > 0; // a 0-opacity mesh still costs a draw call (raycasts ignore .visible)
  }
  if (flashT > 0) flashT -= dt;
}
let hudHtml = '';
function hud(o) {
  const b = (on, t) => `<span class="${on ? 'on' : ''}">${t} <b>${on ? 'ON' : 'off'}</b></span>`;
  const warn = [];
  if (world.dry > 0.5) warn.push('<span class="bad">Sprinkler pump running dry!</span>');
  if (world.overflow > 0.2) warn.push('<span class="bad">Tank overflowing!</span>');
  if (hw.issues.some(i => i.level === 'error')) warn.push('<span class="bad">Wiring errors: see Checks</span>');
  const spray = world.sprayL > 0 ? `<b>${world.sprayL.toFixed(2)} L</b> now` : `last <b>${world.lastSprayL.toFixed(2)} L</b>`;
  const html = `<span>Phase <b>${world.phase}</b> fire</span><span>Room <b>${world.temp.toFixed(1)} °C</b> · ${Math.round(world.hum)}%</span><span>Gas <b>${world.gasPpm} ppm</b></span><span>Tank <b>${Math.round(world.tank)}%</b> (${Math.round(world.tank * TANK_LITRES * 10)} mL)</span>${b(o.sprPump, 'Sprinkler pump')}<span>Sprayed ${spray}</span>${b(o.refPump, 'Refill pump')}${b(o.buzz, 'Buzzer')}${world.siphoningS ? '<span class="bad">Siphon: tank draining through the sprinkler tube (pump OFF)</span>' : ''}${world.siphoningR ? '<span class="bad">Siphon: tank filling through the refill tube (pump OFF)</span>' : ''}${warn.join('')}`;
  if (html !== hudHtml) { hudHtml = html; $('read').innerHTML = html; } // only touch the DOM when the text changed
  const fb = $('bFire'), ft = world.flameVisible ? 'Put out fire' : 'Ignite fire'; if (fb.textContent !== ft) fb.textContent = ft; fb.classList.toggle('on', world.flameVisible);
}

// ---------- LED indicator panel ----------
// which LEDs in each row are lit, e.g. Tank level -> [Blue]
const groupsLit = leds => LED_GROUPS.map(gr => ({ gr, lit: LED_SPEC.filter((l, i) => l.g === gr.key && leds[i]) }));
// name the colour an RGB LED is showing (intensities 0..1)
// colour names from the LED's red/green/blue light: yellow = red + ~20 % green, orange = red + ~6 % green
function rgbName([r, g, b]) {
  if (Math.max(r, g, b) < 0.05) return null;
  if (r >= 0.5 && b < 0.3) { const q = g / r; return q < 0.03 ? 'Red' : q < 0.13 ? 'Orange' : 'Yellow'; }
  return b >= g ? 'Blue' : 'Green';
}
// how it looks to the eye: we see green far brighter than red, so a little green already turns red yellow
const eyeRGB = ([r, g, b]) => { const e = [r, Math.min(1, g * 3.5), b], mx = Math.max(...e) || 1; return e.map(v => v / mx); };
const rgbCss = c => `rgb(${eyeRGB(c).map(v => Math.round(v * 255)).join(',')})`;
// what each of the 5 indicators shows right now, for either LED build
function indicators(o) {
  if (options.leds === 'rgb') return LED_GROUPS.map((gr, i) => {
    const c = o.rgb[i], n = rgbName(c), spec = n && LED_SPEC.find(l => l.g === gr.key && l.name === n);
    return { gr, name: n, css: n ? rgbCss(c) : '', label: n ? (spec ? spec.label : 'not in spec') : gr.off };
  });
  return groupsLit(o.leds).map(({ gr, lit }) => ({ gr, name: lit.length ? lit.map(l => l.name).join('+') : null, css: lit.length ? lit[0].color : '', label: lit.length ? lit.map(l => l.label).join(' + ') : gr.off }));
}
const lp = { dirty: '' };
function renderLedPanel(o) {
  const ind = o ? indicators(o) : LED_GROUPS.map(gr => ({ gr, name: null, css: '', label: gr.off }));
  lp.dirty = ind.map(x => x.name).join();
  $('leds').innerHTML = ind.map(({ gr, name, css, label }) =>
    `<li><i class="ld" style="${css ? `background:${css};box-shadow:0 0 10px ${css}` : ''}"></i><span>${gr.name}</span><span class="lm">${name ? `${name} · ${label}` : `off · ${label}`}</span></li>`).join('');
}
$('lpToggle').onclick = () => { const p = $('ledpanel'); p.classList.toggle('closed'); $('lpToggle').setAttribute('aria-expanded', !p.classList.contains('closed')); };
// small screens: fold the LED panel and the controls so the 3D view stays visible (also when the window is resized)
const narrow = matchMedia('(max-width: 700px)'), phone = matchMedia('(max-width: 600px)');
const fitSmall = () => {
  $('ledpanel').classList.toggle('closed', narrow.matches);
  $('hud').classList.toggle('closed', phone.matches); $('hudToggle').setAttribute('aria-expanded', !phone.matches); $('hudToggle').textContent = phone.matches ? 'Controls ▸' : 'Controls ▾';
};
narrow.addEventListener('change', fitSmall); phone.addEventListener('change', fitSmall); fitSmall();
// ---------- phones: bottom navigation + slide-up sheets (Guide, Simulate, Code, View) and a Run button ----------
{
  const SHEETS = { guide: '.panel.left', sim: '#hud', code: '.panel.right', view: 'header.top .tools', ask: '#askPanel' };
  const setSheet = name => {
    const cur = document.body.dataset.sheet || '', next = name === cur ? '' : name;
    document.body.dataset.sheet = next;
    for (const [k, sel] of Object.entries(SHEETS)) document.querySelector(sel).classList.toggle('msheet-on', k === next);
    document.querySelectorAll('#mnav [data-sheet]').forEach(b => { b.classList.toggle('on', b.dataset.sheet === next); b.setAttribute('aria-pressed', b.dataset.sheet === next); });
  };
  document.querySelectorAll('#mnav [data-sheet]').forEach(b => b.onclick = () => setSheet(b.dataset.sheet));
  window.__setSheet = setSheet;
  for (const [k, sel] of Object.entries(SHEETS)) {
    if (k === 'ask') continue; // has its own close button
    const x = document.createElement('button'); x.className = 'mclose'; x.setAttribute('aria-label', 'Close'); x.textContent = '✕'; x.onclick = () => setSheet(k);
    document.querySelector(sel).appendChild(x);
  }
  narrow.addEventListener('change', () => { if (!narrow.matches) setSheet(''); });
  // closing the sheet when another page opens
  document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => { if (document.body.dataset.sheet) setSheet(''); }));
  // page switcher: on phones the tab strip is too wide, so it folds to the current page; tap it for the list
  const psw = document.querySelector('.pagesw');
  const closePsw = () => { psw.classList.remove('open'); };
  psw.addEventListener('click', e => {
    if (!narrow.matches || !e.target.closest('[data-page]')) return;
    if (!psw.classList.contains('open')) { e.stopImmediatePropagation(); e.preventDefault(); psw.classList.add('open'); if (document.body.dataset.sheet) setSheet(''); return; }
    closePsw(); // a page button: its own handler opens the page
  }, true);
  addEventListener('pointerdown', e => { if (psw.classList.contains('open') && !psw.contains(e.target)) closePsw(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') closePsw(); });
  narrow.addEventListener('change', closePsw);
  // first-visit tips on phones (the desktop hint doesn't fit)
  try { $('mhint').hidden = !!localStorage.getItem('fireguard-mhint'); } catch { $('mhint').hidden = false; }
  $('mhintX').onclick = () => { $('mhint').hidden = true; try { localStorage.setItem('fireguard-mhint', '1'); } catch { } };
  // the folded LED panel is a row of dots on phones: tap it to see the names
  $('ledpanel').addEventListener('click', e => { if (narrow.matches && $('ledpanel').classList.contains('closed') && !e.target.closest('#lpToggle')) $('lpToggle').click(); });
  const fab = $('mRun');
  fab.onclick = () => (rt.state === 'running' ? $('stop') : $('run')).click();
  new MutationObserver(() => { const on = $('status').classList.contains('running'); fab.textContent = on ? '■ Stop' : '▶ Run'; fab.classList.toggle('running', on); fab.setAttribute('aria-label', on ? 'Stop the sketch' : 'Upload and run the sketch'); }).observe($('status'), { attributes: true, childList: true });
}
$('hudToggle').onclick = () => { const c = $('hud').classList.toggle('closed'); $('hudToggle').setAttribute('aria-expanded', !c); $('hudToggle').textContent = c ? 'Controls ▸' : 'Controls ▾'; };
renderLedPanel();

// ---------- Ask panel + wiring demos ----------
// A demo walks through the wires of one guide step: the camera flies to each connection, the wire is spotlighted
// and its two pins pulse, with a caption. Missing wires are added as it goes (and can be undone at the end).
const askEl = $('askPanel'), demobar = $('demobar');
function setAsk(open) {
  if (narrow.matches) { window.__setSheet(open ? 'ask' : ''); askEl.hidden = false; }
  else askEl.hidden = !open;
  $('askFab').setAttribute('aria-expanded', open);
  if (open) setTimeout(() => askEl.querySelector('input').focus({ preventScroll: true }), 50);
}
$('askFab').onclick = () => setAsk(askEl.hidden || (narrow.matches && document.body.dataset.sheet !== 'ask'));
$('askClose').onclick = () => setAsk(false);
narrow.addEventListener('change', () => { askEl.hidden = !narrow.matches; });
askEl.hidden = !narrow.matches;
let demo = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function stopDemo() { if (demo) { demo.stop = true; if (demo.lid && layout === 'ours') setLidOpen(false); } demo = null; demobar.hidden = true; clearTrace(); selWire(null); }
async function playDemo(step) {
  stopDemo();
  showPage('bench'); insp.close(false); selPart = null; selbar.style.display = 'none'; pending = null; wires.showBand(null);
  if (narrow.matches) window.__setSheet(''); else askEl.hidden = true;
  const me = demo = { stop: false, added: [] }, list = step.wires.filter(([a, b]) => pinMap.has(a) && pinMap.has(b));
  const bar = (html, btns = '', prog = 0) => { demobar.innerHTML = `<div class="dtxt">${html}</div><div class="dbtns">${btns}<button class="sm" data-d="stop">${me.done ? 'Close' : '■ Stop'}</button></div><i class="dprog" style="width:${Math.round(prog * 100)}%"></i>`; demobar.hidden = false; };
  demobar.onclick = e => {
    const k = e.target.closest('[data-d]')?.dataset.d; if (!k) return;
    if (k === 'stop') stopDemo();
    if (k === 'replay') playDemo(step);
    if (k === 'undo') { for (const id of me.added) if (hw.wires.some(w => w.id === id)) { hw.wires = hw.wires.filter(w => w.id !== id); wires.remove(id); } changed(); stopDemo(); notice('The wires the demo added were removed.'); }
  };
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  bar(`<b>${esc(step.title || 'Demo')}</b> <span class="mu">· ${list.length} connection${list.length === 1 ? '' : 's'}</span>`);
  // Control box: the closed lid (LCD, LED board) sits over the pins, so open it while the demo runs
  const box = layout === 'ours';
  if (box && lidTo === 0) { setLidOpen(true); me.lid = true; }
  await sleep(box ? 1100 : 700);
  for (let i = 0; i < list.length && !me.stop; i++) {
    const [a, b, c] = list[i];
    let w = hw.wires.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a)) || hw.wires.find(x => (x.a === a && same(x.b, b)) || (x.b === a && same(x.a, b)) || (x.a === b && same(x.b, a)) || (x.b === b && same(x.a, a)));
    let note = '';
    if (!w && !same(a, b)) { addWire(a, b, c, true); hw.rebuild(); w = hw.wires.find(x => x.a === a && x.b === b); if (w) { me.added.push(w.id); note = ' <span class="dnew">added</span>'; } }
    // camera: look at the middle of the two pins from the current direction, far enough to see both
    pinMap.get(a).anchor.getWorldPosition(A); pinMap.get(b).anchor.getWorldPosition(B);
    const mid = A.clone().add(B).multiplyScalar(0.5), span = A.distanceTo(B);
    // in the box look down from above the front (walls and the lid hide pins from low angles); elsewhere keep the user's view direction
    const dir = box ? new THREE.Vector3(0.12, 1, 0.7).normalize() : S.camera.position.clone().sub(S.controls.target).normalize();
    // the simulator panel covers the bottom of the 3D view: back off to fit both ends in what is visible, and aim lower
    const H = canvas.clientHeight || 1, hudPx = Math.min(($('hud').offsetHeight || 0) + 20, H * 0.45), fwd = dir.clone().negate();
    const dist = Math.min(900, Math.max(140, span * 1.6 / Math.min(1, S.camera.aspect) * H / (H - hudPx))); // portrait screens need more distance too
    const upS = new THREE.Vector3().crossVectors(new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize(), fwd).normalize();
    const shift = upS.multiplyScalar(-(2 * dist * Math.tan(THREE.MathUtils.degToRad(S.camera.fov / 2)) / H) * hudPx / 2);
    const look = mid.clone().add(shift);
    S.flyTo(look.clone().add(dir.multiplyScalar(dist)), look);
    if (w) traceWire(w.id); else { clearTrace(); flash([a, b]); }
    bar(`<span class="dstep">${i + 1}/${list.length}</span> <i class="wdot" style="background:${c || '#9aa3ab'}"></i><b>${esc(pinName(a))}</b> → <b>${esc(pinName(b))}</b>${note}`, '', (i + 1) / list.length);
    await sleep(2400);
  }
  if (me.stop) return;
  if (me.added.length) changed();
  me.done = true; clearTrace();
  bar(`<b>Done:</b> ${esc(step.title || '')}${me.added.length ? ` <span class="mu">· ${me.added.length} wire${me.added.length === 1 ? '' : 's'} added to your bench</span>` : ''}`,
    `<button class="sm" data-d="replay">↻ Replay</button>${me.added.length ? '<button class="sm" data-d="undo">Undo added wires</button>' : ''}`);
}
const assistant = createAssistant({
  parts: () => [...parts.values()].filter(isActive).map(p => ({ id: p.id, name: p.def.name, short: p.def.short, info: p.def.info })),
  steps: G, pinName, play: playDemo,
  showPart: id => { setAsk(false); showPage('bench'); selectPart(id, true); },
  showPage: name => { setAsk(false); showPage(name); },
  // what is on screen now, so "what is this" and "why is my pump off" can be answered
  state: () => {
    let wired = 0, total = 0; const missing = [];
    for (const st of G()) { const n = st.wires.filter(([a, b]) => same(a, b)).length; wired += n; total += st.wires.length; if (n < st.wires.length) missing.push(st.title); }
    const page = document.querySelector('.pagesw [data-page].on');
    return { part: insp.current || selPart || null, page: page ? page.dataset.page : 'bench', layout, running: rt.state === 'running', wired, total, missing, hud: ($('hud').textContent || '').replace(/\s+/g, ' ').trim() };
  },
  // a page's text for the AI's notes (rendered once if it was never opened)
  pageEl: name => {
    const id = { cal: 'calPage', test: 'testPage', shop: 'shopPage', layout: 'layoutPage', crit: 'critPage' }[name], el = id && $(id);
    if (!el) return null;
    if (!el.textContent.trim()) { if (name === 'cal') cal.render(); else if (name === 'test') testPage.render(); else if (name === 'shop') shop.render(); else if (name === 'layout') layoutPage.render(); else return null; }
    return el;
  },
});

// ---------- data log (before / during / after the fire) ----------
const LOG = [];
let lastLogVt = -1e9, lastSig = '';
function maybeLog(o) {
  const ind = indicators(o), leds = ind.map(x => x.name || 'off'), pix = ind.map(x => x.css);
  const sig = [world.phase, o.sprPump, o.refPump, o.buzz, world.flameVisible, ...leds].join();
  if (rt.vt - lastLogVt < 1000 && sig === lastSig) return;
  lastLogVt = rt.vt; lastSig = sig;
  const row = { t: rt.vt / 1000, phase: world.phase, temp: +world.temp.toFixed(1), hum: Math.round(world.hum), gas: world.gasPpm, flame: world.flameVisible, tank: Math.round(world.tank),
    spr: o.sprPump, ref: o.refPump, sprayed: +(world.sprayL || world.lastSprayL).toFixed(2), leds, pix, buzz: o.buzz };
  LOG.push(row); if (LOG.length > 5000) LOG.shift();
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${clock(rt.vt)}</td><td>${row.phase}</td><td>${row.temp} °C</td><td>${row.hum}%</td><td>${row.gas} ppm</td><td>${row.flame ? 'yes' : 'no'}</td><td>${row.tank}%</td><td>${row.spr ? 'ON' : 'off'}</td><td>${row.ref ? 'ON' : 'off'}</td><td>${row.sprayed} L</td><td>${row.pix.map((c, i) => `<i class="c" style="background:${c || '#2a333b'}" title="${row.leds[i]}"></i>`).join('')} ${row.leds.join('·')}</td><td>${row.buzz ? 'ON' : 'off'}</td>`;
  const body = $('logBody'); body.prepend(tr); while (body.rows.length > 400) body.deleteRow(400);
  logChartDirty = true;
}
let logChartDirty = false;
function drawLogChart() {
  logChartDirty = false;
  const cv = $('logChart'), g = cv.getContext('2d'), W = cv.width, H = cv.height, P = 34;
  g.fillStyle = '#0d1216'; g.fillRect(0, 0, W, H);
  const rows = LOG.slice(-600); if (rows.length < 2) { g.fillStyle = '#8ea2b0'; g.font = '14px system-ui'; g.fillText('Run the sketch to start logging.', P, H / 2); renderPhases(); return; }
  const t0 = rows[0].t, t1 = rows.at(-1).t || 1, X = t => P + (t - t0) / Math.max(1, t1 - t0) * (W - P - 10), Y = (v, max) => H - 22 - v / max * (H - 40);
  for (const r of rows) if (r.phase === 'during') { g.fillStyle = 'rgba(255,122,47,.13)'; g.fillRect(X(r.t) - 2, 8, 4, H - 30); }
  g.strokeStyle = '#2a3640'; g.fillStyle = '#8ea2b0'; g.font = '11px system-ui'; g.lineWidth = 1;
  for (const v of [0, 20, 40, 60, 80]) { g.beginPath(); g.moveTo(P, Y(v, 90)); g.lineTo(W - 10, Y(v, 90)); g.stroke(); g.fillText(v + '°', 4, Y(v, 90) + 4); }
  const line = (f, max, col) => { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); rows.forEach((r, i) => { const x = X(r.t), y = Y(f(r), max); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); };
  line(r => r.temp, 90, '#ff7a2f'); line(r => r.tank, 111, '#36b7ff');
  g.fillStyle = '#ff7a2f'; g.fillText('Temperature °C', P + 4, 16); g.fillStyle = '#36b7ff'; g.fillText('Tank %', P + 110, 16); g.fillStyle = 'rgba(255,160,110,.9)'; g.fillText('shaded = fire burning', P + 170, 16);
  g.fillStyle = '#8ea2b0'; g.fillText(clock(t0 * 1000), P, H - 6); g.fillText(clock(t1 * 1000), W - 50, H - 6);
  renderPhases();
}
function renderPhases() {
  const ph = p => { const r = LOG.filter(x => x.phase === p); if (!r.length) return '—'; const ts = r.map(x => x.temp); return `${Math.min(...ts)}–${Math.max(...ts)} °C · ${r.length} rows`; };
  $('phases').innerHTML = ['before', 'during', 'after'].map(p => `<div class="${world.phase === p ? 'on' : ''}"><b>${p} fire</b>${ph(p)}</div>`).join('');
}
$('logClr').onclick = () => { LOG.length = 0; $('logBody').innerHTML = ''; drawLogChart(); };
$('logCsv').onclick = () => {
  const head = 'time_s,phase,temp_c,humidity_pct,gas_ppm,flame,tank_pct,sprinkler,refill,sprayed_l,led_sprinkler,led_refill,led_tank,led_fire_class,led_fume,buzzer';
  const csv = [head, ...LOG.map(r => [r.t.toFixed(1), r.phase, r.temp, r.hum, r.gas, r.flame ? 1 : 0, r.tank, r.spr ? 1 : 0, r.ref ? 1 : 0, r.sprayed, ...r.leds, r.buzz ? 1 : 0].join(','))].join('\n');
  download(new Blob([csv], { type: 'text/csv' }), 'fire-guard-log.csv');
};
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
drawLogChart();

// ---------- video + screenshot for the documentation ----------
let rec = null;
$('rec').onclick = () => {
  if (rec) { rec.stop(); return; }
  const stream = canvas.captureStream(30), chunks = [];
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  try { rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined); } catch { alert('Video recording is not supported in this browser.'); return; }
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => { download(new Blob(chunks, { type: 'video/webm' }), `fire-guard-simulation-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`); rec = null; $('rec').classList.remove('recording'); $('rec').textContent = '● Record'; };
  rec.start(500); $('rec').classList.add('recording'); $('rec').textContent = '■ Stop recording';
};
$('shot').onclick = () => { S.render(); canvas.toBlob(b => download(b, 'fire-guard-3d.png')); };

// ---------- live wire glow: signal wires (not power) light up while they are HIGH ----------
let glowOn = true;
function liveHigh() {
  const cache = new Map();
  return w => {
    const root = hw.net.of.get(w.a);
    if (!cache.has(root)) { const v = hw.netV(w.a); cache.set(root, v != null && v > 1.6 && hw.supplies(w.a).size === 0); }
    return cache.get(root);
  };
}
$('bGlow').onclick = e => { glowOn = !glowOn; e.currentTarget.setAttribute('aria-pressed', glowOn); e.currentTarget.textContent = glowOn ? 'Wire glow on' : 'Wire glow off'; };

// ---------- main loop ----------
let testDriving = false;
let last = performance.now(), hudT = 0;
// Render on demand: the simulation runs every frame, but the 3D view is only redrawn while something moves
// (camera, input, fire, pumps, particles, animations) or the scene's state changed, plus a slow heartbeat.
// Nothing is drawn while another page (Calibration, Tests, ...) covers the 3D view. Low quality also caps the frame rate.
const appEl = document.querySelector('main.app'), stageEl = document.querySelector('.stage');
// keep the trace bar just above the simulation controls, however tall they are
new ResizeObserver(() => document.documentElement.style.setProperty('--hudh', $('hud').offsetHeight + 'px')).observe($('hud'));
let lastWork = 0, lastRender = 0, wakeUntil = 0, sceneSig = '';
function wake(sec = 1.5) { wakeUntil = Math.max(wakeUntil, performance.now() + sec * 1000); }
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchstart', 'touchmove', 'keydown']) addEventListener(ev, () => wake(), { passive: true, capture: true });
S.controls.addEventListener('change', () => wake());
const sceneKey = (o, wsig) => JSON.stringify(o) + lcdKey + wsig + canvas.width + 'x' + canvas.height + '|' + Math.round(world.tank * 10) + hoverPin + pending + selPart + layout + glowOn;
const step = sec => {
  const o = hw.evaluate(); world.sprPump = o.sprPump; world.refPump = o.refPump;
  const f = hw.faults; world.siphonS = !!f.siphonS; world.holeS = !!f.holeS; world.siphonR = !!f.siphonR; world.holeR = !!f.holeR;
  world.step(sec); if (rt.state === 'running') maybeLog(o);
};
function frame(now) {
  requestAnimationFrame(frame);
  const Q = quality.tier;
  if (Q.fps && now - lastWork < 1000 / Q.fps - 4) return; // frame-rate cap (low quality)
  lastWork = now;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!testDriving) { if (rt.state === 'running') rt.advance(dt * 1000 * speed, step); else step(dt * speed); } // a self-test drives time itself
  const o = hw.evaluate(), t = now / 1000;
  lastO = o; o.ping = hw.lastPing && performance.now() - hw.lastPing < 120;
  stepLayout(dt);
  const show3d = !appEl.hidden;
  if (show3d) {
    visuals(o, dt, t); const moving = S.dio.update(world, o, dt, t); insp.frame(t);
    const wsig = wires.update(t, glowOn ? liveHigh() : null); S.tick(dt);
    const sig = sceneKey(o, wsig);
    if (moving || sig !== sceneSig || now < wakeUntil || S.flying || layoutAnim || tracePins || flashT > 0 || insp.current || rec || o.buzz || o.ping || now - lastRender >= Q.idleEvery * 1000) {
      sceneSig = sig; lastRender = now; S.render();
    }
  }
  if ((hudT -= dt) <= 0) { hudT = Q.hudEvery; setStatus();
    // the help text steps aside while a part / wire bar or a trace is showing, so they never overlap
    stageEl.classList.toggle('busy', selbar.style.display === 'flex' || tracebar.style.display === 'flex' || !!pending || !demobar.hidden || !askEl.hidden && !narrow.matches);
    stageEl.classList.toggle('demoing', !demobar.hidden); if (show3d) { hud(o); insp.update(); } if (logChartDirty && $('tab-log').classList.contains('on')) drawLogChart(); }
}
renderGuide(); renderChecks();
document.querySelectorAll('[data-layout]').forEach(b => b.onclick = () => {
  if (b.dataset.layout === layout || layoutAnim) return;
  insp.close(false); clearTrace();
  setLayout(b.dataset.layout);
  S.goto(b.dataset.layout === 'assembled' ? 'house' : b.dataset.layout === 'ours' ? 'ours' : 'bench');
  notice(b.dataset.layout === 'ours' ? 'Control box: your real box. Two breadboards with the ESP32 across the gap (it is too wide for one), relay and battery on the left, servo shield in front, LCD and RGB LEDs on the open lid, sensors and buzzer in the house. Same pins, same wires.' : b.dataset.layout === 'assembled' ? 'Assembled: DHT22 and MQ-2 sit under drip shields on the back wall, the flame sensor looks in through a window from outside, so the sprinkler can’t wet them. Wires stay connected.' : 'Bench layout: everything laid out flat for wiring. Drag boards to rearrange.');
});
setLayout(layout, false);

// ---------- Reset: every board back to its default spot + the default wiring (code is kept) ----------
function resetAll() {
  if (layoutAnim) return;
  insp.close(false); clearTrace(); selWire(null); selPart = null; selbar.style.display = 'none'; pending = null; wires.showBand(null);
  for (const p of parts.values()) {
    const [x, z, ry = 0] = p.def.pos;
    p.bench = { x, z, ry };
    if (p.def.fixed) continue;
    p.group.position.set(x, (p.def.mount && p.def.mount.y) || 0, z);
    p.group.quaternion.setFromEuler(new THREE.Euler(0, ry, 0));
    p.group.updateMatrixWorld(true);
  }
  wires.clear(); hw.wires = []; hw.rebuild(); // rebuild first, or the old connections would make every guide wire look "already done"
  for (const st of G()) for (const [a, b, c] of st.wires) if (hw.net.of.get(a) !== hw.net.of.get(b)) { addWire(a, b, c, true); hw.rebuild(); }
  setLayout(layout, false); // re-applies the current layout (sensors in the house when assembled) and re-routes every wire
  changed();
  S.goto(layout === 'assembled' ? 'house' : layout === 'ours' ? 'ours' : 'bench');
  notice('Reset: every board is back in its default spot with the default wiring. Your code was not changed.');
}
$('resetAll').onclick = () => { if (confirm('Reset every board and wire to the default layout?\n\nThis replaces your current wiring and board positions (in both Bench layout and Assembled). Your code is kept.')) resetAll(); };
if (migrated.length) { compileMsg(`<span class="w">Updated your saved project: ${esc(migrated.join('; '))}.</span>`); save(); }
requestAnimationFrame(frame);
// handy for debugging in the console: __fg.simulate(5000) runs 5 s of virtual time without rendering
window.__fg = {
  hw, world, rt, parts, run, S, wires, insp, editor, oldSketch: saved.oldCode, overlapping, addWire, removeWire, changed,
  setLayout, finishLayout, resetAll, assistant, playDemo, stopDemo, traceWire, traceNet, clearTrace, LOG, save,
  get layout() { return layout; }, get layoutBusy() { return !!layoutAnim; }, get encl() { return encl; },
  stepLayout: dt => stepLayout(dt), // lets tests finish the layout animation without waiting for frames
  set testDriving(v) { testDriving = v; },
  setOption, indicators, get options() { return options; }, shop, showPage, selectPart, cal, testPage, get criteria() { return critPage || (critPage = createCriteriaPage({ page: $('critPage'), fg: window.__fg })); }, renderFaults, nvs, serialSend, get panels() { return panels; }, // a self-test sets this so the animation loop stops advancing time on its own
  simulate: async ms => { testDriving = true; while (rt.busy) await new Promise(r => setTimeout(r, 0)); for (let t = 0; t < ms; t += 50) { if (rt.state === 'running') await rt.advance(50, step); else step(0.05); } const o = hw.evaluate(); visuals(o, 0.05, performance.now() / 1000); S.dio.update(world, o, 0.05, performance.now() / 1000); wires.update(performance.now() / 1000, null); S.render(); return o; } };
