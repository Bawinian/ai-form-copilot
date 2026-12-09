import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck, Sparkles, Trash2, Vibrate } from 'lucide-react';
import { hapticSnap, isHapticsEnabled, setHapticsEnabled } from '../services/androidFeel';
import { getAiUsageStats } from '../services/deepseekClient';
import { HAS_BUILTIN_AI_KEY } from '../services/vault';
import type { AppSettings } from '../types/copilot';
import { FormFillaMascot } from './FormFillaMascot';

interface SettingsViewProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onWipeAll: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, onChange, onWipeAll }) => {
  const usingCustomKey = (settings.apiKey || '').trim().length > 0;
  const stats = getAiUsageStats();
  const cacheRate =
    stats.promptTokens > 0 ? Math.round((stats.cacheHitTokens / stats.promptTokens) * 100) : 0;

  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticsEnabled());
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticsEnabled(next);
    if (next) hapticSnap();
  };

  return (
    <div className="page-scroll screen-enter">
      <h1 className="page-title">AI &amp; Privacy</h1>

      <section className="info-section-card duo-privacy-hero">
        <FormFillaMascot size={64} mood="reassuring" />
        <div style={{ flex: 1 }}>
          <strong style={{ display: 'block', fontSize: '0.96rem', marginBottom: 4 }}>
            Your info stays on your phone
          </strong>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            FormBuddy never sends your name, email, or personal details to AI — only blank question labels.
          </p>
        </div>
      </section>

      <section className="info-section-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} color="#4f46e5" />
            <strong style={{ fontSize: '0.92rem' }}>
              {usingCustomKey
                ? 'Custom AI Key Active'
                : HAS_BUILTIN_AI_KEY
                  ? 'FormBuddy AI is Ready'
                  : 'Offline Mode'}
            </strong>
          </div>
          <span className="duo-status-dot">
            <ShieldCheck size={13} />
            <span>{usingCustomKey || HAS_BUILTIN_AI_KEY ? 'Active' : 'Local'}</span>
          </span>
        </div>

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

      {/* Progressive Disclosure: Keep advanced controls completely out of sight unless needed */}
      <button
        type="button"
        className="duo-disclosure-btn"
        onClick={() => setShowAdvanced((v) => !v)}
      >
        <span>Advanced Options (API Key &amp; Reset)</span>
        {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {showAdvanced && (
        <>
          <section className="info-section-card">
            <h3>Bring Your Own Key (Optional)</h3>

            <div className="field-group">
              <label htmlFor="deepseek-api-key">DeepSeek API Key Override</label>
              <input
                id="deepseek-api-key"
                type="password"
                placeholder="Leave blank to use built-in AI, or paste sk-..."
                value={settings.apiKey}
                onChange={(e) => onChange({ ...settings, apiKey: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="deepseek-model">Speed &amp; Quality</label>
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
                <option value="deepseek-chat">Fast &amp; Smart (DeepSeek Chat)</option>
                <option value="deepseek-reasoner">Deep Thinking (DeepSeek Reasoner)</option>
              </select>
            </div>

            {stats.calls > 0 && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid rgba(15, 23, 42, 0.08)',
                  fontSize: '0.75rem',
                  color: '#475569',
                  lineHeight: 1.45,
                }}
              >
                <strong style={{ color: '#0f172a' }}>AI Usage:</strong> {stats.calls} calls •{' '}
                {stats.promptTokens + stats.completionTokens} tokens •{' '}
                <strong style={{ color: '#059669' }}>{cacheRate}% cached</strong>
              </div>
            )}
          </section>

          <section className="info-section-card">
            <h3>Start Fresh</h3>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
              Reset your saved info and remove any custom API key from this device.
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
                  style={{
                    flex: 1,
                    background: '#ef4444',
                    color: '#ffffff',
                    borderColor: '#ef4444',
                  }}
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
              <button
                type="button"
                className="btn-danger-soft"
                onClick={() => setConfirmWipe(true)}
              >
                <Trash2 size={15} />
                <span>Erase all my local data</span>
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
};
