import type { CSSProperties } from 'react';

// Deterministic layers avoid hydration differences and give the snowfall depth.
const flakes = Array.from({ length: 54 }, (_, index) => {
  const layer = index % 3;
  return {
    left: ((index * 37 + 11) % 100) + '%',
    size: (layer === 0 ? 3 + index % 3 : layer === 1 ? 8 + index % 5 : 14 + index % 7) + 'px',
    duration: (layer === 0 ? 26 + index % 9 : layer === 1 ? 19 + index % 7 : 12 + index % 6) + 's',
    delay: -(index * 2.31 % 34) + 's',
    drift: ((index % 7) - 3) * 24 + 'px',
    sway: 12 + index % 5 * 6 + 'px',
    opacity: layer === 0 ? .3 : layer === 1 ? .55 : .8,
    layer,
  };
});

export default function ChristmasSnowfall() {
  return <div className="christmas-snow" aria-hidden="true">
    {flakes.map((flake, index) => <span key={index} className="christmas-snowflake" data-layer={flake.layer} style={{
      left: flake.left, width: flake.size, height: flake.size, opacity: flake.opacity,
      animationDelay: flake.delay, animationDuration: flake.duration,
      '--snow-drift': flake.drift, '--snow-sway': flake.sway,
      '--snow-sway-duration': 4 + index % 6 + 's', '--snow-delay': flake.delay,
      '--snow-turn': (index % 2 ? 1 : -1) * (90 + index % 5 * 45) + 'deg',
    } as CSSProperties}>
      <span className="christmas-snow-sway">
        {flake.layer === 0 ? <span className="christmas-snow-grain" /> :
          <svg className="christmas-snow-crystal" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth={index % 2 ? 1.2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
            {[0, 60, 120, 180, 240, 300].map(angle => <path key={angle} transform={`rotate(${angle} 16 16)`} d={index % 2 ? 'M16 16V2M16 7L12 4M16 7L20 4M16 12L11 8M16 12L21 8' : 'M16 16V3M16 8L12 5M16 8L20 5M16 13L13 11M16 13L19 11'} />)}
          </svg>}
      </span>
    </span>)}
  </div>;
}
