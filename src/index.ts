import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { deliverySettings, getLocation, indexMenu, loadMenu, localizeItems, setStop, soldOutOn, stopEntries, takenSlots } from './db';
import { OrderError, priceCart, type CartItemInput } from './lib/pricing';
import { checkSlot, orderableDays, slotsForDay, toLocal, type OrderType } from './lib/time';
import { CASH_MAX, guestStatus, type Action, type OrderState } from './lib/status';
import { buildTimeline } from './lib/timeline';
import { buildStats } from './lib/stats';
import { buildBotStats, trackBotGuest } from './lib/botguests';
import { SESSION_COOKIE, makeSession, pinMatches, readSession } from './auth';
import { escHtml, fmtVnd as fmtVndPlain, parseStaffList, verifyInitData } from './lib/telegram';
import { handleUpdate, notifyBillEvent, notifyDeliveryPhoto, notifyOrderEvent, notifyTableCall, tg, type TgEnv } from './bot';
import { loadPicks, picksChangedText, savePicks, type PicksInput } from './quick';
import { QUICK_MAX, QUICK_RECOMMENDED } from './lib/quick';
import { enabledTypes, createOrder, transition } from './orders';
import { BUILDING, cleanApartment, cleanSettings, FLOOR_MAX, FLOOR_MIN, mapLink } from './lib/delivery';
import { fetchTile, geocode } from './lib/mapproxy';
import { DEVICE_RE, TABLE_CODE_RE, tableOpenNow, tableTitle, type BillAction } from './lib/tables';
import { billAction, billTotal, closeCall, createCall, findBill, guestBillView, markBillRequested, openBillFor, staffTablesView, tableByCode } from './tables';

export interface Env extends TgEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  LOCATION_ID: string;
  STAFF_PIN?: string;
  SESSION_SECRET?: string;
  /** Только тестовая версия: заказ со стола в любое время суток, чтобы проверять ночью. */
  TABLE_ANY_HOUR?: string;
}

type Ctx = { Bindings: Env; Variables: { staff: string } };
const app = new Hono<Ctx>();

// Ответы API (меню, цены, статусы) не кэшируются ни браузером, ни окном Telegram: гость всегда видит актуальное.
app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

const LANGS = ['ru', 'vi', 'en'];
const langOf = (v: unknown) => (typeof v === 'string' && LANGS.includes(v) ? v : 'ru');
const nowMs = () => Date.now();
const iso = () => new Date().toISOString();
const baseUrl = (c: { env: Env; req: { url: string } }) => (c.env.PUBLIC_URL || new URL(c.req.url).origin).replace(/\/$/, '');

/** Уведомления в Telegram отправляются после ответа гостю и не задерживают его. */
function notifyLater(c: any, orderId: number, event: string, actor: string) {
  background(c, notifyOrderEvent(c.env, orderId, event, actor, baseUrl(c)));
}

function background(c: any, job: Promise<unknown>) {
  const p = job.catch((e) => console.warn('notify failed', e));
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    /* вне Workers (тесты) — просто не ждём */
  }
}


app.onError((err, c) => {
  if (err instanceof OrderError) return c.json({ error: err.code, ...err.details }, 409);
  console.error(err);
  return c.json({ error: 'SERVER_ERROR' }, 500);
});

// ---------- Меню и время ----------

async function dishOfDayFor(db: D1Database, locationId: string, soldOut: Set<string>, menu: { dishes: { id: string; active: boolean }[] }) {
  const pick = (await loadPicks(db, locationId)).day;
  if (!pick || !menu.dishes.some((d) => d.id === pick.dishId && d.active)) return null;
  // На стопе — гость видит карточку хита с пометкой «на стопе», но добавить его не может.
  return { dishId: pick.dishId, note: pick.note, stopped: soldOut.has(pick.dishId) };
}

/** Хиты продаж: всё из быстрого заказа плюс главный хит — на сайте у них значок «⭐ Хит». */
async function hitsFor(db: D1Database, locationId: string, menu: { dishes: { id: string; active: boolean }[] }) {
  const p = await loadPicks(db, locationId);
  const ids = new Set([...(p.day ? [p.day.dishId] : []), ...p.quick]);
  return menu.dishes.filter((d) => d.active && ids.has(d.id)).map((d) => d.id);
}

function publicDelivery(loc: NonNullable<Awaited<ReturnType<typeof getLocation>>>) {
  const d = deliverySettings(loc);
  return { building: BUILDING, floorMin: FLOOR_MIN, floorMax: FLOOR_MAX, fee: d.fee, minOrder: d.min_order, leadMin: loc.lead_delivery_min };
}

// Плитки карты доставки через наш сайт (у части гостей сервера OpenStreetMap не открываются).
app.get('/map/tile/:z/:x/:y', async (c) => {
  const [z, x, y] = [c.req.param('z'), c.req.param('x'), c.req.param('y').replace(/\.png$/, '')].map((v) => (/^\d{1,7}$/.test(v) ? Number(v) : NaN));
  try {
    return await fetchTile(baseUrl(c), z, x, y);
  } catch (e) {
    console.warn('tile failed', String(e));
    return c.body('tile error', 502, { 'Cache-Control': 'no-store' });
  }
});

// Поиск адреса для доставки: тоже через наш сайт, только по нажатию «Найти на карте».
app.get('/api/geocode', async (c) => {
  const q = (c.req.query('q') || '').trim().slice(0, 200);
  if (q.length < 3) return c.json({ found: null });
  try {
    return c.json({ found: await geocode(baseUrl(c), q, langOf(c.req.query('lang'))) });
  } catch (e) {
    console.warn('geocode failed', String(e));
    return c.json({ error: 'GEOCODE_FAILED' }, 502);
  }
});

