-- Учёт гостей бота (12.12, просьба Aleks): кто заходил в бота, когда впервые и последний раз,
-- сколько раз нажимал «Старт» и открывал меню из Telegram. Сотрудники (staff = 1) в счётчик не входят.
CREATE TABLE bot_guests (
  user_id INTEGER PRIMARY KEY,
  username TEXT,
  name TEXT,
  lang TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  starts INTEGER NOT NULL DEFAULT 0,     -- нажатия «Старт» (/start)
  app_opens INTEGER NOT NULL DEFAULT 0,  -- открытия меню (Mini App) из Telegram
  staff INTEGER NOT NULL DEFAULT 0       -- писал в группе сотрудников
);
-- Дни, когда гость заходил (один ряд на гостя и день по Нячангу): «заходили за 7 / 30 дней».
CREATE TABLE bot_visits (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- Перенос того, что бот уже знал до 12.12 (tg_people хранит только последний заход).
-- Первый заход = самое раннее из: последний заход, первый заказ, первое сообщение гостя.
INSERT OR IGNORE INTO bot_guests (user_id, username, name, first_seen, last_seen)
SELECT p.user_id, p.username, p.name,
  MIN(p.seen_at,
      COALESCE((SELECT MIN(o.created_at) FROM orders o WHERE o.tg_user_id = p.user_id), p.seen_at),
      COALESCE((SELECT MIN(r.created_at) FROM tg_relay r WHERE r.user_id = p.user_id), p.seen_at)),
  p.seen_at
FROM tg_people p;
-- Гости, которые заказали через меню в Telegram, но боту не писали.
INSERT OR IGNORE INTO bot_guests (user_id, first_seen, last_seen)
SELECT tg_user_id, MIN(created_at), MAX(created_at) FROM orders WHERE tg_user_id IS NOT NULL GROUP BY tg_user_id;
-- Сотрудники, известные на 12.12: Aleks (два аккаунта), повар и сотрудница из группы.
UPDATE bot_guests SET staff = 1 WHERE user_id IN (8243464668, 1380306263, 2051729982, 8945775407);
-- Известные дни заходов (Нячанг = UTC+7): последний заход и дни заказов.
INSERT OR IGNORE INTO bot_visits (user_id, day) SELECT user_id, date(last_seen, '+7 hours') FROM bot_guests;
INSERT OR IGNORE INTO bot_visits (user_id, day) SELECT user_id, date(first_seen, '+7 hours') FROM bot_guests;
INSERT OR IGNORE INTO bot_visits (user_id, day)
SELECT tg_user_id, date(created_at, '+7 hours') FROM orders WHERE tg_user_id IS NOT NULL;
