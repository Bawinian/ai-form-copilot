import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type { VaultEntry } from '../types/copilot';

export interface EditableConfirmRow {
  id: string;
  key: string;
  label: string;
  value: string;
  category?: VaultEntry['category'];
  selector?: string;
  placeholder?: string;
  hint?: string;
}

export interface InlineConfirmCardProps {
  mode: 'save_info' | 'prefill_plan' | 'form_apply' | 'prep_sprint';
  isSecure?: boolean;
  title: string;
  subtitle?: string;
  initialRows: EditableConfirmRow[];
  remainingLabels?: string[];
  status?: 'pending' | 'confirmed' | 'dismissed';
  onConfirm: (rows: EditableConfirmRow[], saveToMyInfo?: boolean) => void;
  onFillHereInChat?: (rows: EditableConfirmRow[]) => void;
  onDismiss: () => void;
  onSecondaryOpen?: () => void;
}

/**
 * Calm, non-blocking ChatGPT-questionnaire-style inline editable confirmation card.
 * Supports save_info, prefill_plan, form_apply, and playful optional-timer prep_sprint mode.
 */
export const InlineConfirmCard: React.FC<InlineConfirmCardProps> = ({
  mode,
  isSecure = false,
  title,
  subtitle,
  initialRows,
  remainingLabels = [],
  status = 'pending',
  onConfirm,
  onFillHereInChat,
  onDismiss,
  onSecondaryOpen,
}) => {
  const [rows, setRows] = useState<EditableConfirmRow[]>(initialRows);
  const [revealIds, setRevealIds] = useState<Record<string, boolean>>({});
  const [saveAlsoToMyInfo, setSaveAlsoToMyInfo] = useState(true);

  // Optional 60s Prep Sprint timer
  const [timerActive, setTimerActive] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);

  useEffect(() => {
    if (!timerActive || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setTimerActive(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerActive, secondsLeft]);

  const validRows = rows.filter((r) => r.label.trim() && r.value.trim());

  if (status === 'confirmed') {
    const savedCount = validRows.length || rows.length;
    return (
      <div className="inline-confirm-done">
        <Check size={14} />
        <span>
          {mode === 'prefill_plan'
            ? `Confirmed (${rows.length} fields)`
            : mode === 'form_apply'
              ? `Applied ${savedCount} field${savedCount === 1 ? '' : 's'} to your form`
              : mode === 'prep_sprint'
                ? `Sprint saved! Added ${savedCount} new detail${savedCount === 1 ? '' : 's'} to My Info (0 empty keys)`
                : isSecure
                  ? `Locked & saved ${savedCount} private item${savedCount === 1 ? '' : 's'} on-device`
                  : `Saved ${savedCount} item${savedCount === 1 ? '' : 's'} to My Info`}
        </span>
      </div>
    );
  }

  if (status === 'dismissed') {
    return (
      <div className="inline-confirm-dismissed">
        <span>Skipped — nothing was added to My Info.</span>
      </div>
    );
  }

  const updateRow = (id: string, field: 'label' | 'value', next: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: next } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      { id: `add-${Date.now()}`, key: '', label: '', value: '', category: 'custom' },
    ]);
  };

  const isPrepSprint = mode === 'prep_sprint';

  return (
    <div
      className={`inline-confirm-card ${isSecure ? 'is-secure' : ''} ${isPrepSprint ? 'prep-sprint-card' : ''}`}
    >
      <div className="prep-sprint-top">
        <div className="inline-confirm-head">
          {isSecure ? (
            <Lock size={14} color="#10b981" />
          ) : isPrepSprint ? (
            <Sparkles size={14} color="#4f46e5" />
          ) : (
            <Zap size={14} color="#4f46e5" />
          )}
          <strong>{title}</strong>
        </div>

        {isPrepSprint && (
          <div className="prep-sprint-badges">
            <span className="prep-progress-pill">
              {validRows.length} / {rows.length} answered
            </span>
            <button
              type="button"
              className={`prep-timer-btn ${timerActive ? 'running' : secondsLeft === 0 ? 'done' : ''}`}
              onClick={() => {
                if (timerActive) {
                  setTimerActive(false);
                } else {
                  if (secondsLeft === 0) setSecondsLeft(60);
                  setTimerActive(true);
                }
              }}
              title="Optional 60-second sprint timer"
            >
              <Timer size={12} />
              <span>
                {timerActive
                  ? `${secondsLeft}s`
                  : secondsLeft === 0
                    ? 'Time up! Retry'
                    : secondsLeft < 60
                      ? `Resume (${secondsLeft}s)`
                      : '60s Timer'}
              </span>
            </button>
          </div>
        )}
      </div>

      {subtitle && <p className="inline-confirm-sub">{subtitle}</p>}

      <div className="inline-confirm-rows">
        {rows.map((row) => {
          const isMasked = isSecure && !revealIds[row.id];
          return (
            <div key={row.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div className="inline-confirm-row">
                <input
                  type="text"
                  className="ic-label-input"
                  value={row.label}
                  placeholder="Label (e.g. First Name)"
                  onChange={(e) => updateRow(row.id, 'label', e.target.value)}
                />
                <input
                  type={isMasked ? 'password' : 'text'}
                  className="ic-value-input"
                  value={row.value}
                  placeholder={row.placeholder || (row.label ? `Type ${row.label}…` : 'Value')}
                  onChange={(e) => updateRow(row.id, 'value', e.target.value)}
                />
                {isSecure && (
                  <button
                    type="button"
                    className="ic-icon-btn"
                    title={isMasked ? 'Show value' : 'Hide value'}
                    onClick={() =>
                      setRevealIds((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                    }
                  >
                    {isMasked ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                )}
                <button
                  type="button"
                  className="ic-icon-btn"
                  title="Remove row"
                  onClick={() => removeRow(row.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              {isPrepSprint && row.hint && <div className="prep-row-hint">{row.hint}</div>}
            </div>
          );
        })}
      </div>

      {(mode === 'save_info' || isPrepSprint) && (
        <button type="button" className="ic-add-row-btn" onClick={addRow}>
          <Plus size={13} />
          <span>Add another detail</span>
        </button>
      )}

      {mode === 'prefill_plan' && remainingLabels.length > 0 && (
        <div className="ic-remaining-box">
          <strong>Then we&apos;ll discuss these together:</strong>{' '}
          <span>{remainingLabels.slice(0, 6).join(', ')}</span>
          {remainingLabels.length > 6 ? ` (+${remainingLabels.length - 6} more)` : ''}
        </div>
      )}

      {mode === 'form_apply' && (
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            fontSize: '0.79rem',
            fontWeight: 600,
            color: '#334155',
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={saveAlsoToMyInfo}
            onChange={(e) => setSaveAlsoToMyInfo(e.target.checked)}
          />
          <span>Also save these details to My Info for future forms</span>
        </label>
      )}

      <div className={`inline-confirm-actions ${mode === 'prefill_plan' ? 'link-action-split' : ''}`}>
        {mode === 'prefill_plan' ? (
          <>
            <button
              type="button"
              className="fill-in-chat-secondary-btn"
              onClick={() => (onFillHereInChat ? onFillHereInChat(validRows) : onSecondaryOpen?.())}
            >
              <Sparkles size={15} />
              <span>Fill Here in Chat</span>
            </button>
            <button
              type="button"
              className="laser-fill-primary-btn"
              onClick={() => onConfirm(validRows)}
            >
              <Zap size={16} />
              <span>Laser Fill</span>
              <ArrowRight size={15} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="card-cta-btn"
              style={{ marginTop: 0, flex: 1 }}
              disabled={validRows.length === 0}
              onClick={() => {
                setTimerActive(false);
                onConfirm(validRows, mode === 'form_apply' ? saveAlsoToMyInfo : true);
              }}
            >
              {isSecure ? <Lock size={14} /> : <Check size={15} />}
              <span>
                {mode === 'form_apply'
                  ? 'Apply to Form'
                  : isPrepSprint
                    ? `Save Filled Answers (${validRows.length})`
                    : isSecure
                      ? 'Lock & Save Locally'
                      : 'Save to My Info'}
              </span>
            </button>
            <button type="button" className="ic-dismiss-btn" onClick={onDismiss}>
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
  );
};
