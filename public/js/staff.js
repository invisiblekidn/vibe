// Панель сотрудника: вход, список заказов с сайта, подтверждение оплаты и статусы кухни.
const root = $('#root');
let me = null;
let orders = [];
let today = '';
let filter = 'active';
let timer = null;
let tables = [];
let publicUrl = '';

const PAY = {
  unpaid: ['mute', 'Не оплачен'],
  reported: ['warn', 'Гость сообщил об оплате · проверьте поступление'],
  confirmed: ['ok', 'Оплата подтверждена'],
  refunded: ['bad', 'Возврат'],
};
const KITCHEN = { new: 'Новый', cooking: 'Готовится', ready: 'Готов', completed: 'Выдан', cancelled: 'Отменён' };
const ACTION_LABEL = {
  accept: '✋ Принять',
  confirm_payment: 'Деньги пришли — подтвердить оплату',
  start_cooking: 'Начать готовить',
  mark_ready: '🍽 Готово, на выдачу',
  complete: 'Выдан гостю',
  cancel: 'Отменить',
};
const ERR = {
  BILL_MERGED: 'Этот счёт уже вошёл в общий счёт стола.',
  BILL_CLOSED: 'Счёт уже закрыт.',
  BILL_PAYMENT_PENDING: 'Гость уже оплачивает свой счёт по QR, объединить нельзя.',
  NOTHING_TO_MERGE: 'За столом нет других открытых счетов.',
  PAYMENT_NOT_CONFIRMED: 'Сначала подтвердите оплату: кухня готовит только оплаченные заказы.',
  CHANGED_MEANWHILE: 'Заказ только что изменил другой сотрудник. Список обновлён.',
  ORDER_CLOSED: 'Заказ уже закрыт.',
};

// Заказ со стола: «Принять» (кухня готовит сразу), «Готово», «Подано». Оплата — по счёту стола.
const TABLE_ACTION_LABEL = { start_cooking: 'Принять', mark_ready: '🍽 Отдать официанту', complete: 'Подано', cancel: 'Отменить' };
const TABLE_KITCHEN = { new: 'Ждёт, примите', cooking: 'Готовится', ready: 'Готово, отнести', completed: 'Подано', cancelled: 'Отменён' };
// Доставка: «Готово» = отдали курьеру (гость видит «Курьер в пути»), «Выдан» = доставлен.
const DELIVERY_ACTION_LABEL = { ...ACTION_LABEL, mark_ready: '🛵 Отдать курьеру', complete: '✔️ Доставлен' };
const DELIVERY_KITCHEN = { ...KITCHEN, ready: 'У курьера, в пути', completed: 'Доставлен' };
const actionLabel = (o, a) => {
  // Наличные при получении: «Доставлен / Выдан» сразу отмечает, что деньги получены.
  if (a === 'complete' && o.paymentMethod === 'cash' && o.paymentStatus === 'unpaid') return o.type === 'delivery' ? '✔️ Доставлен, 💵 деньги получены' : '✔️ Выдан, 💵 деньги получены';
  if (a === 'mark_ready' && o.type === 'visit') return '🍽 Отдать официанту';
  return o.type === 'table' ? TABLE_ACTION_LABEL[a] : o.type === 'delivery' ? DELIVERY_ACTION_LABEL[a] : ACTION_LABEL[a];
};
/** Пометка оплаты на карточке заказа. */
function payPill(o) {
  if (o.type === 'table') return ['mute', 'Оплата по счёту стола'];
  if (o.paymentMethod === 'cash') {
    if (o.paymentStatus === 'confirmed') return ['ok', '💵 Наличные получены'];
    return ['warn', o.type === 'delivery' ? '💵 Наличными курьеру при получении' : '💵 Наличными при получении'];
  }
  return PAY[o.paymentStatus];
}
const kitchenLabel = (o) => (o.type === 'table' ? TABLE_KITCHEN : o.type === 'delivery' ? DELIVERY_KITCHEN : KITCHEN)[o.status];
const kmStr = (km) => String(km).replace('.', ',');

