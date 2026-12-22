# meerikuoppala.fi

Personal site of Meeri Kuoppala, served by GitHub Pages from the `main` branch
with the custom domain in `CNAME`.

Files:

- `index.html` – the Finnish page (/), `en/index.html` – the English page (/en/); a link in the top bar switches between them
- `style.css` – shared styles for both pages
- `hero.jpg` – wide opening image, 2600×690: `photo.jpg` with its blurred sky and beach extended sideways
- `photo.jpg` – portrait, 800×800 (used by search engines)
- `page.js` – plays the interviews on the page and keeps the footnotes inside the window
- `film.js` – the player for the two short animations (see below)
- `shore.js` – the built 3D scene both animations use, downloaded only when someone starts one. Its source is `src/shore.js` (uses three.js, MIT licence); the first lines say how to rebuild it
- `two-futures.jpg`, `oceans.jpg` – stills of the first and second animation: the pictures you press to start them, and what is shown with the captions where WebGL is missing
- `vieraskyna-hs-2026-09-14.png` – clipping of the HS Vieraskynä (14 Sep 2026); not shown on the page but kept
- `suosituksia-suomalaiseen-politiikkaan.pdf` – policy recommendations (Finnish, 4 pp., co-authored), linked from the proposal section
- `share.jpg` – 1200×630 banner used as the link-preview image
- `fonts/` – Schibsted Grotesk web fonts (latin subset, SIL Open Font License in `OFL.txt`), self-hosted
- `favicon*`, `apple-touch-icon.png`, `icon-*.png`, `site.webmanifest` – MK site icon
- `robots.txt`, `sitemap.xml` – for search engines

Page sections (same order on both pages): opening photo with the headline and
Esillä mediassa / Featured in; interviews (play on the page); articles (HS op-ed
first, then press); proposal; contact. When you change content, change both
pages. Wording conventions: say "threat" (uhka / sukupuuttouhka), never "risk";
say "superintelligent AI", not "advanced AI"; say "agreement", not "treaty";
avoid time-relative phrases like "this autumn".

The two animations are optional: nothing plays until someone presses a play
button. The first explains why superintelligence is dangerous and opens from the
proposal section. The second explains how AI could boil the oceans and opens from the
Ilta-Sanomat article about it. Their captions are plain HTML in the
`<dialog class="film">` blocks at the end of each page; `data-seconds` is
how long a caption stays. The buttons and the signature are in `film.js`. Direct links open them straight away: `/#miksi` and
`/#valtameret` in Finnish, `/en/#why` and `/en/#oceans` in English.

Publishing: any commit pushed to `main` goes live at https://meerikuoppala.fi/
within a minute or two. After adding a new piece of writing, update the
`<lastmod>` date in `sitemap.xml`.
