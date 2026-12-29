import { Link } from 'react-router';
import { shiftEarnings } from '../utils/earningsMode.js';
import { hourlyRate } from '../utils/historySummary.js';
import { formatDay, shortWeekday, warsawDay } from '../utils/dateFormat.js';
import { formatAmount, formatShortDuration } from '../utils/shiftFormat.js';

function ShiftRow({ shift, mode }) {
  const complete = shift.platformEntries.length > 0;
  const { amount } = shiftEarnings(shift, mode);
  const rate = hourlyRate(amount, shift.durationSeconds);
  const day = warsawDay(shift.startedAt);
  // Zmiana bez kwot otwiera od razu formularz uzupełnienia.
  return <Link to={`/shifts/${shift.id}`} state={complete ? undefined : { summary: true }} className="shift-row">
    <span className="shift-row-day"><strong>{Number(day.slice(8))}</strong><small aria-hidden="true">{shortWeekday(day)}</small>
      <span className="sr-only">{formatDay(day)}</span></span>
    <span className="shift-row-info">
      <span>{formatShortDuration(shift.durationSeconds)}{complete ? `, ${shift.totalOrders} zam.` : ''}</span>
      {complete ? <span className="shift-row-dots" aria-hidden="true">
        {shift.platformEntries.map(({ platform }) => <span key={platform} className={`platform-dot platform-${platform}`} />)}
      </span> : <small>bez kwot</small>}
    </span>
    {complete ? <span className="shift-row-amount"><strong>{formatAmount(amount)} zł</strong>
      <small>{rate === null ? '—' : formatAmount(rate)} zł/h</small></span>
      : <span className="shift-row-action">Uzupełnij</span>}
  </Link>;
}

// Dwie najnowsze zakończone zmiany, także dzisiejsze, bez względu na wybrany dzień tygodnia.
export default function RecentShifts({ shifts, mode }) {
  return <section aria-labelledby="recent-title">
    <div className="recent-heading">
      <h2 id="recent-title" className="home-title">Ostatnie zmiany</h2>
      {shifts.length > 0 && <Link to="/history">Wszystkie</Link>}
    </div>
    {shifts.length === 0 ? <p className="recent-empty">Zacznij pierwszą zmianę</p>
      : shifts.slice(0, 2).map((shift) => <ShiftRow key={shift.id} shift={shift} mode={mode} />)}
  </section>;
}
