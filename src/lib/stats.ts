// Статистика для владельца (панель → «Завершённые» → «Статистика»).
// Считается по выданным и отменённым заказам. Выручка — только выданные (подано, доставлено, выдано).
// День заказа — день его завершения по местному времени (Нячанг).

export interface StatOrder {
  id: number;
  type: string; // pickup | visit | delivery | table
  status: string; // completed | cancelled
  payment_method: string; // qr | cash | bill
  total: number;
  guest_name: string;
  guest_phone: string;
  tg_user_id: number | null;
  table_id: string | null;
  created_at: string;
  done_at: string;
}
export interface StatItem {
  order_id: number;
  dish_id: string;
  name: string;
  qty: number;
  line_total: number;
}
export interface StatEvent {
  order_id: number;
  at: string;
  actor: string;
  kind: string;
}
export interface StatDish {
  id: string;
  name: string;
  category: string;
}

const DAY = 86_400_000;
export const localDay = (ms: number, tz: number) => new Date(ms + tz * 60_000).toISOString().slice(0, 10);
const localHour = (ms: number, tz: number) => new Date(ms + tz * 60_000).getUTCHours();
const localWeekday = (ms: number, tz: number) => (new Date(ms + tz * 60_000).getUTCDay() + 6) % 7; // 0 = пн
const mins = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60_000));
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Ключ гостя: телефон (только цифры), иначе Telegram. У заказов со стола гостя не знаем. */
function guestKey(o: StatOrder): string | null {
  if (o.type === 'table') return null;
  const d = (o.guest_phone || '').replace(/\D/g, '');
  if (d.length >= 7) return `p${d.slice(-9)}`;
  if (o.tg_user_id) return `t${o.tg_user_id}`;
  return null;
}

export interface StatsInput {
  orders: StatOrder[]; // все завершённые (за всё время)
  items: StatItem[];
  events: StatEvent[];
  dishes: StatDish[]; // активное меню
  nowMs: number;
  tz: number;
  days: number; // 1 = сегодня, 7, 30, 90, 0 = всё время
}

