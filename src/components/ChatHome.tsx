import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Check,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Laptop,
  Lock,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import type { SavedInfoItem } from '../services/chatRouter';
import { detectSensitivePii } from '../services/piiGuard';
import type { PracticeFormId, VaultEntry } from '../types/copilot';
import { FormBuddyMascot } from './FormFillaMascot';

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
}

export interface ActiveSubjectCard {
  title: string;
  domain: string;
  url?: string;
  practiceFormId?: PracticeFormId;
  isPractice?: boolean;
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
  vaultCount: number;
  pendingSecureLabels?: string[];
  onDraftChange: (value: string) => void;
  onSendMessage: (text: string) => void;
  onSubmitSecureEntries: (entries: SecureEntryInput[]) => void;
  onQuickSaveBasics: (entries: VaultEntry[]) => void;
  onOpenSubjectCard: (autoFill?: boolean, initialPane?: 'form' | 'assistant') => void;
  onStartPracticeForm: (kind: PracticeFormId, autoFill?: boolean) => void;
  onOpenCopyPack: () => void;
  onOpenSettings: () => void;
}

export const ChatHome: React.FC<ChatHomeProps> = ({
  messages,
  activeCard,
  draft,
  isThinking,
  vaultCount,
  pendingSecureLabels = [],
  onDraftChange,
  onSendMessage,
  onSubmitSecureEntries,
  onQuickSaveBasics,
  onOpenSubjectCard,
  onStartPracticeForm,
  onOpenCopyPack,
  onOpenSettings,
}) => {
  const [localDraft, setLocalDraft] = useState(draft ?? '');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalDraft(draft ?? '');
  }, [draft]);

  const [secureMode, setSecureMode] = useState(false);
  const [secureRows, setSecureRows] = useState<Array<{ label: string; value: string; visible: boolean }>>([
    { label: '', value: '', visible: false },
  ]);
  const [secureSaveToVault, setSecureSaveToVault] = useState(true);
  const [piiWarning, setPiiWarning] = useState<{ text: string; reasons: string[] } | null>(null);

  // Quick 30-second onboarding drawer inside empty hero
  const [showQuickSetup, setShowQuickSetup] = useState(false);
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupSchool, setSetupSchool] = useState('');
  const [setupMajor, setSetupMajor] = useState('');
  const [setupSavedNotice, setSetupSavedNotice] = useState(false);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const openSecureMode = (prefillLabel?: string) => {
    setPiiWarning(null);
    setSecureMode(true);
    setSecureRows((prev) => {
      if (prefillLabel) {
        return [{ label: prefillLabel, value: '', visible: false }];
      }
      if (prev.length === 1 && !prev[0].label && !prev[0].value && pendingSecureLabels.length > 0) {
        return pendingSecureLabels.slice(0, 3).map((lbl) => ({ label: lbl, value: '', visible: false }));
      }
      return prev;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = localDraft.trim();
    if (!trimmed || isThinking) return;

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
    setSecureRows([{ label: '', value: '', visible: false }]);
    setSecureMode(false);
  };

  const handleQuickSetupSave = (e: React.FormEvent) => {
    e.preventDefault();
    const next: VaultEntry[] = [];
    const trimmedName = setupName.trim();
    if (trimmedName) {
      const parts = trimmedName.split(/\s+/);
      next.push({ key: 'FULL_NAME', label: 'Full Name', category: 'personal', value: trimmedName });
      next.push({ key: 'FIRST_NAME', label: 'First Name', category: 'personal', value: parts[0] });
      if (parts.length > 1) {
        next.push({
          key: 'LAST_NAME',
          label: 'Last Name',
          category: 'personal',
          value: parts.slice(1).join(' '),
        });
      }
    }
    if (setupEmail.trim()) {
      next.push({ key: 'EMAIL', label: 'Email Address', category: 'personal', value: setupEmail.trim() });
    }
    if (setupSchool.trim()) {
      next.push({
        key: 'UNIVERSITY',
        label: 'University / Institution',
        category: 'academic',
        value: setupSchool.trim(),
      });
    }
    if (setupMajor.trim()) {
      next.push({
        key: 'MAJOR',
        label: 'Major / Field of Study',
        category: 'academic',
        value: setupMajor.trim(),
      });
    }
    if (next.length === 0) return;
    hapticSuccess();
    onQuickSaveBasics(next);
    setShowQuickSetup(false);
    setSetupSavedNotice(true);
    window.setTimeout(() => setSetupSavedNotice(false), 3500);
  };

  const handleQuickChip = (chip: string) => {
    hapticSnap();
    if (/do just 1|one question|1 box/i.test(chip) && activeCard) {
      onOpenSubjectCard(false, 'assistant');
      return;
    }
    if (/open.*form|review.*submit/i.test(chip) && activeCard) {
      onOpenSubjectCard(false, 'form');
      return;
    }
    if (/try practice scholarship/i.test(chip)) {
      onStartPracticeForm('scholarship', false);
      return;
    }
    if (/try internship demo/i.test(chip)) {
      onStartPracticeForm('internship', false);
      return;
    }
    onSendMessage(chip);
  };

  return (
    <div className="chat-screen screen-enter">
      {/* Docked mini-card when a form is active */}
      {activeCard && (
        <div
          className="docked-mini-card"
          role="button"
          tabIndex={0}
          onClick={() => onOpenSubjectCard(false, 'form')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard(false, 'form');
          }}
        >
          <div className="mini-thumb" aria-hidden="true">
            <div className="mini-thumb-bar green" />
            <div className="mini-thumb-bar green" />
            <div className="mini-thumb-bar amber" />
          </div>
          <div className="docked-mini-info">
            <div className="docked-mini-title">{activeCard.title}</div>
            <div className="docked-mini-sub">
              {activeCard.totalCount > 0
                ? `${activeCard.filledCount}/${activeCard.totalCount} filled • Tap to continue`
                : 'Ready to open • Tap to start'}
            </div>
          </div>
          <ArrowRight size={16} color="#4f46e5" />
        </div>
      )}

      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="empty-hero">
            <div className="hero-mascot-wrap">
              <FormBuddyMascot size={62} mood="excited" />
            </div>
            <h1>What are we applying for today?</h1>
            <p>
              Take the anxiety out of scholarships, jobs, and long Q&amp;A forms. Everything stays privately on your device — and nothing submits without you.
            </p>

            {setupSavedNotice && (
              <div className="submit-banner" style={{ width: '100%', maxWidth: 420 }}>
                <Check size={16} />
                <span>Saved privately on your device! Try the practice scholarship below to see it auto-fill.</span>
              </div>
            )}

            {/* Instant Interactive Practice Showcase (Hero CTA for Reddit & First-Timers!) */}
            <div className="hero-demo-card">
              <div className="hero-demo-eyebrow">
                <Sparkles size={13} />
                <span>No form handy? Test FormBuddy in 30 seconds</span>
              </div>
              <div className="hero-demo-buttons">
                <button
                  type="button"
                  className="hero-demo-primary"
                  onClick={() => onStartPracticeForm('scholarship', false)}
                >
                  <GraduationCap size={17} />
                  <span>Try Scholarship Practice Form</span>
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  className="hero-demo-secondary"
                  onClick={() => onStartPracticeForm('internship', false)}
                >
                  <Briefcase size={15} />
                  <span>Try Internship Demo</span>
                </button>
              </div>
              <p className="hero-demo-caption">
                Tests instant auto-fill, plain-English FERPA explainer, conditional questions, transcript upload check &amp; essay drafting.
              </p>
            </div>

            {/* 30-Second Quick Setup (only promoted prominently when My Info is empty) */}
            {vaultCount === 0 && !showQuickSetup && (
              <button
                type="button"
                className="starter-pill setup-highlight"
                onClick={() => setShowQuickSetup(true)}
              >
                <UserRound size={16} color="#4f46e5" />
                <span>Set up My Info in 30 seconds (optional)</span>
              </button>
            )}

            {showQuickSetup && (
              <form className="quick-setup-card" onSubmit={handleQuickSetupSave}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.9rem' }}>Quick 30-Second Setup (Stays on Device)</strong>
                  <button
                    type="button"
                    className="mini-icon-btn"
                    aria-label="Close setup"
                    onClick={() => setShowQuickSetup(false)}
                  >
                    <X size={15} />
                  </button>
                </div>
                <div className="quick-setup-grid">
                  <input
                    type="text"
                    placeholder="Full Name (e.g. Alex Rivera)"
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                  />
                  <input
                    type="email"
                    placeholder="Email (e.g. alex@uni.edu)"
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="University / School"
                    value={setupSchool}
                    onChange={(e) => setSetupSchool(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Major / Field of Study"
                    value={setupMajor}
                    onChange={(e) => setSetupMajor(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="card-cta-btn"
                  style={{ marginTop: 4 }}
                  disabled={!setupName.trim() && !setupEmail.trim() && !setupSchool.trim() && !setupMajor.trim()}
                >
                  <Check size={15} />
                  <span>Save Privately &amp; Continue</span>
                </button>
              </form>
            )}

            <div className="starter-pills-grid">
              <button
                type="button"
                className="starter-pill"
                onClick={onOpenCopyPack}
              >
                <FileText size={16} color="#4f46e5" />
                <span>Q&amp;A Copy-Pack</span>
              </button>

              <button
                type="button"
                className="starter-pill"
                onClick={onOpenSettings}
              >
                <Laptop size={16} color="#059669" />
                <span>Chrome Extension</span>
              </button>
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
                    onClick={() => onOpenSubjectCard(false, 'form')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard(false, 'form');
                    }}
                  >
                    <strong>{msg.linkPreview.title}</strong>
                    <span>{msg.linkPreview.domain}</span>
                  </div>
                )}

                <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>

                {msg.savedItems && msg.savedItems.length > 0 && (
                  <div className="saved-pills-wrap">
                    {msg.savedItems.map((item) => (
                      <span key={item.key} className="saved-info-pill">
                        <Check size={12} /> Saved {item.label}: {item.value}
                      </span>
                    ))}
                  </div>
                )}

                {msg.ctaLabel && (
                  <button
                    type="button"
                    className="card-cta-btn"
                    onClick={() => onOpenSubjectCard(false, 'form')}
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
                    onClick={() => onOpenSubjectCard(true, 'form')}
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
                    <span>Open Private Input Mode</span>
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
            <div className="msg-bubble thinking-bubble">FormBuddy is thinking…</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="composer-wrap">
        {piiWarning && (
          <div className="pii-warning-banner">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.78rem', lineHeight: 1.38 }}>
                <strong>Private info spotted ({piiWarning.reasons.join(', ')}).</strong>
                <div>Use Private Input Mode so sensitive numbers stay strictly on your device.</div>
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
                <span>Use Private Input</span>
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
                <Lock size={13} /> Private Input • Stays strictly on your device
              </span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Exit private input mode"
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
                    placeholder="Label (e.g. Date of Birth)"
                    value={row.label}
                    onChange={(e) =>
                      setSecureRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                      )
                    }
                  />
                  <div className="secure-val-wrap">
                    <input
                      type={row.visible ? 'text' : 'password'}
                      placeholder="Private value"
                      value={row.value}
                      onChange={(e) =>
                        setSecureRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="secure-eye-btn"
                      aria-label={row.visible ? 'Hide value' : 'Show value'}
                      onClick={() =>
                        setSecureRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, visible: !r.visible } : r))
                        )
                      }
                    >
                      {row.visible ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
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
                onClick={() =>
                  setSecureRows((prev) => [...prev, { label: '', value: '', visible: false }])
                }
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
                <span>Save Privately</span>
              </button>
            </div>
          </form>
        ) : (
          <form className="composer-bar" onSubmit={handleSubmit}>
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Private Input Mode"
              title="Private Input Mode (stays strictly on-device)"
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
              placeholder="Paste a form link, or tell me something like 'My GPA is 3.9'…"
            />
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Open Q&A Essay Copy-Pack"
              title="Paste Q&A / Essay Questions"
              onClick={onOpenCopyPack}
            >
              <FileText size={17} />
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
