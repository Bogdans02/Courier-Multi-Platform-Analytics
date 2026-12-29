import { formatWhole } from '../utils/shiftFormat.js';
import { weekdayName } from '../utils/dateFormat.js';

// Siedem dni tygodnia z zarobkiem. Dotknięcie dnia pokazuje jego wynik poniżej.
export default function WeekStrip({ days, today, selected, onSelect }) {
  return <div className="week-strip" role="group" aria-label="Dzień tygodnia">
    {days.map(({ day, weekday, number, amount, isFuture }) => <button key={day} type="button"
      className={`week-day${day === today ? ' is-today' : ''}`} disabled={isFuture} aria-pressed={day === selected}
      aria-label={`${weekdayName(day)}, ${number}: ${amount === null ? 'brak kwoty' : `${formatWhole(amount)} zł`}`}
      onClick={() => onSelect(day)}>
      <span className="week-day-name">{weekday}</span>
      <span className="week-day-number">{number}</span>
      <span className="week-day-amount">{amount === null ? '–' : formatWhole(amount)}</span>
    </button>)}
  </div>;
}
