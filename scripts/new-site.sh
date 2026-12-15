#!/usr/bin/env bash
# Создать папку клиента из шаблона лендинга.
#   scripts/new-site.sh <папка-клиента> <cf-проект>
#   пример: scripts/new-site.sh song-coffee song-coffee-nhatrang
# Результат:
#   <папка>/site/      — то, что уходит на Cloudflare Pages (без README и заметок)
#   <папка>/README.md  — заметки по клиенту, не публикуются
set -euo pipefail
dir="${1:?папка клиента, например song-coffee}"
cf="${2:?имя проекта Cloudflare Pages, например song-coffee-nhatrang}"
root="$(cd "$(dirname "$0")/.." && pwd)"
[[ "$dir" =~ ^[a-z0-9-]+$ ]] || { echo "Папка: только латиница, цифры и дефис"; exit 1; }
[[ "$cf" =~ ^[a-z0-9-]+$ ]] || { echo "Проект: только латиница, цифры и дефис"; exit 1; }
[ -e "$root/$dir" ] && { echo "Папка $dir уже есть"; exit 1; }
mkdir -p "$root/$dir/site"
cp -R "$root/templates/landing/." "$root/$dir/site/"
rm -f "$root/$dir/site/README.md"
grep -rl 'SITE\.pages\.dev' "$root/$dir/site" | xargs sed -i "s/SITE\.pages\.dev/$cf.pages.dev/g"
sed -i "s/var STORE_KEY = \"site-lang\"/var STORE_KEY = \"$dir-lang\"/" "$root/$dir/site/app.js"
cat > "$root/$dir/README.md" <<NOTE
# $dir

Заметки по клиенту. Этот файл не публикуется: на Cloudflare уходит только \`site/\`.

- Демо: https://$cf.pages.dev (noindex, пока владелец не одобрил)
- Проект Cloudflare Pages: \`$cf\`, папка деплоя \`$dir/site\`
- Деплой: \`wrangler pages deploy $dir/site --project-name $cf --branch main\`

## Факты о бизнесе (источник у каждого)
- Название:
- Адрес и координаты (Google-карточка):
- Часы работы:
- Рейтинг и число отзывов на дату:
- Контакты (что дал владелец):

## Решения клиента
-

## Открытые вопросы
-
NOTE
echo "Готово: $dir/site и $dir/README.md. Дальше — навык landing-3lang."
