import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BarChart3, Bell, Cpu, Download, LayoutDashboard, RefreshCw, Trophy, X } from 'lucide-react';
import { api, clearArchiveCache } from './api';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { StandingsMode } from './components/StandingsView';
import { usePwa } from './hooks/usePwa';
import type { PredictionStage, RoundSummary } from './types';

const loadPredictionView = () => import('./components/PredictionView');
const loadEvaluationsView = () => import('./components/EvaluationsView');
const loadStandingsView = () => import('./components/StandingsView');
const loadAboutView = () => import('./components/AboutView');

const PredictionView = lazy(() =>
  loadPredictionView().then((m) => ({ default: m.PredictionView })),
);
const EvaluationsView = lazy(() =>
  loadEvaluationsView().then((m) => ({ default: m.EvaluationsView })),
);
const StandingsView = lazy(() =>
  loadStandingsView().then((m) => ({ default: m.StandingsView })),
);
const AboutView = lazy(() =>
  loadAboutView().then((m) => ({ default: m.AboutView })),
);

const SCREEN_LOADERS: Record<'predict' | 'evaluations' | 'standings' | 'about', () => Promise<unknown>> = {
  predict: loadPredictionView,
  evaluations: loadEvaluationsView,
  standings: loadStandingsView,
  about: loadAboutView,
};

type Screen = 'dashboard' | 'predict' | 'evaluations' | 'standings' | 'about' | 'notfound';

const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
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
    title: 'ApexGrid :Circuit Explorer',
    description:
      'Explore Formula 1 circuit telemetry blueprints, weekend schedules, downforce profiles, and cached prediction stages on ApexGrid.',
    canonicalPath: '/circuit',
  },
  predict: {
    title: 'ApexGrid :Race Predictions',
    description:
      'Zero-leakage Formula 1 race predictions with P5–P95 Monte Carlo finish bands, pit strategy projections, and win/podium/DNF probabilities.',
    canonicalPath: '/prediction',
  },
  evaluations: {
    title: 'ApexGrid :Model Evaluations',
    description:
      'Audit post-race Formula 1 prediction accuracy with MAE, Spearman correlation, top-10 overlap, Brier scores, and driver residual tracking.',
    canonicalPath: '/evaluation',
  },
  standings: {
    title: 'ApexGrid :F1 Standings',
    description:
      'Track Formula 1 WDC, WCC, and Sprint standings with cumulative title trajectories, teammate head-to-head splits, and reliability telemetry.',
    canonicalPath: '/standings',
  },
  about: {
    title: 'About ApexGrid — Methodology, Disclaimer & Privacy',
    description:
      'Learn about ApexGrid’s FastF1 + XGBoost/RF/Ridge architecture, 10,000-run Monte Carlo simulations, unofficial F1 disclaimer, MIT license, and privacy.',
    canonicalPath: '/about',
  },
  notfound: {
    title: '404 :Page Not Found',
    description: 'The requested ApexGrid route could not be found.',
    canonicalPath: '/',
  },
};

function formatDataTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

type BoardTab = 'wdc' | 'wcc' | 'sprint';
export type PredViewMode = 'table' | 'split';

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

