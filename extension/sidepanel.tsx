import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Menu,
  MessageCircle,
  Plus,
  RefreshCw,
  Share2,
  SquarePen,
  Timer,
  Trash2,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { ChatHome, type ActiveSubjectCard } from '../src/components/ChatHome';
import { FormFillaMascot, OwlIcon } from '../src/components/FormFillaMascot';
import { MarkdownMessage } from '../src/components/MarkdownMessage';
import { MemoryToast, type MemoryToastData } from '../src/components/MemoryToast';
import { MyInfoView } from '../src/components/MyInfoView';
import { SpotlightTutorial, type SpotlightStep } from '../src/components/SpotlightTutorial';
import { VaultSuggestionStrip } from '../src/components/VaultSuggestionStrip';
import { useChatController } from '../src/hooks/useChatController';
import { useProjectedProgress } from '../src/hooks/useProjectedProgress';
import {
  chatWithFormFillaField,
  looksLikeWholeFormInstruction,
  runLayer2CoPilot,
  runWholeFormInstruction,
  type WholeFormPlanItem,
} from '../src/services/aiCopilot';
import {
  formatValueForField,
  getRelevantVaultSuggestions,
  resolveOptionValue,
  shouldRememberFieldByDefault,
} from '../src/services/fieldHelpers';
import { copyScholarshipGroupShare } from '../src/services/groupShare';
import { runLayer1Matcher } from '../src/services/layer1Matcher';
import { getThreadCardsSorted } from '../src/services/threads';
import { hydrateFieldMappings, hydrateTokenString } from '../src/services/tokenizer';
import {
  createProfile,
  DEFAULT_PROFILE_ID,
  deleteProfile,
  deleteVaultEntry,
  getActiveProfileId,
  getEffectiveApiKey,
  hasCompletedSpotlightTutorial,
  hasUserCustomizedVault,
  loadProfiles,
  loadSettings,
  loadVault,
  markSpotlightTutorialDone,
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
  planItems?: WholeFormPlanItem[];
  planStatus?: 'pending' | 'applied' | 'dismissed';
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
  const [tab, setTab] = useState<'fill' | 'chat' | 'info'>('fill');
  const [prevTabBeforeInfo, setPrevTabBeforeInfo] = useState<'fill' | 'chat'>('fill');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [visualViewportHeight, setVisualViewportHeight] = useState<number | null>(null);
  const [profiles, setProfiles] = useState<VaultProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileIdState] = useState<string>(() => getActiveProfileId());
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [spotlightActive, setSpotlightActive] = useState<boolean>(
    () => !hasCompletedSpotlightTutorial()
  );
  const [spotlightStep, setSpotlightStep] = useState<number>(0);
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
  const [fieldChats, setFieldChats] = useState<Record<string, FieldChatMsg[]>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [memoryToast, setMemoryToast] = useState<MemoryToastData | null>(null);
  const [stripFilter, setStripFilter] = useState<'all' | 'empty'>('all');
  const [jumperOpen, setJumperOpen] = useState(false);
  const [newPageNotice, setNewPageNotice] = useState<{ count: number } | null>(null);
  const [linkedTabId, setLinkedTabId] = useState<number | null>(() => {
    const raw = new URLSearchParams(window.location.search).get('targetTabId');
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  });
  const linkedTabIdRef = useRef<number | null>(linkedTabId);
  linkedTabIdRef.current = linkedTabId;
  const isMobileTabMode = linkedTabId !== null;
  const hasSmartLandedRef = useRef(false);
  const pendingAutoFillTabIdRef = useRef<number | null>(null);
  const handleAutoFillNowRef = useRef<() => Promise<void>>(async () => {});

  const scanProgress = useProjectedProgress(
    isScanning,
    ['Scanning form boxes & descriptions…', 'Matching your saved profile…', 'Launching purple laser…'],
    2600
  );
  const aiProgress = useProjectedProgress(
    isAskingAi,
    ['Reading question & written rules…', 'Checking your saved details…', 'RapidFill Owl drafting answer…'],
    2900
  );

  // Keep side panel docked cleanly above soft keyboards (e.g. Edge Mobile Android)
  useEffect(() => {
    const syncVv = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const shrunk = window.innerHeight - vv.height > 120;
      setVisualViewportHeight(shrunk ? Math.round(vv.height) : null);
    };
    syncVv();
    window.visualViewport?.addEventListener('resize', syncVv);
    window.addEventListener('resize', syncVv);
    return () => {
      window.visualViewport?.removeEventListener('resize', syncVv);
      window.removeEventListener('resize', syncVv);
    };
  }, []);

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
  const activeFrameIdRef = useRef<number>(0);
  const pageUrlRef = useRef(pageUrl);
  pageUrlRef.current = pageUrl;

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ??
    profiles[0] ?? { id: DEFAULT_PROFILE_ID, name: 'Demo', createdAt: 0 };

  // Auto-advance spotlight when the user opens the real profile dropdown on Step 0
  useEffect(() => {
    if (spotlightActive && spotlightStep === 0 && profileMenuOpen) {
      setSpotlightStep(1);
    }
  }, [spotlightActive, spotlightStep, profileMenuOpen]);

  const finishSpotlight = () => {
    markSpotlightTutorialDone();
    setSpotlightActive(false);
    setSpotlightStep(0);
  };

  const spotlightSteps: SpotlightStep[] = [
    {
      id: 'profile-pill',
      targetSelector: '.profile-pill-btn',
      title: 'Choose your profile first',
      body: 'You start in Demo mode (sample details). Tap Demo above to test right away or create your own profile.',
      ctaLabel: 'Open profiles →',
      shape: 'pill',
      onCtaClick: () => {
        setProfileMenuOpen(true);
        setSpotlightStep(1);
      },
    },
    {
      id: 'profile-dropdown',
      targetSelector: '.profile-dropdown',
      title: 'Stay in Demo or add yours',
      body: 'Pick Demo to test with sample data, or type your name below and tap + to create your personal profile.',
      ctaLabel: 'Keep Demo →',
      shape: 'rect',
      padding: 6,
      onCtaClick: () => {
        setProfileMenuOpen(false);
        setSpotlightStep(2);
      },
    },
    tab === 'fill'
      ? {
          id: 'laser-fill-cta',
          targetSelector: '.ext-hero-laser-btn',
          title: 'Tap Laser Fill anytime',
          body: 'Watch the purple laser glide through every box on this page — it fills fast and never auto-submits.',
          ctaLabel: 'Start using RapidFill →',
          shape: 'rect',
        }
      : {
          id: 'composer-bar',
          targetSelector: '.composer-bar',
          title: 'Paste any link or tell Owl about you',
          body: 'Paste a scholarship/job link, drop a screenshot, or chat your details naturally — RapidFill never submits without you.',
          ctaLabel: 'Start using RapidFill →',
          shape: 'rect',
        },
  ];

  const getActiveTab = async (): Promise<chrome.tabs.Tab | null> => {
    if (!HAS_CHROME_TABS) return null;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const current = tabs[0] ?? null;
    const isSelfExtPage = Boolean(current?.url?.startsWith(chrome.runtime.getURL('')));
    // In Edge Mobile standalone tab fallback (?targetTabId=<id>), target the linked scholarship tab instead of ourselves!
    if ((isSelfExtPage || !current) && linkedTabIdRef.current) {
      try {
        const linked = await chrome.tabs.get(linkedTabIdRef.current);
        if (linked?.id) return linked;
      } catch {
        setLinkedTabId(null);
      }
    }
    return current;
  };

  const handleReturnToLinkedTab = async () => {
    const targetId = linkedTabIdRef.current ?? activeTabIdRef.current;
    if (!targetId) return;
    if (!HAS_CHROME_TABS) {
      setStatusMsg(`Returning to Form Tab #${targetId}…`);
      return;
    }
    try {
      const targetTab = await chrome.tabs.get(targetId);
      if (targetTab?.windowId) {
        await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
      await chrome.tabs.update(targetId, { active: true });
    } catch {
      setStatusMsg('That form tab was closed — open a link from Chat to start again.');
    }
  };

  const getActiveTabId = async (): Promise<number | null> => {
    const t = await getActiveTab();
    return t?.id ?? null;
  };

  // Inspect all frames (including embedded Jotform / Typeform / HubSpot / Greenhouse iframes)
  // and return the frameId with the strongest visible form signal.
  const pickBestFormFrameId = useCallback(async (tabId: number): Promise<number> => {
    if (!HAS_CHROME_TABS || typeof chrome.scripting?.executeScript !== 'function') return 0;
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => {
          const w = window.innerWidth || 0;
          const h = window.innerHeight || 0;
          if (w < 160 || h < 100) return { score: 0, isTop: window === window.top };
          const controls = Array.from(
            document.querySelectorAll<HTMLElement>(
              'input:not([type="hidden"]), textarea, select, [role="radiogroup"], [role="listbox"], [role="checkbox"]'
            )
          );
          let visibleInputs = 0;
          let visibleInForm = 0;
          for (const el of controls) {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) continue;
            const style = window.getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            visibleInputs += 1;
            if (el.closest('form')) visibleInForm += 1;
          }
          const hasSubmit = Boolean(
            document.querySelector(
              'button[type="submit"], input[type="submit"], [role="button"][aria-label*="Submit" i]'
            )
          );
          const isTop = window === window.top;
          const score =
            visibleInForm * 4 +
            visibleInputs * 2 +
            (hasSubmit && visibleInputs > 0 ? 6 : 0) +
            (!isTop && visibleInForm >= 3 ? 8 : 0);
          return { score, isTop, visibleInputs, visibleInForm };
        },
      });

      let bestFrameId = 0;
      let bestScore = -1;
      for (const item of results) {
        const score = Number(item.result?.score ?? 0);
        if (score > bestScore) {
          bestScore = score;
          bestFrameId = item.frameId;
        }
      }
      return bestFrameId;
    } catch {
      return 0;
    }
  }, []);

  // Auto-injects content.js into the winning frame (top page OR embedded form iframe!)
  const sendToTab = useCallback(
    async (tabId: number, payload: unknown, frameIdOverride?: number): Promise<any> => {
      if (!HAS_CHROME_TABS) return { ok: true };
      const frameId = frameIdOverride ?? activeFrameIdRef.current ?? 0;
      try {
        return await chrome.tabs.sendMessage(tabId, payload, { frameId });
      } catch {
        try {
          await chrome.scripting.executeScript({
            target: { tabId, frameIds: [frameId] },
            files: ['content.js'],
          });
          await new Promise((r) => window.setTimeout(r, 140));
          return await chrome.tabs.sendMessage(tabId, payload, { frameId });
        } catch {
          return null;
        }
      }
    },
    []
  );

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
        if (!hasSmartLandedRef.current) {
          hasSmartLandedRef.current = true;
          setTab('chat');
        }
        return;
      }

      const bestFrameId = await pickBestFormFrameId(activeTab.id);
      activeFrameIdRef.current = bestFrameId;

      const res = await sendToTab(activeTab.id, { type: 'SCRAPE_FORM' }, bestFrameId);
      if (res?.ok) {
        const scraped: ScrapedField[] = res.fields || [];
        const finalUrl = activeTab.url || res.url || '';
        setPageTitle(res.title || activeTab.title || 'Current Form');
        setPageUrl(finalUrl);
        setAllFields(scraped);
        setActiveIdx(0);
        setRememberDetail(shouldRememberFieldByDefault(scraped[0]));
        setStatusMsg(null);

        const fillableLen = scraped.filter((f) => f.type !== 'submit').length;
        if (!hasSmartLandedRef.current) {
          hasSmartLandedRef.current = true;
          if (fillableLen < 2) {
            setTab('chat');
          }
        }

        if (pendingAutoFillTabIdRef.current === activeTab.id && fillableLen > 0) {
          pendingAutoFillTabIdRef.current = null;
          window.setTimeout(() => {
            void handleAutoFillNowRef.current();
          }, 260);
        }

        void checkDuplicateTabs(activeTab.id, finalUrl);
        const prevSaved = loadUrlSessionMappings(normalizeFormUrl(finalUrl));
        const scrapedSelectors = new Set(scraped.map((f) => f.selector));
        const matchingSaved = prevSaved.filter((m) => scrapedSelectors.has(m.selector));
        setSavedForUrlCount(matchingSaved.length);
      } else {
        setAllFields([]);
        setStatusMsg('Refresh this tab once (F5) so RapidFill can attach.');
        if (!hasSmartLandedRef.current) {
          hasSmartLandedRef.current = true;
          setTab('chat');
        }
      }
    } catch {
      setStatusMsg('Open a normal web page (or refresh it) to start filling.');
    }
  }, [pickBestFormFrameId, sendToTab, checkDuplicateTabs]);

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

    // Two-way Page -> Extension live focus, value & multi-page wizard sync!
    const handleRuntimeMessage = (
      msg: { type?: string; selector?: string; value?: string; fieldCount?: number },
      sender: chrome.runtime.MessageSender
    ) => {
      if (activeTabIdRef.current && sender.tab?.id && sender.tab.id !== activeTabIdRef.current) {
        return;
      }

      if (msg?.type === 'PAGE_FORM_CHANGED' && typeof msg.fieldCount === 'number' && msg.fieldCount > 0) {
        setAppliedMappings([]);
        setFieldChats({});
        setActiveIdx(0);
        setNewPageNotice({ count: msg.fieldCount });
        void scanActivePage();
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
    if (spotlightActive && spotlightStep <= 1) {
      setSpotlightStep(2);
    }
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
    if (spotlightActive && spotlightStep <= 1) {
      setSpotlightStep(2);
    }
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

  const applyWholeFormPlan = async (
    fieldSelector: string,
    msgId: string,
    items: WholeFormPlanItem[]
  ) => {
    const valid = items.filter((it) => it.value.trim().length > 0);
    if (valid.length === 0) return;

    const hydrated: HydratedFieldMapping[] = valid.map((it) => {
      const hydratedVal = hydrateTokenString(it.value, vault).value;
      return {
        selector: it.selector,
        value: it.value,
        tokenizedValue: it.value,
        hydratedValue: hydratedVal,
        confidence: 0.95,
        is_ai_generated: it.is_ai_generated,
        source: it.is_ai_generated ? 'layer2_ai' : 'layer1_vault',
        label: it.label,
      };
    });

    setIsScanning(true);
    try {
      let confirmed = hydrated;
      if (HAS_CHROME_TABS) {
        const tabId = await getActiveTabId();
        if (tabId) {
          const res = await sendToTab(tabId, { type: 'APPLY_MAPPINGS', mappings: hydrated });
          if (res?.ok && Array.isArray(res.appliedSelectors)) {
            const okSet = new Set<string>(res.appliedSelectors);
            confirmed = hydrated.filter((m) => okSet.has(m.selector));
          }
        }
      }
      setAppliedMappings((prev) => {
        const bySel = new Map(prev.map((m) => [m.selector, m]));
        for (const m of confirmed) bySel.set(m.selector, m);
        return Array.from(bySel.values());
      });
      setFieldChats((prev) => ({
        ...prev,
        [fieldSelector]: (prev[fieldSelector] ?? []).map((m) =>
          m.id === msgId ? { ...m, planItems: items, planStatus: 'applied' } : m
        ),
      }));
      setStatusMsg(`⚡ Purple Laser filled ${confirmed.length} box${confirmed.length === 1 ? '' : 'es'} from your confirmed plan!`);
    } finally {
      setIsScanning(false);
    }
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
      // Whole-form AI instruction ("fill everything you can find about X podcast", "fill all boxes...")
      if (looksLikeWholeFormInstruction(q) && allFields.filter((f) => f.type !== 'submit').length > 1) {
        const plan = await runWholeFormInstruction(allFields, q, vault, settings, pageTitle);
        const aiMsg: FieldChatMsg = {
          id: `${Date.now()}-plan`,
          role: 'assistant',
          text: plan.summary,
          planItems: plan.items.length > 0 ? plan.items : undefined,
          planStatus: plan.items.length > 0 ? 'pending' : undefined,
        };
        setFieldChats((prev) => ({
          ...prev,
          [field.selector]: [...(prev[field.selector] ?? []), aiMsg],
        }));
        return;
      }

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

  handleAutoFillNowRef.current = handleAutoFillNow;

  const openFormCardInRealTab = useCallback(
    async (card: ActiveSubjectCard, autoFill: boolean) => {
      const targetUrl =
        card.url ||
        (card.domain.includes('innovators.org')
          ? 'https://rapidfill.pages.dev/demo-scholarship.html'
          : `https://${card.domain}`);

      setTab('fill');
      setDrawerOpen(false);
      setJumperOpen(false);

      if (!HAS_CHROME_TABS) {
        setStatusMsg(
          autoFill
            ? `Launching Laser Fill for ${card.domain}…`
            : `Opened ${card.domain} in active tab.`
        );
        if (autoFill) {
          window.setTimeout(() => void handleAutoFillNowRef.current(), 180);
        }
        return;
      }

      try {
        const targetNorm = normalizeFormUrl(targetUrl);
        const openTabs = await chrome.tabs.query({});
        const existing = openTabs.find(
          (t) => t.id !== undefined && t.url && normalizeFormUrl(t.url) === targetNorm
        );

        if (existing?.id) {
          if (linkedTabIdRef.current !== null) {
            setLinkedTabId(existing.id);
          }
          if (existing.windowId) {
            await chrome.windows.update(existing.windowId, { focused: true });
          }
          await chrome.tabs.update(existing.id, { active: true });
          if (autoFill) {
            pendingAutoFillTabIdRef.current = existing.id;
          }
          window.setTimeout(() => void scanActivePage(), 220);
          return;
        }

        const created = await chrome.tabs.create({ url: targetUrl });
        if (created?.id) {
          if (linkedTabIdRef.current !== null) {
            setLinkedTabId(created.id);
          }
          if (autoFill) {
            pendingAutoFillTabIdRef.current = created.id;
          }
        }
        setStatusMsg(`Opening ${card.domain} in a real browser tab…`);
      } catch {
        setStatusMsg(`Could not open ${card.domain} — check browser tab permissions.`);
      }
    },
    [scanActivePage]
  );

  const chat = useChatController({
    vault,
    setVault,
    settings,
    activeProfileName: activeProfile.name,
    pushMemoryToast,
    onOpenFormCard: (card, autoFill) => {
      void openFormCardInRealTab(card, autoFill);
    },
    onOpenMyInfo: () => {
      setPrevTabBeforeInfo('chat');
      setTab('info');
    },
    onBeforePrepSprint: () => {
      setDrawerOpen(false);
      setTab('chat');
    },
  });

  const handleOpenChatFromForm = () => {
    setJumperOpen(false);
    if (pageUrl && totalCount > 0) {
      chat.syncExternalFormCard(
        {
          title: pageTitle || hostDomain || 'Current Form',
          domain: hostDomain || pageTitle,
          url: pageUrl,
          filledCount,
          totalCount,
        },
        true
      );
    }
    setTab('chat');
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
      style={{
        maxWidth: '100%',
        boxShadow: 'none',
        height: visualViewportHeight ? `${visualViewportHeight}px` : '100vh',
        maxHeight: visualViewportHeight ? `${visualViewportHeight}px` : '100vh',
      }}
    >
      <header className="top-bar ext-top-bar">
        <div className="top-bar-center">
          {tab === 'info' ? (
            <button
              type="button"
              className="browser-back-btn"
              onClick={() => setTab(prevTabBeforeInfo)}
              style={{ padding: '4px 9px', fontSize: '0.78rem' }}
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>
          ) : tab === 'chat' ? (
            <button
              type="button"
              className="mini-icon-btn"
              aria-label="Open chat menu"
              title="Your Chats & Tools"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={19} />
            </button>
          ) : (
            <button
              type="button"
              className="browser-back-btn ext-back-to-chat-btn"
              aria-label="Back to RapidFill Chat"
              title="Open RapidFill Chat (paste links or screenshots)"
              onClick={handleOpenChatFromForm}
            >
              <ArrowLeft size={15} />
              <span>Chat</span>
            </button>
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
          {tab === 'chat' ? (
            <>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="New chat"
                title="New chat"
                onClick={() => {
                  chat.handleCreateNewChat();
                  setDrawerOpen(false);
                }}
              >
                <SquarePen size={16} />
              </button>
              <button
                type="button"
                className="private-pill ext-form-switch-pill"
                onClick={() => setTab('fill')}
              >
                <FileText size={12} />
                <span>Form →</span>
              </button>
            </>
          ) : (
            <>
              {pageUrl && tab === 'fill' && (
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
                onClick={() => {
                  if (tab === 'info') {
                    setTab(prevTabBeforeInfo);
                  } else {
                    setPrevTabBeforeInfo(tab);
                    setTab('info');
                  }
                }}
              >
                <UserRound size={12} />
                <span>{tab === 'info' ? (prevTabBeforeInfo === 'chat' ? 'Chat' : 'Form') : 'My Info'}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {tab === 'info' ? (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => {
            setTab('chat');
            chat.pushMessageToThread(chat.activeThread.id, {
              role: 'assistant',
              text: 'Just tell me what to save! For example: "My student ID is 84920" or "My GPA is 4.2".',
            });
          }}
          onSyncImported={() => {
            setProfiles(loadProfiles());
            const nextId = getActiveProfileId();
            setActiveProfileIdState(nextId);
            setVault(loadVault(nextId));
          }}
          onNotifyMemory={pushMemoryToast}
        />
      ) : tab === 'chat' ? (
        <ChatHome
          messages={chat.activeThread.messages}
          activeCard={chat.activeThread.activeCard}
          activeCards={getThreadCardsSorted(chat.activeThread)}
          openTabUrl={pageUrl}
          draft={chat.activeThread.draft}
          isThinking={chat.isThinking}
          pendingSecureLabels={(chat.activeThread.pendingMissingFields ?? [])
            .filter((f) => f.isSecure)
            .map((f) => f.label)}
          pendingNormalFields={(chat.activeThread.pendingMissingFields ?? [])
            .filter((f) => !f.isSecure)
            .map((f) => ({ selector: f.selector, label: f.label }))}
          onDraftChange={(value) =>
            chat.updateThread(chat.activeThread.id, (t) => ({ ...t, draft: value }))
          }
          onSendMessage={(text) => void chat.handleSendMessage(text)}
          onSubmitSecureEntries={chat.handleSubmitSecureEntries}
          onSubmitStructuredEntries={chat.handleSubmitStructuredEntries}
          onOpenSubjectCard={chat.handleOpenSubjectCard}
          onUploadScreenshot={(file) => void chat.handleUploadScreenshot(file)}
          onApproveAction={chat.handleApproveAction}
          onDeclineAction={chat.handleDeclineAction}
          onConfirmInlineCard={chat.handleConfirmInlineCard}
          onFillHereInChat={chat.handleFillHereInChat}
          onDismissInlineCard={chat.handleDismissInlineCard}
          onPiiIntercept={chat.handlePiiIntercept}
          onPiiAction={chat.handlePiiAction}
          onParseSecureText={chat.handleParseSecureText}
          onStartFillInChat={() => void chat.handleStartFillInChat()}
          hasCustomVault={hasUserCustomizedVault()}
          activeProfileName={activeProfile.name}
          isDefaultProfile={activeProfile.id === DEFAULT_PROFILE_ID}
          onStartPrepSprint={(topic) => void chat.handleStartPrepSprint(topic)}
          onOpenMyInfo={() => {
            setPrevTabBeforeInfo('chat');
            setTab('info');
          }}
        />
      ) : (
        <div className="ext-fill-body">
          {/* Ultra-Compact 1-Row Active Tab Strip + Mobile Fallback Return Pill + #N of M Jumper */}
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
            {isMobileTabMode && (
              <button
                type="button"
                className="ext-return-tab-btn"
                title="Switch back to your open form tab to review & submit"
                onClick={() => void handleReturnToLinkedTab()}
              >
                <ExternalLink size={12} />
                <span>Form Tab</span>
              </button>
            )}
            {allFields.length > 0 && (
              <button
                type="button"
                className={`field-jumper-pill ext-jumper-pill ${jumperOpen ? 'open' : ''}`}
                aria-expanded={jumperOpen}
                onClick={() => setJumperOpen((v) => !v)}
              >
                <span>
                  #{activeIdx + 1} of {allFields.length}
                </span>
                <ChevronDown size={13} />
              </button>
            )}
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

          {jumperOpen && allFields.length > 0 && (
            <>
              <div className="field-jumper-backdrop" onClick={() => setJumperOpen(false)} />
              <div className="field-jumper-popover ext-jumper-popover" role="dialog" aria-label="Jump to form box">
                <div className="field-jumper-head">
                  <div className="strip-filter-toggle" role="tablist" aria-label="Filter boxes">
                    <button
                      type="button"
                      className={`strip-filter-btn ${stripFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setStripFilter('all')}
                    >
                      All ({allFields.length})
                    </button>
                    <button
                      type="button"
                      className={`strip-filter-btn ${emptyCount > 0 ? 'has-left' : ''} ${
                        stripFilter === 'empty' ? 'active' : ''
                      }`}
                      onClick={() => setStripFilter('empty')}
                    >
                      Left ({emptyCount})
                    </button>
                  </div>
                </div>
                <div className="field-jumper-grid">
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
                        type="button"
                        className={`number-bubble-pill ${cls}`}
                        title={f.label}
                        onClick={() => {
                          selectField(idx);
                          setJumperOpen(false);
                        }}
                      >
                        <span>{isSubmit ? `#${idx + 1} Submit` : `#${idx + 1}`}</span>
                        {!isSubmit && m ? <Check size={11} /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Primary Hero CTA: ⚡ Laser Fill (with Enlightened Projected % Progress) */}
          <button
            type="button"
            className={`ext-hero-laser-btn ${totalCount > 0 && filledCount >= totalCount ? 'is-complete' : ''}`}
            disabled={isScanning || totalCount === 0}
            onClick={() => {
              setNewPageNotice(null);
              void handleAutoFillNow();
            }}
          >
            <Zap size={16} />
            <span>
              {isScanning
                ? `${scanProgress.stageText} ${scanProgress.percent}%`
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

          {/* Multi-Page Wizard Auto-Detection Banner (Google Forms Page 2, Workday steps, etc.) */}
          {newPageNotice && (
            <div className="ext-newpage-banner">
              <span>
                ✨ <strong>New page detected</strong> ({newPageNotice.count} boxes ready)
              </span>
              <div className="ext-newpage-actions">
                <button
                  type="button"
                  className="ext-dup-btn primary"
                  onClick={() => {
                    setNewPageNotice(null);
                    void handleAutoFillNow();
                  }}
                >
                  ⚡ Laser Fill
                </button>
                <button
                  type="button"
                  className="ext-status-close"
                  aria-label="Dismiss new page notice"
                  onClick={() => setNewPageNotice(null)}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          )}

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

          {/* Ultra-Simple Big-Text Owl Helper Card (100% Parity with Web App!) */}
          <div className="question-story-card ext-story-card minimal-owl-card">
            {!currentField ? (
              <div className="minimal-empty-state">
                <FormFillaMascot size={54} mood="idle" />
                <p className="minimal-empty-title">No form boxes found yet</p>
                <p className="minimal-empty-sub">
                  Open any scholarship, checkout, or registration form and tap Rescan.
                </p>
              </div>
            ) : (
              <>
                <div className="minimal-owl-scroll-body">
                <div className="minimal-field-core ext-minimal-core">
                  <div className="minimal-field-heading">
                    <span className="minimal-num-badge">#{activeIdx + 1}</span>
                    <h2 className="minimal-field-title">{currentField.label}</h2>
                    {currentStatusClass !== 'empty' && (
                      <span className={`mirrored-status-tag ${currentStatusClass}`}>
                        {currentStatusClass === 'vault' ? 'Filled ✓' : 'AI'}
                      </span>
                    )}
                  </div>

                  <div className="minimal-control-wrap">{renderMirroredControl()}</div>

                  {currentField.type !== 'submit' && (
                    <label className="minimal-remember-check">
                      <input
                        type="checkbox"
                        checked={rememberDetail}
                        onChange={(e) => setRememberDetail(e.target.checked)}
                      />
                      <span>Remember this</span>
                    </label>
                  )}

                  {currentField.type !== 'submit' && (
                    <VaultSuggestionStrip
                      suggestions={vaultChips}
                      onPickValue={(entry) => void commitValueToActive(entry.value, false, false)}
                      onDeleteFromMemory={handleDeleteVaultChip}
                    />
                  )}

                  <div className="minimal-nav-row">
                    <button
                      type="button"
                      className="minimal-nav-back"
                      onClick={() => selectField(activeIdx - 1)}
                    >
                      <ArrowLeft size={15} />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      className="minimal-nav-next"
                      onClick={() => void handleConfirmAndNext()}
                    >
                      <span>{emptyCount > 0 ? 'Next empty' : 'Next'}</span>
                      <ArrowRight size={15} />
                    </button>
                  </div>
                </div>

                {/* Airy Middle Owl AI Reply Thread */}
                <div className="field-chat-thread ext-chat-scroll minimal-owl-thread">
                  {activeFieldMessages.map((m) => (
                    <div key={m.id} className={`field-chat-msg ${m.role}`}>
                      <div className="field-chat-bubble minimal-chat-bubble">
                        {m.role === 'assistant' && (
                          <div className="field-chat-sender">
                            <FormFillaMascot size={20} mood={isAskingAi ? 'thinking' : 'idle'} />
                            <span>RapidFill Owl</span>
                          </div>
                        )}
                        {m.role === 'assistant' ? (
                          <MarkdownMessage content={m.text} streamKey={m.id} />
                        ) : (
                          <span>{m.text}</span>
                        )}

                        {m.planItems && m.planItems.length > 0 && (
                          <div className="whole-form-plan-card">
                            {m.planStatus === 'applied' ? (
                              <div className="whole-form-plan-done">
                                ✓ Confirmed &amp; Laser Filled {m.planItems.length} box
                                {m.planItems.length === 1 ? '' : 'es'}!
                              </div>
                            ) : m.planStatus === 'dismissed' ? (
                              <div className="whole-form-plan-dismissed">Plan skipped — nothing changed.</div>
                            ) : (
                              <>
                                <div className="whole-form-plan-rows">
                                  {m.planItems.map((item, idx) => (
                                    <div key={item.selector} className="whole-form-plan-row">
                                      <span className="whole-form-plan-label">{item.label}</span>
                                      <input
                                        type="text"
                                        value={item.value}
                                        onChange={(e) => {
                                          const nextVal = e.target.value;
                                          setFieldChats((prev) => ({
                                            ...prev,
                                            [currentField.selector]: (
                                              prev[currentField.selector] ?? []
                                            ).map((msg) =>
                                              msg.id === m.id && msg.planItems
                                                ? {
                                                    ...msg,
                                                    planItems: msg.planItems.map((pi, piIdx) =>
                                                      piIdx === idx ? { ...pi, value: nextVal } : pi
                                                    ),
                                                  }
                                                : msg
                                            ),
                                          }));
                                        }}
                                      />
                                    </div>
                                  ))}
                                </div>
                                <div className="whole-form-plan-actions">
                                  <button
                                    type="button"
                                    className="laser-fill-primary-btn whole-form-confirm-btn"
                                    disabled={isScanning}
                                    onClick={() =>
                                      void applyWholeFormPlan(
                                        currentField.selector,
                                        m.id,
                                        m.planItems!
                                      )
                                    }
                                  >
                                    <Zap size={13} />
                                    <span>Confirm &amp; Laser Fill ({m.planItems.length})</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="ic-skip-btn"
                                    onClick={() =>
                                      setFieldChats((prev) => ({
                                        ...prev,
                                        [currentField.selector]: (
                                          prev[currentField.selector] ?? []
                                        ).map((msg) =>
                                          msg.id === m.id ? { ...msg, planStatus: 'dismissed' } : msg
                                        ),
                                      }))
                                    }
                                  >
                                    Dismiss
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {isAskingAi && (
                    <div className="field-chat-msg assistant">
                      <div className="enlightened-progress-pill" role="status" aria-live="polite">
                        <span className="enlightened-spinner" aria-hidden="true" />
                        <div className="enlightened-progress-body">
                          <div className="enlightened-progress-top">
                            <span>{aiProgress.stageText}</span>
                            <strong>{aiProgress.percent}%</strong>
                          </div>
                          <div className="enlightened-progress-track">
                            <div
                              className="enlightened-progress-fill"
                              style={{ width: `${aiProgress.percent}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={fieldChatEndRef} />
                </div>
                </div>

                {/* Pinned Bottom Owl AI Chat Bar with Vibrant Purple Owl Send Button */}
                <div className="formfilla-bottom-dock minimal-owl-dock">
                  <form
                    className={`owl-ai-composer ${isAskingAi ? 'is-thinking-aura' : ''}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendFieldChat(askText);
                    }}
                  >
                    <input
                      ref={askInputRef}
                      type="text"
                      value={askText}
                      disabled={isAskingAi}
                      onChange={(e) => setAskText(e.target.value)}
                      placeholder={
                        isAskingAi
                          ? 'Owl is thinking…'
                          : `Ask RapidFill Owl about #${activeIdx + 1}…`
                      }
                    />
                    <button
                      type="submit"
                      className="owl-purple-send-btn"
                      disabled={!askText.trim() || isAskingAi}
                      aria-label="Ask RapidFill Owl"
                      title="Ask RapidFill Owl"
                    >
                      <OwlIcon size={21} color="#FFFFFF" eyeColor="#6D28D9" />
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel ext-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <span className="brand-title">RapidFill</span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <button
              type="button"
              className="new-chat-btn"
              onClick={() => {
                chat.handleCreateNewChat();
                setTab('chat');
                setDrawerOpen(false);
              }}
            >
              <Plus size={16} />
              <span>New Chat</span>
            </button>

            <div className="drawer-section-label">Your Chats</div>
            <div className="drawer-thread-list">
              {chat.threads.map((thread) => {
                const isSelected = thread.id === chat.activeThread.id && tab === 'chat';
                return (
                  <div
                    key={thread.id}
                    role="button"
                    tabIndex={0}
                    className={`thread-row ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      chat.handleSelectThread(thread.id);
                      setTab('chat');
                      setDrawerOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        chat.handleSelectThread(thread.id);
                        setTab('chat');
                        setDrawerOpen(false);
                      }
                    }}
                  >
                    <MessageCircle size={15} style={{ flexShrink: 0 }} />
                    <div className="thread-row-text">
                      <div className="thread-row-title">{thread.title}</div>
                      {thread.activeCard && (
                        <div className="thread-row-sub">
                          {thread.activeCard.filledCount}/{thread.activeCard.totalCount} filled
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label={`Delete ${thread.title}`}
                      onClick={(e) => chat.handleDeleteThread(thread.id, e)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="drawer-divider" />

            <button
              type="button"
              className="drawer-item"
              onClick={() => {
                setDrawerOpen(false);
                setTab('fill');
              }}
            >
              <FileText size={17} />
              <span>Form Helper (Active Tab)</span>
            </button>

            <button
              type="button"
              className="drawer-item"
              onClick={() => void chat.handleStartPrepSprint()}
            >
              <Timer size={17} />
              <span>Prep Sprint</span>
            </button>

            <button
              type="button"
              className="drawer-item"
              onClick={() => {
                setPrevTabBeforeInfo('chat');
                setTab('info');
                setDrawerOpen(false);
              }}
            >
              <UserRound size={17} />
              <span>My Info &amp; Sync</span>
            </button>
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

      {spotlightActive && (
        <SpotlightTutorial
          steps={spotlightSteps}
          stepIndex={spotlightStep}
          onNext={() => setSpotlightStep((s) => Math.min(s + 1, spotlightSteps.length - 1))}
          onFinish={finishSpotlight}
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
