# Centauri<sub>NET</sub> — website

One-page site for CentauriNET, an early-stage Italian deep-tech company building
autonomous, intelligent systems at the edge — from deep space to the office.

- **Stack:** semantic HTML5, modern CSS (custom properties, grid, flex), vanilla JS (ES modules).
  No frameworks, no build step, no external CDNs. PHP only for the contact form.
- **Fonts:** Space Grotesk, Inter, JetBrains Mono — self-hosted variable WOFF2 (latin subset) in `assets/fonts/`.

## Run locally

```bash
# PHP ≥ 8.1 is required for contact.php (macOS: brew install php)
cp config.example.php config.php    # then fill in SMTP credentials and addresses
php -S localhost:8000
# open http://localhost:8000
```

Without PHP you can preview everything except the form with any static server
(`python3 -m http.server 8000`). Don't deploy to a host without PHP: it would serve
`contact.php` as plain text.

## Contact form

`contact.php` validates the message (CSRF token, honeypot, minimum fill time, per-session
cooldown, max **5 messages per IP per hour**) and sends it through **authenticated SMTP** with
[PHPMailer](https://github.com/PHPMailer/PHPMailer) 7.3.0, vendored in `vendor/phpmailer/`
(plain `require`, no Composer, no build step). The email has a plain-text and an HTML part;
**Reply-To** is the visitor, so you answer by pressing Reply.

Runtime data lives in `storage/` (configurable with `storage_dir`):
`storage/ratelimit/` holds one small JSON file per hashed IP, and `storage/logs/contact.log`
records errors such as an SMTP authentication failure. Visitors only ever see a generic
"couldn't send" message: SMTP details are never shown.

### Test locally

1. Use a real mailbox you can send from (e.g. the domain mailbox, or Gmail with an
   [App Password](https://myaccount.google.com/apppasswords)).
2. `cp config.example.php config.php` and fill in `smtp_host`, `smtp_port`, `smtp_encryption`,
   `smtp_username`, `smtp_password`, `mail_from` (same mailbox as the username) and `mail_to`.
3. `php -S localhost:8000`, open <http://localhost:8000/#contact> and send a message.
4. If the form says it couldn't send, read `storage/logs/contact.log`
   (`Could not authenticate` = wrong user/password; `Could not connect` = wrong host/port, or the
   port is blocked by your network: try 587 + `tls`).
5. To reset the rate limit while testing: `rm -rf storage/ratelimit`.

`php -S` ignores `.htaccess`, so locally `storage/` is reachable over HTTP. That only matters
on a real server, where Apache applies the deny rules.

### On the hosting

- PHP ≥ 8.1 with the `openssl` extension (standard on Italian shared hosts: Aruba, Register.it, Netsons…).
- Create a mailbox on the domain (e.g. `website@centaurinet.it`) in the control panel and copy its
  SMTP settings (usually SSL on port 465) into `config.php`. Upload `config.php` by SFTP: it is git-ignored.
- `mail_from` must be that mailbox: hosts reject or spam-flag mail whose From doesn't match the
  authenticated account. Make sure SPF/DKIM for the domain are enabled in the panel.
- `storage/` must be writable by PHP (`chmod 700 storage` usually works; some hosts need 755).
  Better still, set `storage_dir` to a folder outside the web root if the host gives you one.
- Check that `https://<site>/storage/` and `https://<site>/vendor/` return 403/404, and that
  `https://<site>/config.php` returns 403. All are blocked by `.htaccess`, which needs
  `AllowOverride All` (the default on shared hosting).

## Structure

```
index.html              one page: hero, mission, network, CENTAURI-1 · Chiron, SOft, TeamBRO,
                        ground, roadmap, crew, references, contact, footer
contact.php             form endpoint (JSON for fetch, HTML fallback without JS), SMTP via PHPMailer
config.example.php      copy to config.php (git-ignored): SMTP credentials, addresses, limits
vendor/phpmailer/       PHPMailer 7.3.0 (PHPMailer.php, SMTP.php, Exception.php + LICENSE), deny-all .htaccess
storage/                runtime data (rate-limit counters, logs/contact.log), git-ignored, deny-all .htaccess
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
# Team photos: crop square on the face (strip EXIF/GPS), then 240px + 2x WebP
magick photo.jpg -auto-orient -gravity center -crop 1400x1400+0+0 +repage -strip /tmp/name.png
cwebp -q 82 -m 6 -resize 240 240 /tmp/name.png -o assets/img/team/name-240.webp
cwebp -q 80 -m 6 -resize 480 480 /tmp/name.png -o assets/img/team/name-480.webp
```
