import { describe, expect, it } from 'vitest';
import { applyAction, CASH_MAX, guestStatus, type OrderState } from '../src/lib/status';
import { staffButtons, staffOrderText } from '../src/lib/telegram';
import { statusCardText } from '../src/lib/widget';

describe('наличные при получении', () => {
  const cash: OrderState = { status: 'new', payment_status: 'unpaid', payment_method: 'cash' };

  it('лимит 500 000 ₫', () => expect(CASH_MAX).toBe(500_000));

  it('гость не видит «ждём оплату», кухня готовит после «Готовить»', () => {
    expect(guestStatus(cash)).toBe('confirmed');
    const r = applyAction(cash, 'start_cooking');
    expect(r.ok && r.next.status).toBe('cooking');
    expect(applyAction(cash, 'report_payment')).toEqual({ ok: false, reason: 'NOT_QR' });
  });

  it('«Доставлен» = деньги получены; у QR оплата не меняется', () => {
    const r = applyAction({ ...cash, status: 'ready' }, 'complete');
    expect(r.ok && r.next).toEqual({ status: 'completed', payment_status: 'confirmed', payment_method: 'cash' });
    const q = applyAction({ status: 'ready', payment_status: 'confirmed', payment_method: 'qr' }, 'complete');
    expect(q.ok && q.next.payment_status).toBe('confirmed');
  });

  const o = {
    id: 19, type: 'delivery', slot: '2026-12-10 15:30', status: 'new', payment_status: 'unpaid', payment_method: 'cash', total: 188000,
    guest_name: 'Елена', guest_phone: '', channel: 'site', items: [{ name: 'Котлеты', qty: 1, options: [] }],
    delivery_fee: 0, delivery_address: 'Наполеон, этаж 11, кв. 23', delivery_lat: null, delivery_lng: null, delivery_km: null,
  };

  it('в группе сотрудников: «наличными курьеру», без «ждёт оплаты» и без «Деньги пришли»', () => {
    const txt = staffOrderText(o, '2026-12-10');
    expect(txt).toContain('<b>188 000 ₫</b> · 💵 наличными');
    expect(txt).toContain('Оплата: 💵 наличными курьеру при получении');
    expect(txt).not.toContain('ждёт оплаты');
    expect(staffButtons(o)[0].map((b) => b.text)).toEqual(['✋ Принять', '👩‍🍳 Готовить']);
    expect(staffButtons({ ...o, accepted_at: '2026-12-10T07:00:00Z' })[0].map((b) => b.text)).toEqual(['👩‍🍳 Готовить']);
    expect(staffButtons({ ...o, status: 'ready' })[0].map((b) => b.text)).toEqual(['✔️ Доставлен, 💵 деньги получены']);
    expect(staffOrderText({ ...o, status: 'completed', payment_status: 'confirmed' }, '2026-12-10')).toContain('Оплата: ✅ наличные получены');
  });

  it('карточка гостя в боте: напоминание про наличные', () => {
    const txt = statusCardText({ ...o, status: 'new' } as any, 'ru', '2026-12-10');
    expect(txt).toContain('💵 Оплата наличными курьеру');
    expect(txt).not.toContain('QR');
    expect(statusCardText({ ...o, status: 'completed', payment_status: 'confirmed' } as any, 'ru', '2026-12-10')).not.toContain('💵');
  });
});
