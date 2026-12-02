// Render quality tiers, so old / low-end phones stay smooth.
// 'auto' picks 'low' on weak devices (little memory, few cores, or a small touch screen) and 'high' elsewhere.
// The choice is saved; the Quality menu in the toolbar changes it.
const KEY = 'fireguard-quality';

export function detectLowEnd() {
  const n = navigator, mem = n.deviceMemory || 8, cores = n.hardwareConcurrency || 8;
  const coarse = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) <= 820;
  return mem <= 4 || cores <= 4 || (coarse && small);
}

export const TIERS = {
  // desktop look: as before
  high: { name: 'high', maxDpr: 2, shadows: true, shadowMap: 2048, antialias: true, fps: 0, anisotropy: 8, hudEvery: 0.12, idleEvery: 0.5, wireSeg: [64, 8] },
  // phones: about a third of the pixels, no shadow pass (half the draw calls), 30 fps cap, 2 fps when nothing moves
  low: { name: 'low', maxDpr: 1.25, shadows: false, shadowMap: 1024, antialias: false, fps: 30, anisotropy: 1, hudEvery: 0.25, idleEvery: 0.5, wireSeg: [32, 6] },
};

let choice = 'auto';
try { choice = localStorage.getItem(KEY) || 'auto'; } catch { }
if (!['auto', 'high', 'low'].includes(choice)) choice = 'auto';

export const quality = {
  get choice() { return choice; },
  tier: TIERS[choice === 'auto' ? (detectLowEnd() ? 'low' : 'high') : choice],
  set(c) {
    choice = ['high', 'low'].includes(c) ? c : 'auto';
    try { localStorage.setItem(KEY, choice); } catch { }
    this.tier = TIERS[choice === 'auto' ? (detectLowEnd() ? 'low' : 'high') : choice];
    return this.tier;
  },
};
