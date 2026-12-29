import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { formatAmount, formatHours, formatWhole, plural } from '../utils/shiftFormat.js';
import { goalStatus } from '../utils/daySummary.js';
import { weekdayName } from '../utils/dateFormat.js';
import { hourlyRate } from '../utils/historySummary.js';

// Wynik wybranego dnia: główna kwota, cel i cztery liczby.
export default function DayResult({ day, isToday, summary, earnings, mode, fuelCost, goal }) {
  const net = mode === 'estimated_net';
  const dayName = isToday ? 'Dziś' : weekdayName(day);
  const { completeCount, incomplete } = summary;
  const goalLine = goalStatus({ goal, earnings, completeCount, incompleteCount: incomplete.length, isToday });

  if (!isToday && completeCount + incomplete.length === 0) {
    return <section className="day-result" aria-label="Wynik dnia">
      <p className="day-label">{dayName}</p>
      <p className="day-empty">Brak zmian</p>
    </section>;
  }

  const amount = completeCount > 0 ? formatAmount(earnings) : '0';
  const rate = hourlyRate(earnings, summary.durationSeconds);
  return <>
    <section className="day-result" aria-label="Wynik dnia">
      <div className="day-main">
        <div>
          <p className="day-label">{dayName}, {net ? 'szacowane netto' : 'brutto'}</p>
          {/* Dzień tylko ze zmianami bez kwot: zarobek jest nieznany, a nie zerowy. */}
          <p className={`day-amount${amount.length > 6 ? ' is-long' : ''}`}>
            {completeCount === 0 && incomplete.length > 0 ? '—' : <>{amount}<span>zł</span></>}
          </p>
        </div>
        {completeCount > 0 && <div className="day-side">
          {net && <p><span className="muted">brutto</span> {formatAmount(summary.grossEarnings)}</p>}
          {fuelCost > 0 && <p className="day-fuel">paliwo −{formatAmount(fuelCost)}</p>}
        </div>}
      </div>
      {goalLine && <p className={`day-goal${goalLine.reached ? ' is-reached' : ''}`}>
        {goalLine.reached && <Check size={18} strokeWidth={2} aria-hidden="true" />}{goalLine.text}
      </p>}
      {incomplete.length > 0 && <p className="day-incomplete">
        <span>{incomplete.length} {plural(incomplete.length, 'zmiana', 'zmiany', 'zmian')} bez kwot</span>
        <Link to={`/shifts/${incomplete[0].id}`} state={{ summary: true }}>Uzupełnij</Link>
      </p>}
    </section>
    {completeCount > 0 && <dl className="day-stats">
      <div><dd>{rate === null ? '—' : `${formatAmount(rate)} zł`}</dd><dt>na godzinę</dt></div>
      <div><dd>{summary.totalOrders}</dd><dt>{plural(summary.totalOrders, 'zamówienie', 'zamówienia', 'zamówień')}</dt></div>
      <div><dd>{formatHours(summary.durationSeconds)}</dd><dt>godzin</dt></div>
      <div><dd>{summary.distanceKm === null ? '—' : formatWhole(summary.distanceKm)}</dd><dt>km</dt></div>
    </dl>}
  </>;
}
