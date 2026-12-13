import React from 'react';
import { ArrowLeft, Cloud, Lock, ShieldCheck } from 'lucide-react';
import { FormFillaMascot } from './FormFillaMascot';

interface PrivacyPolicyPageProps {
  onBackHome: () => void;
  onLaunchApp: () => void;
}

/**
 * Plain-English, store-compliant Privacy Policy page (/privacy) required by
 * both Chrome Web Store and Microsoft Edge Add-ons.
 */
export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({
  onBackHome,
  onLaunchApp,
}) => {
  return (
    <div className="lp-page">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <button type="button" className="lp-brand-btn" onClick={onBackHome}>
            <ArrowLeft size={16} />
            <FormFillaMascot size={30} mood="idle" />
            <span>RapidFill</span>
          </button>
          <button type="button" className="lp-nav-cta" onClick={onLaunchApp}>
            <span>Open App</span>
          </button>
        </div>
      </header>

      <main className="lp-privacy-main">
        <div className="lp-privacy-card">
          <span className="lp-section-tag">Privacy Policy • Effective December 2026</span>
          <h1>RapidFill Privacy Policy</h1>
          <p className="lp-privacy-lead">
            RapidFill (&ldquo;we&rdquo;, &ldquo;our&rdquo;) is built around one simple promise:{' '}
            <strong>your personal details belong on your device, not in an ad database.</strong>
          </p>

          <div className="lp-privacy-highlights">
            <div>
              <Lock size={16} color="#059669" />
              <span>Local-first storage by default</span>
            </div>
            <div>
              <ShieldCheck size={16} color="#4f46e5" />
              <span>Zero-exposure AI placeholder matching</span>
            </div>
            <div>
              <Cloud size={16} color="#7c3aed" />
              <span>Optional AES-256-GCM PIN-encrypted cloud sync</span>
            </div>
          </div>

          <h2>1. What Data Stays Strictly on Your Device</h2>
          <p>
            By default, every profile, key-value pair, and <strong>Ultra-Secure Input</strong> you
            save in RapidFill is stored locally in your browser&apos;s storage (
            <code>localStorage</code>). We do not require an account to use the web app or browser
            extension.
          </p>

          <h2>2. How AI Assistance Protects Your Privacy</h2>
          <p>
            When you ask RapidFill&apos;s AI assistant to match form fields, explain a question, or
            generate Prep Sprint keys, RapidFill sends only field labels and your{' '}
            <em>vault key names</em> (for example, <code>FIRST_NAME</code> or{' '}
            <code>UNIVERSITY</code>) — never your raw personal values. Local values are substituted
            back into the form directly on your device. Ultra-Secure Inputs (such as payment card
            numbers, passwords, or national IDs) are blocked from AI prompts by an on-device safety
            guard.
          </p>

          <h2>3. Optional Zero-Knowledge Encrypted Cloud Sync</h2>
          <p>
            If you choose to back up or move your profiles between devices (such as your phone,
            laptop, and Chrome/Edge Extension) using RapidFill&apos;s Cloud Sync:
          </p>
          <ul>
            <li>
              Your browser encrypts your vault locally using{' '}
              <strong>PBKDF2 (120,000 iterations, SHA-256) + AES-256-GCM</strong> derived from your
              Master PIN before anything is uploaded.
            </li>
            <li>
              Our server (Cloudflare KV) stores only unreadable ciphertext tied to a one-way SHA-256
              hash of your Sync Code. We never receive your PIN and cannot decrypt or inspect your
              data.
            </li>
            <li>
              You can permanently delete your encrypted cloud backup at any time in one click from{' '}
              <strong>My Info → Sync Across Devices</strong>.
            </li>
          </ul>

          <h2>4. Browser Extension Permissions</h2>
          <p>
            The RapidFill Chrome &amp; Edge extension requests only the permissions required to
            detect form fields on the tab you explicitly choose to fill:
          </p>
          <ul>
            <li>
              <strong>activeTab &amp; tabs:</strong> Reads the active tab&apos;s URL/title to detect
              duplicate tabs and connect the Side Panel to your current form.
            </li>
            <li>
              <strong>scripting &amp; host permissions:</strong> Injects the form field detector and
              visual purple laser guide on pages you interact with. RapidFill{' '}
              <strong>never</strong> submits forms automatically.
            </li>
            <li>
              <strong>sidePanel, storage &amp; contextMenus:</strong> Powers the Side Panel UI,
              local profile storage, and the right-click &ldquo;Apply with RapidFill&rdquo; shortcut.
            </li>
          </ul>

          <h2>5. No Data Selling or Third-Party Tracking</h2>
          <p>
            We never sell, rent, or share user data with advertisers or data brokers. We do not
            embed third-party ad trackers.
          </p>

          <h2>6. Contact &amp; Deletion</h2>
          <p>
            You can wipe all local data anytime via <strong>AI &amp; Privacy → Wipe All Data</strong>{' '}
            and delete any encrypted cloud backup from <strong>My Info → Delete Cloud Backup</strong>.
            For questions, contact <code>privacy@rapidfill.pages.dev</code>.
          </p>
        </div>
      </main>
    </div>
  );
};
