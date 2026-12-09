import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Laptop,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Vibrate,
} from 'lucide-react';
import { hapticSnap, hapticSuccess, isHapticsEnabled, setHapticsEnabled } from '../services/androidFeel';
import { getAiUsageStats } from '../services/deepseekClient';
import {
  exportVaultBackup,
  HAS_BUILTIN_AI_KEY,
  importVaultBackup,
} from '../services/vault';
import type { AppSettings, VaultEntry } from '../types/copilot';

interface SettingsViewProps {
  settings: AppSettings;
  vault: VaultEntry[];
  onChange: (next: AppSettings) => void;
  onImportVault: (entries: VaultEntry[]) => void;
  onWipeAll: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  vault,
  onChange,
  onImportVault,
  onWipeAll,
}) => {
  const usingCustomKey = (settings.apiKey || '').trim().length > 0;
  const stats = getAiUsageStats();
  const cacheRate =
    stats.promptTokens > 0 ? Math.round((stats.cacheHitTokens / stats.promptTokens) * 100) : 0;

  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticsEnabled());
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showExtensionGuide, setShowExtensionGuide] = useState(false);
  const [backupPass, setBackupPass] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticsEnabled(next);
    if (next) hapticSnap();
  };

  const handleDownloadBackup = async () => {
    try {
      const json = await exportVaultBackup(vault, backupPass);
      const blob = new Blob([json], { type: 'application/json' });
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `formbuddy-my-info-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(dlUrl);
      hapticSuccess();
      setSyncMessage(
        backupPass.trim()
          ? 'Encrypted backup downloaded! Import it anytime in the Chrome Extension or on a new device.'
          : 'Backup downloaded! Import it anytime in the Chrome Extension or on a new device.'
      );
    } catch {
      setSyncMessage('Could not export backup right now.');
    }
  };

  const handleImportSubmit = async () => {
    if (!importText.trim()) return;
    try {
      const merged = await importVaultBackup(importText, backupPass);
      onImportVault(merged);
      hapticSuccess();
      setImportText('');
      setShowImportBox(false);
      setSyncMessage(`Imported cleanly! You now have ${merged.length} saved items in My Info.`);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Could not import that backup.');
    }
  };

  return (
    <div className="page-scroll screen-enter">
      <h1 className="page-title">Privacy &amp; Preferences</h1>

      <div className="privacy-banner">
        <ShieldCheck size={16} style={{ flexShrink: 0 }} />
        <span>
          Your personal info lives strictly on this device. FormBuddy never submits a form without you.
        </span>
      </div>

      {/* Laptop / Chrome Extension Companion Card */}
      <section className="info-section-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Laptop size={16} color="#4f46e5" />
            <span>Use FormBuddy on Your Laptop (Chrome)</span>
          </h3>
          <button
            type="button"
            className="tray-chip accent"
            onClick={() => setShowExtensionGuide((v) => !v)}
          >
            <span>{showExtensionGuide ? 'Hide steps' : '3-Step Guide'}</span>
          </button>
        </div>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.45 }}>
          Best for Google Forms, Workday, Greenhouse, university portals &amp; long scholarship essays — stays side-by-side right inside your real Chrome tab.
        </p>

        {showExtensionGuide && (
          <div className="ext-steps-card">
            <div className="ext-step">
              <span className="ext-step-num">1</span>
              <div>
                <strong>Add FormBuddy to Chrome</strong>
                <p>Install the FormBuddy extension, click the puzzle icon (🧩) top-right, and tap the Pin (📌) so it&apos;s always one click away.</p>
              </div>
            </div>
            <div className="ext-step">
              <span className="ext-step-num">2</span>
              <div>
                <strong>Open Any Application Normally</strong>
                <p>Go to any scholarship, Google Form, or job site in Chrome — stay logged into your normal accounts.</p>
              </div>
            </div>
            <div className="ext-step">
              <span className="ext-step-num">3</span>
              <div>
                <strong>Click FormBuddy to Fill Together</strong>
                <p>Tap the FormBuddy icon to open your calm side-by-side helper. Hit Fill, review yellow drafts, and click Submit yourself!</p>
              </div>
            </div>
            <a
              href="./demo-scholarship.html"
              target="_blank"
              rel="noopener noreferrer"
              className="tray-chip accent"
              style={{ textDecoration: 'none', alignSelf: 'flex-start' }}
            >
              <ExternalLink size={13} />
              <span>Open Standalone Scholarship Test Page</span>
            </a>
          </div>
        )}
      </section>

      {/* Transfer / Backup My Info (Web <-> Chrome Extension) */}
      <section className="info-section-card">
        <h3>Sync &amp; Backup My Info</h3>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.4 }}>
          Move your saved details between phone and Chrome Extension with zero cloud accounts. Add an optional lock passphrase for AES encryption.
        </p>
        <div className="field-group">
          <label htmlFor="backup-pass">Optional Lock Passphrase</label>
          <input
            id="backup-pass"
            type="password"
            placeholder="Leave blank for quick transfer, or enter a passphrase"
            value={backupPass}
            onChange={(e) => setBackupPass(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="tray-chip accent" onClick={() => void handleDownloadBackup()}>
            <Download size={14} />
            <span>Export Backup ({vault.length})</span>
          </button>
          <button
            type="button"
            className="tray-chip"
            onClick={() => setShowImportBox((v) => !v)}
          >
            <Upload size={14} />
            <span>Import Backup</span>
          </button>
        </div>

        {showImportBox && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <textarea
              rows={4}
              className="mirrored-field-control"
              placeholder="Paste the contents of your formbuddy-my-info.json backup file here…"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <button
              type="button"
              className="buddy-primary-pill"
              style={{ alignSelf: 'flex-start' }}
              disabled={!importText.trim()}
              onClick={() => void handleImportSubmit()}
            >
              Restore Saved Info
            </button>
          </div>
        )}

        {syncMessage && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              fontSize: '0.78rem',
              fontWeight: 600,
            }}
          >
            {syncMessage}
          </div>
        )}
      </section>

      {/* Feel & Feedback */}
      <section className="info-section-card">
        <h3>Feel &amp; Feedback</h3>
        <button
          type="button"
          className="save-toggle-row settings-toggle-btn"
          data-haptic="custom"
          role="switch"
          aria-checked={hapticsOn}
          onClick={handleToggleHaptics}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text)',
              fontWeight: 700,
              fontSize: '0.88rem',
            }}
          >
            <Vibrate size={16} color="#4f46e5" />
            <span>Gentle Touch Haptics</span>
          </span>
          <span className={`toggle-switch ${hapticsOn ? 'on' : ''}`}>
            <span className="toggle-knob" />
          </span>
        </button>
      </section>

      {/* Collapsed Advanced / Developer Options (Hidden from beginners by default!) */}
      <section className="info-section-card">
        <button
          type="button"
          className="settings-accordion-btn"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 800, fontSize: '0.9rem' }}>
            <Sparkles size={15} color="#4f46e5" />
            <span>Advanced AI Connection (Optional)</span>
          </span>
          {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showAdvanced && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                borderRadius: 10,
                background: usingCustomKey || HAS_BUILTIN_AI_KEY ? '#eef2ff' : '#f8f7f4',
                color: usingCustomKey || HAS_BUILTIN_AI_KEY ? '#4f46e5' : '#64748b',
                fontSize: '0.78rem',
                fontWeight: 700,
                alignSelf: 'flex-start',
              }}
            >
              <Sparkles size={13} />
              <span>
                {usingCustomKey
                  ? 'Custom AI key active'
                  : HAS_BUILTIN_AI_KEY
                    ? 'Built-in FormBuddy AI active'
                    : 'Smart On-Device Mode active (no key required)'}
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="deepseek-api-key">Bring Your Own DeepSeek Key (Optional)</label>
              <input
                id="deepseek-api-key"
                type="password"
                placeholder="Optional — paste sk-... for live cloud AI drafting"
                value={settings.apiKey}
                onChange={(e) => onChange({ ...settings, apiKey: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="deepseek-model">Response Style</label>
              <select
                id="deepseek-model"
                value={settings.model}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    model: e.target.value as AppSettings['model'],
                  })
                }
              >
                <option value="deepseek-chat">Fast &amp; Helpful (Recommended)</option>
                <option value="deepseek-reasoner">Deep Thinking (Slower, more thorough)</option>
              </select>
            </div>

            {stats.calls > 0 && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid rgba(15, 23, 42, 0.08)',
                  fontSize: '0.74rem',
                  color: '#475569',
                }}
              >
                <strong>Usage:</strong> {stats.calls} AI requests • {cacheRate}% prompt-cached
              </div>
            )}
          </div>
        )}
      </section>

      {/* Start Fresh */}
      <section className="info-section-card">
        <h3>Start Fresh</h3>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
          Clear all your saved info, chats, and any custom key from this device immediately.
        </p>
        {confirmWipe ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="tray-chip"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setConfirmWipe(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger-soft"
              style={{ flex: 1, background: '#ef4444', color: '#ffffff', borderColor: '#ef4444' }}
              onClick={() => {
                setConfirmWipe(false);
                onWipeAll();
              }}
            >
              <Trash2 size={15} />
              <span>Yes, erase all</span>
            </button>
          </div>
        ) : (
          <button type="button" className="btn-danger-soft" onClick={() => setConfirmWipe(true)}>
            <Trash2 size={15} />
            <span>Erase all my local data</span>
          </button>
        )}
      </section>
    </div>
  );
};
