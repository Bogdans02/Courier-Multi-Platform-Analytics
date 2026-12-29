import { useState } from 'react';
import { Clock } from 'lucide-react';
import { analyticsLabel } from '../utils/analyticsFormat.js';
import { formatMoney } from '../utils/shiftFormat.js';

const shortWeekdays = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];
const LOW_DATA_LIMIT = 2;
const hourLabel = hour => `${String(hour).padStart(2, '0')}:00`;
const isLowData = cell => cell.pricedOrderCount > 0 && cell.pricedOrderCount <= LOW_DATA_LIMIT;

function describe(cell) {
  if (cell.pricedOrderCount === 0) return `brak ceny · ${cell.orderCount} zam.`;
  return `średnio ${formatMoney(cell.averageOrderPrice)} · ${cell.orderCount} zam., z ceną: ${cell.pricedOrderCount}`
    + (isLowData(cell) ? ' · mało danych' : '');
}

// Mapa średniej ceny zamówienia: godziny w wierszach, dni tygodnia w kolumnach.
export default function AnalyticsHeatmap({ cells }) {
  const [selected, setSelected] = useState(null);
  const hours = cells.map(cell => cell.hour);
  const firstHour = Math.min(...hours);
  const rows = Array.from({ length: Math.max(...hours) - firstHour + 1 }, (_, index) => firstHour + index);
  // Komórki z 1-2 cenami nie dostają koloru i nie liczą się do maksimum, bo jedno drogie zamówienie zepsułoby skalę.
  const max = Math.max(0, ...cells.filter(cell => cell.pricedOrderCount > LOW_DATA_LIMIT)
    .map(cell => Number(cell.averageOrderPrice)));
  const label = cell => `${analyticsLabel('weekdays', { key: cell.weekday })}, ${hourLabel(cell.hour)}–${hourLabel(cell.hour + 1)}`;

  function renderCell(hour, weekday) {
    const cell = cells.find(item => item.hour === hour && item.weekday === weekday);
    if (!cell) return <td key={weekday}><span className="sr-only">brak zamówień</span></td>;
    const priced = cell.pricedOrderCount > 0;
    const low = isLowData(cell);
    // Najwyżej 45% koloru, żeby jasny tekst był czytelny także w najdroższej komórce.
    const color = priced && !low && max > 0 ? Math.round(45 * Number(cell.averageOrderPrice) / max) : 0;
    return <td key={weekday}>
      <button type="button" className={`analytics-heatmap-cell ${low ? 'is-low' : ''}`}
        style={{ backgroundColor: `color-mix(in srgb, var(--color-accent) ${color}%, transparent)` }}
        aria-label={`${label(cell)}: ${describe(cell)}`} aria-pressed={selected === cell}
        onClick={() => setSelected(cell)}>
        {priced ? Math.round(Number(cell.averageOrderPrice)) : '—'}
      </button>
    </td>;
  }

  return <div className="card analytics-chart-card">
    <h3 className="analytics-chart-title flex items-center gap-2"><Clock size={18} aria-hidden="true" />Średnia cena według dnia i godziny</h3>
    <p className="muted text-xs">Brutto, w pełnych złotych · według godziny przyjęcia zamówienia.</p>
    <table className="analytics-heatmap">
      <thead><tr>
        <th className="analytics-heatmap-corner"><span className="sr-only">Godzina</span></th>
        {shortWeekdays.map(day => <th key={day} scope="col">{day}</th>)}
      </tr></thead>
      <tbody>{rows.map(hour => <tr key={hour}>
        <th scope="row">{hourLabel(hour)}</th>
        {shortWeekdays.map((_, index) => renderCell(hour, index + 1))}
      </tr>)}</tbody>
    </table>
    <p className="analytics-heatmap-selection text-sm" role="status" aria-atomic="true">
      {selected ? <><strong>{label(selected)}</strong><span>{describe(selected)}</span></>
        : 'Dotknij komórki, aby zobaczyć dokładną cenę i liczbę zamówień.'}
    </p>
    <div className="analytics-heatmap-legend muted text-xs">
      <span className="analytics-heatmap-legend-item">taniej <span className="analytics-heatmap-legend-bar" aria-hidden="true" /> drożej</span>
      <span className="analytics-heatmap-legend-item"><span className="analytics-heatmap-legend-low" aria-hidden="true" /> mało danych (1–2 ceny)</span>
      <span>— brak ceny</span>
    </div>
  </div>;
}