// Отчёт гостя о карте доставки: загрузились ли плитки OpenStreetMap. Только пишем в лог воркера, ничего не храним.
app.post('/api/maplog', async (c) => {
  let b: Record<string, unknown> = {};
  try { b = await c.req.json(); } catch { /* пустой отчёт */ }
  const clip = (v: unknown) => String(v ?? '').slice(0, 20);
  console.log(JSON.stringify({ maplog: b.ok === true ? 'ok' : 'fail', what: clip(b.what), ms: Number(b.ms) || 0, tg: clip(b.tg), online: b.online === true, ua: clip(c.req.header('user-agent')?.match(/(iPhone|iPad|Android|Windows|Macintosh|Linux)/)?.[1]) }));
  return c.body(null, 204);
});

app.get('/api/menu', async (c) => {
  const loc = await getLocation(c.env.DB, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const menu = await loadMenu(c.env.DB);
  const today = toLocal(nowMs(), loc.tz_offset_min).day;
  const soldOut = await soldOutOn(c.env.DB, loc.id, today);
  return c.json({
    location: {
      id: loc.id,
      name: loc.name,
      address: loc.address,
      open: loc.open_min,
      close: loc.close_min,
      acceptingOrders: !!loc.accepting_orders,
      orderTypes: enabledTypes(loc),
      // Тариф доставки: сайт заранее показывает цену, сервер при оформлении считает её сам по тем же правилам.
      delivery: enabledTypes(loc).includes('delivery') ? publicDelivery(loc) : null,
      // Наличные при получении — до этой суммы; больше — только предоплата по QR. Сервер проверяет сам.
      cashMax: CASH_MAX,
    },
    today,
    soldOutToday: [...soldOut],
    // Главный хит, который выбрал сотрудник во вкладке «Бот». Снят — не показываем, на стопе — с пометкой.
    dishOfDay: await dishOfDayFor(c.env.DB, loc.id, soldOut, menu),
    hits: await hitsFor(c.env.DB, loc.id, menu),
    categories: menu.categories,
    sections: menu.sections,
    dishes: menu.dishes.map((d) => ({
      ...d,
      groups: menu.groups
        .filter((g) => g.dish_id === d.id)
        .map((g) => ({ ...g, options: menu.options.filter((o) => o.group_id === g.id && o.active) })),
    })),
  });
});

app.get('/api/slots', async (c) => {
  const loc = await getLocation(c.env.DB, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const type = (c.req.query('type') ?? 'pickup') as OrderType;
  if (!enabledTypes(loc).includes(type)) return c.json({ error: type === 'delivery' ? 'DELIVERY_OFF' : 'TYPE_NOT_AVAILABLE' }, 400);
  const days = orderableDays(nowMs(), loc);
  const day = c.req.query('day') ?? days[0];
  if (!days.includes(day)) return c.json({ error: 'SLOT_OUT_OF_RANGE' }, 400);
  const taken = await takenSlots(c.env.DB, loc.id, day);
  const soldOut = await soldOutOn(c.env.DB, loc.id, day);
  return c.json({ days, day, slots: slotsForDay(day, nowMs(), loc, type, taken), soldOut: [...soldOut] });
});

// ---------- Оформление заказа ----------

interface CreateOrderBody {
  idempotencyKey: string;
  type: OrderType;
  slot: string;
  items: CartItemInput[];
  guest: { name: string; phone: string };
  comment?: string;
  lang?: string;
  /** initData из Telegram Mini App: заказ привязывается к гостю в Telegram. */
  tgInitData?: string;
  /** Доставка по зданию «Наполеон»: этаж и квартира. */
  delivery?: { floor?: number | string; apt?: string };
  /** 'cash' — наличными при получении (до 500 000 ₫), иначе предоплата по QR. */
  payment?: string;
}

const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

app.post('/api/orders', async (c) => {
  const body = (await c.req.json().catch(() => null)) as CreateOrderBody | null;
  if (!body) return c.json({ error: 'BAD_INPUT' }, 400);
  const key = cleanText(body.idempotencyKey, 80);
  if (key.length < 8) return c.json({ error: 'BAD_INPUT', field: 'idempotencyKey' }, 400);

  const db = c.env.DB;
  // Повторное нажатие «Оформить» с тем же ключом возвращает уже созданный заказ.
  const existing = await db.prepare('SELECT id, public_token, total FROM orders WHERE idempotency_key = ?').bind(key).first<any>();
  if (existing) return c.json({ number: existing.id, token: existing.public_token, total: existing.total, duplicate: true });

  const loc = await getLocation(db, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  if (!loc.accepting_orders) throw new OrderError('NOT_ACCEPTING');

  const name = cleanText(body.guest?.name, 60);
  const phone = cleanText(body.guest?.phone, 30);
  if (!name) return c.json({ error: 'BAD_INPUT', field: 'name' }, 400);
  // Для доставки по «Наполеону» телефон необязателен (решение Aleks 25.11): связь с гостем в чате, курьер знает квартиру.
  const phoneOptional = body.type === 'delivery' && phone === '';
  if (!phoneOptional && !/^\+?[0-9 ()-]{7,20}$/.test(phone)) return c.json({ error: 'BAD_INPUT', field: 'phone' }, 400);

  let tgUserId: number | null = null;
  if (body.tgInitData) {
    const user = await verifyInitData(String(body.tgInitData), c.env.TG_BOT_TOKEN ?? '', nowMs());
    if (!user) return c.json({ error: 'TG_AUTH' }, 401);
    tgUserId = user.id;
  }

  const r = await createOrder(db, loc, {
    key,
    type: body.type,
    slot: String(body.slot),
    items: body.items,
    name,
    phone,
    comment: cleanText(body.comment, 300) || null,
    lang: langOf(body.lang),
    tgUserId,
    source: null,
    delivery: body.type === 'delivery' ? cleanApartment(body.delivery) : null,
    payment: body.payment === 'cash' ? 'cash' : 'qr',
  });
  if (r.duplicate) return c.json({ number: r.id, token: r.token, total: r.total, duplicate: true });
  notifyLater(c, r.id, 'created', 'guest');
  return c.json({ number: r.id, token: r.token, total: r.total }, 201);
});

// ---------- Страница заказа для гостя ----------

async function orderByToken(db: D1Database, token: string) {
  return db.prepare('SELECT * FROM orders WHERE public_token = ?').bind(token).first<any>();
}

function publicOrder(o: any, items: any[], qrUrl: string | null, botUsername?: string) {
  return {
    // Ссылка «Следить в Telegram» для заказа с сайта: бот привяжет заказ и будет присылать статусы.
    tgLink: botUsername && !o.tg_user_id ? `https://t.me/${botUsername}?start=o_${o.public_token}` : null,
    inTelegram: !!o.tg_user_id,
    number: o.id,
    type: o.type,
    slot: o.slot,
    status: guestStatus(o as OrderState),
    paymentMethod: o.payment_method,
    paymentStatus: o.payment_status,
    paymentReportedAt: o.payment_reported_at,
    subtotal: o.subtotal,
    deliveryFee: o.delivery_fee,
    deliveryAddress: o.delivery_address,
    deliveryKm: o.delivery_km,
    deliveryPoint: o.delivery_lat != null ? { lat: o.delivery_lat, lng: o.delivery_lng } : null,
    deliveryPhotoAt: o.delivery_photo_at ?? null,
    total: o.total,
    guestName: o.guest_name,
    comment: o.comment,
    createdAt: o.created_at,
    qrUrl,
    items: items.map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unit_price, options: JSON.parse(i.options), lineTotal: i.line_total })),
  };
}

