// Telegram: вызовы Bot API, уведомления о заказах и обработка событий бота.
import { markBotStaff, trackBotGuest } from './lib/botguests';
import { getLocation } from './db';
import { toLocal } from './lib/time';
import type { Action } from './lib/status';
import {
  ACTION_CODES,
  WELCOME_L,
  asLang,
  botLang,
  bt,
  escHtml,
  fmtVnd,
  guestEventText,
  parseCallback,
  parseStaffList,
  slotText,
  staffAlertText,
  staffButtons,
  staffOrderText,
  BILL_CODES,
  billButtons,
  billText,
  parseTableCallback,
  waiterCallText,
  type InlineButton,
} from './lib/telegram';
import { orderEvents, orderWithItems, transition } from './orders';
import { buildTimeline, timelineHtml } from './lib/timeline';
import { tableTitle } from './lib/tables';
import { billAction, billTotal, closeCall } from './tables';
import { onQuickCallback, onQuickPhone, quickEntry, welcomeRows } from './quick';
import { parseQuickCallback, qt, quickKeyboard, quickTextKind } from './lib/quick';
import { paidButtonText, statusCardText, widgetCaption, widgetHtml, widgetMode, widgetState } from './lib/widget';

export interface TgEnv {
  DB: D1Database;
  LOCATION_ID: string;
  TG_BOT_TOKEN?: string;
  TG_WEBHOOK_SECRET?: string;
  TG_STAFF_CHAT_ID?: string;
  TG_STAFF?: string;
  TG_BOT_USERNAME?: string;
  TG_API_BASE?: string;
  PUBLIC_URL?: string;
  /** Живая карточка заказа у гостя: off | staff (только сотрудникам из TG_STAFF, для проверки) | all. */
  TG_GUEST_WIDGET?: string;
}

