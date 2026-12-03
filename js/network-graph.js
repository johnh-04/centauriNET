/**
 * The Network — interactive constellation
 *
 * The nodes are plain <a> links in a list (works without JS and doubles as the
 * mobile layout). On desktop this module:
 *  - draws the edges between related nodes (from data-links) into the SVG
 *  - places small labels on selected edges
 *  - on hover / focus / tap highlights a node, its edges and its neighbours,
 *    and mirrors its summary into the side card
 *  - on touch: first tap selects, second tap follows the link
 */
const DESKTOP = window.matchMedia('(min-width: 64em)');
const SVG_NS = 'http://www.w3.org/2000/svg';

export function initNetworkGraph(root) {
  const svg = root.querySelector('.graph__lines');
  const nodes = [...root.querySelectorAll('.node')];
  const byId = new Map(nodes.map((n) => [n.dataset.node, n]));
  const card = document.getElementById('graph-card');

  /* ---- Positions (percent of the graph box), read from --x / --y --------- */
  const pos = (n) => ({
    x: parseFloat(n.style.getPropertyValue('--x')),
    y: parseFloat(n.style.getPropertyValue('--y')),
  });

  /* ---- Edges: unique unordered pairs from data-links ----------------------- */
  const edges = [];
  const seen = new Set();
  for (const n of nodes) {
    for (const other of (n.dataset.links || '').split(/\s+/).filter(Boolean)) {
      const key = [n.dataset.node, other].sort().join('|');
      if (seen.has(key) || !byId.has(other)) continue;
      seen.add(key);
      edges.push({ a: n.dataset.node, b: other, key });
    }
  }

  // Draw each edge as a gentle curve bowing away from the centre of the graph
  for (const e of edges) {
    const p = pos(byId.get(e.a));
    const q = pos(byId.get(e.b));
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const dx = q.x - p.x, dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    // Normal pointing away from the graph centre (50, 50)
    let nx = -dy / len, ny = dx / len;
    if ((mx - 50) * nx + (my - 50) * ny < 0) { nx = -nx; ny = -ny; }
    const bend = e.a === 'core' || e.b === 'core' ? 0 : len * 0.12;
    e.ctrl = { x: mx + nx * bend, y: my + ny * bend };
    e.mid = { x: 0.25 * p.x + 0.5 * e.ctrl.x + 0.25 * q.x, y: 0.25 * p.y + 0.5 * e.ctrl.y + 0.25 * q.y };

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M${p.x} ${p.y} Q${e.ctrl.x} ${e.ctrl.y} ${q.x} ${q.y}`);
    path.setAttribute('class', `edge${e.a === 'next' || e.b === 'next' ? ' edge--dashed' : ''}`);
    svg.appendChild(path);
    e.el = path;
  }

  /* ---- Edge labels -------------------------------------------------------- */
  const tpl = root.querySelector('#edge-labels');
  if (tpl) {
    for (const span of tpl.content.querySelectorAll('[data-edge]')) {
      const key = span.dataset.edge.split(' ').sort().join('|');
      const e = edges.find((x) => x.key === key);
      if (!e) continue;
      const label = document.createElement('span');
      label.className = 'edge-label';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = span.textContent;
      label.style.left = `${e.mid.x}%`;
      label.style.top = `${e.mid.y}%`;
      root.appendChild(label);
      e.label = label;
    }
  }

  /* ---- Card ------------------------------------------------------------ */
  const nameOf = (n) => n.querySelector('.node__name').textContent.trim();
  const fill = (n) => {
    if (!card) return;
    const id = n.dataset.node;
    card.querySelector('[data-card-id]').textContent = id === 'core' ? 'CORE' : nameOf(n).toUpperCase();
    card.querySelector('[data-card-title]').innerHTML = n.querySelector('.node__name').innerHTML;
    card.querySelector('[data-card-desc]').textContent = n.querySelector('.node__desc').textContent;
    const linked = n.dataset.links.split(' ').map((l) => byId.get(l)).filter(Boolean).map(nameOf);
    card.querySelector('[data-card-links]').textContent = `Linked to: ${linked.join(' · ')}`;
    const go = card.querySelector('[data-card-go]');
    const href = n.querySelector('a').getAttribute('href');
    go.hidden = id === 'core';
    go.setAttribute('href', href);
    go.firstChild.textContent = id === 'next' ? 'See the roadmap ' : `Go to ${nameOf(n)} `;
  };

  /* ---- Highlighting ------------------------------------------------------- */
  let active = null;
  const activate = (n) => {
    active = n;
    const id = n.dataset.node;
    const linked = new Set(n.dataset.links.split(' '));
    root.classList.add('has-active');
    for (const m of nodes) {
      m.classList.toggle('is-active', m === n);
      m.classList.toggle('is-linked', linked.has(m.dataset.node));
    }
    for (const e of edges) {
      const lit = e.a === id || e.b === id;
      e.el.classList.toggle('is-lit', lit);
      e.label?.classList.toggle('is-lit', lit);
    }
    fill(n);
  };
  const reset = () => {
    active = null;
    root.classList.remove('has-active');
    nodes.forEach((m) => m.classList.remove('is-active', 'is-linked'));
    edges.forEach((e) => { e.el.classList.remove('is-lit'); e.label?.classList.remove('is-lit'); });
    fill(byId.get('core'));
  };

  for (const n of nodes) {
    const link = n.querySelector('a');
    link.addEventListener('pointerenter', (ev) => { if (ev.pointerType === 'mouse' && DESKTOP.matches) activate(n); });
    link.addEventListener('focus', () => { if (DESKTOP.matches) activate(n); });
    // Touch on the desktop layout: first tap selects, second tap navigates
    link.addEventListener('click', (ev) => {
      if (!DESKTOP.matches) return;
      if (n.dataset.node === 'core') { ev.preventDefault(); activate(n); return; }
      if (link.dataset.armed !== 'true' && matchMedia('(hover: none)').matches) {
        ev.preventDefault();
        nodes.forEach((m) => { m.querySelector('a').dataset.armed = 'false'; });
        link.dataset.armed = 'true';
        activate(n);
      }
    });
  }
  root.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') reset(); });
  root.addEventListener('focusout', (ev) => { if (!root.contains(ev.relatedTarget) && !card?.contains(ev.relatedTarget)) reset(); });

  DESKTOP.addEventListener('change', () => { if (!DESKTOP.matches) reset(); });
  return { activate: (id) => byId.has(id) && activate(byId.get(id)), reset, get active() { return active; } };
}
