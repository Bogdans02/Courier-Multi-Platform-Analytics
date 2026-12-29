import { useMemo } from 'react';
import AnalyticsChart from './AnalyticsChart.jsx';
import { analyticsChartData, efficiencyTrend } from '../utils/analyticsFormat.js';

// Zarobek w czasie: tydzień i miesiąc według dni, "Całość" według miesięcy.
export default function AnalyticsEarningsChart({ details, selection, range }) {
  // useMemo, żeby wykres nie rysował się od nowa po przełączeniu innej części strony.
  const chart = useMemo(() => {
    const { kind, rows } = efficiencyTrend(details, selection, range);
    return analyticsChartData(kind, rows);
  }, [details, selection, range]);
  const title = selection.kind === 'all' ? 'Zarobek według miesięcy' : 'Zarobek według dni';
  return <section className="card analytics-chart-card">
    <h2 className="analytics-chart-title">{title}</h2>
    <p className="muted text-xs">{details.mode === 'estimated_net' ? 'Szacowane netto' : 'Brutto'} · według dnia rozpoczęcia zmiany.</p>
    {chart.values.some(value => value !== null)
      ? <AnalyticsChart title={`${title}, w PLN`} type="bar" {...chart} />
      : <p className="muted py-4 text-sm">Brak danych dla tego okresu.</p>}
  </section>;
}
