import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, snapshot, filterItems, money } from '../public/order.js';
const order = JSON.parse(readFileSync(new URL('../public/materials/order.json', import.meta.url)));
test('nine supplier offers, one unknown price, exact amount in kopecks', () => {
  validate(order);
  const state = snapshot(order, 'matching');
  assert.equal(state.count, 9);
  assert.equal(state.total, 13178600);
  assert.equal(state.payment, 'unpaid');
  assert.equal(money(state.total).replace(/\s/g, ''), '131786₽');
  assert.deepEqual(filterItems(state.items, 'pending', '').map(i => i.id), [10]);
  assert.equal(state.items[9].lineTotalKopecks, null);
});
test('reject invalid quantities, duplicates, partial prices and inconsistent totals', () => {
  for (const mutate of [o => o.items[1].id = 1, o => o.items[2].quantity = 0, o => o.items[0].unitPriceKopecks++,
    o => o.items[9].lineTotalKopecks = 0, o => o.totalKopecks++, o => o.processedCount--]) {
    const bad = structuredClone(order);
    mutate(bad);
    assert.throws(() => validate(bad));
  }
});
test('the initial stage cannot show prices or supplier data', () => {
  const {items, count, total, payment} = snapshot(order, 'received');
  assert.equal(count, 0);
  assert.equal(total, null);
  assert.equal(payment, 'none');
  assert.ok(items.every(item => !item.supplierName && !item.shippingEta && item.unitPriceKopecks === null));
});
test('approval and payment are independent, reading scenarios does not mutate the source', () => {
  const ready = snapshot(order, 'ready'), paid = snapshot(order, 'paid');
  assert.equal(ready.step, paid.step);
  assert.equal(ready.payment, 'unpaid');
  assert.equal(paid.payment, 'paid');
  assert.equal(paid.items[9].status, 'separate');
  assert.equal(snapshot(order, 'matching').items[9].status, 'pending');
  assert.equal(snapshot(order, 'review').total, ready.total);
  assert.throws(() => snapshot(order, 'constructor'));
});
test('search by supplier, original request, size or SKU; filters never change the invoice', () => {
  assert.deepEqual(filterItems(order.items, 'all', 'siniKON').map(i => i.id), [1]);
  assert.equal(filterItems(order.items, 'all', 'НПВХ').length, 2);
  assert.equal(filterItems(order.items, 'matched', 'demo 009')[0].id, 9);
  assert.equal(filterItems(order.items, 'pending', 'тройник 160/110').length, 1);
  assert.equal(filterItems(order.items, 'pending', 'Sinikon').length, 0);
  assert.equal(snapshot(order, 'matching').total, 13178600);
});
