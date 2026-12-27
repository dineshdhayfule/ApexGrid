import type { CircuitTopology, DriverPredictionRow } from '../types';

export type WhatIfWeather = 'dry' | 'mixed' | 'wet';
export type WhatIfScChaos = 'low' | 'normal' | 'high';
export type WhatIfPreset = 'rain_chaos' | 'pole_dnf' | 'reverse_top6';

export interface WhatIfDriverOverride {
  gridPos?: number;
  pitLane?: boolean;
  dns?: boolean;
  dnfPct?: number;
}

export interface WhatIfScenario {
  weather: WhatIfWeather;
  scChaos: WhatIfScChaos;
  driverOverrides: Record<string, WhatIfDriverOverride>;
  seed?: number;
  nSimulations?: number;
}

export interface WhatIfDelta {
  winDelta: number;
  podDelta: number;
  posDelta: number;
  expDelta: number;
}

export interface WhatIfSimulationResult {
  rows: DriverPredictionRow[];
  deltas: Record<string, WhatIfDelta>;
  nSimulations: number;
}

const F1_POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const DEFAULT_SIMULATIONS = 2500;
const DEFAULT_SEED = 202701;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function toPct(val: number | null | undefined): number {
  if (val == null || !Number.isFinite(val)) return 0;
  return val > 0 && val <= 1 ? val * 100 : val;
}

/** Deterministic Mulberry32 PRNG */
function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller standard normal generator */
function createNormalSampler(rand: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const out = spare;
      spare = null;
      return out;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = rand();
    while (v <= 1e-12) v = rand();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const angle = 2.0 * Math.PI * v;
    spare = mag * Math.sin(angle);
    return mag * Math.cos(angle);
  };
}

export function createDefaultWhatIfScenario(): WhatIfScenario {
  return {
    weather: 'dry',
    scChaos: 'normal',
    driverOverrides: {},
    seed: DEFAULT_SEED,
    nSimulations: DEFAULT_SIMULATIONS,
  };
}

export function hasWhatIfModifications(scenario: WhatIfScenario): boolean {
  if (scenario.weather !== 'dry' || scenario.scChaos !== 'normal') return true;
  return Object.values(scenario.driverOverrides).some(
    (ov) =>
      ov.gridPos != null ||
      Boolean(ov.pitLane) ||
      Boolean(ov.dns) ||
      ov.dnfPct != null,
  );
}

/** Resolve unique 1..N grid positions, deduplicating any colliding overrides cleanly. */
export function resolveNormalizedGrid(
  rows: DriverPredictionRow[],
  overrides: Record<string, WhatIfDriverOverride>,
): Record<string, number> {
  const n = rows.length;
  const baseSorted = [...rows].sort((a, b) => {
    const ga = a.actual_starting_grid ?? a.qualifying_position ?? (a.predicted_position ?? 99);
    const gb = b.actual_starting_grid ?? b.qualifying_position ?? (b.predicted_position ?? 99);
    return ga - gb || a.abbreviation.localeCompare(b.abbreviation);
  });

  const assigned = new Map<string, number>();
  const used = new Set<number>();

  // First pass: honor explicit pit-lane or custom gridPos overrides without collisions
  for (const r of baseSorted) {
    const ov = overrides[r.abbreviation];
    if (!ov) continue;
    if (ov.pitLane) continue;
    if (ov.gridPos != null && Number.isFinite(ov.gridPos)) {
      let target = Math.round(clamp(ov.gridPos, 1, n));
      while (used.has(target) && target <= n) target += 1;
      if (target > n) {
        target = 1;
        while (used.has(target) && target <= n) target += 1;
      }
      assigned.set(r.abbreviation, target);
      used.add(target);
    }
  }

  // Second pass: fill remaining non-pit-lane drivers in baseline grid order
  let nextSlot = 1;
  for (const r of baseSorted) {
    const ov = overrides[r.abbreviation];
    if (ov?.pitLane || assigned.has(r.abbreviation)) continue;
    while (used.has(nextSlot) && nextSlot <= n) nextSlot += 1;
    assigned.set(r.abbreviation, nextSlot);
    used.add(nextSlot);
  }

  // Third pass: pit-lane starters go to the back
  for (const r of baseSorted) {
    if (!assigned.has(r.abbreviation)) {
      while (used.has(nextSlot) && nextSlot <= n) nextSlot += 1;
      assigned.set(r.abbreviation, nextSlot);
      used.add(nextSlot);
    }
  }

  const out: Record<string, number> = {};
  for (const [k, v] of assigned.entries()) out[k] = v;
  return out;
}

