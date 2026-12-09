import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  ArrowRight,
  Check,
  Crosshair,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  UserRound,
  Zap,
} from 'lucide-react';
import { FormFillaMascot } from '../src/components/FormFillaMascot';
import { MyInfoView } from '../src/components/MyInfoView';
import { copyScholarshipGroupShare } from '../src/services/groupShare';
import { runLayer1Matcher } from '../src/services/layer1Matcher';
import { hydrateFieldMappings } from '../src/services/tokenizer';
import {
  deleteVaultEntry,
  loadVault,
  upsertVaultEntry,
} from '../src/services/vault';
import type { HydratedFieldMapping, ScrapedField, VaultEntry } from '../src/types/copilot';
import '../src/index.css';

const SidePanelApp: React.FC = () => {
  const [tab, setTab] = useState<'fill' | 'info'>('fill');
  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());

  const [pageTitle, setPageTitle] = useState('Open any scholarship or job form');
  const [pageUrl, setPageUrl] = useState('');
  const [fields, setFields] = useState<ScrapedField[]>([]);
  const [applied, setApplied] = useState<HydratedFieldMapping[]>([]);
  const [missing, setMissing] = useState<ScrapedField[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answerDraft, setAnswerDraft] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const getActiveTabId = async (): Promise<number | null> => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0]?.id ?? null;
  };

  const scanActivePage = async () => {
    try {
      const tabId = await getActiveTabId();
      if (!tabId) return;
      const res = await chrome.tabs.sendMessage(tabId, { type: 'SCRAPE_FORM' });
      if (res?.ok) {
        setPageTitle(res.title || 'Current Form');
        setPageUrl(res.url || '');
        setFields(res.fields || []);
        setStatusMsg(null);
      } else {
        setStatusMsg('Refresh the webpage once so FormBuddy can see its form boxes.');
      }
    } catch {
      setStatusMsg('Open a normal web page (or refresh it) to start filling.');
    }
  };

  useEffect(() => {
    void scanActivePage();
  }, []);

  const handleAutoFillNow = async () => {
    const tabId = await getActiveTabId();
    if (!tabId) return;

    const latestRes = await chrome.tabs.sendMessage(tabId, { type: 'SCRAPE_FORM' }).catch(() => null);
    const scraped: ScrapedField[] = latestRes?.ok ? latestRes.fields : fields;
    if (scraped.length === 0) {
      setStatusMsg('No fillable form boxes detected on this page yet.');
      return;
    }

    setFields(scraped);
    const layer1 = runLayer1Matcher(scraped, vault);
    const hydrated = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');

    await chrome.tabs.sendMessage(tabId, { type: 'APPLY_MAPPINGS', mappings: hydrated });
    setApplied(hydrated);
    setMissing(layer1.unmatched);
    setCurrentIdx(0);
    setStatusMsg(
      layer1.unmatched.length === 0
        ? `All ${scraped.length} boxes filled! Review and submit manually.`
        : `Filled ${hydrated.length} of ${scraped.length} boxes! ${layer1.unmatched.length} quick question${layer1.unmatched.length === 1 ? '' : 's'} left.`
    );
  };

  const handleHighlight = async (selector: string) => {
    const tabId = await getActiveTabId();
    if (!tabId) return;
    await chrome.tabs.sendMessage(tabId, { type: 'HIGHLIGHT_FIELD', selector }).catch(() => {});
  };

  const handleFillMissing = async (e: React.FormEvent) => {
    e.preventDefault();
    const field = missing[currentIdx];
    if (!field || !answerDraft.trim()) return;

    const tabId = await getActiveTabId();
    if (!tabId) return;

    const val = answerDraft.trim();
    await chrome.tabs.sendMessage(tabId, {
      type: 'FILL_SINGLE',
      selector: field.selector,
      value: val,
      isAi: false,
    });

    const key = field.label
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    setVault(upsertVaultEntry({ key, label: field.label, category: 'custom', value: val }));

    setApplied((prev) => [
      ...prev.filter((m) => m.selector !== field.selector),
      {
        selector: field.selector,
        value: val,
        tokenizedValue: val,
        hydratedValue: val,
        confidence: 1,
        is_ai_generated: false,
        source: 'layer1_vault',
        label: field.label,
      },
    ]);

    setAnswerDraft('');
    if (currentIdx + 1 < missing.length) {
      const next = currentIdx + 1;
      setCurrentIdx(next);
      void handleHighlight(missing[next].selector);
    } else {
      setMissing([]);
      setStatusMsg('🎉 All done! Double-check green boxes on the page and hit Submit.');
    }
  };

  const handleShareToGroup = async () => {
    if (!pageUrl) return;
    const ok = await copyScholarshipGroupShare({ title: pageTitle, url: pageUrl });
    if (ok) {
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2600);
    }
  };

  const totalCount = fields.length;
  const filledCount = applied.length;
  const pct = totalCount > 0 ? Math.min(100, Math.round((filledCount / totalCount) * 100)) : 0;
  const activeMissing = missing[currentIdx];

  return (
    <div className="phone-viewport" style={{ maxWidth: '100%', boxShadow: 'none' }}>
      <header className="top-bar">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <FormFillaMascot size={30} mood={missing.length === 0 && filledCount > 0 ? 'celebrate' : 'idle'} />
          <span className="brand-title">FormBuddy</span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {pageUrl && (
            <button
              type="button"
              className="mini-icon-btn"
              title="Copy scholarship card for WhatsApp/Discord group"
              onClick={() => void handleShareToGroup()}
            >
              {shareCopied ? <Check size={16} color="#10b981" /> : <Share2 size={16} />}
            </button>
          )}
          <button
            type="button"
            className="private-pill"
            onClick={() => setTab((t) => (t === 'fill' ? 'info' : 'fill'))}
          >
            <UserRound size={12} />
            <span>{tab === 'fill' ? 'My Info' : 'Back to Form'}</span>
          </button>
        </div>
      </header>

      {tab === 'info' ? (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => setTab('fill')}
        />
      ) : (
        <div className="page-scroll">
          <section className="info-section-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: '0.94rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {pageTitle}
              </strong>
              <button
                type="button"
                className="mini-icon-btn"
                title="Rescan page"
                onClick={() => void scanActivePage()}
              >
                <RefreshCw size={15} />
              </button>
            </div>

            {totalCount > 0 && (
              <>
                <div className="duo-progress-track">
                  <div className="duo-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--muted)', fontWeight: 600 }}>
                  {filledCount} of {totalCount} fields filled • Zero auto-submit
                </div>
              </>
            )}

            <button
              type="button"
              className="duo-primary-btn"
              onClick={() => void handleAutoFillNow()}
            >
              <Zap size={17} />
              <span>Fill This Form Now</span>
              <ArrowRight size={17} />
            </button>

            {statusMsg && (
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#4f46e5', fontWeight: 600 }}>
                {statusMsg}
              </p>
            )}
          </section>

          {activeMissing && (
            <section className="info-section-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FormFillaMascot size={42} mood="thinking" />
                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#4f46e5' }}>
                    Question {currentIdx + 1} of {missing.length}
                  </div>
                  <strong style={{ fontSize: '0.92rem' }}>{activeMissing.label}</strong>
                </div>
              </div>

              <form className="buddy-inline-form" onSubmit={(e) => void handleFillMissing(e)}>
                <input
                  type="text"
                  value={answerDraft}
                  onChange={(e) => setAnswerDraft(e.target.value)}
                  placeholder="Type answer (saves to My Info)..."
                />
                <button
                  type="submit"
                  className="composer-send-btn"
                  disabled={!answerDraft.trim()}
                  aria-label="Fill and next"
                >
                  <Send size={15} />
                </button>
              </form>

              <div className="duo-quiet-links">
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => void handleHighlight(activeMissing.selector)}
                >
                  <Crosshair size={13} />
                  <span>Show on page</span>
                </button>
                <span className="duo-quiet-dot">•</span>
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => {
                    if (currentIdx + 1 < missing.length) {
                      setCurrentIdx(currentIdx + 1);
                    } else {
                      setMissing([]);
                    }
                  }}
                >
                  <span>Skip for now</span>
                </button>
              </div>
            </section>
          )}

          {shareCopied && (
            <div className="privacy-banner">
              <Check size={15} />
              <span>Copied scholarship card! Paste it straight into your group chat.</span>
            </div>
          )}

          <div className="privacy-banner">
            <ShieldCheck size={15} />
            <span>100% private on your browser — we never submit without you.</span>
          </div>
        </div>
      )}
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SidePanelApp />
  </React.StrictMode>
);
