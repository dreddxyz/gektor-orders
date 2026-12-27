import { stages, scenarios, snapshot, validate, filterItems, money } from './order.js';

const $ = id => document.getElementById(id);
const paths = {
  building: 'M3 21h18M5 21V4a1 1 0 0 1 1-1h9v18m0-13h4v13M9 7h2M9 11h2M9 15h2M9 21v-2h2v2',
  down: 'm6 9 6 6 6-6', arrow: 'M5 12h14m-6-6 6 6-6 6',
  copy: 'M9 9h11v12H9zM15 5V3H4v12h1',
  sliders: 'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm8 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  check: 'm5 12 4.5 4.5L19 7', close: 'M6 6l12 12M6 18 18 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.3',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  next: 'm9 6 6 6-6 6'
};
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
function icon(key) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('d', paths[key]);
  svg.append(line);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach(node => node.append(icon(node.dataset.icon)));

const products = ['pipe', 'pipe', 'elbow45', 'elbow87', 'tee', 'coupling', 'cap', 'pipe', 'valve', 'tee-reducer'];
const labels = { all: 'Все', matched: 'Подобраны', pending: 'На подборе', separate: 'Отдельно' };
const paymentLabels = { none: 'Не выставлен', unpaid: 'Не оплачен', paid: 'Оплачен' };
let order;
let view;
let filter = 'all';
let toastTimer;
function notify(msg) {
  clearTimeout(toastTimer);
  $('toast').textContent = msg;
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2500);
}
function details(entries) {
  return entries.flatMap(([label, value]) => [el('dt', '', label), el('dd', '', value)]);
}

function showLine(row) {
  const matched = row.status === 'matched';
  const list = el('dl');
  list.append(...details([
    ['Ваша заявка', row.clientName],
    ['Количество', row.quantity + ' ' + row.unit],
    ['Предложение поставщика', row.supplierName ?? labels[row.status]],
    ...(matched ? [
      ['Артикул', row.supplierSku],
      ['Расчёт', row.quantity + ' × ' + money(row.unitPriceKopecks) + ' = ' + money(row.lineTotalKopecks)],
      ['Отгрузка', row.shippingEta?.replace('-', '–') ?? 'Срок уточняется']
    ] : [])
  ]));
  $('item-title').textContent = 'Позиция №' + row.id;
  $('item-body').replaceChildren(list);
  if (!matched) $('item-body').append(el('p', '', row.status === 'separate'
    ? 'Эта позиция вынесена в отдельный подбор. В текущий счёт не входит.'
    : 'Цена и срок пока неизвестны. В сумму счёта эта позиция не входит.'));
  $('item').showModal();
}

// Keep dimensions and their units together when a long title wraps.
const productName = text => text.replace(/(\d) (мм|м)(?![а-я])/gu, '$1\u00a0$2');

function itemRow(row) {
  const matched = row.status === 'matched';
  const tr = el('tr', row.status);
  const title = el('td', 'requested');
  const open = el('button', 'item-link');
  open.setAttribute('aria-haspopup', 'dialog');
  const photo = el('img');
  photo.alt = '';
  photo.src = '/parts/' + products[row.id - 1] + '.svg';
  open.append(photo, el('span', '', productName(row.clientName)));
  title.append(open);
  const offer = el('td', 'offer');
  if (matched) {
    offer.append(el('span', '', productName(row.supplierName)), el('small', '', row.supplierSku));
  } else {
    const flag = el('span', 'flag', labels[row.status]);
    flag.prepend(icon('time'));
    offer.append(flag, el('small', '', view.key === 'received' ? 'Ждём предложение' : 'В счёт не входит'));
  }
  const qty = el('td', 'qty', row.quantity + ' ' + row.unit);
  const price = el('td', 'price', matched ? money(row.unitPriceKopecks) : '—');
  const line = el('td', 'line', matched ? money(row.lineTotalKopecks) : '—');
  const eta = el('td', 'eta');
  const shipping = row.shippingEta?.replace('-', '–').replace(' после оплаты', '');
  eta.append(el('span', '', shipping ?? (row.status === 'separate' ? 'Отдельно' : 'Уточняется')), icon('next'));
  tr.append(title, offer, qty, price, line, eta);
  tr.addEventListener('click', () => {
    if (!window.getSelection().toString()) { open.focus({ preventScroll: true }); showLine(row); }
  });
  open.addEventListener('click', e => { e.stopPropagation(); showLine(row); });
  return tr;
}

function renderRows() {
  const result = filterItems(view.items, filter, $('search').value);
  $('rows').replaceChildren(...result.map(itemRow));
  $('found').textContent = 'Показано позиций — ' + result.length + ' из ' + view.items.length;
  $('empty').hidden = result.length !== 0;
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.filter === filter);
  });
}

