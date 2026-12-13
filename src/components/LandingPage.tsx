import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Cloud,
  Download,
  HeartHandshake,
  Lock,
  ShieldCheck,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import { FormFillaMascot } from './FormFillaMascot';

interface LandingPageProps {
  onLaunchApp: () => void;
  onOpenPrivacy: () => void;
}

const DEMO_STEPS = [
  { num: 1, label: 'Full Name', value: 'Amara Grace Okafor' },
  { num: 2, label: 'University', value: 'University of Lagos (UNILAG)' },
  { num: 3, label: 'Major / Course', value: 'Biomedical Engineering' },
  { num: 4, label: 'Cumulative GPA', value: '4.68 / 5.00' },
  { num: 5, label: 'State of Origin', value: 'Anambra State' },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onLaunchApp, onOpenPrivacy }) => {
  const [filledStep, setFilledStep] = useState(0);
  const [replayNonce, setReplayNonce] = useState(0);

  useEffect(() => {
    setFilledStep(0);
    const timers: number[] = [];
    DEMO_STEPS.forEach((_, idx) => {
      timers.push(
        window.setTimeout(() => {
          setFilledStep(idx + 1);
        }, 650 + idx * 780)
      );
    });
    // Loop gently after a calm pause
    timers.push(
      window.setTimeout(() => {
        setReplayNonce((n) => n + 1);
      }, 650 + DEMO_STEPS.length * 780 + 2800)
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [replayNonce]);

  const activeIdx = Math.min(filledStep, DEMO_STEPS.length - 1);
  const allFilled = filledStep >= DEMO_STEPS.length;

  return (
    <div className="lp-page">
      {/* Top Sticky Nav */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="/" className="lp-brand" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <FormFillaMascot size={34} mood="idle" />
            <span>RapidFill</span>
          </a>

          <nav className="lp-nav-links" aria-label="Primary">
            <a href="#how-it-works">How it works</a>
            <a href="#privacy-first">Privacy</a>
            <a href="#extension">Extension</a>
            <button type="button" className="lp-nav-text-btn" onClick={onOpenPrivacy}>
              Privacy Policy
            </button>
          </nav>

          <button type="button" className="lp-nav-cta" onClick={onLaunchApp}>
            <span>Open App</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </header>

      {/* Encouraging Hero */}
      <section className="lp-hero">
        <div className="lp-hero-inner">
          <div className="lp-hero-copy">
            <div className="lp-kicker">
              <HeartHandshake size={14} />
              <span>Made for students, dreamers &amp; job seekers</span>
            </div>

            <h1>
              You deserve the scholarship —{' '}
              <span className="lp-gradient-text">not 4 hours of copy-pasting.</span>
            </h1>

            <p className="lp-hero-sub">
              Applying is already stressful enough. Save your details once on your device, paste any
              application link, and watch RapidFill&apos;s calm purple laser fill the boring boxes
              for you — while <strong>you</strong> stay 100% in control of Submit.
            </p>

            <div className="lp-cta-row">
              <button type="button" className="lp-primary-cta" onClick={onLaunchApp}>
                <Zap size={18} />
                <span>Start Free in Browser</span>
                <ArrowRight size={17} />
              </button>
              <a href="#extension" className="lp-secondary-cta">
                <Download size={16} />
                <span>Get Chrome / Edge Extension</span>
              </a>
            </div>

            <div className="lp-trust-line">
              <span>
                <Check size={14} color="#059669" /> Free to start — zero account required
              </span>
              <span>
                <Lock size={13} color="#4f46e5" /> Private on-device + PIN-encrypted sync
              </span>
            </div>
          </div>

          {/* Interactive Live Purple Laser Hero Card */}
          <div className="lp-demo-stage" aria-label="Live RapidFill purple laser preview">
            <div className="lp-demo-card">
              <div className="lp-demo-topbar">
                <div className="lp-demo-dots">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="lp-demo-url">global-scholars.org/apply-2026</span>
                <span className={`lp-demo-badge ${allFilled ? 'done' : ''}`}>
                  {allFilled ? '5/5 Ready ✓' : `Laser Filling ${filledStep}/5…`}
                </span>
              </div>

              <div className="lp-demo-fields">
                {DEMO_STEPS.map((step, idx) => {
                  const isDone = filledStep > idx;
                  const isLaserHere = !allFilled && activeIdx === idx;
                  return (
                    <div
                      key={step.num}
                      className={`lp-demo-field ${isDone ? 'filled' : ''} ${isLaserHere ? 'active' : ''}`}
                    >
                      <div className="lp-demo-field-label">
                        <span>{step.label}</span>
                        <span className={`lp-demo-num ${isDone ? 'filled' : ''}`}>
                          #{step.num}
                        </span>
                      </div>
                      <div className="lp-demo-input">
                        {isLaserHere && <span className="lp-purple-laser-dot" aria-hidden="true" />}
                        <span className={isDone ? 'lp-demo-val' : 'lp-demo-ph'}>
                          {isDone ? step.value : `Waiting for #${step.num}…`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lp-demo-footer">
                <div className="lp-demo-pip">
                  <FormFillaMascot size={36} mood={allFilled ? 'celebrate' : 'excited'} />
                  <div>
                    <strong>
                      {allFilled ? 'All done! Take a deep breath.' : 'Pip is gliding box by box…'}
                    </strong>
                    <span>
                      {allFilled
                        ? 'Review your answers & tap Submit yourself.'
                        : 'Zero auto-submit — you always check first.'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="lp-replay-btn"
                  onClick={() => setReplayNonce((n) => n + 1)}
                >
                  Replay
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Calm Steps */}
      <section id="how-it-works" className="lp-section">
        <div className="lp-section-inner">
          <div className="lp-section-head">
            <span className="lp-section-tag">3 Calm Steps</span>
            <h2>Built to quiet application anxiety</h2>
            <p>
              No cluttered spreadsheets, no scary dashboards. Just one friendly space that remembers
              your story so you can focus on winning.
            </p>
          </div>

          <div className="lp-grid-3">
            <div className="lp-feature-card">
              <div className="lp-icon-box indigo">
                <Timer size={22} />
              </div>
              <h3>1. Save Once (or Play Prep Sprint)</h3>
              <p>
                Tell Pip about yourself in plain English — or run a 60-second{' '}
                <strong>Prep Sprint</strong> where AI suggests the exact fields your target
                scholarship will ask for, with zero vault clutter.
              </p>
            </div>

            <div className="lp-feature-card">
              <div className="lp-icon-box purple">
                <Zap size={22} />
              </div>
              <h3>2. Watch the Purple Laser Fill</h3>
              <p>
                Paste a link in the web app or open the <strong>Chrome / Edge Side Panel</strong> on
                strict corporate portals. Watch every matched box turn green and jump straight to
                what&apos;s left.
              </p>
            </div>

            <div className="lp-feature-card">
              <div className="lp-icon-box emerald">
                <Cloud size={22} />
              </div>
              <h3>3. Encrypted Sync Across Devices</h3>
              <p>
                Need your details on a library PC, phone, or Chrome Extension? Lock your vault with
                your <strong>Master PIN (AES-256-GCM)</strong> and pull it anywhere using your
                private Sync Code.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy & Encouragement Bento */}
      <section id="privacy-first" className="lp-section lp-tint">
        <div className="lp-section-inner">
          <div className="lp-section-head">
            <span className="lp-section-tag">Zero-Knowledge Privacy</span>
            <h2>Your personal story belongs only to you</h2>
            <p>
              Even normal info stays on your device by default — and our cloud sync is encrypted
              locally before a single byte leaves your browser.
            </p>
          </div>

          <div className="lp-grid-3">
            <div className="lp-trust-card">
              <ShieldCheck size={22} color="#059669" />
              <h3>Zero-Exposure AI</h3>
              <p>
                When AI helps match tricky boxes, it only sees placeholder key names like{' '}
                <code>{'{{UNIVERSITY}}'}</code> — never your raw values.
              </p>
            </div>

            <div className="lp-trust-card">
              <Lock size={22} color="#4f46e5" />
              <h3>Ultra-Secure Inputs</h3>
              <p>
                Sensitive details like IDs or card numbers are auto-grouped, masked with{' '}
                <code>••••</code>, and strictly locked on-device.
              </p>
            </div>

            <div className="lp-trust-card">
              <Sparkles size={22} color="#7c3aed" />
              <h3>Never Auto-Submits</h3>
              <p>
                RapidFill stops at the final Submit button and spotlights it for you — so nothing
                ever gets sent without your final look.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Browser Extension Section */}
      <section id="extension" className="lp-section">
        <div className="lp-section-inner">
          <div className="lp-ext-box">
            <div className="lp-ext-copy">
              <span className="lp-section-tag">Chrome &amp; Microsoft Edge</span>
              <h2>Fill strict scholarship &amp; job portals directly inside your browser</h2>
              <p>
                Corporate, government, and university portals (like TotalEnergies, Chevening,
                Workday, and Greenhouse) block embedded previews. The{' '}
                <strong>RapidFill Side Panel Extension</strong> sits right beside any live tab with
                two-way focus sync, duplicate-tab alerts, and the living purple laser.
              </p>
              <div className="lp-ext-actions">
                <a
                  href="/rapidfill-extension-v1.0.0.zip"
                  download="rapidfill-extension-v1.0.0.zip"
                  className="lp-primary-cta"
                >
                  <Download size={17} />
                  <span>Download Extension ZIP (v1.0)</span>
                </a>
                <button type="button" className="lp-secondary-cta" onClick={onLaunchApp}>
                  <span>Use Web App First →</span>
                </button>
              </div>
              <p className="lp-ext-note">
                Unzip → open <code>chrome://extensions</code> or <code>edge://extensions</code> →
                enable Developer Mode → click <strong>Load unpacked</strong>. Official Chrome Web
                Store &amp; Edge Add-ons listings coming live right after review!
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Warm Final Encouraging Banner */}
      <section className="lp-final-cta">
        <div className="lp-final-inner">
          <FormFillaMascot size={78} mood="celebrate" />
          <h2>Your next &ldquo;Congratulations!&rdquo; email starts with one calm application.</h2>
          <p>
            Stop burning out on repetitive forms. Let Pip carry the busywork so you can apply to
            more opportunities with energy left over.
          </p>
          <button type="button" className="lp-primary-cta lp-final-btn" onClick={onLaunchApp}>
            <Zap size={18} />
            <span>Launch RapidFill Free</span>
            <ArrowRight size={17} />
          </button>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <span>
            🦉 <strong>RapidFill</strong> — Calm, privacy-first form co-pilot.
          </span>
          <div className="lp-footer-links">
            <button type="button" onClick={onLaunchApp}>
              Open Web App
            </button>
            <button type="button" onClick={onOpenPrivacy}>
              Privacy Policy
            </button>
            <a href="/rapidfill-extension-v1.0.0.zip" download>
              Download Extension
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
