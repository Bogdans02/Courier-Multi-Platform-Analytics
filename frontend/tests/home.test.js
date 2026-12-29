import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createTestServer, SETUP_TIMEOUT_MS, CLEANUP_TIMEOUT_MS } from './helpers/viteServer.mjs';

const components = {};
before(async () => {
  const server = await createTestServer(close => after(close, { timeout: CLEANUP_TIMEOUT_MS }));
  for (const name of ['WeekStrip', 'DayResult', 'DayPlatforms', 'RecentShifts', 'HomeActions']) {
    components[name] = (await server.ssrLoadModule(`/src/components/${name}.jsx`)).default;
  }
}, { timeout: SETUP_TIMEOUT_MS });

// Twarde spacje z formatowania kwot zamieniamy na zwykłe, żeby łatwiej porównywać tekst.
const render = (name, props) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(components[name], props)))
  .replace(/\u00a0/g, ' ');

const summary = (overrides = {}) => ({ completeCount: 1, incomplete: [], grossEarnings: '531.62', totalOrders: 23,
  durationSeconds: 33420, distanceKm: '150.10', entries: [], ...overrides });
const empty = summary({ completeCount: 0, grossEarnings: '0.00', totalOrders: 0, durationSeconds: 0, distanceKm: null });
const day = (props) => render('DayResult', { day: '2026-12-24', isToday: true, summary: summary(), earnings: '383.72',
  mode: 'estimated_net', fuelCost: 72.05, goal: '200.00', ...props });

test('today shows netto, brutto, fuel, the goal and four numbers', () => {
  const markup = day();
  for (const text of ['Dziś, szacowane netto', '383,72', '531,62', 'paliwo −72,05', 'Cel 200 zł osiągnięty',
    '41,33 zł', '>23<', 'zamówienia', '9:17', '>150<']) assert.ok(markup.includes(text), text);
});

test('the label follows the selected day and brutto is not repeated in gross mode', () => {
  assert.match(day({ isToday: false }), /Czwartek, szacowane netto/);
  const gross = day({ isToday: false, mode: 'gross', earnings: '531.62', fuelCost: 0 });
  assert.match(gross, /Czwartek, brutto/);
  assert.doesNotMatch(gross, /<span class="muted">brutto/);
  assert.doesNotMatch(gross, /paliwo/);
});

test('today without shifts shows zero with the goal, a past day only "Brak zmian"', () => {
  const today = day({ summary: empty, earnings: '0.00', fuelCost: 0 });
  assert.match(today, />0<span>zł/);
  assert.match(today, /0% celu 200 zł/);
  assert.doesNotMatch(today, /na godzinę/);
  const past = day({ summary: empty, earnings: '0.00', fuelCost: 0, isToday: false });
  assert.match(past, /Brak zmian/);
  assert.doesNotMatch(past, /celu|Cel|0,00/);
});

test('a day with only unfilled shifts shows a dash instead of zero and a link to fill them in', () => {
  const markup = day({ summary: { ...empty, incomplete: [{ id: 12 }] }, earnings: '0.00', fuelCost: 0 });
  assert.match(markup, /—/);
  assert.doesNotMatch(markup, /0,00|%/);
  assert.match(markup, /1 zmiana bez kwot/);
  assert.match(markup, /href="\/shifts\/12"/);
});

const shift = (id, overrides = {}) => ({ id, startedAt: '2026-12-26T11:00:00Z', durationSeconds: 36660, totalOrders: 24,
  totalEarnings: '480.31', estimatedNetEarnings: '346.69',
  platformEntries: [{ platform: 'glovo' }, { platform: 'wolt' }], ...overrides });

test('recent shifts show the two newest ones linked to details, in the mode of the screen', () => {
  const markup = render('RecentShifts', { shifts: [shift(3), shift(2), shift(1)], mode: 'estimated_net' });
  assert.match(markup, /href="\/shifts\/3"/);
  assert.match(markup, /href="\/shifts\/2"/);
  assert.doesNotMatch(markup, /href="\/shifts\/1"/);
  assert.match(markup, /10 h 11 min, 24 zam\./);
  assert.match(markup, /346,69 zł/);
  assert.match(markup, /34,04 zł\/h/);
  assert.match(render('RecentShifts', { shifts: [shift(3)], mode: 'gross' }), /480,31 zł/);
});

test('recent shifts cover an account without shifts and a shift without amounts', () => {
  assert.match(render('RecentShifts', { shifts: [], mode: 'gross' }), /Zacznij pierwszą zmianę/);
  const markup = render('RecentShifts', { shifts: [shift(3, { platformEntries: [], totalEarnings: '0.00', estimatedNetEarnings: null })], mode: 'estimated_net' });
  assert.match(markup, /Uzupełnij/);
  assert.doesNotMatch(markup, /0,00/);
});

test('week strip marks the selected day and blocks future days', () => {
  const markup = render('WeekStrip', { today: '2026-12-24', selected: '2026-12-23', onSelect() {}, days: [
    { day: '2026-12-23', weekday: 'Śr', number: 23, amount: 194.2, isFuture: false },
    { day: '2026-12-24', weekday: 'Cz', number: 24, amount: null, isFuture: false },
    { day: '2026-12-25', weekday: 'Pt', number: 25, amount: null, isFuture: true }] });
  assert.match(markup, /aria-pressed="true" aria-label="Środa, 23: 194 zł"/);
  assert.equal(markup.match(/aria-pressed="true"/g).length, 1);
  assert.equal(markup.match(/disabled=""/g).length, 1);
});

test('platforms without earnings are not drawn and an empty day has no section', () => {
  assert.equal(render('DayPlatforms', { platforms: [] }), '');
  const markup = render('DayPlatforms', { platforms: [{ platform: 'bolt_food', label: 'Bolt Food', amount: 12.5, orders: 1 }] });
  assert.match(markup, /platform-bolt_food/);
  assert.match(markup, /Bolt Food, 1 zam\./);
});

test('home buttons start a shift or show the running one, and open the expense form', () => {
  const idle = render('HomeActions', { activeShift: null });
  assert.match(idle, /Rozpocznij zmianę/);
  assert.match(idle, /href="\/expenses\/new"/);
  const running = render('HomeActions', { activeShift: { startedAt: new Date().toISOString() } });
  assert.match(running, /Zmiana trwa/);
  assert.match(running, /role="timer"/);
});
