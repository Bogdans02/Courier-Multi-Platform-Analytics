import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTestServer, SETUP_TIMEOUT_MS, CLEANUP_TIMEOUT_MS } from './helpers/viteServer.mjs';

let server;
let Orders;
let Heatmap;
before(async () => {
  server = await createTestServer(close => after(close, { timeout: CLEANUP_TIMEOUT_MS }));
  Orders = (await server.ssrLoadModule('/src/components/AnalyticsOrders.jsx')).default;
  Heatmap = (await server.ssrLoadModule('/src/components/AnalyticsHeatmap.jsx')).default;
}, { timeout: SETUP_TIMEOUT_MS });

const fixture = () => ({
  orderCount: 7, pricedOrderCount: 5, averageOrderPrice: '24.50',
  offerEarningsPerKm: '5.25', offerEarningsPerKmOrderCount: 3,
  platforms: [
    { platform: 'wolt', orderCount: 1, pricedOrderCount: 0, averageOrderPrice: null, offerEarningsPerKm: null },
    { platform: 'glovo', orderCount: 6, pricedOrderCount: 5, averageOrderPrice: '24.50', offerEarningsPerKm: '5.25' },
  ],
});
const render = (orders = fixture(), mode = 'gross') => renderToStaticMarkup(createElement(Orders, { orders, mode }));
const platformRow = (markup, platform) => markup.match(new RegExp(`data-platform="${platform}"[\\s\\S]*?</li>`))[0];

test('order cards give each metric its own sample size and mark the data as gross in net mode', () => {
  const markup = render();
  assert.match(markup, /24,50\s*zł[\s\S]*?na podstawie 5 z 7 zarejestrowanych zamówień/);
  assert.match(markup, /5,25\s*zł\/km[\s\S]*?na podstawie 3 z 7 zarejestrowanych zamówień/);
  assert.match(markup, /bez napiwków i premii/);
  assert.match(platformRow(markup, 'glovo'), /24,50/);
  assert.match(platformRow(markup, 'wolt'), /Brak danych/);
  assert.doesNotMatch(platformRow(markup, 'wolt'), /0,00/);
  assert.doesNotMatch(markup, /zawsze brutto/);
  assert.match(render(fixture(), 'estimated_net'), /zawsze brutto/);
});

test('no prices give one hint instead of cards, and missing km never becomes zero', () => {
  const empty = render({ ...fixture(), pricedOrderCount: 0, averageOrderPrice: null });
  assert.match(empty, /Brak zamówień z ceną/);
  assert.doesNotMatch(empty, /metric-card|data-platform/);
  const noKm = render({ ...fixture(), offerEarningsPerKm: null, offerEarningsPerKmOrderCount: 0 });
  assert.match(noKm, /Brak danych<\/dd><dd class="metric-hint">na podstawie 0 z 7/);
});

test('heatmap shows whole zł, marks low data without colour and shows orders without a price as a dash', () => {
  const cells = [
    { weekday: 1, hour: 12, orderCount: 4, pricedOrderCount: 3, averageOrderPrice: '20.40' },
    { weekday: 2, hour: 14, orderCount: 1, pricedOrderCount: 1, averageOrderPrice: '120.50' },
    { weekday: 7, hour: 14, orderCount: 2, pricedOrderCount: 0, averageOrderPrice: null },
  ];
  const markup = renderToStaticMarkup(createElement(Heatmap, { cells }));
  const cell = name => markup.match(new RegExp(`<button[^>]*aria-label="${name}[^>]*>[^<]*`))[0];
  assert.match(cell('Poniedziałek, 12:00–13:00'), /accent\) 45%.*średnio 20,40\s*zł · 4 zam\., z ceną: 3".*>20$/);
  assert.match(cell('Wtorek, 14:00–15:00'), /is-low.*accent\) 0%.*120,50\s*zł.*mało danych".*>121$/);
  assert.match(cell('Niedziela, 14:00–15:00'), /brak ceny · 2 zam\.".*>—$/);
  // Tylko godziny od pierwszej do ostatniej z danymi, bez całej doby.
  assert.deepEqual([...markup.matchAll(/scope="row">([^<]+)/g)].map(match => match[1]), ['12:00', '13:00', '14:00']);
});
