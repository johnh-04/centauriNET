# Centauri<sub>NET</sub> — website

One-page site for CentauriNET, an early-stage Italian deep-tech company building
autonomous, intelligent systems at the edge — from deep space to the office.

- **Stack:** semantic HTML5, modern CSS (custom properties, grid, flex), vanilla JS (ES modules).
  No frameworks, no build step, no external CDNs. PHP only for the contact form.
- **Fonts:** Space Grotesk, Inter, JetBrains Mono — self-hosted variable WOFF2 (latin subset) in `assets/fonts/`.

## Run locally

```bash
# PHP ≥ 8.1 is required for contact.php (macOS: brew install php)
cp config.example.php config.php    # then edit the addresses
php -S localhost:8000
# open http://localhost:8000
```

Without PHP you can preview everything except the form with any static server
(`python3 -m http.server 8000`). Don't deploy to a host without PHP: it would serve
`contact.php` as plain text.

`mail()` needs a working mail transport on the server (sendmail/postfix, or the
host's SMTP relay). On a laptop `php -S` usually can't deliver mail — the form
then shows "couldn't send your message", which is the expected error path.

## Structure

```
index.html              one page: hero, mission, network, CENTAURI-1, SOft, TeamBRO,
                        ground, roadmap, crew, references, contact, footer
contact.php             form endpoint (JSON for fetch, HTML fallback without JS)
config.example.php      copy to config.php (git-ignored)
.htaccess               Apache: protect config, compression, caching, CSP
css/
  tokens.css            colours, type scale, spacing, motion, @font-face
  base.css              reset, typography, brand primitives (NET subscript, star bullets), a11y
  layout.css            containers, sections, navbar, footer
  components.css        buttons, cards, tags, orbit divider, tooltip, form controls
  sections.css          one block per section, in page order
js/
  main.js               nav, reveal-on-scroll, orbit dividers, clocks, lazy-loads the modules below
  utils.js              palette, visibility-aware rAF loop, canvas sizing, helpers
  hero-canvas.js        Deep Space Network canvas
  network-graph.js      interactive constellation
  satellite.js          CENTAURI-1 exploded view
  teambro-wave.js       speaker-aware waveform demo
  contact.js            form enhancement (validation, fetch, states)
assets/
  logos/                WebP logos (transparent); src/ keeps the original JPEGs + alpha PNG masters
  img/                  og-image.jpg / og-image.webp (1200×630)
  fonts/                WOFF2
favicon.svg  favicon.ico  apple-touch-icon.png  icon-192.png  icon-512.png  site.webmanifest
robots.txt  sitemap.xml
```

## Brand rules (short)

- Write the name as `<span class="brand">Centauri<sub>NET</sub></span>` — NET is always a gold subscript.
  The `<title>` and plain-text contexts use "CentauriNET".
- Palette lives in `css/tokens.css`. `--navy-800` is **#0E1C36**, measured from the logo files
  so the raster logos blend in. Gold-500 for headings, lines and graphics; gold-300 or star-100
  for small text. Cyan only for signals and data links.
- Motifs: thin dotted gold orbits, a small satellite travelling along them, white four-pointed stars.

## Accessibility & performance notes

- `prefers-reduced-motion`: CSS animations stop; canvases draw a single still frame.
- Canvases and loops pause when off-screen or when the tab is hidden.
- Heavy modules are lazy-loaded when their section approaches the viewport.
- If you edit the small inline `<script>` in `<head>`, update its `sha256-…` hash in the
  CSP in `.htaccess` (or the script will be blocked).

## Regenerating images

```bash
# Transparent WebP logos from the alpha masters
cwebp -q 88 -alpha_q 90 -m 6 -resize 512 512 assets/logos/src/centaurinet-emblem-alpha.png -o assets/logos/centaurinet-emblem-512.webp
cwebp -q 88 -alpha_q 90 -m 6 -resize 640 0  assets/logos/src/centaurinet-wordmark-alpha.png -o assets/logos/centaurinet-wordmark-640.webp
# Team photos (when available): square, ~640px, WebP
cwebp -q 82 -resize 640 640 photo.jpg -o assets/img/team/name.webp
```
