import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Link2,
  Lock,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { hapticSnap, hapticWarning } from '../services/androidFeel';
import type { ProposedAction, SavedInfoItem } from '../services/chatRouter';
import { detectSensitivePii } from '../services/piiGuard';
import { FormFillaMascot } from './FormFillaMascot';
import { MarkdownMessage } from './MarkdownMessage';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  linkPreview?: {
    title: string;
    domain: string;
  };
  ctaLabel?: string;
  quickFillLabel?: string;
  hasSecurePrompt?: boolean;
  savedItems?: SavedInfoItem[];
  suggestedChips?: string[];
  proposedAction?: ProposedAction;
  proposedActionStatus?: 'pending' | 'approved' | 'declined';
}

export interface ActiveSubjectCard {
  title: string;
  domain: string;
  url?: string;
  filledCount: number;
  totalCount: number;
}

export interface SecureEntryInput {
  label: string;
  value: string;
  saveToVault: boolean;
}

interface ChatHomeProps {
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  draft: string;
  isThinking: boolean;
  pendingSecureLabels?: string[];
  onDraftChange: (value: string) => void;
  onSendMessage: (text: string) => void;
  onSubmitSecureEntries: (entries: SecureEntryInput[]) => void;
  onOpenSubjectCard: (autoFill?: boolean) => void;
  onUploadScreenshot: (file: File) => void;
  onApproveAction: (msgId: string, action: ProposedAction) => void;
  onDeclineAction: (msgId: string) => void;
}