function renderFilters() {
  const available = ['all', 'matched', view.step === 3 ? 'separate' : 'pending'];
  $('filters').replaceChildren();
  for (const key of available) {
    const count = filterItems(view.items, key, '').length;
    if (!count) continue;
    const button = el('button', '', labels[key]);
    button.dataset.filter = key;
    button.append(el('span', '', count));
    button.onclick = () => { filter = key; renderRows(); };
    $('filters').append(button);
  }
  renderRows();
}
function renderSteps() {
  const steps = stages.map((label, index) => {
    const active = index === view.step;
    const done = index < view.step || (active && index === stages.length - 1);
    const li = el('li', done ? 'done' : active ? 'current' : '');
    if (active) li.setAttribute('aria-current', 'step');
    const dot = el('span', 'node');
    if (done) dot.append(icon('check'));
    li.append(dot, el('span', 'step-name', label));
    if (done) li.append(el('span', 'assist', 'Завершено'));
    return li;
  });
  $('steps').replaceChildren(...steps);
}
function renderBill() {
  const hasInvoice = view.total !== null;
  $('payment').textContent = paymentLabels[view.payment];
  $('payment').className = view.payment;
  $('total').textContent = hasInvoice ? money(view.total) : '—';
  $('invoice').hidden = !hasInvoice;
  $('no-invoice').hidden = hasInvoice;
  const count = view.count + ' из ' + view.items.length;
  $('bill-caption').textContent = {
    received: 'Рассчитаем стоимость, когда подберём товары.',
    matching: 'За ' + count + ' позиций. После подбора тройника сумма может измениться.',
    review: 'За ' + count + ' позиций. Согласуйте состав перед оплатой.',
    ready: 'За 9 согласованных позиций. Дополнительный подбор в счёт не входит.',
    paid: 'Оплачено 9 позиций. В PDF указан статус на дату выставления счёта.'
  }[view.key];
  $('sum-label').textContent = hasInvoice ? 'По всему счёту · ' + count + ' позиций' : 'Товары ещё не оценены';
  $('sum-value').textContent = $('total').textContent;
}
function choose(key) {
  view = snapshot(order, key);
  filter = 'all';
  $('search').value = '';
  $('status-title').textContent = view.title;
  $('status-message').textContent = view.message;
  $('pending-shortcut').hidden = key !== 'matching';
  $('approve').hidden = key !== 'review';
  renderSteps();
  renderBill();
  renderFilters();
  for (const button of $('scenarios').children) {
    button.setAttribute('aria-pressed', button.dataset.scenario === key);
  }
}

function init() {
  document.title = 'Заявка №' + order.number + ' · Гектор';
  $('number').textContent = '№' + order.number;
  const payer = order.payer;
  $('company').textContent = payer.name;
  $('payer-summary').textContent = payer.name + ' · ИНН ' + payer.inn;
  $('details').append(...details([['Организация', payer.name], ['ИНН', payer.inn],
    ['КПП', payer.kpp], ['Адрес', payer.address], ['Электронная почта', payer.email]]));
  $('payer-open').disabled = false;
  $('payer-open').onclick = $('more').onclick = () => $('payer').showModal();
  $('demo-open').onclick = () => $('demo').showModal();
  $('invoice').title = 'Учебный счёт №' + order.invoice.number + ' · PDF, 78 КБ. Не для оплаты';
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(order.number); notify('Номер заявки скопирован'); }
    catch {
      const range = document.createRange();
      range.selectNodeContents($('number'));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      notify('Номер выделен. Скопируйте его вручную.');
    }
  };
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.onclick = event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
        dialog.close();
    };
  });
  for (const [key, scenario] of Object.entries(scenarios)) {
    const button = el('button', '', scenario.label);
    button.dataset.scenario = key;
    button.append(icon('check'));
    button.onclick = () => { $('demo').close(); choose(key); };
    $('scenarios').append(button);
  }
  $('approve').onclick = () => {
    choose('ready');
    $('invoice').focus({ preventScroll: true });
    notify('Демо · Согласованы 9 позиций');
  };
  $('pending-shortcut').onclick = () => {
    filter = 'pending';
    $('search').value = '';
    renderRows();
    $('filters').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    $('products').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  $('reset').onclick = () => { filter = 'all'; $('search').value = ''; renderRows(); $('search').focus(); };
  $('search').oninput = renderRows;
  choose('matching');
  $('loading').hidden = true;
  $('app').hidden = false;
}

try {
  const response = await fetch('/materials/order.json');
  if (!response.ok) throw Error('Order unavailable');
  order = await response.json();
  validate(order);
  init();
} catch (error) {
  console.error(error);
  $('loading').textContent = 'Не удалось загрузить и проверить заявку. ';
  const retry = el('button', 'text-action', 'Попробовать снова');
  retry.onclick = () => location.reload();
  $('loading').append(retry);
}