app.get('/api/orders/:token', async (c) => {
  const o = await orderByToken(c.env.DB, c.req.param('token'));
  if (!o) return c.json({ error: 'NOT_FOUND' }, 404);
  const items = await c.env.DB.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').bind(o.id).all<any>();
  const loc = await getLocation(c.env.DB, o.location_id);
  // Язык страницы гостя (?lang=), иначе язык, на котором оформляли заказ.
  const lang = c.req.query('lang') ? langOf(c.req.query('lang')) : langOf(o.lang);
  const raw = items.results.map((i: any) => ({ ...i, options: JSON.parse(i.options) }));
  const named = await localizeItems(c.env.DB, raw, lang);
  return c.json(publicOrder(o, named.map((i: any) => ({ ...i, options: JSON.stringify(i.options) })), loc?.payment_qr_url ?? null, c.env.TG_BOT_USERNAME));
});

// Фото места доставки от гостя (по желанию). Одно на заказ, можно заменить, пока заказ не доставлен.
const PHOTO_MAX = 2 * 1024 * 1024;
function photoMime(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return null;
}

app.post('/api/orders/:token/photo', async (c) => {
  const o = await c.env.DB.prepare('SELECT id, type, status, delivery_photo_at FROM orders WHERE public_token = ?').bind(c.req.param('token')).first<any>();
  if (!o) return c.json({ error: 'NOT_FOUND' }, 404);
  if (o.type !== 'delivery') return c.json({ error: 'NOT_DELIVERY' }, 409);
  if (o.status === 'completed' || o.status === 'cancelled') return c.json({ error: 'ORDER_CLOSED' }, 409);
  const buf = await c.req.arrayBuffer();
  if (!buf.byteLength) return c.json({ error: 'PHOTO_EMPTY' }, 400);
  if (buf.byteLength > PHOTO_MAX) return c.json({ error: 'PHOTO_TOO_BIG' }, 413);
  const mime = photoMime(new Uint8Array(buf, 0, Math.min(12, buf.byteLength)));
  if (!mime) return c.json({ error: 'PHOTO_TYPE' }, 415);
  const at = iso();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR REPLACE INTO order_photos (order_id, mime, data, created_at) VALUES (?, ?, ?, ?)').bind(o.id, mime, buf, at),
    c.env.DB.prepare('UPDATE orders SET delivery_photo_at = ? WHERE id = ?').bind(at, o.id),
  ]);
  background(c, notifyDeliveryPhoto(c.env, o.id, buf, mime, !!o.delivery_photo_at));
  return c.json({ ok: true, photoAt: at });
});

