-- «Принят»: когда сотрудник впервые отреагировал на заказ (кнопка «✋ Принять» или любое его действие).
-- Само время и имя — в order_events (kind = 'accepted'); колонка нужна, чтобы спрятать кнопку.
ALTER TABLE orders ADD COLUMN accepted_at TEXT;
-- Старые заказы, с которыми сотрудники уже работали, считаем принятыми, чтобы не появилась кнопка.
UPDATE orders SET accepted_at = COALESCE(
  (SELECT MIN(e.at) FROM order_events e WHERE e.order_id = orders.id AND e.actor LIKE 'staff:%'),
  CASE WHEN status <> 'new' THEN updated_at END
);
