import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMonth, validateNewOrder, validatePlatformEntries, validateShiftId, validateShiftUpdate } from '../src/validators/shiftValidator.js';

const entry = { platform: 'glovo', earningsGross: '160.50', ordersCount: 10 };
const valid = { startedAt: '2026-10-10T08:00:00.000Z', endedAt: '2026-10-10T10:30:00.000Z', platformEntries: [entry] };

test('order events validate actual platforms and canonical click timestamps independently of final counts', () => {
  const event = { platform: 'wolt', clickedAt: valid.startedAt };
  const result = validateShiftUpdate({ ...valid, orderEvents: [event] });
  assert.equal(result.orderEvents[0].clickedAt.toISOString(), event.clickedAt);
  assert.equal(result.orderEvents[0].platform, 'wolt');
  // Ręczne +1 nie ma ceny ani kilometrów — zostają puste.
  assert.equal(result.orderEvents[0].price, null);
  assert.equal(result.orderEvents[0].distanceKm, null);
  assert.equal(validateShiftUpdate(valid).orderEvents, undefined);
  assert.deepEqual(validateShiftUpdate({ ...valid, orderEvents: [] }).orderEvents, []);
  for (const orderEvents of [null, {}, [null], [{ ...event, platform: 'unknown' }],
    ...['invalid', '2026-02-30T08:00:00.000Z', '2026-10-10T08:00:00', null].map((clickedAt) => [{ ...event, clickedAt }])]) {
    assert.throws(() => validateShiftUpdate({ ...valid, orderEvents }), { status: 400 });
  }
});

test('order events accept optional price and distance and reject malformed values', () => {
  const event = { platform: 'glovo', clickedAt: valid.startedAt, price: '14.65', distanceKm: '2.98' };
  const result = validateShiftUpdate({ ...valid, orderEvents: [event] });
  assert.equal(result.orderEvents[0].price, '14.65');
  assert.equal(result.orderEvents[0].distanceKm, '2.98');
  // Liczby też są akceptowane i normalizowane do tekstu.
  assert.equal(validateShiftUpdate({ ...valid, orderEvents: [{ ...event, price: 0 }] }).orderEvents[0].price, '0');
  for (const bad of [-1, '', true, '1.234', '100000000']) {
    assert.throws(() => validateShiftUpdate({ ...valid, orderEvents: [{ ...event, price: bad }] }), { status: 400 });
    assert.throws(() => validateShiftUpdate({ ...valid, orderEvents: [{ ...event, distanceKm: bad }] }), { status: 400 });
  }
});

test('a new order needs a known platform but accepts optional price, distance and click time', () => {
  // Minimum to tylko platforma — cena, dystans i czas mogą być puste.
  assert.deepEqual(validateNewOrder({ platform: 'glovo' }),
    { platform: 'glovo', price: null, distanceKm: null, clickedAt: null });
  const full = validateNewOrder({ platform: 'wolt', price: 23.5, distanceKm: '4.2', clickedAt: valid.startedAt });
  assert.equal(full.platform, 'wolt');
  assert.equal(full.price, '23.5');
  assert.equal(full.distanceKm, '4.2');
  assert.equal(full.clickedAt.toISOString(), valid.startedAt);
  assert.equal(validateNewOrder({ platform: 'bolt_food', price: 0, distanceKm: 0 }).price, '0');
  for (const body of [undefined, null, {}, { platform: 'unknown' },
    ...[-1, '', true, '1.234', '100000000'].map((price) => ({ platform: 'glovo', price })),
    ...[-1, '', true, '1.234', '100000000'].map((distanceKm) => ({ platform: 'glovo', distanceKm })),
    ...['invalid', '2026-02-30T08:00:00.000Z', '2026-10-10T08:00:00', null].map((clickedAt) => ({ platform: 'glovo', clickedAt }))]) {
    assert.throws(() => validateNewOrder(body), { status: 400 });
  }
});

