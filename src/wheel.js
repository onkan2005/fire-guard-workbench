// Laptop touchpads send their gestures as wheel events:
//   two-finger swipe -> wheel with small / fractional deltas, often sideways (deltaX) too
//   pinch            -> wheel with ctrlKey set (Chrome, Edge, Firefox); Safari sends gesture events instead
// A mouse wheel sends notches: wheelDelta multiples of 120, or deltaMode 1 (lines) in Firefox.
// Momentum scrolling can look like notches, so a decision sticks for the rest of the gesture.
let kind = '', until = 0;
export function isTouchpad(e) {
  const now = performance.now();
  if (now < until && kind) { until = now + 250; return kind === 'pad'; }
  let pad;
  if (e.deltaMode !== 0) pad = false;
  else if (e.deltaX !== 0) pad = true;
  else if (e.wheelDeltaY) pad = Math.abs(e.wheelDeltaY) % 120 !== 0;
  else pad = !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40;
  kind = pad ? 'pad' : 'mouse'; until = now + 250;
  return pad;
}
// wheel deltas in pixels
export const px = (e, d) => e.deltaMode === 1 ? d * 33 : e.deltaMode === 2 ? d * 800 : d;
// zoom factor (> 1 = zoom in) for one wheel event: smooth for pinches, ~15 % per mouse notch
export const zoomFactor = (e, pad) => Math.min(2, Math.max(0.5, Math.exp(-px(e, e.deltaY) * (pad && e.ctrlKey ? 0.01 : 0.0015))));
