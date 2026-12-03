# BAR 27 — rooftop bar, Nha Trang

Static one-page site (RU / EN / VI). No build step: deploy this folder as is.

- `index.html` — page, Russian text is the default
- `app.js` — EN/VI translations, booking form, contacts. **Fill `CONTACTS` at the top** when the bar gives WhatsApp / Zalo / Telegram / phone; empty channels are hidden.
- `img/` — photos from the bar's Instagram reels and guests' Google photos (replace with the bar's originals before going live)
- Prices in the menu are approximate placeholders.

Deploy: Cloudflare Pages project `bar27-nhatrang`, output directory `bar27`, no build command.
Change the domain in `index.html`, `robots.txt`, `sitemap.xml` if a custom domain is used.

**Demo mode:** search indexing is off (`X-Robots-Tag` in `_headers`, `<meta name="robots">` in `index.html`, `robots.txt`). Remove those three to go live.
