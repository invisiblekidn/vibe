// Панель сотрудника, вкладка «Завершённые». Два раздела:
// «Заказы» — все выданные и отменённые заказы подряд, свежие сверху, компактными строками по дням;
//   нажатие на строку раскрывает полную карточку с шагами. Внизу «Показать ещё».
// «Статистика» — для владельца: выручка за день / неделю / месяц, скорость реакции и кухни,
//   популярные и редкие блюда, часы и дни недели, каналы и оплата, постоянные гости.

const done = { view: 'orders', kind: 'all', list: null, next: null, at: 0, busy: false, open: new Set(), days: 30, stats: {}, today: '', neverOpen: false };

const TYPE_SHORT = { pickup: 'С собой', visit: 'К визиту', delivery: 'Доставка', table: 'Стол' };
const PAY_NAME = { qr: 'QR-перевод', cash: 'Наличные', bill: 'По счёту стола' };
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const kfmt = (v) => (v >= 1e6 ? `${String(Math.round(v / 1e5) / 10).replace('.', ',')} млн` : v >= 1e3 ? `${Math.round(v / 1e3)} тыс` : String(v));
const nyLocal = (iso) => new Date(Date.parse(iso) + 7 * 3600_000);
const dayOf = (iso) => nyLocal(iso).toISOString().slice(0, 10);
const hmOf = (iso) => nyLocal(iso).toISOString().slice(11, 16);
function dayTitle(day, today) {
  const d = new Date(day + 'T00:00:00Z');
  const long = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'UTC' }).format(d);
  const y = new Date(today + 'T00:00:00Z');
  y.setUTCDate(y.getUTCDate() - 1);
  if (day === today) return `Сегодня, ${long}`;
  if (day === y.toISOString().slice(0, 10)) return `Вчера, ${long}`;
  return long[0].toUpperCase() + long.slice(1);
}
const plural = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c}`;

function doneTab() {
  return `<div id="done">
    <div class="seg" role="tablist">
      <button class="seg-b" data-dv="orders" aria-pressed="${done.view === 'orders'}">🧾 Заказы</button>
      <button class="seg-b" data-dv="stats" aria-pressed="${done.view === 'stats'}">📊 Статистика</button>
    </div>
    <div id="done-body"><p class="muted">Загружаем…</p></div>
  </div>`;
}

/** Вызывается при каждом показе вкладки (и при автообновлении панели). */
function doneMount() {
  if (done.view === 'orders') {
    if (done.list) doneOrdersRender();
    // Обновляем первую страницу раз в минуту, пока сотрудник не листал «ещё» и ничего не раскрыто.
    if (!done.list || (Date.now() - done.at > 60_000 && done.list.length <= 50 && !done.open.size)) doneOrdersLoad(true);
  } else {
    const s = done.stats[done.days];
    if (s) doneStatsRender();
    if (!s || Date.now() - s.at > 120_000) doneStatsLoad();
  }
}

async function doneOrdersLoad(reset) {
  if (done.busy) return;
  done.busy = true;
  const kind = done.kind;
  const q = new URLSearchParams();
  if (kind !== 'all') q.set('kind', kind);
  if (!reset && done.next) { q.set('before', done.next.before); q.set('beforeId', done.next.beforeId); }
  try {
    const r = await api(`/api/staff/orders/done?${q}`);
    if (kind !== done.kind) return;
    done.list = reset ? r.orders : done.list.concat(r.orders);
    done.next = r.next;
    done.today = r.today;
    if (reset) done.at = Date.now();
  } catch (err) {
    if (err.status === 401) return renderLogin('Смена закончилась, войдите снова.');
    const box = root.querySelector('#done-body');
    if (box && !done.list) box.innerHTML = '<p class="alert">Не удалось загрузить заказы. Обновите страницу.</p>';
    return;
  } finally {
    done.busy = false;
  }
  doneOrdersRender();
}

function doneRow(o) {
  const ok = o.status === 'completed';
  const react = reactMinutes(o);
  const total = ok ? totalOf(o.steps || []) : null;
  const n = o.items.reduce((s, i) => s + i.qty, 0);
  const who = o.type === 'table' ? esc(o.table || 'Стол') : esc(o.guestName || '');
  const isOpen = done.open.has(o.id);
  return `<div class="dr-wrap${isOpen ? ' open' : ''}">
    <button class="dr ${ok ? 'ok' : 'cx'}" data-dopen="${o.id}" aria-expanded="${isOpen}">
      <span class="dr-t">${hmOf(o.doneAt || o.createdAt)}</span>
      <span class="dr-m"><b>№ ${o.id}</b> · ${o.type === 'table' ? who : `${TYPE_SHORT[o.type] || esc(o.type)} · ${who}`}<br>
        <small class="muted">${plural(n, 'позиция', 'позиции', 'позиций')}${react !== null ? ` · ⚡ ${plusText(react).slice(1)}` : ''}${total !== null ? ` · ⏱ ${plusText(total).slice(1)}` : ''}${o.paymentMethod === 'cash' ? ' · 💵' : ''}</small></span>
      <span class="dr-s"><b>${fmt(o.total)}</b><small class="${ok ? 'okc' : 'cxc'}">${ok ? '✔️ ' + (o.type === 'delivery' ? 'доставлен' : o.type === 'table' ? 'подано' : 'выдан') : '✖️ отменён'}</small></span>
    </button>
    ${isOpen ? orderCard(o) : ''}
  </div>`;
}

function doneOrdersRender() {
  const box = root.querySelector('#done-body');
  if (!box || done.view !== 'orders' || !done.list) return;
  const days = [];
  for (const o of done.list) {
    const d = dayOf(o.doneAt || o.createdAt);
    if (!days.length || days[days.length - 1].day !== d) days.push({ day: d, list: [] });
    days[days.length - 1].list.push(o);
  }
  box.innerHTML = `<div class="filters">
      <button class="chip" data-dk="all" aria-pressed="${done.kind === 'all'}">Все</button>
      <button class="chip" data-dk="completed" aria-pressed="${done.kind === 'completed'}">✔️ Выданные</button>
      <button class="chip" data-dk="cancelled" aria-pressed="${done.kind === 'cancelled'}">✖️ Отменённые</button>
    </div>
    <p class="muted" style="margin:0;font-size:13.5px">⚡ — за сколько приняли, ⏱ — сколько прошло до выдачи. Нажмите на заказ, чтобы увидеть блюда, гостя и все шаги.</p>
    ${days.length ? '' : '<p class="muted">Завершённых заказов пока нет.</p>'}
    ${days.map((g) => {
      const served = g.list.filter((o) => o.status === 'completed');
      const cx = g.list.length - served.length;
      return `<section class="card dday">
        <div class="dday-h"><b>${esc(dayTitle(g.day, done.today))}</b><span class="muted">${plural(served.length, 'выдан', 'выдано', 'выдано')}${cx ? ` · ${cx} отм.` : ''}${served.length ? ` · <b>${fmt(served.reduce((s, o) => s + o.total, 0))}</b>` : ''}</span></div>
        ${g.list.map(doneRow).join('')}
      </section>`;
    }).join('')}
    ${done.next ? `<button class="btn ghost block" data-dmore ${done.busy ? 'disabled' : ''}>Показать ещё</button>` : done.list.length ? '<p class="muted" style="text-align:center;margin:0">Это все завершённые заказы.</p>' : ''}`;
}

// ---------- Статистика ----------

async function doneStatsLoad() {
  const days = done.days;
  try {
    const r = await api(`/api/staff/stats?days=${days}`);
    done.stats[days] = { at: Date.now(), data: r };
  } catch (err) {
    if (err.status === 401) return renderLogin('Смена закончилась, войдите снова.');
    const box = root.querySelector('#done-body');
    if (box && !done.stats[days]) box.innerHTML = '<p class="alert">Не удалось посчитать статистику. Обновите страницу.</p>';
    return;
  }
  if (days === done.days) doneStatsRender();
}

function delta(cur, prev, label) {
  if (!prev || !cur) return `<small class="muted">${label}: ${fmt(prev || 0)}</small>`;
  const p = Math.round(((cur - prev) / prev) * 100);
  return `<small class="${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}% <span class="muted">${label}: ${fmt(prev)}</span></small>`;
}
const minTxt = (m) => (m === null || m === undefined ? '—' : plusText(m).slice(1));

