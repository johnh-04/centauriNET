# Centauri<sub>NET</sub> — website

One-page site for CentauriNET, an early-stage Italian deep-tech company building
autonomous, intelligent systems at the edge — from deep space to the office.

- **Stack:** semantic HTML5, modern CSS (custom properties, grid, flex), vanilla JS (ES modules).
  No frameworks, no build step, no external CDNs, no server-side code: the contact form posts to Web3Forms.
- **Fonts:** Space Grotesk, Inter, JetBrains Mono — self-hosted variable WOFF2 (latin subset) in `assets/fonts/`.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Any static server works. The site has no server-side code, so it runs on any static host (Altervista included).

## Contact form (Web3Forms)

The form is sent **directly from the browser** to [Web3Forms](https://web3forms.com)
(`https://api.web3forms.com/submit`), which forwards every message to **centaurinet20@gmail.com**.
The hosting never sends mail and never opens outbound connections. That matters on Altervista, which can
block outbound SMTP and outbound connections from PHP.

- **With JS** (`js/contact.js`): the browser validates the fields, then the script submits with `fetch` and shows success/error in place, without a reload.
  - Subject: `[centaurinet.it] <topic> — <name>`.
  - Reply-To is the visitor's email, so you answer by pressing Reply in Gmail.
- **Without JS**: the browser posts the form directly. Web3Forms then redirects to `thank-you.html`.
  - The subject is the fixed fallback `[centaurinet.it] New message from the website`.
  - Reply-To is still the visitor (Web3Forms uses the `email` field).
- **Anti-spam**: Web3Forms' `botcheck` honeypot (a hidden checkbox), plus Web3Forms' own filtering.
- **CSP** (`.htaccess`): `connect-src` and `form-action` allow `https://api.web3forms.com`.

### Configuration: one place

All settings are hidden fields at the top of the form in `index.html`:

| Field | Value |
|---|---|
| `access_key` | the Web3Forms access key (**to fill in**: `YOUR-WEB3FORMS-ACCESS-KEY`) |
| `subject` | fallback subject used without JS |
| `from_name` | `CentauriNET website` |
| `redirect` | `https://centaurinet.it/thank-you.html` (no-JS thank-you page) |

The access key is **public by design**: it only lets someone send a message to the inbox the key belongs to,
so it's fine to have it in the HTML and in git.

### Get the access key (one time)

1. Go to <https://web3forms.com>, enter **centaurinet20@gmail.com** and create an access key.
   Web3Forms emails it to that address. Messages are always delivered to the email the key was created with.
2. Paste it into `index.html` in place of `YOUR-WEB3FORMS-ACCESS-KEY`.
3. Test: open the site, send a message, check the centaurinet20@gmail.com inbox (and the Spam folder the
   first time; mark it "Not spam"). Until the key is set, the form says "not configured yet" and the console
   shows `[contact] Web3Forms access_key is not set`.
4. Optional: in the Web3Forms dashboard, restrict the key to the `centaurinet.it` domain.

The old PHP/SMTP path (`contact.php`, `config.php`, PHPMailer) has been removed. If an old `config.php`,
`contact.php`, `vendor/` or `storage/` folder is still on the hosting, delete it.

## Structure

```
index.html              one page: hero, mission, status, network, CENTAURI-1 · Chiron, SOft, what's new,
                        TeamBRO (spin-off), ground, roadmap, crew, references, contact (Web3Forms), footer
thank-you.html          shown after a no-JS form submission (Web3Forms redirect)
.htaccess               Apache: compression, caching, security headers + CSP (allows api.web3forms.com)
business-card/          print files + generator for the business cards (repo only, not uploaded)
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
  contact.js            form enhancement: validation, fetch to Web3Forms, success/error states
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
# Team photos: crop square on the face (strip EXIF/GPS), then 240px + 2x WebP
magick photo.jpg -auto-orient -gravity center -crop 1400x1400+0+0 +repage -strip /tmp/name.png
cwebp -q 82 -m 6 -resize 240 240 /tmp/name.png -o assets/img/team/name-240.webp
cwebp -q 80 -m 6 -resize 480 480 /tmp/name.png -o assets/img/team/name-480.webp
```
