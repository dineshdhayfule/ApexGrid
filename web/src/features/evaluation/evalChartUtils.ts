import { isClassifiedStatus, normalizePct } from '../../shared/utils/format';
import type { SeasonOverviewRound, SeasonSummaryMetrics } from '../../shared/api/types';

export interface ChartTipState {
  title: string;
  sub: string;
  pctX: number;
  cx?: number;
  cy?: number;
}

export function avg(arr: number[]): number | null {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
}

export function computeMaeChartLayout(rounds: SeasonOverviewRound[]) {
  const W = 640;
  const H = 215;
  const padL = 34;
  const padR = 58;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const vals = rounds.map((r) => (typeof r.mae_expected === 'number' && Number.isFinite(r.mae_expected) ? r.mae_expected : 0));
  const maxVal = Math.max(4.5, Math.ceil(Math.max(...vals, 1) * 1.12));
  const step = rounds.length > 0 ? plotW / rounds.length : plotW;
  const barW = Math.max(6, Math.min(28, step - 6));
  const gridLevels = [0, 1, 2, 3, 4].filter((v) => v <= maxVal);
  return { W, H, padL, padR, padT, padB, plotH, maxVal, step, barW, gridLevels };
}

export function computeBaselineData(rounds: SeasonOverviewRound[], summary: SeasonSummaryMetrics | null) {
  let gridErrSum = 0;
  let gridErrCnt = 0;
  let gridRoundCnt = 0;
  const predPosMaes: number[] = [];
  const rfMaes: number[] = [];
  const xgbMaes: number[] = [];
  const ridgeMaes: number[] = [];

  for (const r of rounds) {
    if (typeof r.mae_predicted === 'number' && Number.isFinite(r.mae_predicted)) {
      predPosMaes.push(r.mae_predicted);
    }
    let roundHasGrid = false;
    for (const d of r.drivers) {
      if (
        d.grid !== null &&
        d.actual_position !== null &&
        Number.isFinite(d.grid) &&
        Number.isFinite(d.actual_position) &&
        isClassifiedStatus(d.status)
      ) {
        gridErrSum += Math.abs(d.grid - d.actual_position);
        gridErrCnt += 1;
        roundHasGrid = true;
      }
    }
    if (roundHasGrid) gridRoundCnt += 1;
    for (const m of r.model_comparison) {
      if (typeof m.mae !== 'number' || !Number.isFinite(m.mae)) continue;
      if (m.model_name === '100% RF') rfMaes.push(m.mae);
      else if (m.model_name === '100% XGB') xgbMaes.push(m.mae);
      else if (m.model_name === '100% Ridge') ridgeMaes.push(m.mae);
    }
  }

  const gridMae = gridErrCnt > 0 ? gridErrSum / gridErrCnt : null;
  const ensExpMae = summary?.avg_mae_expected ?? null;
  const ensPredMae = avg(predPosMaes);
  const evalRoundTotal = summary?.evaluated_rounds ?? rounds.filter((r) => r.mae_expected != null).length;

  const rawItems = [
    { label: `Grid-Only (${gridRoundCnt}R micro)`, val: gridMae, kind: 'baseline', sampleNote: `${gridErrCnt} classified driver-starts across ${gridRoundCnt} rounds` },
    { label: `ApexGrid Ord (${predPosMaes.length}R)`, val: ensPredMae, kind: 'pred', sampleNote: `Macro-avg across ${predPosMaes.length} rounds` },
    { label: `ApexGrid Exp (${evalRoundTotal}R)`, val: ensExpMae, kind: 'exp', sampleNote: `Macro-avg across ${evalRoundTotal} evaluated rounds` },
    { label: `WF 100% RF (${rfMaes.length}R)`, val: avg(rfMaes), kind: 'model', sampleNote: `Macro-avg across ${rfMaes.length} rounds with model_comparison` },
    { label: `WF 100% XGB (${xgbMaes.length}R)`, val: avg(xgbMaes), kind: 'model', sampleNote: `Macro-avg across ${xgbMaes.length} rounds with model_comparison` },
    { label: `WF 100% Ridge (${ridgeMaes.length}R)`, val: avg(ridgeMaes), kind: 'model', sampleNote: `Macro-avg across ${ridgeMaes.length} rounds with model_comparison` },
  ].filter((x): x is { label: string; val: number; kind: string; sampleNote: string } => x.val !== null && Number.isFinite(x.val));

  const hasSampleMismatch =
    (rfMaes.length > 0 && rfMaes.length < evalRoundTotal) ||
    (xgbMaes.length > 0 && xgbMaes.length < evalRoundTotal) ||
    (ridgeMaes.length > 0 && ridgeMaes.length < evalRoundTotal);

  const minMae = rawItems.length > 0 ? Math.min(...rawItems.map((x) => x.val)) : null;
  const items = rawItems.map((x) => {
    const isLowest = minMae !== null && Math.abs(x.val - minMae) < 1e-6;
    const color = isLowest
      ? 'var(--green)'
      : x.kind === 'baseline'
        ? 'var(--whisker-stroke)'
        : x.kind === 'exp'
          ? 'var(--ice)'
          : x.kind === 'pred'
            ? 'var(--amber)'
            : 'var(--text-muted)';
    return { label: x.label, val: x.val, color, isLowest, sampleNote: x.sampleNote };
  });

  const deltaBetter =
    gridMae !== null && ensExpMae !== null ? gridMae - ensExpMae >= 0 : null;
  const deltaText =
    gridMae !== null && ensExpMae !== null
      ? gridMae - ensExpMae >= 0
        ? `Ensemble ${(gridMae - ensExpMae).toFixed(2)} MAE better than grid-only`
        : `Grid-only ${Math.abs(gridMae - ensExpMae).toFixed(2)} MAE lower on classified set`
      : 'Comparing classified MAE';

  const cohortNote = hasSampleMismatch
    ? `Note: Grid-Only is micro-avg (${gridErrCnt} rows); WF single models cover ${rfMaes.length}R subset where model_comparison is exported.`
    : `Note: Grid-Only is micro-avg (${gridErrCnt} rows); ApexGrid rows are macro-avg by round.`;

  const W = 540;
  const rowH = 26;
  const padT = 14;
  const padB = 22;
  const labelW = 178;
  const valW = 52;
  const H = Math.max(76, padT + padB + items.length * rowH);
  const trackW = W - labelW - valW - 10;
  const maxVal = Math.max(3.5, Math.max(...items.map((x) => x.val), 1) * 1.12);

  return { items, deltaText, deltaBetter, cohortNote, gridMae, W, H, rowH, padT, padB, labelW, trackW, maxVal };
}

