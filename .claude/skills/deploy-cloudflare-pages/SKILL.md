---
name: deploy-cloudflare-pages
description: Опубликовать или обновить статичный сайт клиента из репозитория vibe на Cloudflare Pages (демо *.pages.dev или боевой домен). Использовать после сборки лендинга, при любой правке живого сайта и при переводе демо в боевой режим.
---

# Деплой на Cloudflare Pages

## Где что происходит
- В облачной сессии Claude **нет** ключей Cloudflare, а коннектор Cloudflare не деплоит Pages. Деплой идёт с ПК Aleks через Remote Control (папка `C:\Aleks\ClaudeCode`).
- На ПК: portable Node + Wrangler в `C:\Aleks\ClaudeCode\tools`, Wrangler уже залогинен.
- Git на ПК залогинен под аккаунтом **без права записи** в `invisiblekidn/vibe`. Поэтому: код правим и пушим из облака → ПК делает `git pull` и деплоит. С ПК не коммитить.
- Подробности и текущие имена проектов — в памяти проекта (`cloudflare-deploy.md`, `portfolio.md`, `lead-*.md`).

## Перед деплоем (в облаке)
1. `node scripts/check-site.mjs <клиент>/site` — «Ошибок нет».
2. Режим, который печатает скрипт, совпадает с задачей: ДЕМО для показа владельцу, БОЕВОЙ только после его «да».
3. В папке деплоя нет README, заметок, исходников, `.src.html`, больших несжатых фото.
4. Подними `?v=N` у `styles.css`/`app.js` в `index.html`, если они менялись (кэш `_headers` — сутки).
5. Закоммить и запушь ветку.

## Деплой (инструкция для сессии на ПК)
Первый раз для клиента:
```
cd C:\Aleks\ClaudeCode
git clone -b <ветка> https://github.com/invisiblekidn/vibe vibe-<клиент>
cd vibe-<клиент>
..\tools\wrangler pages project create <cf-проект> --production-branch main
..\tools\wrangler pages deploy <клиент>/site --project-name <cf-проект> --branch main
```
Обновление:
```
cd C:\Aleks\ClaudeCode\vibe-<клиент>
git pull
..\tools\wrangler pages deploy <клиент>/site --project-name <cf-проект> --branch main
```
- `--branch main` обязателен, иначе деплой уйдёт в preview, а не на основной адрес.
- Новые версии Wrangler могут спросить Pages или Workers — нужен Pages (при необходимости `--force`).
- Старые сайты (`bar27/`, `portfolio/`) лежат без подпапки `site/`: деплоится сама папка.
- Не трогать Worker `vibe-restaurant` — это отдельный проект (сайт ресторана VIBE с D1), у него свой деплой `wrangler deploy`.

## После деплоя
1. Открой `https://<cf-проект>.pages.dev` (и `?lang=en`, `?lang=vi`) — страница отдаётся, языки переключаются.
2. Проверь заголовок: `curl -sI https://<cf-проект>.pages.dev | grep -i x-robots` — есть в демо, нет в боевом.
3. Запиши в память проекта: адрес, имя проекта, папку клона на ПК, команду деплоя.
4. Пришли Aleks ссылку одной строкой.

## Свой домен
Подключает Aleks в панели Cloudflare (Pages → проект → Custom domains). После этого поменять canonical, hreflang, og:url, sitemap на новый домен и передеплоить.
