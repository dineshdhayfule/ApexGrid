import { useEffect, useMemo, useState } from 'react';
import type { CircuitPathSpec } from './circuitPaths';
import { buildCircuitBlueprintGeometry } from './circuitGeometry';
import { useInView } from '../../shared/hooks/useInView';
import type { CircuitTopology } from '../../shared/api/types';

type GetCircuitPathFn = (trackKey: string) => CircuitPathSpec | null;
let cachedGetCircuitPath: GetCircuitPathFn | null = null;

interface CircuitBlueprintProps {
  trackKey: string;
  displayName: string;
  topology: CircuitTopology;
  showMarkings?: boolean;
}

interface HoverTip {
  title: string;
  detail: string;
}

export function CircuitBlueprint({
  trackKey,
  displayName,
  topology,
  showMarkings = true,
}: CircuitBlueprintProps) {
  const [getCircuitPathFn, setGetCircuitPathFn] = useState<GetCircuitPathFn | null>(() => cachedGetCircuitPath);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (getCircuitPathFn) return;
    let active = true;
    import('./circuitPaths')
      .then((mod) => {
        cachedGetCircuitPath = mod.getCircuitPath;
        if (active) {
          setLoadError(false);
          setGetCircuitPathFn(() => mod.getCircuitPath);
        }
      })
      .catch((err) => {
        if (import.meta.env.DEV) console.warn('[ApexGrid] Failed to load circuit paths chunk:', err);
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [getCircuitPathFn]);

  const spec = getCircuitPathFn ? getCircuitPathFn(trackKey) : null;
  const [hoveredSector, setHoveredSector] = useState<'S1' | 'S2' | 'S3' | null>(null);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);
  const { ref: bpRef, inView: bpInView } = useInView<HTMLDivElement>({ threshold: 0.85, rootMargin: '0px' });

  const geometry = useMemo(() => buildCircuitBlueprintGeometry(spec), [spec]);

  if (loadError) {
    return (
      <div className="blueprint-canvas blueprint-fallback" role="img" aria-label={`${displayName} outline unavailable`}>
        <span className="badge badge-amber">Outline chunk unavailable</span>
        <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {topology.circuit_type.toUpperCase()} · {topology.turns ?? '-'} TURNS
        </div>
      </div>
    );
  }

  if (!getCircuitPathFn) {
    return (
      <div className="blueprint-canvas blueprint-fallback" role="status" aria-live="polite" aria-label={`Loading ${displayName} blueprint`}>
        <div className="skeleton skeleton-card" style={{ width: '100%', height: '100%', minHeight: 220 }} />
      </div>
    );
  }

  if (!spec || !geometry) {
    return (
      <div className="blueprint-canvas blueprint-fallback" role="img" aria-label={`${displayName} outline pending`}>
        <span className="badge badge-amber">Telemetry outline pending</span>
        <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {topology.circuit_type.toUpperCase()} · {topology.turns ?? '-'} turns ·{' '}
          {topology.track_length_km != null ? `${topology.track_length_km} KM` : '-'}
        </div>
      </div>
    );
  }

  const { pathD, overpass, sf, startLine, sectorRibbons, drsRailPaths, drsDetectionPts, drsLabels, sectors, corners } = geometry;

  return (
    <div ref={bpRef} className="blueprint-canvas chart-tooltip-host" onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}>
      {hoverTip && (
        <div className="chart-tooltip mono" role="tooltip" style={{ left: 10, top: 10 }}>
          <span>{hoverTip.title}</span>
          <span className="chart-tooltip-sub">{hoverTip.detail}</span>
        </div>
      )}
      <svg
        viewBox="0 0 800 480"
        className="blueprint-svg"
        role="img"
        aria-label={`${displayName} track map`}
      >
        <defs>
          <pattern id={`bp-grid-${trackKey}`} width="32" height="32" patternUnits="userSpaceOnUse">
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>

        <rect x="0" y="0" width="800" height="480" fill="var(--surface-0)" />
        <rect x="0" y="0" width="800" height="480" fill={`url(#bp-grid-${trackKey})`} />

        {/* 1. Base asphalt ribbon */}
        <path
          d={pathD}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* 2. 3-Sector colored center ribbons (S1 Red, S2 Ice Blue, S3 Amber) */}
        <g key={`draw-${trackKey}`}>
          {sectorRibbons.s1.map((sp, idx) => (
            <path
              key={`s1-${idx}`}
              className={`bp-sector-ribbon ${bpInView ? 'bp-draw' : 'bp-waiting'} svg-focus-target`}
              role="button"
              tabIndex={idx === 0 ? 0 : -1}
              aria-label={`Sector 1: ${sectors[0]?.detail ?? 'Fixed spatial sector 1'}`}
              pathLength={1}
              d={sp}
              fill="none"
              stroke="var(--red)"
              strokeWidth={hoveredSector === 'S1' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S1' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S1'); setHoverTip({ title: 'Sector 1', detail: sectors[0]?.detail ?? 'Fixed spatial sector 1' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
              onFocus={() => { setHoveredSector('S1'); setHoverTip({ title: 'Sector 1', detail: sectors[0]?.detail ?? 'Fixed spatial sector 1' }); }}
              onBlur={() => { setHoveredSector(null); setHoverTip(null); }}
              onClick={() => { setHoveredSector((s) => s === 'S1' ? null : 'S1'); setHoverTip({ title: 'Sector 1', detail: sectors[0]?.detail ?? 'Fixed spatial sector 1' }); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setHoveredSector((s) => s === 'S1' ? null : 'S1');
                  setHoverTip({ title: 'Sector 1', detail: sectors[0]?.detail ?? 'Fixed spatial sector 1' });
                }
              }}
            />
          ))}
          {sectorRibbons.s2.map((sp, idx) => (
            <path
              key={`s2-${idx}`}
              className={`bp-sector-ribbon ${bpInView ? 'bp-draw' : 'bp-waiting'} svg-focus-target`}
              role="button"
              tabIndex={idx === 0 ? 0 : -1}
              aria-label={`Sector 2: ${sectors[1]?.detail ?? 'Fixed spatial sector 2'}`}
              pathLength={1}
              style={{ animationDelay: '0.65s' }}
              d={sp}
              fill="none"
              stroke="var(--ice)"
              strokeWidth={hoveredSector === 'S2' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S2' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S2'); setHoverTip({ title: 'Sector 2', detail: sectors[1]?.detail ?? 'Fixed spatial sector 2' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
              onFocus={() => { setHoveredSector('S2'); setHoverTip({ title: 'Sector 2', detail: sectors[1]?.detail ?? 'Fixed spatial sector 2' }); }}
              onBlur={() => { setHoveredSector(null); setHoverTip(null); }}
              onClick={() => { setHoveredSector((s) => s === 'S2' ? null : 'S2'); setHoverTip({ title: 'Sector 2', detail: sectors[1]?.detail ?? 'Fixed spatial sector 2' }); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setHoveredSector((s) => s === 'S2' ? null : 'S2');
                  setHoverTip({ title: 'Sector 2', detail: sectors[1]?.detail ?? 'Fixed spatial sector 2' });
                }
              }}
            />
          ))}
          {sectorRibbons.s3.map((sp, idx) => (
            <path
              key={`s3-${idx}`}
              className={`bp-sector-ribbon ${bpInView ? 'bp-draw' : 'bp-waiting'} svg-focus-target`}
              role="button"
              tabIndex={idx === 0 ? 0 : -1}
              aria-label={`Sector 3: ${sectors[2]?.detail ?? 'Fixed spatial sector 3'}`}
              pathLength={1}
              style={{ animationDelay: '1.30s' }}
              d={sp}
              fill="none"
              stroke="var(--amber)"
              strokeWidth={hoveredSector === 'S3' ? '5' : '3.2'}
              opacity={hoveredSector && hoveredSector !== 'S3' ? '0.35' : '1'}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              onMouseEnter={() => { setHoveredSector('S3'); setHoverTip({ title: 'Sector 3', detail: sectors[2]?.detail ?? 'Fixed spatial sector 3' }); }}
              onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
              onFocus={() => { setHoveredSector('S3'); setHoverTip({ title: 'Sector 3', detail: sectors[2]?.detail ?? 'Fixed spatial sector 3' }); }}
              onBlur={() => { setHoveredSector(null); setHoverTip(null); }}
              onClick={() => { setHoveredSector((s) => s === 'S3' ? null : 'S3'); setHoverTip({ title: 'Sector 3', detail: sectors[2]?.detail ?? 'Fixed spatial sector 3' }); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setHoveredSector((s) => s === 'S3' ? null : 'S3');
                  setHoverTip({ title: 'Sector 3', detail: sectors[2]?.detail ?? 'Fixed spatial sector 3' });
                }
              }}
            />
          ))}
        </g>

        {/* 3. DRS outer parallel rails & detection points */}
        {drsRailPaths.map((rail, idx) => (
          <path
            key={`drs-rail-${trackKey}-${idx}`}
            className={`bp-drs-rail ${bpInView ? 'bp-drs-reveal' : 'bp-drs-waiting'} svg-focus-target`}
            tabIndex={0}
            role="graphics-symbol"
            aria-label={`DRS / Active-Aero zone ${rail.zoneIdx}`}
            d={rail.d}
            fill="none"
            stroke="var(--ice)"
            strokeWidth="2.5"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.78"
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => setHoverTip({ title: `DRS / AERO ${rail.zoneIdx}`, detail: rail.hasDet ? 'Schematic straight-line zone with detection marker' : 'Schematic straight-line activation reference' })}
            onFocus={() => setHoverTip({ title: `DRS / AERO ${rail.zoneIdx}`, detail: rail.hasDet ? 'Schematic straight-line zone with detection marker' : 'Schematic straight-line activation reference' })}
            onMouseLeave={() => setHoverTip(null)}
            onBlur={() => setHoverTip(null)}
          />
        ))}
        {showMarkings &&
          drsDetectionPts.map((pt, idx) => (
            <g
              key={`drs-det-${trackKey}-${idx}`}
              className={`${bpInView ? 'bp-drs-reveal' : 'bp-drs-waiting'} svg-focus-target`}
              role="graphics-symbol"
              tabIndex={0}
              aria-label={`DRS ${pt.zoneIdx} detection point`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoverTip({ title: `DRS ${pt.zoneIdx} DETECTION`, detail: '1s gap detection line reference' })}
              onFocus={() => setHoverTip({ title: `DRS ${pt.zoneIdx} DETECTION`, detail: '1s gap detection line reference' })}
              onMouseLeave={() => setHoverTip(null)}
              onBlur={() => setHoverTip(null)}
            >
              <circle cx={pt.x} cy={pt.y} r="9" fill="transparent" />
              <circle
                cx={pt.x}
                cy={pt.y}
                r="3.2"
                fill="var(--ice)"
                stroke="var(--surface-0)"
                strokeWidth="1.5"
              />
            </g>
          ))}

        {/* 4. Optional overpass bridge marker (e.g. Suzuka figure-8 crossover) */}
        {overpass && (
          <g transform={`translate(${overpass.x}, ${overpass.y}) rotate(${overpass.angle})`}>
            <rect x="-14" y="-7" width="28" height="14" fill="var(--surface-0)" opacity="0.9" rx="2" />
            <line
              x1="-14"
              y1="0"
              x2="14"
              y2="0"
              stroke="var(--surface-3)"
              strokeWidth="9"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="-14"
              y1="0"
              x2="14"
              y2="0"
              stroke="var(--text-secondary)"
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}

        {/* Sector divider ticks (S2/S3 boundary ticks) */}
        {showMarkings &&
          sectors.slice(1).map((sec) => (
            <line
              key={`tick-${sec.text}`}
              x1={sec.tx - sec.nx * 9}
              y1={sec.ty - sec.ny * 9}
              x2={sec.tx + sec.nx * 9}
              y2={sec.ty + sec.ny * 9}
              stroke="var(--text-muted)"
              strokeWidth="1.5"
              strokeDasharray="3 2"
              vectorEffect="non-scaling-stroke"
            />
          ))}

        {/* Staggered race start tick + racing-direction chevron (when distinct from S/F) */}
        {startLine && (() => {
          const tipX = startLine.x + startLine.tx * 9;
          const tipY = startLine.y + startLine.ty * 9;
          const baseX = startLine.x + startLine.tx * 1.5;
          const baseY = startLine.y + startLine.ty * 1.5;
          const chevPts = [
            `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
            `${(baseX + startLine.nx * 5.2).toFixed(1)},${(baseY + startLine.ny * 5.2).toFixed(1)}`,
            `${(baseX - startLine.nx * 5.2).toFixed(1)},${(baseY - startLine.ny * 5.2).toFixed(1)}`,
          ].join(' ');
          return (
            <g className="bp-start-marker" aria-hidden="true">
              <line
                x1={startLine.x - startLine.nx * 11}
                y1={startLine.y - startLine.ny * 11}
                x2={startLine.x + startLine.nx * 11}
                y2={startLine.y + startLine.ny * 11}
                stroke="var(--medal-silver)"
                strokeWidth="2"
                strokeDasharray="2 2"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={chevPts}
                fill="var(--medal-silver)"
                stroke="var(--surface-0)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </g>
          );
        })()}

        {/* Start / Finish perpendicular tick + ambient pulse ring */}
        <circle
          cx={sf.x}
          cy={sf.y}
          r="9"
          fill="none"
          stroke="var(--red)"
          strokeWidth="1.5"
          className="sf-pulse-ring"
        />
        <line
          x1={sf.x - sf.nx * 14}
          y1={sf.y - sf.ny * 14}
          x2={sf.x + sf.nx * 14}
          y2={sf.y + sf.ny * 14}
          stroke="var(--red)"
          strokeWidth="3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* Telemetry Text Markings Layer with surface-0 halo */}
        {showMarkings && (
          <g fontFamily="var(--font-mono)" textAnchor="middle" dominantBaseline="central" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {corners.map((c) => (
              <g
                key={c.text}
                className="bp-corner-marker svg-focus-target"
                role="graphics-symbol"
                tabIndex={0}
                aria-label={c.detail || c.text}
                onMouseEnter={() => setHoverTip({ title: c.text, detail: c.detail || 'Corner marker' })}
                onFocus={() => setHoverTip({ title: c.text, detail: c.detail || 'Corner marker' })}
                onMouseLeave={() => setHoverTip(null)}
                onBlur={() => setHoverTip(null)}
              >
                {c.leader && (
                  <line
                    x1={c.px}
                    y1={c.py}
                    x2={c.lx}
                    y2={c.ly}
                    stroke="var(--text-muted)"
                    strokeWidth="1"
                    opacity="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={c.lx}
                  y={c.ly}
                  fill="var(--text-muted)"
                  fontSize="16"
                  fontWeight="600"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {c.text}
                </text>
              </g>
            ))}

            {sectors.map((sec) => (
              <g
                key={sec.text}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => {
                  const s = sec.text as 'S1' | 'S2' | 'S3';
                  setHoveredSector(s);
                  setHoverTip({ title: sec.text, detail: sec.detail || 'Fixed spatial sector' });
                }}
                onMouseLeave={() => { setHoveredSector(null); setHoverTip(null); }}
              >
                {sec.leader && (
                  <line
                    x1={sec.px}
                    y1={sec.py}
                    x2={sec.lx}
                    y2={sec.ly}
                    stroke="var(--text-secondary)"
                    strokeWidth="1"
                    opacity="0.55"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={sec.lx}
                  y={sec.ly}
                  fill="var(--text-secondary)"
                  fontSize="18"
                  fontWeight="700"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {sec.text}
                </text>
              </g>
            ))}

            {drsLabels.map((dl) => (
              <g
                key={dl.text}
                className="svg-focus-target"
                role="graphics-symbol"
                tabIndex={0}
                aria-label={`${dl.text}: ${dl.detail || 'Schematic DRS / Active-Aero zone'}`}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoverTip({ title: dl.text, detail: dl.detail || 'Schematic DRS / Active-Aero zone' })}
                onMouseLeave={() => setHoverTip(null)}
                onFocus={() => setHoverTip({ title: dl.text, detail: dl.detail || 'Schematic DRS / Active-Aero zone' })}
                onBlur={() => setHoverTip(null)}
                onClick={() => setHoverTip({ title: dl.text, detail: dl.detail || 'Schematic DRS / Active-Aero zone' })}
              >
                {dl.leader && (
                  <line
                    x1={dl.px}
                    y1={dl.py}
                    x2={dl.lx}
                    y2={dl.ly}
                    stroke="var(--ice)"
                    strokeWidth="1"
                    opacity="0.55"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={dl.lx}
                  y={dl.ly}
                  fill="var(--ice)"
                  fontSize="16"
                  fontWeight="700"
                  paintOrder="stroke"
                  stroke="var(--surface-0)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                >
                  {dl.text}
                </text>
              </g>
            ))}

            {startLine && (
              <text
                x={startLine.lx}
                y={startLine.ly}
                fill="var(--medal-silver)"
                fontSize="16"
                fontWeight="700"
                letterSpacing="0.06em"
                paintOrder="stroke"
                stroke="var(--surface-0)"
                strokeWidth="4"
                strokeLinejoin="round"
              >
                START
              </text>
            )}

            <text
              x={sf.lx}
              y={sf.ly}
              fill="var(--red-text)"
              fontSize="20"
              fontWeight="700"
              letterSpacing="0.08em"
              paintOrder="stroke"
              stroke="var(--surface-0)"
              strokeWidth="4"
              strokeLinejoin="round"
            >
              S/F
            </text>
          </g>
        )}
      </svg>

      <div className="blueprint-legend mono">
        {(['S1', 'S2', 'S3'] as const).map((sec) => {
          const color = sec === 'S1' ? 'var(--red)' : sec === 'S2' ? 'var(--ice)' : 'var(--amber)';
          return (
            <button
              key={sec}
              type="button"
              className="blueprint-legend-btn"
              aria-pressed={hoveredSector === sec}
              style={{ color: hoveredSector === sec ? 'var(--text)' : undefined }}
              onMouseEnter={() => setHoveredSector(sec)}
              onMouseLeave={() => setHoveredSector(null)}
              onFocus={() => setHoveredSector(sec)}
              onBlur={() => setHoveredSector(null)}
              onClick={() => setHoveredSector((prev) => (prev === sec ? null : sec))}
            >
              <i style={{ background: color }} /> {sec}
            </button>
          );
        })}
        <span title="Schematic straight-line DRS / 2026 active-aero reference zones">
          <i className="legend-drs-dash" /> DRS/Aero ({topology.drs_zones ?? spec.drsFractions.length})
        </span>
        <span>
          <i className="legend-sf-tick" /> S/F
        </span>
        {startLine && (
          <span>
            <i className="legend-start-tick" /> START
          </span>
        )}
        {showMarkings && corners.length > 0 && (
          <span>
            <i style={{ background: 'var(--text-muted)' }} />{' '}
            {spec.corners && spec.corners.length > 0
              ? `Key Turns (${corners.length}/${topology.turns ?? spec.corners.length})`
              : `Turns (${corners.length})`}
          </span>
        )}
        <span className="blueprint-sector-note">
          {hoveredSector ? (
            <strong style={{ color: hoveredSector === 'S1' ? 'var(--red-text)' : hoveredSector === 'S2' ? 'var(--ice)' : 'var(--amber)' }}>
              {hoveredSector} ACTIVE
            </strong>
          ) : (
            'Fixed spatial sectors'
          )}
        </span>
      </div>
    </div>
  );
}
