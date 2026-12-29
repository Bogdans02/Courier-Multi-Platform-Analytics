import PlatformBadge from './PlatformBadge.jsx';
import { platforms } from '../utils/platformEntries.js';
import { formatMoney } from '../utils/shiftFormat.js';

// Brak wartości to "Brak danych", nigdy 0.
const price = value => value === null ? 'Brak danych' : formatMoney(value);
const perKm = value => value === null ? 'Brak danych' : `${formatMoney(value)}/km`;

// Statystyka z pojedynczych zamówień (cena i km z ekranu oferty), nie z sum zmiany.
export default function AnalyticsOrders({ orders, mode }) {
  if (orders.pricedOrderCount === 0) return <p className="empty-state">
    Brak zamówień z ceną w tym okresie. Średnia cena, zł/km i mapa godzin pojawią się,
    gdy podczas zmiany zapiszesz zamówienia z ceną.
  </p>;

  const sample = count => `na podstawie ${count} z ${orders.orderCount} zarejestrowanych zamówień`;
  return <section className="analytics-section" aria-labelledby="analytics-orders-title">
    <h2 id="analytics-orders-title" className="analytics-section-title">Ile warte są zamówienia</h2>
    {mode === 'estimated_net' && <p className="muted text-xs">Dane zamówień są zawsze brutto, także gdy wybrano netto.</p>}
    <dl className="metric-grid">
      <div className="card metric-card">
        <dt>Średnia cena zamówienia</dt>
        <dd>{price(orders.averageOrderPrice)}</dd>
        <dd className="metric-hint">{sample(orders.pricedOrderCount)}</dd>
        <dd className="metric-hint">Cena z oferty, bez napiwków i premii.</dd>
      </div>
      <div className="card metric-card">
        <dt>zł/km ofert</dt>
        <dd>{perKm(orders.offerEarningsPerKm)}</dd>
        <dd className="metric-hint">{sample(orders.offerEarningsPerKmOrderCount)}</dd>
      </div>
    </dl>
    <p className="muted text-xs">zł/km ofert to cena podzielona przez kilometry z ekranu oferty,
      a „Na kilometr” w Dochodowości to zarobek podzielony przez dystans całej zmiany.</p>
    <div className="card">
      <h3 className="analytics-chart-title">Platformy: średnia cena i zł/km ofert</h3>
      <ul className="detail-list">
        {platforms.map(({ value }) => {
          const row = orders.platforms.find(item => item.platform === value);
          return row && <li key={value} data-platform={value}>
            <PlatformBadge platform={value} />
            <div className="detail-list-value">
              <strong>{price(row.averageOrderPrice)}</strong>
              <small>{row.offerEarningsPerKm === null ? 'zł/km: brak danych' : perKm(row.offerEarningsPerKm)}</small>
            </div>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}
