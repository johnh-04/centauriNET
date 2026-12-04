"""
CentauriNET business cards — print-ready SVG / PDF / PNG generator.

Reads business-card/cards.json and writes, for every person:
  business-card/<slug>/front.svg, back.svg      full bleed, 91 × 61 mm, text as outlines
  business-card/<slug>/business-card.pdf        2 pages (front, back), TrimBox/BleedBox set
  business-card/<slug>/front.png, back.png      300 dpi preview, trimmed to 85 × 55 mm

Geometry (mm): trim 85 × 55, bleed 3 on every side, safe margin 4 inside the trim.
All text is shaped with HarfBuzz (kerning + tracking) from the site's own variable
fonts and written as vector paths, so nothing depends on fonts at the print shop.

Requirements: fonttools brotli uharfbuzz segno pypdf  +  rsvg-convert, zbarimg (QR check)
    python business-card/tools/make_cards.py
"""
from __future__ import annotations

import io
import json
import math
import re
import shutil
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import segno
import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
CARD = ROOT / 'business-card'
FONTS = ROOT / 'assets/fonts'

BLEED, SAFE = 3.0, 4.0
TRIM_W, TRIM_H = 85.0, 55.0
W, H = TRIM_W + 2 * BLEED, TRIM_H + 2 * BLEED            # 91 × 61
SX0, SY0 = BLEED + SAFE, BLEED + SAFE                      # safe area 7..84 × 7..54
SX1, SY1 = W - BLEED - SAFE, H - BLEED - SAFE

CFG = json.loads((CARD / 'cards.json').read_text())
# Private people (git-ignored): same format, merged by slug
_local = CARD / 'cards.local.json'
if _local.exists():
    _extra = {x['slug']: x for x in json.loads(_local.read_text())['people']}
    CFG['people'] = [_extra.pop(x['slug'], x) for x in CFG['people']] + list(_extra.values())
C = CFG['colors']


# ---------------------------------------------------------------- text → outlines
FONT_FILES = {'grotesk': 'space-grotesk-latin-var.woff2', 'inter': 'inter-latin-var.woff2'}


@lru_cache(None)
def font(family: str, wght: int):
    tt = TTFont(FONTS / FONT_FILES[family])
    tt = instancer.instantiateVariableFont(tt, {'wght': wght})
    tt.flavor = None
    buf = io.BytesIO(); tt.save(buf)
    hbfont = hb.Font(hb.Face(hb.Blob(buf.getvalue())))
    return tt, hbfont


def shape(text: str, family: str, wght: int, size: float, tracking: float = 0.0):
    """Return (glyphs, width) with glyphs = [(name, x_offset_mm, y_offset_mm)]."""
    tt, hbf = font(family, wght)
    upem = tt['head'].unitsPerEm
    s = size / upem
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties()
    hb.shape(hbf, buf, {'kern': True, 'liga': True})
    order = tt.getGlyphOrder()
    x, out = 0.0, []
    infos, pos = buf.glyph_infos, buf.glyph_positions
    for i, (info, p) in enumerate(zip(infos, pos)):
        out.append((order[info.codepoint], x + p.x_offset * s, p.y_offset * s))
        x += p.x_advance * s
        if i < len(infos) - 1:
            x += tracking * size
    return out, x


def text(t: str, x: float, y: float, family: str, wght: int, size: float, fill: str,
         tracking: float = 0.0, anchor: str = 'start', opacity: float | None = None):
    """Outlined text at baseline y. Returns (svg, width)."""
    tt, _ = font(family, wght)
    glyphs, width = shape(t, family, wght, size, tracking)
    if anchor == 'middle': x -= width / 2
    elif anchor == 'end': x -= width
    s = size / tt['head'].unitsPerEm
    gs = tt.getGlyphSet()
    pen = SVGPathPen(gs, ntos=lambda v: f'{v:.3f}'.rstrip('0').rstrip('.'))
    for name, gx, gy in glyphs:
        gs[name].draw(TransformPen(pen, (s, 0, 0, -s, x + gx, y - gy)))
    op = f' fill-opacity="{opacity}"' if opacity is not None else ''
    return f'<path fill="{fill}"{op} d="{pen.getCommands()}"/>', width


def wrap(t: str, family: str, wght: int, size: float, max_w: float, tracking=0.0):
    words, lines, cur = t.split(), [], ''
    for w in words:
        trial = f'{cur} {w}'.strip()
        if cur and shape(trial, family, wght, size, tracking)[1] > max_w:
            lines.append(cur); cur = w
        else:
            cur = trial
    return lines + [cur]


