import { platforms } from './platformEntries.js';

// Only recorded platforms seed the summary. Earnings are filled from prices only when every
// order of that platform has a price; otherwise they stay empty for manual input.
export function entriesFromOrderEvents(events) {
  return platforms.flatMap(({ value }) => {
    const own = events.filter((event) => event.platform === value);
    if (!own.length) return [];
    const allPriced = own.every((event) => event.price != null && event.price !== '');
    // Sum in grosze to avoid floating-point errors such as 0.1 + 0.2.
    const earningsGross = allPriced
      ? (own.reduce((sum, event) => sum + Math.round(Number(event.price) * 100), 0) / 100).toFixed(2)
      : '';
    return [{ platform: value, earningsGross, ordersCount: String(own.length) }];
  });
}

// Manual ordersCount changes never generate or modify timestamps.
export function withOrderEvents(values, draft) {
  return draft?.hasDraft ? { ...values, orderEvents: draft.orderEvents } : values;
}
