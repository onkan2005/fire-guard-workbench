// "Our layout" page: the rewire checklist for the team's real build, in the same holes as the 3D "Our build" layout.
// Same wires as the build guide; every end says where it goes on the real boards. "3D" opens Our build
// with that one wire highlighted.
import { guideFor, DEFAULT_OPTIONS } from './guide.js';
import { ourPinTargets } from './ourbuild.js';
import { drawLayout2D } from './layout2d.js';

const KEY = 'fireguard-layout-ticks-v2';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLACE = { dht: 'house', mq2: 'house', flame: 'house', buzz: 'house', us: 'above the tank', pumpS: 'tank', pumpR: 'water source', lcd: 'lid', rgb: 'lid perfboard', relay: 'box', psu: 'box', pcas: 'box', div: 'on BB-A', div2: 'on BB-A' };

export function createLayoutPage({ page, label, showWire }) {
  const T = ourPinTargets();
  let ticks = {}; try { ticks = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ticks)); } catch { } };
  const name = id => {
    const part = id.split('.')[0], pin = id.slice(part.length + 1), t = T[id];
    if (part === 'esp') return `<b>ESP32 ${esc(/^\d+$/.test(pin) ? 'GPIO' + pin : pin.replace(/^GND\d$/, 'GND'))}</b> <span class="mu">→ ${esc(t.where)}</span>`;
    if (part === 'rail') return `<b>${esc(t.where)}</b>`;
    if (part === 'div' || part === 'div2') return `<b>${esc(part === 'div' ? 'MQ-2 divider' : 'Echo divider')} ${esc(pin)}</b> <span class="mu">→ ${esc(t.where)} (resistor leg)</span>`;
    return `<b>${esc(label(id))}</b> <span class="mu">(${esc(PLACE[part] || 'box')})</span>`;
  };

  function render() {
    const st = guideFor(DEFAULT_OPTIONS), all = st.flatMap(s => s.wires), done = all.filter(([a, b]) => ticks[a + '>' + b]).length;
    page.innerHTML = `
      <div class="shoptop"><div><h1>Our layout: rewire checklist</h1><small>Your real build: the same pins and wires as the Build guide. Every end names its real hole, matching the 3D <b>Our build</b> layout.</small></div>
        <div class="row" style="margin-left:auto"><button class="primary" id="lyOpen">Open Our build in 3D</button><button id="lyClear">Clear ticks</button></div></div>
      <div class="notes">
        <p><b>Two breadboards, ESP32 across the gap.</b> A 38-pin ESP32 is too wide for one breadboard (it leaves no free holes on one side). So it straddles both: its 3V3…5V pin row goes in <b>BB-A row j</b>, its GND…CLK row in <b>BB-B row a</b>, columns 41 → 23. Each jumper goes in a free hole of the same column: <b>BB-A row g</b> or <b>BB-B row c</b>.</p>
        <p><b>Rails.</b> BB-A keeps its top rails: <b>+ = 3V3</b>, <b>− = GND</b>. BB-B keeps its bottom rails: <b>+ = 5V</b>, <b>− = GND</b>. One jumper joins the two GND rails at column 63. Battery rows on <b>BB-A column 2</b>: rows a–e = 6V+, rows f–j = 6V−.</p>
        <p><b>Dividers are bare resistors in BB-A's top half</b> (each column a–e is one strip). MQ-2: AO → col 44, <b>10k</b> col 44→47, <b>20k</b> col 47→50; col 47 → GPIO34, col 50 → GND rail. Echo: ECHO → col 53, <b>1k</b> 53→56, <b>1k</b> 56→59, <b>1k</b> 59→62; col 56 → GPIO35, col 62 → GND rail.</p>
        <p><b>In the house:</b> DHT22, MQ-2, flame sensor and the buzzer, on one cable through the hole. <b>On the lid:</b> the LCD and the 5 RGB LEDs, fed from the servo shield's signal pins by one ribbon.</p>
      </div>
      <h2>2D drawing <small class="mu">top view, control box to scale · hover a wire for both ends · click a part to show only its wires</small></h2>
      <div class="lywrap" id="ly2d"></div>
      <h2>Wires <small class="mu">${done} / ${all.length} done</small></h2>
      <div class="lylist">${st.map((s, si) => `<section class="lystep"><h3>${si + 1}. ${esc(s.title)}</h3><table class="lyt"><tbody>${s.wires.map(([a, b, color]) => {
        const k = a + '>' + b;
        return `<tr class="${ticks[k] ? 'done' : ''}" data-row="${esc(k)}"><td><input type="checkbox" data-k="${esc(k)}" ${ticks[k] ? 'checked' : ''} aria-label="Done"></td><td><i class="sw" style="background:${color}"></i></td><td>${name(a)}</td><td class="mu">→</td><td>${name(b)}</td><td><button class="sm" data-a="${esc(a)}" data-b="${esc(b)}" title="Show this wire in 3D">3D</button></td></tr>`;
      }).join('')}</tbody></table></section>`).join('')}</div>`;
    const d2 = drawLayout2D(page.querySelector('#ly2d'), all, name);
    page.querySelectorAll('tr[data-row]').forEach(tr => { tr.onmouseenter = () => d2.highlight(tr.dataset.row, true); tr.onmouseleave = () => d2.highlight(tr.dataset.row, false); });
    page.querySelector('#lyOpen').onclick = () => showWire(null, null);
    page.querySelector('#lyClear').onclick = () => { ticks = {}; save(); render(); };
    page.querySelectorAll('input[data-k]').forEach(cb => cb.onchange = () => { ticks[cb.dataset.k] = cb.checked; save(); render(); });
    page.querySelectorAll('button[data-a]').forEach(bt => bt.onclick = () => showWire(bt.dataset.a, bt.dataset.b));
  }
  return { render };
}
