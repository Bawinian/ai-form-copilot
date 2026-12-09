/// <reference path="./chrome.d.ts" />
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  HelpCircle,
  ListChecks,
  Lock,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { FormBuddyMascot, type MascotMood } from '../src/components/FormFillaMascot';
import { MyInfoView } from '../src/components/MyInfoView';
import { SettingsView } from '../src/components/SettingsView';
import { chatWithFormBuddyField, runLayer2CoPilot } from '../src/services/aiCopilot';
import { countWords, getFieldGuidance, resolveOptionValue } from '../src/services/fieldHelpers';
import { runLayer1Matcher } from '../src/services/layer1Matcher';
import { detectSensitivePii } from '../src/services/piiGuard';
import { hydrateFieldMappings, hydrateTokenString } from '../src/services/tokenizer';
import {
  bulkUpsertVaultEntries,
  DEFAULT_SETTINGS,
  deleteVaultEntry,
  DEMO_SAMPLE_VAULT,
  loadSettings,
  loadVault,
  saveSettings,
  upsertVaultEntry,
  wipeVaultAndSettings,
} from '../src/services/vault';
import type { AppSettings, ScrapedField, VaultEntry } from '../src/types/copilot';
import '../src/index.css';

type PanelTab = 'helper' | 'my_info' | 'settings';

interface RelayResponse<T = unknown> {
  ok: boolean;
  data?: T;
  url?: string;
  title?: string;
  restricted?: boolean;
  error?: string;
}

async function ensureTabInjected(): Promise<RelayResponse> {
  return chrome.runtime.sendMessage<RelayResponse>({
    source: 'formbuddy-panel',
    action: 'ENSURE_INJECTED',
  });
}

async function sendToActiveTab<T = unknown>(payload: unknown): Promise<RelayResponse<T>> {
  return chrome.runtime.sendMessage<RelayResponse<T>>({
    source: 'formbuddy-panel',
    action: 'RELAY_TO_TAB',
    payload,
  });
}

