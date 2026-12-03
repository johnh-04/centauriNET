/**
 * TeamBRO — simulated speaker-aware voice demo
 *
 * Three simulated speakers take turns in a loop. While someone talks, the
 * waveform takes that speaker's colour and the "Voice ID" label updates; then
 * TeamBRO answers with a bubble showing the context it remembered.
 * The legend buttons pick a speaker manually (and are the only way to change
 * speaker when reduced motion is on). The loop pauses off-screen.
 */
import { COLORS as C, alpha, visibleLoop, fitCanvas, debounce, prefersReducedMotion } from './utils.js';

// Illustrative dialogue — fictional people, not real users
const SPEAKERS = [
  {
    name: 'Giulia', color: C.gold300, css: 'var(--gold-300)', conf: '0.96', pitch: 1.25,
    user: '“Hey TeamBRO, where were we with the supplier email?”',
    memory: 'Remembered · Tue 16:40 · “revised quote”',
    reply: 'Hi Giulia — on Tuesday you asked me to remind you about the revised quote. A draft is ready for you to review.',
  },
  {
    name: 'Marco', color: C.cyan300, css: 'var(--cyan-300)', conf: '0.93', pitch: 0.8,
    user: '“Can you take notes for the eleven o\'clock?”',
    memory: 'Preference · action items first',
    reply: 'Sure, Marco. Last time you wanted the action items at the top — I\'ll do the same and send them after the call.',
  },
  {
    name: 'Sara', color: C.star100, css: 'var(--star-100)', conf: '0.95', pitch: 1.05,
    user: '“Anything I promised to do this week?”',
    memory: 'To-dos · 2 open since Monday',
    reply: 'Two things, Sara: review the test plan and book the lab for Thursday. Want a reminder at 9:00?',
  },
];
const TURN = 7;          // seconds per speaker
const TALK = 2.8;        // seconds of speech at the start of each turn

export function initTeambroWave(root) {
  const canvas = root.querySelector('.tb-wave');
  const ctx = canvas.getContext('2d');
  const el = {
    speaker: root.querySelector('[data-tb-speaker]'),
    name: root.querySelector('.tb-speaker__name'),
    conf: root.querySelector('[data-tb-conf]'),
    user: root.querySelector('[data-tb-user]'),
    bro: root.querySelector('[data-tb-bro]'),
    memory: root.querySelector('[data-tb-memory]'),
    reply: root.querySelector('[data-tb-reply]'),
    btns: [...root.querySelectorAll('.tb-legend__btn')],
    bubbles: root.querySelector('[data-tb-bubbles]'),
  };

  /* Reserve the height of the longest exchange, so switching speaker (different
     text lengths → different line counts) never shifts the page below. */
  function reserveHeight() {
    const box = el.bubbles;
    const saved = [el.user.textContent, el.memory.textContent, el.reply.textContent];
    box.style.minHeight = '';
    let max = 0;
    for (const s of SPEAKERS) {
      el.user.textContent = s.user; el.memory.textContent = s.memory; el.reply.textContent = s.reply;
      max = Math.max(max, box.offsetHeight);
    }
    [el.user.textContent, el.memory.textContent, el.reply.textContent] = saved;
    box.style.minHeight = `${Math.ceil(max)}px`;
  }
  reserveHeight();
  document.fonts?.ready.then(reserveHeight);

  let W = 0, H = 0;
  let current = -1;
  let offset = 0;        // shifts the loop clock when a speaker is picked manually
  let lastT = 0;
  const resize = () => ({ w: W, h: H } = fitCanvas(canvas, ctx));
  resize();

  /* ---- UI state ---------------------------------------------------------- */
  function show(i, phase = 'reply') {
    const s = SPEAKERS[i];
    if (i !== current) {
      current = i;
      el.speaker.style.setProperty('--spk', s.css);
      el.name.textContent = s.name;
      el.conf.textContent = s.conf;
      el.user.textContent = s.user;
      el.memory.textContent = s.memory;
      el.reply.textContent = s.reply;
      el.btns.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      root.style.setProperty('--spk', s.css);
    }
    root.dataset.phase = phase;   // CSS shows/hides the bubbles
  }

  /* ---- Waveform -------------------------------------------------------------
     A mirrored bar spectrum; amplitude follows a syllable-like envelope while
     talking and decays to a gentle idle "breathing" line otherwise. */
  const BARS = 64;
  const levels = new Float32Array(BARS);

  function draw(t, talking, s) {
    ctx.clearRect(0, 0, W, H);
    const mid = H / 2;
    const gap = 3;
    const bw = Math.max(2, (W - gap * (BARS - 1)) / BARS);
    // Syllable envelope: a few overlapping bumps per second
    const env = talking
      ? 0.35 + 0.65 * Math.abs(Math.sin(t * 5.3 * s.pitch) * Math.sin(t * 2.1 + 1.3))
      : 0.04;

    for (let i = 0; i < BARS; i++) {
      const x = i / (BARS - 1);
      // Formant-ish shape: louder in the middle of the spectrum, varies per speaker
      const shape = Math.exp(-Math.pow((x - 0.5) / (0.22 * s.pitch), 2));
      const jitter = 0.55 + 0.45 * Math.sin(t * (7 + i * 0.37) * s.pitch + i * 1.7);
      const target = talking ? env * (0.15 + 0.85 * shape) * jitter : 0.04 + 0.03 * Math.sin(t * 1.5 + i * 0.3);
      levels[i] += (target - levels[i]) * 0.25;
      const h = Math.max(2, levels[i] * (H * 0.9));
      ctx.fillStyle = alpha(s.color, 0.35 + 0.65 * Math.min(1, levels[i] * 1.6));
      const bx = i * (bw + gap);
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, mid - h / 2, bw, h, bw / 2) : ctx.rect(bx, mid - h / 2, bw, h);
      ctx.fill();
    }
    // Centre line
    ctx.fillStyle = alpha(C.star100, 0.08);
    ctx.fillRect(0, mid - 0.5, W, 1);
  }

  /* ---- Loop ---------------------------------------------------------------- */
  function frame(t) {
    lastT = t;
    const clock = t + offset;
    const i = Math.floor(clock / TURN) % SPEAKERS.length;
    const k = clock % TURN;
    const talking = k < TALK;
    show(i, k < 0.6 ? 'listen' : talking ? 'talk' : 'reply');
    draw(t, talking, SPEAKERS[i]);
  }

  // Reduced motion: a still frame with the speaker's voice "frozen" mid-word
  function still() {
    const i = Math.max(0, current);
    show(i, 'reply');
    for (let n = 0; n < 12; n++) draw(1.37 + n * 0.016, true, SPEAKERS[i]);
  }

  el.btns.forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.speaker);
    if (prefersReducedMotion()) { current = -1; show(i, 'reply'); current = i; still(); return; }
    // Jump the loop clock to the start of this speaker's turn
    const clock = lastT + offset;
    const cycle = TURN * SPEAKERS.length;
    const base = Math.floor(clock / cycle) * cycle;
    offset += base + i * TURN - clock;
  }));

  show(0, 'reply');
  visibleLoop(root, frame, still);
  if (prefersReducedMotion()) still();
  window.addEventListener('resize', debounce(() => { resize(); reserveHeight(); if (prefersReducedMotion()) still(); }, 150));
}