/** Блок для курьера: «Наполеон, этаж, квартира» и цена доставки (у старых заказов ещё карта, км и фото). */
function deliveryBlock(o) {
  if (o.type !== 'delivery') return '';
  return `<div class="dlv-box">
    <div>${o.deliveryMap ? '🛵' : '🏢'} <b>${o.deliveryAddress ? esc(o.deliveryAddress) : '<i>Адрес не написан, только точка на карте</i>'}</b></div>
    <div class="muted" style="font-size:14px">${o.deliveryKm != null ? `${kmStr(o.deliveryKm)} км · ` : ''}доставка ${o.deliveryFee ? fmt(o.deliveryFee) : 'бесплатно'}</div>
    ${o.deliveryMap ? `<a class="btn small ghost" href="${esc(o.deliveryMap)}" target="_blank" rel="noopener">📍 Открыть точку на карте</a>` : ''}
    ${o.deliveryPhotoAt ? `<a href="/api/staff/orders/${o.id}/photo?v=${encodeURIComponent(o.deliveryPhotoAt)}" target="_blank" rel="noopener" class="dlv-photo-row"><img src="/api/staff/orders/${o.id}/photo?v=${encodeURIComponent(o.deliveryPhotoAt)}" alt="Фото места" loading="lazy"><span>📷 Фото места от гостя<br><small class="muted">нажмите, чтобы открыть</small></span></a>` : ''}
  </div>`;
}

function actionsFor(o) {
  if (o.status === 'completed' || o.status === 'cancelled') return [];
  const a = [];
  if (o.type !== 'table' && !o.acceptedAt && o.status === 'new') a.push('accept');
  if (o.paymentMethod === 'qr' && o.paymentStatus !== 'confirmed') a.push('confirm_payment');
  if (o.status === 'new' && (o.paymentMethod !== 'qr' || o.paymentStatus === 'confirmed')) a.push('start_cooking');
  if (o.status === 'cooking') a.push('mark_ready');
  if (o.status === 'ready') a.push('complete');
  a.push('cancel');
  return a;
}

/** Шаги заказа со временем (Нячанг) и кто нажал. Те же, что в группе сотрудников. */
const plusText = (m) => (m < 60 ? `+${m} мин` : `+${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, '0')} мин`);
/** Минут от поступления до выдачи (null, пока не выдан). */
function totalOf(steps) {
  const a = steps.find((s) => s.kind === 'created');
  const b = steps.find((s) => s.kind === 'completed');
  return a && b ? Math.max(0, Math.round((Date.parse(b.at) - Date.parse(a.at)) / 60000)) : null;
}
/** Время реакции: минут от поступления до первого действия сотрудника (принял, подтвердил оплату, на кухню…). */
function reactMinutes(o) {
  const steps = o.steps || [];
  const a = steps.find((s) => s.kind === 'created');
  const b = steps.find((s) => s.kind === 'accepted') || steps.find((s) => s.who && s.kind !== 'created');
  return a && b ? Math.max(0, Math.round((Date.parse(b.at) - Date.parse(a.at)) / 60000)) : null;
}
function stepsBlock(o) {
  const steps = o.steps || [];
  if (!steps.length) return '';
  const total = totalOf(steps);
  const react = reactMinutes(o);
  const waiting = react === null && !['completed', 'cancelled'].includes(o.status) && steps[0].kind === 'created' ? minutesSince(steps[0].at) : null;
  return `<div class="steps">
    <div class="steps-h">⏱ Шаги заказа${react !== null ? ` <span class="st-react">⚡ принят за ${plusText(react).slice(1)}</span>` : waiting !== null ? ` <span class="st-react wait">ждёт реакции ${plusText(waiting).slice(1)}</span>` : ''}</div>
    <ol>${steps.map((s) => `<li><span class="st-i">${s.icon}</span><b class="st-t">${esc(s.time)}</b><span class="st-l">${esc(s.label)}${s.who ? ` · <span class="st-w">${esc(s.who)}</span>` : ''}</span>${s.plus !== null ? `<span class="st-p">${plusText(s.plus)}</span>` : ''}</li>`).join('')}</ol>
    ${total !== null ? `<div class="st-tot">Всего от поступления до выдачи: <b>${plusText(total).slice(1)}</b></div>` : ''}
  </div>`;
}

function minutesSince(isoStr) {
  return isoStr ? Math.floor((Date.now() - Date.parse(isoStr)) / 60000) : 0;
}

