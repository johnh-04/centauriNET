/**
 * CentauriNET — main entry (ES module, loaded with type="module" → deferred)
 *
 * - navbar: transparent → glass on scroll, mobile menu, active-section link
 * - reveal-on-scroll, pausing CSS animations of off-screen sections
 * - orbit dividers: a satellite travelling along a dotted gold arc
 * - footer year + live UTC mission clock
 * - lazy-loads the heavier interactive modules when their section approaches
 */
import { visibleLoop } from './utils.js';

/* ---- Navbar --------------------------------------------------------------- */
function initNav() {
  const nav = document.getElementById('site-nav');
  const toggle = nav.querySelector('.nav-toggle');
  const overlay = document.getElementById('mobile-menu');
  const closeBtn = overlay.querySelector('.mobile-menu__close');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeDefault = themeMeta?.getAttribute('content');
  const MENU_THEME = '#0A1120';   // --navy-900
  const mobile = window.matchMedia('(max-width: 71.99em)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 24);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  /* Scroll lock that holds on iOS Safari: pin <body> at the current offset. */
  let savedY = 0;
  const lockScroll = () => {
    savedY = window.scrollY;
    Object.assign(document.body.style, { position: 'fixed', top: `-${savedY}px`, left: '0', right: '0', width: '100%', overflow: 'hidden' });
  };
  const unlockScroll = () => {
    Object.assign(document.body.style, { position: '', top: '', left: '', right: '', width: '', overflow: '' });
    // 'instant' bypasses html { scroll-behavior: smooth }: we're putting the page back, not animating
    window.scrollTo({ top: savedY, left: 0, behavior: 'instant' });
  };

  // Everything except the overlay (header, main, footer, skip link…) is inert while open
  const background = () => [...document.body.children].filter((el) => el !== overlay && el.tagName !== 'SCRIPT');
  const focusables = () => [...overlay.querySelectorAll('a[href], button:not([disabled])')];

  let open = false;
  let hideTimer = 0;
  const setOpen = (next, { restoreFocus = true } = {}) => {
    if (next === open) return;
    open = next;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.documentElement.classList.toggle('menu-open', open);
    themeMeta?.setAttribute('content', open ? MENU_THEME : themeDefault);
    background().forEach((el) => { el.inert = open; });
    clearTimeout(hideTimer);
    if (open) {
      lockScroll();
      overlay.hidden = false;
      overlay.scrollTop = 0;
      void overlay.offsetWidth;                 // commit display before starting the fade
      overlay.classList.add('is-open');
      requestAnimationFrame(() => overlay.querySelector('.mobile-menu__links a')?.focus({ preventScroll: true }));
    } else {
      overlay.classList.remove('is-open');
      unlockScroll();
      const hide = () => { if (!open) overlay.hidden = true; };
      if (reduced.matches) hide(); else hideTimer = setTimeout(hide, 260);
      if (restoreFocus) toggle.focus({ preventScroll: true });
    }
  };

  toggle.addEventListener('click', () => setOpen(true));
  closeBtn.addEventListener('click', () => setOpen(false));

  // Menu link (or the logo): close, restoring the scroll position, then glide to the section
  overlay.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link || !open) return;
    const target = document.getElementById(link.hash.slice(1));
    e.preventDefault();
    setOpen(false, { restoreFocus: false });
    if (!target) return;
    // scrollIntoView honours html { scroll-padding-top } (header height + safe area + 16px)
    // and tracks the target even if layout above it shifts during the animation.
    target.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block: 'start' });
    history.pushState(null, '', link.hash);
    // Move focus to the section for keyboard / screen-reader users, without a jump
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });

  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
    if (e.key === 'Tab') {
      // Focus trap, handled entirely here: Safari's default Tab skips links
      e.preventDefault();
      const items = focusables();
      const i = items.indexOf(document.activeElement);
      const next = i === -1 ? 0 : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    }
  });

  // Rotating a tablet / resizing to desktop width closes the overlay
  mobile.addEventListener('change', (e) => { if (!e.matches) setOpen(false, { restoreFocus: false }); });

  // Highlight the link of the section currently in view (header + overlay menus)
  const links = new Map();
  document.querySelectorAll('.site-nav__links a, .mobile-menu__links a').forEach((a) => {
    const id = a.hash.slice(1);
    links.set(id, [...(links.get(id) || []), a]);
  });
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      links.forEach((list) => list.forEach((a) => a.removeAttribute('aria-current')));
      links.get(entry.target.id)?.forEach((a) => a.setAttribute('aria-current', 'true'));
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

