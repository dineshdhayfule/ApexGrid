import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api/mappers';
import { isClassifiedStatus } from '../../shared/utils/format';
import type {
  EvaluationDetailResponse,
  EvaluationSummary,
  ModelComparisonResponse,
  SeasonOverviewResponse,
} from '../../shared/api/types';

export interface ArchetypeSplit {
  label: string;
  count: number;
  hits: number;
  hitPct: number;
  avgMae: number | null;
}

export interface ResidualLeaderEntry {
  abbr: string;
  team: string;
  sumDelta: number;
  count: number;
}

export function useEvaluationData(year: number, parentTrackKey?: string) {
  const [list, setList] = useState<EvaluationSummary[]>([]);
  const [overview, setOverview] = useState<SeasonOverviewResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [detail, setDetail] = useState<EvaluationDetailResponse | null>(null);
  const [comparison, setComparison] = useState<ModelComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [detailRetryNonce, setDetailRetryNonce] = useState(0);
  const [circuitTypes, setCircuitTypes] = useState<Record<string, string>>({});

  const parentTrackRef = useRef(parentTrackKey);
  parentTrackRef.current = parentTrackKey;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    setComparison(null);
    setSelectedKey('');
    setOverview(null);

    Promise.all([
      api.evaluations(year, controller.signal),
      api.evaluationSeasonOverview(year, controller.signal),
      api.rounds(year, controller.signal).catch((err) => {
        if (!controller.signal.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
          if (import.meta.env.DEV) console.warn('[ApexGrid] Failed to load rounds for archetype splits:', err);
        }
        return null;
      }),
    ])
      .then(([listRes, overviewRes, roundsRes]) => {
        if (controller.signal.aborted) return;
        setList(listRes.evaluations);
        setOverview(overviewRes);
        if (roundsRes) {
          const map: Record<string, string> = {};
          for (const r of roundsRes.rounds) {
            if (r.topology?.circuit_type) {
              map[r.track_key] = r.topology.circuit_type;
            }
          }
          setCircuitTypes(map);
        } else {
          setCircuitTypes({});
        }
        const preferred = parentTrackRef.current;
        const matchesParam = (roundNum: number | null | undefined, trackKey: string): boolean => {
          if (!preferred) return false;
          if (/^\d+$/.test(preferred)) return roundNum === Number(preferred);
          return trackKey === preferred.toLowerCase();
        };
        const matchInList = preferred ? listRes.evaluations.find((e) => matchesParam(e.round_num, e.track_key)) : undefined;
        const matchInOverview = preferred ? overviewRes.rounds.find((r) => matchesParam(r.round_num, r.track_key)) : undefined;
        if (matchInList) {
          setSelectedKey(`${matchInList.year}:${matchInList.track_key}`);
        } else if (matchInOverview) {
          setSelectedKey(`${matchInOverview.year}:${matchInOverview.track_key}`);
        } else if (listRes.evaluations.length > 0) {
          const first = listRes.evaluations[0];
          setSelectedKey(`${first.year}:${first.track_key}`);
        } else if (overviewRes.rounds.length > 0) {
          const first = overviewRes.rounds[0];
          setSelectedKey(`${first.year}:${first.track_key}`);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setList([]);
        setOverview(null);
        setError(err instanceof Error ? err.message : 'Failed to load evaluations');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [year, retryNonce]);

  useEffect(() => {
    if (!parentTrackKey || overview?.rounds.length === 0) return;
    const expected = `${year}:${parentTrackKey}`;
    if (selectedKey && selectedKey !== expected && overview?.rounds.some((r) => r.track_key === parentTrackKey)) {
      setSelectedKey(expected);
    }
  }, [parentTrackKey, year, overview, selectedKey]);

  useEffect(() => {
    if (!selectedKey) return;
    const controller = new AbortController();
    const [yr, track] = selectedKey.split(':');
    const yrNum = Number(yr);
    if (!Number.isInteger(yrNum) || yrNum < 1950 || !track) {
      setDetailError('Invalid round identifier');
      setLoading(false);
      return;
    }

    setLoading(true);
    setDetailError(null);
    setDetail(null);
    setComparison(null);

    Promise.allSettled([
      api.evaluationDetail(yrNum, track, controller.signal),
      api.modelComparison(yrNum, track, controller.signal),
    ])
      .then(([detRes, cmpRes]) => {
        if (controller.signal.aborted) return;
        if (detRes.status === 'fulfilled') {
          setDetail(detRes.value);
        } else {
          setDetailError(detRes.reason instanceof Error ? detRes.reason.message : 'Failed to load evaluation detail');
        }
        if (cmpRes.status === 'fulfilled') setComparison(cmpRes.value);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [selectedKey, detailRetryNonce]);

  const overviewRounds = overview?.rounds ?? [];
  const selectedTrackKey = selectedKey.includes(':') ? selectedKey.split(':')[1] : '';
  const selectedRoundIdx = useMemo(
    () => overviewRounds.findIndex((r) => r.track_key === selectedTrackKey),
    [overviewRounds, selectedTrackKey],
  );

  const driverCodes = useMemo(() => {
    const set = new Set<string>();
    for (const r of overviewRounds) {
      for (const d of r.drivers) {
        if (d.abbreviation) set.add(d.abbreviation);
      }
    }
    return Array.from(set).sort();
  }, [overviewRounds]);

  const s = overview?.summary;
  const evalRoundsCount = s?.evaluated_rounds ?? 0;

  const aggregatedMetrics = useMemo(() => {
    const avgOf = (vals: Array<number | null | undefined>) => {
      const clean = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return clean.length > 0 ? clean.reduce((a, b) => a + b, 0) / clean.length : null;
    };
    return {
      avgWinBrier: avgOf(list.map((ev) => ev.metrics.win_brier)),
      avgPodiumBrier: avgOf(list.map((ev) => ev.metrics.podium_brier)),
      avgPointsBrier: avgOf(list.map((ev) => ev.metrics.points_brier)),
      avgDnfBrier: avgOf(list.map((ev) => ev.metrics.dnf_brier)),
      avgRps: avgOf(list.map((ev) => ev.metrics.rps)),
      avgWinLogLoss: avgOf(list.map((ev) => ev.metrics.win_log_loss)),
      avgCvMae: avgOf(list.map((ev) => ev.metrics.cv_mae)),
      winBrierEstimated: list.some((ev) => ev.metrics.win_brier_estimated),
      podiumBrierEstimated: list.some((ev) => ev.metrics.podium_brier_estimated),
      pointsBrierEstimated: list.some((ev) => ev.metrics.points_brier_estimated),
      dnfBrierEstimated: list.some((ev) => ev.metrics.dnf_brier_estimated),
      rpsEstimated: list.some((ev) => ev.metrics.rps_estimated),
      winLogLossEstimated: list.some((ev) => ev.metrics.win_log_loss_estimated),
      cvMaeIsSelection: list.some((ev) => ev.metrics.cv_mae_is_selection),
    };
  }, [list]);

  const archetypeSplits = useMemo<ArchetypeSplit[]>(() => {
    if (evalRoundsCount < 3 || overviewRounds.length === 0) return [];
    const groups = new Map<string, { label: string; count: number; hits: number; maes: number[] }>();
    for (const r of overviewRounds) {
      const rawType = (circuitTypes[r.track_key] || '').toLowerCase();
      if (!rawType) continue;
      const key = rawType === 'permanent' ? 'permanent' : 'street_temp';
      const label = key === 'permanent' ? 'Permanent Circuits' : 'Street / Temporary';
      const g = groups.get(key) ?? { label, count: 0, hits: 0, maes: [] };
      g.count += 1;
      if (r.winner_hit) g.hits += 1;
      if (typeof r.mae_expected === 'number' && Number.isFinite(r.mae_expected)) {
        g.maes.push(r.mae_expected);
      }
      groups.set(key, g);
    }
    return Array.from(groups.values()).map((g) => ({
      label: g.label,
      count: g.count,
      hits: g.hits,
      hitPct: g.count > 0 ? (g.hits / g.count) * 100 : 0,
      avgMae: g.maes.length > 0 ? g.maes.reduce((a, b) => a + b, 0) / g.maes.length : null,
    }));
  }, [evalRoundsCount, overviewRounds, circuitTypes]);

  const residualLeaders = useMemo<{
    overperformers: ResidualLeaderEntry[];
    underperformers: ResidualLeaderEntry[];
  }>(() => {
    if (evalRoundsCount < 3 || overviewRounds.length === 0) {
      return { overperformers: [], underperformers: [] };
    }
    const acc = new Map<string, ResidualLeaderEntry>();
    for (const r of overviewRounds) {
      for (const d of r.drivers) {
        if (
          !isClassifiedStatus(d.status) ||
          d.actual_position == null ||
          d.expected_finish == null ||
          !Number.isFinite(d.actual_position) ||
          !Number.isFinite(d.expected_finish)
        ) {
          continue;
        }
        const cur = acc.get(d.abbreviation) ?? {
          abbr: d.abbreviation,
          team: d.team_name,
          sumDelta: 0,
          count: 0,
        };
        cur.sumDelta += d.expected_finish - d.actual_position;
        cur.count += 1;
        if (d.team_name) cur.team = d.team_name;
        acc.set(d.abbreviation, cur);
      }
    }
    const eligible = Array.from(acc.values()).filter((x) => x.count >= 5);
    const overperformers = [...eligible]
      .filter((x) => x.sumDelta > 0)
      .sort((a, b) => b.sumDelta - a.sumDelta)
      .slice(0, 3);
    const underperformers = [...eligible]
      .filter((x) => x.sumDelta < 0)
      .sort((a, b) => a.sumDelta - b.sumDelta)
      .slice(0, 3);
    return { overperformers, underperformers };
  }, [evalRoundsCount, overviewRounds]);

  return {
    list,
    overview,
    overviewRounds,
    summary: s,
    evalRoundsCount,
    selectedKey,
    setSelectedKey,
    selectedTrackKey,
    selectedRoundIdx,
    detail,
    comparison,
    loading,
    error,
    detailError,
    retryOverview: () => setRetryNonce((n) => n + 1),
    retryDetail: () => setDetailRetryNonce((n) => n + 1),
    driverCodes,
    aggregatedMetrics,
    archetypeSplits,
    residualLeaders,
  };
}
