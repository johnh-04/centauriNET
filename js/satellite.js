/**
 * CENTAURI-1 — exploded satellite
 *
 * - explodes the spacecraft (adds .is-exploded) when it scrolls into view
 * - hover / tap on an SVG part, or the subsystem buttons, selects a part:
 *   highlights it and its leader line, and shows the matching card
 * The buttons are the keyboard/screen-reader interface; the SVG parts are
 * extra pointer targets. Without JS all cards are simply listed.
 */
import { prefersReducedMotion } from './utils.js';

export function initSatellite(root) {
  const parts = [...root.querySelectorAll('.part')];
  const tabs = [...root.querySelectorAll('.sat-tab')];
  const cards = [...root.querySelectorAll('.sat-card')];
  const leaders = [...root.querySelectorAll('[data-leader]')];

  const select = (id) => {
    parts.forEach((p) => p.classList.toggle('is-active', p.dataset.part === id));
    leaders.forEach((l) => l.classList.toggle('is-active', l.dataset.leader === id));
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.part === id)));
    cards.forEach((c) => c.classList.toggle('is-active', c.dataset.part === id));
  };

  // Explode on first view (instantly with reduced motion: CSS transitions are 0)
  const explode = () => root.classList.add('is-exploded');
  if (prefersReducedMotion()) explode();
  else {
    root.classList.add('is-armed');   // start assembled, explode on view
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setTimeout(explode, 250); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(root.querySelector('.sat-figure') || root);
  }

  for (const p of parts) {
    p.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') select(p.dataset.part); });
    p.addEventListener('click', () => select(p.dataset.part));
  }
  for (const t of tabs) t.addEventListener('click', () => select(t.dataset.part));

  // Arrow keys move between subsystem buttons (roving focus)
  root.querySelector('.sat-tabs')?.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0 || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    select(next.dataset.part);
  });

  select('obc');
}
