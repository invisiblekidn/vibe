import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/lib/status';
import { escHtml, parseCallback, staffButtons, staffOrderText } from '../src/lib/telegram';
import { buildTimeline, timelineHtml } from '../src/lib/timeline';

const ev = (at: string, actor: string, kind: string) => ({ at, actor, kind });

describe('шаги заказа со временем', () => {
  const qrDelivery = { type: 'delivery', payment_method: 'qr' };
  const events = [
    ev('2026-12-10T07:02:10Z', 'guest', 'created'),
    ev('2026-12-10T07:03:40Z', 'staff:Анна', 'accepted'),
    ev('2026-12-10T07:05:00Z', 'guest', 'payment_reported'),
    ev('2026-12-10T07:09:00Z', 'staff:Анна', 'payment_confirmed'),
    ev('2026-12-10T07:10:00Z', 'staff:Анна', 'cooking_started'),
    ev('2026-12-10T07:31:00Z', 'staff:Шеф', 'ready'),
    ev('2026-12-10T07:38:00Z', 'staff:Курьер Бао', 'completed'),
  ];

  it('время по Нячангу (UTC+7), кто нажал и сколько минут прошло', () => {
    const s = buildTimeline(qrDelivery, events, 420);
    expect(s.map((x) => [x.time, x.label, x.who, x.plus])).toEqual([
      ['14:02', 'поступил', null, null],
      ['14:03', 'принят', 'Анна', 2],
      ['14:05', 'гость оплатил', null, 1],
      ['14:09', 'оплата подтверждена', 'Анна', 4],
      ['14:10', 'ушёл на кухню', 'Анна', 1],
      ['14:31', 'кухня отдала курьеру', 'Шеф', 21],
      ['14:38', 'курьер доставил', 'Курьер Бао', 7],
    ]);
    const html = timelineHtml(s, escHtml);
    expect(html).toContain('✋ <b>14:03</b> принят · Анна <i>(+2 мин)</i>');
    expect(html).toContain('Всего от поступления до выдачи: 36 мин');
  });

  it('стол: официант; наличные: деньги получены при выдаче; другой день — с датой', () => {
    expect(buildTimeline({ type: 'table', payment_method: 'bill' }, [ev('2026-12-10T07:00:00Z', 'guest', 'created'), ev('2026-12-10T07:20:00Z', 'staff:Шеф', 'ready'), ev('2026-12-10T07:22:00Z', 'staff:Лан', 'completed')]).map((x) => x.label)).toEqual([
      'поступил',
      'кухня отдала официанту',
      'официант подал',
    ]);
    const cash = buildTimeline({ type: 'pickup', payment_method: 'cash' }, [ev('2026-12-10T16:50:00Z', 'guest', 'created'), ev('2026-12-11T02:05:00Z', 'staff:Анна', 'completed')]);
    expect(cash.map((x) => x.time)).toEqual(['23:50', '11.12 09:05']);
    expect(cash[1].label).toBe('выдан гостю, 💵 деньги получены');
    expect(cash[1].plus).toBe(555);
    expect(timelineHtml(cash, escHtml)).toContain('+9 ч 15 мин');
  });

  it('«Принять» не меняет статусы и пропадает после принятия; в карточке есть шаги', () => {
    expect(applyAction({ status: 'new', payment_status: 'unpaid', payment_method: 'qr' }, 'accept')).toMatchObject({ ok: true, event: 'accepted' });
    expect(applyAction({ status: 'completed', payment_status: 'confirmed', payment_method: 'qr' }, 'accept')).toMatchObject({ ok: false });
    expect(parseCallback('o:5:ac')).toEqual({ orderId: 5, code: 'ac' });
    const t = { id: 5, type: 'table', status: 'new', payment_status: 'unpaid', payment_method: 'bill' };
    expect(staffButtons(t).flat().map((b) => b.text)).not.toContain('✋ Принять');
    expect(staffButtons({ ...t, status: 'cooking' })[0].map((b) => b.text)).toEqual(['🍽 Отдать официанту']);
    const o = { id: 5, type: 'pickup', slot: '2026-12-10 15:00', status: 'new', payment_status: 'unpaid', payment_method: 'qr', total: 100000, guest_name: 'Иван', guest_phone: '0901', channel: 'site', items: [] };
    const txt = staffOrderText(o, '2026-12-10', undefined, timelineHtml(buildTimeline(o, events.slice(0, 2)), escHtml));
    expect(txt).toContain('⏱ <b>Шаги заказа</b>\n📥 <b>14:02</b> поступил');
  });
});
