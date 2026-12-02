// Fewer draw calls with the same picture: welds the static meshes of one part that share a material into one mesh.
// A phone's GPU driver pays per mesh drawn, so ~25 header pins + standoffs + chips of one colour cost as much as
// one mesh once they are welded. Only meshes nothing else touches are welded: anything reachable from the part's
// refs (animated LEDs, the LCD, toggled diodes...), transparent or multi-material meshes, meshes with their own
// userData (PCBs) and decorative leads (TubeGeometry, left out of the board footprint) stay as they are.
import * as THREE from 'three';

const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();

// everything in refs that must stay a separate object: Object3Ds (their whole subtree) and materials
export function collectRefs(refs, keep = new Set(), keepMats = new Set(), depth = 0) {
  if (!refs || depth > 3) return { keep, keepMats };
  for (const v of Object.values(refs)) {
    if (!v || typeof v !== 'object') continue;
    if (v.isObject3D) keep.add(v);
    else if (v.isMaterial) keepMats.add(v);
    else if (Array.isArray(v) || v.constructor === Object) collectRefs(v, keep, keepMats, depth + 1);
  }
  return { keep, keepMats };
}

const eligible = (o, keepMats) => o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.children.length === 0 &&
  !Array.isArray(o.material) && !o.material.transparent && !keepMats.has(o.material) &&
  o.geometry.type !== 'TubeGeometry' && !o.geometry.morphAttributes.position &&
  Object.keys(o.userData).every(k => k === 'part') && o.matrixWorld.determinant() > 0;

// root: the part's inner group. candidates: which meshes may be welded (a Set). Returns { removed: Set, added: [] }.
export function mergeStatic(root, candidates, keep, keepMats) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const groups = new Map();
  const walk = (o, shown) => {
    if (keep.has(o)) return;
    shown = shown && o.visible;
    if (shown && candidates.has(o) && eligible(o, keepMats)) {
      const g = o.geometry, attrs = Object.keys(g.attributes).sort().join(',');
      const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, o.frustumCulled, attrs, !!g.index].join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    for (const c of o.children) walk(c, shown);
  };
  for (const c of root.children) walk(c, true);
  const removed = new Set(), added = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map(o => { _m.multiplyMatrices(_inv, o.matrixWorld); const g = o.geometry.clone(); g.applyMatrix4(_m); return g; });
    const geo = concat(geos); geos.forEach(g => g.dispose());
    const first = list[0], m = new THREE.Mesh(geo, first.material);
    m.castShadow = first.castShadow; m.receiveShadow = first.receiveShadow; m.renderOrder = first.renderOrder;
    m.userData = { ...first.userData, merged: list.length }; m.name = 'merged';
    root.add(m); added.push(m);
    for (const o of list) { o.parent.remove(o); removed.add(o); }
  }
  return { removed, added };
}

// join geometries with the same attributes (and all indexed or all not)
function concat(geos) {
  const out = new THREE.BufferGeometry(), names = Object.keys(geos[0].attributes);
  for (const n of names) {
    const size = geos[0].attributes[n].itemSize, total = geos.reduce((s, g) => s + g.attributes[n].count, 0), arr = new Float32Array(total * size);
    let off = 0;
    for (const g of geos) { const a = g.attributes[n]; for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) arr[(off + i) * size + k] = a.getComponent(i, k); off += a.count; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size, geos[0].attributes[n].normalized));
  }
  if (geos[0].index) {
    const total = geos.reduce((s, g) => s + g.index.count, 0), verts = geos.reduce((s, g) => s + g.attributes.position.count, 0);
    const idx = verts > 65535 ? new Uint32Array(total) : new Uint16Array(total);
    let off = 0, base = 0;
    for (const g of geos) { const a = g.index; for (let i = 0; i < a.count; i++) idx[off + i] = a.getX(i) + base; off += a.count; base += g.attributes.position.count; }
    out.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
