import { useMemo, useState } from 'react';
import { Compass } from 'lucide-react';
import { useInView } from '../../shared/hooks/useInView';
import { useSpringArray } from '../../shared/hooks/useSpring';
import type { RoundSummary } from '../../shared/api/types';

interface CircuitDnaRadarProps {
  rounds: RoundSummary[];
  selectedRound: RoundSummary;
  motionEnabled: boolean;
}

export function CircuitDnaRadar({ rounds, selectedRound, motionEnabled }: CircuitDnaRadarProps) {
  const [dnaHoverKey, setDnaHoverKey] = useState<string | null>(null);
  const { ref: dnaRef, inView: dnaInView } = useInView<SVGSVGElement>({ threshold: 0.15 });

  const dnaStats = useMemo(() => {
    const axes = [
      { key: 'full_throttle_pct' as const, label: 'Throttle', unit: '%' },
      { key: 'turns' as const, label: 'Turns', unit: '' },
      { key: 'drs_zones' as const, label: 'DRS', unit: '' },
      { key: 'track_length_km' as const, label: 'Length', unit: 'km' },
    ];
    return axes.map((ax) => {
      if (rounds.length === 0) {
        return { ...ax, cur: 0, avg: 0, curN: 0.6, avgN: 0.6 };
      }
      const vals = rounds
        .map((r) => r.topology[ax.key])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 1;
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const cur = selectedRound.topology[ax.key] ?? avg;
      const norm = (v: number) => (max > min ? 0.2 + 0.8 * ((v - min) / (max - min)) : 0.6);
      return { ...ax, cur, avg, curN: norm(cur), avgN: norm(avg) };
    });
  }, [selectedRound, rounds]);

  const dnaTargets = useMemo(() => dnaStats.map((s) => s.curN), [dnaStats]);
  const animDnaRadii = useSpringArray(dnaTargets, {
    stiffness: 140,
    damping: 20,
    precision: 0.002,
    enabled: motionEnabled && dnaInView,
  });

  const W = 360;
  const H = 190;
  const cx = W / 2;
  const cy = H / 2;
  const R = 50;
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;
  const pt = (idx: number, ratio: number) =>
    `${(cx + dirs[idx][0] * R * ratio).toFixed(1)},${(cy + dirs[idx][1] * R * ratio).toFixed(1)}`;
  const curPoly = dnaStats.map((_, i) => pt(i, animDnaRadii[i] ?? dnaStats[i].curN)).join(' ');
  const avgPoly = dnaStats.map((_, i) => pt(i, dnaStats[i].avgN)).join(' ');
  const hoveredAxis = dnaHoverKey ? dnaStats.find((st) => st.key === dnaHoverKey) ?? null : null;

  return (
    <div className="panel">
      <div className="panel-header">
        <div className="panel-title">
          <Compass size={13} color="var(--text-secondary)" aria-hidden="true" />
          Track DNA Telemetry Profile
        </div>
        <div className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 8, height: 2, background: 'var(--ice)', display: 'inline-block' }} /> {selectedRound.track_key.toUpperCase()}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 8, height: 0, borderTop: '1.5px dashed var(--amber)', display: 'inline-block' }} /> AVG
          </span>
        </div>
      </div>
      <div className="panel-body chart-tooltip-host" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px 14px' }}>
        {hoveredAxis && (
          <div className="chart-tooltip mono" role="tooltip" style={{ right: 10, top: 8 }}>
            <span>{hoveredAxis.label}</span>
            <span className="chart-tooltip-sub">
              {selectedRound.track_key.toUpperCase()} {hoveredAxis.cur}{hoveredAxis.unit} · AVG {hoveredAxis.avg.toFixed(1)}{hoveredAxis.unit}
            </span>
          </div>
        )}
        <svg
          ref={dnaRef}
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', maxWidth: 360, height: 'auto', display: 'block' }}
          role="img"
          aria-label={`Circuit profile chart for ${selectedRound.display_name}`}
          onMouseLeave={() => setDnaHoverKey(null)}
        >
          {[0.4, 0.7, 1].map((r) => (
            <polygon
              key={r}
              points={dirs.map((_, i) => pt(i, r)).join(' ')}
              fill="none"
              stroke="var(--svg-grid)"
              strokeWidth="1"
            />
          ))}
          {dirs.map((d, i) => (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={cx + d[0] * R}
              y2={cy + d[1] * R}
              stroke={dnaHoverKey === dnaStats[i].key ? 'var(--ice)' : 'var(--border)'}
              strokeWidth={dnaHoverKey === dnaStats[i].key ? '1.5' : '1'}
            />
          ))}
          <polygon className="dna-radar-poly" points={avgPoly} fill="none" stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="3 3" />
          <polygon className="dna-radar-poly" points={curPoly} fill="var(--ice-dim)" stroke="var(--ice)" strokeWidth="2" />
          {dnaStats.map((st, i) => {
            const lx = cx + dirs[i][0] * (R + 22);
            const ly = cy + dirs[i][1] * (R + 14);
            const rVal = animDnaRadii[i] ?? st.curN;
            const px = cx + dirs[i][0] * R * rVal;
            const py = cy + dirs[i][1] * R * rVal;
            const anchor = dirs[i][0] > 0 ? 'start' : dirs[i][0] < 0 ? 'end' : 'middle';
            const isHot = dnaHoverKey === st.key;
            return (
              <g
                key={st.key}
                className="dna-axis-hit svg-focus-target"
                role="graphics-symbol"
                tabIndex={0}
                aria-label={`${st.label}: ${st.cur}${st.unit}, season average ${st.avg.toFixed(1)}${st.unit}`}
                onMouseEnter={() => setDnaHoverKey(st.key)}
                onFocus={() => setDnaHoverKey(st.key)}
                onBlur={() => setDnaHoverKey(null)}
              >
                <circle cx={px} cy={py} r="10" fill="transparent" />
                <circle
                  cx={px}
                  cy={py}
                  r={isHot ? '4.5' : '2.8'}
                  fill="var(--ice)"
                  stroke="var(--bg)"
                  strokeWidth="1"
                />
                <text
                  x={lx}
                  y={ly + (dirs[i][1] > 0 ? 4 : dirs[i][1] < 0 ? -2 : 3)}
                  textAnchor={anchor}
                  fill={isHot ? 'var(--ice)' : 'var(--svg-axis)'}
                  fontFamily="var(--font-mono)"
                  fontSize="11.5"
                  fontWeight={isHot ? '700' : '400'}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {st.label} {st.cur}{st.unit}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
