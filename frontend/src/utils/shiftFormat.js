// Kwoty, dystans i czas trwania. Daty i godziny są w dateFormat.js.

export function formatDistance(value) {
  return value === null ? 'Nie podano' : `${Number(value).toLocaleString('pl-PL')} km`;
}

export function formatCompactDuration(seconds) {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return `${Math.floor(minutes / 60)} godz. ${minutes % 60} min`;
}

// "9:17"
export function formatHours(seconds) {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

// "10 h 11 min"
export function formatShortDuration(seconds) {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// "383,72", gdy "zł" stoi obok osobno.
export function formatAmount(value) {
  return Number(value).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// "384", pełne złote albo kilometry.
export function formatWhole(value) {
  return Number(value).toLocaleString('pl-PL', { maximumFractionDigits: 0 });
}

// Polska odmiana po liczbie: 1 zmiana, 2 zmiany, 5 zmian, 12 zmian, 22 zmiany.
export function plural(count, one, few, many) {
  if (count === 1) return one;
  const last = count % 10;
  const lastTwo = count % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}

export function formatMoney(value) {
  return Number(value).toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' });
}

// Czas lokalny w formacie pola datetime-local, tylko do minuty: "2026-10-10T10:00".
export function toLocalDateTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