function renderLogin(msg = '') {
  $('#who').textContent = '';
  root.innerHTML = `<form class="card login" id="login">
    <h2>Вход для сотрудников</h2>
    <div class="field"><label for="l-name">Ваше имя</label><input id="l-name" autocomplete="username" required maxlength="40"></div>
    <div class="field"><label for="l-pin">PIN</label><input id="l-pin" type="password" inputmode="numeric" autocomplete="current-password" required></div>
    ${msg ? `<p class="alert" style="margin:0">${esc(msg)}</p>` : ''}
    <button class="btn block">Войти</button>
  </form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/staff/login', { method: 'POST', body: { name: $('#l-name').value, pin: $('#l-pin').value } });
      me = r.name;
      start();
    } catch (err) {
      renderLogin(err.code === 'WRONG_PIN' ? 'Неверный PIN.' : 'Не удалось войти.');
    }
  };
}

function render(flash = '') {
  $('#who').innerHTML = `${esc(me)} · <button class="btn small ghost" id="logout" type="button">Выйти</button>`;
  $('#logout').onclick = async () => { await api('/api/staff/logout', { method: 'POST' }).catch(() => {}); clearTimeout(timer); me = null; renderLogin(); };
  const isActive = (o) => !['completed', 'cancelled'].includes(o.status);
  const list = orders.filter((o) =>
    filter === 'active' ? isActive(o) : filter === 'check' ? o.paymentStatus === 'reported' && isActive(o) && o.type !== 'table' : filter === 'kitchen' ? o.status === 'cooking' : true,
  );
  // «Все»: сначала заказы в работе (по времени), ниже завершённые за сегодня — свежие сверху.
  if (filter === 'all') {
    const fin = (o) => (o.steps || []).find((s) => s.kind === 'completed' || s.kind === 'cancelled')?.at || o.createdAt;
    list.sort((a, b) => (isActive(a) === isActive(b) ? (isActive(a) ? 0 : fin(b).localeCompare(fin(a))) : isActive(a) ? -1 : 1));
  }
  const nDelivery = orders.filter((o) => o.type === 'delivery' && isActive(o)).length;
  const nCheck = orders.filter((o) => o.paymentStatus === 'reported' && isActive(o) && o.type !== 'table').length;
  const nCalls = tables.reduce((s, t) => s + t.calls.length, 0);
  const nBillCheck = tables.reduce((s, t) => s + t.bills.filter((b) => b.paymentStatus === 'reported').length, 0);
  root.innerHTML = `<div class="staff">
    <div class="filters">
      <button class="chip" data-f="active" aria-pressed="${filter === 'active'}">Активные · ${orders.filter(isActive).length}</button>
      <button class="chip" data-f="tables" aria-pressed="${filter === 'tables'}">Столы${nCalls + nBillCheck ? ` · 🔔 ${nCalls + nBillCheck}` : ''}</button>
      <button class="chip" data-f="kitchen" aria-pressed="${filter === 'kitchen'}">Кухня · ${orders.filter((o) => o.status === 'cooking').length}</button>
      <button class="chip" data-f="check" aria-pressed="${filter === 'check'}">Проверить оплату · ${nCheck}</button>
      <button class="chip" data-f="all" aria-pressed="${filter === 'all'}">Все · ${orders.length}</button>
      <button class="chip" data-f="done" aria-pressed="${filter === 'done'}">Завершённые</button>
      <button class="chip" data-f="bot" aria-pressed="${filter === 'bot'}">Бот</button>
      <button class="chip" data-f="delivery" aria-pressed="${filter === 'delivery'}">Доставка${nDelivery ? ` · ${nDelivery}` : ''}</button>
      <button class="chip" data-f="stop" aria-pressed="${filter === 'stop'}">Стоп-лист</button>
    </div>
    ${flash ? `<p class="alert warn" style="margin:0">${esc(flash)}</p>` : ''}
    ${filter === 'done' ? doneTab() : filter === 'bot' ? botTab() : filter === 'stop' ? stopTab() : filter === 'delivery' ? deliveryTab(orders.filter((o) => o.type === 'delivery' && isActive(o))) : filter === 'tables' ? renderTables() : `
    ${list.length ? '' : '<p class="muted">Заказов нет.</p>'}
    ${list.map((o) => orderCard(o)).join('')}`}
  </div>`;
  if (filter === 'bot') {
    if (bot.data && botDirty()) botRender();
    else botLoad();
  }
  if (filter === 'stop') {
    if (stop.data) stopRender();
    stopLoad();
  }
  if (filter === 'delivery') deliveryMount();
  if (filter === 'done') {
    if (done.data && done.data.day === done.day) doneRender();
    if (!done.data || done.day === done.data.today) doneLoad();
  }
}

function orderCard(o, compact = false) {
  const isTable = o.type === 'table';
  const [pc, pt] = payPill(o);
  const waited = o.paymentStatus === 'reported' ? minutesSince(o.paymentReportedAt) : 0;
  const kitchenOnly = filter === 'kitchen';
  const closed = o.status === 'completed' || o.status === 'cancelled';
  return `<article class="card ord${closed ? ` closed ${o.status}` : (!isTable && o.paymentStatus === 'reported') || (isTable && o.status === 'new') ? ' attn' : ''}">
    <div class="top"><span class="no">№ ${o.id}</span><span>${isTable ? `<b>${esc(o.table || 'Стол')}</b> · ${closed ? `заказ в ${esc(o.steps?.[0]?.time || '')}` : `${minutesSince(o.createdAt)} мин назад`}` : `${typeLabel(o.type)} · <b>${esc(slotLabel(o.slot, today || o.slot.slice(0, 10)))}</b>`}</span></div>
    ${compact ? '' : `<div style="display:flex;gap:6px;flex-wrap:wrap"><span class="pill ${pc}">${pt}</span><span class="pill ${o.status === 'completed' ? 'ok' : o.status === 'cancelled' ? 'bad' : isTable && o.status === 'new' ? 'warn' : 'mute'}">${o.status === 'completed' ? '✔️ ' : o.status === 'cancelled' ? '✖️ ' : ''}${kitchenLabel(o)}</span><span class="pill mute">${o.channel === 'site' ? 'Сайт' : o.channel === 'telegram' ? 'Telegram' : o.channel === 'table' ? 'QR на столе' : esc(o.channel)}</span>${o.source === 'chat' ? '<span class="pill mute">⚡ из чата бота</span>' : ''}</div>`}
    ${!closed && !isTable && o.paymentStatus === 'reported' ? `<p class="hint" style="margin:0">Гость нажал «Я оплатил» ${waited} мин назад. Подтверждайте, только когда увидите <b>${fmt(o.total)}</b> в банке (в комментарии должен быть № ${o.id}).${waited >= 30 ? ' <b>Прошло 30 минут: свяжитесь с гостем.</b>' : ''}</p>` : ''}
    ${kitchenOnly ? '' : deliveryBlock(o)}
    <ul>${o.items.map((i) => `<li>${i.qty} × ${esc(i.name)}${i.options.length ? ` <span class="muted">(${esc(i.options.join(', '))})</span>` : ''}</li>`).join('')}</ul>
    ${kitchenOnly || compact ? '' : `<div class="line tot" style="margin:0"><span>${o.paymentMethod === 'cash' && o.paymentStatus === 'unpaid' ? '💵 Взять наличными' : 'Сумма'}</span><span>${fmt(o.total)}</span></div>`}
    ${isTable ? (o.comment ? `<div class="muted" style="font-size:14px">«${esc(o.comment)}»</div>` : '') : `<div class="muted" style="font-size:14px">${esc(o.guestName)} · ${o.guestPhone ? `<a href="tel:${esc(o.guestPhone)}">${esc(o.guestPhone)}</a>` : `<i>без телефона${o.inTelegram ? ', пишите в чате бота' : ', гость не в Telegram'}</i>`}${o.comment ? `<br>«${esc(o.comment)}»` : ''}</div>`}
    ${stepsBlock(o)}
    <div class="acts">${actionsFor(o).filter((a) => !kitchenOnly || a === 'mark_ready').map((a) => `<button class="btn small${a === 'cancel' ? ' ghost' : ''}" data-id="${o.id}" data-a="${a}">${actionLabel(o, a)}</button>`).join('')}</div>
  </article>`;
}

// Столы: вызовы, счета каждого телефона, оплата и «Весь стол».
function renderTables() {
  const busy = tables.filter((t) => t.bills.length || t.calls.length);
  const free = tables.filter((t) => !t.bills.length && !t.calls.length);
  const byId = new Map(orders.map((o) => [o.id, o]));
  return `${busy.length ? '' : '<p class="muted">Сейчас за столами никто не заказывал.</p>'}
    ${busy.map((t) => {
      const calls = t.calls.map((c) => `<div class="hint" style="margin:0;display:flex;justify-content:space-between;gap:8px;align-items:center">
          <span>${c.kind === 'waiter' ? '🔔 Зовут официанта' : `🧾 Просят счёт №${c.bill_id}`} · ${minutesSince(c.created_at)} мин</span>
          <button class="btn small" data-call="${c.id}">${c.kind === 'waiter' ? 'Иду' : 'Несу счёт'}</button></div>`).join('');
      const bills = t.bills.map((b) => `<div class="card" style="padding:10px 12px;display:grid;gap:8px;background:var(--v-bg)">
          <div class="top" style="display:flex;justify-content:space-between;gap:8px"><b>Счёт №${b.id}${b.requested ? ' · попросили счёт' : ''}</b><b>${fmt(b.total)}</b></div>
          ${b.paymentStatus === 'reported' ? `<p class="hint" style="margin:0">⚠️ Гость нажал «Я оплатил» ${minutesSince(b.paymentReportedAt)} мин назад. Подтверждайте, только когда увидите <b>${fmt(b.total)}</b> в банке.</p>` : ''}
          ${b.orders.map((o) => (byId.get(o.number) ? orderCard(byId.get(o.number), true) : `<div class="muted">№ ${o.number}: ${o.items.map((i) => `${i.qty} × ${esc(i.name)}`).join(', ')}</div>`)).join('')}
          <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn small" data-bill="${b.id}" data-ba="paid_qr">Деньги пришли (QR)</button>
            <button class="btn small" data-bill="${b.id}" data-ba="paid_cash">Оплачено наличными</button>
            ${t.bills.length > 1 && b.paymentStatus === 'unpaid' ? `<button class="btn small ghost" data-bill="${b.id}" data-ba="merge_all">Весь стол в этот счёт</button>` : ''}
          </div></div>`).join('');
      return `<article class="card ord${t.calls.length ? ' attn' : ''}">
        <div class="top"><span class="no">${esc(t.title)}</span><span class="muted">${t.bills.length ? `счетов: ${t.bills.length}` : ''}</span></div>
        ${calls}${bills}
      </article>`;
    }).join('')}
    ${free.length ? `<p class="muted" style="margin:0">Свободны: ${free.map((t) => esc(t.id)).join(', ')}</p>` : ''}
    <details class="card" style="padding:12px 14px"><summary><b>Ссылки для QR на столах</b></summary>
      <ul style="font-size:14px">${tables.map((t) => `<li>${esc(t.title)}: <a href="${esc(publicUrl)}/t/${esc(t.code)}" target="_blank">${esc(publicUrl)}/t/${esc(t.code)}</a></li>`).join('')}</ul>
    </details>`;
}

root.addEventListener('click', async (e) => {
  const f = e.target.closest('[data-f]');
  if (f) { filter = f.dataset.f; return render(); }
  const call = e.target.closest('[data-call]');
  if (call) {
    call.disabled = true;
    await api(`/api/staff/calls/${call.dataset.call}/done`, { method: 'POST' }).catch(() => {});
    return load();
  }
  const bb = e.target.closest('[data-bill]');
  if (bb) {
    const ba = bb.dataset.ba;
    // Оплату и объединение подтверждаем вторым нажатием, без системного окна.
    if (!bb.dataset.sure) { bb.dataset.sure = '1'; bb.textContent = 'Точно? Нажмите ещё раз'; bb.classList.add('danger'); bb.classList.remove('ghost'); return; }
    bb.disabled = true;
    try {
      await api(`/api/staff/bills/${bb.dataset.bill}/action`, { method: 'POST', body: { action: ba } });
      await load();
    } catch (err) {
      if (err.status === 401) return renderLogin('Смена закончилась, войдите снова.');
      await load(ERR[err.code] || 'Не получилось. Обновите список.');
    }
    return;
  }
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const action = b.dataset.a;
  if (action === 'cancel' && !confirmCancel(b)) return;
  b.disabled = true;
  try {
    await api(`/api/staff/orders/${b.dataset.id}/action`, { method: 'POST', body: { action } });
    await load();
  } catch (err) {
    if (err.status === 401) return renderLogin('Смена закончилась, войдите снова.');
    await load(ERR[err.code] || 'Не получилось. Обновите список.');
  }
});

// Отмена в два нажатия, без системного окна.
function confirmCancel(b) {
  if (b.dataset.sure) return true;
  b.dataset.sure = '1';
  b.textContent = 'Точно отменить?';
  b.classList.add('danger');
  b.classList.remove('ghost');
  return false;
}

async function load(flash = '') {
  try {
    const [r, t] = await Promise.all([api('/api/staff/orders'), api('/api/staff/tables')]);
    orders = r.orders;
    today = r.today;
    tables = t.tables;
    publicUrl = t.publicUrl;
    render(flash);
  } catch (err) {
    if (err.status === 401) { clearTimeout(timer); return renderLogin(); }
  }
}

function start() {
  load();
  clearTimeout(timer);
  const tick = () => { timer = setTimeout(async () => { if (!document.querySelector('[data-sure]') && filter !== 'bot' && filter !== 'stop' && !(filter === 'delivery' && dset.dirty)) await load(); tick(); }, 15000); };
  tick();
}

(async () => {
  try { me = (await api('/api/staff/me')).name; start(); } catch { renderLogin(); }
})();
