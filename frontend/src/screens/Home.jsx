import { useEffect, useState } from 'react';
import { getSummary, getDetails } from '../services/api/analytics.js';
import { getShifts, getActiveShift } from '../services/api/shifts.js';
import { getSettings } from '../services/api/settings.js';
import useEarningsMode from '../hooks/useEarningsMode.js';
import { dayEarnings, daySummary, platformsOfDay, weekDays } from '../utils/daySummary.js';
import { monthName, warsawDay } from '../utils/dateFormat.js';
import { formatWhole } from '../utils/shiftFormat.js';
import { fuelCostOf } from '../utils/waterfall.js';
import WeekStrip from '../components/WeekStrip.jsx';
import DayResult from '../components/DayResult.jsx';
import DayPlatforms from '../components/DayPlatforms.jsx';
import RecentShifts from '../components/RecentShifts.jsx';
import HomeActions from '../components/HomeActions.jsx';

export default function Home({ session, onSessionExpired }) {
  // Jeden tryb kwot dla całego ekranu: netto, gdy jest profil netto, inaczej brutto.
  const { mode, settingsError } = useEarningsMode(session.token, onSessionExpired);
  const [result, setResult] = useState({ status: 'loading' });
  const [reload, setReload] = useState(0);
  // null = dzisiaj, dopóki kurier nie wybierze innego dnia.
  const [selectedDay, setSelectedDay] = useState(null);
  useEffect(() => {
    if (mode === null) return;
    const controller = new AbortController();
    Promise.all([getSummary(session.token, 'current_week', controller.signal, mode),
      getDetails(session.token, 'current_week', 'all', controller.signal, mode),
      getShifts(session.token, controller.signal), getActiveShift(session.token, controller.signal),
      getSettings(session.token, controller.signal)])
      .then(([{ summary }, { details }, { shifts }, { shift }, { settings }]) => {
        if (!controller.signal.aborted) setResult({ status: 'success', summary, details, shifts, active: shift, settings });
      }).catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) onSessionExpired();
        else setResult({ status: 'error', message: error.message });
      });
    return () => controller.abort();
  }, [session.token, onSessionExpired, reload, mode]);

  const { status, summary, details, shifts, active, settings } = result;
  const today = warsawDay(new Date());
  const day = selectedDay ?? today;
  const dayData = status === 'success' ? daySummary(shifts, day) : null;

  return <div className="home-screen">
    <header className="home-header">
      <h1>{monthName(day)}</h1>
      {summary && <span>tydzień: {formatWhole(summary.totalEarnings)} zł</span>}
    </header>
    {settingsError && <p role="status">Nie udało się odczytać ustawień. Kwoty są brutto.</p>}
    {status === 'loading' && <p role="status">Wczytywanie...</p>}
    {status === 'error' && <div className="space-y-3">
      <p role="alert">{result.message}</p>
      <button type="button" className="button-secondary" onClick={() => { setResult({ status: 'loading' }); setReload((value) => value + 1); }}>Spróbuj ponownie</button>
    </div>}
    {status === 'success' && <>
      <WeekStrip days={weekDays(details.trend, summary.from, today)} today={today} selected={day} onSelect={setSelectedDay} />
      <DayResult day={day} isToday={day === today} summary={dayData} mode={mode} goal={settings.dailyGoal}
        earnings={dayEarnings(details.trend, day)} fuelCost={fuelCostOf(dayData.distanceKm, settings)} />
      <DayPlatforms platforms={platformsOfDay(dayData.entries, mode === 'estimated_net' ? settings.deductionRate : 0)} />
      <RecentShifts shifts={shifts} mode={mode} />
    </>}
    {status !== 'loading' && <HomeActions activeShift={active} />}
  </div>;
}
