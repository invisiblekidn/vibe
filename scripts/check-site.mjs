#!/usr/bin/env node
// Проверка лендинга перед показом клиенту и перед деплоем.
//   node scripts/check-site.mjs <папка-сайта> [папка-для-скриншотов]
//   пример: node scripts/check-site.mjs song-coffee/site /tmp/song-coffee-shots
// Что проверяет (каждый пункт — ошибка, которая уже случалась или легко случается):
//   - нет ошибок в консоли и битых картинок;
//   - на телефоне (390 px) нет горизонтальной прокрутки;
//   - в EN и VI не осталось кириллицы, а в RU — пустых ключей; все data-* ключи есть в T.en и T.vi;
//   - не осталось заглушек шаблона (SITE.pages.dev, maps XXXX, «Услуга 1»…);
//   - демо-режим включён или выключен во всех трёх местах сразу (meta robots, _headers, robots.txt);
//   - в папке деплоя нет README/заметок.
// Скриншоты RU/EN/VI во весь экран кладёт в папку скриншотов (по умолчанию /tmp/site-check).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
// Playwright: в облачной сессии стоит глобально; на ПК — `npm i -D playwright && npx playwright install chromium`.
const { chromium } = createRequire(import.meta.url)("playwright");

const dir = path.resolve(process.argv[2] || "");
const shots = path.resolve(process.argv[3] || "/tmp/site-check");
if (!process.argv[2] || !fs.existsSync(path.join(dir, "index.html"))) {
  console.error("Укажите папку сайта с index.html: node scripts/check-site.mjs <папка>");
  process.exit(2);
}
fs.mkdirSync(shots, { recursive: true });

const errors = [], warns = [];
const err = (m) => errors.push(m), warn = (m) => warns.push(m);

// ---------- файлы ----------
for (const f of fs.readdirSync(dir)) {
  if (/^(readme|notes|todo)(\.|$)/i.test(f) || /\.md$/i.test(f)) err(`В папке деплоя лежит ${f}: он станет публичным. Перенесите заметки на уровень выше.`);
}
const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : "");
const html = read("index.html"), headers = read("_headers"), robots = read("robots.txt");
const demo = {
  meta: /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html),
  headers: /X-Robots-Tag:\s*noindex/i.test(headers),
  robots: /Disallow:\s*\/\s*$/im.test(robots),
};
const on = Object.values(demo).filter(Boolean).length;
if (on !== 0 && on !== 3) err(`Демо-режим включён не везде: ${JSON.stringify(demo)}. Должно быть всё true (демо) или всё false (запуск).`);
const mode = on === 3 ? "ДЕМО (noindex)" : on === 0 ? "БОЕВОЙ (индексируется)" : "СМЕШАННЫЙ";

const all = fs.readdirSync(dir).filter((f) => /\.(html|js|xml|txt)$/.test(f)).map((f) => read(f)).join("\n");
for (const [re, what] of [[/SITE\.pages\.dev/, "SITE.pages.dev"], [/goo\.gl\/XXXX/, "ссылка на карту XXXX"],
  [/Услуга 1|Service 1|Dịch vụ 1/, "«Услуга 1»"], [/Название бизнеса|Business [Nn]ame/, "«Название бизнеса»"], [/>LOGO</, "логотип LOGO"],
  [/фото клиента/, "картинка-заглушка"], [/Цитата из настоящего отзыва/, "отзыв-заглушка"]]) {
  if (re.test(all)) warn(`Осталась заглушка шаблона: ${what}`);
}

// ---------- сервер ----------
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".xml": "application/xml", ".txt": "text/plain" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(dir, p);
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---------- браузер ----------
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") err(`Консоль: ${m.text()}`); });
page.on("pageerror", (e) => err(`Скрипт: ${e.message}`));
page.on("requestfailed", (r) => { if (r.url().startsWith(base)) err(`Не загрузилось: ${r.url().slice(base.length)}`); });
page.on("response", (r) => { if (r.url().startsWith(base) && r.status() >= 400) err(`${r.status()}: ${r.url().slice(base.length)}`); });

for (const lang of ["ru", "en", "vi"]) {
  await page.goto(`${base}?lang=${lang}`, { waitUntil: "networkidle" });
  const r = await page.evaluate((lang) => {
    const out = { missing: [], cyr: [], empty: [], broken: [], overflow: 0, lang: document.documentElement.lang };
    const T = window.T;
    const keys = new Set();
    for (const a of ["i", "ia", "iv", "ip"]) document.querySelectorAll(`[data-${a}]`).forEach((el) => keys.add(el.dataset[a]));
    if (T && lang !== "ru") for (const k of keys) if (!T[lang] || T[lang][k] == null) out.missing.push(k);
    if (lang !== "ru") {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode, s = n.textContent.trim();
        if (!s || n.parentElement.closest("script,style,.lang,[translate=no]")) continue;
        if (/[А-Яа-яЁё]/.test(s)) out.cyr.push(s.slice(0, 60));
      }
      document.querySelectorAll("[alt],[placeholder],[aria-label]").forEach((el) => {
        for (const at of ["alt", "placeholder", "aria-label"]) { const v = el.getAttribute(at); if (v && /[А-Яа-яЁё]/.test(v) && !el.closest(".lang")) out.cyr.push(`${at}="${v.slice(0, 40)}"`); }
      });
      if (/[А-Яа-яЁё]/.test(document.title)) out.cyr.push(`title: ${document.title}`);
    }
    document.querySelectorAll("[data-i]").forEach((el) => { if (!el.innerHTML.trim()) out.empty.push(el.dataset.i); });
    document.querySelectorAll("img").forEach((img) => { if (img.complete && img.naturalWidth === 0 && img.loading !== "lazy") out.broken.push(img.getAttribute("src")); });
    out.overflow = document.documentElement.scrollWidth - window.innerWidth;
    return out;
  }, lang);
  if (r.lang !== lang) err(`[${lang}] <html lang> = "${r.lang}", ожидался "${lang}"`);
  if (r.missing.length) err(`[${lang}] нет перевода ключей: ${r.missing.join(", ")}`);
  if (r.cyr.length) err(`[${lang}] осталась кириллица: ${r.cyr.slice(0, 8).join(" | ")}${r.cyr.length > 8 ? " …" : ""}`);
  if (r.empty.length) err(`[${lang}] пустые тексты: ${r.empty.join(", ")}`);
  if (r.broken.length) err(`[${lang}] битые картинки: ${r.broken.join(", ")}`);
  if (r.overflow > 1) err(`[${lang}] горизонтальная прокрутка на 390 px: лишние ${r.overflow} px`);
  await page.screenshot({ path: path.join(shots, `${lang}.png`), fullPage: true });
}

await browser.close();
server.close();

console.log(`Режим: ${mode}`);
console.log(`Скриншоты: ${shots}/{ru,en,vi}.png`);
for (const w of warns) console.log(`ВНИМАНИЕ  ${w}`);
for (const e of [...new Set(errors)]) console.log(`ОШИБКА    ${e}`);
console.log(errors.length ? `\n${new Set(errors).size} ошибок. Исправить до показа клиенту.` : "\nОшибок нет.");
process.exit(errors.length ? 1 : 0);
