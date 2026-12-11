// Панель сотрудника, вкладка «Завершённые»: заказы, которые уже выданы гостям (подано, доставлено)
// или отменены. Хранятся все дни: стрелками листаем назад. Карточка полная — блюда, сумма, гость
// и шаги со временем, кнопок у неё нет. Сверху итог дня: сколько выдано, на какую сумму, сколько
// отменено и сколько в среднем ждали принятия и выдачи.

const done = { day: '', data: null, kind: 'all' };

const doneShift = (day, n) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const doneDayTitle = (day, today) => {
  const d = new Date(day + 'T00:00:00Z');
  const long = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'UTC' }).format(d);
  if (day === today) return `Сегодня, ${long}`;
  if (day === doneShift(today, -1)) return `Вчера, ${long}`;
  return long[0].toUpperCase() + long.slice(1);
};

async function doneLoad() {
  const want = done.day;
  try {
    const r = await api(`/api/staff/orders/done${want ? `?day=${want}` : ''}`);
    if (want !== done.day) return; // пока грузили, сотрудник перелистнул день
    done.data = r;
    done.day = r.day;
  } catch (err) {
    if (err.status === 401) return renderLogin('Смена закончилась, войдите снова.');
    const box = root.querySelector('#done');
    if (box && !done.data) box.innerHTML = '<p class="alert">Не удалось загрузить завершённые заказы. Обновите страницу.</p>';
  }
  doneRender();
}

function doneTab() {
  return '<div id="done"><p class="muted">Загружаем завершённые заказы…</p></div>';
}

const avg = (xs) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);

function doneRender() {
  const box = root.querySelector('#done');
  if (!box || !done.data || done.data.day !== done.day) return;
  const { orders: list, today, firstDay } = done.data;
  const served = list.filter((o) => o.status === 'completed');
  const cancelled = list.filter((o) => o.status === 'cancelled');
  const shown = done.kind === 'completed' ? served : done.kind === 'cancelled' ? cancelled : list;
  const react = avg(served.concat(cancelled).map(reactMinutes).filter((m) => m !== null));
  const total = avg(served.map((o) => totalOf(o.steps || [])).filter((m) => m !== null));
  const canBack = done.day > firstDay;
  const canFwd = done.day < today;
  box.innerHTML = `<div class="card done-head">
      <div class="done-nav">
        <button class="btn small ghost" data-dday="-1" ${canBack ? '' : 'disabled'} aria-label="Предыдущий день">‹</button>
        <b>${esc(doneDayTitle(done.day, today))}</b>
        <button class="btn small ghost" data-dday="1" ${canFwd ? '' : 'disabled'} aria-label="Следующий день">›</button>
      </div>
      <div class="done-sum">
        <span>✔️ Выдано: <b>${served.length}</b>${served.length ? ` · ${fmt(served.reduce((s, o) => s + o.total, 0))}` : ''}</span>
        <span>✖️ Отменено: <b>${cancelled.length}</b></span>
        ${react !== null ? `<span>⚡ Принимали в среднем за <b>${react} мин</b></span>` : ''}
        ${total !== null ? `<span>⏱ От поступления до выдачи в среднем <b>${plusText(total).slice(1)}</b></span>` : ''}
      </div>
      <div class="filters">
        <button class="chip" data-dk="all" aria-pressed="${done.kind === 'all'}">Все · ${list.length}</button>
        <button class="chip" data-dk="completed" aria-pressed="${done.kind === 'completed'}">Выданные · ${served.length}</button>
        <button class="chip" data-dk="cancelled" aria-pressed="${done.kind === 'cancelled'}">Отменённые · ${cancelled.length}</button>
      </div>
    </div>
    ${shown.length ? shown.map((o) => orderCard(o)).join('') : `<p class="muted">${list.length ? 'Таких заказов в этот день нет.' : 'В этот день завершённых заказов нет.'}</p>`}`;
}

root.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dday]');
  if (d) {
    done.day = doneShift(done.day, Number(d.dataset.dday));
    done.data = null;
    const box = root.querySelector('#done');
    if (box) box.innerHTML = '<p class="muted">Загружаем…</p>';
    window.scrollTo({ top: 0 });
    return doneLoad();
  }
  const k = e.target.closest('[data-dk]');
  if (k) { done.kind = k.dataset.dk; doneRender(); }
});
