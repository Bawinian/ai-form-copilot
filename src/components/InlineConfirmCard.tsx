import React, { useState } from 'react';
import { ArrowRight, Check, Eye, EyeOff, Lock, Plus, Sparkles, Trash2, Zap } from 'lucide-react';
import type { VaultEntry } from '../types/copilot';

export interface EditableConfirmRow {
  id: string;
  key: string;
  label: string;
  value: string;
  category?: VaultEntry['category'];
  selector?: string;
}

export interface InlineConfirmCardProps {
  mode: 'save_info' | 'prefill_plan' | 'form_apply';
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
 * Never a modal or dialog — lives right inside the chat stream so users can tweak
 * any value last-minute before saving or launching a laser fill, or simply ignore it.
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

  if (status === 'confirmed') {
    return (
      <div className="inline-confirm-done">
        <Check size={14} />
        <span>
          {mode === 'prefill_plan'
            ? `Confirmed (${rows.length} fields)`
            : mode === 'form_apply'
              ? `Applied ${rows.length} field${rows.length === 1 ? '' : 's'} to your form`
              : isSecure
                ? `Locked & saved ${rows.length} private item${rows.length === 1 ? '' : 's'} on-device`
                : `Saved ${rows.length} item${rows.length === 1 ? '' : 's'} to My Info`}
        </span>
      </div>
    );
  }

  if (status === 'dismissed') {
    return (
      <div className="inline-confirm-dismissed">
        <span>Skipped — nothing was changed.</span>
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

  const validRows = rows.filter((r) => r.label.trim() && r.value.trim());

  return (
    <div className={`inline-confirm-card ${isSecure ? 'is-secure' : ''}`}>
      <div className="inline-confirm-head">
        {isSecure ? <Lock size={14} color="#10b981" /> : <Zap size={14} color="#4f46e5" />}
        <strong>{title}</strong>
      </div>
      {subtitle && <p className="inline-confirm-sub">{subtitle}</p>}

      <div className="inline-confirm-rows">
        {rows.map((row) => {
          const isMasked = isSecure && !revealIds[row.id];
          return (
            <div key={row.id} className="inline-confirm-row">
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
                placeholder={row.label ? `Type ${row.label}…` : 'Value'}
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
          );
        })}
      </div>

      {mode === 'save_info' && (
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
              onClick={() => onConfirm(validRows, mode === 'form_apply' ? saveAlsoToMyInfo : true)}
            >
              {isSecure ? <Lock size={14} /> : <Check size={15} />}
              <span>
                {mode === 'form_apply'
                  ? 'Apply to Form'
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