function parseLocation(): {
  screen: Screen;
  year: number | null;
  roundParam: string | null;
  boardTab: BoardTab;
  trackedDriver: string;
  predStage: PredictionStage | null;
  predTeam: string | null;
  predView: PredViewMode;
  predPins: string[];
} {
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
  const predView: PredViewMode = viewRaw === 'split' ? 'split' : 'table';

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

function resolveRoundParam(rounds: RoundSummary[], param: string | null): RoundSummary | null {
  if (!param) return null;
  if (/^\d+$/.test(param)) {
    const num = Number(param);
    return rounds.find((r) => r.round_number === num) ?? null;
  }
  const key = param.toLowerCase();
  return rounds.find((r) => r.track_key === key) ?? null;
}

function buildRouteUrl(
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

declare global {
  interface Window {
    OneSignalDeferred?: Array<(oneSignal: {
      init: (opts: Record<string, unknown>) => Promise<void>;
      Slidedown?: { promptPush: () => Promise<void> };
      Notifications?: { requestPermission?: () => Promise<void>; permission?: boolean };
      User?: {
        PushSubscription?: {
          optedIn?: boolean;
          optIn?: () => Promise<void>;
          optOut?: () => Promise<void>;
        };
      };
    }) => void | Promise<void>>;
  }
}

const ALERTS_STORAGE_KEY = 'apexgrid:alerts-subscribed';

function readOptimisticAlertsState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(ALERTS_STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function persistAlertsState(optedIn: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ALERTS_STORAGE_KEY, optedIn ? 'true' : 'false');
  } catch {
    // Ignore storage access errors
  }
}

export default function App() {
  const initialLoc = useRef(parseLocation());
  const currentUtcYear = new Date().getUTCFullYear();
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
  const prevNavKeyRef = useRef<string>('');
  const [seasons, setSeasons] = useState<number[]>([currentUtcYear]);
  const [manifestReady, setManifestReady] = useState<boolean>(false);
  const [manifestGeneratedAt, setManifestGeneratedAt] = useState<string | null>(null);
  const [rounds, setRounds] = useState<RoundSummary[]>([]);
  const [selectedRound, setSelectedRound] = useState<RoundSummary | null>(null);
  const [roundsLoading, setRoundsLoading] = useState<boolean>(true);
  const [roundsError, setRoundsError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [quickStage, setQuickStage] = useState<PredictionStage>('post_race');
  const [alertsSubscribed, setAlertsSubscribed] = useState<boolean>(() => readOptimisticAlertsState());
  const [alertsBusy, setAlertsBusy] = useState<boolean>(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const alertsSdkFailedRef = useRef<boolean>(false);
  const alertsTimeoutRef = useRef<number | null>(null);
  const oneSignalBootedRef = useRef<boolean>(false);
  const { isOnline, needRefresh, canInstall, applyUpdate, dismissUpdate, promptInstall } = usePwa();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const navRef = useRef<HTMLElement | null>(null);
  const [navInd, setNavInd] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const pendingRoundKeyRef = useRef<string | null>(initialLoc.current.roundParam);
  const isPopStateRef = useRef<boolean>(false);
  const hasSyncedInitialRef = useRef<boolean>(false);
  const forceReplaceRef = useRef<boolean>(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .manifest(controller.signal)
      .then((m) => {
        if (controller.signal.aborted) return;
        if (typeof m.generated_at === 'string' && m.generated_at.trim()) {
          setManifestGeneratedAt(m.generated_at.trim());
        }
        if (Array.isArray(m.seasons) && m.seasons.length > 0) {
          setSeasons(m.seasons);
          setYear((curr) => {
            if (m.seasons.includes(curr)) return curr;
            forceReplaceRef.current = true;
            return m.default_season && m.seasons.includes(m.default_season) ? m.default_season : m.seasons[0];
          });
        }
      })
      .catch(() => {
        // Ignore aborts/errors; fall back to currentUtcYear
      })
      .finally(() => {
        if (!controller.signal.aborted) setManifestReady(true);
      });
    return () => {
      controller.abort();
    };
  }, []);

  const bootOneSignal = useCallback(() => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined' || oneSignalBootedRef.current) return;
    oneSignalBootedRef.current = true;
    let scriptEl = document.querySelector('script[src*="OneSignalSDK.page.js"]') as HTMLScriptElement | null;
    const onScriptError = () => {
      alertsSdkFailedRef.current = true;
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
      setAlertsBusy(false);
      setAlertsError('Push alerts unavailable (SDK failed to load).');
    };
    if (!scriptEl) {
      const s = document.createElement('script');
      s.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      s.defer = true;
      s.addEventListener('error', onScriptError);
      document.head.appendChild(s);
      scriptEl = s;
    } else {
      scriptEl.addEventListener('error', onScriptError);
    }
    const base = import.meta.env.BASE_URL || '/';
    const swScope = base.endsWith('/') ? base : `${base}/`;
    const swPath = `${swScope.replace(/^\/+/, '')}OneSignalSDKWorker.js`;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId,
          serviceWorkerPath: swPath,
          serviceWorkerParam: { scope: swScope },
        });
        alertsSdkFailedRef.current = false;
        setAlertsError(null);
        const optedIn = Boolean(
          OneSignal.User?.PushSubscription?.optedIn ?? OneSignal.Notifications?.permission,
        );
        setAlertsSubscribed(optedIn);
        persistAlertsState(optedIn);
      } catch {
        alertsSdkFailedRef.current = true;
        setAlertsError('Push alerts could not initialize in this browser.');
      }
    });
  }, []);

  useEffect(() => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timerId: number | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => bootOneSignal(), { timeout: 2500 });
    } else {
      timerId = window.setTimeout(() => bootOneSignal(), 2500);
    }
    return () => {
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
    };
  }, [bootOneSignal]);

  const handleToggleAlerts = () => {
    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
    if (!appId || typeof window === 'undefined') return;
    bootOneSignal();
    if (alertsSdkFailedRef.current) {
      setAlertsBusy(false);
      setAlertsError('Push alerts unavailable (SDK blocked or failed to load).');
      return;
    }
    setAlertsBusy(true);
    setAlertsError(null);
    if (alertsTimeoutRef.current !== null) {
      window.clearTimeout(alertsTimeoutRef.current);
    }
    alertsTimeoutRef.current = window.setTimeout(() => {
      alertsTimeoutRef.current = null;
      setAlertsBusy(false);
      setAlertsError('Push alerts timed out (SDK blocked or unreachable).');
    }, 8000);
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      if (alertsTimeoutRef.current !== null) {
        window.clearTimeout(alertsTimeoutRef.current);
        alertsTimeoutRef.current = null;
      }
      try {
        const sub = OneSignal.User?.PushSubscription;
        const currentlyOn = Boolean(sub?.optedIn ?? (alertsSubscribed && OneSignal.Notifications?.permission));
        if (currentlyOn) {
          if (sub?.optOut) {
            await sub.optOut();
            setAlertsSubscribed(false);
            persistAlertsState(false);
            setAlertsError(null);
          } else {
            setAlertsError('To unsubscribe, disable notifications in browser site settings.');
          }
          return;
        }
        if (OneSignal.Notifications?.permission && sub?.optIn) {
          await sub.optIn();
        } else if (OneSignal.Slidedown?.promptPush) {
          await OneSignal.Slidedown.promptPush();
        } else if (OneSignal.Notifications?.requestPermission) {
          await OneSignal.Notifications.requestPermission();
        }
        const nextOptedIn = Boolean(sub?.optedIn ?? OneSignal.Notifications?.permission);
        setAlertsSubscribed(nextOptedIn);
        persistAlertsState(nextOptedIn);
        setAlertsError(null);
      } catch {
        setAlertsError('Unable to update push alert preference.');
      } finally {
        setAlertsBusy(false);
      }
    });
  };

  useEffect(() => {
    if (!manifestReady) return;
    const controller = new AbortController();
    setRoundsLoading(true);
    setRoundsError(null);
    api
      .rounds(year, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setRounds(res.rounds);
        const preferred =
          res.rounds.find((r) => r.cached_stages.length > 0) ||
          res.rounds[0] ||
          null;
        const requestedParam = pendingRoundKeyRef.current;
        pendingRoundKeyRef.current = null;
        const matchedRequested = resolveRoundParam(res.rounds, requestedParam);
        if (requestedParam && !matchedRequested) {
          forceReplaceRef.current = true;
        }
        setSelectedRound((prev) =>
          matchedRequested ||
          (prev && res.rounds.find((r) => r.track_key === prev.track_key)) ||
          preferred,
        );
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        setRounds([]);
        setSelectedRound(null);
        setRoundsError(err instanceof Error ? err.message : 'Unable to load static archive');
      })
      .finally(() => {
        if (!controller.signal.aborted) setRoundsLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [manifestReady, year, refreshKey]);

  const handleRefreshArchive = () => {
    clearArchiveCache(year);
    setRefreshKey((k) => k + 1);
  };

  const handleInspectRound = (round: RoundSummary, stage: PredictionStage) => {
    setSelectedRound(round);
    setQuickStage(stage);
    setPredStage(stage);
    setScreen('predict');
  };

  const navItems: Array<{ key: Exclude<Screen, 'about' | 'notfound'>; label: string; icon: typeof LayoutDashboard }> = [
    { key: 'dashboard', label: 'Circuit', icon: LayoutDashboard },
    { key: 'predict', label: 'Prediction', icon: Cpu },
    { key: 'evaluations', label: 'Evaluation', icon: BarChart3 },
    { key: 'standings', label: 'Standings', icon: Trophy },
  ];

  const measureNavIndicator = useCallback(() => {
    const idx = navItems.findIndex((it) => it.key === screen);
    const btn = tabRefs.current[idx];
    if (!btn) {
      setNavInd(null);
      return;
    }
    setNavInd({
      left: btn.offsetLeft,
      top: btn.offsetTop,
      width: btn.offsetWidth,
      height: btn.offsetHeight,
    });
  }, [screen]);

  const prefetchScreen = useCallback((target: Screen) => {
    if (target === 'dashboard' || target === 'notfound') return;
    SCREEN_LOADERS[target]().catch(() => {});
  }, []);

  const navigateToScreen = useCallback(async (next: Screen) => {
    if (next === screen) return;
    if (next !== 'dashboard' && next !== 'notfound') {
      try {
        await SCREEN_LOADERS[next]();
      } catch {
        // Fallback to normal render if preload fails
      }
    }
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready?: Promise<void>;
        finished?: Promise<void>;
        updateCallbackDone?: Promise<void>;
      };
    };
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (
      !reduced &&
      document.visibilityState === 'visible' &&
      typeof doc.startViewTransition === 'function'
    ) {
      try {
        const vt = doc.startViewTransition(() => {
          flushSync(() => setScreen(next));
        });
        vt?.ready?.catch(() => {});
        vt?.finished?.catch(() => {});
        vt?.updateCallbackDone?.catch(() => {});
      } catch {
        setScreen(next);
      }
    } else {
      setScreen(next);
    }
  }, [screen]);

  useLayoutEffect(() => {
    measureNavIndicator();
    let active = true;
    const navEl = navRef.current;
    document.fonts?.ready?.then(() => {
      if (active) measureNavIndicator();
    });
    if (!navEl || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measureNavIndicator);
      return () => {
        active = false;
        window.removeEventListener('resize', measureNavIndicator);
      };
    }
    const ro = new ResizeObserver(measureNavIndicator);
    ro.observe(navEl);
    window.addEventListener('resize', measureNavIndicator);
    return () => {
      active = false;
      ro.disconnect();
      window.removeEventListener('resize', measureNavIndicator);
    };
  }, [measureNavIndicator]);

  const handleNavKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % navItems.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + navItems.length) % navItems.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = navItems.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    void navigateToScreen(navItems[nextIdx].key);
    tabRefs.current[nextIdx]?.focus();
  };

  const handleSelectTrackFromEval = (trackKey: string) => {
    const found = rounds.find((r) => r.track_key === trackKey);
    if (found) setSelectedRound(found);
  };

  useEffect(() => {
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
      if (loc.year !== null) {
        setYear((prev) => (seasons.includes(loc.year!) ? loc.year! : prev));
      }
      if (loc.screen === 'standings') {
        setStandingsMode(loc.roundParam ? 'through' : 'full');
      }
      if (loc.roundParam) {
        const found = resolveRoundParam(rounds, loc.roundParam);
        if (found) {
          setSelectedRound(found);
        } else {
          pendingRoundKeyRef.current = loc.roundParam;
        }
      }
      if (loc.roundParam && window.location.search.includes('round=')) {
        forceReplaceRef.current = true;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [rounds, seasons]);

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

  useEffect(() => {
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
  }, [screen, year, selectedRound, roundsError, standingsMode, boardTab, trackedDriver, predStage, predTeam, predView, predPins]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <svg
              className="brand-mark"
              viewBox="0 0 64 24"
              width="54"
              height="20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Outer FIA Red (#e10600) continuous high-speed racing line */}
              <path
                d="M2 21L13.2 5.4C14.3 3.9 16.0 3 17.9 3H52.4L49.2 7.5H19.4L9.7 21H2Z"
                fill="#e10600"
              />
              {/* Inner FIA Red (#e10600) apex line */}
              <path
                d="M13.5 21L19.8 12.2C20.6 11.1 21.9 10.5 23.3 10.5H46.8L43.9 14.5H25.2L20.5 21H13.5Z"
                fill="#e10600"
              />
              {/* Tight-channel White (#f5f5f5) finish slash (2.4-unit parallel gap) */}
              <path
                d="M41.8 21L54.7 3H61.1L48.2 21H41.8Z"
                fill="#f5f5f5"
              />
            </svg>
            <span className="brand-title" aria-label="ApexGrid">
              <span className="brand-title-apex" aria-hidden="true">Apex</span>
              <span className="brand-title-grid" aria-hidden="true">Grid</span>
            </span>
          </div>

          <nav
            ref={navRef}
            className={`seg-control${navInd ? ' has-indicator' : ''}`}
            role="tablist"
            aria-label="Primary navigation"
          >
            {navInd && (
              <span
                className="nav-sliding-indicator"
                aria-hidden="true"
                style={{
                  width: navInd.width,
                  height: navInd.height,
                  transform: `translate(${navInd.left}px, ${navInd.top}px)`,
                }}
              />
            )}
            {navItems.map((item, idx) => {
              const Icon = item.icon;
              const active = screen === item.key;
              return (
                <button
                  key={item.key}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`nav-tab-${item.key}`}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  aria-controls={`nav-panel-${item.key}`}
                  className={`seg-btn ${active ? 'active' : ''}`}
                  onMouseEnter={() => prefetchScreen(item.key)}
                  onFocus={() => prefetchScreen(item.key)}
                  onClick={() => navigateToScreen(item.key)}
                  onKeyDown={(e) => handleNavKeyDown(e, idx)}
                >
                  <span className="seg-btn-inner">
                    <Icon size={14} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="topbar-actions">
            {Boolean(import.meta.env.VITE_ONESIGNAL_APP_ID) && (
              <button
                type="button"
                className={`btn btn-alerts ${alertsSubscribed ? 'active' : ''}`}
                onMouseEnter={bootOneSignal}
                onFocus={bootOneSignal}
                onClick={handleToggleAlerts}
                disabled={alertsBusy}
                aria-pressed={alertsSubscribed}
                title={
                  alertsError
                    ? alertsError
                    : alertsSubscribed
                      ? 'Race Alerts active — click to unsubscribe'
                      : 'Subscribe to race prediction & result push alerts'
                }
              >
                <Bell size={13} color={alertsSubscribed ? 'var(--cyan)' : 'currentColor'} aria-hidden="true" />
                <span className="alerts-btn-label">
                  {alertsBusy ? 'Alerts…' : alertsSubscribed ? 'Alerts On' : 'Alerts'}
                </span>
              </button>
            )}

            {canInstall && (
              <button
                type="button"
                className="btn btn-pwa-install"
                onClick={() => void promptInstall()}
                title="Install ApexGrid as a desktop or mobile app"
              >
                <Download size={13} aria-hidden="true" />
                <span className="pwa-install-label">Install</span>
              </button>
            )}

            <div
              className={`topbar-status${isOnline ? '' : ' is-offline'}`}
              aria-live="polite"
              title={
                isOnline
                  ? 'Static Season Showcase · Auto Walk-Forward Selection'
                  : 'Offline mode · Serving cached predictions & telemetry'
              }
            >
              <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} aria-hidden="true" />
              <span className="topbar-status-text">
                {isOnline ? `${year} ARCHIVE · AUTO` : 'OFFLINE · CACHED'}
              </span>
              <span className="topbar-status-compact">{isOnline ? `${year} AUTO` : 'OFFLINE'}</span>
            </div>
          </div>
        </div>
      </header>

      <main
        className="main-content"
        id={`nav-panel-${screen}`}
        role="tabpanel"
        aria-labelledby={`nav-tab-${screen}`}
      >
        <div key={screen} className="apex-enter">
          {screen === 'dashboard' && (
            <ErrorBoundary scope="circuit">
              <DashboardView
                year={year}
                seasons={seasons}
                onYearChange={setYear}
                rounds={rounds}
                selectedRound={selectedRound}
                onSelectRound={setSelectedRound}
                onInspectStage={handleInspectRound}
                onRefreshArchive={handleRefreshArchive}
                loading={roundsLoading}
                error={roundsError}
              />
            </ErrorBoundary>
          )}

          {screen === 'predict' && (
            <ErrorBoundary scope="prediction">
              <Suspense
                fallback={
                  <div className="panel" aria-live="polite" aria-busy="true">
                    <div className="panel-body">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-row" />
                      ))}
                    </div>
                  </div>
                }
              >
                <PredictionView
                  year={year}
                  seasons={seasons}
                  onYearChange={setYear}
                  rounds={rounds}
                  selectedRound={selectedRound}
                  onSelectRound={setSelectedRound}
                  initialStage={predStage ?? quickStage}
                  initialTeam={predTeam}
                  initialViewMode={predView}
                  initialPins={predPins}
                  onStageChange={setPredStage}
                  onTeamChange={setPredTeam}
                  onViewModeChange={setPredView}
                  onPinsChange={setPredPins}
                  onOpenEvaluation={() => void navigateToScreen('evaluations')}
                  roundsLoading={roundsLoading}
                  roundsError={roundsError}
                  onRefreshArchive={handleRefreshArchive}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {screen === 'evaluations' && (
            <ErrorBoundary scope="evaluation">
              <Suspense
                fallback={
                  <div className="panel" aria-live="polite" aria-busy="true">
                    <div className="panel-body">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-row" />
                      ))}
                    </div>
                  </div>
                }
              >
                <EvaluationsView
                  year={year}
                  seasons={seasons}
                  onYearChange={setYear}
                  selectedTrackKey={selectedRound?.track_key ?? pendingRoundKeyRef.current}
                  onSelectTrack={handleSelectTrackFromEval}
                  trackedDriver={trackedDriver}
                  onTrackedDriverChange={setTrackedDriver}
                  roundsError={roundsError}
                  onRefreshArchive={handleRefreshArchive}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {screen === 'standings' && (
            <ErrorBoundary scope="standings">
              <Suspense
                fallback={
                  <div className="panel" aria-live="polite" aria-busy="true">
                    <div className="panel-body">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-row" />
                      ))}
                    </div>
                  </div>
                }
              >
                <StandingsView
                  year={year}
                  seasons={seasons}
                  onYearChange={setYear}
                  rounds={rounds}
                  selectedRound={selectedRound}
                  onSelectRound={setSelectedRound}
                  standingsMode={standingsMode}
                  onStandingsModeChange={setStandingsMode}
                  boardTab={boardTab}
                  onBoardTabChange={setBoardTab}
                  roundsError={roundsError}
                  onRefreshArchive={handleRefreshArchive}
                />
              </Suspense>
            </ErrorBoundary>
          )}
          {screen === 'about' && (
            <ErrorBoundary scope="about">
              <Suspense
                fallback={
                  <div className="panel" aria-live="polite" aria-busy="true">
                    <div className="panel-body">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-row" />
                      ))}
                    </div>
                  </div>
                }
              >
                <AboutView onNavigate={(s) => void navigateToScreen(s)} />
              </Suspense>
            </ErrorBoundary>
          )}

          {screen === 'notfound' && (
            <section className="panel" aria-labelledby="notfound-title">
              <div className="panel-body notfound-body">
                <span className="notfound-code mono">ERROR 404</span>
                <h1 id="notfound-title" className="notfound-h1">
                  Page Not Found
                </h1>
                <p className="notfound-copy">
                  The route you requested does not exist on ApexGrid. Jump back to a live telemetry
                  view below.
                </p>
                <div className="about-quick-links">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void navigateToScreen('dashboard')}
                  >
                    Circuit Explorer
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void navigateToScreen('predict')}
                  >
                    Predictions
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void navigateToScreen('evaluations')}
                  >
                    Evaluations
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void navigateToScreen('standings')}
                  >
                    Standings
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void navigateToScreen('about')}
                  >
                    About
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <p className="site-footer-notice">
            Unofficial open-source Formula 1 analytics — not affiliated with Formula One Licensing
            B.V. or the FIA. Informational only, not betting advice.
          </p>
          <nav className="site-footer-links" aria-label="Footer links">
            <a
              href={`${BASE_PATH}/about`}
              onMouseEnter={() => prefetchScreen('about')}
              onFocus={() => prefetchScreen('about')}
              onClick={(e) => {
                e.preventDefault();
                void navigateToScreen('about');
              }}
            >
              About &amp; Disclaimer
            </a>
            {manifestGeneratedAt && (
              <span className="site-footer-updated">
                Data updated: {formatDataTimestamp(manifestGeneratedAt)}
              </span>
            )}
          </nav>
        </div>
      </footer>

      {needRefresh && (
        <div className="pwa-update-toast" role="status" aria-live="polite">
          <span>New ApexGrid update available</span>
          <div className="pwa-update-actions">
            <button type="button" className="pwa-update-reload" onClick={applyUpdate}>
              <RefreshCw size={12} aria-hidden="true" />
              Reload
            </button>
            <button
              type="button"
              className="pwa-update-dismiss"
              onClick={dismissUpdate}
              aria-label="Dismiss update notification"
              title="Dismiss"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
