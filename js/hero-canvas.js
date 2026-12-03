/**
 * Hero — "The Deep Space Network"
 *
 * A stylised Solar System on a full-screen <canvas>:
 *  - Earth on the left with a ground-station dish (SVG path data → Path2D)
 *  - dotted heliocentric orbits (Earth, Mars, Jupiter, Saturn) around an
 *    off-screen Sun
 *  - probes parked between the planets
 *  - cyan uplink pulses travel along dotted arcs to each probe; the probe
 *    "acks" and replies with a gold downlink pulse
 *  - slow parallax from mouse / device tilt
 *
 * Runs only while visible (IntersectionObserver + visibilitychange) and draws a
 * single still frame when prefers-reduced-motion is set.
 */
import { COLORS as C, alpha, seeded, visibleLoop, fitCanvas, debounce, prefersReducedMotion } from './utils.js';

/* ---- SVG silhouettes (local units, origin = base of the antenna) ---------- */
const DISH = {
  pedestal: new Path2D('M-10 0 L-6 -24 L6 -24 L10 0 Z M-20 0 H20 V4 H-20 Z'),
  yoke: new Path2D('M-15 -23 H15 V-28 H-15 Z M-15 -28 L-11 -46 L-7 -46 L-8 -28 Z M15 -28 L11 -46 L7 -46 L8 -28 Z'),
  // Shallow parabolic reflector, back cone and quadripod, around the elevation pivot (0,0)
  bowl: new Path2D('M-48 -14 Q0 26 48 -14 Q0 12 -48 -14 Z M-9 5 L9 5 L5 12 L-5 12 Z'),
  struts: new Path2D('M-38 -7 L0 -42 M38 -7 L0 -42'),
  feed: new Path2D('M-3.5 -49 H3.5 V-40 H-3.5 Z'),
};

/* ---- Mini spacecraft (same shapes as #sym-sat in the sprite) ---------------- */
const SAT = new Path2D(
  'M-2.8 -2.4h5.6v5h-5.6z M-11 -1.3h6.6v3h-6.6z M4.4 -1.3h6.6v3h-6.6z ' +
  'M-4.6 -0.1h1.9v0.7h-1.9z M2.7 -0.1h1.9v0.7h-1.9z M-4.4 -7.2Q0 -1.6 4.4 -7.2Z ' +
  'M-0.35 -9.6h0.7v5h-0.7z'
);

/* Scene layout as fractions of the viewport. Two presets: wide and narrow. */
const LAYOUTS = {
  wide: {
    sun: [-0.62, 1.3],
    earth: { at: [0.1, 1.32], r: 0.55 },
    planets: [
      { name: 'MARS',    at: [0.50, 0.80], r: 0.010, color: '#b8735a' },
      { name: 'JUPITER', at: [0.74, 0.50], r: 0.026, color: '#c9ac7c', bands: true },
      { name: 'SATURN',  at: [0.93, 0.24], r: 0.018, color: '#d8c48e', ring: true },
    ],
    /* The two generic probes are illustrative, not spacecraft we operate.
       OWLT check: Earth–Jupiter is 588–968 million km → 33–54 min one-way;
       24 h ≈ 173 AU, where Voyager 1 is today (far beyond Saturn's ~9.5 AU). */
    probes: [
      { id: 'CENTAURI-1 · CHIRON', sub: 'AI TRIAGE · ON', at: [0.60, 0.64], speed: 1.0 },
      { id: 'DEEP-SPACE PROBE',    sub: 'OWLT ≈ 45 MIN',  at: [0.84, 0.40], speed: 0.8 },
      { id: 'VOYAGER-CLASS',       sub: 'OWLT ≈ 24 H',    at: [0.80, 0.13], speed: 0.65 },
    ],
  },
  /* Phones: the canvas fills only the scene area under the CTAs (see .hero__scene),
     so the whole box is free for the scene. Earth + dish bottom-left, outer
     Solar System toward the top-right; labels sit right of each probe or flip left. */
  narrow: {
    sun: [-0.95, 1.3],
    earth: { at: [0.05, 1.1], r: 0.38 },
    planets: [
      { name: 'MARS',    at: [0.44, 0.78], r: 0.022, color: '#b8735a' },
      { name: 'JUPITER', at: [0.78, 0.42], r: 0.05,  color: '#c9ac7c', bands: true },
      { name: 'SATURN',  at: [0.90, 0.22], r: 0.034, color: '#d8c48e', ring: true },
    ],
    probes: [
      { id: 'CENTAURI-1 · CHIRON', sub: 'AI TRIAGE · ON', at: [0.40, 0.56], speed: 1.0 },
      { id: 'DEEP-SPACE PROBE',    sub: 'OWLT ≈ 45 MIN',  at: [0.90, 0.68], speed: 0.8 },
      { id: 'VOYAGER-CLASS',       sub: 'OWLT ≈ 24 H',    at: [0.48, 0.20], speed: 0.65 },
    ],
  },
};