export async function tg(env: TgEnv, method: string, payload: Record<string, unknown>): Promise<any> {
  if (!env.TG_BOT_TOKEN) return null;
  const base = env.TG_API_BASE || 'https://api.telegram.org';
  try {
    const r = await fetch(`${base}/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data: any = await r.json().catch(() => null);
    if (!data?.ok) console.warn(`telegram ${method} failed`, data?.description);
    return data?.ok ? data.result : null;
  } catch (e) {
    console.warn(`telegram ${method} error`, e);
    return null;
  }
}

/** Фото в чат (multipart: Telegram не берёт файл в JSON). */
export async function tgPhoto(env: TgEnv, chatId: number, photo: ArrayBuffer, mime: string, extra: Record<string, unknown>): Promise<any> {
  if (!env.TG_BOT_TOKEN) return null;
  const base = env.TG_API_BASE || 'https://api.telegram.org';
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('photo', new Blob([photo], { type: mime }), 'place.jpg');
  for (const [k, v] of Object.entries(extra)) form.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  try {
    const r = await fetch(`${base}/bot${env.TG_BOT_TOKEN}/sendPhoto`, { method: 'POST', body: form });
    const data: any = await r.json().catch(() => null);
    if (!data?.ok) console.warn('telegram sendPhoto failed', data?.description);
    return data?.ok ? data.result : null;
  } catch (e) {
    console.warn('telegram sendPhoto error', e);
    return null;
  }
}

/** Фото места доставки — в группу сотрудников, ответом на сообщение о заказе. */
export async function notifyDeliveryPhoto(env: TgEnv, orderId: number, photo: ArrayBuffer, mime: string, replaced: boolean): Promise<void> {
  const chat = staffChat(env);
  if (!chat) return;
  const o = await env.DB.prepare('SELECT id, staff_msg_id, delivery_address FROM orders WHERE id = ?').bind(orderId).first<any>();
  if (!o) return;
  const caption = `📷 ${replaced ? 'Новое фото' : 'Фото'} места от гостя · заказ №${o.id}${o.delivery_address ? `\n🛵 ${o.delivery_address}` : ''}`;
  await tgPhoto(env, chat, photo, mime, {
    caption,
    ...(o.staff_msg_id ? { reply_parameters: { message_id: o.staff_msg_id, allow_sending_without_reply: true } } : {}),
  });
}

const staffChat = (env: TgEnv) => (env.TG_STAFF_CHAT_ID ? Number(env.TG_STAFF_CHAT_ID) : null);

/**
 * Кто может управлять заказами из группы: любой участник группы сотрудников.
 * TG_STAFF теперь только задаёт имена (в журнале и карточках); остальных бот узнаёт
 * по членству в группе (getChatMember) и подписывает именем из Telegram.
 */
const memberCache = new Map<number, { ok: boolean; at: number }>();
export async function staffName(env: TgEnv, from: any): Promise<string | null> {
  const id = Number(from?.id);
  if (!Number.isSafeInteger(id) || id <= 0 || from?.is_bot) return null;
  const listed = parseStaffList(env.TG_STAFF).get(id);
  if (listed) return listed;
  const chat = staffChat(env);
  if (!chat) return null;
  const hit = memberCache.get(id);
  let ok = hit && Date.now() - hit.at < 60_000 ? hit.ok : null;
  if (ok === null) {
    const m = await tg(env, 'getChatMember', { chat_id: chat, user_id: id });
    if (!m) return null; // Telegram не ответил — не запоминаем отказ
    ok = ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && !!m.is_member);
    memberCache.set(id, { ok, at: Date.now() });
  }
  if (!ok) return null;
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return (name || (from.username ? '@' + from.username : String(id))).slice(0, 40);
}
const kb = (rows: InlineButton[][]) => ({ inline_keyboard: rows });

async function today(env: TgEnv) {
  const loc = await getLocation(env.DB, env.LOCATION_ID);
  return toLocal(Date.now(), loc?.tz_offset_min ?? 420).day;
}

function orderUrl(base: string, token: string) {
  return `${base}/order?t=${encodeURIComponent(token)}&tg=1`;
}

/** Обновить карточку заказа в группе сотрудников (или создать, если её ещё нет). */
async function syncStaffCard(env: TgEnv, o: any, day: string, lastActor?: string, askCancel = false) {
  const chat = staffChat(env);
  if (!chat) return;
  const steps = buildTimeline(o, await orderEvents(env.DB, o.id), await tzOffset(env));
  const text = staffOrderText(o, day, lastActor, timelineHtml(steps, escHtml));
  const reply_markup = kb(staffButtons(o, askCancel));
  if (o.staff_msg_id) {
    await tg(env, 'editMessageText', { chat_id: chat, message_id: o.staff_msg_id, text, parse_mode: 'HTML', reply_markup });
    return;
  }
  const sent = await tg(env, 'sendMessage', { chat_id: chat, text: `🆕 ${text}`, parse_mode: 'HTML', reply_markup });
  if (sent?.message_id) {
    await env.DB.prepare('UPDATE orders SET staff_msg_id = ? WHERE id = ? AND staff_msg_id IS NULL').bind(sent.message_id, o.id).run();
    o.staff_msg_id = sent.message_id;
  }
}


/** Сообщить гостю и сотрудникам о событии заказа. Ошибки Telegram не мешают заказу. */
export async function notifyOrderEvent(env: TgEnv, orderId: number, event: string, actor: string, baseUrl: string) {
  if (!env.TG_BOT_TOKEN) return;
  const o = await orderWithItems(env.DB, orderId);
  if (!o) return;
  const day = await today(env);
  // Кто и когда — в блоке «Шаги заказа» внизу карточки.
  await syncStaffCard(env, o, day);
  if (event === 'accepted') return; // гостю уже пришло «Заказ принят» при оформлении
  const alert = staffAlertText(event, o);
  if (alert && staffChat(env)) {
    await tg(env, 'sendMessage', {
      chat_id: staffChat(env),
      text: alert,
      parse_mode: 'HTML',
      ...(o.staff_msg_id ? { reply_parameters: { message_id: o.staff_msg_id, allow_sending_without_reply: true } } : {}),
    });
  }

  if (o.tg_user_id) {
    if (await guestWidgetEvent(env, o, event, day, baseUrl)) return;
    const lang = asLang(o.lang);
    const text = guestEventText(event, o, day, lang);
    if (text) {
      const open = event === 'created' || event === 'payment_reported';
      await tg(env, 'sendMessage', {
        chat_id: o.tg_user_id,
        text,
        parse_mode: 'HTML',
        ...(open ? { reply_markup: kb([[{ text: bt(event === 'created' ? 'openOrderQr' : 'openOrder', lang), web_app: { url: orderUrl(baseUrl, o.public_token) } }]]) } : {}),
      });
    }
  }
}

// ---------- Живая карточка заказа у гостя ----------

/** Показывать ли этому гостю карточку вместо отдельных сообщений. */
export function widgetFor(env: TgEnv, userId: number): boolean {
  const mode = widgetMode(env.TG_GUEST_WIDGET);
  return mode === 'all' || (mode === 'staff' && parseStaffList(env.TG_STAFF).has(userId));
}

async function tzOffset(env: TgEnv) {
  return (await getLocation(env.DB, env.LOCATION_ID))?.tz_offset_min ?? 420;
}

function widgetKeyboard(o: any, baseUrl: string) {
  const lang = asLang(o.lang);
  const key = awaitingPayment(o) ? 'openOrderQr' : 'openOrder';
  return kb([[{ text: bt(key, lang), web_app: { url: orderUrl(baseUrl, o.public_token) } }]]);
}

/** Отправить карточку заказа гостю. true — отправлена (Telegram принял sendWidget). */
export async function sendGuestWidget(env: TgEnv, o: any, day: string, baseUrl: string): Promise<boolean> {
  const lang = asLang(o.lang);
  const sent = await tg(env, 'sendWidget', {
    chat_id: o.tg_user_id,
    html: widgetHtml(o, lang, day),
    chat_data: widgetState(o, await tzOffset(env)),
    allow_queries: true,
    caption: widgetCaption(o, lang),
    reply_markup: widgetKeyboard(o, baseUrl),
  });
  if (!sent?.message_id) return false;
  await env.DB.prepare('UPDATE orders SET guest_widget_msg_id = ? WHERE id = ?').bind(sent.message_id, o.id).run();
  o.guest_widget_msg_id = sent.message_id;
  return true;
}

const awaitingPayment = (o: any) => o.payment_method === 'qr' && o.payment_status === 'unpaid' && o.status === 'new';

/** Кнопки под текстовой карточкой: «Я оплатил», пока ждём оплату, и вход в заказ. */
function cardKeyboard(o: any, baseUrl: string) {
  const rows: InlineButton[][] = [];
  if (awaitingPayment(o)) rows.push([{ text: `💳 ${paidButtonText(asLang(o.lang))}`, callback_data: `gp:${o.id}` }]);
  rows.push(widgetKeyboard(o, baseUrl).inline_keyboard[0]);
  return kb(rows);
}

/** Запасной вариант: одно обычное сообщение-карточка, которое бот редактирует при каждой смене статуса. */
export async function sendGuestCard(env: TgEnv, o: any, day: string, baseUrl: string): Promise<boolean> {
  const sent = await tg(env, 'sendMessage', {
    chat_id: o.tg_user_id,
    text: statusCardText(o, asLang(o.lang), day, await tzOffset(env)),
    parse_mode: 'HTML',
    reply_markup: cardKeyboard(o, baseUrl),
  });
  if (!sent?.message_id) return false;
  await env.DB.prepare('UPDATE orders SET guest_card_msg_id = ? WHERE id = ?').bind(sent.message_id, o.id).run();
  o.guest_card_msg_id = sent.message_id;
  return true;
}

/** Первая карточка: виджет, если Telegram его принимает, иначе текстовая карточка. */
async function sendFirstCard(env: TgEnv, o: any, day: string, baseUrl: string) {
  return (await sendGuestWidget(env, o, day, baseUrl)) || (await sendGuestCard(env, o, day, baseUrl));
}

/** Обновить карточку на месте. Сообщение со звуком — только когда гостю пора действовать: заказ готов или отменён. */
async function guestWidgetEvent(env: TgEnv, o: any, event: string, day: string, baseUrl: string): Promise<boolean> {
  if (!o.guest_widget_msg_id && !o.guest_card_msg_id) {
    if (event !== 'created' || !widgetFor(env, o.tg_user_id)) return false;
    return sendFirstCard(env, o, day, baseUrl); // не вышло — обычные сообщения, как раньше
  }
  const lang = asLang(o.lang);
  const chat_id = o.tg_user_id;
  const message_id = o.guest_widget_msg_id || o.guest_card_msg_id;
  if (o.guest_widget_msg_id) {
    await tg(env, 'editMessageWidgetData', { chat_id, message_id, chat_data: widgetState(o, await tzOffset(env)) });
    await tg(env, 'editMessageCaption', { chat_id, message_id, caption: widgetCaption(o, lang), reply_markup: widgetKeyboard(o, baseUrl) });
  } else {
    await tg(env, 'editMessageText', { chat_id, message_id, text: statusCardText(o, lang, day, await tzOffset(env)), parse_mode: 'HTML', reply_markup: cardKeyboard(o, baseUrl) });
  }
  if (event === 'ready' || event === 'cancelled') {
    const text = guestEventText(event, o, day, lang);
    if (text) await tg(env, 'sendMessage', { chat_id, text, parse_mode: 'HTML', reply_parameters: { message_id, allow_sending_without_reply: true } });
  }
  return true;
}

/** «Я оплатил» под текстовой карточкой. Повторное нажатие ничего не меняет. */
async function onGuestPaid(env: TgEnv, q: any, baseUrl: string, answer: (t: string, a?: boolean) => Promise<any>) {
  const id = Number(String(q.data).slice(3));
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND location_id = ?').bind(id, env.LOCATION_ID).first<any>();
  if (!o || o.tg_user_id !== q.from?.id || o.guest_card_msg_id !== q.message?.message_id) return void (await answer(''));
  const r = await transition(env.DB, o, 'report_payment', 'guest');
  const lang = asLang(o.lang);
  const T = { ru: 'Спасибо! Проверяем поступление', vi: 'Cảm ơn! Đang kiểm tra tiền về', en: 'Thank you! Checking the transfer' };
  await answer(r.ok ? T[lang] : '');
  if (r.ok && r.changed) await notifyOrderEvent(env, o.id, r.event, 'guest', baseUrl);
}

/** Нажатие внутри карточки. Пока одно действие: «Я оплатил». Ответ — новое состояние, чтобы карточка сразу перерисовалась. */
async function onWidgetQuery(env: TgEnv, q: any, baseUrl: string) {
  const answer = (data?: string) => tg(env, 'answerWidgetQuery', { widget_query_id: q.id, ...(data ? { data } : {}) });
  const o = q.chat?.id && q.message_id
    ? await env.DB.prepare('SELECT * FROM orders WHERE guest_widget_msg_id = ? AND tg_user_id = ? AND location_id = ?').bind(q.message_id, q.chat.id, env.LOCATION_ID).first<any>()
    : null;
  if (!o || q.from?.id !== o.tg_user_id || q.data !== 'paid') return void (await answer());
  const tz = await tzOffset(env);
  const r = await transition(env.DB, o, 'report_payment', 'guest');
  if (!r.ok) return void (await answer(widgetState(o, tz)));
  await answer(widgetState(r.order, tz));
  if (r.changed) await notifyOrderEvent(env, o.id, r.event, 'guest', baseUrl);
}

// ---------- События от Telegram ----------

/** Запомнить участников группы сотрудников (id, @имя), чтобы добавить их в TG_STAFF. */
async function rememberPeople(env: TgEnv, users: any[]) {
  const now = new Date().toISOString();
  for (const u of users) {
    if (!u?.id || u.is_bot) continue;
    const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
    await env.DB.prepare(
      'INSERT INTO tg_people (user_id, username, name, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, name = excluded.name, seen_at = excluded.seen_at',
    ).bind(u.id, u.username ?? null, name, now).run().catch(() => null);
  }
}

export async function handleUpdate(env: TgEnv, u: any, baseUrl: string): Promise<void> {
  if (u.callback_query) {
    // Кнопка в личном чате с ботом — тоже заход гостя.
    if (u.callback_query.message?.chat?.type === 'private') await trackBotGuest(env.DB, u.callback_query.from, 'message');
    return onCallback(env, u.callback_query, baseUrl);
  }
  if (u.widget_query) return onWidgetQuery(env, u.widget_query, baseUrl);
  const m = u.message;
  if (!m || !m.chat) return;
  if (m.chat.type === 'private') {
    await rememberPeople(env, [m.from]);
    await trackBotGuest(env.DB, m.from, typeof m.text === 'string' && m.text.trim().startsWith('/start') ? 'start' : 'message');
    return onPrivate(env, m, baseUrl);
  }
  if (m.chat.id === staffChat(env)) {
    await rememberPeople(env, [m.from, ...(m.new_chat_members || [])]);
    await markBotStaff(env.DB, [m.from, ...(m.new_chat_members || [])].filter((x: any) => x?.id && !x.is_bot).map((x: any) => x.id));
    if (typeof m.text === 'string' && /^\/(guests|g)(@\w+)?$/.test(m.text)) return listGuests(env, m);
  }
  if (typeof m.text === 'string' && /^\/id(@\w+)?$/.test(m.text)) {
    // Помогает настроить группу сотрудников: бот сообщает id группы и id написавшего (для списка TG_STAFF).
    const who = m.from ? `\nваш id: ${m.from.id} (${[m.from.first_name, m.from.username && '@' + m.from.username].filter(Boolean).join(', ')})` : '';
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: `id этой группы: ${m.chat.id}${who}` });
    return;
  }
  if (m.chat.id === staffChat(env)) return onStaffGroup(env, m);
}

function menuButton(baseUrl: string, lang: ReturnType<typeof botLang> = 'ru'): InlineButton[][] {
  return [[{ text: bt('openMenu', lang), web_app: { url: `${baseUrl}/?tg=1` } /* язык сайт берёт из настроек Telegram или выбора гостя */ }]];
}

async function onPrivate(env: TgEnv, m: any, baseUrl: string) {
  const userId: number = m.from?.id ?? m.chat.id;
  const text: string = typeof m.text === 'string' ? m.text.trim() : '';
  const lang = botLang(m.from?.language_code);

  if (text.startsWith('/start')) {
    const payload = text.split(/\s+/)[1] || '';
    const link = /^o_([0-9a-f-]{36})$/i.exec(payload);
    if (link) {
      // Ссылка со страницы заказа на сайте: дальше статусы этого заказа приходят в Telegram.
      const o = await env.DB.prepare('SELECT id, public_token, tg_user_id FROM orders WHERE public_token = ?').bind(link[1]).first<any>();
      if (o && (!o.tg_user_id || o.tg_user_id === userId)) {
        await env.DB.prepare('UPDATE orders SET tg_user_id = ? WHERE id = ? AND tg_user_id IS NULL').bind(userId, o.id).run();
        if (widgetFor(env, userId)) {
          const full = await orderWithItems(env.DB, o.id);
          if (full && !full.guest_widget_msg_id && !full.guest_card_msg_id && (await sendFirstCard(env, { ...full, tg_user_id: userId }, await today(env), baseUrl))) return;
        }
        await tg(env, 'sendMessage', {
          chat_id: userId,
          text: bt('linked', lang, { n: o.id }),
          reply_markup: kb([[{ text: bt('openOrderN', lang, { n: o.id }), web_app: { url: orderUrl(baseUrl, o.public_token) } }]]),
        });
        return;
      }
    }
    await tg(env, 'sendMessage', { chat_id: userId, text: WELCOME_L[lang], parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: kb([...menuButton(baseUrl, lang), ...(await welcomeRows(env, userId, lang))]) });
    // Постоянные кнопки внизу чата: блюдо дня, быстрый заказ, повтор — не теряются, когда приветствие уходит вверх.
    await tg(env, 'sendMessage', { chat_id: userId, text: qt(lang, 'kbHint'), reply_markup: quickKeyboard(lang) });
    return;
  }

  // Быстрые кнопки в чате: блюдо дня, быстрый заказ, повтор прошлого заказа (те же действия — командами).
  const cmd = /^\/(hit|day|quick|repeat)(@\w+)?$/.exec(text);
  if (cmd) return quickEntry(env, tg, userId, lang, cmd[1] === 'day' || cmd[1] === 'hit' ? 'day' : cmd[1] === 'quick' ? 'new' : 'rep', baseUrl);
  const pressed = quickTextKind(text);
  if (pressed) return quickEntry(env, tg, userId, lang, pressed, baseUrl);
  // Бот попросил номер для быстрого заказа — это ответ гостя, а не сообщение администратору.
  if (await onQuickPhone(env, tg, m, baseUrl, lang)) return;

  if (text === '/orders' || text === '/my') {
    const r = await env.DB.prepare('SELECT id, public_token, slot, status, payment_status, total FROM orders WHERE tg_user_id = ? ORDER BY id DESC LIMIT 5').bind(userId).all<any>();
    if (!r.results.length) {
      await tg(env, 'sendMessage', { chat_id: userId, text: bt('noOrders', lang), reply_markup: kb(menuButton(baseUrl, lang)) });
      return;
    }
    const day = await today(env);
    await tg(env, 'sendMessage', {
      chat_id: userId,
      text: bt('myOrders', lang),
      reply_markup: kb(r.results.map((o) => [{ text: `№${o.id} · ${slotText(o.slot, day, lang)} · ${fmtVnd(o.total)}`, web_app: { url: orderUrl(baseUrl, o.public_token) } }])),
    });
    return;
  }

  // Любое другое сообщение — администратору в группу сотрудников. Ответ сотрудника вернётся сюда.
  const chat = staffChat(env);
  if (!chat) {
    await tg(env, 'sendMessage', { chat_id: userId, text: bt('noStaff', lang) });
    return;
  }
  const last = await env.DB.prepare('SELECT id FROM orders WHERE tg_user_id = ? ORDER BY id DESC LIMIT 1').bind(userId).first<any>();
  const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || 'Гость';
  const handle = m.from?.username ? ` (@${escHtml(m.from.username)})` : '';
  const head = `💬 <b>${escHtml(name)}</b>${handle}${last ? ` · заказ №${last.id}` : ''}\n<i>Ответьте на это сообщение, и бот перешлёт ответ гостю.</i>`;
  const now = new Date().toISOString();
  const ids: number[] = [];
  if (text) {
    const s = await tg(env, 'sendMessage', { chat_id: chat, text: `${head}\n\n${escHtml(text)}`, parse_mode: 'HTML' });
    if (s?.message_id) ids.push(s.message_id);
  } else {
    const h = await tg(env, 'sendMessage', { chat_id: chat, text: head, parse_mode: 'HTML' });
    const c = await tg(env, 'copyMessage', { chat_id: chat, from_chat_id: m.chat.id, message_id: m.message_id });
    if (h?.message_id) ids.push(h.message_id);
    if (c?.message_id) ids.push(c.message_id);
  }
  const recent = await env.DB.prepare(`SELECT 1 FROM tg_relay WHERE user_id = ? AND created_at > ? LIMIT 1`).bind(userId, new Date(Date.now() - 10 * 60000).toISOString()).first();
  for (const id of ids) {
    await env.DB.prepare('INSERT OR IGNORE INTO tg_relay (group_msg_id, user_id, order_id, created_at) VALUES (?, ?, ?, ?)').bind(id, userId, last?.id ?? null, now).run();
  }
  if (!recent) await tg(env, 'sendMessage', { chat_id: userId, text: bt('relayed', lang) });
}

async function onStaffGroup(env: TgEnv, m: any) {
  const replyTo = m.reply_to_message?.message_id;
  if (!replyTo || !(await staffName(env, m.from))) return;
  // Ответ на сообщение гостя или на карточку заказа уходит гостю.
  let userId: number | null = null;
  const relay = await env.DB.prepare('SELECT user_id FROM tg_relay WHERE group_msg_id = ?').bind(replyTo).first<any>();
  if (relay) userId = relay.user_id;
  else {
    const o = await env.DB.prepare('SELECT tg_user_id FROM orders WHERE staff_msg_id = ?').bind(replyTo).first<any>();
    userId = o?.tg_user_id ?? null;
  }
  if (!userId) {
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: 'Этот гость не на связи в Telegram, позвоните ему по телефону из заказа.', reply_parameters: { message_id: m.message_id } });
    return;
  }
  let sent;
  const last = await env.DB.prepare('SELECT lang FROM orders WHERE tg_user_id = ? ORDER BY id DESC LIMIT 1').bind(userId).first<any>();
  if (typeof m.text === 'string') sent = await tg(env, 'sendMessage', { chat_id: userId, text: `<b>${bt('adminPrefix', asLang(last?.lang))}</b>\n${escHtml(m.text)}`, parse_mode: 'HTML' });
  else sent = await tg(env, 'copyMessage', { chat_id: userId, from_chat_id: m.chat.id, message_id: m.message_id });
  await tg(env, 'setMessageReaction', { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: sent ? '👌' : '🤷' }] });
}

const ERR_TEXT: Record<string, string> = {
  BILL_MERGED: 'Этот счёт уже объединён в общий счёт стола',
  BILL_CLOSED: 'Счёт уже закрыт',
  BILL_PAYMENT_PENDING: 'Гость уже оплачивает этот счёт, объединить нельзя',
  NOTHING_TO_MERGE: 'За столом нет других открытых счетов',
  PAYMENT_NOT_CONFIRMED: 'Сначала подтвердите оплату',
  CHANGED_MEANWHILE: 'Заказ только что изменили, карточка обновлена',
  ORDER_CLOSED: 'Заказ уже закрыт',
  NOT_COOKING: 'Заказ ещё не готовится',
  NOT_READY: 'Заказ ещё не готов',
};

// ---------- Выбор гостя, которому пишет сотрудник ----------

/** /guests в группе сотрудников: последние гости, писавшие боту или заказывавшие через Telegram. */
async function listGuests(env: TgEnv, m: any) {
  if (!(await staffName(env, m.from))) return;
  const r = await env.DB.prepare(
    `SELECT x.user_id, p.username, p.name, MAX(x.at) AS last_at,
       (SELECT id FROM orders o WHERE o.tg_user_id = x.user_id ORDER BY o.id DESC LIMIT 1) AS last_order
     FROM (SELECT user_id, created_at AS at FROM tg_relay
           UNION ALL SELECT tg_user_id, created_at FROM orders WHERE tg_user_id IS NOT NULL) x
     LEFT JOIN tg_people p ON p.user_id = x.user_id
     GROUP BY x.user_id ORDER BY last_at DESC LIMIT 12`,
  ).all<any>();
  if (!r.results.length) {
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: 'Гостей в Telegram пока нет: никто не писал боту и не заказывал через него.' });
    return;
  }
  const rows: InlineButton[][] = r.results.map((g: any) => [
    { text: `${g.name || 'Гость'}${g.username ? ' @' + g.username : ''}${g.last_order ? ' · №' + g.last_order : ''}`.slice(0, 60), callback_data: `g:${g.user_id}` },
  ]);
  await tg(env, 'sendMessage', { chat_id: m.chat.id, text: 'Кому написать? Выберите гостя:', reply_markup: kb(rows) });
}

/** Нажали на гостя: бот ставит сообщение-«адрес», ответ на него уходит этому гостю. */
async function pickGuest(env: TgEnv, q: any, answer: (t: string, a?: boolean) => Promise<any>) {
  const chat = staffChat(env);
  if (!chat || q.message?.chat?.id !== chat) return void (await answer('Кнопка устарела'));
  if (!(await staffName(env, q.from))) return void (await answer('Эти кнопки только для участников группы сотрудников.', true));
  const userId = Number(String(q.data).slice(2));
  const p = await env.DB.prepare('SELECT username, name FROM tg_people WHERE user_id = ?').bind(userId).first<any>();
  const last = await env.DB.prepare('SELECT id FROM orders WHERE tg_user_id = ? ORDER BY id DESC LIMIT 1').bind(userId).first<any>();
  const who = `<b>${escHtml(p?.name || 'Гость')}</b>${p?.username ? ` (@${escHtml(p.username)})` : ''}${last ? ` · заказ №${last.id}` : ''}`;
  const s = await tg(env, 'sendMessage', {
    chat_id: chat,
    text: `✍️ Пишем гостю ${who}\n<i>Ответьте на это сообщение, и бот перешлёт ответ гостю.</i>`,
    parse_mode: 'HTML',
    reply_markup: { force_reply: true, input_field_placeholder: 'Сообщение гостю' },
  });
  if (s?.message_id) {
    await env.DB.prepare('INSERT OR IGNORE INTO tg_relay (group_msg_id, user_id, order_id, created_at) VALUES (?, ?, ?, ?)').bind(s.message_id, userId, last?.id ?? null, new Date().toISOString()).run();
  }
  await answer('');
}

async function onCallback(env: TgEnv, q: any, baseUrl: string) {
  const answer = (text: string, show_alert = false) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text, show_alert });
  if (/^g:\d{1,15}$/.test(q.data || '')) return pickGuest(env, q, answer);
  if (/^gp:\d{1,9}$/.test(q.data || '')) return onGuestPaid(env, q, baseUrl, answer);
  const qc = parseQuickCallback(q.data);
  if (qc) return onQuickCallback(env, tg, notifyOrderEvent, q, qc, baseUrl, botLang(q.from?.language_code), answer);
  const tc = parseTableCallback(q.data);
  if (tc) return onTableCallback(env, q, tc, answer);
  const parsed = parseCallback(q.data);
  const chat = staffChat(env);
  if (!parsed || !chat || q.message?.chat?.id !== chat) return void (await answer('Кнопка устарела'));
  const name = await staffName(env, q.from);
  if (!name) return void (await answer('Эти кнопки только для участников группы сотрудников.', true));

  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND location_id = ?').bind(parsed.orderId, env.LOCATION_ID).first<any>();
  if (!o) return void (await answer('Заказ не найден'));
  // Нажатие пришло с другой копии карточки — дальше обновляем именно её.
  if (!o.staff_msg_id && q.message?.message_id) {
    await env.DB.prepare('UPDATE orders SET staff_msg_id = ? WHERE id = ? AND staff_msg_id IS NULL').bind(q.message.message_id, o.id).run();
    o.staff_msg_id = q.message.message_id;
  }

  if (parsed.code === 'cx?' || parsed.code === 'back') {
    const full = await orderWithItems(env.DB, o.id);
    await syncStaffCard(env, { ...full, staff_msg_id: q.message.message_id }, await today(env), undefined, parsed.code === 'cx?');
    return void (await answer(parsed.code === 'cx?' ? 'Точно отменить?' : ''));
  }

  const action = ACTION_CODES[parsed.code] as Action;
  const r = await transition(env.DB, o, action, `staff:${name}`);
  if (!r.ok) {
    await answer(ERR_TEXT[r.error] || 'Не получилось', r.error === 'PAYMENT_NOT_CONFIRMED');
    const full = await orderWithItems(env.DB, o.id);
    if (full) await syncStaffCard(env, { ...full, staff_msg_id: q.message.message_id }, await today(env));
    return;
  }
  if (!r.changed) {
    await answer('Уже сделано');
    return;
  }
  await answer('Готово');
  await notifyOrderEvent(env, o.id, r.event, `staff:${name}`, baseUrl);
}

// ---------- Столы: вызовы официанта и счета ----------

async function tableInfo(env: TgEnv, tableId: string) {
  const t = await env.DB.prepare('SELECT id, zone FROM dining_tables WHERE id = ?').bind(tableId).first<any>();
  return tableTitle(t ?? { id: tableId, zone: 'hall' });
}

/** Новый вызов со стола: сообщение в группу сотрудников с кнопкой «Иду». */
export async function notifyTableCall(env: TgEnv, callId: number) {
  const chat = staffChat(env);
  if (!env.TG_BOT_TOKEN || !chat) return;
  const c = await env.DB.prepare('SELECT * FROM table_calls WHERE id = ?').bind(callId).first<any>();
  if (!c) return;
  if (c.kind === 'bill' && c.bill_id) return syncBillCard(env, c.bill_id);
  const sent = await tg(env, 'sendMessage', {
    chat_id: chat,
    text: waiterCallText(await tableInfo(env, c.table_id)),
    parse_mode: 'HTML',
    reply_markup: kb([[{ text: '🙋 Иду', callback_data: `c:${c.id}` }]]),
  });
  if (sent?.message_id) await env.DB.prepare('UPDATE table_calls SET staff_msg_id = ? WHERE id = ?').bind(sent.message_id, c.id).run();
}

/** Сообщение о счёте в группе: создаём при «Попросить счёт», дальше обновляем. */
export async function syncBillCard(env: TgEnv, billId: number, lastActor?: string, alert?: string) {
  const chat = staffChat(env);
  if (!env.TG_BOT_TOKEN || !chat) return;
  const b = await env.DB.prepare('SELECT * FROM bills WHERE id = ?').bind(billId).first<any>();
  if (!b) return;
  const total = b.status === 'paid' ? b.paid_total ?? 0 : await billTotal(env.DB, b.id);
  const shared = !!(await env.DB.prepare('SELECT 1 FROM bills WHERE merged_into = ? LIMIT 1').bind(b.id).first());
  const others = await env.DB.prepare(`SELECT COUNT(*) AS n FROM bills x WHERE x.table_id = ? AND x.status = 'open' AND x.id != ? AND x.payment_status = 'unpaid' AND EXISTS (SELECT 1 FROM orders o WHERE o.bill_id = x.id AND o.status != 'cancelled')`).bind(b.table_id, b.id).first<any>();
  const title = await tableInfo(env, b.table_id);
  const text = billText(title, { ...b, total, shared }, lastActor);
  const reply_markup = kb(billButtons(b, (others?.n ?? 0) > 0));
  if (b.staff_msg_id) {
    await tg(env, 'editMessageText', { chat_id: chat, message_id: b.staff_msg_id, text, parse_mode: 'HTML', reply_markup });
  } else if (b.status === 'open') {
    const sent = await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup });
    if (sent?.message_id) await env.DB.prepare('UPDATE bills SET staff_msg_id = ? WHERE id = ? AND staff_msg_id IS NULL').bind(sent.message_id, b.id).run();
    b.staff_msg_id = sent?.message_id;
  }
  if (alert) {
    await tg(env, 'sendMessage', {
      chat_id: chat,
      text: alert,
      parse_mode: 'HTML',
      ...(b.staff_msg_id ? { reply_parameters: { message_id: b.staff_msg_id, allow_sending_without_reply: true } } : {}),
      ...(b.staff_msg_id ? {} : { reply_markup }),
    });
  }
}

/** Событие счёта (с сайта или из панели) → группа сотрудников. */
export async function notifyBillEvent(env: TgEnv, billId: number, event: string, actor: string) {
  if (!env.TG_BOT_TOKEN || !staffChat(env)) return;
  const who = actor.startsWith('staff:') ? actor.slice(6) : actor === 'guest' ? 'Гость' : '';
  const b = await env.DB.prepare('SELECT table_id FROM bills WHERE id = ?').bind(billId).first<any>();
  if (!b) return;
  const title = await tableInfo(env, b.table_id);
  if (event === 'payment_reported') {
    const total = await billTotal(env.DB, billId);
    return syncBillCard(env, billId, undefined, `⚠️ ${escHtml(title)}: гость сообщил об оплате счёта №${billId} на <b>${fmtVnd(total)}</b>. Подтверждайте, только когда увидите деньги в банке.`);
  }
  if (event === 'paid') return syncBillCard(env, billId, who ? `Оплату отметил(а) ${who}` : undefined);
  if (event === 'merged') {
    const total = await billTotal(env.DB, billId);
    return syncBillCard(env, billId, undefined, `🔗 ${escHtml(title)}: все счета стола объединены в №${billId}${who ? ` (${escHtml(who)})` : ''}. Итого <b>${fmtVnd(total)}</b>.`);
  }
}

async function onTableCallback(env: TgEnv, q: any, tc: NonNullable<ReturnType<typeof parseTableCallback>>, answer: (t: string, a?: boolean) => Promise<any>) {
  const chat = staffChat(env);
  if (!chat || q.message?.chat?.id !== chat) return void (await answer('Кнопка устарела'));
  const name = await staffName(env, q.from);
  if (!name) return void (await answer('Эти кнопки только для участников группы сотрудников.', true));

  if (tc.kind === 'call') {
    const c = await env.DB.prepare('SELECT * FROM table_calls WHERE id = ?').bind(tc.id).first<any>();
    if (!c) return void (await answer('Вызов не найден'));
    const changed = await closeCall(env.DB, c.id, `staff:${name}`);
    const doneBy = changed ? name : (c.done_by || '').replace(/^staff:/, '') || 'сотрудник';
    await tg(env, 'editMessageText', { chat_id: chat, message_id: q.message.message_id, text: waiterCallText(await tableInfo(env, c.table_id), doneBy), parse_mode: 'HTML' });
    return void (await answer(changed ? 'Отмечено: вы идёте' : 'Уже идёт ' + doneBy));
  }

  const r = await billAction(env.DB, tc.id, BILL_CODES[tc.code], `staff:${name}`);
  if (!r.ok) {
    await answer(ERR_TEXT[r.error] || 'Не получилось', true);
    await syncBillCard(env, tc.id);
    return;
  }
  if (!r.changed) return void (await answer('Уже сделано'));
  // Кнопку могли нажать на копии сообщения: дальше обновляем её.
  await env.DB.prepare('UPDATE bills SET staff_msg_id = COALESCE(staff_msg_id, ?) WHERE id = ?').bind(q.message?.message_id ?? null, tc.id).run();
  await answer('Готово');
  await notifyBillEvent(env, tc.id, tc.code === 'all' ? 'merged' : 'paid', `staff:${name}`);
}
