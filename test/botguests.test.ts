import { describe, expect, it } from 'vitest';
import { buildBotStats, type BotGuestRow } from '../src/lib/botguests';

const NOW = Date.parse('2026-12-12T08:00:00Z'); // 15:00 в Нячанге
const g = (id: number, first: string, extra: Partial<BotGuestRow> = {}): BotGuestRow => ({
  user_id: id, first_seen: first, last_seen: first, starts: 1, app_opens: 0, staff: 0, ...extra,
});

describe('buildBotStats', () => {
  const guests = [
    g(1, '2026-12-12T02:00:00Z', { app_opens: 2 }), // сегодня
    g(2, '2026-12-07T02:00:00Z'), // 6 дней назад — в 7 днях
    g(3, '2026-12-05T02:00:00Z'), // 7 дней назад — вне 7 дней
    g(4, '2026-11-01T02:00:00Z'), // давно
    g(5, '2026-12-12T03:00:00Z', { staff: 1 }), // сотрудник из группы
    g(6, '2026-12-12T03:00:00Z'), // сотрудник из TG_STAFF
  ];
  const visits = [
    { user_id: 1, day: '2026-12-12' },
    { user_id: 2, day: '2026-12-07' },
    { user_id: 3, day: '2026-12-05' },
    { user_id: 4, day: '2026-12-10' },
    { user_id: 5, day: '2026-12-12' },
  ];
  const s = buildBotStats({ guests, visits, orderedIds: [1, 4, 5, 99], staffIds: [6], nowMs: NOW, tz: 420 });

  it('не считает сотрудников', () => expect(s.total).toBe(4));
  it('новые гости по первому заходу', () => {
    expect(s.newToday).toBe(1);
    expect(s.new7).toBe(2);
    expect(s.new30).toBe(3);
  });
  it('заходили по дням визитов', () => {
    expect(s.active7).toBe(3); // 1, 2, 4
    expect(s.active30).toBe(4);
  });
  it('сделали заказ — только гости бота', () => {
    expect(s.ordered).toBe(2);
    expect(s.orderedShare).toBe(50);
    expect(s.onlyLooked).toBe(2);
    expect(s.openedMenu).toBe(1);
  });
  it('график за 30 дней', () => {
    expect(s.daily).toHaveLength(30);
    expect(s.daily.at(-1)).toEqual({ day: '2026-12-12', new: 1, active: 1 });
  });
});
