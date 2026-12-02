// Renderer, camera, bench, the diorama (water source, tank, house) and its animations.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mat, box, cyl, shadow, canvasTex, txt, softSprite, tag, BLACK } from './helpers.js';
import { TANK_HEIGHT_MM, TANK_FACE_MM, waterDepthMm } from './world.js';
import { quality } from './quality.js';
import { isTouchpad, px } from './wheel.js';

export const VIEWS = {
  bench: { pos: [10, 340, 370], target: [20, 0, 50] },
  diorama: { pos: [-10, 330, 190], target: [-20, 30, -300] },
  top: { pos: [0, 560, 60], target: [0, 0, -40] },
  esp: { pos: [0, 95, 95], target: [0, 0, 0] },
  leds: { pos: [105, 200, 300], target: [105, 5, 80] },
  pumps: { pos: [-60, 150, 10], target: [-95, 5, -170] },
  house: { pos: [105, 150, -110], target: [108, 40, -322] },
  ours: { pos: [10, 330, 360], target: [15, 0, 70] },
};

export function createScene(host) {
  const Q0 = quality.tier;
  const renderer = new THREE.WebGLRenderer({ antialias: Q0.antialias, powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1a2027');
  scene.fog = new THREE.Fog('#1a2027', 1400, 2600);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(38, 1, 10, 4000); // tighter near/far = more depth precision, less flicker
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = 1.48; controls.minDistance = 30; controls.maxDistance = 1800;
  controls.zoomToCursor = true; // scroll zooms towards whatever is under the mouse, so you rarely need to pan far
  controls.panSpeed = 1.2;
  controls.screenSpacePanning = true;

  scene.add(new THREE.HemisphereLight('#dfe9f5', '#3a3026', 0.35));
  const sun = new THREE.DirectionalLight('#fff4e6', 1.5);
  sun.position.set(260, 600, 320); sun.castShadow = true;
  sun.shadow.mapSize.set(Q0.shadowMap, Q0.shadowMap); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  Object.assign(sun.shadow.camera, { left: -420, right: 420, top: 420, bottom: -420, near: 50, far: 1600 });
  scene.add(sun);

  // table + cutting mat
  const table = box(scene, 820, 30, 700, mat('#7a5a3c', { roughness: 0.8 }), -10, -30, -140); table.castShadow = false;
  const matTex = canvasTex(560, 280, g => {
    g.fillStyle = '#2f6b4f'; g.fillRect(-280, -140, 560, 280);
    g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 0.5;
    for (let x = -280; x <= 280; x += 10) { g.beginPath(); g.moveTo(x, -140); g.lineTo(x, 140); g.stroke(); }
    for (let z = -140; z <= 140; z += 10) { g.beginPath(); g.moveTo(-280, z); g.lineTo(280, z); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 0.8;
    for (let x = -250; x <= 250; x += 50) { g.beginPath(); g.moveTo(x, -140); g.lineTo(x, 140); g.stroke(); }
    txt(g, 'FIRE GUARD WORKBENCH', -200, 128, 7, 'rgba(255,255,255,.35)', 'left', 800);
  }, 3);
  const matMesh = new THREE.Mesh(new THREE.PlaneGeometry(560, 280), new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.9 }));
  matMesh.rotation.x = -Math.PI / 2; matMesh.position.set(20, 0.2, 10); matMesh.receiveShadow = true; scene.add(matMesh);

  const dio = buildDiorama(scene);

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  // quality tier: pixel ratio + shadows can change live (the Quality menu); antialiasing needs a reload
  function applyQuality(q) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, q.maxDpr));
    if (renderer.shadowMap.enabled !== q.shadows) {
      renderer.shadowMap.enabled = q.shadows; sun.castShadow = q.shadows;
      scene.traverse(o => { for (const m of o.material ? [].concat(o.material) : []) m.needsUpdate = true; }); // shaders change with/without shadows
    }
    resize();
  }
  applyQuality(Q0);

  let fly = null;
  // the moment you grab the camera (any button) or scroll, any fly-to animation stops
  controls.addEventListener('start', () => { fly = null; });
  renderer.domElement.addEventListener('pointerdown', () => { fly = null; }, { capture: true });
  renderer.domElement.addEventListener('wheel', () => { fly = null; }, { capture: true, passive: true });
  // Touchpad: two-finger swipe pans, Shift + swipe orbits, pinch zooms (pinch arrives as ctrl+wheel, which
  // OrbitControls already zooms smoothly towards the cursor). A mouse wheel still zooms as before.
  const sph = new THREE.Spherical(), off = new THREE.Vector3(), right = new THREE.Vector3(), upV = new THREE.Vector3();
  renderer.domElement.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey || !isTouchpad(e)) return; // pinch / mouse wheel: OrbitControls zooms
    e.preventDefault(); e.stopImmediatePropagation();
    const dx = px(e, e.deltaX), dy = px(e, e.deltaY), h = Math.max(1, renderer.domElement.clientHeight);
    off.copy(camera.position).sub(controls.target);
    if (e.shiftKey || e.altKey) {
      // Shift turns vertical scrolling into deltaX on some systems, so use both axes for turning around
      sph.setFromVector3(off);
      sph.theta += (e.shiftKey && !dx ? dy : dx) * 2 * Math.PI / h * 0.5;
      if (!(e.shiftKey && !dx)) sph.phi = Math.min(controls.maxPolarAngle, Math.max(0.05, sph.phi + dy * 2 * Math.PI / h * 0.5));
      off.setFromSpherical(sph); camera.position.copy(controls.target).add(off);
    } else {
      const k = 2 * off.length() * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / h; // world mm per screen pixel at the target
      right.setFromMatrixColumn(camera.matrix, 0); upV.setFromMatrixColumn(camera.matrix, 1);
      off.copy(right).multiplyScalar(dx * k).addScaledVector(upV, -dy * k);
      camera.position.add(off); controls.target.add(off);
    }
    controls.update();
  }, { capture: true, passive: false });
  // Safari on a Mac sends pinches as gesture events: zoom with them too (and keep the page itself from zooming)
  let g0 = 1;
  renderer.domElement.addEventListener('gesturestart', e => { e.preventDefault(); g0 = 1; fly = null; });
  renderer.domElement.addEventListener('gesturechange', e => {
    e.preventDefault(); const f = e.scale / g0; g0 = e.scale;
    off.copy(camera.position).sub(controls.target);
    off.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, off.length() / f)));
    camera.position.copy(controls.target).add(off); controls.update();
  });
  function goto(name) {
    const v = VIEWS[name]; if (!v) return;
    fly = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...v.pos), t1: new THREE.Vector3(...v.target) };
  }
  function focus(obj, dist = 140) {
    const c = new THREE.Vector3(); obj.getWorldPosition(c);
    const dir = camera.position.clone().sub(controls.target).normalize();
    fly = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: c.clone().add(dir.multiplyScalar(dist)), t1: c };
  }
  function flyTo(pos, target) { fly = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone() }; }
  function tick(dt) {
    if (fly) {
      fly.t = Math.min(1, fly.t + dt * 1.6); const e = 1 - Math.pow(1 - fly.t, 3);
      camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e);
      if (fly.t >= 1) fly = null;
    }
    controls.update();
  }
  camera.position.set(...VIEWS.bench.pos); controls.target.set(...VIEWS.bench.target);
  return { renderer, scene, camera, controls, dio, goto, focus, flyTo, tick, applyQuality, get flying() { return !!fly; }, render: () => renderer.render(scene, camera) };
}

