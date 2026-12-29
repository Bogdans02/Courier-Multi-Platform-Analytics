import { useEffect, useRef } from 'react';
import Chart from 'chart.js/auto';
import { analyticsAxisLabel } from '../utils/analyticsFormat.js';

// Chart.js rysuje na canvasie i nie widzi CSS, więc kolory i czcionkę czytam ze zmiennych z index.css.
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export default function AnalyticsChart({ title, type = 'bar', labels, values, unit = 'PLN' }) {
  const canvas = useRef(null);

  useEffect(() => {
    const accent = cssVar('--color-accent');
    const text = cssVar('--color-text');
    const muted = cssVar('--color-text-muted');
    // Ta sama czcionka co w aplikacji i minimum 12px dla wszystkich napisów na wykresie.
    Chart.defaults.font.family = cssVar('--font-sans');
    Chart.defaults.font.size = 12;
    const chart = new Chart(canvas.current, {
      type,
      data: {
        labels,
        datasets: [{
          label: unit,
          data: values,
          borderColor: accent,
          backgroundColor: accent,
          borderWidth: type === 'line' ? 2 : 0,
          borderRadius: type === 'bar' ? 3 : 0,
          maxBarThickness: 46,
          pointRadius: 3,
          pointBackgroundColor: accent,
          pointBorderColor: accent,
          tension: 0.3,
          fill: false,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 8, right: 4 } },
        animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 },
        locale: 'pl-PL',
        plugins: { legend: { display: false }, tooltip: { backgroundColor: cssVar('--color-surface-raised'), titleColor: text, bodyColor: text, padding: 12, cornerRadius: 12 } },
        scales: {
          x: { grid: { display: false }, ticks: { color: muted, maxTicksLimit: 7, maxRotation: 0, callback: function (value) {
            return analyticsAxisLabel(this.getLabelForValue(value));
          } }, border: { display: false } },
          y: { beginAtZero: true, grid: { color: cssVar('--color-line') }, border: { display: false }, ticks: { color: muted, maxTicksLimit: 4 }, title: { display: true, text: unit, color: muted } },
        },
      },
    });
    return () => chart.destroy();
  }, [type, labels, values, unit]);

  return (
    <div className="relative w-full analytics-chart">
      <canvas ref={canvas} role="img" aria-label={title} />
    </div>
  );
}