/** Вертикальные столбики одного цвета; подсказка при наведении или нажатии. */
function colChart(rows, { value, label, tip, every = 1, cls = '' }) {
  const max = Math.max(1, ...rows.map(value));
  return `<div class="cc ${cls}" style="--n:${rows.length}">
    ${rows.map((r, i) => `<div class="cc-c" title="${esc(tip(r))}" tabindex="0"><div class="cc-b" style="height:${(value(r) / max) * 100}%"></div><span class="cc-l">${i % every === 0 || i === rows.length - 1 ? esc(label(r)) : ''}</span></div>`).join('')}
  </div>`;
}
/** Горизонтальная полоса доли. */
const hbar = (v, max) => `<span class="hb"><i style="width:${max ? Math.max(2, (v / max) * 100) : 0}%"></i></span>`;

/** «Гости бота»: кто заходил в Telegram-бота (без сотрудников). Не зависит от выбранного периода. */
function botGuestsSection(b, dd) {
  return `<section class="card st-sec">
      <h3>🤖 Гости бота</h3>
      <div class="st-kpis">
        <div><b>${b.total}</b><span>всего заходили в бота</span></div>
        <div><b>${b.new7}</b><span>новых за 7 дней${b.newToday ? ` (сегодня ${b.newToday})` : ''}</span></div>
        <div><b>${b.new30}</b><span>новых за 30 дней</span></div>
        <div><b>${b.active7}</b><span>заходили за 7 дней</span></div>
        <div><b>${b.active30}</b><span>заходили за 30 дней</span></div>
        <div><b>${b.ordered}${b.total ? ` <small>(${b.orderedShare}%)</small>` : ''}</b><span>сделали заказ</span></div>
      </div>
      <h4>Новые гости по дням <small class="muted">последние 30 дней</small></h4>
      ${colChart(b.daily, { value: (d) => d.new, label: (d) => dd(d.day), tip: (d) => `${dd(d.day)}: новых ${d.new}, заходили ${d.active}`, every: 5, cls: 'short' })}
      <p class="muted st-note">Считаем всех, кто написал боту, нажал «Старт» или кнопку, или открыл меню из Telegram. Сотрудники из группы не входят. До 12.12 бот помнил только последний заход, поэтому дни заходов до этой даты неполные.</p>
    </section>`;
}

