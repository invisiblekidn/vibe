import { describe, expect, it } from 'vitest';
import { buildStats, type StatEvent, type StatItem, type StatOrder } from '../src/lib/stats';

const NOW = Date.parse('2026-12-11T12:00:00Z'); // 19:00 в Нячанге
const o = (id: number, done: string, extra: Partial<StatOrder> = {}): StatOrder => ({
  id, type: 'pickup', status: 'completed', payment_method: 'qr', total: 100_000, guest_name: 'Гость', guest_phone: '+84 900 000 00' + id,
  tg_user_id: null, table_id: null, created_at: done, done_at: done, ...extra,
});

describe('buildStats', () => {
  const orders = [
    o(1, '2026-12-11T05:00:00Z', { guest_phone: '+84 905 111 222' }),
    o(2, '2026-12-11T06:00:00Z', { guest_phone: '0905111222', total: 300_000 }),
    o(3, '2026-12-11T07:00:00Z', { status: 'cancelled' }),
    o(4, '2026-12-10T05:00:00Z', { type: 'table', payment_method: 'bill', guest_phone: '' }),
    o(5, '2026-11-20T05:00:00Z'),
  ];
  const items: StatItem[] = [
    { order_id: 1, dish_id: 'a', name: 'A', qty: 2, line_total: 100_000 },
    { order_id: 2, dish_id: 'a', name: 'A', qty: 1, line_total: 50_000 },
    { order_id: 2, dish_id: 'b', name: 'B', qty: 1, line_total: 250_000 },
  ];
  const events: StatEvent[] = [
    { order_id: 1, at: '2026-12-11T04:30:00Z', actor: 'guest', kind: 'created' },
    { order_id: 1, at: '2026-12-11T04:34:00Z', actor: 'staff:Анна', kind: 'accepted' },
    { order_id: 1, at: '2026-12-11T05:00:00Z', actor: 'staff:Анна', kind: 'completed' },
  ];
  const dishes = [{ id: 'a', name: 'A', category: 'X' }, { id: 'b', name: 'B', category: 'X' }, { id: 'c', name: 'C', category: 'Y' }];
  const s = buildStats({ orders, items, events, dishes, nowMs: NOW, tz: 420, days: 7 });

  it('выручка без отменённых, по дням Нячанга', () => {
    expect(s.revenue.today).toBe(400_000);
    expect(s.revenue.yesterday).toBe(100_000);
    expect(s.period.revenue).toBe(500_000);
    expect(s.period.cancelled).toBe(1);
    expect(s.daily).toHaveLength(7);
    expect(s.daily.at(-1)).toMatchObject({ day: '2026-12-11', revenue: 400_000, orders: 2 });
  });
  it('скорость принятия', () => {
    expect(s.speed.reactAvg).toBe(4);
    expect(s.speed.totalAvg).toBe(30);
  });
  it('блюда: популярные и ни разу не заказанные', () => {
    expect(s.dishes.top[0]).toMatchObject({ id: 'a', qty: 3 });
    expect(s.dishes.never.map((d) => d.id)).toEqual(['c']);
  });
  it('постоянный гость узнаётся по телефону в разной записи', () => {
    expect(s.guests.repeat).toBe(1);
    expect(s.guests.top[0].orders).toBe(2);
  });
});
