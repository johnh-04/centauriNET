"""
Vectorise the CentauriNET logo masters (transparent PNGs) into two-colour SVGs.

The logo uses exactly two inks on a transparent background: gold and white.
Pixels are split by saturation (gold is saturated, white is not), each mask is
traced with potrace, and the result is written as an SVG with two groups:
  <g id="gold">  …  → the hot-foil / Pantone plate
  <g id="white"> …
Run once; the card generator reads the SVGs from business-card/assets/.

    python business-card/tools/trace_logo.py
"""
from pathlib import Path

import numpy as np
import potrace
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'assets/logos/src'
OUT = ROOT / 'business-card/assets'

GOLD = '#B9964B'   # --gold-500 (logo gold)
WHITE = '#EEF5FD'  # --star-100 (logo white)


def masks(png: Path, scale: float = 1.0):
    im = Image.open(png).convert('RGBA')
    if scale != 1.0:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255.0
    rgb, alpha = a[..., :3], a[..., 3]
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    goldness = np.clip((sat - 0.18) / 0.2, 0, 1)        # 0 = white, 1 = gold
    gold = alpha * goldness > 0.5
    white = alpha * (1 - goldness) > 0.5
    return im.width, im.height, gold, white


def to_path(mask: np.ndarray) -> str:
    # potracer fills the False pixels (inverse of the usual convention): pass the complement
    bm = potrace.Bitmap(~mask)
    plist = bm.trace(turdsize=4, alphamax=1.0, opticurve=True, opttolerance=0.2)
    f = lambda p: f'{p.x:.2f} {p.y:.2f}'
    parts = []
    for curve in plist:
        parts.append(f'M{f(curve.start_point)}')
        for seg in curve.segments:
            if seg.is_corner:
                parts.append(f'L{f(seg.c)}L{f(seg.end_point)}')
            else:
                parts.append(f'C{f(seg.c1)} {f(seg.c2)} {f(seg.end_point)}')
        parts.append('Z')
    return ''.join(parts)


def trace(name: str, png: Path, scale: float = 1.0):
    w, h, gold, white = masks(png, scale)
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">\n'
           f'  <g id="gold" fill="{GOLD}" fill-rule="evenodd"><path d="{to_path(gold)}"/></g>\n'
           f'  <g id="white" fill="{WHITE}" fill-rule="evenodd"><path d="{to_path(white)}"/></g>\n'
           f'</svg>\n')
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f'{name}.svg').write_text(svg)
    print(f'{name}.svg  {w}x{h}  gold px {int(gold.sum())}  white px {int(white.sum())}  {len(svg) // 1024} KB')


if __name__ == '__main__':
    trace('logo-full', SRC / 'centaurinet-wordmark-alpha.png')
    trace('logo-emblem', SRC / 'centaurinet-emblem-alpha.png', scale=0.6)