function doneStatsRender() {
  const box = root.querySelector('#done-body');
  const st = done.stats[done.days];
  if (!box || done.view !== 'stats' || !st) return;
  const s = st.data;
  const p = s.period;
  const periodName = { 1: 'сегодня', 7: 'за 7 дней', 30: 'за 30 дней', 90: 'за 90 дней', 0: 'за всё время' }[s.days];
  const dmax = Math.max(0, ...s.daily.map((d) => d.revenue));
  const best = s.daily.find((d) => d.revenue === dmax && dmax > 0);
  const hours = s.hours.filter((h) => h.hour >= 7 && h.hour <= 23);
  const peak = [...s.hours].sort((a, b) => b.orders - a.orders)[0];
  const wdBest = [...s.weekdays].sort((a, b) => b.revenue - a.revenue)[0];
  const topMax = Math.max(0, ...s.dishes.top.map((d) => d.qty));
  const typeMax = Math.max(0, ...s.byType.map((t) => t.revenue));
  const payMax = Math.max(0, ...s.byPayment.map((t) => t.revenue));
  const dd = (day) => { const [, m, d] = day.split('-'); return `${+d}.${m}`; };
  const neverByCat = s.dishes.never.reduce((m, d) => ((m[d.category] = m[d.category] || []).push(d.name), m), {});
  const slow = s.speed.slowest.filter((x) => x.minutes > 5);
  box.innerHTML = `
    <div class="st-tiles">
      <div class="card st-tile"><span>Сегодня</span><b>${fmt(s.revenue.today)}</b>${delta(s.revenue.today, s.revenue.yesterday, 'вчера')}</div>
      <div class="card st-tile"><span>7 дней</span><b>${fmt(s.revenue.week)}</b>${delta(s.revenue.week, s.revenue.prevWeek, 'неделя до')}</div>
      <div class="card st-tile"><span>Этот месяц</span><b>${fmt(s.revenue.month)}</b>${delta(s.revenue.month, s.revenue.prevMonth, 'прошлый')}</div>
    </div>
    <div class="filters">
      ${[[1, 'Сегодня'], [7, '7 дней'], [30, '30 дней'], [90, '90 дней'], [0, 'Всё время']].map(([d, t]) => `<button class="chip" data-ddays="${d}" aria-pressed="${done.days === d}">${t}</button>`).join('')}
    </div>

    <section class="card st-sec">
      <h3>Итог ${periodName}</h3>
      <div class="st-kpis">
        <div><b>${fmt(p.revenue)}</b><span>выручка</span></div>
        <div><b>${fmt(p.avgCheck)}</b><span>средний чек</span></div>
        <div><b>${p.served}</b><span>заказов выдано</span></div>
        <div><b>${p.cancelled}${p.orders ? ` <small>(${p.cancelRate}%)</small>` : ''}</b><span>отменено</span></div>
        <div><b>${p.dishesSold}</b><span>блюд и напитков продано</span></div>
        ${s.days !== 1 ? `<div><b>${fmt(p.perDay)}</b><span>в среднем в день</span></div>` : ''}
      </div>
      ${s.days !== 1 && s.daily.length > 1 ? `<h4>Выручка по дням${best ? ` <small class="muted">лучший день ${dd(best.day)}: ${fmt(best.revenue)}</small>` : ''}</h4>
        ${colChart(s.daily, { value: (d) => d.revenue, label: (d) => dd(d.day), tip: (d) => `${dd(d.day)}: ${fmt(d.revenue)}, ${plural(d.orders, 'заказ', 'заказа', 'заказов')}`, every: Math.ceil(s.daily.length / 6) })}` : ''}
    </section>

    <section class="card st-sec">
      <h3>⚡ Скорость работы</h3>
      <div class="st-kpis">
        <div><b>${minTxt(s.speed.reactAvg)}</b><span>в среднем до принятия заказа</span></div>
        <div><b>${s.speed.reactWithin5 === null ? '—' : s.speed.reactWithin5 + '%'}</b><span>заказов принято за 5 минут</span></div>
        <div><b>${minTxt(s.speed.kitchenAvg)}</b><span>кухня готовит в среднем</span></div>
        <div><b>${minTxt(s.speed.totalAvg)}</b><span>от поступления до выдачи</span></div>
      </div>
      ${slow.length ? `<h4>Дольше всего ждали принятия</h4>
        <ul class="st-list">${slow.map((x) => `<li><span>№ ${x.id} · ${TYPE_SHORT[x.type] || ''}</span><b class="${x.minutes > 15 ? 'cxc' : ''}">${minTxt(x.minutes)}</b></li>`).join('')}</ul>` : ''}
      <p class="muted st-note">Принятие — от поступления заказа до первого нажатия сотрудника («Принять», «Подтвердить оплату» или «На кухню»). Медиана: ${minTxt(s.speed.reactMedian)}.</p>
    </section>

    <section class="card st-sec">
      <h3>🍽 Популярные блюда</h3>
      ${s.dishes.top.length ? `<ol class="st-rank">${s.dishes.top.map((d) => `<li><span class="nm">${esc(d.name)}</span>${hbar(d.qty, topMax)}<b>${d.qty} шт</b><small class="muted">${kfmt(d.revenue)} ₫</small></li>`).join('')}</ol>` : '<p class="muted">Нет выданных заказов за этот период.</p>'}
      ${s.dishes.topRevenue.length ? `<h4>Больше всего денег приносят</h4>
        <ul class="st-list">${s.dishes.topRevenue.map((d) => `<li><span>${esc(d.name)}</span><b>${fmt(d.revenue)}</b></li>`).join('')}</ul>` : ''}
    </section>

    <section class="card st-sec">
      <h3>🐢 Заказывают редко</h3>
      ${s.dishes.rare.length ? `<ul class="st-list">${s.dishes.rare.map((d) => `<li><span>${esc(d.name)}</span><b>${d.qty} шт</b></li>`).join('')}</ul>` : '<p class="muted">Пока нечего показать.</p>'}
      <details class="st-never"${done.neverOpen ? ' open' : ''}><summary><b>Ни разу не заказали ${periodName}: ${s.dishes.never.length} из ${s.dishes.menuSize}</b></summary>
        ${Object.entries(neverByCat).map(([cat, names]) => `<p><b>${esc(cat)}:</b> ${names.map(esc).join(', ')}</p>`).join('') || '<p class="muted">Заказывали всё меню.</p>'}
      </details>
      <p class="muted st-note">Кандидаты, чтобы переснять фото, переписать описание, предложить официантам или убрать из меню.</p>
    </section>

    <section class="card st-sec">
      <h3>🕒 Когда заказывают</h3>
      ${p.served ? `<h4>По часам${peak && peak.orders ? ` <small class="muted">пик ${peak.hour}:00–${peak.hour + 1}:00</small>` : ''}</h4>
        ${colChart(hours, { value: (h) => h.orders, label: (h) => String(h.hour), tip: (h) => `${h.hour}:00–${h.hour + 1}:00: ${plural(h.orders, 'заказ', 'заказа', 'заказов')}`, every: 2, cls: 'short' })}
        ${s.days === 0 || s.days >= 7 ? `<h4>По дням недели${wdBest && wdBest.revenue ? ` <small class="muted">больше всего выручки: ${WD[wdBest.day]}</small>` : ''}</h4>
        ${colChart(s.weekdays, { value: (w) => w.revenue, label: (w) => WD[w.day], tip: (w) => `${WD[w.day]}: ${fmt(w.revenue)}, ${plural(w.orders, 'заказ', 'заказа', 'заказов')}`, cls: 'short' })}` : ''}` : '<p class="muted">Нет выданных заказов за этот период.</p>'}
    </section>

    <section class="card st-sec">
      <h3>📦 Как заказывают и платят</h3>
      <ul class="st-list st-share">${s.byType.map((t) => `<li><span>${t.key === 'table' ? 'За столом по QR' : TYPE_SHORT[t.key] || esc(t.key)}</span>${hbar(t.revenue, typeMax)}<b>${fmt(t.revenue)}</b><small class="muted">${plural(t.orders, 'заказ', 'заказа', 'заказов')}</small></li>`).join('')}</ul>
      <h4>Оплата</h4>
      <ul class="st-list st-share">${s.byPayment.map((t) => `<li><span>${PAY_NAME[t.key] || esc(t.key)}</span>${hbar(t.revenue, payMax)}<b>${fmt(t.revenue)}</b><small class="muted">${plural(t.orders, 'заказ', 'заказа', 'заказов')}</small></li>`).join('')}</ul>
    </section>

    <section class="card st-sec">
      <h3>👥 Гости</h3>
      <div class="st-kpis">
        <div><b>${s.guests.known}</b><span>разных гостей (по телефону или Telegram)</span></div>
        <div><b>${s.guests.repeat}${s.guests.known ? ` <small>(${s.guests.repeatShare}%)</small>` : ''}</b><span>заказали больше одного раза</span></div>
      </div>
      ${s.guests.top.length ? `<h4>Постоянные гости</h4><ul class="st-list">${s.guests.top.map((g) => `<li><span>${esc(g.name)}</span><b>${plural(g.orders, 'заказ', 'заказа', 'заказов')}</b><small class="muted">${fmt(g.revenue)}</small></li>`).join('')}</ul>` : ''}
      <p class="muted st-note">Гостей за столом по QR не считаем: телефон там не спрашиваем.</p>
    </section>
    ${s.bot ? botGuestsSection(s.bot, dd) : ''}
    <p class="muted st-note">Выручка — сумма выданных заказов (подано, доставлено, выдано); отменённые не входят. Заказ относится к дню, когда его выдали или отменили.</p>`;
}

