// "Box wiring" page: the 2D drawing and the rewire checklist for the team's real control box, in the same holes as
// the 3D "Control box" layout. Same wires as the build guide; every end says where it goes on the real boards.
// Works on a phone: the drawing pans and pinch-zooms, rows are cards with big tap targets, sections fold.
import { guideFor, DEFAULT_OPTIONS } from './guide.js';
import { ourPinTargets } from './ourbuild.js';
import { drawLayout2D } from './layout2d.js';

const KEY = 'fireguard-layout-ticks-v2', HIDE_KEY = 'fireguard-layout-hidedone';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLACE = { dht: 'house', mq2: 'house', flame: 'house', buzz: 'house', us: 'above the tank', pumpS: 'tank', pumpR: 'water source', lcd: 'lid', rgb: 'lid perfboard', relay: 'box', psu: 'box', pcas: 'box', div: 'on BB-A', div2: 'on BB-A' };

export function createLayoutPage({ page, label, showWire }) {
  const T = ourPinTargets();
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
  let ticks = load(KEY, {}), hideDone = load(HIDE_KEY, false), d2 = null;
  const name = id => {
    const part = id.split('.')[0], pin = id.slice(part.length + 1), t = T[id];
    if (part === 'esp') return `<b>ESP32 ${esc(/^\d+$/.test(pin) ? 'GPIO' + pin : pin.replace(/^GND\d$/, 'GND'))}</b> <span class="mu">→ ${esc(t.where)}</span>`;
    if (part === 'rail') return `<b>${esc(t.where)}</b>`;
    if (part === 'div' || part === 'div2') return `<b>${esc(part === 'div' ? 'MQ-2 divider' : 'Echo divider')} ${esc(pin)}</b> <span class="mu">→ ${esc(t.where)} (resistor leg)</span>`;
    return `<b>${esc(label(id))}</b> <span class="mu">(${esc(PLACE[part] || 'box')})</span>`;
  };
  const phone = () => matchMedia('(max-width: 700px)').matches;

  function setDone(k, on) {
    ticks[k] = on; store(KEY, ticks);
    const row = page.querySelector(`.lyrow[data-row="${CSS.escape(k)}"]`);
    if (row) { row.classList.toggle('done', on); row.querySelector('input').checked = on; }
    if (d2) d2.setDone(k, on);
    counts();
  }
  function counts() {
    const st = guideFor(DEFAULT_OPTIONS), all = st.flatMap(s => s.wires), n = all.filter(([a, b]) => ticks[a + '>' + b]).length;
    page.querySelector('#lyCount').textContent = `${n} / ${all.length} done`;
    page.querySelector('#lyBar i').style.width = (100 * n / all.length) + '%';
    st.forEach((s, si) => { const m = s.wires.filter(([a, b]) => ticks[a + '>' + b]).length, sec = page.querySelector(`[data-step="${si}"]`); if (!sec) return; sec.querySelector('.cnt').textContent = `${m}/${s.wires.length}`; sec.classList.toggle('alldone', m === s.wires.length); });
  }

  function render() {
    const st = guideFor(DEFAULT_OPTIONS), all = st.flatMap(s => s.wires);
    page.innerHTML = `
      <div class="shoptop lytop"><div class="lyh"><h1>Box wiring</h1><small>Same pins and wires as the Build guide, in your real holes. Matches the 3D <b>Control box</b> layout.</small></div>
        <div class="lyprog"><b id="lyCount"></b><span class="bar" id="lyBar"><i></i></span></div>
        <div class="row lyacts"><button class="primary sm" id="lyOpen">Open in 3D</button><label class="chk"><input type="checkbox" id="lyHide" ${hideDone ? 'checked' : ''}> Hide done</label><button class="sm" id="lyClear">Clear ticks</button></div>
        <nav class="lynav"><a href="#ly2d">Drawing</a><a href="#lyNotes">How it is laid out</a><a href="#lyWires">Wires</a></nav></div>
      <details class="notes" id="lyNotes" ${phone() ? '' : 'open'}><summary><b>How the build is laid out</b></summary>
        <p><b>Two breadboards, ESP32 across the gap.</b> A 38-pin ESP32 is too wide for one breadboard (it leaves no free holes on one side). So it straddles both: its 3V3…5V pin row goes in <b>BB-A row j</b>, its GND…CLK row in <b>BB-B row a</b>, columns 41 → 23. Each jumper goes in a free hole of the same column: <b>BB-A row g</b> or <b>BB-B row c</b>.</p>
        <p><b>Rails.</b> BB-A keeps its top rails: <b>+ = 3V3</b>, <b>− = GND</b>. BB-B keeps its bottom rails: <b>+ = 5V</b>, <b>− = GND</b>. One jumper joins the two GND rails at column 63. Battery rows on <b>BB-A column 2</b>: rows a–e = 6V+, rows f–j = 6V−.</p>
        <p><b>Dividers are bare resistors in BB-A's top half</b> (each column a–e is one strip). MQ-2: AO → col 44, <b>10k</b> col 44→47, <b>20k</b> col 47→50; col 47 → GPIO34, col 50 → GND rail. Echo: ECHO → col 53, <b>1k</b> 53→56, <b>1k</b> 56→59, <b>1k</b> 59→62; col 56 → GPIO35, col 62 → GND rail.</p>
        <p><b>In the house:</b> DHT22, MQ-2, flame sensor and the buzzer, on one cable through the hole. <b>In the lid:</b> the LCD and the 5 RGB LEDs, fed from the servo shield's signal pins by one ribbon. Leave the lid wires some slack so opening the lid doesn't pull them out.</p>
      </details>
      <h2>2D drawing <small class="mu">top view · control box to scale</small></h2>
      <div class="lywrap" id="ly2d"></div>
      <h2 id="lyWires">Wires</h2>
      <div class="lylist ${hideDone ? 'hidedone' : ''}">${st.map((s, si) => `<details class="lystep" data-step="${si}" open><summary><h3>${si + 1}. ${esc(s.title)}</h3><span class="cnt"></span></summary>${s.wires.map(([a, b, color]) => {
        const k = a + '>' + b;
        return `<div class="lyrow ${ticks[k] ? 'done' : ''}" data-row="${esc(k)}"><label class="cb"><input type="checkbox" ${ticks[k] ? 'checked' : ''} aria-label="Done"></label><i class="sw" style="background:${color}"></i><div class="ends"><div>${name(a)}</div><div><span class="mu">→</span> ${name(b)}</div></div><div class="btns"><button class="sm" data-see title="Show this wire in the drawing">2D</button><button class="sm" data-3d title="Show this wire in 3D">3D</button></div></div>`;
      }).join('')}</details>`).join('')}</div>`;
    d2 = drawLayout2D(page.querySelector('#ly2d'), all, name, { isDone: k => !!ticks[k], toggleDone: setDone, open3D: (a, b) => showWire(a, b) });
    for (const [a, b] of all) if (ticks[a + '>' + b]) d2.setDone(a + '>' + b, true);
    page.querySelectorAll('.lyrow').forEach(row => {
      const k = row.dataset.row, [a, b] = k.split('>');
      row.querySelector('input').onchange = e => setDone(k, e.target.checked);
      row.querySelector('[data-3d]').onclick = () => showWire(a, b);
      row.querySelector('[data-see]').onclick = () => d2.show(k);
      row.onpointerenter = e => { if (e.pointerType === 'mouse') d2.highlight(k, true); };
      row.onpointerleave = () => d2.highlight(k, false);
    });
    page.querySelector('#lyOpen').onclick = () => showWire(null, null);
    page.querySelector('#lyHide').onchange = e => { hideDone = e.target.checked; store(HIDE_KEY, hideDone); page.querySelector('.lylist').classList.toggle('hidedone', hideDone); };
    page.querySelector('#lyClear').onclick = () => { if (!confirm('Clear every tick on this page?')) return; ticks = {}; store(KEY, ticks); render(); };
    page.querySelectorAll('.lynav a').forEach(x => x.onclick = e => { e.preventDefault(); const t = page.querySelector(x.getAttribute('href')); if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ block: 'start' }); });
    counts();
  }
  return { render };
}