export function computeScatterData(rounds: SeasonOverviewRound[]) {
  const pts: Array<{
    abbr: string;
    team: string;
    trackKey: string;
    rd: string;
    exp: number;
    act: number;
    err: number;
    color: string;
  }> = [];
  const driverSet = new Set<string>();
  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i];
    const rd = `R${String(r.round_num ?? i + 1).padStart(2, '0')}`;
    for (const d of r.drivers) {
      if (!isClassifiedStatus(d.status)) continue;
      if (d.expected_finish == null || d.actual_position == null) continue;
      const err = Math.abs(d.expected_finish - d.actual_position);
      const color = err <= 2 ? 'var(--ice)' : err <= 5 ? 'var(--amber)' : 'var(--red-text)';
      driverSet.add(d.abbreviation);
      pts.push({
        abbr: d.abbreviation,
        team: d.team_name,
        trackKey: r.track_key,
        rd,
        exp: d.expected_finish,
        act: d.actual_position,
        err,
        color,
      });
    }
  }
  return { pts, drivers: Array.from(driverSet).sort() };
}

export function computeCalibrationSeries(rounds: SeasonOverviewRound[]) {
  const bins = [
    { label: '0–20%', lo: 0, hi: 20 },
    { label: '20–40%', lo: 20, hi: 40 },
    { label: '40–60%', lo: 40, hi: 60 },
    { label: '60–80%', lo: 60, hi: 80 },
    { label: '80–100%', lo: 80, hi: 100.1 },
  ];
  const buildSeries = (
    name: string,
    color: string,
    extractor: (d: SeasonOverviewRound['drivers'][number]) => { prob: number; hit: number } | null,
  ) => {
    const agg = bins.map((b) => ({ ...b, n: 0, predSum: 0, hitSum: 0 }));
    for (const r of rounds) {
      for (const d of r.drivers) {
        const item = extractor(d);
        if (!item) continue;
        const pct = normalizePct(item.prob, 'percent') ?? 0;
        const idx = Math.min(4, Math.max(0, Math.floor(pct / 20)));
        agg[idx].n += 1;
        agg[idx].predSum += pct;
        agg[idx].hitSum += item.hit * 100;
      }
    }
    const pts = agg
      .filter((b) => b.n > 0)
      .map((b) => ({
        label: b.label,
        n: b.n,
        predPct: b.predSum / b.n,
        obsPct: b.hitSum / b.n,
      }));
    return { name, color, pts };
  };

  return [
    buildSeries('Podium', 'var(--ice)', (d) => {
      if (d.podium_probability == null || !isClassifiedStatus(d.status) || d.actual_position == null) return null;
      return { prob: d.podium_probability, hit: d.actual_position <= 3 ? 1 : 0 };
    }),
    buildSeries('Points', 'var(--amber)', (d) => {
      if (d.points_probability == null || !isClassifiedStatus(d.status) || d.actual_position == null) return null;
      return { prob: d.points_probability, hit: d.actual_position <= 10 ? 1 : 0 };
    }),
    buildSeries('DNF', 'var(--red-text)', (d) => {
      if (d.dnf_probability == null) return null;
      const status = String(d.status || '').toLowerCase();
      if (status.includes('did not start')) return null;
      return { prob: d.dnf_probability, hit: !isClassifiedStatus(d.status) ? 1 : 0 };
    }),
  ].filter((s) => s.pts.length > 0);
}
