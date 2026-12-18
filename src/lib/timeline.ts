// Шаги заказа со временем: когда поступил, кто принял, когда гость оплатил, кто подтвердил оплату,
// когда ушёл на кухню, когда кухня отдала, когда выдали гостю. Берутся из журнала order_events.
// Одно и то же видят группа сотрудников в Telegram и панель на сайте. Время — местное (Нячанг, UTC+7).

export interface OrderEvent {
  at: string; // ISO UTC
  actor: string; // guest | staff:<имя> | system
  kind: string;
}

export interface TimelineOrder {
  type: string;
  payment_method: string;
}

export interface Step {
  kind: string;
  icon: string;
  label: string;
  /** Время в Нячанге «14:05»; если день не тот, что у заказа, — «11.12 09:10». */
  time: string;
  at: string;
  who: string | null;
  /** Минут от предыдущего шага (null у первого). */
  plus: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function local(iso: string, tzMin: number) {
  const d = new Date(Date.parse(iso) + tzMin * 60_000);
  return { day: `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}`, hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
}

function stepName(kind: string, o: TimelineOrder): [string, string] | null {
  const table = o.type === 'table';
  const delivery = o.type === 'delivery';
  const cash = o.payment_method === 'cash';
  switch (kind) {
    case 'created':
      return ['📥', 'поступил'];
    case 'accepted':
      return ['✋', 'принят'];
    case 'payment_reported':
      return ['💳', 'гость оплатил'];
    case 'payment_confirmed':
      return ['✅', 'оплата подтверждена'];
    case 'cooking_started':
      return ['👩‍🍳', 'ушёл на кухню'];
    case 'ready':
      return ['🍽', delivery ? 'кухня отдала курьеру' : table || o.type === 'visit' ? 'кухня отдала официанту' : 'кухня отдала на выдачу'];
    case 'completed':
      return ['✔️', `${delivery ? 'курьер доставил' : table ? 'официант подал' : 'выдан гостю'}${cash ? ', 💵 деньги получены' : ''}`];
    case 'cancelled':
      return ['✖️', 'отменён'];
    default:
      return null;
  }
}

function who(actor: string): string | null {
  if (actor.startsWith('staff:')) return actor.slice(6) || null;
  if (actor === 'guest') return null; // «гость» уже в названии шага или очевиден
  return null;
}

export function buildTimeline(o: TimelineOrder, events: OrderEvent[], tzMin = 420): Step[] {
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const startDay = sorted.length ? local(sorted[0].at, tzMin).day : '';
  const out: Step[] = [];
  let prev: number | null = null;
  const seen = new Set<string>();
  for (const e of sorted) {
    const name = stepName(e.kind, o);
    if (!name || seen.has(e.kind)) continue;
    seen.add(e.kind);
    const t = Date.parse(e.at);
    const l = local(e.at, tzMin);
    out.push({
      kind: e.kind,
      icon: name[0],
      label: name[1],
      time: l.day === startDay ? l.hm : `${l.day} ${l.hm}`,
      at: e.at,
      who: who(e.actor),
      plus: prev === null ? null : Math.max(0, Math.round((t - prev) / 60_000)),
    });
    prev = t;
  }
  return out;
}

/** «+3 мин», «+1 ч 05 мин». */
export function plusText(min: number): string {
  if (min < 60) return `+${min} мин`;
  return `+${Math.floor(min / 60)} ч ${pad(min % 60)} мин`;
}

/** Минут от поступления до выдачи (null, пока заказ не выдан). */
export function totalMinutes(steps: Step[]): number | null {
  const a = steps.find((s) => s.kind === 'created');
  const b = steps.find((s) => s.kind === 'completed');
  return a && b ? Math.max(0, Math.round((Date.parse(b.at) - Date.parse(a.at)) / 60_000)) : null;
}

/** Блок для карточки в группе сотрудников (HTML Telegram). */
export function timelineHtml(steps: Step[], esc: (s: unknown) => string): string {
  if (!steps.length) return '';
  const lines = steps.map(
    (s) => `${s.icon} <b>${s.time}</b> ${s.label}${s.who ? ` · ${esc(s.who)}` : ''}${s.plus !== null ? ` <i>(${plusText(s.plus)})</i>` : ''}`,
  );
  const total = totalMinutes(steps);
  return ['⏱ <b>Шаги заказа</b>', ...lines, ...(total !== null ? [`<i>Всего от поступления до выдачи: ${plusText(total).slice(1)}</i>`] : [])].join('\n');
}