// Раскрытый список «Ни разу не заказали» остаётся раскрытым при обновлении и смене периода.
root.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('.st-never')) done.neverOpen = e.target.open; }, true);

root.addEventListener('click', (e) => {
  const v = e.target.closest('[data-dv]');
  if (v) { done.view = v.dataset.dv; return render(); }
  const k = e.target.closest('[data-dk]');
  if (k) {
    done.kind = k.dataset.dk;
    done.list = null;
    done.next = null;
    done.open.clear();
    const box = root.querySelector('#done-body');
    if (box) box.innerHTML = '<p class="muted">Загружаем…</p>';
    done.busy = false;
    return doneOrdersLoad(true);
  }
  const o = e.target.closest('[data-dopen]');
  if (o) {
    const id = Number(o.dataset.dopen);
    if (done.open.has(id)) done.open.delete(id); else done.open.add(id);
    return doneOrdersRender();
  }
  const more = e.target.closest('[data-dmore]');
  if (more) { more.disabled = true; return doneOrdersLoad(false); }
  const d = e.target.closest('[data-ddays]');
  if (d) {
    done.days = Number(d.dataset.ddays);
    if (done.stats[done.days]) doneStatsRender();
    else root.querySelectorAll('[data-ddays]').forEach((b) => b.setAttribute('aria-pressed', String(b === d)));
    return doneStatsLoad();
  }
});
