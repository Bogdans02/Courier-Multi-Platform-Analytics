import { shortWeekday, warsawDay } from './dateFormat.js';
import { platforms } from './platformEntries.js';

const cents = (value) => Math.round(Number(value) * 100);

// Zarobek dnia liczy backend, już w wybranym trybie (netto albo brutto).
export function dayEarnings(trend, day) {
  return trend.find(({ key }) => key === day)?.totalEarnings ?? '0.00';
}

// Podsumowanie jednego dnia ("RRRR-MM-DD"). Zmiana należy do dnia, w którym się zaczęła, tak jak w Analizie.
export function daySummary(shifts, day, now = new Date()) {
  const completed = shifts.filter((shift) => shift.status === 'completed'
    && new Date(shift.startedAt) <= now && warsawDay(shift.startedAt) === day);
  const included = completed.filter((shift) => shift.platformEntries.length > 0);
  const withDistance = included.filter((shift) => shift.distanceKm !== null);
  return {
    completeCount: included.length,
    // Zmiany bez wpisanych kwot nie wchodzą do sum, ekran tylko prosi o ich uzupełnienie.
    incomplete: completed.filter((shift) => shift.platformEntries.length === 0),
    grossEarnings: (included.reduce((sum, shift) => sum + cents(shift.totalEarnings), 0) / 100).toFixed(2),
    totalOrders: included.reduce((sum, shift) => sum + shift.totalOrders, 0),
    durationSeconds: included.reduce((sum, shift) => sum + shift.durationSeconds, 0),
    distanceKm: withDistance.length ? (withDistance.reduce((sum, shift) => sum + cents(shift.distanceKm), 0) / 100).toFixed(2) : null,
    entries: included.flatMap((shift) => shift.platformEntries),
  };
}

// Kwoty i zamówienia platform z wpisów zmian, od największej kwoty. Platform bez wyniku nie pokazujemy.
// Netto platformy = brutto × (1 − stawka potrąceń); przy brutto stawka wynosi 0.
export function platformsOfDay(entries, deductionRate = 0) {
  return platforms.map(({ value, label }) => {
    const own = entries.filter((entry) => entry.platform === value);
    const gross = own.reduce((sum, entry) => sum + cents(entry.earningsGross), 0);
    return {
      platform: value,
      label,
      amount: Math.round(gross * (1 - Number(deductionRate))) / 100,
      orders: own.reduce((sum, entry) => sum + entry.ordersCount, 0),
    };
  }).filter(({ amount, orders }) => amount > 0 || orders > 0).sort((a, b) => b.amount - a.amount);
}

// Siedem dni tygodnia od poniedziałku. from to początek tygodnia z backendu, today to dzisiejszy dzień.
export function weekDays(trend, from, today) {
  const date = new Date(`${warsawDay(from)}T00:00:00Z`);
  return Array.from({ length: 7 }, () => {
    const day = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() + 1);
    const row = trend.find(({ key }) => key === day);
    return {
      day,
      weekday: shortWeekday(day),
      number: Number(day.slice(8)),
      // Brak zmian to co innego niż zarobek 0 zł.
      amount: row?.shiftCount > 0 ? Number(row.totalEarnings) : null,
      isFuture: day > today,
    };
  });
}

// Tekst celu dziennego. Bez celu albo dla minionego dnia bez zmian nic nie pokazujemy.
export function goalStatus({ goal, earnings, completeCount, incompleteCount, isToday }) {
  const target = Number(goal);
  if (!(target > 0) || (!isToday && completeCount + incompleteCount === 0)) return null;
  const amount = `${target.toLocaleString('pl-PL')} zł`;
  // Same zmiany bez kwot: nie znamy zarobku, więc nie podajemy procentu.
  if (completeCount === 0 && incompleteCount > 0) return { reached: false, text: `Cel ${amount}` };
  if (Number(earnings) >= target) return { reached: true, text: `Cel ${amount} osiągnięty` };
  return { reached: false, text: `${Math.floor(Number(earnings) * 100 / target)}% celu ${amount}` };
}
