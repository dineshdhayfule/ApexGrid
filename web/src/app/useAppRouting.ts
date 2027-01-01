import { useCallback, useEffect, useRef, useState } from 'react';
import type { StandingsMode } from '../features/standings/StandingsView';
import type { PredictionStage, RoundSummary } from '../shared/api/types';

export type Screen = 'dashboard' | 'predict' | 'evaluations' | 'standings' | 'about' | 'notfound';
export type BoardTab = 'wdc' | 'wcc' | 'sprint';
export type PredViewMode = 'table' | 'split';

export const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
const SITE_ORIGIN = 'https://apexgrid-f1.pages.dev';

const SCREEN_TO_PATH: Record<Exclude<Screen, 'notfound'>, string> = {
  dashboard: '/circuit',
  predict: '/prediction',
  evaluations: '/evaluation',
  standings: '/standings',
  about: '/about',
};

const ROUTE_META: Record<Screen, { title: string; description: string; canonicalPath: string }> = {
  dashboard: {
    title: 'ApexGrid: Circuit',
    description:
      'Explore Formula 1 circuit telemetry blueprints, weekend schedules, downforce profiles, and cached prediction stages on ApexGrid.',
    canonicalPath: '/circuit',
  },
  predict: {
    title: 'ApexGrid: Predictions',
    description:
      'Zero-leakage Formula 1 race predictions with P5–P95 Monte Carlo finish bands, pit strategy projections, and win/podium/DNF probabilities.',
    canonicalPath: '/prediction',
  },
  evaluations: {
    title: 'ApexGrid: Evaluations',
    description:
      'Audit post-race Formula 1 prediction accuracy with MAE, Spearman correlation, top-10 overlap, Brier scores, and driver residual tracking.',
    canonicalPath: '/evaluation',
  },
  standings: {
    title: 'ApexGrid: F1 Standings',
    description:
      'Track Formula 1 WDC, WCC, and Sprint standings with cumulative title trajectories, teammate head-to-head splits, and reliability telemetry.',
    canonicalPath: '/standings',
  },
  about: {
    title: 'About ApexGrid — Methodology, Disclaimer & Privacy',
    description:
      'Learn about ApexGrid’s FastF1 + XGBoost/RF/Ridge architecture, 10,000-run Monte Carlo simulations,F1 disclaimer, MIT license, and privacy.',
    canonicalPath: '/about',
  },
  notfound: {
    title: '404: Page Not Found',
    description: 'The requested ApexGrid route could not be found.',
    canonicalPath: '/',
  },
};

const VALID_PRED_STAGES = new Set<string>([
  'pre_fp1',
  'after_fp1',
  'after_fp2',
  'after_fp3',
  'after_sprint_qualifying',
  'after_sprint_race',
  'after_qualifying',
  'before_race',
  'post_race',
]);

export interface ParsedLocation {
  screen: Screen;
  year: number | null;
  roundParam: string | null;
  boardTab: BoardTab;
  trackedDriver: string;
  predStage: PredictionStage | null;
  predTeam: string | null;
  predView: PredViewMode;
  predPins: string[];
}