async function photoResponse(c: any, orderId: number) {
  const p = await c.env.DB.prepare('SELECT mime, data FROM order_photos WHERE order_id = ?').bind(orderId).first();
  if (!p) return c.json({ error: 'NOT_FOUND' }, 404);
  return new Response(new Uint8Array(p.data as ArrayBuffer), { headers: { 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=600' } });
}

app.get('/api/orders/:token/photo', async (c) => {
  const o = await c.env.DB.prepare('SELECT id FROM orders WHERE public_token = ?').bind(c.req.param('token')).first<any>();
  return o ? photoResponse(c, o.id) : c.json({ error: 'NOT_FOUND' }, 404);
});

app.post('/api/orders/:token/report-payment', async (c) => {
  const o = await orderByToken(c.env.DB, c.req.param('token'));
  if (!o) return c.json({ error: 'NOT_FOUND' }, 404);
  return runAction(c.env.DB, o, 'report_payment', 'guest', c);
});

async function runAction(db: D1Database, o: any, action: Action, actor: string, c: any) {
  const r = await transition(db, o, action, actor);
  if (!r.ok) return c.json({ error: r.error }, 409);
  if (r.changed) notifyLater(c, o.id, r.event, actor);
  const fresh = r.order;
  return c.json({ ok: true, status: guestStatus(fresh), paymentStatus: fresh.payment_status, kitchenStatus: fresh.status });
}

// ---------- Панель сотрудника ----------

app.post('/api/staff/login', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { name?: string; pin?: string };
  const name = cleanText(body.name, 40);
  if (!name) return c.json({ error: 'NAME_REQUIRED' }, 400);
  if (!c.env.SESSION_SECRET || !pinMatches(c.env.STAFF_PIN, body.pin)) return c.json({ error: 'WRONG_PIN' }, 401);
  setCookie(c, SESSION_COOKIE, await makeSession(c.env.SESSION_SECRET, name, nowMs()), {
    httpOnly: true,
    sameSite: 'Strict',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/',
    maxAge: 14 * 3600,
  });
  return c.json({ ok: true, name });
});

app.post('/api/staff/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.use('/api/staff/*', async (c, next) => {
  if (c.req.path === '/api/staff/login' || c.req.path === '/api/staff/logout') return next();
  const name = await readSession(c.env.SESSION_SECRET ?? '', getCookie(c, SESSION_COOKIE), nowMs());
  if (!name) return c.json({ error: 'UNAUTHORIZED' }, 401);
  c.set('staff', name);
  return next();
});

app.get('/api/staff/me', (c) => c.json({ name: c.get('staff') }));

app.get('/api/staff/orders/:id/photo', (c) => photoResponse(c, Number(c.req.param('id'))));

app.get('/api/staff/orders', async (c) => {
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  const today = toLocal(nowMs(), loc!.tz_offset_min).day;
  // Активные заказы + все заказы на сегодня и вперёд.
  const orders = await db
    .prepare(
      `SELECT * FROM orders WHERE location_id = ?
         AND (status IN ('new','cooking','ready') OR slot >= ? OR (slot IS NULL AND created_at >= ?))
       ORDER BY slot, id LIMIT 200`,
    )
    .bind(loc!.id, today, new Date(nowMs() - 16 * 3600_000).toISOString())
    .all<any>();
  return c.json({ today, orders: await staffOrdersJson(db, loc!, orders.results) });
});

const DONE_SQL = `SELECT o.*, COALESCE((SELECT MAX(e.at) FROM order_events e WHERE e.order_id = o.id AND e.kind IN ('completed','cancelled')), o.updated_at) AS done_at
  FROM orders o WHERE o.location_id = ? AND o.status IN ('completed','cancelled')`;

// Завершённые: выданные гостям и отменённые заказы подряд, свежие сверху. Порциями по 50 («Показать ещё»).
app.get('/api/staff/orders/done', async (c) => {
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  const before = c.req.query('before') || '9999';
  const beforeId = Number(c.req.query('beforeId') || 1e12);
  const kind = c.req.query('kind');
  const st = kind === 'completed' || kind === 'cancelled' ? kind : null;
  const limit = 50;
  const rows = await db
    .prepare(
      `SELECT * FROM (${DONE_SQL}) WHERE (done_at < ? OR (done_at = ? AND id < ?)) ${st ? 'AND status = ?' : ''}
       ORDER BY done_at DESC, id DESC LIMIT ${limit + 1}`,
    )
    .bind(...[loc!.id, before, before, beforeId, ...(st ? [st] : [])])
    .all<any>();
  const page = rows.results.slice(0, limit);
  const last = page[page.length - 1];
  return c.json({
    today: toLocal(nowMs(), loc!.tz_offset_min).day,
    orders: await staffOrdersJson(db, loc!, page),
    next: rows.results.length > limit && last ? { before: last.done_at, beforeId: last.id } : null,
  });
});

// Статистика для владельца: выручка, скорость, блюда, часы, гости.
app.get('/api/staff/stats', async (c) => {
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  const days = [1, 7, 30, 90, 0].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 30;
  const [orders, items, events, dishes] = await Promise.all([
    db.prepare(DONE_SQL).bind(loc!.id).all<any>(),
    db.prepare(`SELECT i.order_id, i.dish_id, i.name, i.qty, i.line_total FROM order_items i JOIN orders o ON o.id = i.order_id
                WHERE o.location_id = ? AND o.status = 'completed'`).bind(loc!.id).all<any>(),
    db.prepare(`SELECT e.order_id, e.at, e.actor, e.kind FROM order_events e JOIN orders o ON o.id = e.order_id
                WHERE o.location_id = ? AND o.status IN ('completed','cancelled')`).bind(loc!.id).all<any>(),
    db.prepare(`SELECT d.id, d.name, c.name AS cat FROM dishes d JOIN categories c ON c.id = d.category_id WHERE d.active = 1 ORDER BY c.sort, d.sort`).all<any>(),
  ]);
  const ru = (j: string) => { try { const n = JSON.parse(j); return n.ru || n.en || ''; } catch { return j; } };
  const [bg, bv, bo] = await Promise.all([
    db.prepare('SELECT user_id, first_seen, last_seen, starts, app_opens, staff FROM bot_guests').all<any>(),
    db.prepare('SELECT user_id, day FROM bot_visits WHERE day >= ?').bind(toLocal(nowMs() - 40 * 86_400_000, loc!.tz_offset_min).day).all<any>(),
    db.prepare(`SELECT DISTINCT tg_user_id AS id FROM orders WHERE tg_user_id IS NOT NULL AND status <> 'cancelled'`).all<any>(),
  ]);
  const bot = buildBotStats({
    guests: bg.results,
    visits: bv.results,
    orderedIds: bo.results.map((r) => r.id),
    staffIds: [...parseStaffList(c.env.TG_STAFF).keys()],
    nowMs: nowMs(),
    tz: loc!.tz_offset_min,
  });
  return c.json({
    bot,
    ...buildStats({
      orders: orders.results,
      items: items.results,
      events: events.results,
      dishes: dishes.results.map((d) => ({ id: d.id, name: ru(d.name), category: ru(d.cat) })),
      nowMs: nowMs(),
      tz: loc!.tz_offset_min,
      days,
    }),
  });
});

// Меню открыто из Telegram (Mini App): отмечаем заход гостя в счётчике «Гости бота».
app.post('/api/tg/seen', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { initData?: string } | null;
  const user = await verifyInitData(String(body?.initData ?? ''), c.env.TG_BOT_TOKEN ?? '', nowMs());
  if (!user) return c.json({ ok: false }, 401);
  await trackBotGuest(c.env.DB, user, 'app', nowMs());
  return c.json({ ok: true });
});

/** Заказы для панели: позиции, шаги со временем, адрес доставки. */
async function staffOrdersJson(db: D1Database, loc: { id: string; tz_offset_min: number }, rows: any[]) {
  const ids = rows.map((o) => o.id);
  const tableZones = new Map(
    (await db.prepare('SELECT id, zone FROM dining_tables WHERE location_id = ?').bind(loc.id).all<any>()).results.map((t) => [t.id, t.zone]),
  );
  const items = ids.length
    ? await db.prepare(`SELECT * FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all<any>()
    : { results: [] as any[] };
  const events = ids.length
    ? await db.prepare(`SELECT order_id, at, actor, kind FROM order_events WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all<any>()
    : { results: [] as any[] };
  return rows.map((o) => ({
    id: o.id,
    channel: o.channel,
    source: o.source ?? null,
    type: o.type,
    slot: o.slot,
    table: o.table_id ? tableTitle({ id: o.table_id, zone: tableZones.get(o.table_id) || 'hall' }) : null,
    billId: o.bill_id,
    status: o.status,
    paymentMethod: o.payment_method,
    paymentStatus: o.payment_status,
    paymentReportedAt: o.payment_reported_at,
    guestStatus: guestStatus(o),
    subtotal: o.subtotal,
    deliveryFee: o.delivery_fee,
    deliveryAddress: o.delivery_address,
    deliveryKm: o.delivery_km,
    deliveryMap: o.delivery_lat != null ? mapLink({ lat: o.delivery_lat, lng: o.delivery_lng }) : null,
    deliveryPhotoAt: o.delivery_photo_at ?? null,
    total: o.total,
    guestName: o.guest_name,
    guestPhone: o.guest_phone,
    inTelegram: !!o.tg_user_id,
    comment: o.comment,
    createdAt: o.created_at,
    acceptedAt: o.accepted_at ?? null,
    doneAt: o.done_at ?? null,
    steps: buildTimeline(o, events.results.filter((e) => e.order_id === o.id), loc.tz_offset_min),
    items: items.results
      .filter((i) => i.order_id === o.id)
      .map((i) => ({ name: i.name, qty: i.qty, options: JSON.parse(i.options).map((x: any) => x.name), lineTotal: i.line_total })),
  }));
}

const STAFF_ACTIONS: Action[] = ['accept', 'confirm_payment', 'start_cooking', 'mark_ready', 'complete', 'cancel'];

app.post('/api/staff/orders/:id/action', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { action?: Action };
  if (!body.action || !STAFF_ACTIONS.includes(body.action)) return c.json({ error: 'BAD_ACTION' }, 400);
  const o = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ? AND location_id = ?').bind(Number(c.req.param('id')), c.env.LOCATION_ID).first<any>();
  if (!o) return c.json({ error: 'NOT_FOUND' }, 404);
  return runAction(c.env.DB, o, body.action, `staff:${c.get('staff')}`, c);
});

app.get('/api/staff/orders/:id/events', async (c) => {
  const r = await c.env.DB.prepare('SELECT at, actor, kind FROM order_events WHERE order_id = ? ORDER BY id').bind(Number(c.req.param('id'))).all();
  return c.json({ events: r.results });
});

// ---------- Бот: блюдо дня и быстрый заказ (вкладка «Бот» в панели) ----------

app.get('/api/staff/bot', async (c) => {
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const today = toLocal(nowMs(), loc.tz_offset_min).day;
  const [menu, picks, sold, log] = await Promise.all([
    loadMenu(db),
    loadPicks(db, loc.id),
    soldOutOn(db, loc.id, today),
    db.prepare('SELECT at, actor, change FROM bot_picks_log WHERE location_id = ? ORDER BY id DESC LIMIT 12').bind(loc.id).all<any>(),
  ]);
  const cats = new Map(menu.categories.map((x) => [x.id, x.name.ru || x.id]));
  return c.json({
    day: picks.day,
    quick: picks.quick,
    max: QUICK_MAX,
    recommended: QUICK_RECOMMENDED,
    dishes: menu.dishes.map((d) => ({
      id: d.id,
      name: d.name.ru || d.id,
      price: d.price,
      photo: d.photo,
      category: cats.get(d.category_id) || '',
      soldOut: sold.has(d.id),
      alcohol: d.is_alcohol,
      // Обязательный выбор (начинка, соус): в чате бот спросит его кнопками.
      choice: menu.groups.some((g) => g.dish_id === d.id && g.min_select > 0),
    })),
    log: log.results.map((x) => ({ at: x.at, actor: String(x.actor).replace(/^staff:/, ''), change: x.change })),
  });
});

app.put('/api/staff/bot', async (c) => {
  const body = (await c.req.json().catch(() => null)) as PicksInput | null;
  if (!body) return c.json({ error: 'BAD_INPUT' }, 400);
  const who = c.get('staff');
  const r = await savePicks(c.env.DB, c.env.LOCATION_ID, body, `staff:${who}`);
  if (!r.ok) return c.json({ error: r.error }, 400);
  if (r.changes.length && c.env.TG_STAFF_CHAT_ID) {
    background(
      c,
      (async () => {
        const loc = await getLocation(c.env.DB, c.env.LOCATION_ID);
        const [menu, picks, sold] = await Promise.all([loadMenu(c.env.DB), loadPicks(c.env.DB, c.env.LOCATION_ID), soldOutOn(c.env.DB, c.env.LOCATION_ID, toLocal(nowMs(), loc!.tz_offset_min).day)]);
        const names = new Map(menu.dishes.map((d) => [d.id, d.name.ru || d.id]));
        await tg(c.env, 'sendMessage', { chat_id: Number(c.env.TG_STAFF_CHAT_ID), text: picksChangedText(who, picks, names, sold), parse_mode: 'HTML' });
      })(),
    );
  }
  return c.json({ ok: true, changes: r.changes });
});

// ---------- Стоп-лист (вкладка «Стоп-лист» в панели) ----------
// Блюдо на стопе остаётся в меню: гость видит его с пометкой «на стопе», но заказать не может
// (сайт, окно меню в Telegram, хиты, быстрый заказ в боте, заказ со стола). Сервер тоже не примет такое блюдо.

app.get('/api/staff/stop', async (c) => {
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const today = toLocal(nowMs(), loc.tz_offset_min).day;
  const [menu, stops] = await Promise.all([loadMenu(db), stopEntries(db, loc.id, today)]);
  return c.json({
    categories: menu.categories.map((x) => ({ id: x.id, name: x.name.ru || x.id })),
    sections: menu.sections.map((x) => ({ id: x.id, category_id: x.category_id, name: x.name.ru || x.id })),
    dishes: menu.dishes.map((d) => {
      const s = stops.get(d.id);
      return {
        id: d.id,
        category_id: d.category_id,
        section_id: d.section_id,
        name: d.name.ru || d.id,
        price: d.price,
        photo: d.photo,
        stopped: !!s,
        by: s?.by_name ? String(s.by_name).replace(/^staff:/, '') : null,
        at: s?.at ?? null,
      };
    }),
  });
});

app.post('/api/staff/stop', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { dishId?: string; stopped?: boolean } | null;
  if (!body || typeof body.dishId !== 'string' || typeof body.stopped !== 'boolean') return c.json({ error: 'BAD_INPUT' }, 400);
  const db = c.env.DB;
  const loc = await getLocation(db, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const dish = await db.prepare('SELECT id, name FROM dishes WHERE id = ? AND active = 1').bind(body.dishId).first<{ id: string; name: string }>();
  if (!dish) return c.json({ error: 'DISH_UNAVAILABLE' }, 404);
  const who = c.get('staff');
  const today = toLocal(nowMs(), loc.tz_offset_min).day;
  const changed = await setStop(db, loc.id, dish.id, body.stopped, who, iso(), today);
  if (changed && c.env.TG_STAFF_CHAT_ID) {
    let name = dish.id;
    try { name = JSON.parse(dish.name).ru || dish.id; } catch { /* имя без перевода */ }
    const text = body.stopped ? `🚫 На стопе: <b>${escHtml(name)}</b> · ${escHtml(who)}` : `✅ Снова можно заказать: <b>${escHtml(name)}</b> · ${escHtml(who)}`;
    background(c, tg(c.env, 'sendMessage', { chat_id: Number(c.env.TG_STAFF_CHAT_ID), text, parse_mode: 'HTML', disable_notification: true }));
  }
  return c.json({ ok: true, changed, stopped: body.stopped });
});

// ---------- Доставка (вкладка «Доставка» в панели) ----------
// Сотрудник включает и выключает доставку и меняет тариф. Изменения сразу видят сайт, окно меню и бот.

const deliveryView = (loc: NonNullable<Awaited<ReturnType<typeof getLocation>>>) => ({
  enabled: !!loc.delivery_enabled,
  ...deliverySettings(loc),
  lead_min: loc.lead_delivery_min,
  changedBy: loc.delivery_changed_by ? String(loc.delivery_changed_by) : null,
  changedAt: loc.delivery_changed_at,
});

app.get('/api/staff/delivery', async (c) => {
  const loc = await getLocation(c.env.DB, c.env.LOCATION_ID);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  return c.json(deliveryView(loc));
});

app.put('/api/staff/delivery', async (c) => {
  const v = cleanSettings(await c.req.json().catch(() => null));
  if (!v) return c.json({ error: 'BAD_INPUT' }, 400);
  const db = c.env.DB;
  const before = await getLocation(db, c.env.LOCATION_ID);
  if (!before) return c.json({ error: 'NO_LOCATION' }, 500);
  const who = c.get('staff');
  await db
    .prepare(
      `UPDATE locations SET delivery_enabled = ?, delivery_base_fee = ?, delivery_min_order = ?, delivery_changed_by = ?, delivery_changed_at = ? WHERE id = ?`,
    )
    .bind(v.enabled ? 1 : 0, v.fee, v.min_order, who, iso(), before.id)
    .run();
  const loc = (await getLocation(db, c.env.LOCATION_ID))!;
  if (c.env.TG_STAFF_CHAT_ID) {
    const onOff = !!before.delivery_enabled !== v.enabled ? (v.enabled ? '🛵 Доставка включена' : '⛔️ Доставка выключена') : '🛵 Изменены настройки доставки';
    const sum = (x: number) => fmtVndPlain(x);
    const text = [
      `${onOff} · ${escHtml(who)}`,
      `По зданию «Наполеон»: ${v.fee ? sum(v.fee) : 'бесплатно'} · ${v.min_order ? `минимум ${sum(v.min_order)}` : 'без минимальной суммы'}`,
    ].join('\n');
    background(c, tg(c.env, 'sendMessage', { chat_id: Number(c.env.TG_STAFF_CHAT_ID), text, parse_mode: 'HTML', disable_notification: true }));
  }
  return c.json(deliveryView(loc));
});

// ---------- Столы: для сотрудника ----------

app.get('/api/staff/tables', async (c) => {
  return c.json({ tables: await staffTablesView(c.env.DB, c.env.LOCATION_ID), publicUrl: baseUrl(c) });
});

const STAFF_BILL_ACTIONS: BillAction[] = ['paid_qr', 'paid_cash', 'merge_all'];

app.post('/api/staff/bills/:id/action', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { action?: BillAction };
  if (!body.action || !STAFF_BILL_ACTIONS.includes(body.action)) return c.json({ error: 'BAD_ACTION' }, 400);
  const id = Number(c.req.param('id'));
  const own = await c.env.DB.prepare('SELECT id FROM bills WHERE id = ? AND location_id = ?').bind(id, c.env.LOCATION_ID).first();
  if (!own) return c.json({ error: 'NOT_FOUND' }, 404);
  const actor = `staff:${c.get('staff')}`;
  const r = await billAction(c.env.DB, id, body.action, actor);
  if (!r.ok) return c.json({ error: r.error }, 409);
  if (r.changed) background(c, notifyBillEvent(c.env, id, body.action === 'merge_all' ? 'merged' : 'paid', actor));
  return c.json({ ok: true, changed: r.changed });
});

app.post('/api/staff/calls/:id/done', async (c) => {
  const changed = await closeCall(c.env.DB, Number(c.req.param('id')), `staff:${c.get('staff')}`);
  return c.json({ ok: true, changed });
});

// ---------- Столы: для гостя (QR на столе) ----------
// Гость без входа. Телефон хранит свой ключ (device): по нему находится его счёт за этим столом.

async function tableCtx(c: any) {
  const code = String(c.req.param('code') || '');
  if (!TABLE_CODE_RE.test(code)) return null;
  const t = await tableByCode(c.env.DB, code);
  return t && t.location_id === c.env.LOCATION_ID ? t : null;
}
const deviceOf = (v: unknown) => (typeof v === 'string' && DEVICE_RE.test(v) ? v : null);

app.get('/api/table/:code', async (c) => {
  const t = await tableCtx(c);
  if (!t) return c.json({ error: 'TABLE_NOT_FOUND' }, 404);
  const device = deviceOf(c.req.query('d'));
  const loc = await getLocation(c.env.DB, t.location_id);
  const view = device ? await guestBillView(c.env.DB, t, device, loc?.payment_qr_url ?? null, langOf(c.req.query('lang'))) : { table: { id: t.id, zone: t.zone, title: tableTitle(t) }, bill: null, others: { count: 0, total: 0 }, calls: { waiter: false, bill: false }, qrUrl: loc?.payment_qr_url ?? null };
  const now = toLocal(nowMs(), loc!.tz_offset_min);
  return c.json({ ...view, open: c.env.TABLE_ANY_HOUR === '1' || tableOpenNow(now.minutes, loc!.open_min, loc!.close_min) });
});

interface TableOrderBody {
  idempotencyKey: string;
  device: string;
  items: CartItemInput[];
  comment?: string;
  lang?: string;
}

app.post('/api/table/:code/orders', async (c) => {
  const body = (await c.req.json().catch(() => null)) as TableOrderBody | null;
  if (!body) return c.json({ error: 'BAD_INPUT' }, 400);
  const key = cleanText(body.idempotencyKey, 80);
  const device = deviceOf(body.device);
  if (key.length < 8 || !device) return c.json({ error: 'BAD_INPUT' }, 400);
  const db = c.env.DB;
  const existing = await db.prepare('SELECT id, total, bill_id FROM orders WHERE idempotency_key = ?').bind(key).first<any>();
  if (existing) return c.json({ number: existing.id, total: existing.total, billId: existing.bill_id, duplicate: true });

  const t = await tableCtx(c);
  if (!t) return c.json({ error: 'TABLE_NOT_FOUND' }, 404);
  const loc = await getLocation(db, t.location_id);
  if (!loc) return c.json({ error: 'NO_LOCATION' }, 500);
  const now = toLocal(nowMs(), loc.tz_offset_min);
  if (c.env.TABLE_ANY_HOUR !== '1' && !tableOpenNow(now.minutes, loc.open_min, loc.close_min)) throw new OrderError('TABLE_CLOSED');

  const lang = langOf(body.lang);
  const menu = indexMenu(await loadMenu(db));
  const soldOut = await soldOutOn(db, loc.id, now.day);
  // В зале алкоголь можно.
  const { lines, subtotal } = priceCart(body.items, menu, soldOut, { alcoholAllowed: true, lang: 'ru' }); // названия в заказе — по-русски, для кухни

  const insert = async (billId: number) => {
    const ts = iso();
    const insertOrder = db
      .prepare(
        `INSERT INTO orders (public_token, idempotency_key, location_id, channel, type, slot, status, payment_method, payment_status,
           subtotal, delivery_fee, total, guest_name, guest_phone, comment, lang, created_at, updated_at, table_id, bill_id)
         SELECT ?, ?, ?, 'table', 'table', NULL, 'new', 'bill', 'unpaid', ?, 0, ?, ?, '', ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM bills WHERE id = ? AND status = 'open')`,
      )
      .bind(crypto.randomUUID(), key, loc.id, subtotal, subtotal, tableTitle(t), cleanText(body.comment, 300) || null, lang, ts, ts, t.id, billId, billId);
    const insertItems = lines.map((l) =>
      db
        .prepare(`INSERT INTO order_items (order_id, dish_id, name, qty, unit_price, options, line_total) SELECT id, ?, ?, ?, ?, ?, ? FROM orders WHERE idempotency_key = ?`)
        .bind(l.dishId, l.name, l.qty, l.unitPrice, JSON.stringify(l.options), l.lineTotal, key),
    );
    const insertEvent = db.prepare(`INSERT INTO order_events (order_id, at, actor, kind) SELECT id, ?, 'guest', 'created' FROM orders WHERE idempotency_key = ?`).bind(ts, key);
    const res = await db.batch([insertOrder, ...insertItems, insertEvent]);
    return res[0].meta.changes ?? 0;
  };

  try {
    let bill = await openBillFor(db, t, device);
    let n = await insert(bill.id);
    // Счёт закрыли (оплатили) ровно в этот момент — открываем новый и пробуем ещё раз.
    if (n === 0) {
      bill = await openBillFor(db, t, device);
      n = await insert(bill.id);
    }
    if (n === 0) throw new OrderError('BILL_CLOSED');
  } catch (e) {
    const again = await db.prepare('SELECT id, total, bill_id FROM orders WHERE idempotency_key = ?').bind(key).first<any>();
    if (again) return c.json({ number: again.id, total: again.total, billId: again.bill_id, duplicate: true });
    throw e;
  }
  const row = await db.prepare('SELECT id, bill_id FROM orders WHERE idempotency_key = ?').bind(key).first<any>();
  notifyLater(c, row.id, 'created', 'guest');
  return c.json({ number: row.id, total: subtotal, billId: row.bill_id }, 201);
});

app.post('/api/table/:code/call', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { device?: string; kind?: string };
  const device = deviceOf(body.device);
  if (!device || (body.kind !== 'waiter' && body.kind !== 'bill')) return c.json({ error: 'BAD_INPUT' }, 400);
  const t = await tableCtx(c);
  if (!t) return c.json({ error: 'TABLE_NOT_FOUND' }, 404);
  let billId: number | null = null;
  if (body.kind === 'bill') {
    const b = await findBill(c.env.DB, t, device);
    if (!b || b.status !== 'open' || (await billTotal(c.env.DB, b.id)) <= 0) return c.json({ error: 'BILL_EMPTY' }, 409);
    billId = b.id;
    await markBillRequested(c.env.DB, b.id);
  }
  const r = await createCall(c.env.DB, t, body.kind, billId);
  if (r.created && r.call) background(c, notifyTableCall(c.env, r.call.id));
  return c.json({ ok: true, duplicate: !r.created });
});

async function guestBillAction(c: any, action: BillAction) {
  const body = (await c.req.json().catch(() => ({}))) as { device?: string };
  const device = deviceOf(body.device);
  if (!device) return c.json({ error: 'BAD_INPUT' }, 400);
  const t = await tableCtx(c);
  if (!t) return c.json({ error: 'TABLE_NOT_FOUND' }, 404);
  const b = await findBill(c.env.DB, t, device);
  if (!b) return c.json({ error: 'BILL_EMPTY' }, 409);
  const r = await billAction(c.env.DB, b.id, action, 'guest');
  if (!r.ok) return c.json({ error: r.error }, 409);
  if (r.changed) background(c, notifyBillEvent(c.env, b.id, action === 'merge_all' ? 'merged' : action === 'report_payment' ? 'payment_reported' : 'paid', 'guest'));
  return c.json({ ok: true, changed: r.changed });
}

app.post('/api/table/:code/bill/merge', (c) => guestBillAction(c, 'merge_all'));
app.post('/api/table/:code/bill/report-payment', (c) => guestBillAction(c, 'report_payment'));

app.all('/api/*', (c) => c.json({ error: 'NOT_FOUND' }, 404));

// Ссылка из QR на столе: /t/<код> → меню со столом.
app.get('/t/:code', (c) => {
  const code = c.req.param('code');
  if (!TABLE_CODE_RE.test(code)) return c.redirect('/', 302);
  return c.redirect(`/?table=${code}`, 302);
});

// ---------- Telegram ----------

app.post('/tg/webhook', async (c) => {
  // Telegram присылает секрет, заданный при setWebhook: чужие запросы отклоняем.
  const secret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
  if (!c.env.TG_BOT_TOKEN || !c.env.TG_WEBHOOK_SECRET || !pinMatches(c.env.TG_WEBHOOK_SECRET, secret)) return c.text('forbidden', 403);
  const u = (await c.req.json().catch(() => null)) as { update_id?: number } | null;
  if (!u || !Number.isSafeInteger(u.update_id)) return c.text('ok');
  const db = c.env.DB;
  // Одно событие — одна обработка: повторная доставка того же update_id ничего не делает.
  const ins = await db.prepare('INSERT OR IGNORE INTO tg_updates (update_id, received_at) VALUES (?, ?)').bind(u.update_id, iso()).run();
  if ((ins.meta.changes ?? 0) === 0) return c.text('ok');
  try {
    await handleUpdate(c.env, u, baseUrl(c));
  } catch (e) {
    console.error('telegram update failed', e);
    // Снимаем отметку, чтобы Telegram прислал событие ещё раз.
    await db.prepare('DELETE FROM tg_updates WHERE update_id = ?').bind(u.update_id).run();
    return c.text('retry', 500);
  }
  return c.text('ok');
});

app.all('/tg/*', (c) => c.text('not found', 404));

export default app;
