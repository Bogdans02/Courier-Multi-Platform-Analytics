import { httpError } from '../utils/httpError.js';

const platforms = ['glovo', 'bolt_food', 'uber_eats', 'pyszne_pl', 'wolt', 'other'];

export function validatePlatformEntries(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > platforms.length) {
    throw httpError(400, 'Dodaj od jednej do sześciu platform.');
  }
  const selected = new Set();
  return entries.map((entry) => {
    if (!platforms.includes(entry?.platform)) throw httpError(400, 'Wybierz poprawną platformę.');
    if (selected.has(entry.platform)) throw httpError(400, 'Każda platforma może wystąpić tylko raz w zmianie.');
    selected.add(entry.platform);
    const { earningsGross, ordersCount } = entry;
    if ((typeof earningsGross !== 'string' && typeof earningsGross !== 'number')
      || !/^\d{1,10}(\.\d{1,2})?$/.test(String(earningsGross))) {
      throw httpError(400, 'Podaj nieujemny zarobek, maksymalnie z dwoma miejscami po przecinku.');
    }
    if ((typeof ordersCount !== 'string' && typeof ordersCount !== 'number')
      || !/^\d+$/.test(String(ordersCount)) || Number(ordersCount) > 2147483647) {
      throw httpError(400, 'Liczba zamówień musi być nieujemną liczbą całkowitą do 2147483647.');
    }
    return { platform: entry.platform, earningsGross: String(earningsGross), ordersCount: Number(ordersCount) };
  });
}

export function validateShiftId(value) {
  const id = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw httpError(400, 'Niepoprawny identyfikator zmiany.');
  }
  return id;
}

// Miesiąc historii w formacie RRRR-MM, np. 2026-11. Brak parametru oznacza wszystkie zmiany.
export function validateMonth(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw httpError(400, 'Podaj miesiąc w formacie RRRR-MM.');
  }
  return value;
}

function parseTime(value) {
  // API accepts explicit UTC times, avoiding ambiguous local dates.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw httpError(400, 'Podaj poprawną datę i godzinę rozpoczęcia oraz zakończenia.');
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
    throw httpError(400, 'Podaj poprawną datę i godzinę rozpoczęcia oraz zakończenia.');
  }
  return date;
}

export function validateShiftUpdate(body) {
  const startedAt = parseTime(body?.startedAt);
  const endedAt = parseTime(body?.endedAt);
  if (endedAt <= startedAt) {
    throw httpError(400, 'Zakończenie zmiany musi być późniejsze niż rozpoczęcie.');
  }
  let distanceKm = body.distanceKm ?? null;
  if (distanceKm !== null) {
    if ((typeof distanceKm !== 'string' && typeof distanceKm !== 'number')
      || !/^\d{1,8}(\.\d{1,2})?$/.test(String(distanceKm))) {
      throw httpError(400, 'Podaj nieujemny dystans, maksymalnie z dwoma miejscami po przecinku.');
    }
    distanceKm = String(distanceKm);
  }
  // Bez dystansu nie ma źródła. Z dystansem domyślnie 'manual' — GPS musi podać źródło jawnie.
  let distanceSource = distanceKm === null ? null : (body.distanceSource ?? 'manual');
  if (distanceSource !== null && distanceSource !== 'manual' && distanceSource !== 'gps') {
    throw httpError(400, 'Źródło dystansu musi być ręczne albo z GPS.');
  }
  const platformEntries = validatePlatformEntries(body.platformEntries);
  const orderEvents = body.orderEvents === undefined ? undefined : validateOrderEvents(body.orderEvents);
  return { startedAt, endedAt, distanceKm, distanceSource, platformEntries, orderEvents };
}

// Opcjonalna kwota (cena albo dystans): nieujemna, maks. dwa miejsca po przecinku. Null przechodzi.
function validateMoneyLike(value, message) {
  if (value === undefined || value === null) return null;
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d{1,8}(\.\d{1,2})?$/.test(String(value))) {
    throw httpError(400, message);
  }
  return String(value);
}

// Pojedyncze zamówienie dodawane w trakcie aktywnej zmiany: cena i dystans są opcjonalne.
export function validateNewOrder(body) {
  if (!platforms.includes(body?.platform)) throw httpError(400, 'Wybierz poprawną platformę.');
  const price = validateMoneyLike(body.price, 'Podaj nieujemną cenę, maksymalnie z dwoma miejscami po przecinku.');
  const distanceKm = validateMoneyLike(body.distanceKm, 'Podaj nieujemny dystans, maksymalnie z dwoma miejscami po przecinku.');
  // Brak czasu oznacza "teraz" — zegar serwera ustawia go przy zapisie.
  const clickedAt = body.clickedAt === undefined ? null : parseTime(body.clickedAt);
  return { platform: body.platform, price, distanceKm, clickedAt };
}

export function validateOrderEvents(events) {
  if (!Array.isArray(events)) throw httpError(400, 'Zdarzenia zamówień muszą być listą.');
  return events.map((event) => {
    if (!platforms.includes(event?.platform)) throw httpError(400, 'Wybierz poprawną platformę zdarzenia.');
    const clickedAt = parseTime(event.clickedAt);
    // Cena i dystans są opcjonalne — ręczne +1 ich nie ma, autoodczyt może mieć.
    const price = validateMoneyLike(event.price, 'Podaj nieujemną cenę, maksymalnie z dwoma miejscami po przecinku.');
    const distanceKm = validateMoneyLike(event.distanceKm, 'Podaj nieujemny dystans, maksymalnie z dwoma miejscami po przecinku.');
    return { platform: event.platform, clickedAt, price, distanceKm };
  });
}
