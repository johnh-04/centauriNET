/**
 * Shared helpers for the CentauriNET modules.
 * Kept tiny and dependency-free.
 */

/** Live-updating reduced-motion preference. */
export const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
export const prefersReducedMotion = () => motionQuery.matches;

/** Brand palette mirrored from css/tokens.css for canvas drawing. */
export const COLORS = {
  navy900: '#0a1120',
  navy800: '#0e1c36',
  navy700: '#1a2640',
  navy600: '#24324f',
  gold500: '#b9964b',
  gold300: '#d6b873',
  star100: '#eef5fd',
  cyan300: '#7fe3ff',
  muted: '#8e9ab5',
};

/** rgba() string from a #rrggbb colour. */
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Deterministic PRNG (mulberry32) so starfields don't jump on resize. */
export function seeded(seed = 1) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Run a requestAnimationFrame loop only while `el` is on-screen AND the tab
 * is visible AND the user hasn't asked for reduced motion.
 * `frame(t, dt)` gets the time in seconds and the delta since last frame.
 * `still()` is called instead whenever motion is reduced (draw a still frame).
 * Returns { start, stop, destroy }.
 */
export function visibleLoop(el, frame, still = () => {}) {
  let raf = 0;
  let last = 0;
  let onScreen = false;

  const tick = (now) => {
    const t = now / 1000;
    const dt = last ? Math.min(t - last, 0.1) : 0;  // clamp after tab switches
    last = t;
    frame(t, dt);
    raf = requestAnimationFrame(tick);
  };
  const start = () => {
    if (raf || !onScreen || document.hidden) return;
    if (prefersReducedMotion()) { still(); return; }
    last = 0;
    raf = requestAnimationFrame(tick);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const sync = () => (onScreen && !document.hidden ? start() : stop());

  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  }, { rootMargin: '100px' });
  io.observe(el);

  const onVis = () => sync();
  const onMotion = () => { stop(); sync(); if (prefersReducedMotion()) still(); };
  document.addEventListener('visibilitychange', onVis);
  motionQuery.addEventListener('change', onMotion);

  return {
    start, stop,
    destroy() {
      stop(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      motionQuery.removeEventListener('change', onMotion);
    },
  };
}

/**
 * Size a canvas to its CSS box at devicePixelRatio (capped at 2 for perf).
 * Returns { w, h, dpr } in CSS pixels; the 2D context is pre-scaled.
 */
export function fitCanvas(canvas, ctx, maxDpr = 2) {
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const { width: w, height: h } = canvas.getBoundingClientRect();
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h, dpr };
}

/** Debounce helper for resize handlers. */
export function debounce(fn, ms = 150) {
  let id;
  return (...args) => { clearTimeout(id); id = setTimeout(() => fn(...args), ms); };
}
