# Performance benchmark (low-end phone work, Dec 2026)

Measured in the Claude desktop app's browser pane, emulating a phone screen (375 × 812, touch, pixel ratio 2),
on a desktop PC (12 cores). A real old phone is roughly 5–10× slower, so look at the **ratios**.

"Main-thread ms / s" = time the page's animation loop spends working per second (lower is better; 1000 = fully busy).

## Before vs after

| Scenario | Before | After (Auto → Low on phones) |
|---|---|---|
| Idle 3D view: main-thread ms / s | ~612 | **21** (≈29× less) |
| Idle 3D view: frames drawn / s | 75 (every frame) | **2** (heartbeat; full rate while you touch / something moves) |
| Sketch running + fire: main-thread ms / s | — (High: 402) | **91** (≈4.4× less than High) |
| Sketch running + fire: frames drawn / s | 75 | **25** (30 fps cap) |
| CPU time per drawn frame | 7.5 ms | **3.0–3.4 ms** |
| Draw calls per frame | 794 (+ shadow pass) | **658**, no shadow pass |
| Canvas pixels | 750 × 1404 (1.05 M) | **468 × 877 (0.41 M)**, ≈2.6× fewer, no MSAA |
| Calibration page open (3D hidden) | 3D still drawn every frame | **0 frames drawn**, 7 ms / s |

High quality (desktop default) keeps the old look: shadows, pixel ratio up to 2, antialiasing, uncapped fps,
but it still gets render-on-demand, hidden-page pausing and the draw-call savings.

Self-tests after the change: **284 pass, 0 fail**.

## Round 2: welded meshes (same picture, fewer draw calls)

Each part's static meshes that share a material (header pins, standoffs, chips of one colour…) are welded into one
mesh when the part is built (`src/merge.js`). Animated or toggled pieces (LEDs, LCD, diodes, PCBs, leads) stay separate.
Same scene (all 60 wires connected), phone screen:

| | Before welding | After |
|---|---|---|
| Meshes in the scene | 1747 | **865** |
| Draw calls per frame | 658 | **293** (≈2.2× fewer) |
| Triangles | 127 k | 129 k (same detail) |
| CPU per drawn frame (Low / High) | 1.7 ms / — | **0.9 ms / 1.4 ms** |

To compare yourself: `localStorage.setItem('fireguard-nomerge','1')`, reload, measure; then remove it and reload.
Self-tests: **284 pass, 0 fail**.

## How to re-run it

Open the workbench, set the browser to a phone size (or use a real phone with remote debugging), and paste in the console:

```js
window.__measure = async (secs = 5) => {
  const S = __fg.S, r = S.renderer; let rt = 0, n = 0, calls = 0;
  const R0 = r.render; r.render = function (a, b) { const t = performance.now(); R0.call(r, a, b); rt += performance.now() - t; n++; calls = r.info.render.calls; };
  const raf0 = window.requestAnimationFrame; let cbT = 0;
  window.requestAnimationFrame = cb => raf0(ts => { const t = performance.now(); cb(ts); cbT += performance.now() - t; });
  const t0 = performance.now();
  await new Promise(res => { function f(now) { if (now - t0 < secs * 1000) raf0(f); else res(); } raf0(f); });
  r.render = R0; window.requestAnimationFrame = raf0;
  return { quality: document.getElementById('quality').value, pixelRatio: r.getPixelRatio(), shadows: r.shadowMap.enabled,
    framesDrawnPerSec: +(n / secs).toFixed(1), cpuMsPerFrame: +(rt / Math.max(1, n)).toFixed(2),
    mainThreadMsPerSec: +(cbT / secs).toFixed(0), drawCalls: calls };
};
await __measure(5);
```

Run it once idle, then again after **Upload & run** + **Ignite fire**, and switch the **Quality** menu (Auto / High / Low) to compare.
