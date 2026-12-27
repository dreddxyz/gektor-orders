// The views are snapshots of one request. Payment is deliberately not a processing step.
export const stages = ['Получена', 'Подбор', 'Согласование', 'Обработана'];
export const scenarios = {
  received: { step: 0, label: 'Заявка получена', payment: 'none', title: 'Получили заявку',
    message: 'Проверяем список товаров. Затем подберём предложения поставщиков. От вас пока ничего не требуется.' },
  matching: { step: 1, label: 'Идёт подбор', payment: 'unpaid', title: 'Подбираем товары',
    message: 'Остался тройник DN160/110. Уточняем цену и срок отгрузки. Пока от вас ничего не требуется.' },
  review: { step: 2, label: 'Нужно согласование', payment: 'unpaid', title: 'Проверьте предложение',
    message: 'Предлагаем отгрузить 9 позиций. Тройник DN160/110 подберём отдельно. Проверьте товары и подтвердите состав.' },
  ready: { step: 3, label: 'Согласовано, ждём оплату', payment: 'unpaid', title: 'Состав согласован',
    message: 'В заказе 9 позиций. Тройник подберём отдельно. Следующий шаг — оплата счёта. В демо платить не нужно.' },
  paid: { step: 3, label: 'Оплата получена', payment: 'paid', title: 'Готовим к отгрузке',
    message: 'Получили оплату за 9 позиций. Сроки отгрузки указаны в списке. Тройник подберём отдельно.' }
};

const formatter = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2
});
export const money = kopecks => formatter.format(kopecks / 100);

export function validate(order) {
  const { items, processedCount, totalCount, totalKopecks, currency } = order;
  if (currency !== 'RUB' || items.length !== totalCount ||
      new Set(items.map(item => item.id)).size !== totalCount) throw Error('Некорректный состав заявки');
  let sum = 0, count = 0;
  for (const row of items) {
    if (!row.clientName || !row.unit || !Number.isSafeInteger(row.quantity) || row.quantity <= 0)
      throw Error('Некорректная позиция');
    if (row.status === 'pending') {
      if (row.lineTotalKopecks !== null || row.unitPriceKopecks !== null || row.supplierName !== null)
        throw Error('Необработанная позиция уже оценена');
      continue;
    }
    if (row.status !== 'matched' || !row.supplierName || !Number.isSafeInteger(row.unitPriceKopecks) ||
        row.unitPriceKopecks < 0 || !Number.isSafeInteger(row.lineTotalKopecks) ||
        row.unitPriceKopecks * row.quantity !== row.lineTotalKopecks) throw Error('Проверьте цены и количество');
    sum += row.lineTotalKopecks;
    count++;
  }
  if (sum !== totalKopecks || count !== processedCount || !Number.isSafeInteger(sum))
    throw Error('Итог не совпадает с заявкой');
}

export function snapshot(order, key) {
  if (!Object.hasOwn(scenarios, key)) throw Error('Нет такого сценария');
  const scenario = scenarios[key];
  const items = order.items.map(row => {
    if (key === 'received') return { ...row, status: 'pending', supplierName: null, supplierSku: null,
      unitPriceKopecks: null, lineTotalKopecks: null, shippingEta: null };
    if (scenario.step === 3 && row.status === 'pending') return { ...row, status: 'separate' };
    return row;
  });
  const matched = items.filter(row => row.status === 'matched');
  return { ...scenario, key, items, count: matched.length,
    payment: key === 'matching' ? order.paymentStatus : scenario.payment,
    total: matched.length ? matched.reduce((sum, item) => sum + item.lineTotalKopecks, 0) : null };
}

const normalize = str => str.toLowerCase().replaceAll('ё', 'е').replace(/[^а-яa-z0-9]/g, '');
export function filterItems(items, tab, query) {
  const terms = query.split(/\s+/).map(normalize).filter(Boolean);
  return items.filter(row => {
    if (tab !== 'all' && tab !== row.status) return false;
    const text = normalize([row.clientName, row.supplierName, row.supplierSku].join(' '));
    return terms.every(term => text.includes(term));
  });
}
