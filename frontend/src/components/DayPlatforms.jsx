import { formatAmount } from '../utils/shiftFormat.js';

// Udział platform w zarobku dnia: jeden pasek i lista od największej kwoty.
export default function DayPlatforms({ platforms }) {
  if (platforms.length === 0) return null;
  const paid = platforms.filter(({ amount }) => amount > 0);
  return <section className="day-platforms" aria-labelledby="platforms-title">
    <h2 id="platforms-title" className="home-title">Platformy</h2>
    {paid.length > 0 && <div className="platform-bar" aria-hidden="true">
      {paid.map(({ platform, amount }) => <span key={platform} className={`platform-${platform}`} style={{ flexGrow: amount }} />)}
    </div>}
    <ul className="platform-list">
      {platforms.map(({ platform, label, amount, orders }) => <li key={platform}>
        <span className={`platform-dot platform-${platform}`} aria-hidden="true" />
        <div><strong>{formatAmount(amount)} zł</strong><small>{label}, {orders} zam.</small></div>
      </li>)}
    </ul>
  </section>;
}