def fit_size(t, family, wght, size, max_w, tracking=0.0):
    w = shape(t, family, wght, size, tracking)[1]
    return size if w <= max_w else size * max_w / w


# ---------------------------------------------------------------- shared art
def logo_groups(name: str):
    svg = (CARD / f'assets/{name}.svg').read_text()
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    groups = re.findall(r'(<g id="(?:gold|white)".*?</g>)', svg, re.S)
    return vb[2], vb[3], '\n'.join(groups)


def place_logo(name, cx, cy, width, opacity=None, mono=None):
    lw, lh, g = logo_groups(name)
    s = width / lw
    if mono:   # single-colour version (watermark)
        g = re.sub(r'fill="#[0-9A-Fa-f]{6}"', f'fill="{mono}"', g)
    g = g.replace('id="gold"', f'id="{name}-gold"').replace('id="white"', f'id="{name}-white"')
    op = f' opacity="{opacity}"' if opacity is not None else ''
    return (f'<g{op} transform="translate({cx - width / 2:.3f} {cy - lh * s / 2:.3f}) scale({s:.6f})">{g}</g>',
            lh * s)


STAR = 'M12 0C12.9 7.6 16.4 11.1 24 12 16.4 12.9 12.9 16.4 12 24 11.1 16.4 7.6 12.9 0 12 7.6 11.1 11.1 7.6 12 0Z'


def star(cx, cy, size, fill, opacity):
    s = size / 24
    return (f'<path fill="{fill}" fill-opacity="{opacity}" transform="translate({cx - size / 2:.3f} {cy - size / 2:.3f}) '
            f'scale({s:.4f})" d="{STAR}"/>')


def satellite(cx, cy, size, angle, fill):
    s = size / 24
    return (f'<g fill="{fill}" transform="translate({cx:.3f} {cy:.3f}) rotate({angle:.1f}) scale({s:.4f})">'
            '<rect x="-2.8" y="-2.4" width="5.6" height="5" rx=".6"/>'
            '<rect x="-11" y="-1.3" width="6.6" height="3"/><rect x="4.4" y="-1.3" width="6.6" height="3"/>'
            '<rect x="-4.6" y="-.1" width="1.9" height=".7"/><rect x="2.7" y="-.1" width="1.9" height=".7"/>'
            '<path d="M-4.4-7.2Q0-1.6 4.4-7.2Z"/><rect x="-.35" y="-9.6" width=".7" height="5"/>'
            '<circle cx="0" cy="-10" r="1"/></g>')


def doc(body: str, title: str) -> str:
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{W:g}mm" height="{H:g}mm" viewBox="0 0 {W:g} {H:g}">\n'
            f'<title>{title}</title>\n'
            f'<!-- Trim 85×55 mm at ({BLEED:g},{BLEED:g}); 3 mm bleed; safe area {SX0:g}..{SX1:g} × {SY0:g}..{SY1:g} mm -->\n'
            f'<rect id="background" width="{W:g}" height="{H:g}" fill="{C["navy"]}"/>\n{body}\n</svg>\n')


# ---------------------------------------------------------------- front
def front() -> str:
    parts = []
    # Orbital arc — a large circle centred off-card (down-left); only the stretch
    # that sweeps through the top-right corner (top edge x≈55 → right edge y≈38) shows.
    ocx, ocy, orr = 20.5, 68.5, 74.0
    parts.append(f'<circle cx="{ocx}" cy="{ocy}" r="{orr}" fill="none" stroke="{C["gold"]}" stroke-width="0.18"/>')
    # satellite riding the arc at the point nearest the corner (inside the safe area)
    a = math.atan2(BLEED - ocy, (W - BLEED) - ocx)
    sx, sy = ocx + orr * math.cos(a), ocy + orr * math.sin(a)
    parts.append(f'<circle cx="{sx:.3f}" cy="{sy:.3f}" r="2.2" fill="{C["navy"]}"/>')   # gap in the orbit
    parts.append(satellite(sx, sy, 3.8, math.degrees(a) + 90, C['gold']))
    # a few faint four-point stars
    for x, y, s, o in [(12.5, 11.5, 1.6, .55), (20, 47.5, 1.0, .35), (79, 46, 1.3, .45), (33, 9.5, .8, .3), (66, 52, .8, .3)]:
        parts.append(star(x, y, s, C['white'], o))

    logo, lh = place_logo('logo-full', W / 2, 27.6, 52)
    parts.append(logo)
    tag_y = 27.6 + lh / 2 + 6.2
    size = fit_size(CFG['tagline'], 'grotesk', 500, 1.75, 62, tracking=0.22)
    t, _ = text(CFG['tagline'], W / 2, tag_y, 'grotesk', 500, size, C['white'], tracking=0.22, anchor='middle', opacity=.82)
    parts.append(t)
    return doc('\n'.join(parts), 'CentauriNET — business card front')


