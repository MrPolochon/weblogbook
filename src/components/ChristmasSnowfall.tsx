'use client';

import { useState, type CSSProperties } from 'react';

// Fixed values keep server rendering and hydration identical.
const flakes = Array.from({ length: 42 }, (_, index) => ({
  left: `${(index * 37 + 11) % 100}%`,
  size: `${3 + (index % 5) * 1.4}px`,
  delay: `${-(index * 1.7) % 21}s`,
  duration: `${13 + (index % 9) * 1.8}s`,
  drift: `${((index % 7) - 3) * 18}px`,
}));

export default function ChristmasSnowfall() {
  const [paused, setPaused] = useState(false);
  return <>
    <div className="christmas-snow" data-paused={paused} aria-hidden="true">
      {flakes.map((flake, index) => <span key={index} className="christmas-snowflake" style={{
        left: flake.left, width: flake.size, height: flake.size,
        animationDelay: flake.delay, animationDuration: flake.duration,
        '--snow-drift': flake.drift,
      } as CSSProperties} />)}
    </div>
    <button type="button" className="christmas-snow-control" aria-pressed={!paused}
      onClick={() => setPaused(value => !value)}>
      <span aria-hidden="true">❄</span> {paused ? 'Activer la neige' : 'Mettre la neige en pause'}
    </button>
  </>;
}
