import { useCallback, useEffect, useState } from 'react';
import { floatingTracking } from '../services/floatingTracking.js';

// Status usługi dostępu do autoodczytu zamówień. Użytkownik włącza ją w ustawieniach telefonu,
// więc status sprawdzamy ponownie po powrocie do aplikacji (focus/visibilitychange).
export default function ScreenReaderStatus() {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const { enabled } = await floatingTracking.isScreenReaderEnabled();
      setEnabled(enabled);
    } catch (error) { setError(error.message); }
  }, []);

  useEffect(() => {
    if (!floatingTracking.available) return undefined;
    let disposed = false;
    const run = () => { if (!disposed) refresh(); };
    run();
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      disposed = true;
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [refresh]);

  if (!floatingTracking.available) return null;

  return <section className="card space-y-3">
    <h2 className="font-semibold">Autoodczyt zamówień</h2>
    <p className="muted text-sm" role="status">
      {enabled ? 'Włączony — licznik może odczytać cenę i kilometry z ekranu zamówienia.'
        : 'Wyłączony — włącz w ustawieniach telefonu, aby licznik odczytywał zamówienia.'}
    </p>
    {!enabled && <button type="button" className="button-secondary w-full"
      onClick={() => floatingTracking.openAccessibilitySettings().catch((e) => setError(e.message))}>
      Włącz w ustawieniach telefonu
    </button>}
    {error && <p role="alert" className="text-red-400">{error}</p>}
  </section>;
}
