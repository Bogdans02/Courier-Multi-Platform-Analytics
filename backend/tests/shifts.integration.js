import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createDatabasePool } from '../src/config/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { createShiftRepository } from '../src/repositories/shiftRepository.js';

const schema = `shifts_test_${randomUUID().replaceAll('-', '')}`;
const secret = randomBytes(32).toString('hex');
const entry = { platform: 'glovo', earningsGross: '160.50', ordersCount: 10 };
const times = { startedAt: '2026-10-10T08:00:00.000Z', endedAt: '2026-10-10T10:30:00.000Z', platformEntries: [entry] };
let adminPool;
let pool;
let schemaCreated = false;
let server;
let baseUrl;
let firstUser;
let secondUser;
let token;
let secondToken;

before(async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, 'Set TEST_DATABASE_URL to a dedicated PostgreSQL test database.');
  adminPool = createDatabasePool(connectionString);
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  schemaCreated = true;
  const url = new URL(connectionString);
  url.searchParams.set('options', `-c search_path=${schema}`);
  pool = createDatabasePool(url.toString());
  await runMigrations(pool);
  const { rows } = await pool.query(`
    INSERT INTO users (email, password_hash) VALUES ('first@example.com', 'test-only'), ('second@example.com', 'test-only')
    RETURNING id
  `);
  [firstUser, secondUser] = rows.map((row) => row.id);
  token = jwt.sign({}, secret, { subject: String(firstUser), expiresIn: '1h' });
  secondToken = jwt.sign({}, secret, { subject: String(secondUser), expiresIn: '1h' });
  server = createApp(pool, secret).listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api/shifts`;
});

beforeEach(async () => {
  // This pool is restricted to the newly created random test schema.
  await pool.query('DELETE FROM shifts');
  await pool.query('DELETE FROM user_settings');
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (pool) await pool.end();
  if (adminPool) {
    try {
      if (schemaCreated) await adminPool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await adminPool.end();
    }
  }
});

async function request(path = '', { method = 'GET', body, auth = token } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

async function completedShift(auth = token) {
  const { body: { shift } } = await request('/start', { method: 'POST', auth });
  return (await request(`/${shift.id}/finish`, { method: 'POST', auth })).body.shift;
}

test('order events save atomically for the JWT owner; retries replace, omitted edits preserve, delete cascades', async () => {
  const shift = await completedShift();
  const sent = [
    { platform: 'glovo', clickedAt: times.startedAt },
    { platform: 'wolt', clickedAt: '2026-10-10T09:10:20.123Z' },
  ];
  // Stara forma zmiany nie przesyła ceny ani dystansu, więc odczyt zwraca je jako null.
  const orderEvents = sent.map((event) => ({ ...event, price: null, distanceKm: null }));
  const body = { ...times, orderEvents: sent, user_id: secondUser };
  for (let retry = 0; retry < 2; retry++) {
    const result = await request(`/${shift.id}`, { method: 'PUT', body });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.shift.orderEvents, orderEvents);
    assert.deepEqual((await request()).body.shifts[0].orderEvents, orderEvents);
    assert.equal(result.body.shift.totalOrders, 10); // No fabricated missing clicks.
    assert.equal((await pool.query('SELECT * FROM order_events WHERE shift_id = $1', [shift.id])).rowCount, 2);
  }
  assert.equal((await request(`/${shift.id}`, { method: 'PUT', body, auth: secondToken })).status, 404);
  assert.equal((await request(`/${shift.id}`, { auth: secondToken })).status, 404);
  assert.equal((await request(`/${shift.id}`, { method: 'PUT', body, auth: null })).status, 401);
  const edited = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: [{ ...entry, ordersCount: 15 }] } });
  assert.deepEqual(edited.body.shift.orderEvents, orderEvents);
  assert.equal(edited.body.shift.totalOrders, 15);
  for (const event of [{ platform: 'unknown', clickedAt: times.startedAt }, { platform: 'glovo', clickedAt: 'invalid' }]) {
    assert.equal((await request(`/${shift.id}`, { method: 'PUT', body: { ...times, orderEvents: [event] } })).status, 400);
  }
  assert.deepEqual((await request(`/${shift.id}`)).body.shift.orderEvents, orderEvents);
  await assert.rejects(pool.query('INSERT INTO order_events (shift_id, platform, clicked_at) VALUES ($1, $2, $3)',
    [shift.id, 'unknown', times.startedAt]), { code: '23514' });
  await assert.rejects(pool.query('INSERT INTO order_events (shift_id, platform, clicked_at) VALUES ($1, $2, $3)',
    [shift.id, 'glovo', 'infinity']), { code: '23514' });
  await request(`/${shift.id}`, { method: 'DELETE' });
  assert.equal((await pool.query('SELECT * FROM order_events WHERE shift_id = $1', [shift.id])).rowCount, 0);
});

test('a single order is added only to the owner active shift and read back with its price and distance', async () => {
  // Bez aktywnej zmiany nie ma gdzie dodać zamówienia.
  assert.equal((await request('/active/orders', { method: 'POST', body: { platform: 'glovo' } })).status, 409);
  await request('/start', { method: 'POST' });
  const before = Date.now();
  const created = await request('/active/orders', { method: 'POST', body: { platform: 'glovo', price: '12.50', distanceKm: '3.4' } });
  assert.equal(created.status, 201);
  // NUMERIC(10,2) zawsze zwraca dwa miejsca, więc '3.4' na wejściu czytamy jako '3.40'.
  assert.deepEqual({ ...created.body.order, clickedAt: null },
    { platform: 'glovo', price: '12.50', distanceKm: '3.40', clickedAt: null });
  assert.ok(new Date(created.body.order.clickedAt).getTime() >= before); // czas z zegara serwera
  // Drugie zamówienie bez ceny i dystansu — oba zostają puste, a czas można podać jawnie.
  const bare = await request('/active/orders', { method: 'POST', body: { platform: 'wolt', clickedAt: times.startedAt } });
  assert.deepEqual(bare.body.order, { platform: 'wolt', price: null, distanceKm: null, clickedAt: times.startedAt });
  const active = (await request('/active')).body.shift;
  assert.equal(active.orderEvents.length, 2);
  assert.deepEqual(active.orderEvents[1], { platform: 'wolt', price: null, distanceKm: null, clickedAt: times.startedAt });
  // Zamówienie trafia do zmiany właściciela tokena, nie do konta z pola user_id.
  const { rows: [row] } = await pool.query(`SELECT s.user_id FROM order_events o JOIN shifts s ON s.id = o.shift_id
    WHERE o.platform = 'glovo'`);
  assert.equal(row.user_id, firstUser);
  // Walidacja: zła platforma, ujemna cena, zły dystans, brak autoryzacji.
  for (const body of [{}, { platform: 'unknown' }, { platform: 'glovo', price: -1 },
    { platform: 'glovo', price: '1.234' }, { platform: 'glovo', distanceKm: -1 }]) {
    assert.equal((await request('/active/orders', { method: 'POST', body })).status, 400);
  }
  assert.equal((await request('/active/orders', { method: 'POST', body: { platform: 'glovo' }, auth: null })).status, 401);
});

test('a failed event INSERT rolls back shift, platform entries and replacement events together', async () => {
  const shift = await completedShift();
  const orderEvents = [{ platform: 'glovo', clickedAt: times.startedAt }];
  const original = (await request(`/${shift.id}`, { method: 'PUT', body: { ...times, orderEvents } })).body.shift;
  // Invalid platform bypasses HTTP validation to exercise the real transaction rollback.
  await assert.rejects(createShiftRepository(pool).update(firstUser, shift.id, {
    ...times, startedAt: new Date('2026-10-10T07:00:00.000Z'), distanceKm: '20.00',
    platformEntries: [{ ...entry, ordersCount: 99 }], orderEvents: [{ platform: 'invalid', clickedAt: times.startedAt }],
  }), { code: '23514' });
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, original);
  const result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, orderEvents: [] } });
  assert.deepEqual(result.body.shift.orderEvents, []);
});

test('saving a shift stores order price and distance and reads them back; mixed and missing values stay null', async () => {
  const shift = await completedShift();
  const orderEvents = [
    { platform: 'glovo', clickedAt: times.startedAt, price: '14.65', distanceKm: '2.98' },
    { platform: 'glovo', clickedAt: '2026-10-10T09:00:00.000Z', price: '10.00' }, // bez km → distanceKm null
    { platform: 'wolt', clickedAt: '2026-10-10T09:30:00.000Z' }, // ręczny +1 → oba null
  ];
  const saved = (await request(`/${shift.id}`, { method: 'PUT', body: { ...times, orderEvents } })).body.shift;
  assert.deepEqual(saved.orderEvents, [
    { platform: 'glovo', clickedAt: times.startedAt, price: '14.65', distanceKm: '2.98' },
    { platform: 'glovo', clickedAt: '2026-10-10T09:00:00.000Z', price: '10.00', distanceKm: null },
    { platform: 'wolt', clickedAt: '2026-10-10T09:30:00.000Z', price: null, distanceKm: null },
  ]);
  assert.deepEqual((await request(`/${shift.id}`)).body.shift.orderEvents, saved.orderEvents);
  // Zła cena w zdarzeniu jest odrzucana przez walidację.
  assert.equal((await request(`/${shift.id}`, { method: 'PUT',
    body: { ...times, orderEvents: [{ platform: 'glovo', clickedAt: times.startedAt, price: '1.234' }] } })).status, 400);
});

test('start uses the authenticated owner and server time; only one active shift per account', async () => {
  assert.deepEqual((await request('/active')).body, { shift: null });
  const beforeStart = Date.now();
  const result = await request('/start', { method: 'POST', body: { user_id: secondUser, startedAt: times.startedAt } });
  assert.equal(result.status, 201);
  const shift = result.body.shift;
  assert.equal(shift.status, 'active');
  assert.ok(new Date(shift.startedAt).getTime() >= beforeStart);
  assert.equal(shift.endedAt, null);
  assert.equal(shift.distanceKm, null);
  assert.equal(shift.distanceSource, null);
  assert.equal(shift.durationSeconds, null);
  assert.deepEqual((await request('/active')).body.shift, shift);
  assert.equal((await request('/start', { method: 'POST' })).status, 409);
  assert.equal((await request('/start', { method: 'POST', auth: secondToken })).status, 201);
  const { rows: [row] } = await pool.query('SELECT user_id FROM shifts WHERE id = $1', [shift.id]);
  assert.equal(row.user_id, firstUser);
  assert.deepEqual((await request()).body.shifts, []);
});

test('finish records server end time and duration, persists without distance, and rejects a second finish', async () => {
  const { body: { shift } } = await request('/start', { method: 'POST' });
  const beforeFinish = Date.now();
  const result = await request(`/${shift.id}/finish`, { method: 'POST', body: { endedAt: times.endedAt } });
  assert.equal(result.status, 200);
  const completed = result.body.shift;
  assert.equal(completed.status, 'completed');
  assert.ok(new Date(completed.endedAt).getTime() >= beforeFinish);
  assert.ok(completed.durationSeconds > 0);
  assert.equal(completed.durationSeconds, (new Date(completed.endedAt) - new Date(completed.startedAt)) / 1000);
  assert.equal(completed.distanceKm, null);
  assert.deepEqual((await request('/active')).body, { shift: null });
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, completed);
  assert.equal((await request(`/${shift.id}/finish`, { method: 'POST' })).status, 409);
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, completed);
  assert.equal((await request('/start', { method: 'POST' })).status, 201);
});

test('editing times recalculates duration and sets, zeroes or clears optional distance with its source', async () => {
  const shift = await completedShift();
  // Źródło idzie za tym, co przyśle klient: domyślnie ręczne, GPS jawnie, a bez dystansu zawsze puste.
  for (const [distanceKm, distanceSource, expected, source] of [
    ['64.50', undefined, '64.50', 'manual'], ['80.00', 'gps', '80.00', 'gps'],
    [0, 'manual', '0.00', 'manual'], [null, 'gps', null, null]]) {
    const result = await request(`/${shift.id}`, {
      method: 'PUT', body: { ...times, distanceKm, distanceSource, user_id: secondUser, status: 'active' },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.shift.durationSeconds, 9000);
    assert.equal(result.body.shift.distanceKm, expected);
    assert.equal(result.body.shift.distanceSource, source);
    assert.equal(result.body.shift.status, 'completed');
    const { rows: [row] } = await pool.query('SELECT user_id, distance_km, distance_source FROM shifts WHERE id = $1', [shift.id]);
    assert.deepEqual(row, { user_id: firstUser, distance_km: expected, distance_source: source });
  }
});

test('invalid update data leaves the saved shift intact; active shifts cannot be edited', async () => {
  const shift = await completedShift();
  for (const body of [{}, { ...times, endedAt: times.startedAt }, { ...times, distanceKm: -1 },
    { ...times, startedAt: 'invalid' }, { ...times, distanceKm: '1.234' }]) {
    assert.equal((await request(`/${shift.id}`, { method: 'PUT', body })).status, 400);
  }
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, shift);
  const { body: { shift: active } } = await request('/start', { method: 'POST' });
  assert.equal((await request(`/${active.id}`, { method: 'PUT', body: times })).status, 409);
  for (const id of ['invalid', '0', '2147483648']) assert.equal((await request(`/${id}`)).status, 400);
  assert.equal((await request('/2147483647')).status, 404);
});

test('history is newest first and all reads and mutations exclude another account', async () => {
  const older = await completedShift();
  await request(`/${older.id}`, { method: 'PUT', body: times });
  const newer = await completedShift();
  const other = await completedShift(secondToken);
  const { body: { shift: otherActive } } = await request('/start', { method: 'POST', auth: secondToken });
  assert.deepEqual((await request(`?user_id=${secondUser}`)).body.shifts.map((row) => row.id), [newer.id, older.id]);
  assert.deepEqual((await request(`?user_id=${firstUser}`, { auth: secondToken })).body.shifts.map((row) => row.id), [other.id]);
  assert.equal((await request(`/active?user_id=${secondUser}`)).body.shift, null);
  for (const id of [other.id, otherActive.id]) {
    for (const [path, method, body] of [[`/${id}`, 'GET'], [`/${id}/finish`, 'POST'],
      [`/${id}`, 'PUT', times], [`/${id}`, 'DELETE']]) {
      const result = await request(`${path}?user_id=${secondUser}`, { method, body });
      assert.equal(result.status, 404);
      assert.equal(result.body.message, 'Nie znaleziono zmiany.');
    }
  }
  assert.deepEqual((await request(`/${other.id}`, { auth: secondToken })).body.shift, other);
  assert.equal((await request('/active', { auth: secondToken })).body.shift.id, otherActive.id);
});

test('history can be limited to one month by the shift start in Polish time', async () => {
  const october = await completedShift();
  await request(`/${october.id}`, { method: 'PUT',
    body: { ...times, startedAt: '2026-10-15T08:00:00.000Z', endedAt: '2026-10-15T10:00:00.000Z' } });
  // 31.10 23:30 UTC is already 1 November 00:30 in Warsaw, so the shift belongs to November.
  const november = await completedShift();
  await request(`/${november.id}`, { method: 'PUT',
    body: { ...times, startedAt: '2026-10-31T23:30:00.000Z', endedAt: '2026-11-01T02:00:00.000Z' } });
  await completedShift(secondToken);
  assert.deepEqual((await request('?month=2026-11')).body.shifts.map((row) => row.id), [november.id]);
  assert.deepEqual((await request('?month=2026-10')).body.shifts.map((row) => row.id), [october.id]);
  assert.deepEqual((await request('?month=2025-10')).body.shifts, []);
  assert.equal((await request('')).body.shifts.length, 2);
  for (const month of ['2026-13', '2026-1', 'abc']) {
    assert.equal((await request(`?month=${month}`)).status, 400);
  }
});

test('delete removes only the owned shift and deleting an active shift releases the start restriction', async () => {
  const completed = await completedShift();
  assert.equal((await request(`/${completed.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await request(`/${completed.id}`)).status, 404);
  assert.deepEqual((await request()).body.shifts, []);
  const { body: { shift: active } } = await request('/start', { method: 'POST' });
  assert.equal((await request(`/${active.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await request('/start', { method: 'POST' })).status, 201);
});

test('every shift endpoint requires authorization before reading or changing data', async () => {
  for (const auth of [null, 'invalid']) {
    for (const [path, method] of [['', 'GET'], ['/active', 'GET'], ['/start', 'POST'], ['/1', 'GET'],
      ['/1/finish', 'POST'], ['/1', 'PUT'], ['/1', 'DELETE']]) {
      assert.equal((await request(path, { method, auth })).status, 401);
    }
  }
  assert.deepEqual((await request()).body.shifts, []);
});

test('one or multiple platform entries persist and totals come from saved values, not client totals', async () => {
  const shift = await completedShift();
  let result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, totalEarnings: 999, totalOrders: 999 } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.shift.platformEntries, [entry]);
  assert.equal(result.body.shift.totalEarnings, '160.50');
  assert.equal(result.body.shift.totalOrders, 10);
  const entries = [entry, { platform: 'bolt_food', earningsGross: '75.20', ordersCount: 4 }];
  result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: entries } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.shift.platformEntries, entries);
  assert.equal(result.body.shift.totalEarnings, '235.70');
  assert.equal(result.body.shift.totalOrders, 14);
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, result.body.shift);
  assert.deepEqual((await request()).body.shifts, [result.body.shift]);
  result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: [
    { ...entry, earningsGross: '0.10', ordersCount: 0 },
    { platform: 'bolt_food', earningsGross: '0.20', ordersCount: 0 },
  ] } });
  assert.equal(result.body.shift.totalEarnings, '0.30');
  assert.equal(result.body.shift.totalOrders, 0);
});

test('all six platforms can be saved together and read back with correct totals', async () => {
  const shift = await completedShift();
  const entries = ['glovo', 'bolt_food', 'uber_eats', 'pyszne_pl', 'wolt', 'other']
    .map((platform) => ({ ...entry, platform }));
  const result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: entries } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.shift.platformEntries, entries);
  assert.equal(result.body.shift.totalEarnings, '963.00');
  assert.equal(result.body.shift.totalOrders, 60);
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, result.body.shift);
});

test('editing replaces or removes entries; deleting the shift cascades to its platform entries', async () => {
  const shift = await completedShift();
  await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: [entry,
    { platform: 'other', earningsGross: '20.00', ordersCount: 2 }] } });
  const replacement = { platform: 'uber_eats', earningsGross: '0.00', ordersCount: 0 };
  const result = await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: [replacement] } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.shift.platformEntries, [replacement]);
  assert.equal(result.body.shift.totalEarnings, '0.00');
  assert.equal(result.body.shift.totalOrders, 0);
  const { rows } = await pool.query('SELECT platform FROM shift_platform_entries WHERE shift_id = $1', [shift.id]);
  assert.deepEqual(rows, [{ platform: 'uber_eats' }]);
  assert.equal((await request(`/${shift.id}`, { method: 'DELETE' })).status, 204);
  assert.deepEqual((await pool.query('SELECT id FROM shift_platform_entries WHERE shift_id = $1', [shift.id])).rows, []);
});

test('invalid platform data and another owner cannot change saved entries or shift times', async () => {
  const shift = await completedShift();
  const saved = (await request(`/${shift.id}`, { method: 'PUT', body: times })).body.shift;
  for (const platformEntries of [undefined, [], [entry, entry], [{ ...entry, platform: 'unknown' }],
    [{ ...entry, earningsGross: -1 }], [{ ...entry, ordersCount: 1.5 }], [{ ...entry, ordersCount: -1 }]]) {
    assert.equal((await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries } })).status, 400);
  }
  for (const method of ['GET', 'PUT', 'DELETE']) {
    assert.equal((await request(`/${shift.id}?user_id=${firstUser}`, { method, auth: secondToken,
      body: method === 'PUT' ? { ...times, platformEntries: [{ ...entry, earningsGross: '999' }] } : undefined })).status, 404);
  }
  assert.deepEqual((await request('', { auth: secondToken })).body.shifts, []);
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, saved);
});

test('a failed entry insert rolls back both the shift update and replacement of existing entries', async () => {
  const shift = await completedShift();
  const saved = (await request(`/${shift.id}`, { method: 'PUT', body: times })).body.shift;
  // Bypass API validation to verify the transaction when PostgreSQL rejects an insert.
  await assert.rejects(createShiftRepository(pool).update(firstUser, shift.id, {
    startedAt: new Date(times.startedAt), endedAt: new Date('2026-10-10T12:00:00.000Z'),
    distanceKm: '25', distanceSource: 'manual', platformEntries: [entry, entry],
  }), { code: '23505' });
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, saved);
});

test('shift estimates use the current owner profile, exact decimal totals and one rounding per shift', async () => {
  const shift = await completedShift();
  const entries = [{ ...entry, earningsGross: '0.01' },
    { platform: 'bolt_food', earningsGross: '0.01', ordersCount: 1 }];
  await request(`/${shift.id}`, { method: 'PUT', body: { ...times, platformEntries: entries } });
  assert.equal((await request(`/${shift.id}`)).body.shift.estimatedNetEarnings, null);
  await pool.query(`INSERT INTO user_settings (user_id, net_profile, deduction_rate)
    VALUES ($1, 'custom', 0.5), ($2, 'custom', 1)`, [firstUser, secondUser]);
  // Rounding each 0.005 entry first would incorrectly produce 0.02.
  for (const [rate, expected] of [['0.5', '0.01'], ['0', '0.02'], ['1', '0.00']]) {
    await pool.query('UPDATE user_settings SET deduction_rate = $2 WHERE user_id = $1', [firstUser, rate]);
    const detail = (await request(`/${shift.id}?user_id=${secondUser}`)).body.shift;
    assert.equal(detail.totalEarnings, '0.02');
    assert.equal(detail.estimatedNetEarnings, expected);
    assert.deepEqual(detail.platformEntries, entries);
    assert.equal((await request()).body.shifts[0].estimatedNetEarnings, expected);
    assert.equal((await request(`/${shift.id}`, { auth: secondToken })).status, 404);
    assert.deepEqual((await request('', { auth: secondToken })).body.shifts, []);
  }
  await pool.query('UPDATE user_settings SET deduction_rate = 0.1 WHERE user_id = $1', [firstUser]);
  const updated = (await request(`/${shift.id}`, { method: 'PUT', body: { ...times,
    platformEntries: [{ ...entry, earningsGross: '1.05' }] } })).body.shift;
  assert.equal(updated.estimatedNetEarnings, '0.95');
  assert.equal(updated.totalEarnings, '1.05');
  assert.deepEqual((await request(`/${shift.id}`)).body.shift, updated);
});

test('active and incomplete shifts have no estimated earnings, and a missing profile is not a zero rate', async () => {
  await pool.query(`INSERT INTO user_settings (user_id, net_profile, deduction_rate) VALUES ($1, 'custom', 0)`, [firstUser]);
  const { body: { shift: active } } = await request('/start', { method: 'POST' });
  assert.equal((await request(`/${active.id}`)).body.shift.estimatedNetEarnings, null);
  await request(`/${active.id}/finish`, { method: 'POST' });
  assert.equal((await request()).body.shifts[0].estimatedNetEarnings, null);
  await request(`/${active.id}`, { method: 'PUT', body: times });
  assert.equal((await request()).body.shifts[0].estimatedNetEarnings, '160.50');
  await pool.query('UPDATE user_settings SET net_profile = NULL WHERE user_id = $1', [firstUser]);
  assert.equal((await request()).body.shifts[0].estimatedNetEarnings, null);
});
