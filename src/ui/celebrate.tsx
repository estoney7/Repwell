import { useEffect, useMemo, useState } from 'react';
import { reducedMotion } from './motion';

/**
 * Finish workout moment: plates slide onto a bar, it lifts, and confetti bursts in the
 * accent colour. About 2 seconds, never blocks taps, and skipped with Reduce Motion.
 */
export function FinishCelebration({ prs = 0 }: { prs?: number }) {
  const [on, setOn] = useState(() => !reducedMotion());
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), 2300);
    return () => clearTimeout(t);
  }, [on]);
  // Fixed random spread for the confetti, made once per finish.
  const bits = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => {
        const a = (i / 34) * Math.PI * 2 + Math.random() * 0.3;
        const d = 110 + Math.random() * 120;
        return {
          x: Math.cos(a) * d,
          y: Math.sin(a) * d * 0.8 - 40,
          r: Math.round(Math.random() * 540 - 270),
          c: i % 3,
          w: 5 + Math.round(Math.random() * 5),
          delay: Math.round(Math.random() * 80)
        };
      }),
    []
  );
  if (!on) return null;
  return (
    <div className="celebrate" aria-hidden="true" onClick={() => setOn(false)}>
      <div className="cb-stage">
        <svg className="cb-bar" viewBox="0 0 240 80" width="240" height="80">
          <rect className="cb-shaft" x="10" y="37" width="220" height="6" rx="3" />
          <rect className="cb-collar" x="62" y="30" width="6" height="20" rx="2" />
          <rect className="cb-collar" x="172" y="30" width="6" height="20" rx="2" />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect className={`cb-plate l p${i}`} x={52 - i * 11} y={12 + i * 5} width="9" height={56 - i * 10} rx="3" />
              <rect className={`cb-plate r p${i}`} x={179 + i * 11} y={12 + i * 5} width="9" height={56 - i * 10} rx="3" />
            </g>
          ))}
        </svg>
        <div className="cb-burst">
          {bits.map((b, i) => (
            <span
              key={i}
              className={`cb-bit c${b.c}`}
              style={{ ['--x' as string]: `${b.x}px`, ['--y' as string]: `${b.y}px`, ['--r' as string]: `${b.r}deg`, width: b.w, height: b.w * 1.8, animationDelay: `${760 + b.delay}ms` }}
            />
          ))}
        </div>
        <div className="cb-text">
          Workout done
          {prs > 0 && <span>{prs === 1 ? '1 new record' : `${prs} new records`}</span>}
        </div>
      </div>
    </div>
  );
}