export function initHeroCanvas(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  let W = 0, H = 0, U = 0;           // viewport size and unit (min side)
  let scene = null;
  let stars = [];
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };  // eased parallax input (-1..1)

  /* ---- Build the scene in pixel space -------------------------------------- */
  function build() {
    ({ w: W, h: H } = fitCanvas(canvas, ctx));
    U = Math.min(W, H);
    const L = W < 768 ? LAYOUTS.narrow : LAYOUTS.wide;
    const P = ([fx, fy]) => ({ x: fx * W, y: fy * H });

    const sun = P(L.sun);
    const earthC = P(L.earth.at);
    const earthR = L.earth.r * U;
    // Ground station sits on Earth's limb, facing the outer Solar System
    const limbAngle = W < 768 ? -1.05 : -0.74;
    const dish = {
      x: earthC.x + Math.cos(limbAngle) * earthR,
      y: earthC.y + Math.sin(limbAngle) * earthR,
      rot: (limbAngle + Math.PI / 2) * 0.3,    // lean a little with the surface, stay mostly upright
      scale: Math.max(0.5, Math.min(1, U / 820)),
    };
    // Where the signal leaves the dish (approx. the feed horn, in world space)
    // (feed ≈ (0,-44) from the elevation pivot (0,-44), tilted 0.32 rad)
    const feed = localToWorld(dish, 14, -86);

    const planets = L.planets.map((p) => ({ ...p, ...P(p.at), rad: Math.max(3, p.r * U) }));
    const orbits = [earthC, ...planets].map((p) => Math.hypot(p.x - sun.x, p.y - sun.y));

    const probes = L.probes.map((p, i) => {
      const pos = P(p.at);
      // Link = quadratic arc from the feed to the probe, bowed "upward"
      const mx = (feed.x + pos.x) / 2, my = (feed.y + pos.y) / 2;
      const dx = pos.x - feed.x, dy = pos.y - feed.y;
      const len = Math.hypot(dx, dy);
      const bow = 0.16 + i * 0.05;
      const ctrl = { x: mx - (dy / len) * len * bow, y: my + (dx / len) * len * bow };
      return {
        ...p, ...pos,
        ctrl, len,
        period: 6 + len / (W * 0.18) / p.speed,   // farther = slower cycle
        offset: i * 1.9,
      };
    });

    scene = { sun, earthC, earthR, dish, feed, planets, orbits, probes };

    // Starfield in 3 parallax layers, deterministic per session
    const rnd = seeded(73);
    const count = Math.round((W * H) / 5200);
    stars = Array.from({ length: count }, () => {
      const depth = rnd();
      return {
        x: rnd() * W, y: rnd() * H,
        r: 0.3 + depth * depth * 1.25,
        depth,
        tw: 0.6 + rnd() * 2.4,          // twinkle speed
        ph: rnd() * Math.PI * 2,
        gold: rnd() < 0.06,
        cross: depth > 0.93,            // a few bright four-pointed stars
      };
    });
  }

  function localToWorld(d, lx, ly) {
    const c = Math.cos(d.rot), s = Math.sin(d.rot);
    return { x: d.x + (lx * c - ly * s) * d.scale, y: d.y + (lx * s + ly * c) * d.scale };
  }

  /* ---- Helpers ---------------------------------------------------------------- */
  const quad = (a, c, b, t) => {
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
  };
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function fourStar(x, y, r, color) {
    const k = r * 0.22;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x + k, y - k, x + r, y);
    ctx.quadraticCurveTo(x + k, y + k, x, y + r);
    ctx.quadraticCurveTo(x - k, y + k, x - r, y);
    ctx.quadraticCurveTo(x - k, y - k, x, y - r);
    ctx.fill();
  }

  /* ---- Draw one frame at time t (seconds) --------------------------------- */
  function draw(t) {
    const s = scene;
    // Ease pointer toward target for a slow, floaty parallax
    pointer.x += (pointer.tx - pointer.x) * 0.04;
    pointer.y += (pointer.ty - pointer.y) * 0.04;
    const px = (d) => pointer.x * d;
    const py = (d) => pointer.y * d;

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, C.navy900);
    bg.addColorStop(1, C.navy800);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Faint warm glow from the off-screen Sun
    const sg = ctx.createRadialGradient(s.sun.x, s.sun.y, 0, s.sun.x, s.sun.y, s.orbits[0] * 1.05);
    sg.addColorStop(0, alpha(C.gold500, 0.22));
    sg.addColorStop(0.75, alpha(C.gold500, 0.04));
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const st of stars) {
      const tw = 0.55 + 0.45 * Math.sin(t * st.tw + st.ph);
      const x = st.x + px(4 + st.depth * 14);
      const y = st.y + py(3 + st.depth * 10);
      if (st.cross) {
        fourStar(x, y, 3.2 + tw * 1.6, alpha(C.star100, 0.55 + 0.4 * tw));
      } else {
        ctx.fillStyle = alpha(st.gold ? C.gold300 : C.star100, (0.25 + 0.6 * st.depth) * tw);
        ctx.beginPath();
        ctx.arc(x, y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Orbits (dotted gold, centred on the Sun)
    ctx.save();
    ctx.translate(px(16), py(12));
    ctx.setLineDash([1, 7]);
    ctx.lineCap = 'round';
    s.orbits.forEach((r, i) => {
      ctx.strokeStyle = alpha(C.gold500, i === 0 ? 0.5 : 0.32);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.sun.x, s.sun.y, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Planets
    for (const p of s.planets) drawPlanet(p);
    ctx.restore();

    // Links + pulses + probes (closest layer)
    ctx.save();
    ctx.translate(px(24), py(18));
    for (const pr of s.probes) drawLink(pr, t);
    for (const pr of s.probes) drawProbe(pr, t);
    ctx.restore();

    // Earth + ground station
    ctx.save();
    ctx.translate(px(10), py(8));
    drawEarth();
    drawDish(t);
    ctx.restore();
  }

  function drawPlanet(p) {
    const g = ctx.createRadialGradient(p.x - p.rad * 0.4, p.y - p.rad * 0.4, p.rad * 0.1, p.x, p.y, p.rad);
    g.addColorStop(0, p.color);
    g.addColorStop(1, alpha(C.navy700, 1));
    if (p.ring) {
      ctx.strokeStyle = alpha(C.gold300, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.rad * 2.1, p.rad * 0.62, -0.35, Math.PI * 0.95, Math.PI * 2.05);
      ctx.stroke();
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.rad, 0, Math.PI * 2);
    ctx.fill();
    if (p.bands) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = alpha(C.navy800, 0.35);
      ctx.lineWidth = Math.max(1, p.rad * 0.14);
      for (const k of [-0.45, -0.1, 0.3]) {
        ctx.beginPath();
        ctx.moveTo(p.x - p.rad, p.y + k * p.rad);
        ctx.lineTo(p.x + p.rad, p.y + k * p.rad + p.rad * 0.08);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (p.ring) {
      ctx.strokeStyle = alpha(C.gold300, 0.55);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.rad * 2.1, p.rad * 0.62, -0.35, Math.PI * 0.05, Math.PI * 0.95);
      ctx.stroke();
    }
    // Mono label
    if (W >= 768) {
      ctx.fillStyle = alpha(C.muted, 0.8);
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(p.name, p.x + p.rad + 8, p.y + p.rad + 12);
    }
  }

  function drawEarth() {
    const { earthC: e, earthR: r } = scene;
    // Atmosphere halo
    const halo = ctx.createRadialGradient(e.x, e.y, r * 0.96, e.x, e.y, r * 1.18);
    halo.addColorStop(0, alpha(C.cyan300, 0.22));
    halo.addColorStop(1, alpha(C.cyan300, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r * 1.18, 0, Math.PI * 2);
    ctx.fill();
    // Body: lit from the Sun (lower-left)
    const body = ctx.createRadialGradient(e.x - r * 0.5, e.y + r * 0.3, r * 0.1, e.x, e.y, r);
    body.addColorStop(0, '#2c5a86');
    body.addColorStop(0.55, '#173458');
    body.addColorStop(1, '#0d1d38');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    ctx.fill();
    // Graticule
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = alpha(C.star100, 0.07);
    ctx.lineWidth = 1;
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, Math.abs(k) / 3.4 * r || 0.5, r, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(e.x - r, e.y + (k / 3.6) * r);
      ctx.lineTo(e.x + r, e.y + (k / 3.6) * r);
      ctx.stroke();
    }
    ctx.restore();
    // Limb
    ctx.strokeStyle = alpha(C.star100, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawDish(t) {
    const d = scene.dish;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    ctx.scale(d.scale, d.scale);
    ctx.fillStyle = C.star100;
    ctx.fill(DISH.pedestal);
    ctx.fill(DISH.yoke);
    // Reflector, tilted toward the probes with a slow tracking sway
    ctx.translate(0, -44);
    ctx.rotate(0.32 + Math.sin(t * 0.25) * 0.04);
    ctx.fillStyle = C.star100;
    ctx.fill(DISH.bowl);
    ctx.strokeStyle = C.star100;
    ctx.lineWidth = 2;
    ctx.stroke(DISH.struts);
    ctx.fillStyle = C.gold500;
    ctx.fill(DISH.feed);
    ctx.restore();
  }

  /* One uplink → ack → downlink cycle per probe */
  function drawLink(pr, t) {
    const a = scene.feed, c = pr.ctrl, b = pr;
    // Dotted path
    ctx.setLineDash([2, 6]);
    ctx.strokeStyle = alpha(C.star100, 0.16);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const phase = ((t + pr.offset) % pr.period) / pr.period;   // 0..1
    // 0–0.42 uplink · 0.42–0.52 ack · 0.52–0.94 downlink · rest idle
    if (phase < 0.42) {
      pulse(a, c, b, ease(phase / 0.42), C.cyan300);
      if (phase < 0.08) ripple(a.x, a.y, phase / 0.08, C.cyan300);
    } else if (phase < 0.52) {
      ripple(b.x, b.y, (phase - 0.42) / 0.1, C.gold300);
    } else if (phase < 0.94) {
      pulse(b, c, a, ease((phase - 0.52) / 0.42), C.gold500);
    }
  }

  function pulse(a, c, b, tt, color) {
    // A short train of dots with a fading tail
    for (let k = 0; k < 6; k++) {
      const tk = tt - k * 0.012;
      if (tk < 0 || tk > 1) continue;
      const p = quad(a, c, b, tk);
      const r = k === 0 ? 2.6 : 1.8 - k * 0.2;
      ctx.fillStyle = alpha(color, k === 0 ? 1 : 0.6 - k * 0.09);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.6, r), 0, Math.PI * 2);
      ctx.fill();
    }
    const head = quad(a, c, b, tt);
    const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 12);
    glow.addColorStop(0, alpha(color, 0.45));
    glow.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  function ripple(x, y, k, color) {
    ctx.strokeStyle = alpha(color, 0.6 * (1 - k));
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, 6 + k * 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawProbe(pr, t) {
    const scale = W < 768 ? 1.05 : 1.35;
    ctx.save();
    ctx.translate(pr.x, pr.y);
    // Gentle station-keeping drift
    ctx.translate(Math.sin(t * 0.4 + pr.offset) * 1.5, Math.cos(t * 0.3 + pr.offset) * 1.5);
    ctx.rotate(-0.5 + Math.sin(t * 0.2 + pr.offset) * 0.06);
    ctx.scale(scale, scale);
    ctx.fillStyle = C.gold500;
    ctx.fill(SAT);
    ctx.beginPath();
    ctx.arc(0, -10, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Label: ID in light gold, status in muted (phones too: the scene has its own area there)
    if (W >= 320) {
      const idFont = '500 11px "JetBrains Mono", ui-monospace, monospace';
      const subFont = '400 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.font = idFont;
      let w = ctx.measureText(pr.id).width;
      ctx.font = subFont;
      w = Math.max(w, ctx.measureText(pr.sub).width);
      // Flip the label to the left of the probe if it would run off the canvas
      const flip = pr.x + 18 + w > W - 12;
      const lx = flip ? pr.x - 18 : pr.x + 18;
      ctx.textAlign = flip ? 'right' : 'left';
      ctx.font = idFont;
      ctx.fillStyle = C.gold300;
      ctx.fillText(pr.id, lx, pr.y - 4);
      ctx.font = subFont;
      ctx.fillStyle = alpha(C.muted, 0.9);
      ctx.fillText(pr.sub, lx, pr.y + 9);
      ctx.textAlign = 'left';
    }
  }

  /* ---- Lifecycle --------------------------------------------------------------- */
  // A representative still frame for reduced motion: pulses mid-flight
  const still = () => { pointer.x = pointer.tx = 0; pointer.y = pointer.ty = 0; draw(4.2); };

  build();
  const loop = visibleLoop(canvas, (t) => draw(t), still);
  if (prefersReducedMotion()) still();

  // Rebuild only when the canvas box really changes size (not on every iOS toolbar resize)
  let lastSize = `${Math.round(W)}x${Math.round(H)}`;
  const rebuild = debounce(() => {
    const r = canvas.getBoundingClientRect();
    const size = `${Math.round(r.width)}x${Math.round(r.height)}`;
    if (size === lastSize) return;
    build();
    lastSize = `${Math.round(W)}x${Math.round(H)}`;
    if (prefersReducedMotion()) still();
  }, 120);
  if ('ResizeObserver' in window) new ResizeObserver(rebuild).observe(canvas);
  else window.addEventListener('resize', rebuild);
  // Redraw the still frame once fonts arrive so labels use JetBrains Mono
  document.fonts?.ready.then(() => { if (prefersReducedMotion()) still(); });

  // Parallax input: mouse on desktop, device tilt on phones (no permission prompt)
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    pointer.tx = (e.clientX / innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null) return;
    pointer.tx = Math.max(-1, Math.min(1, e.gamma / 30));
    pointer.ty = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
  }, { passive: true });

  return loop;
}
