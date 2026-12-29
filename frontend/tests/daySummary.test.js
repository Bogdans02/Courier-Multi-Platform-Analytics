import test from 'node:test';
import assert from 'node:assert/strict';
import { dayEarnings, daySummary, goalStatus, platformsOfDay, weekDays } from '../src/utils/daySummary.js';
import { activeTab } from '../src/utils/navigation.js';
import { formatHours, formatShortDuration, formatWhole, plural } from '../src/utils/shiftFormat.js';

const entry = (platform, earningsGross, ordersCount) => ({ platform, earningsGross, ordersCount });
const shift = (overrides = {}) => ({ status: 'completed', startedAt: '2026-10-21T08:00:00Z',
  platformEntries: [entry('glovo', '0.10', 2)], totalEarnings: '0.10',
  totalOrders: 2, durationSeconds: 3600, distanceKm: null, ...overrides });

test('a day uses the Warsaw start day, ignores future and active shifts and keeps incomplete ones apart', () => {
  const incomplete = shift({ id: 7, platformEntries: [], totalEarnings: '0.00' });
  const summary = daySummary([
    shift(), shift({ totalEarnings: '0.20', distanceKm: '0.00' }),
    shift({ startedAt: '2026-10-20T22:30:00Z', distanceKm: '1.25' }),
    shift({ startedAt: '2026-10-20T21:30:00Z' }),
    shift({ startedAt: '2026-10-21T20:00:00Z' }),
    shift({ status: 'active' }), incomplete,
  ], '2026-10-21', new Date('2026-10-21T12:00:00Z'));
  assert.equal(summary.completeCount, 3);
  assert.equal(summary.grossEarnings, '0.40');
  assert.equal(summary.totalOrders, 6);
  assert.equal(summary.durationSeconds, 10800);
  assert.equal(summary.distanceKm, '1.25');
  assert.deepEqual(summary.incomplete, [incomplete]);
});

test('a past day can be selected and missing distance is distinct from a recorded zero', () => {
  const now = new Date('2026-10-23T12:00:00Z');
  assert.equal(daySummary([shift()], '2026-10-21', now).distanceKm, null);
  assert.equal(daySummary([shift({ distanceKm: '0.00' })], '2026-10-21', now).distanceKm, '0.00');
  assert.equal(daySummary([shift()], '2026-10-22', now).completeCount, 0);
});

test('day earnings come from the daily aggregate of the API', () => {
  const trend = [{ key: '2026-10-20', totalEarnings: '100.00' }, { key: '2026-10-21', totalEarnings: '0.01' }];
  assert.equal(dayEarnings(trend, '2026-10-21'), '0.01');
  assert.equal(dayEarnings([], '2026-10-21'), '0.00');
});

test('platforms are summed over shifts, sorted by amount, converted to netto and never shown empty', () => {
  const entries = [entry('glovo', '100.00', 4), entry('wolt', '188.90', 7), entry('glovo', '72.42', 4),
    entry('pyszne_pl', '0.00', 0)];
  assert.deepEqual(platformsOfDay(entries), [
    { platform: 'wolt', label: 'Wolt', amount: 188.9, orders: 7 },
    { platform: 'glovo', label: 'Glovo', amount: 172.42, orders: 8 },
  ]);
  assert.deepEqual(platformsOfDay(entries, '0.27820').map(({ amount }) => amount), [136.35, 124.45]);
  assert.deepEqual(platformsOfDay([]), []);
});

test('the week keeps seven Warsaw dates; missing days have no amount and later days are in the future', () => {
  const days = weekDays([
    { key: '2026-10-18', shiftCount: 1, totalEarnings: '999.00' },
    { key: '2026-10-19', shiftCount: 2, totalEarnings: '123.45' },
    { key: '2026-10-21', shiftCount: 1, totalEarnings: '0.00' },
  ], '2026-10-18T22:00:00Z', '2026-10-21');
  assert.deepEqual(days.map(({ weekday, number }) => `${weekday} ${number}`),
    ['Pn 19', 'Wt 20', 'Śr 21', 'Cz 22', 'Pt 23', 'So 24', 'Nd 25']);
  assert.deepEqual(days.map(({ amount }) => amount), [123.45, null, 0, null, null, null, null]);
  assert.deepEqual(days.map(({ isFuture }) => isFuture), [false, false, false, true, true, true, true]);
});

test('the week crosses a year boundary', () => {
  const days = weekDays([], '2026-12-27T23:00:00Z', '2026-12-29');
  assert.equal(days[0].day, '2026-12-28');
  assert.equal(days[6].day, '2027-01-03');
});

test('goal shows progress, rounds down below the goal and is reached exactly at the goal', () => {
  const goal = (overrides) => goalStatus({ goal: '200.00', earnings: '0.00', completeCount: 1, incompleteCount: 0, isToday: true, ...overrides });
  assert.deepEqual(goal({ earnings: '180.00' }), { reached: false, text: '90% celu 200 zł' });
  assert.deepEqual(goal({ earnings: '199.99' }), { reached: false, text: '99% celu 200 zł' });
  assert.deepEqual(goal({ earnings: '200.00' }), { reached: true, text: 'Cel 200 zł osiągnięty' });
  assert.equal(goal({ goal: null }), null);
  assert.equal(goal({ goal: '0.00' }), null);
});

test('goal appears for today and for days with shifts, without a percentage when earnings are unknown', () => {
  const goal = (overrides) => goalStatus({ goal: '200.00', earnings: '0.00', completeCount: 0, incompleteCount: 0, isToday: false, ...overrides });
  assert.equal(goal({}), null);
  assert.equal(goal({ isToday: true }).text, '0% celu 200 zł');
  assert.equal(goal({ completeCount: 1, earnings: '100.00' }).text, '50% celu 200 zł');
  assert.equal(goal({ incompleteCount: 1 }).text, 'Cel 200 zł');
});

test('bottom menu highlights Dziś for the active shift and Zmiany for shift details and expenses', () => {
  assert.deepEqual(['/', '/shifts/active', '/history', '/shifts/12', '/expenses/new', '/dashboard', '/more', '/settings', '/login'].map(activeTab),
    ['/', '/', '/history', '/history', '/history', '/dashboard', '/more', '/more', null]);
});

test('short formats of the home screen', () => {
  assert.equal(formatHours(33420), '9:17');
  assert.equal(formatHours(3900), '1:05');
  assert.equal(formatShortDuration(36660), '10 h 11 min');
  assert.equal(formatWhole('383.72'), '384');
  assert.deepEqual([1, 3, 5, 12, 23].map((count) => plural(count, 'zamówienie', 'zamówienia', 'zamówień')),
    ['zamówienie', 'zamówienia', 'zamówień', 'zamówień', 'zamówienia']);
});