# ---------------------------------------------------------------- back
ICON = {  # 24-unit line icons, stroked
    'work-email': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M3.5 12.2 12 15l8.5-2.8"/>',
    'email': '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.8 7 12 13l8.2-6"/>',
    'phone': '<path d="M6.6 3.5h3l1.5 4.2-2 1.3a11 11 0 0 0 5.9 5.9l1.3-2 4.2 1.5v3a1.8 1.8 0 0 1-2 1.8A17 17 0 0 1 4.8 5.5a1.8 1.8 0 0 1 1.8-2Z"/>',
    'web': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3Z"/>',
    'linkedin': '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V17M8 7.2v.1M11.8 17v-6.5M11.8 13.4c0-1.8 1.2-2.9 2.6-2.9s2.4 1 2.4 2.9V17"/>',
}


def icon(kind, x, y, size, color):
    s = size / 24
    return (f'<g fill="none" stroke="{color}" stroke-width="{1.7:.2f}" stroke-linecap="round" stroke-linejoin="round" '
            f'transform="translate({x:.3f} {y:.3f}) scale({s:.4f})">{ICON[kind]}</g>')


def qr_block(url, x, y, code_mm):
    q = segno.make(url, error='m', micro=False, boost_error=False)
    n = q.symbol_size(border=0)[0]
    m = code_mm / n
    quiet = 4 * m
    side = code_mm + 2 * quiet
    d = []
    for r, row in enumerate(q.matrix):
        c = 0
        while c < n:                                   # merge horizontal runs
            if row[c] & 1:
                c0 = c
                while c < n and row[c] & 1: c += 1
                d.append(f'M{c0} {r}h{c - c0}v1h{c0 - c}z')
            else:
                c += 1
    svg = (f'<g id="qr"><rect x="{x:.3f}" y="{y:.3f}" width="{side:.3f}" height="{side:.3f}" rx="{1.6}" fill="{C["white"]}"/>'
           f'<path fill="{C["navy"]}" transform="translate({x + quiet:.3f} {y + quiet:.3f}) scale({m:.5f})" d="{"".join(d)}"/></g>')
    return svg, side, q.version, n


def back(p: dict) -> str:
    parts = []
    # QR — navy modules on a white rounded square (best contrast for phone cameras)
    code = 18.0
    qr, side, ver, n = qr_block(CFG['qr_url'], 0, 0, code)
    qx, qy = SX1 - side, (H - side) / 2 + 3.2
    qr, *_ = qr_block(CFG['qr_url'], qx, qy, code)
    parts.append(qr)
    cap, _ = text(CFG['qr_url'].removeprefix('https://').upper(), qx + side / 2, qy + side + 3.1,
                  'grotesk', 500, 1.35, C['muted'], tracking=0.2, anchor='middle')
    parts.append(cap)
    # watermark emblem, top-right corner (above the QR)
    wm, _ = place_logo('logo-emblem', qx + side - 4.6, SY0 + 4.6, 9.2, opacity=0.16, mono=C['white'])
    parts.append(wm)

    col = qx - 5.5 - SX0                             # left column width
    x = SX0 + 0.6
    y = 15.6
    name_size = fit_size(p['name'], 'grotesk', 600, 4.0, col)
    t, _ = text(p['name'], x, y, 'grotesk', 600, name_size, C['white'], tracking=-0.01); parts.append(t)
    y += 4.6
    t, _ = text(p['role'], x, y, 'grotesk', 500, 2.25, C['gold'], tracking=0.02); parts.append(t)
    for line in wrap(p['title'], 'inter', 400, 2.0, col):
        y += 3.15
        t, _ = text(line, x, y, 'inter', 400, 2.0, C['muted']); parts.append(t)
    y += 3.6
    parts.append(f'<rect x="{x:.3f}" y="{y:.3f}" width="12" height="0.2" fill="{C["gold"]}"/>')

    if 'contacts' in p:          # explicit, ordered list: [{"icon": ..., "value": ...}]
        rows = [(c['icon'], c['value']) for c in p['contacts']]
    else:
        rows = []
        for k in ('email', 'phone', 'web', 'linkedin'):
            v = p.get(k)
            if v is None: continue
            rows.append((k, v['value'] if isinstance(v, dict) else v))
    y += 3.0
    PT = 25.4 / 72
    size_pt, min_pt = 7.0, 6.5                       # contact text: 7 pt, never below 6.5 pt
    step = 4.3
    for k, v in rows:
        y += step
        size = fit_size(v, 'inter', 400, size_pt * PT, col - 4.1)
        assert size >= min_pt * PT - 1e-9, f'{p["slug"]}: "{v}" needs {size / PT:.2f} pt to fit (< {min_pt} pt)'
        parts.append(icon(k, x - 0.15, y - 2.25, 2.7, C['gold']))
        t, _ = text(v, x + 4.1, y, 'inter', 400, size, C['white']); parts.append(t)
    descender = 0.25 * size_pt * PT
    assert y + descender <= SY1, f'{p["slug"]}: contact block overflows safe area ({y + descender:.1f} > {SY1})'
    return doc('\n'.join(parts), f'CentauriNET — {p["name"]} — business card back'), ver, n, code


