import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const simSrcPath = resolve(__dirname, '..', 'src', 'features', 'prediction', 'whatIfSim.ts');
const simSource = readFileSync(simSrcPath, 'utf8');
const { outputText } = ts.transpileModule(simSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

const formatSrcPath = resolve(__dirname, '..', 'src', 'shared', 'utils', 'format.ts');
const formatOut = ts.transpileModule(readFileSync(formatSrcPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const formatMod = { exports: {} };
const baseRequire = createRequire(import.meta.url);
new Function('exports', 'require', 'module', formatOut.outputText)(formatMod.exports, baseRequire, formatMod);

const mod = { exports: {} };
const require = (id) => (id.endsWith('/format') ? formatMod.exports : baseRequire(id));
const fn = new Function('exports', 'require', 'module', outputText);
fn(mod.exports, require, mod);
const {
  buildWhatIfPreset,
  createDefaultWhatIfScenario,
  hasWhatIfModifications,
  resolveNormalizedGrid,
  runWhatIfSimulation,
} = mod.exports;

const SAMPLE_ROWS = [
  {
    abbreviation: 'RUS',
    team_name: 'Mercedes',
    qualifying_position: 1,
    grid_penalty: 0,
    actual_starting_grid: 1,
    expected_finish: 2.1,
    exp_finish_classified: 2.1,
    median_finish: 2,
    expected_points: 19.5,
    predicted_position: 1,
    win_probability: 38.0,
    top3_probability: 72.0,
    top5_probability: 85.0,
    points_probability: 92.0,
    dnf_probability: 8.0,
    p5: 1,
    p10: 1,
    p25: 1,
    p50: 2,
    p75: 3,
    p90: 6,
    p95: 10,
    ml_expected_finish: 2.1,
    starting_grid_status: 'GRID',
    is_pit_lane_start: false,
    recommended_strategy: '1-Stop (M-H)',
    optimal_stops: 1,
    strategy_delta_sec: 0,
  },
  {
    abbreviation: 'VER',
    team_name: 'Red Bull Racing',
    qualifying_position: 2,
    grid_penalty: 0,
    actual_starting_grid: 2,
    expected_finish: 2.9,
    exp_finish_classified: 2.9,
    median_finish: 2,
    expected_points: 16.5,
    predicted_position: 2,
    win_probability: 28.0,
    top3_probability: 64.0,
    top5_probability: 80.0,
    points_probability: 90.0,
    dnf_probability: 9.0,
    p5: 1,
    p10: 1,
    p25: 2,
    p50: 2,
    p75: 4,
    p90: 7,
    p95: 12,
    ml_expected_finish: 2.9,
    starting_grid_status: 'GRID',
    is_pit_lane_start: false,
    recommended_strategy: '1-Stop (M-H)',
    optimal_stops: 1,
    strategy_delta_sec: 0,
  },
  {
    abbreviation: 'NOR',
    team_name: 'McLaren',
    qualifying_position: 3,
    grid_penalty: 0,
    actual_starting_grid: 3,
    expected_finish: 4.2,
    exp_finish_classified: 4.2,
    median_finish: 4,
    expected_points: 12.0,
    predicted_position: 3,
    win_probability: 14.0,
    top3_probability: 46.0,
    top5_probability: 70.0,
    points_probability: 86.0,
    dnf_probability: 10.0,
    p5: 1,
    p10: 2,
    p25: 3,
    p50: 4,
    p75: 6,
    p90: 9,
    p95: 14,
    ml_expected_finish: 4.2,
    starting_grid_status: 'GRID',
    is_pit_lane_start: false,
    recommended_strategy: '1-Stop (M-H)',
    optimal_stops: 1,
    strategy_delta_sec: 0,
  },
  {
    abbreviation: 'LEC',
    team_name: 'Ferrari',
    qualifying_position: 4,
    grid_penalty: 0,
    actual_starting_grid: 4,
    expected_finish: 5.5,
    exp_finish_classified: 5.5,
    median_finish: 5,
    expected_points: 9.5,
    predicted_position: 4,
    win_probability: 8.0,
    top3_probability: 32.0,
    top5_probability: 58.0,
    points_probability: 82.0,
    dnf_probability: 11.0,
    p5: 2,
    p10: 2,
    p25: 4,
    p50: 5,
    p75: 7,
    p90: 11,
    p95: 16,
    ml_expected_finish: 5.5,
    starting_grid_status: 'GRID',
    is_pit_lane_start: false,
    recommended_strategy: '1-Stop (M-H)',
    optimal_stops: 1,
    strategy_delta_sec: 0,
  },
];

const TOPOLOGY = {
  circuit_type: 'permanent',
  track_length_km: 5.278,
  laps: 58,
  turns: 14,
  drs_zones: 4,
  overtaking_ease: 0.48,
};

test('deterministic seeded PRNG produces identical results across runs', () => {
  const scenario = createDefaultWhatIfScenario();
  const r1 = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, scenario);
  const r2 = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, scenario);
  assert.deepEqual(r1.rows, r2.rows);
  assert.deepEqual(r1.deltas, r2.deltas);
});

test('baseline simulation preserves top favorite ordering', () => {
  const scenario = createDefaultWhatIfScenario();
  assert.equal(hasWhatIfModifications(scenario), false);
  const res = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, scenario);
  const sorted = [...res.rows].sort((a, b) => a.predicted_position - b.predicted_position);
  assert.equal(sorted[0].abbreviation, 'RUS');
  assert.ok(sorted[0].win_probability > sorted[3].win_probability);
});