export function parseLocation(): ParsedLocation {
  if (typeof window === 'undefined') {
    return {
      screen: 'dashboard',
      year: null,
      roundParam: null,
      boardTab: 'wdc',
      trackedDriver: '',
      predStage: null,
      predTeam: null,
      predView: 'table',
      predPins: [],
    };
  }
  let path = window.location.pathname;
  if (BASE_PATH && (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`))) {
    path = path.slice(BASE_PATH.length);
  }
  const clean = path.replace(/\/+$/, '').toLowerCase() || '/';
  let screen: Screen = 'notfound';
  if (clean === '/' || clean === '/circuit') screen = 'dashboard';
  else if (clean === '/prediction') screen = 'predict';
  else if (clean === '/evaluation') screen = 'evaluations';
  else if (clean === '/standings') screen = 'standings';
  else if (clean === '/about') screen = 'about';

  const params = new URLSearchParams(window.location.search);
  const yearRaw = params.get('y') ?? params.get('year');
  const yearNum = yearRaw ? Number(yearRaw) : NaN;
  const year = Number.isInteger(yearNum) && yearNum >= 1950 ? yearNum : null;
  const roundRaw = (params.get('r') ?? params.get('round'))?.trim() || null;

  const tabRaw = (params.get('tab') ?? '').toLowerCase();
  const boardTab: BoardTab =
    tabRaw === 'wcc' || tabRaw === 'sprint' ? tabRaw : 'wdc';

  const driverRaw = (params.get('d') ?? '').trim().toUpperCase();
  const trackedDriver = /^[A-Z]{2,4}$/.test(driverRaw) ? driverRaw : '';

  const stageRaw = (params.get('stage') ?? '').trim().toLowerCase();
  const predStage = VALID_PRED_STAGES.has(stageRaw) ? (stageRaw as PredictionStage) : null;

  const teamRaw = (params.get('team') ?? '').trim();
  const predTeam = teamRaw.length > 0 && teamRaw.length <= 48 ? teamRaw : null;

  const viewRaw = (params.get('view') ?? '').trim().toLowerCase();
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1025;
  const predView: PredViewMode =
    viewRaw === 'split' ? 'split' : viewRaw === 'table' ? 'table' : isDesktop ? 'split' : 'table';

  const pinRaw = (params.get('pin') ?? '').trim().toUpperCase();
  const predPins = pinRaw
    ? pinRaw
        .split(',')
        .map((p) => p.trim())
        .filter((p) => /^[A-Z]{2,4}$/.test(p))
        .slice(0, 2)
    : [];

  return { screen, year, roundParam: roundRaw, boardTab, trackedDriver, predStage, predTeam, predView, predPins };
}

export function resolveRoundParam(rounds: RoundSummary[], param: string | null): RoundSummary | null {
  if (!param) return null;
  if (/^\d+$/.test(param)) {
    const num = Number(param);
    return rounds.find((r) => r.round_number === num) ?? null;
  }
  const key = param.toLowerCase();
  return rounds.find((r) => r.track_key === key) ?? null;
}

export function buildRouteUrl(
  screen: Screen,
  year: number,
  roundNumber: number | null,
  standingsMode: StandingsMode,
  boardTab: BoardTab,
  trackedDriver: string,
  predStage: PredictionStage | null,
  predTeam: string | null,
  predView: PredViewMode,
  predPins: string[],
): string {
  const params = new URLSearchParams();
  params.set('y', String(year));
  const includeRound = screen !== 'standings' || standingsMode === 'through';
  if (includeRound && roundNumber != null) {
    params.set('r', String(roundNumber).padStart(2, '0'));
  }
  if (screen === 'predict') {
    if (predStage && predStage !== 'post_race') params.set('stage', predStage);
    if (predTeam) params.set('team', predTeam);
    if (predView !== 'table') params.set('view', predView);
    if (predPins.length > 0) params.set('pin', predPins.join(','));
  }
  if (screen === 'standings' && boardTab !== 'wdc') {
    params.set('tab', boardTab);
  }
  if (screen === 'evaluations' && trackedDriver) {
    params.set('d', trackedDriver);
  }
  const qs = params.toString();
  const safeScreen: Exclude<Screen, 'notfound'> = screen === 'notfound' ? 'dashboard' : screen;
  if (safeScreen === 'about') {
    return `${BASE_PATH}${SCREEN_TO_PATH.about}`;
  }
  return `${BASE_PATH}${SCREEN_TO_PATH[safeScreen]}${qs ? `?${qs}` : ''}`;
}

export function useAppRouting(currentUtcYear: number) {
  const initialLoc = useRef(parseLocation());
  const [screen, setScreen] = useState<Screen>(initialLoc.current.screen);
  const [year, setYear] = useState<number>(initialLoc.current.year ?? currentUtcYear);
  const [standingsMode, setStandingsMode] = useState<StandingsMode>(
    initialLoc.current.screen === 'standings' && initialLoc.current.roundParam ? 'through' : 'full',
  );
  const [boardTab, setBoardTab] = useState<BoardTab>(initialLoc.current.boardTab);
  const [trackedDriver, setTrackedDriver] = useState<string>(initialLoc.current.trackedDriver);
  const [predStage, setPredStage] = useState<PredictionStage | null>(initialLoc.current.predStage);
  const [predTeam, setPredTeam] = useState<string | null>(initialLoc.current.predTeam);
  const [predView, setPredView] = useState<PredViewMode>(initialLoc.current.predView);
  const [predPins, setPredPins] = useState<string[]>(initialLoc.current.predPins);

  const [pendingRoundParam, setPendingRoundParam] = useState<string | null>(() => initialLoc.current.roundParam);
  const pendingRoundKeyRef = useRef<string | null>(initialLoc.current.roundParam);
  const pendingYearRef = useRef<number | null>(null);
  const isPopStateRef = useRef<boolean>(false);
  const hasSyncedInitialRef = useRef<boolean>(false);
  const forceReplaceRef = useRef<boolean>(false);
  const prevNavKeyRef = useRef<string>('');

  // SEO document title, meta tags & canonical link
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = ROUTE_META[screen] ?? ROUTE_META.dashboard;
    const canonicalUrl = `${SITE_ORIGIN}${meta.canonicalPath}`;
    document.title = meta.title;
    const setMetaTag = (selector: string, attr: string, value: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute(attr, value);
    };
    setMetaTag('meta[name="description"]', 'content', meta.description);
    setMetaTag('meta[property="og:title"]', 'content', meta.title);
    setMetaTag('meta[property="og:description"]', 'content', meta.description);
    setMetaTag('meta[property="og:url"]', 'content', canonicalUrl);
    setMetaTag('meta[name="twitter:title"]', 'content', meta.title);
    setMetaTag('meta[name="twitter:description"]', 'content', meta.description);
    let canonicalLink = document.querySelector('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);
  }, [screen]);

  const syncHistory = useCallback(
    (
      selectedRound: RoundSummary | null,
      roundsError: string | null,
    ) => {
      if (typeof window === 'undefined') return;
      if (screen === 'notfound') return;
      if (screen !== 'about' && !selectedRound && !roundsError) return;
      const targetUrl = buildRouteUrl(
        screen,
        year,
        selectedRound?.round_number ?? null,
        standingsMode,
        boardTab,
        trackedDriver,
        predStage,
        predTeam,
        predView,
        predPins,
      );
      const navKey = `${screen}|${year}|${selectedRound?.round_number ?? ''}|${standingsMode}`;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (isPopStateRef.current) {
        isPopStateRef.current = false;
        prevNavKeyRef.current = navKey;
        if (forceReplaceRef.current && targetUrl !== currentUrl) {
          forceReplaceRef.current = false;
          window.history.replaceState(null, '', targetUrl);
        }
        return;
      }
      if (!hasSyncedInitialRef.current || forceReplaceRef.current) {
        hasSyncedInitialRef.current = true;
        forceReplaceRef.current = false;
        prevNavKeyRef.current = navKey;
        if (targetUrl !== currentUrl) {
          window.history.replaceState(null, '', targetUrl);
        }
        return;
      }
      if (targetUrl !== currentUrl) {
        if (prevNavKeyRef.current !== navKey) {
          window.history.pushState(null, '', targetUrl);
        } else {
          window.history.replaceState(null, '', targetUrl);
        }
      }
      prevNavKeyRef.current = navKey;
    },
    [screen, year, standingsMode, boardTab, trackedDriver, predStage, predTeam, predView, predPins],
  );

  const bindPopState = useCallback(
    (
      rounds: RoundSummary[],
      seasons: number[],
      onRoundResolved: (round: RoundSummary) => void,
    ) => {
      const onPopState = () => {
        const loc = parseLocation();
        isPopStateRef.current = true;
        setScreen(loc.screen);
        setBoardTab(loc.boardTab);
        setTrackedDriver(loc.trackedDriver);
        setPredStage(loc.predStage);
        setPredTeam(loc.predTeam);
        setPredView(loc.predView);
        setPredPins(loc.predPins);
        const nextYear = loc.year;
        if (nextYear !== null) {
          if (seasons.length === 0) {
            pendingYearRef.current = nextYear;
            setYear(nextYear);
          } else if (seasons.includes(nextYear)) {
            setYear(nextYear);
          }
        }
        if (loc.screen === 'standings') {
          setStandingsMode(loc.roundParam ? 'through' : 'full');
        }
        if (loc.roundParam) {
          const found = resolveRoundParam(rounds, loc.roundParam);
          if (found) {
            onRoundResolved(found);
            setPendingRoundParam(null);
          } else {
            pendingRoundKeyRef.current = loc.roundParam;
            setPendingRoundParam(loc.roundParam);
          }
        }
        if (loc.roundParam && window.location.search.includes('round=')) {
          forceReplaceRef.current = true;
        }
      };
      window.addEventListener('popstate', onPopState);
      return () => window.removeEventListener('popstate', onPopState);
    },
    [],
  );

  return {
    screen,
    setScreen,
    year,
    setYear,
    standingsMode,
    setStandingsMode,
    boardTab,
    setBoardTab,
    trackedDriver,
    setTrackedDriver,
    predStage,
    setPredStage,
    predTeam,
    setPredTeam,
    predView,
    setPredView,
    predPins,
    setPredPins,
    pendingRoundParam,
    setPendingRoundParam,
    pendingRoundKeyRef,
    pendingYearRef,
    forceReplaceRef,
    syncHistory,
    bindPopState,
  };
}