# ---------------------------------------------------------------- output
def render(svg_path: Path, png_path: Path):
    """300 dpi preview, cropped to the trim (what the finished card looks like)."""
    svg = svg_path.read_text()
    trimmed = re.sub(r'width="[\d.]+mm" height="[\d.]+mm" viewBox="[^"]+"',
                     f'width="{TRIM_W:g}mm" height="{TRIM_H:g}mm" viewBox="{BLEED:g} {BLEED:g} {TRIM_W:g} {TRIM_H:g}"', svg, count=1)
    subprocess.run(['rsvg-convert', '-d', '300', '-p', '300', '-f', 'png', '-o', str(png_path)],
                   input=trimmed.encode(), check=True)
    from PIL import Image                      # tag the file as 300 dpi (rsvg writes 72)
    Image.open(png_path).save(png_path, dpi=(300, 300))


def pdf(front_svg: Path, back_svg: Path, out: Path):
    raw = out.with_suffix('.raw.pdf')
    subprocess.run(['rsvg-convert', '-f', 'pdf', '-o', str(raw), str(front_svg), str(back_svg)], check=True)
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import RectangleObject
    pt = 72 / 25.4
    w = PdfWriter()
    for page in PdfReader(raw).pages:
        page.bleedbox = RectangleObject([0, 0, W * pt, H * pt])
        page.trimbox = RectangleObject([BLEED * pt, BLEED * pt, (W - BLEED) * pt, (H - BLEED) * pt])
        w.add_page(page)
    w.add_metadata({'/Title': 'CentauriNET business card', '/Creator': 'business-card/tools/make_cards.py'})
    with open(out, 'wb') as f: w.write(f)
    raw.unlink()


def check_qr(png: Path) -> str:
    if not shutil.which('zbarimg'): return 'zbarimg missing — not tested'
    r = subprocess.run(['zbarimg', '--raw', '-q', str(png)], capture_output=True, text=True)
    return r.stdout.strip()


def main():
    front_svg = front()
    for p in CFG['people']:
        out = CARD / p['slug']; out.mkdir(exist_ok=True)
        (out / 'front.svg').write_text(front_svg)
        b, ver, n, code = back(p)
        (out / 'back.svg').write_text(b)
        render(out / 'front.svg', out / 'front.png')
        render(out / 'back.svg', out / 'back.png')
        pdf(out / 'front.svg', out / 'back.svg', out / 'business-card.pdf')
        decoded = check_qr(out / 'back.png')
        ok = decoded == CFG['qr_url']
        todos = [k for k in ('email', 'phone') if isinstance(p.get(k), dict) and p[k].get('todo')]
        todos += [c['value'] for c in p.get('contacts', []) if c.get('todo')]
        print(f'{p["slug"]:24} QR v{ver} {n}×{n} {code:g} mm → {"OK " + decoded if ok else "FAIL: " + repr(decoded)}'
              + (f'   TODO confirm: {", ".join(todos)}' if todos else ''))
        if not ok: sys.exit(1)


if __name__ == '__main__':
    main()
