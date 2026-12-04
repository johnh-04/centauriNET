# Biglietti da visita CentauriNET

Biglietti 85 × 55 mm orizzontali, fronte e retro, pronti per la stampa.

| | |
|---|---|
| Formato rifilato | 85 × 55 mm |
| Abbondanza (bleed) | 3 mm per lato → documento 91 × 61 mm |
| Margine di sicurezza | 4 mm dentro il rifilo (area utile 77 × 47 mm) |
| Testi | convertiti in tracciati: nessun font da installare |
| QR | `https://centaurinet.it`, versione 2-M, 18 mm + zona di rispetto di 4 moduli, moduli navy su riquadro bianco |

## File per la tipografia

Ogni persona ha la sua cartella (`giovanni-pio-martello/`, solo in locale; `daniele-di-spirito/`; `maurizio-camposeo/`):

- **`business-card.pdf`**: il file da mandare. 2 pagine (1 = fronte, 2 = retro), 91 × 61 mm con abbondanza; TrimBox (85 × 55) e BleedBox impostati. Il fronte è uguale per tutti.
- `front.svg`, `back.svg`: sorgenti vettoriali, con abbondanza.
- `front.png`, `back.png`: anteprime a 300 dpi, già rifilate a 85 × 55 mm (per vedere il risultato finale, non per stampare).

## Colori

| Ruolo | RGB (sito) | CMYK indicativo (coated, FOGRA39) | Pantone di riferimento |
|---|---|---|---|
| Navy (fondo) | `#0E1C36` | C100 M85 Y40 K50 | 2767 C / 5395 C |
| Oro (logo, arco, ruolo, icone, filetto) | `#B9964B` | C25 M40 Y80 K10 | **871 C metallizzato** oppure lamina oro a caldo; non metallizzato: 7562 C |
| Bianco (testi, logo, QR) | `#EEF5FD` | nessun inchiostro: risparmio sul fondo (bianco carta) | — |
| Grigio testi secondari | `#8E9AB5` | C45 M30 Y12 K5 | — |

I valori CMYK sono un punto di partenza: chiedete alla tipografia di convertire con il proprio profilo e di fare una **prova colore**, soprattutto per il navy.

> **⚠ Oro: meglio in lamina o Pantone che in CMYK.** In quadricromia l'oro diventa un ocra/senape piatto, senza riflesso metallico. Per un risultato fedele al logo:
> - **lamina oro a caldo** (hot foil), la scelta più elegante, oppure
> - **Pantone 871 C** metallizzato come quinto colore.
>
> Tutti gli elementi oro nei file usano un solo colore, `#B9964B`, quindi la tipografia può isolarli in una lastra separata selezionando quel colore (nei file `assets/logo-*.svg` il gruppo `id="gold"` è già separato). Il filetto dell'orbita è spesso 0,18 mm (≈ 0,5 pt), al limite per la lamina: verificate con lo stampatore. Il QR non va **mai** in lamina.

Su fondo navy in quadricromia, i testi bianchi piccoli (5–6 pt) sono in risparmio su 4 inchiostri. Con un registro impreciso possono mostrare aloni colorati, quindi chiedete un navy con pochi inchiostri, oppure un Pantone navy come colore pieno.

## Prima di stampare: da confermare

In `cards.json` i campi con `"todo": true` sono segnaposto:

- **email**: `nome@centaurinet.it` (indirizzi da confermare)
- **telefono**: `+39 XXX XXX XXXX`. Inserite il numero, oppure mettete `"phone": null` per eliminare la riga.

## Rigenerare / aggiungere una persona

1. Modificate `cards.json` (nome, ruolo, titolo, contatti; `slug` = nome della cartella). I titoli lunghi vanno a capo da soli e il nome si riduce se non entra.
   Le persone con contatti privati (email o telefono personali) vanno invece in `cards.local.json`, che git ignora. Usate lo stesso formato e partite da `cards.local.example.json`; anche la cartella generata per quella persona va aggiunta al `.gitignore`. I contatti sono in corpo 7 pt (minimo 6,5 pt): lo script si ferma se una riga non entra o se il blocco esce dal margine di sicurezza.
2. Lanciate:

   ```sh
   pip install fonttools brotli uharfbuzz segno pypdf pillow   # una volta
   python business-card/tools/make_cards.py
   ```

   Servono anche `rsvg-convert` (librsvg) e, per il controllo del QR, `zbarimg` (zbar): `brew install librsvg zbar`.

Lo script usa i font del sito (`assets/fonts/`: Space Grotesk, Inter), converte i testi in tracciati e scrive SVG, PDF e PNG. Poi decodifica il QR di ogni retro con zbarimg e si ferma se non corrisponde all'URL.

`tools/trace_logo.py` ha vettorializzato una volta per tutte i master PNG del logo (`assets/logos/src/`) nei file `assets/logo-full.svg` e `assets/logo-emblem.svg`. Va rilanciato solo se cambia il logo; richiede anche `potracer` e `numpy`.
