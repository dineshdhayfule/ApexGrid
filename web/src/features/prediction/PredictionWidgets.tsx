import { isClassifiedStatus } from '../../shared/utils/format';
import {
  compoundColor,
  compoundTextColor,
  getStrategyAccent,
  parseStrategy,
  posToPct,
} from './predictionHelpers';
import type { DriverPredictionRow } from '../../shared/api/types';

export function StrategyPill({
  strategy,
  stops,
}: {
  strategy: string | null | undefined;
  stops: number | null | undefined;
}) {
  const parsed = parseStrategy(strategy, stops);
  if (!parsed) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <span className="pred-strategy-pill" style={{ borderColor: getStrategyAccent(stops) }} title={strategy ?? undefined}>
      <span className="pred-strat-stops">{parsed.stopsLabel}</span>
      {parsed.compounds.length > 0 && (
        <span className="pred-comp-dots" aria-hidden="true">
          {parsed.compounds.map((c, i) => (
            <span
              key={`${c}-${i}`}
              className="pred-comp-dot"
              style={{ borderColor: compoundColor(c), color: compoundTextColor(c) }}
            >
              {c}
            </span>
          ))}
        </span>
      )}
      {parsed.lapLabel && <span className="pred-strat-lap">{parsed.lapLabel}</span>}
    </span>
  );
}

export function DistributionWhisker({
  row,
  maxField,
  hasActualResults,
  tall = false,
}: {
  row: DriverPredictionRow;
  maxField: number;
  hasActualResults: boolean;
  tall?: boolean;
}) {
  const p5 = row.p5 != null ? posToPct(row.p5, maxField) : null;
  const p10 = row.p10 != null ? posToPct(row.p10, maxField) : null;
  const p25 = row.p25 != null ? posToPct(row.p25, maxField) : null;
  const p75 = row.p75 != null ? posToPct(row.p75, maxField) : null;
  const p90 = row.p90 != null ? posToPct(row.p90, maxField) : null;
  const p95 = row.p95 != null ? posToPct(row.p95, maxField) : null;
  const med = row.median_finish ?? row.p50;
  const medPct = med != null ? posToPct(med, maxField) : null;
  const expPct = row.expected_finish != null ? posToPct(row.expected_finish, maxField) : null;
  const actClassified =
    row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
  const actPct =
    hasActualResults && actClassified && row.actual_position != null
      ? posToPct(row.actual_position, maxField)
      : null;
  const p10Tick = posToPct(10, maxField);

  return (
    <div className={`pred-whisker${tall ? ' pred-whisker-tall' : ''}`} aria-hidden="true">
      <span className="pred-whisker-p10-tick" style={{ left: `${p10Tick}%` }} />
      {p5 != null && p95 != null && (
        <span
          className="pred-whisker-tail"
          style={{ left: `${Math.min(p5, p95)}%`, width: `${Math.max(1, Math.abs(p95 - p5))}%` }}
        />
      )}
      {p10 != null && p90 != null && (
        <span
          className="pred-whisker-band"
          style={{ left: `${Math.min(p10, p90)}%`, width: `${Math.max(2, Math.abs(p90 - p10))}%` }}
        />
      )}
      {p25 != null && p75 != null && (
        <span
          className="pred-whisker-iqr"
          style={{ left: `${Math.min(p25, p75)}%`, width: `${Math.max(2, Math.abs(p75 - p25))}%` }}
        />
      )}
      {medPct != null && <span className="pred-whisker-med" style={{ left: `${medPct}%` }} />}
      {expPct != null && <span className="pred-whisker-exp" style={{ left: `${expPct}%` }} />}
      {actPct != null && <span className="pred-whisker-act" style={{ left: `${actPct}%` }} />}
    </div>
  );
}