const SidePanelApp: React.FC = () => {
  const [tab, setTab] = useState<PanelTab>('helper');
  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [useSampleProfile, setUseSampleProfile] = useState(false);
  const effectiveVault = useMemo(
    () => (useSampleProfile ? DEMO_SAMPLE_VAULT : vault),
    [useSampleProfile, vault]
  );

  const [pageTitle, setPageTitle] = useState('');
  const [pageUrl, setPageUrl] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [fields, setFields] = useState<ScrapedField[]>([]);
  const [aiSelectors, setAiSelectors] = useState<Set<string>>(() => new Set());
  const [lastBatchSelectors, setLastBatchSelectors] = useState<string[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [askText, setAskText] = useState('');
  const [askReply, setAskReply] = useState<string | null>(null);
  const [piiAlert, setPiiAlert] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [showFinalCheck, setShowFinalCheck] = useState(false);
  const [shareStoryNotes, setShareStoryNotes] = useState(true);

  const scanCurrentPage = useCallback(async () => {
    setIsScanning(true);
    setStatusError(null);
    try {
      const injected = await ensureTabInjected();
      if (!injected.ok) {
        setStatusError(injected.error || 'Open any webpage with a form, then tap Scan.');
        setFields([]);
        return;
      }
      const res = await sendToActiveTab<{
        ok: boolean;
        loginWall?: boolean;
        fields?: ScrapedField[];
        pageTitle?: string;
        url?: string;
      }>({ type: 'FB_SCAN' });

      if (!res.ok || !res.data?.ok) {
        setStatusError(res.error || 'Could not scan this page.');
        return;
      }
      if (res.data.loginWall) {
        setStatusError('Sign in to this portal first, then tap Scan when the form appears!');
        setFields([]);
        return;
      }
      const scraped = res.data.fields ?? [];
      setFields(scraped);
      setPageTitle(res.data.pageTitle || injected.title || 'Current Tab');
      setPageUrl(res.data.url || injected.url || '');
      const firstEmpty = scraped.findIndex((f) => !f.currentValue.trim());
      setActiveIdx(firstEmpty >= 0 ? firstEmpty : 0);
    } finally {
      setIsScanning(false);
    }
  }, []);

  useEffect(() => {
    void scanCurrentPage();

    const listener = (rawMsg: unknown) => {
      const msg = rawMsg as {
        source?: string;
        event?: string;
        fields?: ScrapedField[];
        addedCount?: number;
        pageTitle?: string;
        url?: string;
      };
      if (msg?.source === 'formbuddy-content' && msg.event === 'FIELDS_UPDATED') {
        if (Array.isArray(msg.fields)) setFields(msg.fields);
        if (msg.pageTitle) setPageTitle(msg.pageTitle);
        if (msg.url) setPageUrl(msg.url);
        if (msg.addedCount && msg.addedCount > 0) {
          setToast(`✨ ${msg.addedCount} new follow-up question appeared!`);
          window.setTimeout(() => setToast(null), 3200);
        }
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [scanCurrentPage]);

  const handleAutoFillPage = async (vaultOverride?: VaultEntry[]) => {
    const activeVault = vaultOverride ?? effectiveVault;
    setIsScanning(true);
    setStatusError(null);
    try {
      const injected = await ensureTabInjected();
      if (!injected.ok) {
        setStatusError(injected.error || 'Open a webpage with a form first.');
        return;
      }
      const scanRes = await sendToActiveTab<{ ok: boolean; fields?: ScrapedField[]; pageTitle?: string }>({
        type: 'FB_SCAN',
      });
      const scraped = scanRes.data?.fields ?? [];
      setFields(scraped);
      if (scraped.length === 0) {
        setToast('No fillable form boxes spotted on this tab yet.');
        window.setTimeout(() => setToast(null), 2800);
        return;
      }

      const layer1 = runLayer1Matcher(scraped, activeVault);
      const hydrated1 = hydrateFieldMappings(layer1.matched, activeVault, scraped, 'layer1');
      const itemsToInject = hydrated1.map((m) => ({
        selector: m.selector,
        value: m.hydratedValue,
        isAi: false,
      }));

      const filledSet = new Set(hydrated1.map((m) => m.selector));
      const unmatched = scraped.filter((f) => !filledSet.has(f.selector) && !f.isFileUpload);
      const nextAiSet = new Set(aiSelectors);

      if (unmatched.length > 0) {
        const l2 = await runLayer2CoPilot(
          unmatched,
          activeVault,
          settings,
          undefined,
          scanRes.data?.pageTitle || pageTitle
        );
        const hydrated2 = hydrateFieldMappings(
          l2.response.field_mappings ?? [],
          activeVault,
          unmatched,
          'layer2'
        ).filter((m) => m.hydratedValue.trim() && !/\{\{[A-Z0-9_]+\}\}/.test(m.hydratedValue));

        for (const m of hydrated2) {
          itemsToInject.push({ selector: m.selector, value: m.hydratedValue, isAi: m.is_ai_generated });
          if (m.is_ai_generated) nextAiSet.add(m.selector);
        }
      }

      const injectRes = await sendToActiveTab<{ ok: boolean; applied: number; fields: ScrapedField[] }>({
        type: 'FB_INJECT_BATCH',
        items: itemsToInject,
      });

      if (injectRes.ok && injectRes.data?.fields) {
        setFields(injectRes.data.fields);
        setAiSelectors(nextAiSet);
        setLastBatchSelectors(itemsToInject.map((i) => i.selector));
        setToast(`Filled ${injectRes.data.applied} boxes! Double-check any amber drafts.`);
        window.setTimeout(() => setToast(null), 3500);
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleUndoBatch = async () => {
    if (lastBatchSelectors.length === 0) return;
    const res = await sendToActiveTab<{ ok: boolean; fields: ScrapedField[] }>({
      type: 'FB_CLEAR_BATCH',
      selectors: lastBatchSelectors,
    });
    if (res.ok && res.data?.fields) {
      setFields(res.data.fields);
      setLastBatchSelectors([]);
      setToast('Undid last auto-fill.');
      window.setTimeout(() => setToast(null), 2200);
    }
  };

  const handleSelectField = (idx: number) => {
    if (fields.length === 0) return;
    const clamped = ((idx % fields.length) + fields.length) % fields.length;
    setActiveIdx(clamped);
    setAskReply(null);
    setPiiAlert(null);
    const sel = fields[clamped]?.selector;
    if (sel) void sendToActiveTab({ type: 'FB_HIGHLIGHT', selector: sel });
  };

  const handleUpdateField = async (selector: string, value: string, isAi = false) => {
    const res = await sendToActiveTab<{ ok: boolean; fields: ScrapedField[] }>(
      value.trim()
        ? { type: 'FB_INJECT_ONE', selector, value, isAi }
        : { type: 'FB_CLEAR_ONE', selector }
    );
    if (res.ok && res.data?.fields) {
      setFields(res.data.fields);
      setAiSelectors((prev) => {
        const next = new Set(prev);
        if (isAi && value.trim()) next.add(selector);
        else next.delete(selector);
        return next;
      });
    }
  };

  const currentField = fields[activeIdx] ?? null;
  const guidance = currentField ? getFieldGuidance(currentField) : null;
  const isEssay =
    currentField?.tagName === 'textarea' || currentField?.tagName === 'contenteditable';

  const handleAskField = async (promptText: string) => {
    if (!currentField || !promptText.trim() || isAsking) return;
    const pii = detectSensitivePii(promptText);
    if (pii.isSuspicious) {
      setPiiAlert(`Private info (${pii.reasons.join(', ')}) blocked — type it directly in the box above!`);
      return;
    }
    setPiiAlert(null);
    setIsAsking(true);
    setAskText('');
    try {
      const res = await chatWithFormBuddyField({
        field: currentField,
        userMessage: promptText,
        fieldHistory: [],
        currentFieldStatus: currentField.currentValue.trim() ? 'filled' : 'empty',
        currentFieldValue: currentField.currentValue,
        vault: effectiveVault,
        settings,
        shareStoryNotes,
        contextProvider: { formTitle: pageTitle, issuerDomain: pageUrl },
      });
      setAskReply(res.reply);
      if (res.fill_value !== null && res.fill_value !== undefined) {
        const raw = Array.isArray(res.fill_value) ? res.fill_value.join(', ') : String(res.fill_value);
        const { value } = hydrateTokenString(raw, effectiveVault);
        await handleUpdateField(currentField.selector, value, res.is_ai_generated ?? true);
      }
    } finally {
      setIsAsking(false);
    }
  };

  const filledFields = fields.filter((f) => f.currentValue.trim().length > 0);
  const aiCount = fields.filter((f) => f.currentValue.trim() && aiSelectors.has(f.selector)).length;
  const fileFields = fields.filter((f) => f.isFileUpload);
  const missingFiles = fileFields.filter((f) => !f.currentValue.trim()).length;
  const remainingCount = Math.max(0, fields.length - filledFields.length);

  const mood: MascotMood = isScanning || isAsking
    ? 'thinking'
    : fields.length > 0 && remainingCount === 0
      ? 'celebrate'
      : currentField?.isFileUpload || piiAlert
        ? 'reassure'
        : 'excited';

  return (
    <div className="phone-viewport" style={{ maxWidth: '100%', boxShadow: 'none' }}>
      <header className="top-bar" style={{ paddingBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <FormBuddyMascot size={28} mood={mood} />
          <span className="brand-title">FormBuddy</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`tray-chip ${tab === 'helper' ? 'accent' : ''}`}
            onClick={() => setTab('helper')}
          >
            <FileText size={13} />
            <span>Form</span>
          </button>
          <button
            type="button"
            className={`tray-chip ${tab === 'my_info' ? 'accent' : ''}`}
            onClick={() => setTab('my_info')}
          >
            <UserRound size={13} />
            <span>Info ({vault.length})</span>
          </button>
          <button
            type="button"
            className={`mini-icon-btn ${tab === 'settings' ? 'active' : ''}`}
            aria-label="Privacy & Sync"
            onClick={() => setTab('settings')}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {tab === 'helper' && (
        <div className="page-scroll" style={{ paddingTop: 4, gap: 10 }}>
          {toast && (
            <div className="submit-banner" style={{ marginBottom: 0 }}>
              <CheckCircle2 size={15} />
              <span>{toast}</span>
            </div>
          )}

          {/* Top Action Card */}
          <div className="info-section-card" style={{ gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: '0.86rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {pageTitle || 'Active Browser Tab'}
                </strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--muted)' }}>
                  {fields.length > 0
                    ? `${filledFields.length}/${fields.length} boxes filled`
                    : 'Ready to scan this page'}
                </span>
              </div>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Rescan tab"
                onClick={() => void scanCurrentPage()}
              >
                <RefreshCw size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="buddy-primary-pill"
                style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                disabled={isScanning}
                onClick={() => void handleAutoFillPage()}
              >
                <Zap size={14} />
                <span>{isScanning ? 'Scanning…' : 'Scan & Auto-Fill'}</span>
              </button>
              {lastBatchSelectors.length > 0 && (
                <button type="button" className="mascot-undo-btn" onClick={() => void handleUndoBatch()}>
                  <RotateCcw size={12} />
                  <span>Undo</span>
                </button>
              )}
            </div>

            {vault.length < 3 && (
              <div className={`practice-sample-bar ${useSampleProfile ? 'active' : ''}`} style={{ marginBottom: 0 }}>
                <span>
                  {useSampleProfile
                    ? 'Demo Profile (Maya Chen) active — safe sandbox'
                    : 'No My Info saved yet? Test with a sample student!'}
                </span>
                <button
                  type="button"
                  className={`practice-sample-btn ${useSampleProfile ? 'secondary' : ''}`}
                  onClick={() => {
                    if (useSampleProfile) {
                      setUseSampleProfile(false);
                    } else {
                      setUseSampleProfile(true);
                      void handleAutoFillPage(DEMO_SAMPLE_VAULT);
                    }
                  }}
                >
                  {useSampleProfile ? 'Turn Off Demo' : 'Try Sample Student'}
                </button>
              </div>
            )}
          </div>

          {statusError && (
            <div className="info-section-card" style={{ background: '#fffbeb', borderColor: '#fde68a' }}>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#92400e', lineHeight: 1.45 }}>
                {statusError}
              </p>
            </div>
          )}

          {/* Traffic-Light Progress Bar */}
          {fields.length > 0 && (
            <div className="progress-header-card">
              <div className="progress-top-row">
                <button
                  type="button"
                  className="num-nav-btn"
                  onClick={() => handleSelectField(activeIdx - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="progress-jump-trigger"
                  onClick={() => setShowJump((v) => !v)}
                >
                  <ListChecks size={14} color="#4f46e5" />
                  <span>
                    Box <strong>#{activeIdx + 1}</strong> of {fields.length}
                  </span>
                  <ChevronDown size={14} />
                </button>
                <button
                  type="button"
                  className="num-nav-btn"
                  onClick={() => handleSelectField(activeIdx + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="traffic-bar-track" onClick={() => setShowJump((v) => !v)}>
                {fields.map((f, idx) => {
                  const hasVal = f.currentValue.trim().length > 0;
                  const cls =
                    idx === activeIdx
                      ? 'active'
                      : !hasVal
                        ? f.isFileUpload
                          ? 'file'
                          : 'empty'
                        : aiSelectors.has(f.selector)
                          ? 'ai'
                          : 'vault';
                  return <span key={f.selector} className={`traffic-seg ${cls}`} />;
                })}
              </div>

              {showJump && (
                <div className="jump-sheet-list">
                  {fields.map((f, idx) => {
                    const hasVal = f.currentValue.trim().length > 0;
                    const dot = !hasVal
                      ? f.isFileUpload
                        ? 'dot-sky'
                        : 'dot-gray'
                      : aiSelectors.has(f.selector)
                        ? 'dot-amber'
                        : 'dot-green';
                    return (
                      <button
                        key={f.selector}
                        type="button"
                        className={`jump-sheet-row ${idx === activeIdx ? 'active' : ''}`}
                        onClick={() => {
                          handleSelectField(idx);
                          setShowJump(false);
                        }}
                      >
                        <span className={dot} />
                        <span className="jump-row-num">#{idx + 1}</span>
                        <span className="jump-row-label">{f.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Active Field Card */}
          {currentField && guidance && (
            <div className="question-story-card" style={{ flex: 'none' }}>
              <div className="question-speech-box">
                <div className="question-speech-title">
                  <span className="q-num-circle">#{activeIdx + 1}</span>
                  <span className="q-label-text">
                    {currentField.label}
                    {currentField.required ? ' *' : ''}
                  </span>
                </div>

                {guidance.isJargon ? (
                  <div className="eli5-inline-card">
                    <div className="eli5-card-head">
                      <HelpCircle size={13} />
                      <span>Plain-English Translator</span>
                    </div>
                    <div>{guidance.explanation}</div>
                    {guidance.normalChoice && (
                      <div className="eli5-sub-tip">
                        <strong>Typical choice:</strong> {guidance.normalChoice}
                      </div>
                    )}
                    {guidance.whereToFind && (
                      <div className="eli5-sub-tip">
                        <strong>Where to find it:</strong> {guidance.whereToFind}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="question-plain-desc">{guidance.explanation}</div>
                )}

                <div className="mirrored-field-box" style={{ marginTop: 8 }}>
                  {currentField.isFileUpload ? (
                    <div className={`file-upload-status-card ${currentField.currentValue ? 'attached' : ''}`}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <Paperclip size={15} />
                        <strong style={{ fontSize: '0.82rem' }}>
                          {currentField.currentValue
                            ? `Attached: ${currentField.currentValue}`
                            : 'Attach file directly on the webpage'}
                        </strong>
                      </div>
                      <button
                        type="button"
                        className="tray-chip accent"
                        onClick={() => void sendToActiveTab({ type: 'FB_HIGHLIGHT', selector: currentField.selector })}
                      >
                        <Eye size={12} />
                        <span>Highlight Upload Box</span>
                      </button>
                    </div>
                  ) : currentField.type === 'radio_group' || currentField.type === 'aria_radio_group' ? (
                    <div className="mirrored-choice-grid">
                      {(currentField.groupChoices ?? []).map((c) => {
                        const selected =
                          currentField.currentValue.trim().toLowerCase() === c.label.trim().toLowerCase() ||
                          currentField.currentValue.trim().toLowerCase() === c.value.trim().toLowerCase();
                        return (
                          <button
                            key={c.selector}
                            type="button"
                            className={`mirrored-choice-pill ${selected ? 'selected vault' : ''}`}
                            onClick={() => void handleUpdateField(currentField.selector, c.label, false)}
                          >
                            <span className="choice-dot">{selected ? '✓' : ''}</span>
                            <span>{c.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : currentField.tagName === 'select' ? (
                    <select
                      className="mirrored-field-control"
                      value={
                        currentField.currentValue
                          ? resolveOptionValue(currentField.currentValue, currentField.selectOptions)
                          : ''
                      }
                      onChange={(e) => void handleUpdateField(currentField.selector, e.target.value, false)}
                    >
                      <option value="">Choose an option…</option>
                      {(currentField.selectOptions ?? []).map((opt) => (
                        <option key={`${opt.value}-${opt.label}`} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : isEssay ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <textarea
                        rows={5}
                        className="mirrored-field-control essay-textarea"
                        value={currentField.currentValue}
                        placeholder="Write or jot 2–3 bullets, then tap Polish…"
                        onChange={(e) => void handleUpdateField(currentField.selector, e.target.value, false)}
                      />
                      <div className="word-counter-row">
                        <span className="word-count-pill ok">
                          {countWords(currentField.currentValue)} words
                          {currentField.wordLimit?.max ? ` / ${currentField.wordLimit.max} max` : ''}
                        </span>
                      </div>
                      <div className="essay-quick-actions">
                        <button
                          type="button"
                          className="field-suggest-pill"
                          disabled={isAsking}
                          onClick={() =>
                            void handleAskField(
                              currentField.currentValue.trim().length > 10
                                ? 'Polish my bullet points into a natural paragraph'
                                : 'Draft a warm answer using my background'
                            )
                          }
                        >
                          <Wand2 size={12} />
                          <span>
                            {currentField.currentValue.trim().length > 10 ? 'Polish bullets' : 'Draft answer'}
                          </span>
                        </button>
                        {currentField.currentValue.trim().length > 35 && (
                          <button
                            type="button"
                            className="field-suggest-pill muted"
                            disabled={isAsking}
                            onClick={() => void handleAskField('Make it shorter')}
                          >
                            <span>✂️ Shorter</span>
                          </button>
                        )}
                      </div>
                      <label className="story-optin-row">
                        <input
                          type="checkbox"
                          checked={shareStoryNotes}
                          onChange={(e) => setShareStoryNotes(e.target.checked)}
                        />
                        <span>Use my Story Bank notes (contact info stays private)</span>
                      </label>
                    </div>
                  ) : (
                    <div className="mirrored-input-row">
                      <input
                        type="text"
                        className="mirrored-field-control"
                        value={currentField.currentValue}
                        placeholder={`Type ${currentField.label}…`}
                        onChange={(e) => void handleUpdateField(currentField.selector, e.target.value, false)}
                      />
                      {currentField.currentValue && (
                        <button
                          type="button"
                          className="mirrored-clear-btn"
                          onClick={() => void handleUpdateField(currentField.selector, '', false)}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {askReply && (
                <div className="field-chat-bubble" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ whiteSpace: 'pre-line' }}>{askReply}</div>
                </div>
              )}

              {piiAlert && (
                <div className="field-pii-alert">
                  <ShieldAlert size={14} />
                  <span>{piiAlert}</span>
                </div>
              )}

              <div className="simple-card-footer">
                <button
                  type="button"
                  className="tray-chip"
                  onClick={() => void sendToActiveTab({ type: 'FB_HIGHLIGHT', selector: currentField.selector })}
                >
                  <Eye size={12} />
                  <span>Scroll to box</span>
                </button>
                <div className="simple-card-footer-right">
                  <button
                    type="button"
                    className="tray-chip accent"
                    onClick={() => setShowFinalCheck(true)}
                  >
                    <ShieldCheck size={13} />
                    <span>Final Check</span>
                  </button>
                  <button
                    type="button"
                    className="simple-next-btn"
                    onClick={() => handleSelectField(activeIdx + 1)}
                  >
                    <span>Next</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>

              <form
                className="ask-formfilla-bar secondary-ask-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskField(askText);
                }}
              >
                <span className="ask-formfilla-badge">
                  <Sparkles size={12} />
                  <span>Ask</span>
                </span>
                <input
                  type="text"
                  value={askText}
                  disabled={isAsking}
                  onChange={(e) => setAskText(e.target.value)}
                  placeholder="Ask for wording help or ELI5…"
                />
                <button
                  type="submit"
                  className="composer-send-btn ask-send-btn"
                  disabled={!askText.trim() || isAsking}
                >
                  <Send size={14} />
                </button>
              </form>
            </div>
          )}

          {showFinalCheck && (
            <div className="final-check-overlay" onClick={() => setShowFinalCheck(false)}>
              <div className="final-check-card" onClick={(e) => e.stopPropagation()}>
                <div className="final-check-icon">
                  <CheckCircle2 size={26} />
                </div>
                <h2>Calm Final Check</h2>
                <p className="final-check-note" style={{ margin: 0 }}>
                  FormBuddy never clicks Submit — double-check and submit yourself!
                </p>
                <div className="final-check-stats">
                  <div className="stat-line">
                    <span className="dot-green" />
                    <span><strong>{filledFields.length - aiCount}</strong> verified answers</span>
                  </div>
                  <div className="stat-line">
                    <span className="dot-amber" />
                    <span><strong>{aiCount}</strong> AI draft{aiCount === 1 ? '' : 's'} to double-check</span>
                  </div>
                  {fileFields.length > 0 && (
                    <div className="stat-line">
                      <span className="dot-sky" />
                      <span>
                        <strong>{fileFields.length - missingFiles}/{fileFields.length}</strong> files attached
                      </span>
                    </div>
                  )}
                </div>
                <div className="final-check-actions">
                  <button
                    type="button"
                    className="card-cta-btn"
                    style={{ marginTop: 0, background: '#10b981' }}
                    onClick={() => {
                      setShowFinalCheck(false);
                      void sendToActiveTab({ type: 'FB_HIGHLIGHT_SUBMIT' });
                    }}
                  >
                    <span>Highlight Submit Button on Page</span>
                    <ArrowRight size={14} />
                  </button>
                  <button
                    type="button"
                    className="tray-chip"
                    style={{ justifyContent: 'center' }}
                    onClick={() => setShowFinalCheck(false)}
                  >
                    Keep Editing
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="privacy-banner" style={{ marginTop: 'auto' }}>
            <Lock size={14} style={{ flexShrink: 0 }} />
            <span>Runs only on this tab when you click FormBuddy. Personal info stays local.</span>
          </div>
        </div>
      )}

      {tab === 'my_info' && (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onBulkUpsert={(entries) => setVault(bulkUpsertVaultEntries(entries))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => setTab('helper')}
        />
      )}

      {tab === 'settings' && (
        <SettingsView
          settings={settings}
          vault={vault}
          onChange={(next) => {
            setSettings(next);
            saveSettings(next);
          }}
          onImportVault={(merged) => setVault(merged)}
          onWipeAll={() => {
            wipeVaultAndSettings();
            setVault([]);
            setSettings(DEFAULT_SETTINGS);
          }}
        />
      )}
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SidePanelApp />
  </React.StrictMode>
);
