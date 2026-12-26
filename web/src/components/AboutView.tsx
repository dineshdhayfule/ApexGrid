import { ShieldAlert, Cpu, Lock } from 'lucide-react';

interface AboutViewProps {
  onNavigate?: (screen: 'dashboard' | 'predict' | 'evaluations' | 'standings') => void;
}

export function AboutView({ onNavigate }: AboutViewProps) {
  return (
    <div className="about-page">
      <header className="panel about-hero">
        <div className="panel-body about-hero-body">
          <span className="badge mono about-eyebrow">OPEN-SOURCE F1 TELEMETRY &amp; FORECASTING</span>
          <h1 className="about-h1">About ApexGrid</h1>
          <p className="about-lead">
            Zero-leakage Formula 1 race prediction, circuit telemetry blueprints, stage-gated
            walk-forward evaluations, and championship analytics — an independent open-source
            Formula 1 analytics project.
          </p>
          {onNavigate && (
            <div className="about-quick-links">
              <button type="button" className="btn btn-primary" onClick={() => onNavigate('predict')}>
                Open Predictions
              </button>
              <button type="button" className="btn" onClick={() => onNavigate('dashboard')}>
                Circuit Explorer
              </button>
              <button type="button" className="btn" onClick={() => onNavigate('evaluations')}>
                Evaluations
              </button>
              <button type="button" className="btn" onClick={() => onNavigate('standings')}>
                Standings
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="about-grid">
        <section className="panel about-card" aria-labelledby="about-methodology">
          <div className="panel-header">
            <h2 id="about-methodology" className="panel-title about-h2">
              <Cpu size={14} color="var(--cyan)" aria-hidden="true" />
              Methodology &amp; Architecture
            </h2>
          </div>
          <div className="panel-body about-card-body">
            <p>
              ApexGrid combines historical and live-weekend timing data from <strong>FastF1</strong>{' '}
              with strict chronological feature engineering so no future session information ever
              leaks into earlier weekend predictions.
            </p>
            <ul className="about-list">
              <li>
                <strong>Ensemble Modeling:</strong> Stage-gated blend of{' '}
                <strong>XGBoost</strong>, <strong>Random Forest</strong>, and{' '}
                <strong>Ridge Regression</strong> selected via walk-forward validation.
              </li>
              <li>
                <strong>Probabilistic Simulation:</strong> <strong>10,000-run Monte Carlo</strong>{' '}
                race simulation producing P5–P95 finish intervals, win/podium/points odds, pit
                strategy estimates, and DNF probabilities.
              </li>
              <li>
                <strong>Transparent Auditing:</strong> Every post-race evaluation records MAE,
                Spearman rank correlation, top-10 overlap, Brier scores, and RPS against official
                classifications.
              </li>
            </ul>
          </div>
        </section>

        <section className="panel about-card" aria-labelledby="about-disclaimer">
          <div className="panel-header">
            <h2 id="about-disclaimer" className="panel-title about-h2">
              <ShieldAlert size={14} color="var(--red-text)" aria-hidden="true" />
              Disclaimer &amp; License
            </h2>
          </div>
          <div className="panel-body about-card-body">
            <p>
              <strong>ApexGrid is an unofficial, independent open-source project.</strong> It is not
              affiliated with, endorsed by, sponsored by, or connected to Formula One Licensing B.V.,
              Formula One World Championship Limited, the Fédération Internationale de l&apos;Automobile
              (FIA), or any Formula 1 team, driver, or sponsor.
            </p>
            <p>
              All race predictions, probabilities, telemetry visuals, and evaluation metrics are
              provided strictly for <strong>informational, educational, and data-science purposes</strong>.
              Nothing on this site constitutes financial, investment, or betting advice.
            </p>
            <p className="about-muted">
              Source code is distributed under the <strong>MIT License</strong>. F1, FORMULA 1, and
              related marks are trademarks of Formula One Licensing B.V.
            </p>
          </div>
        </section>

        <section className="panel about-card about-card-wide" aria-labelledby="about-privacy">
          <div className="panel-header">
            <h2 id="about-privacy" className="panel-title about-h2">
              <Lock size={14} color="var(--cyan)" aria-hidden="true" />
              Data &amp; Privacy
            </h2>
          </div>
          <div className="panel-body about-card-body">
            <ul className="about-list">
              <li>
                <strong>Static Telemetry Archive:</strong> Race calendars, predictions, and
                post-race evaluations are served as static JSON files from this site.
              </li>
              <li>
                <strong>Local Storage Only:</strong> Pinned favorite drivers and constructors are
                stored exclusively in your browser&apos;s <code>localStorage</code> and never leave
                your device.
              </li>
              <li>
                <strong>Optional Push Alerts:</strong> When enabled in the deployed environment,
                optional race-update push notifications use <strong>OneSignal</strong> via{' '}
                <code>OneSignalSDKWorker.js</code> only after you explicitly opt in.
              </li>
              <li>
                <strong>No Accounts or Ad Trackers:</strong> ApexGrid requires no sign-in, serves
                no advertising scripts, and does not sell or share personal data.
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