export function buildWhatIfPreset(
  preset: WhatIfPreset,
  rows: DriverPredictionRow[],
): WhatIfScenario {
  const base = createDefaultWhatIfScenario();
  if (rows.length === 0) return base;

  if (preset === 'rain_chaos') {
    return {
      ...base,
      weather: 'wet',
      scChaos: 'high',
    };
  }

  if (preset === 'pole_dnf') {
    const byGrid = [...rows].sort((a, b) => {
      const ga = a.actual_starting_grid ?? a.qualifying_position ?? 99;
      const gb = b.actual_starting_grid ?? b.qualifying_position ?? 99;
      return ga - gb;
    });
    const pole = byGrid[0];
    if (!pole) return base;
    return {
      ...base,
      driverOverrides: {
        [pole.abbreviation]: { dnfPct: 95 },
      },
    };
  }

  // reverse_top6
  const byGrid = [...rows].sort((a, b) => {
    const ga = a.actual_starting_grid ?? a.qualifying_position ?? 99;
    const gb = b.actual_starting_grid ?? b.qualifying_position ?? 99;
    return ga - gb;
  });
  const top6 = byGrid.slice(0, Math.min(6, byGrid.length));
  const overrides: Record<string, WhatIfDriverOverride> = {};
  top6.forEach((drv, idx) => {
    overrides[drv.abbreviation] = { gridPos: top6.length - idx };
  });
  return {
    ...base,
    driverOverrides: overrides,
  };
}

function getCircuitGridWeight(topology?: CircuitTopology): number {
  const ctype = (topology?.circuit_type || 'permanent').toLowerCase();
  const base = ctype === 'street' ? 0.50 : ctype === 'temporary' ? 0.45 : 0.35;
  const ease = topology?.overtaking_ease;
  if (ease != null && Number.isFinite(ease)) {
    return clamp(base + (0.5 - ease) * 0.12, 0.25, 0.62);
  }
  return base;
}

