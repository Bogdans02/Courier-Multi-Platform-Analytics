import { Link } from 'react-router';
import { Play } from 'lucide-react';
import ActiveShiftTimer from './ActiveShiftTimer.jsx';

// Przyciski ekranu Dziś, przypięte nad menu, żeby start zmiany był zawsze pod palcem.
export default function HomeActions({ activeShift }) {
  return <div className="home-actions"><div className="home-actions-inner">
    <Link to="/shifts/active" className="home-action-main">
      {activeShift ? <><span className="active-shift-dot" aria-hidden="true" />Zmiana trwa <ActiveShiftTimer startedAt={activeShift.startedAt} /></>
        : <><Play size={16} fill="currentColor" strokeWidth={0} aria-hidden="true" />Rozpocznij zmianę</>}
    </Link>
    <Link to="/expenses/new" state={{ from: '/' }} className="home-action-expense">+ Koszt</Link>
  </div></div>;
}
