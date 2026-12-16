import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { finishShift, getActiveShift, startShift } from '../services/api/shifts.js';
import { getSettings } from '../services/api/settings.js';
import { formatCompactDuration } from '../utils/shiftFormat.js';
import { formatDateTime } from '../utils/dateFormat.js';
import PlatformBadge from '../components/PlatformBadge.jsx';
import { Package, Play, Square } from 'lucide-react';
import FloatingTrackingControl from '../components/FloatingTrackingControl.jsx';
import GpsTrackingStatus from '../components/GpsTrackingStatus.jsx';
import { floatingTracking } from '../services/floatingTracking.js';

function timerText(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor(total % 3600 / 60), total % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

export default function ActiveShift({ session, onSessionExpired }) {
  const [shift, setShift] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [trackingPending, setTrackingPending] = useState(false);
  const [error, setError] = useState('');
  // Informacja (nie błąd) o zapisie ekranu — odmowa zgody nie przerywa zmiany.
  const [captureNote, setCaptureNote] = useState('');
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now);
  // Aktywne platformy kuriera — do zbudowania przycisków licznika; null = wszystkie.
  const [activePlatforms, setActivePlatforms] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();
    getActiveShift(session.token, controller.signal)
      .then(({ shift }) => { setShift(shift); setError(''); setLoading(false); })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) onSessionExpired();
        else { setError(error.message); setLoading(false); }
      });
    // Ustawienia czytamy osobno; błąd nie blokuje zmiany — licznik zrobi fallback na wszystkie platformy.
    getSettings(session.token, controller.signal)
      .then(({ settings }) => { if (!controller.signal.aborted) setActivePlatforms(settings.activePlatforms); })
      .catch(() => { /* zostaje null = wszystkie platformy */ });
    return () => controller.abort();
  }, [session.token, onSessionExpired, reload]);

  useEffect(() => {
    if (!shift) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [shift]);

  async function act() {
    setPending(true);
    setError('');
    try {
      if (shift) {
        await floatingTracking.stopTracking();
        await floatingTracking.stopGps();
        await floatingTracking.stopScreenCapture();
        const { shift: completed } = await finishShift(session.token, shift.id);
        navigate(`/shifts/${completed.id}`, { state: { summary: true } });
      } else {
        const { shift: active } = await startShift(session.token);
        setShift(active);
        setNow(Date.now());
        setCaptureNote('');
        // GPS startuje razem ze zmianą tylko gdy jest zgoda; brak zgody nie blokuje zmiany — km wpisze się ręcznie.
        try {
          const { granted } = await floatingTracking.canUseLocation();
          if (granted) await floatingTracking.startGps(session, active.id);
        } catch { /* kilometraż zostanie ręczny */ }
        // Po GPS: zgoda na zapis ekranu (autoodczyt zamówień). Odmowa nie przerywa zmiany — zamówienia dodasz ręcznie.
        try {
          const capture = await floatingTracking.startScreenCapture(session, active.id);
          if (floatingTracking.available && !capture.active) {
            setCaptureNote('Autoodczyt zamówień niedostępny: brak zgody na zapis ekranu. Zamówienia dodasz ręcznie.');
          }
        } catch {
          setCaptureNote('Autoodczyt zamówień niedostępny: brak zgody na zapis ekranu. Zamówienia dodasz ręcznie.');
        }
      }
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else {
        setError(error.message);
        // Reload the persisted state after a lost response or an already finished shift.
        setReload((value) => value + 1);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-heading"><h1>Zmiana</h1></div>
      {loading ? <p role="status">Wczytywanie zmiany...</p> : (
        <>
          <section className="timer-panel" aria-label="Stan zmiany">
            <p className={`timer-status ${shift ? 'is-active' : ''}`}><span className="status-dot" />{shift ? 'Aktywna zmiana' : 'Gotowy do pracy'}</p>
            <div className={`timer-ring ${shift ? 'running' : ''}`}>
              <p className="timer-value mt-2" role="timer" aria-label="Czas aktywnej zmiany">
                {timerText(shift ? (now - new Date(shift.startedAt).getTime()) / 1000 : 0)}
              </p>
              <p className="muted mt-2 text-sm">Czas pracy</p>
            </div>
            {shift && <p className="muted text-xs">Rozpoczęcie: {formatDateTime(shift.startedAt)}</p>}
          <button type="button" disabled={pending || trackingPending || !!error} onClick={act}
            className={`mt-6 w-full ${shift ? 'button-danger' : 'button-primary'}`}>
            {shift ? <Square size={22} strokeWidth={1.8} aria-hidden="true" /> : <Play size={22} strokeWidth={1.8} aria-hidden="true" />}
            {pending ? 'Proszę czekać...' : shift ? 'Zakończ zmianę' : 'Rozpocznij zmianę'}
          </button>
          </section>
          {shift && <GpsTrackingStatus session={session} shiftId={shift.id} />}
          {shift && <FloatingTrackingControl session={session} shiftId={shift.id} activePlatforms={activePlatforms} disabled={pending} onBusyChange={setTrackingPending} />}
          {shift && captureNote && <p className="muted text-sm" role="status">{captureNote}</p>}
          {shift && <section className="card space-y-4">
            <h2 className="font-semibold">Bieżąca zmiana</h2>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div><dt className="muted text-xs">Status</dt><dd className="mt-1 text-emerald-300">Aktywna</dd></div>
              <div><dt className="muted text-xs">Czas pracy</dt><dd className="mt-1">{formatCompactDuration((now - new Date(shift.startedAt).getTime()) / 1000)}</dd></div>
            </dl>
            <div className="shift-platform-note"><Package size={22} strokeWidth={1.8} aria-hidden="true" /><div><h3 className="mb-2 text-sm font-semibold">Platformy w tej zmianie</h3>
              {shift.platformEntries.length ? <div className="flex flex-wrap gap-2">{shift.platformEntries.map(({ platform }) => <PlatformBadge key={platform} platform={platform} />)}</div>
                : <p className="muted text-xs">Platformy i wyniki uzupełnisz po zakończeniu zmiany.</p>}
            </div></div>
          </section>}
        </>
      )}
      {error && <div><p role="alert" className="text-red-400">{error}</p>
        <button type="button" disabled={pending} onClick={() => { setLoading(true); setReload((value) => value + 1); }} className="button-secondary mt-2">Spróbuj ponownie</button>
      </div>}
      <p className="text-center"><Link to="/history" className="text-link">Zobacz historię zmian →</Link></p>
    </>
  );
}
