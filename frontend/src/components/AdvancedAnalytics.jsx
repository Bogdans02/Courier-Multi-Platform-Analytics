import { useState } from 'react';
import { getDetails, getOrders } from '../services/api/analytics.js';
import useAnalyticsData from '../hooks/useAnalyticsData.js';
import DashboardSummary from './DashboardSummary.jsx';
import AnalyticsEarningsChart from './AnalyticsEarningsChart.jsx';
import AnalyticsWaterfall from './AnalyticsWaterfall.jsx';
import AnalyticsPlatforms from './AnalyticsPlatforms.jsx';
import AnalyticsOrders from './AnalyticsOrders.jsx';
import AnalyticsEfficiency from './AnalyticsEfficiency.jsx';
import AnalyticsHeatmap from './AnalyticsHeatmap.jsx';

const loadDetails = (token, selection, signal, mode) =>
  getDetails(token, selection, 'all', signal, mode).then(({ details }) => details);
// Zamówienia są zawsze brutto, dlatego nie wysyłamy trybu.
const loadOrders = (token, selection, signal) =>
  getOrders(token, selection, signal).then(({ orders }) => orders);

function RequestStatus({ result, loadingText }) {
  if (result.status === 'loading') return <p role="status">{loadingText}</p>;
  if (result.status === 'error') return <div>
    <p role="alert">{result.message}</p>
    <button type="button" className="button-secondary mt-2" onClick={result.retry}>Spróbuj ponownie</button>
  </div>;
  return null;
}

// Treść dwóch zakładek. Oba zapytania startują od razu, więc przełączanie zakładek nie czeka na serwer.
export default function AdvancedAnalytics({ token, summary, mode, tab, onSessionExpired }) {
  const [platformMetric, setPlatformMetric] = useState('earnings');
  const selection = summary?.selection;
  const detailsResult = useAnalyticsData({ load: loadDetails, token, selection, mode, onSessionExpired });
  const ordersResult = useAnalyticsData({ load: loadOrders, token, selection, mode, onSessionExpired });
  if (!summary) return null;
  const details = detailsResult.data;
  const orders = ordersResult.data;

  if (tab === 'profitability') return <>
    <DashboardSummary summary={summary} />
    <RequestStatus result={detailsResult} loadingText="Wczytywanie wykresów..." />
    {details && <AnalyticsEarningsChart details={details} selection={selection} range={summary.availableRange} />}
    <AnalyticsWaterfall summary={summary} />
    {details && <AnalyticsPlatforms rows={details.platforms} mode={details.mode}
      metricKey={platformMetric} onMetricChange={setPlatformMetric} />}
  </>;

  return <>
    <RequestStatus result={ordersResult} loadingText="Wczytywanie zamówień..." />
    {orders && <AnalyticsOrders orders={orders} mode={mode} />}
    <section className="analytics-section" aria-labelledby="analytics-when-title">
      <h2 id="analytics-when-title" className="analytics-section-title">Kiedy wychodzić</h2>
      <RequestStatus result={detailsResult} loadingText="Wczytywanie wykresów..." />
      {details && <AnalyticsEfficiency details={details} />}
      {orders?.pricedOrderCount > 0 && <AnalyticsHeatmap cells={orders.valueHeatmap} />}
    </section>
  </>;
}