/* ---- Reveal on scroll + pause off-screen CSS animations ------------------ */
function initReveal() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

  const pauser = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle('is-paused', !e.isIntersecting);
  });
  document.querySelectorAll('[data-pause-offscreen]').forEach((el) => pauser.observe(el));
}

/* ---- Orbit dividers -------------------------------------------------------
   <svg class="orbit-divider" data-orbit> with a path.orbit-path and a
   g.orbit-sat: the satellite rides the path, oriented along its tangent. */
function initOrbitDividers() {
  document.querySelectorAll('[data-orbit]').forEach((svg, i) => {
    const path = svg.querySelector('.orbit-path');
    const sat = svg.querySelector('.orbit-sat');
    if (!path || !sat) return;
    const len = path.getTotalLength();
    const period = 18 + i * 3;          // seconds per pass, slightly varied

    const place = (k) => {
      const p = path.getPointAtLength(k * len);
      const q = path.getPointAtLength(Math.min(len, k * len + 1));
      const ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      sat.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${ang})`);
    };
    // Still frame for reduced motion: parked near the top of the arc
    const still = () => place(0.5);
    still();
    visibleLoop(svg, (t) => {
      const k = ((t + i * 5) % period) / period;
      place(0.04 + k * 0.92);
    }, still);
  });
}

/* ---- Footer year + UTC clocks --------------------------------------------- */
function initClocks() {
  const year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  const short = document.querySelectorAll('[data-utc]');
  const full = document.querySelectorAll('[data-utc-full]');
  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    const d = new Date();
    const hms = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    const ymd = `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
    short.forEach((el) => { el.textContent = `UTC ${hms}`; });
    full.forEach((el) => { el.textContent = `${ymd} ${hms} UTC`; });
  };
  tick();
  setInterval(tick, 1000);
}

/* ---- Links that preselect a contact topic, e.g. <a href="#contact" data-topic="careers"> */
function initTopicLinks() {
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-topic]');
    const select = document.getElementById('cf-topic');
    if (link && select) select.value = link.dataset.topic;
  });
}

/* ---- Lazy module loader ----------------------------------------------------
   Imports a module (and calls its init) when the target nears the viewport. */
function lazy(selector, load, margin = '400px') {
  const el = document.querySelector(selector);
  if (!el) return;
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    load(el).catch((err) => console.error(`[CentauriNET] ${selector}:`, err));
  }, { rootMargin: margin });
  io.observe(el);
}

/* ---- Boot ------------------------------------------------------------------ */
initNav();
initReveal();
initClocks();
initOrbitDividers();
initTopicLinks();

// Hero is above the fold: load immediately
import('./hero-canvas.js').then(({ initHeroCanvas }) => {
  const canvas = document.getElementById('hero-canvas');
  if (canvas) initHeroCanvas(canvas);
});

lazy('#network-graph', async (el) => (await import('./network-graph.js')).initNetworkGraph(el));
lazy('#satellite', async (el) => (await import('./satellite.js')).initSatellite(el));
lazy('#teambro-wave', async (el) => (await import('./teambro-wave.js')).initTeambroWave(el));
lazy('#contact-form', async (el) => (await import('./contact.js?v=20261205')).initContact(el), '800px');