test('shift update validates time order and preserves optional manual distance', () => {
  const values = validateShiftUpdate(valid);
  assert.equal(values.startedAt.toISOString(), valid.startedAt);
  assert.equal(values.endedAt.toISOString(), valid.endedAt);
  assert.equal(values.distanceKm, null);
  assert.equal(validateShiftUpdate({ ...valid, distanceKm: '64.50' }).distanceKm, '64.50');
  assert.equal(validateShiftUpdate({ ...valid, distanceKm: 0 }).distanceKm, '0');
  for (const body of [null, {}, { ...valid, endedAt: valid.startedAt },
    { ...valid, startedAt: '2026-02-30T08:00:00.000Z' },
    { ...valid, startedAt: '2026-10-10T08:00:00' },
    ...[-1, 'abc', '', true, '1.234', '100000000'].map((distanceKm) => ({ ...valid, distanceKm }))]) {
    assert.throws(() => validateShiftUpdate(body), { status: 400 });
  }
});

test('distance source defaults to manual, keeps gps when sent, and stays null without distance', () => {
  // Bez dystansu źródło zawsze jest puste, niezależnie od przysłanego pola.
  assert.equal(validateShiftUpdate(valid).distanceSource, null);
  assert.equal(validateShiftUpdate({ ...valid, distanceSource: 'gps' }).distanceSource, null);
  // Z dystansem: domyślnie ręczne, a GPS tylko gdy klient poda je jawnie.
  assert.equal(validateShiftUpdate({ ...valid, distanceKm: '12.00' }).distanceSource, 'manual');
  assert.equal(validateShiftUpdate({ ...valid, distanceKm: '12.00', distanceSource: 'gps' }).distanceSource, 'gps');
  assert.equal(validateShiftUpdate({ ...valid, distanceKm: '12.00', distanceSource: 'manual' }).distanceSource, 'manual');
  for (const distanceSource of ['auto', '', 'GPS', 0, true]) {
    assert.throws(() => validateShiftUpdate({ ...valid, distanceKm: '12.00', distanceSource }), { status: 400 });
  }
});

test('history month accepts only YYYY-MM and is optional', () => {
  assert.equal(validateMonth(undefined), null);
  assert.equal(validateMonth('2026-11'), '2026-11');
  assert.equal(validateMonth('2026-01'), '2026-01');
  for (const value of ['2026-13', '2026-00', '2026-1', '26-11', 'abc', '', ['2026-11']]) {
    assert.throws(() => validateMonth(value), { status: 400 });
  }
});

test('shift IDs must fit a positive PostgreSQL integer', () => {
  assert.equal(validateShiftId('42'), 42);
  for (const value of ['0', '-1', '1.5', 'abc', '2147483648']) {
    assert.throws(() => validateShiftId(value), { status: 400 });
  }
});

test('platform entries accept one or several platforms and normalize money and integer orders', () => {
  assert.deepEqual(validatePlatformEntries([entry]), [entry]);
  assert.deepEqual(validatePlatformEntries([entry, { platform: 'bolt_food', earningsGross: 0, ordersCount: '0' }]),
    [entry, { platform: 'bolt_food', earningsGross: '0', ordersCount: 0 }]);
  assert.equal(validateShiftUpdate(valid).platformEntries.length, 1);
  const entries = ['glovo', 'bolt_food', 'uber_eats', 'pyszne_pl', 'wolt', 'other']
    .map((platform) => ({ ...entry, platform }));
  assert.deepEqual(validateShiftUpdate({ ...valid, platformEntries: entries }).platformEntries, entries);
});

test('platform validation rejects missing entries, duplicates, unknown platforms and invalid values', () => {
  const invalid = [undefined, null, {}, [], Array(7).fill(entry), [entry, entry], [{ ...entry, platform: 'unknown' }], [null],
    ...[-1, '', true, '1.234', '10000000000'].map((earningsGross) => [{ ...entry, earningsGross }]),
    ...[-1, '', true, 1.5, '2147483648'].map((ordersCount) => [{ ...entry, ordersCount }])];
  for (const entries of invalid) assert.throws(() => validatePlatformEntries(entries), { status: 400 });
});