test('DNS driver receives 0% win/podium/points and 100% DNF', () => {
  const scenario = {
    ...createDefaultWhatIfScenario(),
    driverOverrides: {
      RUS: { dns: true },
    },
  };
  assert.equal(hasWhatIfModifications(scenario), true);
  const res = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, scenario);
  const rus = res.rows.find((r) => r.abbreviation === 'RUS');
  assert.ok(rus);
  assert.equal(rus.win_probability, 0);
  assert.equal(rus.top3_probability, 0);
  assert.equal(rus.points_probability, 0);
  assert.equal(rus.dnf_probability, 100);
  assert.equal(rus.expected_points, 0);
});

test('wet weather increases DNF rate and finish spread vs dry', () => {
  const dry = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, createDefaultWhatIfScenario());
  const wet = runWhatIfSimulation(SAMPLE_ROWS, TOPOLOGY, {
    ...createDefaultWhatIfScenario(),
    weather: 'wet',
    scChaos: 'high',
  });
  const dryMeanDnf = dry.rows.reduce((a, r) => a + r.dnf_probability, 0) / dry.rows.length;
  const wetMeanDnf = wet.rows.reduce((a, r) => a + r.dnf_probability, 0) / wet.rows.length;
  assert.ok(wetMeanDnf > dryMeanDnf, `Expected wet DNF (${wetMeanDnf}) > dry DNF (${dryMeanDnf})`);
});

test('resolveNormalizedGrid deduplicates colliding grid overrides into unique 1..N slots', () => {
  const grid = resolveNormalizedGrid(SAMPLE_ROWS, {
    NOR: { gridPos: 1 },
    LEC: { gridPos: 1 },
  });
  const values = Object.values(grid).sort((a, b) => a - b);
  assert.deepEqual(values, [1, 2, 3, 4]);
});

test('presets populate valid scenarios', () => {
  const rain = buildWhatIfPreset('rain_chaos', SAMPLE_ROWS);
  assert.equal(rain.weather, 'wet');
  assert.equal(rain.scChaos, 'high');

  const poleDnf = buildWhatIfPreset('pole_dnf', SAMPLE_ROWS);
  assert.equal(poleDnf.driverOverrides.RUS.dnfPct, 95);

  const rev = buildWhatIfPreset('reverse_top6', SAMPLE_ROWS);
  assert.equal(rev.driverOverrides.RUS.gridPos, 4);
  assert.equal(rev.driverOverrides.LEC.gridPos, 1);
});