// ---------------- diorama ----------------
function buildDiorama(scene) {
  const Y0 = 6, g = new THREE.Group(); scene.add(g);
  box(g, 540, Y0, 250, mat('#5f8b45', { roughness: 0.95 }), -30, 0, -300);
  const label = (text, x, z) => {
    const t = canvasTex(80, 14, c => { c.fillStyle = 'rgba(15,20,25,.75)'; c.beginPath(); c.roundRect(-40, -7, 80, 14, 4); c.fill(); txt(c, text, 0, 0, 7, '#e8eef3'); }, 6);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(80, 14), new THREE.MeshBasicMaterial({ map: t, transparent: true })); m.rotation.x = -Math.PI / 2; m.position.set(x, Y0 + 0.3, z); g.add(m);
  };
  const glass = new THREE.MeshStandardMaterial({ color: '#cfe8f7', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
  const waterMat = new THREE.MeshStandardMaterial({ color: '#2b8fd6', transparent: true, opacity: 0.72, roughness: 0.1 });

  // water source basin
  const B = { x: -175, z: -300, w: 90, d: 70, h: 45 };
  box(g, B.w, 3, B.d, mat('#d9dde2'), B.x, Y0, B.z);
  for (const [w, d, x, z] of [[B.w, 3, 0, -B.d / 2], [B.w, 3, 0, B.d / 2], [3, B.d, -B.w / 2, 0], [3, B.d, B.w / 2, 0]]) box(g, w, B.h, d, mat('#d9dde2', { roughness: 0.4 }), B.x + x, Y0, B.z + z);
  box(g, B.w - 6, 34, B.d - 6, waterMat, B.x, Y0 + 3, B.z);
  label('WATER SOURCE', B.x, B.z + 60);

  // tank
  // Tall tank read from above by the HC-SR04 (on a bracket over the rim); FULL = water depth when full.
  // The diorama is drawn smaller than life: the real tank is scaled so the sensor face stays under its bracket plate.
  const VIS = 93.4 / TANK_FACE_MM, FACE = TANK_FACE_MM * VIS, DEPTH = pct => waterDepthMm(pct) * VIS;  // 0 % still covers the pump
  const T = { x: -60, z: -300, r: 40, h: 3 + TANK_HEIGHT_MM * VIS };
  const tankWall = shadow(new THREE.Mesh(new THREE.CylinderGeometry(T.r, T.r, T.h, 48, 1, true), glass)); tankWall.position.set(T.x, Y0 + T.h / 2, T.z); tankWall.castShadow = false; g.add(tankWall);
  cyl(g, T.r + 1, 3, mat('#9aa3ab'), T.x, Y0, T.z, 48);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(T.r, 1.2, 8, 48), mat('#9aa3ab')); rim.rotation.x = Math.PI / 2; rim.position.set(T.x, Y0 + T.h, T.z); g.add(rim);
  const wgeo = new THREE.CylinderGeometry(T.r - 1.5, T.r - 1.5, 1, 48); wgeo.translate(0, 0.5, 0);
  const tankWater = new THREE.Mesh(wgeo, waterMat); tankWater.position.set(T.x, Y0 + 3, T.z); g.add(tankWater);
  for (const [f, n] of [[1 / 3, '1/3'], [2 / 3, '2/3'], [1, 'FULL']]) {
    const y = Y0 + 3 + DEPTH(f * 100);
    const tick = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 1), mat('#e9eef2')); tick.position.set(T.x - 4, y, T.z + T.r + 0.5); g.add(tick);
    const tt = canvasTex(24, 8, c => txt(c, n, -12, 0, 6, '#e9eef2', 'left'), 6);
    const tm = new THREE.Mesh(new THREE.PlaneGeometry(24, 8), new THREE.MeshBasicMaterial({ map: tt, transparent: true })); tm.position.set(T.x + 18, y, T.z + T.r + 1); g.add(tm);
  }
  label('TANK', T.x, T.z + 60);
  // bracket across the rim that holds the HC-SR04 above the water, and its ping (a faint sound cone)
  const brMat = mat('#e9e4d8', { roughness: 0.6 }), usGroup = new THREE.Group(); g.add(usGroup); // only in the HC-SR04 build
  box(usGroup, 2 * T.r + 8, 3, 6, brMat, T.x, Y0 + T.h, T.z - 14);
  for (const sx of [-1, 1]) box(usGroup, 3, 120 - (Y0 + T.h + 3), 3, brMat, T.x + sx * 19, Y0 + T.h + 3, T.z - 12);
  box(usGroup, 46, 2, 26, brMat, T.x, 118, T.z - 1); // the sensor hangs under this plate
  const coneGeo = new THREE.CylinderGeometry(4, 15, 1, 24, 1, true); coneGeo.translate(0, -0.5, 0);
  const pingMat = new THREE.MeshBasicMaterial({ color: '#7fe3ff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const beams = [-13, 13].map(dx => { const m = new THREE.Mesh(coneGeo, pingMat); m.position.set(T.x - dx, Y0 + 3 + FACE, T.z - 1); usGroup.add(m); return m; });
  let pingA = 0;

  // pumps (submersible)
  const pump = (x, z) => { const p = new THREE.Group(); p.position.set(x, Y0 + 3, z); g.add(p); cyl(p, 8, 16, mat('#1d1f22', { roughness: 0.4 }), 0, 0, 0); cyl(p, 3, 8, mat('#2a2c30'), 0, 16, 0, 12); const rot = cyl(p, 6, 1, mat('#ff7a2f'), 0, 16.5, 0, 6); return rot; };
  const pumpR = pump(B.x - 18, B.z + 10), pumpS = pump(T.x - 12, T.z + 12);

  // pipes
  const tubeMat = new THREE.MeshStandardMaterial({ color: '#cfe6f2', transparent: true, opacity: 0.55, roughness: 0.15 });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const refillCurve = new THREE.CatmullRomCurve3([V(B.x - 18, Y0 + 27, B.z + 10), V(B.x - 18, 80, B.z + 10), V(B.x + 20, 105, -300), V(T.x - 10, 100, -300), V(T.x - 6, Y0 + T.h - 4, -300)]);
  const sprCurve = new THREE.CatmullRomCurve3([V(T.x - 12, Y0 + 27, T.z + 12), V(T.x - 12, Y0 + T.h + 10, T.z + 12), V(T.x + 30, 165, -305), V(110, 165, -310), V(110, Y0 + 88, -310)]);
  for (const c of [refillCurve, sprCurve]) g.add(shadow(new THREE.Mesh(new THREE.TubeGeometry(c, 80, 2.2, 10), tubeMat)));
  const pulses = curve => Array.from({ length: 9 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(1.7, 10, 8), new THREE.MeshBasicMaterial({ color: '#58b7ff' })); m.visible = false; g.add(m); return m; });
  const flowR = pulses(), flowS = pulses();
  // ---- air holes (siphon breakers), shown when fitted (Faults panel) ----
  // Each sits at its tube's highest point that is still right above its own water (tank / water source), on the
  // top of the tube: a dark 1 mm opening (drawn bigger so you can see it) with a label.
  const topOver = (curve, inside) => { let best = null; for (let i = 0; i <= 400; i++) { const u = i / 400, p = curve.getPointAt(u); if (inside(p) && (!best || p.y > best.p.y)) best = { u, p }; } return best; };
  const holeSpot = {
    S: { curve: sprCurve, ...topOver(sprCurve, p => Math.hypot(p.x - T.x, p.z - T.z) < T.r - 6), waterY: w => Y0 + 3 + DEPTH(w.tank) },
    R: { curve: refillCurve, ...topOver(refillCurve, p => Math.abs(p.x - B.x) < B.w / 2 - 8 && Math.abs(p.z - B.z) < B.d / 2 - 8), waterY: () => Y0 + 37 },
  };
  const NJ = 26, NB = 12;
  for (const k of ['S', 'R']) {
    const h = holeSpot[k], t = h.curve.getTangentAt(h.u), up = V(0, 1, 0);
    h.n = up.clone().addScaledVector(t, -up.dot(t)); if (h.n.lengthSq() < 1e-4) h.n.set(1, 0, 0); h.n.normalize();  // "top" of the tube there
    h.c = h.p.clone().addScaledVector(h.n, 2.25);                                                                     // on the tube's surface
    const grp = new THREE.Group(); grp.visible = false; g.add(grp); h.grp = grp;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1.25, 24), new THREE.MeshBasicMaterial({ color: '#05080b' }));
    const lip = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.9, 24), new THREE.MeshBasicMaterial({ color: '#9fb3c2', side: THREE.DoubleSide }));
    for (const m of [hole, lip]) { m.position.copy(h.c).addScaledVector(h.n, 0.05); m.lookAt(h.c.clone().add(h.n)); grp.add(m); }
    const lbl = tag('AIR HOLE', 5.5, '#ffffff', 'rgba(15,20,25,.85)', '#ffb37a'); lbl.position.copy(h.c).add(V(0, 11, 0)); grp.add(lbl);
    // the jet out of the hole while pumping, and air bubbles going in when the pump stops
    const mk = (n, color, size) => { const geo = new THREE.BufferGeometry(); const pos = new Float32Array(n * 3).fill(-9999); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, depthWrite: false, map: softSprite('rgba(255,255,255,1)', 'rgba(255,255,255,0)') })); pts.frustumCulled = false; pts.visible = false; g.add(pts); return { pts, pos }; };
    h.jet = mk(NJ, '#6fc3ff', 2.2); h.jetPh = Array.from({ length: NJ }, (_, i) => i / NJ); h.jetDir = Array.from({ length: NJ }, () => Math.random() * Math.PI * 2);
    h.air = mk(NB, '#ffffff', 2.0); h.airPh = Array.from({ length: NB }, (_, i) => i / NB); h.airDir = Array.from({ length: NB }, () => Math.random() * Math.PI * 2);
  }

  // house (cutaway: no front wall, see-through roof)
  const H = { x: 110, z: -310, w: 170, d: 120, h: 90 };
  const wall = mat('#e8dcc8', { roughness: 0.85 });
  box(g, H.w, 2, H.d, mat('#b9a58a'), H.x, Y0, H.z);
  box(g, H.w, H.h, 4, wall, H.x, Y0, H.z - H.d / 2 + 2);
  // left wall, with a clear window the flame sensor looks through from outside (z -310..-286, 10..34 mm up)
  const LX = H.x - H.w / 2 + 2, WIN = { z0: -310, z1: -286, y0: 10, y1: 34 };
  box(g, 4, H.h, WIN.z0 - (H.z - H.d / 2), wall, LX, Y0, (H.z - H.d / 2 + WIN.z0) / 2);
  box(g, 4, H.h, H.z + H.d / 2 - WIN.z1, wall, LX, Y0, (WIN.z1 + H.z + H.d / 2) / 2);
  box(g, 4, WIN.y0, WIN.z1 - WIN.z0, wall, LX, Y0, (WIN.z0 + WIN.z1) / 2);
  box(g, 4, H.h - WIN.y1, WIN.z1 - WIN.z0, wall, LX, Y0 + WIN.y1, (WIN.z0 + WIN.z1) / 2);
  const acrylic = new THREE.MeshStandardMaterial({ color: '#dff3ff', transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1.2, WIN.y1 - WIN.y0, WIN.z1 - WIN.z0), acrylic); pane.position.set(LX, Y0 + (WIN.y0 + WIN.y1) / 2, (WIN.z0 + WIN.z1) / 2); pane.renderOrder = 2; g.add(pane);
  const frameM = mat('#9aa3ab');
  for (const [w, h, d, y, z] of [[5, 1.5, 26, WIN.y0 - 0.75, (WIN.z0 + WIN.z1) / 2], [5, 1.5, 26, WIN.y1 - 0.75, (WIN.z0 + WIN.z1) / 2], [5, 25.5, 1.5, WIN.y0 - 0.75, WIN.z0], [5, 25.5, 1.5, WIN.y0 - 0.75, WIN.z1]]) box(g, w, h, d, frameM, LX, Y0 + y, z);
  box(g, 4, H.h, H.d, wall, H.x + H.w / 2 - 2, Y0, H.z);
  const roofMat = new THREE.MeshStandardMaterial({ color: '#a8432f', transparent: true, opacity: 0.32, roughness: 0.7, depthWrite: false, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(H.w + 14, 3, H.d / 2 / Math.cos(0.5) + 8), roofMat);
    r.rotation.x = s * 0.5; r.position.set(H.x, Y0 + H.h + Math.tan(0.5) * H.d / 4, H.z + s * H.d / 4); g.add(r);
  }
  // fixtures that only make sense once the sensors are installed (Assembled layout)
  const fixtures = new THREE.Group(); fixtures.visible = false; g.add(fixtures);
  const shieldM = new THREE.MeshStandardMaterial({ color: '#f4f6f8', transparent: true, opacity: 0.6, roughness: 0.4, side: THREE.DoubleSide });
  const plate = (w, d, x, y, z, tilt = 0.22) => { const m = shadow(new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, d), shieldM)); m.position.set(x, y, z); m.rotation.x = tilt; fixtures.add(m); return m; };
  const backZ = H.z - H.d / 2 + 4; // inside face of the back wall
  // DHT22 (back wall, x 88, 46..70 up): an awning above it, open below and at the front so room air still reaches it
  plate(40, 22, 88, 74, backZ + 11);
  for (const sx of [-1, 1]) box(fixtures, 1.2, 10, 20, shieldM, 88 + sx * 20, 64, backZ + 10);
  // MQ-2 (back wall, x 150, 62..86 up): a deeper hood like an upside-down cup with an open bottom; air gets in, drips can't
  plate(44, 26, 150, 89, backZ + 13, 0.12);
  { const skirt = new THREE.Mesh(new THREE.BoxGeometry(44, 9, 1.2), shieldM); skirt.position.set(150, 84, backZ + 25.5); fixtures.add(skirt); }
  for (const sx of [-1, 1]) box(fixtures, 1.2, 17, 24, shieldM, 150 + sx * 22, 72, backZ + 12);
  // small shelf outside the left wall for the flame sensor, which looks in through the window
  const shelfM = mat('#c9b48f', { roughness: 0.8 });
  box(fixtures, 46, 2, 20, shelfM, LX - 2 - 23, 17, (WIN.z0 + WIN.z1) / 2);
  for (const dz of [-8, 8]) { const b = shadow(new THREE.Mesh(new THREE.BoxGeometry(2, 14, 2), shelfM)); b.position.set(LX - 8, 11, (WIN.z0 + WIN.z1) / 2 + dz); b.rotation.z = -0.7; fixtures.add(b); }
  // sprinkler head
  cyl(g, 2.2, 6, METAL(), 110, Y0 + 82, -310, 12); const head = cyl(g, 6, 2, METAL(), 110, Y0 + 80, -310, 16);
  // fuel + gas can
  for (let i = 0; i < 3; i++) { const l = shadow(new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 34, 10), mat('#5b3a22'))); l.rotation.z = Math.PI / 2; l.rotation.y = i * 1.05; l.position.set(122, Y0 + 5 + i * 1.5, -298); g.add(l); }
  const can = cyl(g, 9, 26, mat('#c0392b', { roughness: 0.35, metalness: 0.3 }), 50, Y0 + 2, -345, 24); cyl(g, 3, 5, BLACK(), 50, Y0 + 28, -345, 12);
  label('HOUSE', H.x, H.z + 75);

  // fire
  const fire = new THREE.Group(); fire.position.set(122, Y0 + 6, -298); g.add(fire);
  const flames = [['#ff5a1f', 16, 48, 0.75], ['#ff9a2e', 11, 38, 0.8], ['#ffd34d', 6, 24, 0.9]].map(([c, r, h, o], i) => {
    const geo = new THREE.ConeGeometry(r, h, 18, 1, true); geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    fire.add(m); return m;
  });
  const fireLight = new THREE.PointLight('#ff8a3a', 0, 420, 1.6); fireLight.position.set(0, 25, 0); fire.add(fireLight);

  // particles
  const puff = softSprite('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');
  const sprites = (n, color) => Array.from({ length: n }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; g.add(s); return { s, on: false, l: 0, v: new THREE.Vector3() }; });
  const smoke = sprites(60, '#6b6e73'), gas = sprites(36, '#9be37a');
  const DN = 260, dpos = new Float32Array(DN * 3), dvel = new Float32Array(DN * 3), dOn = new Uint8Array(DN);
  const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  const drops = new THREE.Points(dgeo, new THREE.PointsMaterial({ color: '#7cc8ff', size: 2.4, map: softSprite('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false }));
  drops.frustumCulled = false; g.add(drops);
  const spill = new THREE.Mesh(new THREE.BoxGeometry(5, T.h, 2), new THREE.MeshBasicMaterial({ color: '#58b7ff', transparent: true, opacity: 0 })); spill.position.set(T.x + T.r + 2, Y0 + T.h / 2, T.z); g.add(spill);
  let acc = 0, sacc = 0, gacc = 0;

  function spawn(list, x, y, z, spread) { const p = list.find(q => !q.on); if (!p) return; p.on = true; p.l = 0; p.s.visible = true; p.s.position.set(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread); p.v.set((Math.random() - 0.5) * 8, 18 + Math.random() * 10, (Math.random() - 0.5) * 8); }

  function update(w, o, dt, time) {
    tankWater.scale.y = Math.max(0.01, DEPTH(w.tank));
    if (o.ping) pingA = 0.45; pingA = Math.max(0, pingA - dt * 2.5);
    pingMat.opacity = pingA;
    beams.forEach(b => { b.scale.y = Math.max(1, FACE - DEPTH(w.tank)); b.visible = pingA > 0; });
    // fire
    const fl = w.flameVisible, k = fl ? 0.25 + 0.85 * w.hp / 100 : 0;
    fire.visible = fl;
    flames.forEach((m, i) => { const f = 1 + 0.18 * Math.sin(time * (17 + i * 5) + i) + 0.08 * Math.sin(time * 41 + i * 2); m.scale.set(k * (1 + 0.06 * Math.sin(time * 23 + i)), k * f, k); m.rotation.y = time * (0.6 + i * 0.3); });
    fireLight.intensity = fl ? (90000 + 30000 * Math.sin(time * 25)) * k : 0;
    // pumps + flow
    pumpR.rotation.y += o.refPump ? dt * 30 : 0; pumpS.rotation.y += o.sprPump ? dt * 30 : 0;
    const flowing = (list, curve, on, speed) => list.forEach((m, i) => { m.visible = on; if (on) m.position.copy(curve.getPointAt((time * speed + i / list.length) % 1)); });
    // a siphon moves water slowly through the stopped pump and its tube
    flowing(flowR, refillCurve, o.refPump || w.siphoningR, o.refPump ? 0.35 : 0.1); flowing(flowS, sprCurve, w.spraying || w.siphoningS, w.spraying ? 0.45 : 0.12);
    // air holes: while the pump runs a thin jet squirts out and falls back into the water below;
    // when the pump stops, air is pulled in through the hole and the water in the tube falls back (the siphon breaks)
    for (const [k, on, pumping, primed] of [['S', w.holeS, w.spraying, w.primedS], ['R', w.holeR, o.refPump && w.pumpPower, w.primedR]]) {
      const h = holeSpot[k]; h.grp.visible = !!on;
      h.jet.pts.visible = !!(on && pumping);
      if (h.jet.pts.visible) {
        const wy = h.waterY(w);
        for (let i = 0; i < NJ; i++) {
          h.jetPh[i] = (h.jetPh[i] + dt * 0.9) % 1; const tt = h.jetPh[i] * 1.3, sp = 2.2 + (i % 3);
          const y = h.c.y + h.n.y * 14 * tt - 45 * tt * tt;
          const x = h.c.x + h.n.x * 14 * tt + Math.cos(h.jetDir[i]) * sp * tt, z = h.c.z + h.n.z * 14 * tt + Math.sin(h.jetDir[i]) * sp * tt;
          h.jet.pos.set(y < wy ? [0, -9999, 0] : [x, y, z], i * 3);
        }
        h.jet.pts.geometry.attributes.position.needsUpdate = true;
      }
      const breaking = !!(on && !pumping && primed > 0 && primed < 1e8);
      h.air.pts.visible = breaking;
      if (breaking) {
        for (let i = 0; i < NB; i++) { h.airPh[i] = (h.airPh[i] + dt * 2.2) % 1; const f = 1 - h.airPh[i], r = 1 + 7 * f; h.air.pos.set([h.c.x + Math.cos(h.airDir[i]) * r * 0.6 + h.n.x * r, h.c.y + h.n.y * r, h.c.z + Math.sin(h.airDir[i]) * r * 0.6 + h.n.z * r], i * 3); }
        h.air.pts.geometry.attributes.position.needsUpdate = true;
        // the water in the tube falls back to the pump
        flowS.forEach((m, i) => { if (k !== 'S') return; m.visible = true; m.position.copy(h.curve.getPointAt(Math.max(0, h.u * (1 - ((time * 0.9 + i / flowS.length) % 1))))); });
      }
    }
    // sprinkler drops: a downward cone over the fire, clear of the walls and the sensors
    if (w.siphoningS) { acc += 30 * dt; while (acc >= 1) { acc--; const i = dOn.indexOf(0); if (i < 0) break; dOn[i] = 1; dpos.set([110 + (Math.random() - 0.5) * 3, Y0 + 79, -310 + (Math.random() - 0.5) * 3], i * 3); dvel.set([(Math.random() - 0.5) * 6, -8 - Math.random() * 6, (Math.random() - 0.5) * 6], i * 3); } } // a dribble from the nozzle
    if (w.spraying) { acc += 160 * dt; while (acc >= 1) { acc--; const i = dOn.indexOf(0); if (i < 0) break; dOn[i] = 1; const a = Math.random() * Math.PI * 2, sp = 12 + Math.random() * 48; dpos.set([110, Y0 + 79, -310], i * 3); dvel.set([Math.cos(a) * sp, -30 - Math.random() * 40, Math.sin(a) * sp], i * 3); } }
    for (let i = 0; i < DN; i++) {
      if (!dOn[i]) { dpos[i * 3 + 1] = -9999; continue; }
      dvel[i * 3 + 1] -= 500 * dt;
      dpos[i * 3] += dvel[i * 3] * dt; dpos[i * 3 + 1] += dvel[i * 3 + 1] * dt; dpos[i * 3 + 2] += dvel[i * 3 + 2] * dt;
      const x = dpos[i * 3], z = dpos[i * 3 + 2];
      if (dpos[i * 3 + 1] < Y0 + 2 || x < H.x - H.w / 2 + 4 || x > H.x + H.w / 2 - 4 || z < H.z - H.d / 2 + 4) dOn[i] = 0;
    }
    dgeo.attributes.position.needsUpdate = true;
    // smoke from fire, gas from the can
    if (fl) { sacc += (8 + 10 * w.hp / 100) * dt; while (sacc >= 1) { sacc--; spawn(smoke, 122, Y0 + 30, -298, 14); } }
    if (w.gasLeak >= 150) { gacc += Math.min(14, w.gasLeak / 60) * dt; while (gacc >= 1) { gacc--; spawn(gas, 50, Y0 + 32, -345, 6); } }
    for (const [list, life, grow, op] of [[smoke, 5, 46, 0.55], [gas, 4, 34, 0.4]]) for (const p of list) {
      if (!p.on) continue; p.l += dt / life;
      if (p.l >= 1) { p.on = false; p.s.visible = false; continue; }
      p.s.position.addScaledVector(p.v, dt); const sz = 8 + grow * p.l; p.s.scale.set(sz, sz, 1);
      p.s.material.opacity = op * Math.sin(Math.PI * p.l);
    }
    spill.material.opacity = w.overflow > 0.2 ? 0.55 : 0; spill.visible = w.overflow > 0.2;
    // true while something here moves, so the render loop knows it can't idle
    return !!(fl || pingA > 0 || o.refPump || o.sprPump || w.spraying || w.siphoningS || w.siphoningR || w.overflow > 0.2 || dOn.includes(1) || smoke.some(p => p.on) || gas.some(p => p.on) ||
      holeSpot.S.jet.pts.visible || holeSpot.S.air.pts.visible || holeSpot.R.jet.pts.visible || holeSpot.R.air.pts.visible);
  }
  return { group: g, update, tankAnchor: tankWall, houseAnchor: head, holeAt: { S: holeSpot.S.c, R: holeSpot.R.c }, setLevelOption: opt => { usGroup.visible = opt === 'ultrasonic'; }, setAssembled: on => { fixtures.visible = on; }, fixtures };
}

function METAL() { return mat('#c4c8cf', { metalness: 0.85, roughness: 0.3 }); }
