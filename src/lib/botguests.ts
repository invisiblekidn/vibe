// Учёт гостей бота: кто заходил (написал, нажал «Старт», кнопку или открыл меню из Telegram).
// Сотрудники из группы помечаются staff = 1 и в счётчик не входят.

export type BotVisitKind = 'message' | 'start' | 'app';

export interface BotUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
  is_bot?: boolean;
}

const NHA_TRANG_TZ = 420; // UTC+7, без перехода на летнее время
export const localDay = (ms: number, tz = NHA_TRANG_TZ) => new Date(ms + tz * 60_000).toISOString().slice(0, 10);

/** Отметить заход гостя в бота. Ошибки учёта не мешают боту отвечать. */
export async function trackBotGuest(db: D1Database, u: BotUser | undefined, kind: BotVisitKind, nowMs = Date.now()): Promise<void> {
  if (!u?.id || u.is_bot) return;
  const now = new Date(nowMs).toISOString();
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || null;
  await db
    .batch([
      db
        .prepare(
          `INSERT INTO bot_guests (user_id, username, name, lang, first_seen, last_seen, starts, app_opens) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, name = COALESCE(excluded.name, bot_guests.name),
             lang = COALESCE(excluded.lang, bot_guests.lang), last_seen = excluded.last_seen,
             starts = bot_guests.starts + excluded.starts, app_opens = bot_guests.app_opens + excluded.app_opens`,
        )
        .bind(u.id, u.username ?? null, name, u.language_code ?? null, now, now, kind === 'start' ? 1 : 0, kind === 'app' ? 1 : 0),
      db.prepare('INSERT OR IGNORE INTO bot_visits (user_id, day) VALUES (?, ?)').bind(u.id, localDay(nowMs)),
    ])
    .catch((e) => console.error('bot guest tracking failed', e));
}

/** Участник группы сотрудников: не гость, в счётчик не входит. */
export async function markBotStaff(db: D1Database, ids: number[], nowMs = Date.now()): Promise<void> {
  const now = new Date(nowMs).toISOString();
  for (const id of ids) {
    await db
      .prepare(
        `INSERT INTO bot_guests (user_id, first_seen, last_seen, staff) VALUES (?, ?, ?, 1)
         ON CONFLICT(user_id) DO UPDATE SET staff = 1`,
      )
      .bind(id, now, now)
      .run()
      .catch(() => null);
  }
}

export interface BotGuestRow {
  user_id: number;
  first_seen: string;
  last_seen: string;
  starts: number;
  app_opens: number;
  staff: number;
}

/** Счётчик «Гости бота» для вкладки «Статистика». */
export function buildBotStats(inp: {
  guests: BotGuestRow[];
  visits: { user_id: number; day: string }[];
  orderedIds: number[]; // гости с хотя бы одним неотменённым заказом из Telegram
  staffIds: number[]; // ещё сотрудники из TG_STAFF
  nowMs: number;
  tz: number;
}) {
  const staff = new Set(inp.staffIds);
  const guests = inp.guests.filter((g) => !g.staff && !staff.has(g.user_id));
  const ids = new Set(guests.map((g) => g.user_id));
  const today = localDay(inp.nowMs, inp.tz);
  const dayAgo = (n: number) => localDay(inp.nowMs - n * 86_400_000, inp.tz);
  const from7 = dayAgo(6);
  const from30 = dayAgo(29);
  const firstDay = (g: BotGuestRow) => localDay(Date.parse(g.first_seen), inp.tz);
  const activeSince = (from: string) => new Set(inp.visits.filter((v) => ids.has(v.user_id) && v.day >= from).map((v) => v.user_id)).size;
  const ordered = new Set(inp.orderedIds.filter((id) => ids.has(id)));

  // Новые гости по дням за последние 30 дней (для графика).
  const daily = Array.from({ length: 30 }, (_, i) => ({ day: dayAgo(29 - i), new: 0, active: 0 }));
  const byDay = new Map(daily.map((d) => [d.day, d]));
  for (const g of guests) {
    const d = byDay.get(firstDay(g));
    if (d) d.new++;
  }
  for (const v of inp.visits) if (ids.has(v.user_id)) { const d = byDay.get(v.day); if (d) d.active++; }

  return {
    total: guests.length,
    newToday: guests.filter((g) => firstDay(g) === today).length,
    new7: guests.filter((g) => firstDay(g) >= from7).length,
    new30: guests.filter((g) => firstDay(g) >= from30).length,
    active7: activeSince(from7),
    active30: activeSince(from30),
    ordered: ordered.size,
    orderedShare: guests.length ? Math.round((ordered.size / guests.length) * 100) : 0,
    onlyLooked: guests.filter((g) => !ordered.has(g.user_id)).length,
    openedMenu: guests.filter((g) => g.app_opens > 0).length,
    daily,
  };
}
