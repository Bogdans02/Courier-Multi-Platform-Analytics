import { useEffect, useState } from 'react';

function elapsed(startedAt, now) {
  const total = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  return [Math.floor(total / 3600), Math.floor(total % 3600 / 60), total % 60]
    .map((part, index) => index === 0 ? part : String(part).padStart(2, '0')).join(':');
}

// Czas trwającej zmiany na przycisku ekranu Dziś, np. "4:41:20".
export default function ActiveShiftTimer({ startedAt }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span role="timer" className="shift-timer">{elapsed(startedAt, now)}</span>;
}