export function runWhatIfSimulation(
  rows: DriverPredictionRow[],
  topology: CircuitTopology | undefined,
  scenario: WhatIfScenario,
): WhatIfSimulationResult {
  const n = rows.length;
  const nSims = Math.max(200, Math.min(10000, scenario.nSimulations ?? DEFAULT_SIMULATIONS));
  if (n === 0) {
    return { rows: [], deltas: {}, nSimulations: nSims };
  }

  const gridMap = resolveNormalizedGrid(rows, scenario.driverOverrides);
  const gridWeight = getCircuitGridWeight(topology);

  const weatherSigmaMult =
    scenario.weather === 'wet' ? 1.35 : scenario.weather === 'mixed' ? 1.18 : 1.0;
  const weatherDnfAdd =
    scenario.weather === 'wet' ? 0.05 : scenario.weather === 'mixed' ? 0.025 : 0.0;
  const weatherScMult =
    scenario.weather === 'wet' ? 1.40 : scenario.weather === 'mixed' ? 1.20 : 1.0;

  const baseScProb = scenario.scChaos === 'high' ? 0.85 : scenario.scChaos === 'low' ? 0.15 : 0.50;
  const scProb = clamp(baseScProb * weatherScMult, 0.05, 0.96);

  // Team indexing for correlated shocks (rho = 0.35)
  const teamIndex = new Map<string, number>();
  const driverTeamIdx = new Int32Array(n);
  const mu = new Float32Array(n);
  const sigma = new Float32Array(n);
  const dnfProb = new Float32Array(n);
  const isDns = new Uint8Array(n);

  for (let i = 0; i < n; i += 1) {
    const r = rows[i];
    const ov = scenario.driverOverrides[r.abbreviation];
    const team = r.team_name || 'Unknown';
    if (!teamIndex.has(team)) teamIndex.set(team, teamIndex.size);
    driverTeamIdx[i] = teamIndex.get(team)!;

    isDns[i] = ov?.dns ? 1 : 0;

    const origGrid = r.actual_starting_grid ?? r.qualifying_position ?? (r.predicted_position ?? i + 1);
    const newGrid = gridMap[r.abbreviation] ?? origGrid;
    const baseMu = r.expected_finish ?? r.predicted_position ?? i + 1;
    const pitPenalty = ov?.pitLane && !r.is_pit_lane_start ? 1.2 : 0.0;
    mu[i] = baseMu + gridWeight * (newGrid - origGrid) + pitPenalty;

    const spread =
      r.p90 != null && r.p10 != null && r.p90 > r.p10
        ? (r.p90 - r.p10) / 2.563
        : 2.55;
    sigma[i] = clamp(spread, 1.2, 5.5) * weatherSigmaMult;

    if (ov?.dnfPct != null && Number.isFinite(ov.dnfPct)) {
      dnfProb[i] = clamp(ov.dnfPct / 100, 0, 0.99);
    } else {
      dnfProb[i] = clamp(toPct(r.dnf_probability) / 100 + weatherDnfAdd, 0.01, 0.95);
    }
  }

  const nTeams = teamIndex.size;
  const rand = createMulberry32(scenario.seed ?? DEFAULT_SEED);
  const randn = createNormalSampler(rand);

  const rhoSqrt = Math.sqrt(0.35);
  const indSqrt = Math.sqrt(0.65);

  const winCounts = new Float32Array(n);
  const top3Counts = new Float32Array(n);
  const top5Counts = new Float32Array(n);
  const ptsCounts = new Float32Array(n);
  const dnfCounts = new Float32Array(n);
  const posSum = new Float32Array(n);
  const ptsSum = new Float32Array(n);

  // Store finished positions per driver for percentiles (nSims * n)
  const posMatrix = new Uint8Array(nSims * n);
  const teamShocks = new Float32Array(nTeams);
  const scores = new Float32Array(n);
  const order = new Int32Array(n);
  const isDnfDraw = new Uint8Array(n);

  for (let s = 0; s < nSims; s += 1) {
    for (let t = 0; t < nTeams; t += 1) {
      teamShocks[t] = randn();
    }

    let activeCount = 0;
    let scoreSum = 0;
    for (let i = 0; i < n; i += 1) {
      order[i] = i;
      if (isDns[i]) {
        scores[i] = 9999.0;
        isDnfDraw[i] = 1;
        continue;
      }
      const z = rhoSqrt * teamShocks[driverTeamIdx[i]] + indSqrt * randn();
      const rawScore = mu[i] + z * sigma[i];
      scores[i] = rawScore;
      scoreSum += rawScore;
      activeCount += 1;
      isDnfDraw[i] = 0;
    }

    // Safety Car field compression + pit-window shuffle
    if (activeCount > 1 && rand() < scProb) {
      const packMean = scoreSum / activeCount;
      for (let i = 0; i < n; i += 1) {
        if (!isDns[i]) {
          scores[i] = packMean + 0.75 * (scores[i] - packMean) + randn() * 1.4;
        }
      }
    }

    // Empirical DNF draws
    for (let i = 0; i < n; i += 1) {
      if (isDns[i]) continue;
      if (rand() < dnfProb[i]) {
        isDnfDraw[i] = 1;
        dnfCounts[i] += 1;
        scores[i] += 1000.0;
      } else {
        scores[i] += randn() * 0.01;
      }
    }

    // Insertion sort on order[0..n-1] (n <= 24 is faster than Array.sort)
    for (let i = 1; i < n; i += 1) {
      const keyIdx = order[i];
      const keyScore = scores[keyIdx];
      let j = i - 1;
      while (j >= 0 && scores[order[j]] > keyScore) {
        order[j + 1] = order[j];
        j -= 1;
      }
      order[j + 1] = keyIdx;
    }

    for (let rank = 0; rank < n; rank += 1) {
      const idx = order[rank];
      const finishPos = rank + 1;
      posMatrix[idx * nSims + s] = finishPos;
      if (isDns[idx]) continue;

      posSum[idx] += finishPos;
      if (!isDnfDraw[idx]) {
        if (finishPos === 1) winCounts[idx] += 1;
        if (finishPos <= 3) top3Counts[idx] += 1;
        if (finishPos <= 5) top5Counts[idx] += 1;
        if (finishPos <= 10) {
          ptsCounts[idx] += 1;
          ptsSum[idx] += F1_POINTS_TABLE[finishPos - 1];
        }
      }
    }
  }

  const simExpFinishes = rows.map((_, i) => (isDns[i] ? 999 : posSum[i] / nSims));
  const rankOrder = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => simExpFinishes[a] - simExpFinishes[b],
  );
  const predictedPosMap = new Int32Array(n);
  rankOrder.forEach((drvIdx, rIdx) => {
    predictedPosMap[drvIdx] = rIdx + 1;
  });

  const sortedScratch = new Uint8Array(nSims);
  const simRows: DriverPredictionRow[] = [];
  const deltas: Record<string, WhatIfDelta> = {};

  for (let i = 0; i < n; i += 1) {
    const r = rows[i];
    const ov = scenario.driverOverrides[r.abbreviation];
    const dns = Boolean(ov?.dns);
    const offset = i * nSims;
    sortedScratch.set(posMatrix.subarray(offset, offset + nSims));
    sortedScratch.sort();

    const q = (p: number) => sortedScratch[Math.min(nSims - 1, Math.floor(p * (nSims - 1)))];

    const winProb = dns ? 0 : Number(((winCounts[i] / nSims) * 100).toFixed(1));
    const top3Prob = dns ? 0 : Number(((top3Counts[i] / nSims) * 100).toFixed(1));
    const top5Prob = dns ? 0 : Number(((top5Counts[i] / nSims) * 100).toFixed(1));
    const ptsProb = dns ? 0 : Number(((ptsCounts[i] / nSims) * 100).toFixed(1));
    const dnfPctOut = dns ? 100 : Number(((dnfCounts[i] / nSims) * 100).toFixed(1));
    const expFin = dns ? n : Number((posSum[i] / nSims).toFixed(2));
    const expPts = dns ? 0 : Number((ptsSum[i] / nSims).toFixed(2));
    const predPos = predictedPosMap[i];

    const newGrid = gridMap[r.abbreviation] ?? r.actual_starting_grid;

    simRows.push({
      ...r,
      actual_starting_grid: newGrid,
      is_pit_lane_start: ov?.pitLane ?? r.is_pit_lane_start,
      predicted_position: predPos,
      expected_finish: expFin,
      exp_finish_classified: expFin,
      median_finish: q(0.5),
      expected_points: expPts,
      win_probability: winProb,
      top3_probability: top3Prob,
      top5_probability: top5Prob,
      points_probability: ptsProb,
      dnf_probability: dnfPctOut,
      p5: q(0.05),
      p10: q(0.1),
      p25: q(0.25),
      p50: q(0.5),
      p75: q(0.75),
      p90: q(0.9),
      p95: q(0.95),
    });

    const baseWin = toPct(r.win_probability);
    const basePod = toPct(r.top3_probability);
    const basePos = r.predicted_position ?? predPos;
    const baseExp = r.expected_finish ?? expFin;

    deltas[r.abbreviation] = {
      winDelta: Number((winProb - baseWin).toFixed(1)),
      podDelta: Number((top3Prob - basePod).toFixed(1)),
      posDelta: basePos - predPos,
      expDelta: Number((expFin - baseExp).toFixed(2)),
    };
  }

  return { rows: simRows, deltas, nSimulations: nSims };
}