export function buildStats(inp: StatsInput) {
  const { tz, nowMs } = inp;
  const today = localDay(nowMs, tz);
  const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00Z`) - tz * 60_000;
  const todayStart = dayStartMs(today);
  const served = (o: StatOrder) => o.status === 'completed';
  const sumRev = (list: StatOrder[]) => list.filter(served).reduce((s, o) => s + o.total, 0);
  const since = (ms: number) => inp.orders.filter((o) => Date.parse(o.done_at) >= ms);

  // Плитки выручки — не зависят от выбранного периода.
  const monthStart = dayStartMs(`${today.slice(0, 7)}-01`);
  const prevMonthStartDay = (() => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 10);
  })();
  const prevMonthStart = dayStartMs(prevMonthStartDay);
  const revenue = {
    today: sumRev(since(todayStart)),
    yesterday: sumRev(inp.orders.filter((o) => Date.parse(o.done_at) >= todayStart - DAY && Date.parse(o.done_at) < todayStart)),
    week: sumRev(since(todayStart - 6 * DAY)),
    prevWeek: sumRev(inp.orders.filter((o) => Date.parse(o.done_at) >= todayStart - 13 * DAY && Date.parse(o.done_at) < todayStart - 6 * DAY)),
    month: sumRev(since(monthStart)),
    prevMonth: sumRev(inp.orders.filter((o) => Date.parse(o.done_at) >= prevMonthStart && Date.parse(o.done_at) < monthStart)),
  };

  // Выбранный период.
  const firstMs = inp.orders.length ? Math.min(...inp.orders.map((o) => Date.parse(o.done_at))) : todayStart;
  const fromMs = inp.days > 0 ? todayStart - (inp.days - 1) * DAY : dayStartMs(localDay(firstMs, tz));
  const list = since(fromMs);
  const ids = new Set(list.map((o) => o.id));
  const done = list.filter(served);
  const cancelled = list.filter((o) => o.status === 'cancelled');
  const rev = sumRev(list);

  // Выручка по дням периода (для «всего времени» — не больше 120 последних дней).
  const nDays = Math.min(120, Math.round((todayStart - fromMs) / DAY) + 1);
  const byDay = new Map<string, { revenue: number; orders: number }>();
  for (let i = nDays - 1; i >= 0; i--) byDay.set(localDay(todayStart - i * DAY + 12 * 3600_000, tz), { revenue: 0, orders: 0 });
  for (const o of done) {
    const d = byDay.get(localDay(Date.parse(o.done_at), tz));
    if (d) { d.revenue += o.total; d.orders++; }
  }

  // Каналы и оплата.
  const group = (key: (o: StatOrder) => string) => {
    const m = new Map<string, { key: string; orders: number; revenue: number }>();
    for (const o of done) {
      const k = key(o);
      const g = m.get(k) || { key: k, orders: 0, revenue: 0 };
      g.orders++;
      g.revenue += o.total;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.revenue - a.revenue);
  };

  // Время реакции и кухни — по журналу.
  const evBy = new Map<number, StatEvent[]>();
  for (const e of inp.events) if (ids.has(e.order_id)) (evBy.get(e.order_id) || evBy.set(e.order_id, []).get(e.order_id)!).push(e);
  const reactL: number[] = [], kitchenL: number[] = [], totalL: number[] = [];
  const slow: { id: number; minutes: number; type: string }[] = [];
  for (const o of list) {
    const ev = (evBy.get(o.id) || []).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const created = ev.find((e) => e.kind === 'created');
    const first = ev.find((e) => e.kind === 'accepted') || ev.find((e) => e.actor.startsWith('staff:') && e.kind !== 'created');
    if (created && first) {
      const m = mins(created.at, first.at);
      reactL.push(m);
      slow.push({ id: o.id, minutes: m, type: o.type });
    }
    const cs = ev.find((e) => e.kind === 'cooking_started');
    const rd = ev.find((e) => e.kind === 'ready');
    if (cs && rd) kitchenL.push(mins(cs.at, rd.at));
    const cp = ev.find((e) => e.kind === 'completed');
    if (created && cp) totalL.push(mins(created.at, cp.at));
  }
  slow.sort((a, b) => b.minutes - a.minutes);

  // Когда заказывают: часы и дни недели (по времени поступления).
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0 }));
  const weekdays = Array.from({ length: 7 }, (_, d) => ({ day: d, orders: 0, revenue: 0 }));
  for (const o of done) {
    const c = Date.parse(o.created_at);
    hours[localHour(c, tz)].orders++;
    const w = weekdays[localWeekday(c, tz)];
    w.orders++;
    w.revenue += o.total;
  }

  // Блюда.
  const doneIds = new Set(done.map((o) => o.id));
  const dm = new Map<string, { id: string; name: string; qty: number; revenue: number; orders: number }>();
  for (const it of inp.items) {
    if (!doneIds.has(it.order_id)) continue;
    const g = dm.get(it.dish_id) || { id: it.dish_id, name: it.name, qty: 0, revenue: 0, orders: 0 };
    g.qty += it.qty;
    g.revenue += it.line_total;
    g.orders++;
    dm.set(it.dish_id, g);
  }
  const menuName = new Map(inp.dishes.map((d) => [d.id, d.name]));
  for (const g of dm.values()) if (menuName.has(g.id)) g.name = menuName.get(g.id)!;
  const dishList = [...dm.values()];
  const byQty = [...dishList].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  const never = inp.dishes.filter((d) => !dm.has(d.id)).map((d) => ({ id: d.id, name: d.name, category: d.category }));
  const rare = dishList
    .filter((d) => menuName.has(d.id))
    .sort((a, b) => a.qty - b.qty || a.revenue - b.revenue)
    .slice(0, 10);

  // Гости.
  const gm = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const o of done) {
    const k = guestKey(o);
    if (!k) continue;
    const g = gm.get(k) || { name: o.guest_name, orders: 0, revenue: 0 };
    g.orders++;
    g.revenue += o.total;
    gm.set(k, g);
  }
  const guests = [...gm.values()];
  const repeat = guests.filter((g) => g.orders > 1);

  return {
    today,
    days: inp.days,
    from: localDay(fromMs, tz),
    revenue,
    period: {
      orders: list.length,
      served: done.length,
      cancelled: cancelled.length,
      cancelRate: list.length ? Math.round((cancelled.length / list.length) * 100) : 0,
      revenue: rev,
      avgCheck: done.length ? Math.round(rev / done.length) : 0,
      perDay: nDays ? Math.round(rev / nDays) : 0,
      dishesSold: dishList.reduce((s, d) => s + d.qty, 0),
    },
    daily: [...byDay.entries()].map(([day, v]) => ({ day, ...v })),
    byType: group((o) => o.type),
    byPayment: group((o) => o.payment_method),
    speed: {
      reactAvg: avg(reactL),
      reactMedian: median(reactL),
      reactWithin5: reactL.length ? Math.round((reactL.filter((m) => m <= 5).length / reactL.length) * 100) : null,
      reactCount: reactL.length,
      kitchenAvg: avg(kitchenL),
      totalAvg: avg(totalL),
      slowest: slow.slice(0, 5),
    },
    hours,
    weekdays,
    dishes: {
      top: byQty.slice(0, 10),
      topRevenue: [...dishList].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      rare,
      never,
      menuSize: inp.dishes.length,
      ordered: dishList.filter((d) => menuName.has(d.id)).length,
    },
    guests: {
      known: guests.length,
      repeat: repeat.length,
      repeatShare: guests.length ? Math.round((repeat.length / guests.length) * 100) : 0,
      top: repeat.sort((a, b) => b.orders - a.orders || b.revenue - a.revenue).slice(0, 5),
    },
  };
}

