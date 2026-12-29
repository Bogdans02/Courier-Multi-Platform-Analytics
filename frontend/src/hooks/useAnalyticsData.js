import { useEffect, useState } from 'react';

// Pobiera jeden zestaw danych analizy dla wybranego okresu. Każde wywołanie ma własny stan,
// więc błąd jednego zapytania nie zasłania wyników drugiego.
// "load" musi być stałą funkcją spoza komponentu, inaczej zapytanie powtarzałoby się po każdym renderze.
export default function useAnalyticsData({ load, token, selection, mode, onSessionExpired }) {
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState({ key: '', status: 'loading' });
  const calendar = selection?.kind;
  const anchor = selection?.anchor;
  const asOf = selection?.asOf;
  const key = JSON.stringify([token, calendar, anchor, asOf, mode, reload]);
  useEffect(() => {
    if (!calendar || !asOf) return;
    const controller = new AbortController();
    load(token, { calendar, anchor, asOf }, controller.signal, mode)
      .then(data => {
        if (!controller.signal.aborted) setResult({ key, status: 'success', data });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error.status === 401) onSessionExpired();
        else setResult({ key, status: 'error', message: error.message });
      });
    return () => controller.abort();
  }, [load, token, calendar, anchor, asOf, mode, key, onSessionExpired]);
  return { ...(result.key === key ? result : { status: 'loading' }), retry: () => setReload(value => value + 1) };
}