export const ChatHome: React.FC<ChatHomeProps> = ({
  messages,
  activeCard,
  draft,
  isThinking,
  pendingSecureLabels = [],
  onDraftChange,
  onSendMessage,
  onSubmitSecureEntries,
  onOpenSubjectCard,
  onUploadScreenshot,
  onApproveAction,
  onDeclineAction,
}) => {
  const [localDraft, setLocalDraft] = useState(draft ?? '');
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalDraft(draft ?? '');
  }, [draft]);

  const [secureMode, setSecureMode] = useState(false);
  const [secureRows, setSecureRows] = useState<Array<{ label: string; value: string }>>([
    { label: '', value: '' },
  ]);
  const [secureSaveToVault, setSecureSaveToVault] = useState(true);
  const [piiWarning, setPiiWarning] = useState<{ text: string; reasons: string[] } | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const openSecureMode = (prefillLabel?: string) => {
    setPiiWarning(null);
    setSecureMode(true);
    setSecureRows((prev) => {
      if (prefillLabel) {
        return [{ label: prefillLabel, value: '' }];
      }
      if (prev.length === 1 && !prev[0].label && !prev[0].value && pendingSecureLabels.length > 0) {
        return pendingSecureLabels.slice(0, 3).map((lbl) => ({ label: lbl, value: '' }));
      }
      return prev;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = localDraft.trim();
    if (!trimmed || isThinking) return;

    // On-device PII guardrail before sending normal chat text to AI
    const pii = detectSensitivePii(trimmed);
    if (pii.isSuspicious) {
      hapticWarning();
      setPiiWarning({ text: trimmed, reasons: pii.reasons });
      return;
    }

    setPiiWarning(null);
    setLocalDraft('');
    onDraftChange('');
    onSendMessage(trimmed);
  };

  const handleSecureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = secureRows
      .map((r) => ({
        label: r.label.trim(),
        value: r.value.trim(),
        saveToVault: secureSaveToVault,
      }))
      .filter((r) => r.label.length > 0 && r.value.length > 0);

    if (valid.length === 0) return;

    onSubmitSecureEntries(valid);
    setSecureRows([{ label: '', value: '' }]);
    setSecureMode(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadScreenshot(file);
      e.target.value = '';
    }
  };

  const handleQuickChip = (chip: string) => {
    if (/open|card|form|review|question/i.test(chip) && activeCard) {
      onOpenSubjectCard(false);
      return;
    }
    if (/fill.*right now/i.test(chip) && activeCard) {
      onOpenSubjectCard(true);
      return;
    }
    if (/paste a scholarship/i.test(chip)) {
      onSendMessage('https://innovators.org/fellowship — Can you help me apply to this?');
      return;
    }
    onSendMessage(chip);
  };

  const handleApproveCardAction = (msgId: string, action: ProposedAction) => {
    hapticSnap();
    if (action.type === 'open_secure_mode') {
      openSecureMode(action.labels?.[0]);
    }
    onApproveAction(msgId, action);
  };

  return (
    <div className="chat-screen screen-enter">
      {/* Docked mini-card when a link/form is active */}
      {activeCard && (
        <div
          className="docked-mini-card"
          role="button"
          tabIndex={0}
          onClick={() => onOpenSubjectCard(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard(false);
          }}
        >
          <FormFillaMascot
            size={42}
            mood={
              activeCard.totalCount > 0 && activeCard.filledCount >= activeCard.totalCount
                ? 'celebrate'
                : 'idle'
            }
          />
          <div className="docked-mini-info">
            <div className="docked-mini-title">{activeCard.title}</div>
            <div className="docked-mini-sub">
              {activeCard.totalCount > 0
                ? `${activeCard.filledCount} of ${activeCard.totalCount} done • Tap to continue`
                : 'Ready to fill • Tap to open'}
            </div>
            {activeCard.totalCount > 0 && (
              <div className="duo-progress-track" style={{ marginTop: 6 }}>
                <div
                  className="duo-progress-fill"
                  style={{
                    width: `${Math.min(100, Math.round((activeCard.filledCount / activeCard.totalCount) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
          <ArrowRight size={18} color="#4f46e5" />
        </div>
      )}

      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="empty-hero">
            <div className="duo-hero-mascot">
              <FormFillaMascot size={108} mood="idle" />
            </div>
            <h1>What are we applying for?</h1>
            <p>
              Paste any scholarship or job link below — we&apos;ll fill it together, one calm step at a time.
            </p>

            <div className="duo-hero-actions">
              <button
                type="button"
                className="duo-primary-btn"
                onClick={() =>
                  onSendMessage('https://innovators.org/fellowship — Can you help me apply to this?')
                }
              >
                <Link2 size={18} />
                <span>Try Demo Scholarship</span>
                <ArrowRight size={18} />
              </button>

              <div className="duo-quiet-links">
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={14} />
                  <span>Scan a flyer</span>
                </button>
                <span className="duo-quiet-dot" aria-hidden="true">•</span>
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => onSendMessage('My academic reference is Dr. Maya Lin')}
                >
                  <UserRound size={14} />
                  <span>Tell me about you</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`msg-row ${msg.role}`}>
              <div className="msg-bubble">
                {msg.linkPreview && (
                  <div
                    className="link-preview-chip"
                    role="button"
                    tabIndex={0}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onOpenSubjectCard(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard(false);
                    }}
                  >
                    <strong>{msg.linkPreview.title}</strong>
                    <span>{msg.linkPreview.domain}</span>
                  </div>
                )}

                {msg.role === 'assistant' ? (
                  <MarkdownMessage content={msg.text} />
                ) : (
                  <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>
                )}

                {msg.savedItems && msg.savedItems.length > 0 && (
                  <div className="saved-pills-wrap">
                    {msg.savedItems.map((item) => (
                      <span key={item.key} className="saved-info-pill">
                        <Check size={12} /> Saved {item.label}: {item.value}
                      </span>
                    ))}
                  </div>
                )}

                {msg.proposedAction && (
                  <div className="action-approval-card">
                    <div className="action-approval-head">
                      <Sparkles size={13} />
                      <span>FormBuddy requests approval</span>
                    </div>
                    <div className="action-approval-detail">
                      {msg.proposedAction.type === 'create_form_link' ? (
                        <>
                          <strong>Create clickable form link</strong>
                          <span className="action-approval-url">
                            {msg.proposedAction.domain || msg.proposedAction.url}
                          </span>
                        </>
                      ) : msg.proposedAction.type === 'open_active_form' ? (
                        <strong>
                          {msg.proposedAction.auto_fill
                            ? 'Open & auto-fill your active form'
                            : 'Open your active form'}
                        </strong>
                      ) : msg.proposedAction.type === 'open_my_info' ? (
                        <strong>Open your saved My Info vault</strong>
                      ) : (
                        <strong>Open on-device Secure Input Mode</strong>
                      )}
                    </div>

                    {msg.proposedActionStatus === 'approved' ? (
                      <div className="action-approval-status approved">
                        <Check size={13} />
                        <span>Approved</span>
                      </div>
                    ) : msg.proposedActionStatus === 'declined' ? (
                      <div className="action-approval-status declined">
                        <X size={13} />
                        <span>Cancelled</span>
                      </div>
                    ) : (
                      <div className="action-approval-btns">
                        <button
                          type="button"
                          className="action-approval-btn approve"
                          data-haptic="custom"
                          onClick={() => handleApproveCardAction(msg.id, msg.proposedAction!)}
                        >
                          <Check size={15} style={{ flexShrink: 0 }} />
                          <span>
                            {msg.proposedAction.type === 'open_secure_mode'
                              ? 'Open Secure'
                              : 'Approve'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="action-approval-btn decline"
                          onClick={() => onDeclineAction(msg.id)}
                        >
                          <X size={15} style={{ flexShrink: 0 }} />
                          <span>Decline</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {msg.ctaLabel && (
                  <button
                    type="button"
                    className="card-cta-btn"
                    onClick={() => onOpenSubjectCard(false)}
                  >
                    <span>{msg.ctaLabel}</span>
                    <ArrowRight size={16} />
                  </button>
                )}

                {msg.quickFillLabel && (
                  <button
                    type="button"
                    className="card-cta-btn"
                    style={{
                      marginTop: 6,
                      background: '#ecfdf5',
                      color: '#065f46',
                      border: '1px solid #a7f3d0',
                    }}
                    onClick={() => onOpenSubjectCard(true)}
                  >
                    <Zap size={15} />
                    <span>{msg.quickFillLabel}</span>
                  </button>
                )}

                {msg.hasSecurePrompt && (
                  <button
                    type="button"
                    className="card-cta-btn"
                    style={{
                      marginTop: 8,
                      background: '#0f172a',
                      color: '#ffffff',
                    }}
                    onClick={() => openSecureMode()}
                  >
                    <Lock size={14} />
                    <span>Open Secure Input Mode</span>
                  </button>
                )}
              </div>

              {msg.role === 'assistant' && msg.suggestedChips && msg.suggestedChips.length > 0 && (
                <div className="chat-chips-row">
                  {msg.suggestedChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="chat-chip-btn"
                      onClick={() => handleQuickChip(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {isThinking && (
          <div className="msg-row assistant">
            <div className="msg-bubble thinking-bubble">FormBuddy is typing…</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="composer-wrap">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        {/* On-device PII Guardrail Warning Banner */}
        {piiWarning && (
          <div className="pii-warning-banner">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.78rem', lineHeight: 1.38 }}>
                <strong>Sensitive info detected ({piiWarning.reasons.join(', ')}).</strong>
                <div>Switch to Secure Mode so raw values stay on your device and never go to AI.</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button
                type="button"
                className="pii-btn primary"
                onClick={() => {
                  openSecureMode(piiWarning.reasons[0]);
                  setLocalDraft('');
                  onDraftChange('');
                }}
              >
                <Lock size={12} />
                <span>Use Secure Mode</span>
              </button>
              <button
                type="button"
                className="pii-btn"
                onClick={() => {
                  const text = piiWarning.text;
                  setPiiWarning(null);
                  setLocalDraft('');
                  onDraftChange('');
                  onSendMessage(text);
                }}
              >
                Send anyway
              </button>
              <button
                type="button"
                className="pii-btn"
                onClick={() => setPiiWarning(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {secureMode ? (
          <form className="secure-composer" onSubmit={handleSecureSubmit}>
            <div className="secure-composer-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Lock size={13} /> Secure Input • Values stay on-device (keys only to AI)
              </span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Exit secure mode"
                onClick={() => setSecureMode(false)}
                style={{ color: '#cbd5e1' }}
              >
                <X size={15} />
              </button>
            </div>

            <div className="secure-rows">
              {secureRows.map((row, idx) => (
                <div key={idx} className="secure-kv-row">
                  <input
                    type="text"
                    placeholder="Field name (e.g. Passport No)"
                    value={row.label}
                    onChange={(e) =>
                      setSecureRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                      )
                    }
                  />
                  <input
                    type="password"
                    placeholder="Secret value"
                    value={row.value}
                    onChange={(e) =>
                      setSecureRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                      )
                    }
                  />
                  {secureRows.length > 1 && (
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label="Remove row"
                      onClick={() => setSecureRows((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ color: '#94a3b8' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="secure-composer-foot">
              <button
                type="button"
                className="secure-add-btn"
                onClick={() => setSecureRows((prev) => [...prev, { label: '', value: '' }])}
              >
                <Plus size={13} />
                <span>Add field</span>
              </button>

              <label className="secure-save-check">
                <input
                  type="checkbox"
                  checked={secureSaveToVault}
                  onChange={(e) => setSecureSaveToVault(e.target.checked)}
                />
                <span>Save locally</span>
              </label>

              <button
                type="submit"
                className="secure-submit-btn"
                disabled={!secureRows.some((r) => r.label.trim() && r.value.trim())}
              >
                <Lock size={12} />
                <span>Save Securely</span>
              </button>
            </div>
          </form>
        ) : (
          <form className="composer-bar" onSubmit={handleSubmit}>
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Switch to Secure Input Mode"
              title="Secure Input Mode (keys only sent to AI)"
              onClick={() => openSecureMode()}
              style={{ color: '#059669' }}
            >
              <Lock size={16} />
            </button>
            <input
              type="text"
              value={localDraft}
              onChange={(e) => {
                if (piiWarning) setPiiWarning(null);
                setLocalDraft(e.target.value);
              }}
              onBlur={() => {
                if (localDraft !== draft) onDraftChange(localDraft);
              }}
              placeholder="Paste link, reply with numbers, or type..."
            />
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Attach screenshot or photo"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={18} />
            </button>
            <button
              type="submit"
              className="composer-send-btn"
              disabled={!localDraft.trim() || isThinking}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
