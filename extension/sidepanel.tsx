import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Trash2,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { FormFillaMascot } from '../src/components/FormFillaMascot';
import { MarkdownMessage } from '../src/components/MarkdownMessage';
import { MemoryToast, type MemoryToastData } from '../src/components/MemoryToast';
import { MyInfoView } from '../src/components/MyInfoView';
import { VaultSuggestionStrip } from '../src/components/VaultSuggestionStrip';
import { chatWithFormFillaField, runLayer2CoPilot } from '../src/services/aiCopilot';
import {
  formatValueForField,
  getFieldGuidance,
  getRelevantVaultSuggestions,
  resolveOptionValue,
  shouldRememberFieldByDefault,
} from '../src/services/fieldHelpers';
import { copyScholarshipGroupShare } from '../src/services/groupShare';
import { runLayer1Matcher } from '../src/services/layer1Matcher';
import { hydrateFieldMappings, hydrateTokenString } from '../src/services/tokenizer';
import {
  createProfile,
  DEFAULT_PROFILE_ID,
  deleteProfile,
  deleteVaultEntry,
  getActiveProfileId,
  getEffectiveApiKey,
  loadProfiles,
  loadSettings,
  loadVault,
  safeSaveVaultEntry,
  setActiveProfileId,
  upsertVaultEntry,
  type VaultProfile,
} from '../src/services/vault';
import type {
  AppSettings,
  HydratedFieldMapping,
  ScrapedField,
  VaultEntry,
} from '../src/types/copilot';
import '../src/index.css';

interface FieldChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  filledValue?: string;
}

const HAS_CHROME_TABS =
  typeof chrome !== 'undefined' && Boolean(chrome.tabs && typeof chrome.tabs.query === 'function');

const URL_CACHE_STORAGE_KEY = 'formbuddy_ext_url_sessions_v1';

interface DuplicateTabInfo {
  id: number;
  title: string;
  windowId?: number;
}

function normalizeFormUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    const keepParams = new URLSearchParams();
    u.searchParams.forEach((v, k) => {
      if (!/^(utm_|fbclid|gclid|ref|source)/i.test(k)) {
        keepParams.set(k, v);
      }
    });
    const qs = keepParams.toString();
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.origin.toLowerCase()}${path}${qs ? `?${qs}` : ''}`;
  } catch {
    return rawUrl.split('#')[0].replace(/\/+$/, '').toLowerCase();
  }
}

function loadUrlSessionMappings(normUrl: string): HydratedFieldMapping[] {
  if (!normUrl) return [];
  try {
    const raw = localStorage.getItem(URL_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, { updatedAt: number; mappings: HydratedFieldMapping[] }>;
    return map[normUrl]?.mappings ?? [];
  } catch {
    return [];
  }
}

function saveUrlSessionMappings(normUrl: string, mappings: HydratedFieldMapping[]): void {
  if (!normUrl || mappings.length === 0) return;
  try {
    const raw = localStorage.getItem(URL_CACHE_STORAGE_KEY);
    const map: Record<string, { updatedAt: number; mappings: HydratedFieldMapping[] }> = raw
      ? JSON.parse(raw)
      : {};
    map[normUrl] = { updatedAt: Date.now(), mappings };
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 25);
    localStorage.setItem(URL_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore quota errors
  }
}

const DEV_PREVIEW_FIELDS: ScrapedField[] = [
  {
    selector: '#firstName',
    tagName: 'input',
    type: 'text',
    name: 'firstName',
    id: 'firstName',
    label: 'First name',
    placeholder: 'e.g. Amara',
    required: true,
    currentValue: '',
  },
  {
    selector: '#lastName',
    tagName: 'input',
    type: 'text',
    name: 'lastName',
    id: 'lastName',
    label: 'Last name',
    placeholder: 'e.g. Okafor',
    required: true,
    currentValue: '',
  },
  {
    selector: '#email',
    tagName: 'input',
    type: 'email',
    name: 'email',
    id: 'email',
    label: 'Email',
    placeholder: 'you@example.com',
    required: true,
    currentValue: '',
  },
  {
    selector: '#address',
    tagName: 'input',
    type: 'text',
    name: 'address',
    id: 'address',
    label: 'Address',
    placeholder: '1234 Main St',
    required: true,
    currentValue: '',
  },
  {
    selector: '#country',
    tagName: 'select',
    type: 'select-one',
    name: 'country',
    id: 'country',
    label: 'Country',
    placeholder: '',
    required: true,
    currentValue: '',
    options: ['Choose...', 'United States', 'Nigeria', 'United Kingdom', 'Canada'],
    selectOptions: [
      { value: '', label: 'Choose...' },
      { value: 'United States', label: 'United States' },
      { value: 'Nigeria', label: 'Nigeria' },
      { value: 'United Kingdom', label: 'United Kingdom' },
      { value: 'Canada', label: 'Canada' },
    ],
  },
  {
    selector: '#zip',
    tagName: 'input',
    type: 'text',
    name: 'zip',
    id: 'zip',
    label: 'Zip code',
    placeholder: 'e.g. 90001',
    required: true,
    currentValue: '',
  },
  {
    selector: 'button[type="submit"]',
    tagName: 'button',
    type: 'submit',
    name: '',
    id: '',
    label: 'Continue to checkout',
    placeholder: '',
    required: false,
    currentValue: '',
  },
];

const SidePanelApp: React.FC = () => {
  const [tab, setTab] = useState<'fill' | 'info'>('fill');
  const [profiles, setProfiles] = useState<VaultProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileIdState] = useState<string>(() => getActiveProfileId());
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings] = useState<AppSettings>(() => loadSettings());

  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [pageTitle, setPageTitle] = useState('Open any scholarship or job form');
  const [pageUrl, setPageUrl] = useState('');
  const [duplicateTabs, setDuplicateTabs] = useState<DuplicateTabInfo[]>([]);
  const [savedForUrlCount, setSavedForUrlCount] = useState(0);
  const [allFields, setAllFields] = useState<ScrapedField[]>([]);
  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [draftValue, setDraftValue] = useState('');
  const [rememberDetail, setRememberDetail] = useState(false);

  const [isScanning, setIsScanning] = useState(false);
  const [isAskingAi, setIsAskingAi] = useState(false);
  const [askText, setAskText] = useState('');
  const [askPulse, setAskPulse] = useState(false);
  const [fieldChats, setFieldChats] = useState<Record<string, FieldChatMsg[]>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [memoryToast, setMemoryToast] = useState<MemoryToastData | null>(null);
  const [stripFilter, setStripFilter] = useState<'all' | 'empty'>('all');

  const pushMemoryToast = useCallback(
    (kind: MemoryToastData['kind'], message: string, undoEntry?: VaultEntry) => {
      setMemoryToast({ id: Date.now(), kind, message, undoEntry });
    },
    []
  );

  const askInputRef = useRef<HTMLInputElement | null>(null);
  const bubbleStripRef = useRef<HTMLDivElement | null>(null);
  const bubbleBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fieldChatEndRef = useRef<HTMLDivElement | null>(null);
  const allFieldsRef = useRef(allFields);
  allFieldsRef.current = allFields;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const pageUrlRef = useRef(pageUrl);
  pageUrlRef.current = pageUrl;

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ??
    profiles[0] ?? { id: DEFAULT_PROFILE_ID, name: 'Default', createdAt: 0 };

  const getActiveTab = async (): Promise<chrome.tabs.Tab | null> => {
    if (!HAS_CHROME_TABS) return null;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  };

  const getActiveTabId = async (): Promise<number | null> => {
    const t = await getActiveTab();
    return t?.id ?? null;
  };

  // Auto-injects content.js if the tab was open before reload
  const sendToTab = useCallback(async (tabId: number, payload: unknown): Promise<any> => {
    if (!HAS_CHROME_TABS) return { ok: true };
    try {
      return await chrome.tabs.sendMessage(tabId, payload);
    } catch {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
        await new Promise((r) => window.setTimeout(r, 140));
        return await chrome.tabs.sendMessage(tabId, payload);
      } catch {
        return null;
      }
    }
  }, []);

  const mappingBySelector = useMemo(
    () => new Map(appliedMappings.map((m) => [m.selector, m])),
    [appliedMappings]
  );

  const currentField = allFields[activeIdx] ?? null;
  const currentMapping = currentField ? mappingBySelector.get(currentField.selector) : undefined;
  const currentValue = currentMapping?.hydratedValue ?? '';

  // Keep decoupled local draftValue synced whenever the user switches boxes or AI/Laser fills it
  useEffect(() => {
    setDraftValue(currentValue);
  }, [activeIdx, currentField?.selector, currentValue]);

  const selectField = useCallback(
    (idx: number, fieldsOverride?: ScrapedField[]) => {
      const list = fieldsOverride ?? allFieldsRef.current;
      if (list.length === 0) return;
      const clamped = ((idx % list.length) + list.length) % list.length;
      setActiveIdx(clamped);
      setRememberDetail(shouldRememberFieldByDefault(list[clamped]));

      const target = list[clamped];
      if (!HAS_CHROME_TABS) return;
      void (async () => {
        const tabId = await getActiveTabId();
        if (!tabId) return;
        if (target.type === 'submit') {
          await sendToTab(tabId, { type: 'SPOTLIGHT_SUBMIT' });
        } else {
          await sendToTab(tabId, { type: 'HIGHLIGHT_FIELD', selector: target.selector });
        }
      })();
    },
    [sendToTab]
  );

  // Auto-center active #N pill in bottom strip
  useEffect(() => {
    const container = bubbleStripRef.current;
    const btn = bubbleBtnRefs.current[activeIdx];
    if (!container || !btn) return;
    const targetLeft = btn.offsetLeft - container.clientWidth / 2 + btn.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeIdx, allFields.length]);

  const activeFieldMessages = currentField ? fieldChats[currentField.selector] ?? [] : [];

  // Keep internal middle chat scrolled to latest reply without shifting outer layout
  useEffect(() => {
    if (activeFieldMessages.length > 0 || isAskingAi) {
      fieldChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeFieldMessages.length, isAskingAi]);

  // Persist filled progress per normalized URL so duplicate/reopened links can restore in 1 tap
  useEffect(() => {
    const norm = normalizeFormUrl(pageUrl);
    if (norm && appliedMappings.length > 0) {
      saveUrlSessionMappings(norm, appliedMappings);
    }
  }, [pageUrl, appliedMappings]);

  const checkDuplicateTabs = useCallback(async (currentTabId: number, currentUrl: string) => {
    if (!HAS_CHROME_TABS) {
      setDuplicateTabs([]);
      return;
    }
    const norm = normalizeFormUrl(currentUrl);
    if (!norm) {
      setDuplicateTabs([]);
      return;
    }
    try {
      const allOpen = await chrome.tabs.query({});
      const dups: DuplicateTabInfo[] = allOpen
        .filter((t) => t.id !== undefined && t.id !== currentTabId && t.url && normalizeFormUrl(t.url) === norm)
        .map((t) => ({
          id: t.id!,
          title: t.title || 'Duplicate tab',
          windowId: t.windowId,
        }));
      setDuplicateTabs(dups);
    } catch {
      setDuplicateTabs([]);
    }
  }, []);

  const scanActivePage = useCallback(async () => {
    if (!HAS_CHROME_TABS) {
      // Dev preview mode (http://localhost:5173/extension/sidepanel.html)
      setActiveTabId(101);
      setPageTitle('Checkout example · Bootstrap v5.3');
      setPageUrl('https://getbootstrap.com/docs/5.3/examples/checkout/');
      setDuplicateTabs([]);
      setSavedForUrlCount(0);
      setAllFields(DEV_PREVIEW_FIELDS);
      setActiveIdx(0);
      setRememberDetail(shouldRememberFieldByDefault(DEV_PREVIEW_FIELDS[0]));
      setStatusMsg(null);
      return;
    }

    try {
      const activeTab = await getActiveTab();
      if (!activeTab?.id) return;

      setActiveTabId(activeTab.id);
      if (activeTab.title) setPageTitle(activeTab.title);
      if (activeTab.url) setPageUrl(activeTab.url);

      if (activeTab.url && /^(chrome|edge|about|chrome-extension):/i.test(activeTab.url)) {
        setAllFields([]);
        setAppliedMappings([]);
        setDuplicateTabs([]);
        setSavedForUrlCount(0);
        setStatusMsg('Switch to a normal website tab (http/https) to fill a form.');
        return;
      }

      const res = await sendToTab(activeTab.id, { type: 'SCRAPE_FORM' });
      if (res?.ok) {
        const scraped: ScrapedField[] = res.fields || [];
        const finalUrl = res.url || activeTab.url || '';
        setPageTitle(res.title || activeTab.title || 'Current Form');
        setPageUrl(finalUrl);
        setAllFields(scraped);
        setActiveIdx(0);
        setRememberDetail(shouldRememberFieldByDefault(scraped[0]));
        setStatusMsg(null);

        void checkDuplicateTabs(activeTab.id, finalUrl);
        const prevSaved = loadUrlSessionMappings(normalizeFormUrl(finalUrl));
        const scrapedSelectors = new Set(scraped.map((f) => f.selector));
        const matchingSaved = prevSaved.filter((m) => scrapedSelectors.has(m.selector));
        setSavedForUrlCount(matchingSaved.length);
      } else {
        setAllFields([]);
        setStatusMsg('Refresh this tab once (F5) so FormBuddy can attach.');
      }
    } catch {
      setStatusMsg('Open a normal web page (or refresh it) to start filling.');
    }
  }, [sendToTab, checkDuplicateTabs]);

  useEffect(() => {
    void scanActivePage();
    if (!HAS_CHROME_TABS) return;

    const handleActivated = () => {
      setAppliedMappings([]);
      setFieldChats({});
      setActiveIdx(0);
      void scanActivePage();
    };

    const handleUpdated = (_tabId: number, changeInfo: { status?: string; url?: string }) => {
      if (changeInfo.status === 'complete' || changeInfo.url) {
        void scanActivePage();
      }
    };

    const handleRemoved = () => {
      if (activeTabIdRef.current && pageUrlRef.current) {
        void checkDuplicateTabs(activeTabIdRef.current, pageUrlRef.current);
      }
    };

    // Two-way Page -> Extension live focus & value sync!
    const handleRuntimeMessage = (
      msg: { type?: string; selector?: string; value?: string },
      sender: chrome.runtime.MessageSender
    ) => {
      if (activeTabIdRef.current && sender.tab?.id && sender.tab.id !== activeTabIdRef.current) {
        return;
      }
      if (!msg?.selector) return;

      if (msg.type === 'PAGE_FIELD_FOCUSED') {
        const idx = allFieldsRef.current.findIndex((f) => f.selector === msg.selector);
        if (idx >= 0) {
          setActiveIdx(idx);
          setRememberDetail(shouldRememberFieldByDefault(allFieldsRef.current[idx]));
        }
      }

      if (msg.type === 'PAGE_FIELD_CHANGED' || msg.type === 'PAGE_FIELD_FOCUSED') {
        const field = allFieldsRef.current.find((f) => f.selector === msg.selector);
        if (field && typeof msg.value === 'string') {
          const val = msg.value;
          setAppliedMappings((prev) => {
            const existing = prev.find((m) => m.selector === field.selector);
            if (existing?.hydratedValue === val) return prev;
            const rest = prev.filter((m) => m.selector !== field.selector);
            if (!val.trim()) return rest;
            return [
              ...rest,
              {
                selector: field.selector,
                value: val,
                tokenizedValue: val,
                hydratedValue: val,
                confidence: 1,
                is_ai_generated: existing?.is_ai_generated ?? false,
                source: existing?.source ?? 'layer1_vault',
                label: field.label,
              },
            ];
          });
        }
      }
    };

    chrome.tabs.onActivated?.addListener(handleActivated);
    chrome.tabs.onUpdated?.addListener(handleUpdated);
    chrome.tabs.onRemoved?.addListener(handleRemoved);
    chrome.runtime.onMessage?.addListener(handleRuntimeMessage);
    return () => {
      chrome.tabs.onActivated?.removeListener(handleActivated);
      chrome.tabs.onUpdated?.removeListener(handleUpdated);
      chrome.tabs.onRemoved?.removeListener(handleRemoved);
      chrome.runtime.onMessage?.removeListener(handleRuntimeMessage);
    };
  }, [scanActivePage, checkDuplicateTabs]);

  const handleSelectProfile = (id: string) => {
    const valid = setActiveProfileId(id);
    setActiveProfileIdState(valid);
    setVault(loadVault(valid));
    setProfileMenuOpen(false);
  };

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    const { profiles: next, created } = createProfile(newProfileName);
    setProfiles(next);
    setActiveProfileIdState(created.id);
    setVault(loadVault(created.id));
    setNewProfileName('');
    setProfileMenuOpen(false);
  };

  const handleDeleteProfile = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const { profiles: next, activeId } = deleteProfile(id);
    setProfiles(next);
    setActiveProfileIdState(activeId);
    setVault(loadVault(activeId));
  };

  const handleAutoFillNow = async () => {
    const tabId = HAS_CHROME_TABS ? await getActiveTabId() : 101;
    if (!tabId) return;

    setIsScanning(true);
    try {
      const latestRes = HAS_CHROME_TABS ? await sendToTab(tabId, { type: 'SCRAPE_FORM' }) : null;
      const scraped: ScrapedField[] = latestRes?.ok ? latestRes.fields : allFields;
      const fillable = scraped.filter((f) => f.type !== 'submit');
      if (fillable.length === 0) {
        setStatusMsg('No fillable form boxes detected on this tab yet.');
        return;
      }

      setAllFields(scraped);
      const layer1 = runLayer1Matcher(fillable, vault);
      let hydrated = hydrateFieldMappings(layer1.matched, vault, fillable, 'layer1').filter(
        (m) => m.hydratedValue.trim().length > 0
      );

      // Layer 2 DeepSeek smart triage if API key is available
      const filledSet = new Set(hydrated.map((m) => m.selector));
      const unmatched = fillable.filter((f) => !filledSet.has(f.selector));
      if (unmatched.length > 0 && getEffectiveApiKey(settings)) {
        setStatusMsg('AI matching remaining fields…');
        try {
          const l2 = await runLayer2CoPilot(unmatched, vault, settings);
          const raw2 = l2.response.field_mappings ?? [];
          const h2 = hydrateFieldMappings(raw2, vault, unmatched, 'layer2').filter(
            (m) => m.hydratedValue.trim().length > 0 && !/\{\{[A-Z0-9_]+\}\}/.test(m.hydratedValue)
          );
          hydrated = [...hydrated, ...h2];
        } catch {
          // Keep Layer 1 results cleanly
        }
      }

      let confirmedMappings = hydrated;
      if (HAS_CHROME_TABS) {
        setStatusMsg('Launching purple laser fill…');
        const applyRes = await sendToTab(tabId, { type: 'APPLY_MAPPINGS', mappings: hydrated });
        if (applyRes?.ok && Array.isArray(applyRes.appliedSelectors)) {
          const appliedOkSet = new Set<string>(applyRes.appliedSelectors);
          confirmedMappings = hydrated.filter((m) => appliedOkSet.has(m.selector));
        }
      }
      setAppliedMappings(confirmedMappings);
      setSavedForUrlCount(0);

      const finalSet = new Set(confirmedMappings.map((m) => m.selector));
      const firstEmptyIdx = scraped.findIndex(
        (f) => f.type !== 'submit' && !finalSet.has(f.selector)
      );
      const submitIdx = scraped.findIndex((f) => f.type === 'submit');
      const nextIdx = firstEmptyIdx >= 0 ? firstEmptyIdx : submitIdx >= 0 ? submitIdx : 0;
      setActiveIdx(nextIdx);
      setRememberDetail(shouldRememberFieldByDefault(scraped[nextIdx]));

      const rem = fillable.filter((f) => !finalSet.has(f.selector)).length;
      setStatusMsg(
        rem === 0
          ? `🎉 All ${fillable.length} boxes filled! Review & Submit yourself.`
          : `Filled ${confirmedMappings.length}/${fillable.length} — ${rem} left.`
      );
    } finally {
      setIsScanning(false);
    }
  };

  /**
   * Commits a value to the browser webpage (called ONLY on ✓, Enter, blur, or chip/option click —
   * NEVER on every keystroke, keeping typing instant & CPU usage at 0%).
   */
  const commitValueToActive = async (
    rawVal: string,
    isAi = false,
    shouldSaveVault = false
  ) => {
    const field = allFields[activeIdx];
    if (!field || field.type === 'submit') return;

    const formatted = formatValueForField(rawVal, field);
    const resolved =
      field.tagName === 'select' && field.selectOptions?.length
        ? resolveOptionValue(formatted, field.selectOptions)
        : formatted;

    setDraftValue(resolved);

    if (HAS_CHROME_TABS) {
      const tabId = await getActiveTabId();
      if (tabId) {
        await sendToTab(tabId, {
          type: 'FILL_SINGLE',
          selector: field.selector,
          field,
          value: resolved,
          isAi,
        });
      }
    }

    setAppliedMappings((prev) => {
      const rest = prev.filter((m) => m.selector !== field.selector);
      if (!resolved.trim()) return rest;
      return [
        ...rest,
        {
          selector: field.selector,
          value: resolved,
          tokenizedValue: resolved,
          hydratedValue: resolved,
          confidence: 1,
          is_ai_generated: isAi,
          source: isAi ? 'layer2_ai' : 'layer1_vault',
          label: field.label,
        },
      ];
    });

    if (shouldSaveVault && rememberDetail && resolved.trim()) {
      const key = field.label
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const saved = safeSaveVaultEntry({
        key,
        label: field.label,
        category: 'custom',
        value: resolved.trim(),
      });
      setVault(saved.vault);
      pushMemoryToast('saved', `Saved "${field.label}" to My Info`);
    }
  };

  const clearActive = async () => {
    const field = allFields[activeIdx];
    if (!field || field.type === 'submit') return;
    setDraftValue('');
    if (HAS_CHROME_TABS) {
      const tabId = await getActiveTabId();
      if (tabId) {
        await sendToTab(tabId, { type: 'CLEAR_SINGLE', selector: field.selector, field });
      }
    }
    setAppliedMappings((prev) => prev.filter((m) => m.selector !== field.selector));
  };

  const sendFieldChat = async (question: string) => {
    const field = allFields[activeIdx];
    const q = question.trim();
    if (!field || !q || isAskingAi) return;

    const userMsg: FieldChatMsg = { id: `${Date.now()}-u`, role: 'user', text: q };
    setFieldChats((prev) => ({
      ...prev,
      [field.selector]: [...(prev[field.selector] ?? []), userMsg],
    }));
    setAskText('');
    setIsAskingAi(true);

    try {
      const existingVal =
        appliedMappings.find((m) => m.selector === field.selector)?.hydratedValue ?? '';
      const res = await chatWithFormFillaField({
        field,
        userMessage: q,
        currentFieldStatus: existingVal.trim() ? 'filled' : 'empty',
        vault,
        settings,
        fieldHistory: (fieldChats[field.selector] ?? []).map((m) => ({
          role: m.role,
          text: m.text,
        })),
      });

      const rawFill = Array.isArray(res.fill_value)
        ? res.fill_value.join(', ')
        : res.fill_value;
      const hydratedFill = rawFill
        ? hydrateTokenString(rawFill, vault).value
        : undefined;

      if (hydratedFill && hydratedFill.trim()) {
        await commitValueToActive(hydratedFill, true, rememberDetail);
      }

      const aiMsg: FieldChatMsg = {
        id: `${Date.now()}-a`,
        role: 'assistant',
        text: res.reply,
        filledValue: hydratedFill?.trim() || undefined,
      };
      setFieldChats((prev) => ({
        ...prev,
        [field.selector]: [...(prev[field.selector] ?? []), aiMsg],
      }));
    } catch (err) {
      const errMsg: FieldChatMsg = {
        id: `${Date.now()}-e`,
        role: 'assistant',
        text:
          err instanceof Error
            ? err.message
            : 'Could not reach AI right now — check your API key in Settings.',
      };
      setFieldChats((prev) => ({
        ...prev,
        [field.selector]: [...(prev[field.selector] ?? []), errMsg],
      }));
    } finally {
      setIsAskingAi(false);
    }
  };

  const handleRestoreUrlSession = async () => {
    const norm = normalizeFormUrl(pageUrl);
    const saved = loadUrlSessionMappings(norm);
    if (saved.length === 0) return;
    const scrapedSelectors = new Set(allFields.map((f) => f.selector));
    const valid = saved.filter((m) => scrapedSelectors.has(m.selector));
    if (valid.length === 0) return;

    setIsScanning(true);
    try {
      let confirmed = valid;
      if (HAS_CHROME_TABS) {
        const tabId = await getActiveTabId();
        if (tabId) {
          const res = await sendToTab(tabId, { type: 'APPLY_MAPPINGS', mappings: valid });
          if (res?.ok && Array.isArray(res.appliedSelectors)) {
            const okSet = new Set<string>(res.appliedSelectors);
            confirmed = valid.filter((m) => okSet.has(m.selector));
          }
        }
      }
      setAppliedMappings(confirmed);
      setSavedForUrlCount(0);
      setStatusMsg(`Restored ${confirmed.length} previous answers on this link!`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSwitchToDuplicate = async (dup: DuplicateTabInfo) => {
    if (!HAS_CHROME_TABS) return;
    try {
      if (dup.windowId) {
        await chrome.windows.update(dup.windowId, { focused: true });
      }
      await chrome.tabs.update(dup.id, { active: true });
    } catch {
      // ignore
    }
  };

  const handleCloseDuplicates = async () => {
    if (!HAS_CHROME_TABS || duplicateTabs.length === 0) return;
    try {
      await chrome.tabs.remove(duplicateTabs.map((d) => d.id));
      setDuplicateTabs([]);
      setStatusMsg('Closed duplicate tab cleanly.');
    } catch {
      // ignore
    }
  };

  const handleShareToGroup = async () => {
    if (!pageUrl) return;
    const ok = await copyScholarshipGroupShare({ title: pageTitle, url: pageUrl });
    if (ok) {
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2400);
    }
  };

  const fillableFields = allFields.filter((f) => f.type !== 'submit');
  const totalCount = fillableFields.length;
  const filledCount = appliedMappings.length;
  const emptyCount = fillableFields.filter((f) => !mappingBySelector.has(f.selector)).length;
  const currentStatusClass = !currentMapping
    ? 'empty'
    : currentMapping.is_ai_generated
      ? 'ai'
      : 'vault';
  const guidance = currentField ? getFieldGuidance(currentField) : null;
  const hostDomain = pageUrl ? pageUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] : '';
  const vaultChips = useMemo(
    () => getRelevantVaultSuggestions(currentField, vault, 6),
    [currentField, vault]
  );

  const findNextEmptyIdx = (fromIdx: number, extraFilledSelector?: string): number => {
    const len = allFields.length;
    if (len === 0) return 0;
    for (let step = 1; step <= len; step += 1) {
      const idx = (fromIdx + step) % len;
      const candidate = allFields[idx];
      if (!candidate || candidate.type === 'submit') continue;
      const isFilled =
        candidate.selector === extraFilledSelector || mappingBySelector.has(candidate.selector);
      if (!isFilled) return idx;
    }
    const submitIdx = allFields.findIndex((f) => f.type === 'submit');
    return submitIdx >= 0 && submitIdx !== fromIdx ? submitIdx : (fromIdx + 1) % len;
  };

  const handleConfirmAndNext = async () => {
    let justFilledSel: string | undefined;
    if (currentField && currentField.type !== 'submit') {
      if (draftValue.trim() !== currentValue.trim()) {
        await commitValueToActive(draftValue, false, true);
        if (draftValue.trim()) justFilledSel = currentField.selector;
      }
    }
    selectField(findNextEmptyIdx(activeIdx, justFilledSel));
  };

  const handleDeleteVaultChip = (entry: VaultEntry) => {
    setVault(deleteVaultEntry(entry.key));
    pushMemoryToast('deleted', `Removed "${entry.label}" from My Info`, entry);
  };

  const renderMirroredControl = () => {
    if (!currentField) return null;

    if (currentField.type === 'submit') {
      return (
        <div
          style={{
            marginTop: 6,
            padding: '9px 11px',
            borderRadius: 12,
            background: '#ecfdf5',
            border: '1.5px solid #6ee7b7',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ fontSize: '0.77rem', color: '#0f172a' }}>
            <strong>Final step!</strong> Review your boxes on the page, then click{' '}
            <strong>{currentField.label}</strong> yourself.
          </div>
          <button
            type="button"
            className="celebrate-btn"
            style={{ padding: '6px 11px', alignSelf: 'flex-start' }}
            onClick={() => selectField(activeIdx)}
          >
            Spotlight “{currentField.label}” →
          </button>
        </div>
      );
    }

    if (currentField.type === 'radio_group' && currentField.groupChoices?.length) {
      return (
        <div className="mirrored-choice-grid" role="radiogroup">
          {currentField.groupChoices.map((choice) => {
            const selected =
              currentValue.trim().toLowerCase() === choice.label.trim().toLowerCase() ||
              currentValue.trim().toLowerCase() === choice.value.trim().toLowerCase();
            return (
              <button
                key={choice.selector}
                type="button"
                className={`mirrored-choice-pill ${selected ? `selected ${currentStatusClass}` : ''}`}
                onClick={() => void commitValueToActive(choice.label, false, true)}
              >
                <span className="choice-dot">{selected ? '✓' : ''}</span>
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    if (currentField.type === 'checkbox_group' && currentField.groupChoices?.length) {
      const activeSet = new Set(
        currentValue
          .split(/[,;|]/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );
      return (
        <div className="mirrored-choice-grid">
          {currentField.groupChoices.map((choice) => {
            const selected =
              activeSet.has(choice.label.trim().toLowerCase()) ||
              activeSet.has(choice.value.trim().toLowerCase());
            return (
              <button
                key={choice.selector}
                type="button"
                className={`mirrored-choice-pill ${selected ? `selected ${currentStatusClass}` : ''}`}
                onClick={() => {
                  const next = new Set(activeSet);
                  const key = choice.label.trim().toLowerCase();
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  const joined = currentField
                    .groupChoices!.filter((c) => next.has(c.label.trim().toLowerCase()))
                    .map((c) => c.label)
                    .join(', ');
                  void commitValueToActive(joined, false, true);
                }}
              >
                <span className="choice-dot">{selected ? '✓' : ''}</span>
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    if (currentField.type === 'checkbox') {
      const checked = /^(true|yes|1|on|checked)$/i.test(currentValue.trim());
      return (
        <button
          type="button"
          className={`mirrored-check-btn ${checked ? 'checked' : ''}`}
          onClick={() => void commitValueToActive(checked ? '' : 'true', false, true)}
        >
          <span>{checked ? `Checked: ${currentField.label}` : `Check “${currentField.label}”`}</span>
          <span>{checked ? '✓ On' : 'Off'}</span>
        </button>
      );
    }

    if (currentField.tagName === 'select' && currentField.selectOptions?.length) {
      return (
        <div className="mirrored-input-row">
          <select
            className={`mirrored-field-control ${currentStatusClass}`}
            value={currentValue}
            onChange={(e) => void commitValueToActive(e.target.value, false, true)}
          >
            {currentField.selectOptions.map((opt, i) => (
              <option key={`${opt.value}-${i}`} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="mirrored-confirm-btn"
            aria-label="Confirm and go to next box"
            title="Confirm & Next box"
            onClick={() => selectField(activeIdx + 1)}
          >
            <Check size={17} strokeWidth={2.8} />
          </button>
        </div>
      );
    }

    if (currentField.tagName === 'textarea') {
      return (
        <div className="mirrored-input-row">
          <textarea
            rows={2}
            className={`mirrored-field-control ${currentStatusClass}`}
            value={draftValue}
            placeholder={`Type ${currentField.label} directly…`}
            onChange={(e) => setDraftValue(e.target.value)}
            onBlur={() => {
              if (draftValue.trim() !== currentValue.trim()) {
                void commitValueToActive(draftValue, false, true);
              }
            }}
          />
          <button
            type="button"
            className="mirrored-confirm-btn"
            aria-label="Apply and go to next box"
            title="Apply to page & Next box"
            onClick={() => void handleConfirmAndNext()}
          >
            <Check size={17} strokeWidth={2.8} />
          </button>
        </div>
      );
    }

    return (
      <div className="mirrored-input-row">
        <input
          type="text"
          className={`mirrored-field-control ${currentStatusClass}`}
          value={draftValue}
          placeholder={`Type ${currentField.label} directly…`}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => {
            if (draftValue.trim() !== currentValue.trim()) {
              void commitValueToActive(draftValue, false, true);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleConfirmAndNext();
            }
          }}
        />
        {draftValue && (
          <button
            type="button"
            className="mirrored-clear-btn"
            aria-label="Clear field"
            title="Clear"
            onClick={() => void clearActive()}
          >
            <X size={14} />
          </button>
        )}
        <button
          type="button"
          className="mirrored-confirm-btn"
          aria-label="Apply and go to next box"
          title="Apply to page & Next box"
          onClick={() => void handleConfirmAndNext()}
        >
          <Check size={17} strokeWidth={2.8} />
        </button>
      </div>
    );
  };

  return (
    <div
      className="phone-viewport ext-sidepanel-shell"
      style={{ maxWidth: '100%', boxShadow: 'none', height: '100vh' }}
    >
      <header className="top-bar ext-top-bar">
        <div className="top-bar-center">
          {tab === 'info' ? (
            <button
              type="button"
              className="browser-back-btn"
              onClick={() => setTab('fill')}
              style={{ padding: '4px 9px', fontSize: '0.75rem' }}
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          ) : (
            <FormFillaMascot
              size={26}
              mood={filledCount >= totalCount && totalCount > 0 ? 'celebrate' : 'idle'}
            />
          )}

          <div className="profile-switcher-wrap">
            <button
              type="button"
              className="profile-pill-btn"
              onClick={() => setProfileMenuOpen((o) => !o)}
            >
              <UserRound size={12} />
              <span>{activeProfile.name}</span>
              <ChevronDown size={12} />
            </button>
            {profileMenuOpen && (
              <>
                <div className="profile-backdrop" onClick={() => setProfileMenuOpen(false)} />
                <div className="profile-dropdown ext-profile-dropdown">
                  <div className="profile-dropdown-head">Active Profile</div>
                  {profiles.map((p) => (
                    <div
                      key={p.id}
                      className={`profile-option-row ${p.id === activeProfile.id ? 'active' : ''}`}
                      onClick={() => handleSelectProfile(p.id)}
                    >
                      <span className="profile-option-name">{p.name}</span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {p.id === activeProfile.id && <Check size={13} color="#4f46e5" />}
                        {p.id !== DEFAULT_PROFILE_ID && (
                          <button
                            type="button"
                            className="profile-del-btn"
                            onClick={(e) => handleDeleteProfile(p.id, e)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  <form className="profile-create-form" onSubmit={handleCreateProfile}>
                    <input
                      type="text"
                      placeholder="New profile…"
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="profile-create-btn"
                      disabled={!newProfileName.trim()}
                    >
                      <Plus size={13} />
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          {pageUrl && (
            <button
              type="button"
              className="mini-icon-btn"
              title="Share scholarship link"
              onClick={() => void handleShareToGroup()}
            >
              {shareCopied ? <Check size={14} color="#10b981" /> : <Share2 size={14} />}
            </button>
          )}
          <button
            type="button"
            className="private-pill"
            onClick={() => setTab((t) => (t === 'fill' ? 'info' : 'fill'))}
          >
            <UserRound size={12} />
            <span>{tab === 'fill' ? 'My Info' : 'Form'}</span>
          </button>
        </div>
      </header>

      {tab === 'info' ? (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => setTab('fill')}
          onSyncImported={() => {
            setProfiles(loadProfiles());
            const nextId = getActiveProfileId();
            setActiveProfileIdState(nextId);
            setVault(loadVault(nextId));
          }}
          onNotifyMemory={pushMemoryToast}
        />
      ) : (
        <div className="ext-fill-body">
          {/* Ultra-Compact 1-Row Active Tab Strip */}
          <div className="ext-tab-strip">
            <div
              className="ext-tab-pill"
              title={`${pageTitle}${activeTabId ? ` (Tab #${activeTabId})` : ''}`}
            >
              <span className="ext-tab-dot" />
              <span className="ext-tab-domain">{hostDomain || pageTitle}</span>
              {totalCount > 0 && (
                <span className="ext-tab-progress">
                  {filledCount}/{totalCount}
                </span>
              )}
            </div>
            <button
              type="button"
              className="ext-mini-rescan"
              title="Rescan active tab"
              aria-label="Rescan active tab"
              onClick={() => void scanActivePage()}
            >
              <RefreshCw size={13} />
            </button>
          </div>

          {/* Primary Hero CTA: ⚡ Laser Fill */}
          <button
            type="button"
            className={`ext-hero-laser-btn ${totalCount > 0 && filledCount >= totalCount ? 'is-complete' : ''}`}
            disabled={isScanning || totalCount === 0}
            onClick={() => void handleAutoFillNow()}
          >
            <Zap size={16} />
            <span>
              {isScanning
                ? 'Laser Filling Form…'
                : totalCount === 0
                  ? 'Scan a Form to Laser Fill'
                  : filledCount === 0
                    ? `Laser Fill Form (${totalCount} boxes)`
                    : filledCount < totalCount
                      ? `Laser Fill Remaining (${totalCount - filledCount} left)`
                      : `All ${totalCount} Filled • Re-run Laser Fill`}
            </span>
            {!isScanning && totalCount > 0 && <ArrowRight size={15} />}
          </button>

          {/* Duplicate Link / Previous Session Awareness Strip */}
          {(duplicateTabs.length > 0 || (savedForUrlCount > 0 && filledCount === 0)) && (
            <div className="ext-dup-banner">
              <div className="ext-dup-row">
                <AlertTriangle size={13} color="#b45309" style={{ flexShrink: 0 }} />
                <span>
                  {duplicateTabs.length > 0
                    ? `Duplicate link open (${duplicateTabs.length + 1} tabs on this form)`
                    : `You filled ${savedForUrlCount} boxes on this link before`}
                </span>
              </div>
              <div className="ext-dup-actions">
                {savedForUrlCount > 0 && filledCount === 0 && (
                  <button
                    type="button"
                    className="ext-dup-btn primary"
                    onClick={() => void handleRestoreUrlSession()}
                  >
                    Restore {savedForUrlCount}
                  </button>
                )}
                {duplicateTabs.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="ext-dup-btn"
                      onClick={() => void handleSwitchToDuplicate(duplicateTabs[0])}
                    >
                      <ExternalLink size={11} />
                      <span>Switch</span>
                    </button>
                    <button
                      type="button"
                      className="ext-dup-btn danger"
                      onClick={() => void handleCloseDuplicates()}
                    >
                      Close dup
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="ext-status-bar">
              <span>{statusMsg}</span>
              <button
                type="button"
                className="ext-status-close"
                aria-label="Dismiss status"
                onClick={() => setStatusMsg(null)}
              >
                <X size={11} />
              </button>
            </div>
          )}

          {/* Unified FormFilla Card (Pinned Question + Persistent Compact Chips + Scrollable Chat + Pinned Bottom Dock) */}
          <div className="question-story-card ext-story-card">
            {!currentField ? (
              <div style={{ textAlign: 'center', padding: '24px 12px', color: '#64748b' }}>
                <FormFillaMascot size={50} mood="idle" />
                <p
                  style={{
                    fontWeight: 700,
                    color: '#0f172a',
                    margin: '8px 0 4px',
                    fontSize: '0.86rem',
                  }}
                >
                  No form boxes found yet
                </p>
                <p style={{ fontSize: '0.76rem', margin: 0 }}>
                  Open any scholarship, checkout, or registration form and tap Rescan.
                </p>
              </div>
            ) : (
              <>
                <div className="pinned-question-zone">
                  <div className="question-speech-box ext-question-box">
                    <div className="question-speech-title">
                      <FormFillaMascot size={22} mood={isAskingAi ? 'thinking' : 'idle'} />
                      <span className="q-num-circle">#{activeIdx + 1}</span>
                      <span className="q-label-text">{currentField.label}</span>
                      {currentStatusClass !== 'empty' && (
                        <span
                          className={`mirrored-status-tag ${currentStatusClass}`}
                          style={{ marginLeft: 'auto' }}
                        >
                          {currentStatusClass === 'vault' ? 'Filled ✓' : 'AI'}
                        </span>
                      )}
                    </div>
                    {guidance && <div className="ext-guidance-line">{guidance.explanation}</div>}
                    <div className="mirrored-field-box">{renderMirroredControl()}</div>

                    {currentField.type !== 'submit' && (
                      <label className="ext-remember-row">
                        <input
                          type="checkbox"
                          checked={rememberDetail}
                          onChange={(e) => setRememberDetail(e.target.checked)}
                        />
                        <span>Remember this detail</span>
                      </label>
                    )}
                  </div>
                </div>

                {/* Persistent Compact Action Chips + Viewable Vault Key Suggestion Chips (NEVER disappear!) */}
                {currentField.type !== 'submit' && (
                  <div className="compact-chip-bar">
                    <div className="compact-chip-row">
                      <button
                        type="button"
                        className="compact-chip primary"
                        disabled={isAskingAi}
                        onClick={() => void sendFieldChat('Suggest the best answer for this box')}
                      >
                        <Sparkles size={11} />
                        <span>AI suggest</span>
                      </button>
                      <button
                        type="button"
                        className="compact-chip"
                        disabled={isAskingAi}
                        onClick={() =>
                          void sendFieldChat('Explain what this box is asking for simply')
                        }
                      >
                        <span>Explain</span>
                      </button>
                      <button
                        type="button"
                        className="compact-chip ask"
                        onClick={() => {
                          setAskPulse(true);
                          askInputRef.current?.focus();
                          window.setTimeout(() => setAskPulse(false), 700);
                        }}
                      >
                        <Send size={10} />
                        <span>Ask AI</span>
                      </button>
                    </div>

                    <VaultSuggestionStrip
                      suggestions={vaultChips}
                      onPickValue={(entry) => void commitValueToActive(entry.value, false, false)}
                      onDeleteFromMemory={handleDeleteVaultChip}
                    />
                  </div>
                )}

                {/* Internally Scrollable Per-Field AI Mini-Chat (NEVER pushes down bottom dock!) */}
                <div className="field-chat-thread ext-chat-scroll">
                  {activeFieldMessages.map((m) => (
                    <div key={m.id} className={`field-chat-msg ${m.role}`}>
                      <div className="field-chat-bubble">
                        {m.role === 'assistant' ? (
                          <MarkdownMessage content={m.text} streamKey={m.id} />
                        ) : (
                          <span>{m.text}</span>
                        )}
                      </div>
                    </div>
                  ))}
                  {isAskingAi && (
                    <div className="field-chat-msg assistant">
                      <div className="field-chat-bubble thinking">FormFilla is thinking…</div>
                    </div>
                  )}
                  <div ref={fieldChatEndRef} />
                </div>

                {/* Compact Nav Row: ← Back + Show + Next / Skip → */}
                <div className="ext-nav-row">
                  <button
                    type="button"
                    className="ic-secondary-btn ext-nav-btn"
                    onClick={() => selectField(activeIdx - 1)}
                  >
                    <ArrowLeft size={13} />
                    <span>Back</span>
                  </button>
                  <button
                    type="button"
                    className="ic-secondary-btn ext-nav-btn"
                    title="Scroll & spotlight this box on the webpage"
                    onClick={() => selectField(activeIdx)}
                  >
                    <Eye size={13} />
                    <span>Show</span>
                  </button>
                  <button
                    type="button"
                    className="laser-fill-primary-btn ext-nav-next"
                    onClick={() => void handleConfirmAndNext()}
                  >
                    <span>Next / Skip</span>
                    <ArrowRight size={13} />
                  </button>
                </div>

                {/* Pinned Bottom Dock: #1..#N Strip (with All / Left filter) + Ask AI Bar */}
                <div className="formfilla-bottom-dock">
                  <div className="number-strip-bar bottom-strip">
                    <div className="strip-filter-toggle" role="tablist" aria-label="Filter boxes">
                      <button
                        type="button"
                        className={`strip-filter-btn ${stripFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setStripFilter('all')}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        className={`strip-filter-btn ${emptyCount > 0 ? 'has-left' : ''} ${stripFilter === 'empty' ? 'active' : ''}`}
                        onClick={() => setStripFilter('empty')}
                      >
                        Left ({emptyCount})
                      </button>
                    </div>
                    <button
                      type="button"
                      className="num-nav-btn"
                      aria-label="Previous box"
                      onClick={() => selectField(activeIdx - 1)}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <div ref={bubbleStripRef} className="h-scroll-strip" style={{ flex: 1 }}>
                      {allFields.map((f, idx) => {
                        const m = mappingBySelector.get(f.selector);
                        const isSubmit = f.type === 'submit';
                        if (stripFilter === 'empty' && (Boolean(m) || isSubmit) && idx !== activeIdx) {
                          return null;
                        }
                        const cls =
                          idx === activeIdx
                            ? 'active'
                            : isSubmit
                              ? 'vault'
                              : !m
                                ? ''
                                : m.is_ai_generated
                                  ? 'ai'
                                  : 'vault';
                        return (
                          <button
                            key={f.selector}
                            ref={(el) => {
                              bubbleBtnRefs.current[idx] = el;
                            }}
                            type="button"
                            className={`number-bubble-pill ${cls}`}
                            onClick={() => selectField(idx)}
                          >
                            <span>{isSubmit ? `#${idx + 1} Submit` : `#${idx + 1}`}</span>
                            {!isSubmit && m ? <Check size={11} /> : null}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      className="num-nav-btn"
                      aria-label="Next box"
                      onClick={() => selectField(findNextEmptyIdx(activeIdx))}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  <form
                    className={`ask-formfilla-bar embedded ${isAskingAi ? 'is-thinking-aura' : ''} ${askPulse ? 'is-focus-pulse' : ''}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendFieldChat(askText);
                    }}
                  >
                    <span className="ask-formfilla-badge">
                      <Sparkles size={11} />
                      <span>Ask AI</span>
                    </span>
                    <input
                      ref={askInputRef}
                      type="text"
                      value={askText}
                      disabled={isAskingAi}
                      onChange={(e) => setAskText(e.target.value)}
                      placeholder={
                        isAskingAi ? 'Thinking…' : `Ask AI about #${activeIdx + 1}…`
                      }
                    />
                    <button
                      type="submit"
                      className="composer-send-btn ask-send-btn"
                      disabled={!askText.trim() || isAskingAi}
                      aria-label="Ask AI"
                    >
                      <Send size={14} />
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      <MemoryToast
        toast={memoryToast}
        onDismiss={() => setMemoryToast(null)}
        onUndo={(entry) => {
          setVault(upsertVaultEntry(entry));
          pushMemoryToast('saved', `Restored "${entry.label}" to My Info`);
        }}
      />
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SidePanelApp />
  </React.StrictMode>
);
