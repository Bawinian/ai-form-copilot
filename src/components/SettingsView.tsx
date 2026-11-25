import React, { useState } from 'react';
import { ShieldCheck, Sparkles, Trash2, Vibrate } from 'lucide-react';
import { hapticSnap, isHapticsEnabled, setHapticsEnabled } from '../services/androidFeel';
import { getAiUsageStats } from '../services/deepseekClient';
import { HAS_BUILTIN_AI_KEY } from '../services/vault';
import type { AppSettings } from '../types/copilot';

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
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticsEnabled(next);
    if (next) hapticSnap();
  };

  return (
    <div className="page-scroll screen-enter">
      <h1 className="page-title">AI & Privacy</h1>

      <div className="privacy-banner">
        <ShieldCheck size={16} />
        <span>Your personal details stay on your device. AI only sees blank question labels.</span>
      </div>

      <section className="info-section-card">
        <h3>FormBuddy AI</h3>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 10px',
            borderRadius: 10,
            background: usingCustomKey || HAS_BUILTIN_AI_KEY ? '#eef2ff' : '#f8f7f4',
            color: usingCustomKey || HAS_BUILTIN_AI_KEY ? '#4f46e5' : '#64748b',
            fontSize: '0.8rem',
            fontWeight: 700,
            alignSelf: 'flex-start',
          }}
        >
          <Sparkles size={14} />
          <span>
            {usingCustomKey
              ? 'Using your own DeepSeek API key (BYOK)'
              : HAS_BUILTIN_AI_KEY
                ? 'Built-in FormBuddy AI is active (DeepSeek)'
                : 'Offline mode (add a key below to enable AI)'}
          </span>
        </div>

        <div className="field-group">
          <label htmlFor="deepseek-api-key">Bring Your Own Key (Optional override)</label>
          <input
            id="deepseek-api-key"
            type="password"
            placeholder="Leave blank to use built-in AI, or paste sk-..."
            value={settings.apiKey}
            onChange={(e) => onChange({ ...settings, apiKey: e.target.value })}
          />
        </div>

        <div className="field-group">
          <label htmlFor="deepseek-model">Speed & Quality</label>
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
            <option value="deepseek-chat">Fast & Smart (DeepSeek Chat)</option>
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
            <strong style={{ color: '#0f172a' }}>AI Token Efficiency:</strong> {stats.calls} calls •{' '}
            {stats.promptTokens + stats.completionTokens} total tokens •{' '}
            <strong style={{ color: '#059669' }}>{cacheRate}% cached</strong>
          </div>
        )}
      </section>

      <section className="info-section-card">
        <h3>Feel & Feedback</h3>
        <button
          type="button"
          className="save-toggle-row settings-toggle-btn"
          data-haptic="custom"
          role="switch"
          aria-checked={hapticsOn}
          onClick={handleToggleHaptics}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--text)', fontWeight: 700, fontSize: '0.88rem' }}>
            <Vibrate size={16} color="#4f46e5" />
            <span>Touch Haptics</span>
          </span>
          <span className={`toggle-switch ${hapticsOn ? 'on' : ''}`}>
            <span className="toggle-knob" />
          </span>
        </button>
      </section>

      <section className="info-section-card">
        <h3>Start Fresh</h3>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
          Reset your saved info and remove any custom API key from this device immediately.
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
