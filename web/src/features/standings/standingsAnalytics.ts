import { isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';
import { normalizeTeamName } from '../../shared/utils/teams';
import type { SeasonOverviewRound } from '../../shared/api/types';

export interface DriverStanding {
  abbr: string;
  team: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  top10: number;
  dnfs: number;
  starts: number;
  bestFinish: number | null;
  cumPoints: number[];
}

export interface ConstructorStanding {
  team: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  doublePoints: number;
  dnfs: number;
  starts: number;
  classified: number;
  predDnfSum: number;
  predDnfCount: number;
  cumPoints: number[];
}

export interface TeammateH2H {
  team: string;
  teamTotal: number;
  driverA: string;
  driverB: string;
  ptsA: number;
  ptsB: number;
  ptsAGp: number;
  ptsASpr: number;
  ptsBGp: number;
  ptsBSpr: number;
  reserveLabel: string;
  qualiA: number;
  qualiB: number;
  raceA: number;
  raceB: number;
}

export type WdcSortKey = 'rank' | 'abbr' | 'points' | 'wins' | 'podiums' | 'poles' | 'top10' | 'bestFinish' | 'dnfs';
export type WccSortKey = 'rank' | 'team' | 'points' | 'wins' | 'podiums' | 'poles' | 'doublePoints' | 'dnfs';
export type SprintSortKey = 'rank' | 'name' | 'points' | 'wins' | 'podiums' | 'entries';

export interface SprintDriverStanding {
  abbr: string;
  team: string;
  points: number;
  wins: number;
  podiums: number;
  entries: number;
}

export interface SprintConstructorStanding {
  team: string;
  points: number;
  wins: number;
  podiums: number;
  entries: number;
}

export interface MoverEntry {
  abbr: string;
  team: string;
  netGain: number;
  races: number;
}

export type SeasonStandingsAnalytics = NonNullable<ReturnType<typeof computeStandingsAnalytics>>;

export function computeStandingsAnalytics(rounds: SeasonOverviewRound[]) {
  if (rounds.length === 0) return null;

  const driverMap = new Map<string, DriverStanding>();
  const teamMap = new Map<string, ConstructorStanding>();
  const sprintDriverMap = new Map<string, SprintDriverStanding>();
  const sprintTeamMap = new Map<string, SprintConstructorStanding>();
  const moverMap = new Map<string, MoverEntry>();
  const teamDrivers = new Map<string, Map<string, number>>();
  const teamDriverPts = new Map<string, Map<string, number>>();
  const teamDriverGpPts = new Map<string, Map<string, number>>();
  const teamDriverSprPts = new Map<string, Map<string, number>>();
  const teamSprintPts = new Map<string, number>();
  const driverTeamsMap = new Map<string, Set<string>>();
  const driverRoundCells = new Map<
    string,
    Array<{
      gpPts: number;
      sprintPts: number;
      totalPts: number;
      classified: boolean;
      isDns: boolean;
      status: string | null;
      team: string;
      actualPos: number | null;
    }>
  >();

  rounds.forEach((r, rIdx) => {
    const teamScoredCount = new Map<string, number>();

    for (const d of r.drivers) {
      const teamName = normalizeTeamName(d.team_name) || d.team_name;
      const gpPts = d.points != null && Number.isFinite(d.points) ? d.points : 0;
      const sprPts = d.sprint_points != null && Number.isFinite(d.sprint_points) ? d.sprint_points : 0;
      const pts = gpPts + sprPts;
      const classified = isClassifiedStatus(d.status);
      const isDns = isDnsStatus(d.status);
      const act = d.actual_position;
      const quali = d.quali_pos ?? d.grid;

      const ds = driverMap.get(d.abbreviation) ?? {
        abbr: d.abbreviation,
        team: teamName,
        points: 0,
        wins: 0,
        podiums: 0,
        poles: 0,
        top10: 0,
        dnfs: 0,
        starts: 0,
        bestFinish: null,
        cumPoints: Array(rounds.length).fill(0),
      };
      if (teamName) ds.team = teamName;
      ds.points += pts;
      if (!isDns) ds.starts += 1;
      if (quali === 1) ds.poles += 1;
      if (classified && act != null && act > 0) {
        if (act === 1) ds.wins += 1;
        if (act <= 3) ds.podiums += 1;
        if (act <= 10) ds.top10 += 1;
        if (ds.bestFinish === null || act < ds.bestFinish) ds.bestFinish = act;
      } else if (!isDns) {
        ds.dnfs += 1;
      }
      ds.cumPoints[rIdx] = ds.points;
      driverMap.set(d.abbreviation, ds);

      const cs = teamMap.get(teamName) ?? {
        team: teamName,
        points: 0,
        wins: 0,
        podiums: 0,
        poles: 0,
        doublePoints: 0,
        dnfs: 0,
        starts: 0,
        classified: 0,
        predDnfSum: 0,
        predDnfCount: 0,
        cumPoints: Array(rounds.length).fill(0),
      };
      cs.points += pts;
      if (!isDns) cs.starts += 1;
      if (quali === 1) cs.poles += 1;
      if (classified && act != null && act > 0) {
        cs.classified += 1;
        if (act === 1) cs.wins += 1;
        if (act <= 3) cs.podiums += 1;
      } else if (!isDns) {
        cs.dnfs += 1;
      }
      if (!isDns && d.dnf_probability != null && Number.isFinite(d.dnf_probability)) {
        cs.predDnfSum += d.dnf_probability;
        cs.predDnfCount += 1;
      }
      teamMap.set(teamName, cs);

      if (d.sprint_pos != null || d.sprint_points != null || d.sprint_status != null) {
        const sPos = d.sprint_pos;
        const sCls = isClassifiedStatus(d.sprint_status);
        const sDrv = sprintDriverMap.get(d.abbreviation) ?? {
          abbr: d.abbreviation,
          team: teamName,
          points: 0,
          wins: 0,
          podiums: 0,
          entries: 0,
        };
        if (teamName) sDrv.team = teamName;
        sDrv.points += sprPts;
        sDrv.entries += 1;
        if (sCls && sPos === 1) sDrv.wins += 1;
        if (sCls && sPos != null && sPos >= 1 && sPos <= 3) sDrv.podiums += 1;
        sprintDriverMap.set(d.abbreviation, sDrv);

        const sTm = sprintTeamMap.get(teamName) ?? {
          team: teamName,
          points: 0,
          wins: 0,
          podiums: 0,
          entries: 0,
        };
        sTm.points += sprPts;
        sTm.entries += 1;
        if (sCls && sPos === 1) sTm.wins += 1;
        if (sCls && sPos != null && sPos >= 1 && sPos <= 3) sTm.podiums += 1;
        sprintTeamMap.set(teamName, sTm);
      }

      if (gpPts > 0) {
        teamScoredCount.set(teamName, (teamScoredCount.get(teamName) ?? 0) + 1);
      }

      const td = teamDrivers.get(teamName) ?? new Map<string, number>();
      td.set(d.abbreviation, (td.get(d.abbreviation) ?? 0) + 1);
      teamDrivers.set(teamName, td);

      const tdp = teamDriverPts.get(teamName) ?? new Map<string, number>();
      tdp.set(d.abbreviation, (tdp.get(d.abbreviation) ?? 0) + pts);
      teamDriverPts.set(teamName, tdp);

      const tdg = teamDriverGpPts.get(teamName) ?? new Map<string, number>();
      tdg.set(d.abbreviation, (tdg.get(d.abbreviation) ?? 0) + gpPts);
      teamDriverGpPts.set(teamName, tdg);

      const tds = teamDriverSprPts.get(teamName) ?? new Map<string, number>();
      tds.set(d.abbreviation, (tds.get(d.abbreviation) ?? 0) + sprPts);
      teamDriverSprPts.set(teamName, tds);

      teamSprintPts.set(teamName, (teamSprintPts.get(teamName) ?? 0) + sprPts);

      const dTeams = driverTeamsMap.get(d.abbreviation) ?? new Set<string>();
      if (teamName) dTeams.add(teamName);
      driverTeamsMap.set(d.abbreviation, dTeams);

      const dCells = driverRoundCells.get(d.abbreviation) ?? new Array(rounds.length).fill(null);
      dCells[rIdx] = {
        gpPts,
        sprintPts: sprPts,
        totalPts: pts,
        classified,
        isDns,
        status: d.status,
        team: teamName,
        actualPos: act,
      };
      driverRoundCells.set(d.abbreviation, dCells);

      const mv = moverMap.get(d.abbreviation) ?? {
        abbr: d.abbreviation,
        team: teamName,
        netGain: 0,
        races: 0,
      };
      if (teamName) mv.team = teamName;
      if (classified && !d.is_pit_lane_start && d.grid != null && act != null && act > 0) {
        mv.netGain += d.grid - act;
        mv.races += 1;
      }
      moverMap.set(d.abbreviation, mv);
    }

    for (const [team, cs] of teamMap.entries()) {
      if ((teamScoredCount.get(team) ?? 0) >= 2) cs.doublePoints += 1;
      cs.cumPoints[rIdx] = cs.points;
    }
  });

  for (const ds of driverMap.values()) {
    for (let i = 1; i < ds.cumPoints.length; i++) {
      if (ds.cumPoints[i] < ds.cumPoints[i - 1]) ds.cumPoints[i] = ds.cumPoints[i - 1];
    }
  }
  for (const cs of teamMap.values()) {
    for (let i = 1; i < cs.cumPoints.length; i++) {
      if (cs.cumPoints[i] < cs.cumPoints[i - 1]) cs.cumPoints[i] = cs.cumPoints[i - 1];
    }
  }

  const wdc = Array.from(driverMap.values()).sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      b.podiums - a.podiums ||
      (a.bestFinish ?? 99) - (b.bestFinish ?? 99),
  );

  const wcc = Array.from(teamMap.values()).sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
  );

  const sortTeamDrivers = (team: string) => {
    const counts = teamDrivers.get(team);
    const tPts = teamDriverPts.get(team);
    if (!counts) return [];
    return Array.from(counts.keys()).sort(
      (a, b) => (tPts?.get(b) ?? 0) - (tPts?.get(a) ?? 0) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
    );
  };

  const h2h: TeammateH2H[] = [];
  for (const cs of wcc) {
    const ordered = sortTeamDrivers(cs.team);
    if (ordered.length < 2) continue;
    const tPts = teamDriverPts.get(cs.team);
    const tGp = teamDriverGpPts.get(cs.team);
    const tSpr = teamDriverSprPts.get(cs.team);
    const [aAbbr, bAbbr] = ordered;
    const reserveLabel = ordered
      .slice(2)
      .map((abbr) => `${abbr} ${(tPts?.get(abbr) ?? 0).toFixed(0)}`)
      .join(', ');
    let qualiA = 0;
    let qualiB = 0;
    let raceA = 0;
    let raceB = 0;
    for (const r of rounds) {
      const da = r.drivers.find((d) => d.abbreviation === aAbbr && (normalizeTeamName(d.team_name) || d.team_name) === cs.team);
      const db = r.drivers.find((d) => d.abbreviation === bAbbr && (normalizeTeamName(d.team_name) || d.team_name) === cs.team);
      if (!da || !db) continue;
      const qa = da.quali_pos ?? da.grid;
      const qb = db.quali_pos ?? db.grid;
      if (qa != null && qb != null) {
        if (qa < qb) qualiA += 1;
        else if (qb < qa) qualiB += 1;
      }
      const ca = isClassifiedStatus(da.status);
      const cb = isClassifiedStatus(db.status);
      if (ca && !cb) raceA += 1;
      else if (cb && !ca) raceB += 1;
      else if (ca && cb && da.actual_position != null && db.actual_position != null) {
        if (da.actual_position < db.actual_position) raceA += 1;
        else if (db.actual_position < da.actual_position) raceB += 1;
      }
    }
    h2h.push({
      team: cs.team,
      teamTotal: cs.points,
      driverA: aAbbr,
      driverB: bAbbr,
      ptsA: tPts?.get(aAbbr) ?? 0,
      ptsB: tPts?.get(bAbbr) ?? 0,
      ptsAGp: tGp?.get(aAbbr) ?? 0,
      ptsASpr: tSpr?.get(aAbbr) ?? 0,
      ptsBGp: tGp?.get(bAbbr) ?? 0,
      ptsBSpr: tSpr?.get(bAbbr) ?? 0,
      reserveLabel,
      qualiA,
      qualiB,
      raceA,
      raceB,
    });
  }

  const sprintWdc = Array.from(sprintDriverMap.values()).sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
  );
  const sprintWcc = Array.from(sprintTeamMap.values()).sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
  );

  const minMoverRaces = Math.min(3, Math.max(1, rounds.length));
  const movers = Array.from(moverMap.values())
    .filter((m) => m.races >= minMoverRaces)
    .sort((a, b) => b.netGain - a.netGain);

  const poleLeader = [...wdc].sort((a, b) => b.poles - a.poles || b.points - a.points)[0] ?? null;

  const teamCompositions = wcc.map((c) => {
    const orderedDrivers = sortTeamDrivers(c.team);
    const gpMap = teamDriverGpPts.get(c.team) ?? new Map<string, number>();
    const aAbbr = orderedDrivers[0] ?? '-';
    const bAbbr = orderedDrivers[1] ?? '-';
    const driverAGp = gpMap.get(aAbbr) ?? 0;
    const driverBGp = gpMap.get(bAbbr) ?? 0;
    const reserveGp = orderedDrivers.slice(2).reduce((sum, abbr) => sum + (gpMap.get(abbr) ?? 0), 0);
    const sprintPts = teamSprintPts.get(c.team) ?? 0;
    return {
      team: c.team,
      total: c.points,
      driverA: aAbbr,
      driverAGp,
      driverB: bAbbr,
      driverBGp,
      reserveGp,
      sprintPts,
    };
  });

  const sprintRoundSet = new Set<number>(
    rounds
      .filter((r) => r.drivers.some((d) => d.sprint_pos != null || d.sprint_points != null))
      .map((r, i) => r.round_num ?? i + 1),
  );

  const heatmapRows = wdc.map((d) => ({
    abbr: d.abbr,
    team: d.team,
    points: d.points,
    teams: Array.from(driverTeamsMap.get(d.abbr) ?? []),
    cells: driverRoundCells.get(d.abbr) ?? [],
  }));

  return {
    rounds,
    wdc,
    wcc,
    sprintWdc,
    sprintWcc,
    h2h,
    teamCompositions,
    sprintRoundSet,
    heatmapRows,
    topGainers: movers.filter((m) => m.netGain > 0).slice(0, 5),
    topLosers: movers.filter((m) => m.netGain < 0).sort((a, b) => a.netGain - b.netGain).slice(0, 5),
    poleLeader,
  };
}
