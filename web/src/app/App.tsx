import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BarChart3, Bell, Cpu, Download, LayoutDashboard, Trophy } from 'lucide-react';
import { api } from '../shared/api/mappers';
import { clearArchiveCache } from '../shared/api/client';
import { DashboardView } from '../features/dashboard/DashboardView';
import { ErrorBoundary } from '../shared/components/ErrorBoundary';
import { useOneSignalAlerts } from '../shared/hooks/useOneSignalAlerts';
import { usePwa } from '../shared/hooks/usePwa';
import { usePageVisible } from '../shared/hooks/usePageVisible';
import { prefersReducedMotionNow } from '../shared/hooks/useReducedMotion';
import { TabVisibilityProvider } from '../shared/hooks/TabVisibilityContext';
import type { PredictionStage, RoundSummary } from '../shared/api/types';
import { BASE_PATH, resolveRoundParam, useAppRouting, type PredViewMode, type Screen } from './useAppRouting';

export type { PredViewMode };

const loadPredictionView = () => import('../features/prediction/PredictionView');
const loadEvaluationsView = () => import('../features/evaluation/EvaluationsView');
const loadStandingsView = () => import('../features/standings/StandingsView');
const loadAboutView = () => import('../features/about/AboutView');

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

const NAV_ITEMS: Array<{ key: Exclude<Screen, 'about' | 'notfound'>; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: 'Circuit', icon: LayoutDashboard },
  { key: 'predict', label: 'Prediction', icon: Cpu },
  { key: 'evaluations', label: 'Evaluation', icon: BarChart3 },
  { key: 'standings', label: 'Standings', icon: Trophy },
];

function formatDataTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export default function App() {
  const currentUtcYear = new Date().getUTCFullYear();
  const {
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
  } = useAppRouting(currentUtcYear);
  const [visitedTabs, setVisitedTabs] = useState<Set<Screen>>(() => new Set([screen]));
  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(screen)) return prev;
      const next = new Set(prev);
      next.add(screen);
      return next;
    });
  }, [screen]);
  const [seasons, setSeasons] = useState<number[]>([currentUtcYear]);
  const [manifestReady, setManifestReady] = useState<boolean>(false);
  const [manifestGeneratedAt, setManifestGeneratedAt] = useState<string | null>(null);
  const [rounds, setRounds] = useState<RoundSummary[]>([]);
  const [selectedRound, setSelectedRound] = useState<RoundSummary | null>(null);
  const [roundsLoading, setRoundsLoading] = useState<boolean>(true);
  const [roundsError, setRoundsError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const bypassCacheRef = useRef<boolean>(false);
  const [quickStage, setQuickStage] = useState<PredictionStage>('post_race');
  const {
    alertsEnabled,
    alertsSubscribed,
    alertsBusy,
    alertsError,
    bootOneSignal,
    handleToggleAlerts,
  } = useOneSignalAlerts();
  const { isOnline, canInstall, promptInstall } = usePwa();
  const isPageVisible = usePageVisible();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncScrolled = () => {
      document.documentElement.dataset.scrolled = window.scrollY > 12 ? 'true' : '';
    };
    syncScrolled();
    window.addEventListener('scroll', syncScrolled, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncScrolled);
      delete document.documentElement.dataset.scrolled;
    };
  }, []);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const navRef = useRef<HTMLElement | null>(null);
  const [navInd, setNavInd] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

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
          const pendingYear = pendingYearRef.current;
          pendingYearRef.current = null;
          setYear((curr) => {
            if (pendingYear !== null && m.seasons.includes(pendingYear)) return pendingYear;
            if (m.seasons.includes(curr)) return curr;
            forceReplaceRef.current = true;
            return m.default_season && m.seasons.includes(m.default_season) ? m.default_season : m.seasons[0];
          });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : 'Unable to load season manifest.';
        console.warn('[ApexGrid] Failed to load manifest, falling back to default season:', err);
        setRoundsError(msg);
      })
      .finally(() => {
        if (!controller.signal.aborted) setManifestReady(true);
      });
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!manifestReady) return;
    const controller = new AbortController();
    const bypassCache = bypassCacheRef.current;
    bypassCacheRef.current = false;
    setRoundsLoading(true);
    setRoundsError(null);
    api
      .rounds(year, controller.signal, { bypassCache })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRounds(res.rounds);
        const preferred =
          res.rounds.find((r) => r.cached_stages.length > 0) ||
          res.rounds[0] ||
          null;
        const requestedParam = pendingRoundKeyRef.current;
        pendingRoundKeyRef.current = null;
        setPendingRoundParam(null);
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
  }, [year, refreshKey, manifestReady]);

  const handleRefreshArchive = () => {
    clearArchiveCache(year);
    bypassCacheRef.current = true;
    setRefreshKey((k) => k + 1);
  };

  const handleInspectRound = (round: RoundSummary, stage: PredictionStage) => {
    setSelectedRound(round);
    setQuickStage(stage);
    setPredStage(stage);
    setScreen('predict');
  };

  const measureNavIndicator = useCallback(() => {
    const idx = NAV_ITEMS.findIndex((it) => it.key === screen);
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
    SCREEN_LOADERS[target]().catch((err) => {
      console.warn(`[ApexGrid] Screen prefetch failed for "${target}":`, err);
    });
    if (target === 'predict' && selectedRound?.track_key) {
      api.prediction(year, selectedRound.track_key, quickStage).catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.warn('[ApexGrid] Prediction prefetch failed:', err);
      });
    }
  }, [year, selectedRound?.track_key, quickStage]);

  const navigateToScreen = useCallback(async (next: Screen) => {
    if (next === screen) return;
    if (next !== 'dashboard' && next !== 'notfound') {
      try {
        await SCREEN_LOADERS[next]();
      } catch (err) {
        console.warn(`[ApexGrid] Screen preload failed for "${next}", falling back to lazy render:`, err);
      }
    }
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready?: Promise<void>;
        finished?: Promise<void>;
        updateCallbackDone?: Promise<void>;
      };
    };
    const reduced = prefersReducedMotionNow();
    if (
      !reduced &&
      document.visibilityState === 'visible' &&
      typeof doc.startViewTransition === 'function'
    ) {
      try {
        const vt = doc.startViewTransition(() => {
          flushSync(() => setScreen(next));
        });
        const ignoreTransitionAbort = (err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          console.warn('[ApexGrid] View transition error:', err);
        };
        vt?.ready?.catch(ignoreTransitionAbort);
        vt?.finished?.catch(ignoreTransitionAbort);
        vt?.updateCallbackDone?.catch(ignoreTransitionAbort);
      } catch (err) {
        console.warn('[ApexGrid] startViewTransition failed, switching screen directly:', err);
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
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % NAV_ITEMS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + NAV_ITEMS.length) % NAV_ITEMS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = NAV_ITEMS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    void navigateToScreen(NAV_ITEMS[nextIdx].key);
    tabRefs.current[nextIdx]?.focus();
  };

  const handleSelectTrackFromEval = (trackKey: string) => {
    const found = rounds.find((r) => r.track_key === trackKey);
    if (found) setSelectedRound(found);
  };

  useEffect(() => bindPopState(rounds, seasons, setSelectedRound), [bindPopState, rounds, seasons]);

  useEffect(() => {
    syncHistory(selectedRound, roundsError);
  }, [syncHistory, selectedRound, roundsError]);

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
              {/* Outer FIA Red continuous high-speed racing line */}
              <path
                d="M2 21L13.2 5.4C14.3 3.9 16.0 3 17.9 3H52.4L49.2 7.5H19.4L9.7 21H2Z"
                fill="var(--red)"
              />
              {/* Inner FIA Red apex line */}
              <path
                d="M13.5 21L19.8 12.2C20.6 11.1 21.9 10.5 23.3 10.5H46.8L43.9 14.5H25.2L20.5 21H13.5Z"
                fill="var(--red)"
              />
              {/* Tight-channel White finish slash (2.4-unit parallel gap) */}
              <path
                d="M41.8 21L54.7 3H61.1L48.2 21H41.8Z"
                fill="var(--text)"
              />
            </svg>
            <span className="brand-title" aria-label="ApexGrid">
              <span className="brand-title-apexgrid" aria-hidden="true">ApexGrid</span>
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
                  transform: `translate3d(${navInd.left}px, ${navInd.top}px, 0)`,
                }}
              />
            )}
            {NAV_ITEMS.map((item, idx) => {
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
            {alertsEnabled && (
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
                <Bell size={13} color={alertsSubscribed ? 'var(--ice)' : 'currentColor'} aria-hidden="true" />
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

      <main className="main-content">
        <div
          id="nav-panel-dashboard"
          role="tabpanel"
          aria-labelledby="nav-tab-dashboard"
          hidden={screen !== 'dashboard'}
          className={screen === 'dashboard' ? 'apex-tab-enter' : undefined}
        >
          {visitedTabs.has('dashboard') && (
            <TabVisibilityProvider isTabActive={screen === 'dashboard'} isPageVisible={isPageVisible}>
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
            </TabVisibilityProvider>
          )}
        </div>

        <div
          id="nav-panel-predict"
          role="tabpanel"
          aria-labelledby="nav-tab-predict"
          hidden={screen !== 'predict'}
          className={screen === 'predict' ? 'apex-tab-enter' : undefined}
        >
          {visitedTabs.has('predict') && (
            <TabVisibilityProvider isTabActive={screen === 'predict'} isPageVisible={isPageVisible}>
              <ErrorBoundary scope="prediction">
              <Suspense
                fallback={
                  <div className="view-skeleton" aria-live="polite" aria-busy="true">
                    <div className="skeleton skeleton-card" style={{ height: 52 }} />
                    <div className="pred-podium-stage" style={{ padding: 0 }}>
                      <div className="skeleton skeleton-card" style={{ height: 96 }} />
                      <div className="skeleton skeleton-card" style={{ height: 118 }} />
                      <div className="skeleton skeleton-card" style={{ height: 88 }} />
                    </div>
                    <div className="skeleton skeleton-card" style={{ height: 36 }} />
                    <div className="panel">
                      <div className="panel-body">
                        {Array.from({ length: 20 }).map((_, i) => (
                          <div key={i} className="skeleton skeleton-row" />
                        ))}
                      </div>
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
            </TabVisibilityProvider>
          )}
        </div>

        <div
          id="nav-panel-evaluations"
          role="tabpanel"
          aria-labelledby="nav-tab-evaluations"
          hidden={screen !== 'evaluations'}
          className={screen === 'evaluations' ? 'apex-tab-enter' : undefined}
        >
          {visitedTabs.has('evaluations') && (
            <TabVisibilityProvider isTabActive={screen === 'evaluations'} isPageVisible={isPageVisible}>
              <ErrorBoundary scope="evaluation">
              <Suspense
                fallback={
                  <div className="view-skeleton" aria-live="polite" aria-busy="true">
                    <div className="skeleton skeleton-card" style={{ height: 72 }} />
                    <div className="eval-kpi-strip">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-card" style={{ height: 88 }} />
                      ))}
                    </div>
                    <div className="skeleton skeleton-card" style={{ minHeight: 380 }} />
                  </div>
                }
              >
                <EvaluationsView
                  year={year}
                  seasons={seasons}
                  onYearChange={setYear}
                  selectedTrackKey={selectedRound?.track_key ?? pendingRoundParam}
                  onSelectTrack={handleSelectTrackFromEval}
                  trackedDriver={trackedDriver}
                  onTrackedDriverChange={setTrackedDriver}
                  roundsError={roundsError}
                  onRefreshArchive={handleRefreshArchive}
                />
              </Suspense>
            </ErrorBoundary>
            </TabVisibilityProvider>
          )}
        </div>

        <div
          id="nav-panel-standings"
          role="tabpanel"
          aria-labelledby="nav-tab-standings"
          hidden={screen !== 'standings'}
          className={screen === 'standings' ? 'apex-tab-enter' : undefined}
        >
          {visitedTabs.has('standings') && (
            <TabVisibilityProvider isTabActive={screen === 'standings'} isPageVisible={isPageVisible}>
              <ErrorBoundary scope="standings">
              <Suspense
                fallback={
                  <div className="view-skeleton" aria-live="polite" aria-busy="true">
                    <div className="skeleton skeleton-card" style={{ height: 72 }} />
                    <div className="grid-4">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-card" style={{ height: 88 }} />
                      ))}
                    </div>
                    <div className="skeleton skeleton-card" style={{ minHeight: 400 }} />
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
            </TabVisibilityProvider>
          )}
        </div>

        <div key={screen === 'about' || screen === 'notfound' ? screen : 'none'} className="apex-tab-enter">
          {screen === 'about' && (
            <ErrorBoundary scope="about">
              <Suspense
                fallback={
                  <div className="about-page view-skeleton" aria-live="polite" aria-busy="true">
                    <div className="skeleton skeleton-card" style={{ height: 190 }} />
                    <div className="about-grid">
                      <div className="skeleton skeleton-card" style={{ height: 240 }} />
                      <div className="skeleton skeleton-card" style={{ height: 240 }} />
                      <div className="skeleton skeleton-card about-card-wide" style={{ height: 180 }} />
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
            Open-source Formula 1 analytics — not affiliated with Formula One Licensing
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
    </div>
  );
}
