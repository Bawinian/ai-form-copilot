import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookUser,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  HelpCircle,
  Laptop,
  ListChecks,
  Lock,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  applyBottomClearance,
  applyHydratedMappings,
  clearFieldNumberBadges,
  clearFieldValue,
  clearInputValue,
  detectLoginWall,
  extractPageTitleHint,
  injectFieldValue,
  queryFieldElement,
  scrapeFormFields,
  scrollAndHighlightField,
  scrollAndHighlightSubmitButton,
  syncFieldNumberBadges,
  type FieldBadgeStatus,
  type FocusedFieldActionOptions,
} from '../engine/domBridge';
import { chatWithFormBuddyField, runLayer2CoPilot } from '../services/aiCopilot';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import {
  countWords,
  formatValueForField,
  getFieldGuidance,
  resolveOptionValue,
} from '../services/fieldHelpers';
import { fetchExternalFormHtml } from '../services/formFetcher';
import { runLayer1Matcher } from '../services/layer1Matcher';
import { detectSensitivePii } from '../services/piiGuard';
import type { PersistedFieldChatMessage } from '../services/threads';
import { hydrateFieldMappings, hydrateTokenString } from '../services/tokenizer';
import {
  DEMO_SAMPLE_VAULT,
  type SafeVaultSaveResult,
  type VaultOverwriteConflict,
} from '../services/vault';
import type {
  AppSettings,
  HydratedFieldMapping,
  PracticeFormId,
  ScrapedField,
  VaultEntry,
} from '../types/copilot';
import { DemoPortal } from './DemoPortal';
import { FormBuddyMascot, type MascotMood } from './FormFillaMascot';

export interface WorkspaceFormSnapshot {
  hasAttemptedFill: boolean;
  totalFields: number;
  filledCount: number;
  allFields: ScrapedField[];
  missingFields: ScrapedField[];
}

interface SubjectCardWorkspaceProps {
  isActive?: boolean;
  threadId: string;
  domain: string;
  url?: string;
  practiceFormId?: PracticeFormId;
  isPractice?: boolean;
  initialPane?: 'form' | 'assistant';
  autoFillOnOpen: boolean;
  fullScreen: boolean;
  onFullScreenChange: (next: boolean) => void;
  onSwitchPracticeKind?: (next: PracticeFormId) => void;
  backFromAssistantRef?: React.MutableRefObject<(() => boolean) | null>;
  vault: VaultEntry[];
  settings: AppSettings;
  savedFormValues: Record<string, { value: string; isAi: boolean }>;
  persistedFieldChats: Record<string, PersistedFieldChatMessage[]>;
  onFormValuesChange: (values: Record<string, { value: string; isAi: boolean }>) => void;
  onFieldChatsChange: (chats: Record<string, PersistedFieldChatMessage[]>) => void;
  onSaveToMyInfo: (
    key: string,
    label: string,
    value: string,
    category?: VaultEntry['category']
  ) => SafeVaultSaveResult;
  onResolveVaultConflict: (existingKey: string, datedKey: string, newValue: string) => void;
  onOpenMyInfo: () => void;
  onProgressChange: (filledCount: number, totalCount: number) => void;
  onSnapshotChange: (snapshot: WorkspaceFormSnapshot) => void;
  onLoginWallDetected: (domain: string) => void;
  onBackToChatWithNote: (note: string) => void;
}

function getElementSelector(el: HTMLElement): string | null {
  const idx = el.getAttribute('data-copilot-idx');
  if (idx) return `${el.tagName.toLowerCase()}[data-copilot-idx="${idx}"]`;
  const id = el.getAttribute('id');
  if (id) return `#${CSS.escape(id)}`;
  const name = el.getAttribute('name');
  const tag = el.tagName.toLowerCase();
  if (name) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const val = (el as HTMLInputElement).value;
    if ((type === 'radio' || type === 'checkbox') && val) {
      return `${tag}[name="${CSS.escape(name)}"][value="${CSS.escape(val)}"]`;
    }
    return `${tag}[name="${CSS.escape(name)}"]`;
  }
  return null;
}

function findFieldForElement(el: HTMLElement, fields: ScrapedField[]): ScrapedField | undefined {
  const sel = getElementSelector(el);
  if (sel) {
    const exact = fields.find((f) => f.selector === sel);
    if (exact) return exact;
    const inGroup = fields.find((f) => f.groupChoices?.some((c) => c.selector === sel));
    if (inGroup) return inGroup;
  }
  const name = el.getAttribute('name')?.trim();
  if (name) {
    return fields.find((f) => f.groupName === name);
  }
  const roleGroup = el.closest('[role="radiogroup"]');
  if (roleGroup) {
    const gSel = getElementSelector(roleGroup as HTMLElement);
    if (gSel) return fields.find((f) => f.selector === gSel);
  }
  return undefined;
}

function looksLikeFillNowCommand(text: string): boolean {
  return /\b(fill\s+(my|the|this)?\s*form(\s+right\s+now|\s+now)?|auto[\s-]?fill(\s+now)?)\b/i.test(
    text.trim()
  );
}

export const SubjectCardWorkspace: React.FC<SubjectCardWorkspaceProps> = ({
  isActive = true,
  threadId,
  domain,
  url,
  practiceFormId = 'scholarship',
  isPractice = false,
  initialPane = 'form',
  autoFillOnOpen,
  fullScreen,
  onFullScreenChange,
  onSwitchPracticeKind,
  backFromAssistantRef,
  vault,
  settings,
  savedFormValues,
  persistedFieldChats,
  onFormValuesChange,
  onFieldChatsChange,
  onSaveToMyInfo,
  onResolveVaultConflict,
  onOpenMyInfo,
  onProgressChange,
  onSnapshotChange,
  onLoginWallDetected,
  onBackToChatWithNote,
}) => {
  const isLiveUrl = Boolean(url);
  const formRef = useRef<HTMLFormElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentLiveUrlRef = useRef<string>(url || '');
  const fieldChatEndRef = useRef<HTMLDivElement | null>(null);

  const [activePane, setActivePane] = useState<'form' | 'assistant'>(initialPane);
  const [isDesktopSplit, setIsDesktopSplit] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : false
  );
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [fieldNavDir, setFieldNavDir] = useState<'next' | 'prev'>('next');
  const [proxyHtml, setProxyHtml] = useState<string | null>(null);
  const [isSpaPortal, setIsSpaPortal] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(isLiveUrl);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [isAskingAi, setIsAskingAi] = useState(false);
  const expanded = fullScreen;
  const [pageZoom, setPageZoom] = useState<1 | 0.75 | 0.5>(1);

  // Isolated Practice Profile toggle (NEVER writes to real My Info!)
  const [useSampleProfile, setUseSampleProfile] = useState<boolean>(false);
  const effectiveVault = useMemo(
    () => (isPractice && useSampleProfile ? DEMO_SAMPLE_VAULT : vault),
    [isPractice, useSampleProfile, vault]
  );

  const [hasAttemptedFill, setHasAttemptedFill] = useState(false);
  const [canUndoBatch, setCanUndoBatch] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showJumpSheet, setShowJumpSheet] = useState(false);
  const [showFinalCheck, setShowFinalCheck] = useState(false);
  const [shareStoryNotes, setShareStoryNotes] = useState(true);
  const [fieldPiiBlocked, setFieldPiiBlocked] = useState<string | null>(null);

  const [allFields, setAllFields] = useState<ScrapedField[]>([]);
  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [focusedSelector, setFocusedSelector] = useState<string | null>(null);
  const [fieldChats, setFieldChats] = useState<Record<string, PersistedFieldChatMessage[]>>(
    () => persistedFieldChats ?? {}
  );

  const [askText, setAskText] = useState('');
  const [saveToMyInfo, setSaveToMyInfo] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);

  const switchPane = useCallback((next: 'form' | 'assistant') => {
    setActivePane((prev) => {
      if (prev !== next) hapticSnap();
      return next;
    });
  }, []);

  useEffect(() => {
    setActivePane(initialPane);
  }, [initialPane]);

  useEffect(() => {
    const checkViewport = () => {
      const vv = window.visualViewport;
      const effectiveHeight = vv ? vv.height : window.innerHeight;
      const shrunkByKeyboard = vv ? window.innerHeight - vv.height > 140 : false;
      setIsKeyboardOpen(shrunkByKeyboard || effectiveHeight <= 520);
      setIsDesktopSplit(window.innerWidth >= 900);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.visualViewport?.addEventListener('resize', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.visualViewport?.removeEventListener('resize', checkViewport);
    };
  }, []);

  useEffect(() => {
    if (!backFromAssistantRef) return;
    backFromAssistantRef.current = () => {
      if (showFinalCheck) {
        setShowFinalCheck(false);
        return true;
      }
      if (showJumpSheet) {
        setShowJumpSheet(false);
        return true;
      }
      if (!isDesktopSplit && activePaneRef.current === 'assistant') {
        switchPane('form');
        return true;
      }
      return false;
    };
    return () => {
      backFromAssistantRef.current = null;
    };
  }, [backFromAssistantRef, switchPane, isDesktopSplit, showFinalCheck, showJumpSheet]);

  const isApplyingRef = useRef(false);
  const lastBatchSelectorsRef = useRef<string[]>([]);
  const autoFillConsumedRef = useRef(false);

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onFormValuesChangeRef = useRef(onFormValuesChange);
  onFormValuesChangeRef.current = onFormValuesChange;
  const onFieldChatsChangeRef = useRef(onFieldChatsChange);
  onFieldChatsChangeRef.current = onFieldChatsChange;
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  onSnapshotChangeRef.current = onSnapshotChange;
  const onLoginWallDetectedRef = useRef(onLoginWallDetected);
  onLoginWallDetectedRef.current = onLoginWallDetected;

  const vaultRef = useRef<VaultEntry[]>(effectiveVault);
  vaultRef.current = effectiveVault;
  const allFieldsRef = useRef<ScrapedField[]>([]);
  allFieldsRef.current = allFields;
  const appliedMappingsRef = useRef<HydratedFieldMapping[]>([]);
  appliedMappingsRef.current = appliedMappings;
  const activeIdxRef = useRef<number>(0);
  activeIdxRef.current = activeIdx;
  const focusedSelectorRef = useRef<string | null>(null);
  focusedSelectorRef.current = focusedSelector;
  const activePaneRef = useRef<'form' | 'assistant'>(initialPane);
  activePaneRef.current = activePane;

  const quickFillHandlerRef = useRef<(selector: string) => void>(() => {});
  const clearFieldHandlerRef = useRef<(selector: string) => void>(() => {});
  const openAssistantForSelectorRef = useRef<(selector: string) => void>(() => {});

  const getFormRoot = useCallback((): ParentNode | null => {
    if (isLiveUrl) {
      try {
        return iframeRef.current?.contentDocument?.body ?? null;
      } catch {
        return null;
      }
    }
    return formRef.current;
  }, [isLiveUrl]);

  const refreshBadges = useCallback(
    (
      root: ParentNode,
      fieldsList: ScrapedField[],
      mappingsList: HydratedFieldMapping[],
      selectedSelector: string | null,
      focusedSelOverride?: string | null
    ) => {
      const statusMap = new Map<string, FieldBadgeStatus>();
      for (const f of fieldsList) {
        if (f.isFileUpload) {
          statusMap.set(f.selector, f.currentValue ? 'vault' : 'file');
        }
      }
      for (const m of mappingsList) {
        statusMap.set(m.selector, m.is_ai_generated ? 'ai' : 'vault');
      }

      const targetFocusSel =
        focusedSelOverride !== undefined ? focusedSelOverride : focusedSelectorRef.current;

      let focusedAction: FocusedFieldActionOptions | null = null;
      if (targetFocusSel && (isDesktopSplit || activePaneRef.current === 'form')) {
        const fIdx = fieldsList.findIndex((f) => f.selector === targetFocusSel);
        if (fIdx >= 0) {
          const field = fieldsList[fIdx];
          const isFilled = statusMap.get(field.selector) === 'vault' || statusMap.get(field.selector) === 'ai';
          let quickFillLabel: string | undefined;

          if (!isFilled && !field.isFileUpload) {
            const match = runLayer1Matcher([field], vaultRef.current);
            if (match.matched.length > 0) {
              const hydrated = hydrateFieldMappings(
                match.matched,
                vaultRef.current,
                [field],
                'layer1'
              )[0];
              if (hydrated?.hydratedValue?.trim()) {
                const preview = hydrated.hydratedValue.trim();
                quickFillLabel = `Fill "${preview.length > 14 ? `${preview.slice(0, 13)}…` : preview}"`;
              }
            }
          }

          focusedAction = {
            selector: field.selector,
            fieldNumber: fIdx + 1,
            isFilled,
            quickFillLabel,
            onOpenAssistant: (sel) => openAssistantForSelectorRef.current(sel),
            onQuickFill: quickFillLabel ? (sel) => quickFillHandlerRef.current(sel) : undefined,
            onClear: isFilled && !field.isFileUpload ? (sel) => clearFieldHandlerRef.current(sel) : undefined,
          };
        }
      }

      syncFieldNumberBadges(root, fieldsList, statusMap, selectedSelector, focusedAction);
    },
    [isDesktopSplit]
  );

  const emitSnapshot = useCallback(
    (fieldsList: ScrapedField[], mappingsList: HydratedFieldMapping[], attempted: boolean) => {
      const filledSet = new Set(mappingsList.map((m) => m.selector));
      const missing = fieldsList.filter((f) => !filledSet.has(f.selector));
      onProgressChangeRef.current(mappingsList.length, fieldsList.length);
      onSnapshotChangeRef.current({
        hasAttemptedFill: attempted,
        totalFields: fieldsList.length,
        filledCount: mappingsList.length,
        allFields: fieldsList,
        missingFields: missing,
      });
    },
    []
  );

  const persistTimerRef = useRef<number | null>(null);
  const lastEmittedFormValuesRef = useRef<Record<string, { value: string; isAi: boolean }> | null>(null);
  const lastSyncedVaultRef = useRef<VaultEntry[]>(effectiveVault);

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
    };
  }, []);

  const persistSnapshotFromDom = useCallback((root: ParentNode) => {
    if (isApplyingRef.current) return;
    if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      if (isApplyingRef.current) return;
      const fieldsNow = allFieldsRef.current;
      const snapshot: Record<string, { value: string; isAi: boolean }> = {};
      for (const f of fieldsNow) {
        if (f.isFileUpload) continue;
        const m = appliedMappingsRef.current.find((x) => x.selector === f.selector);
        if (m && m.hydratedValue.trim()) {
          snapshot[f.selector] = { value: m.hydratedValue, isAi: m.is_ai_generated };
        }
      }
      // Also read live DOM for any manual text edits
      const inputs = Array.from(
        root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]), textarea, select'
        )
      );
      for (const el of inputs) {
        const selector = getElementSelector(el);
        if (!selector) continue;
        const isCheckable =
          el.tagName.toUpperCase() === 'INPUT' &&
          ['checkbox', 'radio'].includes((el as HTMLInputElement).type.toLowerCase());
        if (isCheckable) {
          if ((el as HTMLInputElement).checked) {
            snapshot[selector] = { value: el.value || 'true', isAi: el.dataset.copilotStatus === 'ai' };
          }
        } else if (el.value.trim()) {
          snapshot[selector] = {
            value: el.value,
            isAi: el.dataset.copilotStatus === 'ai',
          };
        }
      }
      lastEmittedFormValuesRef.current = snapshot;
      onFormValuesChangeRef.current(snapshot);
    }, 320);
  }, []);

  // Keep badges and focused-input pill in sync when Form pane is visible (always visible on desktop split!)
  useEffect(() => {
    if (!isDesktopSplit && activePane === 'assistant' && focusedSelector !== null) {
      setFocusedSelector(null);
      focusedSelectorRef.current = null;
    }
    if (!isActive || (!isDesktopSplit && activePane !== 'form')) return;

    let rafId = 0;
    const syncNow = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const root = getFormRoot();
        if (!root || allFieldsRef.current.length === 0) return;
        const selectedSelector = allFieldsRef.current[activeIdxRef.current]?.selector ?? null;
        refreshBadges(root, allFieldsRef.current, appliedMappingsRef.current, selectedSelector);
      });
    };
    syncNow();
    const timer = window.setTimeout(syncNow, 260);
    window.addEventListener('resize', syncNow);

    let ro: ResizeObserver | null = null;
    const rootEl = getFormRoot();
    if (rootEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncNow);
      ro.observe(rootEl as Element);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncNow);
      ro?.disconnect();
    };
  }, [
    isActive,
    isDesktopSplit,
    allFields,
    appliedMappings,
    activeIdx,
    focusedSelector,
    effectiveVault,
    expanded,
    activePane,
    getFormRoot,
    refreshBadges,
  ]);

  // Debounced MutationObserver to catch conditional fields dynamically appearing (e.g., First-Gen follow-up!)
  useEffect(() => {
    if (!isActive) return;
    const root = getFormRoot();
    if (!root || typeof MutationObserver === 'undefined') return;

    let debounceTimer: number | null = null;
    const observer = new MutationObserver(() => {
      if (isApplyingRef.current) return;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        const currentRoot = getFormRoot();
        if (!currentRoot) return;
        const prevSelectors = new Set(allFieldsRef.current.map((f) => f.selector));
        const nextScraped = scrapeFormFields(currentRoot);
        const added = nextScraped.filter((f) => !prevSelectors.has(f.selector));
        const removed = allFieldsRef.current.filter(
          (f) => !nextScraped.some((n) => n.selector === f.selector)
        );
        if (added.length > 0 || removed.length > 0) {
          const validSelectors = new Set(nextScraped.map((f) => f.selector));
          const prunedMappings = appliedMappingsRef.current.filter((m) =>
            validSelectors.has(m.selector)
          );
          setAllFields(nextScraped);
          allFieldsRef.current = nextScraped;
          setAppliedMappings(prunedMappings);
          appliedMappingsRef.current = prunedMappings;
          emitSnapshot(nextScraped, prunedMappings, hasAttemptedFill || prunedMappings.length > 0);
          refreshBadges(
            currentRoot,
            nextScraped,
            prunedMappings,
            nextScraped[activeIdxRef.current]?.selector ?? null
          );
          if (added.length > 0) {
            hapticSnap();
            setToastMsg(
              `✨ ${added.length} new follow-up question${added.length === 1 ? '' : 's'} appeared (${added[0].label})!`
            );
            window.setTimeout(() => setToastMsg(null), 3600);
          }
        }
      }, 320);
    });

    observer.observe(root as Node, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'disabled'],
    });

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [isActive, isLiveUrl, proxyHtml, practiceFormId, getFormRoot, emitSnapshot, hasAttemptedFill, refreshBadges]);

  const selectFieldIndex = useCallback(
    (
      idx: number,
      fieldsOverride?: ScrapedField[],
      mappingsOverride?: HydratedFieldMapping[],
      scrollOnForm = true
    ) => {
      const fieldsList = fieldsOverride ?? allFieldsRef.current;
      const mappingsList = mappingsOverride ?? appliedMappingsRef.current;
      if (fieldsList.length === 0) return;

      const prevIdx = activeIdxRef.current;
      const clamped = ((idx % fieldsList.length) + fieldsList.length) % fieldsList.length;
      setFieldNavDir(idx < prevIdx ? 'prev' : 'next');
      setActiveIdx(clamped);
      activeIdxRef.current = clamped;
      setFieldPiiBlocked(null);

      const root = getFormRoot();
      if (root) {
        const sel = fieldsList[clamped].selector;
        if (scrollOnForm) scrollAndHighlightField(root, sel);
        refreshBadges(root, fieldsList, mappingsList, sel);
      }
    },
    [getFormRoot, refreshBadges]
  );

  // Passive scan on load
  const passiveScanRoot = useCallback(
    (root: ParentNode) => {
      if (detectLoginWall(root)) {
        clearFieldNumberBadges(root);
        setAllFields([]);
        setAppliedMappings([]);
        emitSnapshot([], [], false);
        return { scraped: [], restored: [] };
      }

      applyBottomClearance(root, '130px');
      const scraped = scrapeFormFields(root);
      setAllFields(scraped);
      allFieldsRef.current = scraped;

      const restored: HydratedFieldMapping[] = [];
      isApplyingRef.current = true;
      try {
        for (const [selector, entry] of Object.entries(savedFormValues)) {
          const meta = scraped.find((f) => f.selector === selector);
          if (meta && !meta.isFileUpload && entry.value.trim()) {
            if (injectFieldValue(root, meta, entry.value, entry.isAi)) {
              restored.push({
                selector,
                value: entry.value,
                tokenizedValue: entry.value,
                hydratedValue: entry.value,
                confidence: 1,
                is_ai_generated: entry.isAi,
                source: entry.isAi ? 'layer2_ai' : 'layer1_vault',
                label: meta.label,
              });
            }
          }
        }
        // Include any already-attached file uploads
        for (const f of scraped) {
          if (f.isFileUpload && f.currentValue) {
            restored.push({
              selector: f.selector,
              value: f.currentValue,
              tokenizedValue: f.currentValue,
              hydratedValue: f.currentValue,
              confidence: 1,
              is_ai_generated: false,
              source: 'manual_file',
              label: f.label,
            });
          }
        }
      } finally {
        isApplyingRef.current = false;
      }

      setAppliedMappings(restored);
      appliedMappingsRef.current = restored;
      const alreadyHadProgress = restored.length > 0;
      if (alreadyHadProgress) setHasAttemptedFill(true);
      const firstEmpty = scraped.findIndex((f) => !restored.some((r) => r.selector === f.selector));
      const initialIdx = firstEmpty >= 0 ? firstEmpty : 0;
      setActiveIdx(initialIdx);
      activeIdxRef.current = initialIdx;
      refreshBadges(root, scraped, restored, scraped[initialIdx]?.selector ?? null);
      emitSnapshot(scraped, restored, alreadyHadProgress);
      return { scraped, restored };
    },
    [savedFormValues, emitSnapshot, refreshBadges]
  );

  // Bidirectional sync from manual typing/clicking/file picking inside the form
  const syncManualInputFromDom = useCallback(
    (target: EventTarget | null, root: ParentNode) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLElement;
      if (typeof el.getAttribute !== 'function') return;

      const meta = findFieldForElement(el, allFieldsRef.current);
      if (!meta) return;

      let val = '';
      if (meta.isFileUpload) {
        val = (el as HTMLInputElement).files?.[0]?.name || '';
      } else if (meta.type === 'aria_radio_group' && meta.groupChoices?.length) {
        const checkedChoice = meta.groupChoices.find(
          (c) => queryFieldElement(root, c.selector)?.getAttribute('aria-checked') === 'true'
        );
        val = checkedChoice ? checkedChoice.label : '';
      } else if (meta.type === 'radio_group' && meta.groupChoices?.length) {
        const checkedChoice = meta.groupChoices.find((c) => {
          const node = queryFieldElement<HTMLInputElement>(root, c.selector);
          return Boolean(node?.checked);
        });
        val = checkedChoice ? checkedChoice.label : '';
      } else if (meta.type === 'checkbox_group' && meta.groupChoices?.length) {
        const checkedLabels = meta.groupChoices
          .filter((c) => Boolean(queryFieldElement<HTMLInputElement>(root, c.selector)?.checked))
          .map((c) => c.label);
        val = checkedLabels.join(', ');
      } else if (meta.tagName === 'contenteditable') {
        val = (el.innerText || el.textContent || '').trim();
      } else {
        const inputEl = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const isCheckable =
          el.tagName.toUpperCase() === 'INPUT' &&
          ['checkbox', 'radio'].includes((inputEl as HTMLInputElement).type.toLowerCase());
        val = isCheckable
          ? (inputEl as HTMLInputElement).checked
            ? inputEl.value || 'true'
            : ''
          : inputEl.value;
      }

      setAppliedMappings((prev) => {
        const filtered = prev.filter((m) => m.selector !== meta.selector);
        const next: HydratedFieldMapping[] = val.trim()
          ? [
              ...filtered,
              {
                selector: meta.selector,
                value: val,
                tokenizedValue: val,
                hydratedValue: val,
                confidence: 1,
                is_ai_generated: false,
                source: meta.isFileUpload ? 'manual_file' : 'layer1_vault',
                label: meta.label,
              },
            ]
          : filtered;
        appliedMappingsRef.current = next;
        emitSnapshot(allFieldsRef.current, next, hasAttemptedFill || next.length > 0);
        return next;
      });
      persistSnapshotFromDom(root);
    },
    [emitSnapshot, hasAttemptedFill, persistSnapshotFromDom]
  );

  // Explicit Fill Trigger (FAB click, Sample Student click, or "Open & Auto-Fill Now")
  const triggerFillFormNow = useCallback(
    async (rootOverride?: ParentNode, vaultOverride?: VaultEntry[]) => {
      const root = rootOverride ?? getFormRoot();
      if (!root) return;
      const activeVault = vaultOverride ?? vaultRef.current;

      if (detectLoginWall(root)) {
        hapticWarning();
        const msg =
          'This page looks like a login screen — sign in first, then tap Fill when the form appears.';
        setToastMsg(msg);
        onLoginWallDetectedRef.current(domain);
        return;
      }

      const scraped = scrapeFormFields(root);
      setAllFields(scraped);
      allFieldsRef.current = scraped;
      if (scraped.length === 0) {
        setToastMsg('No fillable form boxes found yet — tap refresh if the page is still loading.');
        return;
      }

      if (activeVault.length === 0 && !isPractice) {
        setToastMsg('Add your basics in My Info first so FormBuddy knows what to fill!');
        window.setTimeout(() => setToastMsg(null), 3500);
      }

      hapticSnap();
      setHasAttemptedFill(true);
      setToastMsg(null);

      // Layer 1 ($0 local vault fill)
      const layer1 = runLayer1Matcher(scraped, activeVault);
      const hydrated1 = hydrateFieldMappings(layer1.matched, activeVault, scraped, 'layer1');

      const existingMap = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));
      const newlyFilledSelectors: string[] = [];

      isApplyingRef.current = true;
      try {
        for (const item of hydrated1) {
          if (!existingMap.has(item.selector)) newlyFilledSelectors.push(item.selector);
          existingMap.set(item.selector, item);
        }
        applyHydratedMappings(root, hydrated1, scraped);
      } finally {
        isApplyingRef.current = false;
      }

      let currentMerged = Array.from(existingMap.values());
      setAppliedMappings(currentMerged);
      appliedMappingsRef.current = currentMerged;
      emitSnapshot(scraped, currentMerged, true);
      persistSnapshotFromDom(root);

      const filledSet = new Set(currentMerged.map((m) => m.selector));
      const unmatched = scraped.filter((f) => !filledSet.has(f.selector) && !f.isFileUpload);

      // Layer 2 Smart Batch Triage (uses DeepSeek if key is present, OR smart offline essay drafting!)
      if (unmatched.length > 0) {
        setIsAiScanning(true);
        try {
          const result = await runLayer2CoPilot(
            unmatched,
            activeVault,
            settings,
            undefined,
            extractPageTitleHint(root)
          );
          const rawMappings = result.response.field_mappings ?? [];
          const hydrated2 = hydrateFieldMappings(rawMappings, activeVault, unmatched, 'layer2').filter(
            (m) => m.hydratedValue.trim().length > 0 && !/\{\{[A-Z0-9_]+\}\}/.test(m.hydratedValue)
          );

          if (hydrated2.length > 0) {
            isApplyingRef.current = true;
            try {
              applyHydratedMappings(root, hydrated2, scraped);
            } finally {
              isApplyingRef.current = false;
            }
            for (const m of hydrated2) {
              if (!existingMap.has(m.selector)) newlyFilledSelectors.push(m.selector);
              existingMap.set(m.selector, m);
            }
            currentMerged = Array.from(existingMap.values());
            setAppliedMappings(currentMerged);
            appliedMappingsRef.current = currentMerged;
            emitSnapshot(scraped, currentMerged, true);
            persistSnapshotFromDom(root);
          }
        } catch (err) {
          console.warn('[FormBuddy] Layer 2 batch triage skipped:', err);
        } finally {
          setIsAiScanning(false);
        }
      }

      if (newlyFilledSelectors.length > 0) {
        hapticSuccess();
        lastBatchSelectorsRef.current = newlyFilledSelectors;
        setCanUndoBatch(true);
        window.setTimeout(() => setCanUndoBatch(false), 7000);
      }

      const finalFilledSet = new Set(currentMerged.map((m) => m.selector));
      const firstEmptyIdx = scraped.findIndex((f) => !finalFilledSet.has(f.selector));
      const nextIdx =
        firstEmptyIdx >= 0
          ? firstEmptyIdx
          : Math.max(
              0,
              scraped.findIndex((f) =>
                currentMerged.some((m) => m.selector === f.selector && m.is_ai_generated)
              )
            );
      selectFieldIndex(nextIdx, scraped, currentMerged, true);
    },
    [getFormRoot, domain, isPractice, settings, emitSnapshot, persistSnapshotFromDom, selectFieldIndex]
  );

  // Fixed Undo: properly uses clearFieldValue (supports radio_group, checkbox_group, ARIA & contenteditable!)
  const handleUndoLastBatch = () => {
    const root = getFormRoot();
    if (!root) return;
    const toClear = new Set(lastBatchSelectorsRef.current);
    isApplyingRef.current = true;
    try {
      for (const sel of toClear) {
        const field = allFieldsRef.current.find((f) => f.selector === sel);
        if (field) {
          clearFieldValue(root, field);
        } else {
          const el = queryFieldElement(root, sel);
          if (el) clearInputValue(el);
        }
      }
    } finally {
      isApplyingRef.current = false;
    }
    const nextMappings = appliedMappings.filter((m) => !toClear.has(m.selector));
    setAppliedMappings(nextMappings);
    appliedMappingsRef.current = nextMappings;
    setCanUndoBatch(false);
    persistSnapshotFromDom(root);
    emitSnapshot(allFields, nextMappings, nextMappings.length > 0);
    setToastMsg('Undid the last auto-fill.');
    window.setTimeout(() => setToastMsg(null), 2500);
  };

  // Mount DemoPortal passively (re-scans if user switches between Scholarship & Internship demos!)
  useEffect(() => {
    if (isLiveUrl) return;
    const root = formRef.current;
    if (!root) return;
    passiveScanRoot(root);
    if (autoFillOnOpen && !autoFillConsumedRef.current) {
      autoFillConsumedRef.current = true;
      const shouldUseSample = isPractice && vaultRef.current.length === 0;
      if (shouldUseSample) {
        setUseSampleProfile(true);
        void triggerFillFormNow(root, DEMO_SAMPLE_VAULT);
      } else {
        void triggerFillFormNow(root);
      }
    }
  }, [threadId, isLiveUrl, practiceFormId]);

  useEffect(() => {
    if (!autoFillOnOpen || autoFillConsumedRef.current) return;
    const root = getFormRoot();
    if (!root || isLoadingPage) return;
    autoFillConsumedRef.current = true;
    void triggerFillFormNow(root);
  }, [autoFillOnOpen, isLoadingPage, getFormRoot, triggerFillFormNow]);

  // Fetch external form HTML (sanitized against scripts!)
  useEffect(() => {
    if (!isLiveUrl || !url) return;
    let cancelled = false;
    setIsLoadingPage(true);
    setLoadError(null);
    setProxyHtml(null);
    setIsSpaPortal(false);
    autoFillConsumedRef.current = false;

    fetchExternalFormHtml({ url })
      .then(({ html, finalUrl, isSpaWarning }) => {
        if (!cancelled) {
          currentLiveUrlRef.current = finalUrl;
          setIsSpaPortal(Boolean(isSpaWarning));
          setProxyHtml(html);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load this page.');
          setIsLoadingPage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isLiveUrl, url]);

  openAssistantForSelectorRef.current = (selector: string) => {
    const idx = allFieldsRef.current.findIndex((f) => f.selector === selector);
    if (idx >= 0) {
      setActiveIdx(idx);
      activeIdxRef.current = idx;
    }
    setFocusedSelector(null);
    focusedSelectorRef.current = null;
    setShowMoreTools(false);
    if (!isDesktopSplit) setActivePane('assistant');
  };

  quickFillHandlerRef.current = (selector: string) => {
    const root = getFormRoot();
    const field = allFieldsRef.current.find((f) => f.selector === selector);
    if (!root || !field) return;
    const match = runLayer1Matcher([field], vaultRef.current);
    if (match.matched.length === 0) return;
    const hydrated = hydrateFieldMappings(match.matched, vaultRef.current, [field], 'layer1')[0];
    if (!hydrated?.hydratedValue?.trim()) return;

    isApplyingRef.current = true;
    try {
      injectFieldValue(root, field, hydrated.hydratedValue, false);
    } finally {
      isApplyingRef.current = false;
    }
    persistSnapshotFromDom(root);

    const nextList = [
      ...appliedMappingsRef.current.filter((m) => m.selector !== field.selector),
      hydrated,
    ];
    setAppliedMappings(nextList);
    appliedMappingsRef.current = nextList;
    emitSnapshot(allFieldsRef.current, nextList, hasAttemptedFill || nextList.length > 0);
    refreshBadges(root, allFieldsRef.current, nextList, field.selector, field.selector);
  };

  clearFieldHandlerRef.current = (selector: string) => {
    const root = getFormRoot();
    if (!root) return;
    const field = allFieldsRef.current.find((f) => f.selector === selector);
    isApplyingRef.current = true;
    try {
      if (field) {
        clearFieldValue(root, field);
      } else {
        const el = queryFieldElement(root, selector);
        if (el) clearInputValue(el);
      }
    } finally {
      isApplyingRef.current = false;
    }
    persistSnapshotFromDom(root);

    const nextList = appliedMappingsRef.current.filter((m) => m.selector !== selector);
    setAppliedMappings(nextList);
    appliedMappingsRef.current = nextList;
    emitSnapshot(allFieldsRef.current, nextList, hasAttemptedFill || nextList.length > 0);
    refreshBadges(root, allFieldsRef.current, nextList, selector, selector);
  };

  const handleFieldFocusFromPage = useCallback(
    (target: EventTarget | null) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLElement;
      if (typeof el.getAttribute !== 'function') return;
      const matched = findFieldForElement(el, allFieldsRef.current);
      if (!matched) return;
      const idx = allFieldsRef.current.findIndex((f) => f.selector === matched.selector);
      if (idx >= 0) {
        setActiveIdx(idx);
        activeIdxRef.current = idx;
        setFocusedSelector(matched.selector);
        focusedSelectorRef.current = matched.selector;
        const root = getFormRoot();
        if (root) {
          refreshBadges(
            root,
            allFieldsRef.current,
            appliedMappingsRef.current,
            matched.selector,
            matched.selector
          );
        }
      }
    },
    [getFormRoot, refreshBadges]
  );

  const handleFieldBlurFromPage = useCallback(() => {
    window.setTimeout(() => {
      const root = getFormRoot();
      if (!root) return;
      const doc = (root as HTMLElement).ownerDocument ?? document;
      const activeEl = doc.activeElement as HTMLElement | null;
      const activeSel =
        activeEl && typeof activeEl.getAttribute === 'function'
          ? getElementSelector(activeEl)
          : null;
      const isStillOnFormField = Boolean(
        activeSel && allFieldsRef.current.some((f) => f.selector === activeSel)
      );
      if (!isStillOnFormField && focusedSelectorRef.current !== null) {
        setFocusedSelector(null);
        focusedSelectorRef.current = null;
        const selectedSelector = allFieldsRef.current[activeIdxRef.current]?.selector ?? null;
        refreshBadges(root, allFieldsRef.current, appliedMappingsRef.current, selectedSelector, null);
      }
    }, 80);
  }, [getFormRoot, refreshBadges]);

  const handleIframeLoad = () => {
    setIsLoadingPage(false);
    const root = getFormRoot();
    if (!root) return;

    const { scraped } = passiveScanRoot(root);

    const doc = iframeRef.current?.contentDocument;
    const win = iframeRef.current?.contentWindow;
    if (doc) {
      const onDocInput = (e: Event) => {
        if (doc.body) syncManualInputFromDom(e.target, doc.body);
      };
      const onDocFocus = (e: Event) => handleFieldFocusFromPage(e.target);
      const onDocBlur = () => handleFieldBlurFromPage();
      let rafId = 0;
      const onDocScrollOrResize = () => {
        if (rafId) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (doc.body && allFieldsRef.current.length > 0) {
            const sel = allFieldsRef.current[activeIdxRef.current]?.selector ?? null;
            refreshBadges(doc.body, allFieldsRef.current, appliedMappingsRef.current, sel);
          }
        });
      };

      const onDocSubmit = (e: Event) => {
        const form = e.target as HTMLFormElement | null;
        if (!form || form.tagName?.toUpperCase() !== 'FORM') return;
        e.preventDefault();
        e.stopPropagation();

        const baseUrl = currentLiveUrlRef.current || url || '';
        const rawAction = form.getAttribute('action') || baseUrl;
        let targetActionUrl = baseUrl;
        try {
          targetActionUrl = new URL(rawAction, baseUrl).href;
        } catch {
          targetActionUrl = baseUrl;
        }

        const method = (form.getAttribute('method') || 'GET').toUpperCase();
        const fd = new FormData(form);
        const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
        if (submitter?.name) fd.append(submitter.name, submitter.value || '');
        const params = new URLSearchParams();
        fd.forEach((v, k) => {
          if (typeof v === 'string') params.append(k, v);
        });

        setIsLoadingPage(true);
        const submitUrl =
          method === 'GET'
            ? `${targetActionUrl}${targetActionUrl.includes('?') ? '&' : '?'}${params.toString()}`
            : targetActionUrl;

        fetchExternalFormHtml({
          url: submitUrl,
          method: method === 'GET' ? 'GET' : 'POST',
          formBody: method === 'GET' ? undefined : params.toString(),
        })
          .then(({ html: nextHtml, finalUrl }) => {
            currentLiveUrlRef.current = finalUrl;
            setAppliedMappings([]);
            setAllFields([]);
            setHasAttemptedFill(false);
            setProxyHtml(nextHtml);
          })
          .catch((err) => {
            setToastMsg(err instanceof Error ? err.message : 'Could not advance to next step.');
            window.setTimeout(() => setToastMsg(null), 3200);
          })
          .finally(() => {
            setIsLoadingPage(false);
          });
      };

      doc.addEventListener('submit', onDocSubmit, true);
      doc.addEventListener('input', onDocInput);
      doc.addEventListener('change', onDocInput);
      doc.addEventListener('focusin', onDocFocus);
      doc.addEventListener('focusout', onDocBlur);
      doc.addEventListener('click', onDocFocus);
      doc.addEventListener('scroll', onDocScrollOrResize, true);
      win?.addEventListener('resize', onDocScrollOrResize);

      window.setTimeout(() => {
        const docEl = doc.documentElement;
        if (docEl && docEl.clientWidth > 0 && docEl.scrollWidth > docEl.clientWidth * 1.15) {
          setPageZoom((prev) => (prev === 1 ? 0.75 : prev));
        }
      }, 280);
    }

    if (autoFillOnOpen && !autoFillConsumedRef.current) {
      autoFillConsumedRef.current = true;
      void triggerFillFormNow(root);
    } else if (scraped.length === 0) {
      window.setTimeout(() => {
        const delayedRoot = getFormRoot();
        if (delayedRoot) passiveScanRoot(delayedRoot);
      }, 800);
    }
  };

  // Sync updated vault values & savedFormValues from chat
  useEffect(() => {
    const isOwnEcho =
      savedFormValues === lastEmittedFormValuesRef.current &&
      effectiveVault === lastSyncedVaultRef.current;
    if (isOwnEcho) return;
    const vaultChanged = effectiveVault !== lastSyncedVaultRef.current;
    lastSyncedVaultRef.current = effectiveVault;

    const root = getFormRoot();
    if (!root) return;
    const scraped =
      allFieldsRef.current.length > 0 ? allFieldsRef.current : scrapeFormFields(root);
    if (scraped.length === 0) return;

    let changed = false;
    const bySelector = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));

    isApplyingRef.current = true;
    try {
      for (const [selector, entry] of Object.entries(savedFormValues)) {
        const meta = scraped.find((f) => f.selector === selector);
        if (meta && !meta.isFileUpload && entry.value.trim()) {
          const el = queryFieldElement(root, selector);
          const currentDomVal = el && 'value' in el ? (el as HTMLInputElement).value : '';
          if (currentDomVal !== entry.value && injectFieldValue(root, meta, entry.value, entry.isAi)) {
            bySelector.set(selector, {
              selector,
              value: entry.value,
              tokenizedValue: entry.value,
              hydratedValue: entry.value,
              confidence: 1,
              is_ai_generated: entry.isAi,
              source: entry.isAi ? 'layer2_ai' : 'layer1_vault',
              label: meta.label,
            });
            changed = true;
          }
        }
      }

      if (hasAttemptedFill && vaultChanged) {
        const layer1 = runLayer1Matcher(scraped, effectiveVault);
        const hydrated = hydrateFieldMappings(layer1.matched, effectiveVault, scraped, 'layer1');
        for (const item of hydrated) {
          if (bySelector.has(item.selector)) continue;
          const meta = scraped.find((f) => f.selector === item.selector);
          if (meta && injectFieldValue(root, meta, item.hydratedValue, false)) {
            bySelector.set(item.selector, item);
            changed = true;
          }
        }
      }
    } finally {
      isApplyingRef.current = false;
    }

    if (changed) {
      const next = Array.from(bySelector.values());
      setAppliedMappings(next);
      appliedMappingsRef.current = next;
      emitSnapshot(scraped, next, hasAttemptedFill || next.length > 0);
    }
  }, [effectiveVault, savedFormValues, hasAttemptedFill, getFormRoot, emitSnapshot]);

  const appendFieldChatMsg = useCallback(
    (selector: string, msg: Omit<PersistedFieldChatMessage, 'id'>) => {
      setFieldChats((prev) => {
        const next = {
          ...prev,
          [selector]: [
            ...(prev[selector] ?? []),
            { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
          ],
        };
        onFieldChatsChangeRef.current(next);
        return next;
      });
      window.setTimeout(() => {
        fieldChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
    },
    []
  );

  const applyValueToActiveField = (
    rawValue: string,
    isAiDraft: boolean,
    shouldFormat = true,
    persistToVault = false
  ) => {
    const field = allFields[activeIdx];
    const root = getFormRoot();
    if (!field || !root || field.isFileUpload) return;

    let finalVal = shouldFormat ? formatValueForField(rawValue, field) : rawValue;
    if (
      finalVal.trim() &&
      (field.tagName === 'select' ||
        field.type === 'radio_group' ||
        field.type === 'aria_radio_group')
    ) {
      const resolvedOpt = resolveOptionValue(finalVal, field.selectOptions);
      if (field.type === 'radio_group' || field.type === 'aria_radio_group') {
        const matchedChoice = field.groupChoices?.find(
          (c) =>
            c.value.toLowerCase() === resolvedOpt.toLowerCase() ||
            c.label.toLowerCase() === resolvedOpt.toLowerCase()
        );
        if (matchedChoice) finalVal = matchedChoice.label;
      } else {
        finalVal = resolvedOpt;
      }
    }

    isApplyingRef.current = true;
    try {
      if (!finalVal.trim()) {
        clearFieldValue(root, field);
      } else {
        injectFieldValue(root, field, finalVal, isAiDraft);
      }
    } finally {
      isApplyingRef.current = false;
    }
    persistSnapshotFromDom(root);

    // Only auto-save short, clean semantic fields when Remember is explicitly ON (never pollute My Info with 80-char questions!)
    if (
      persistToVault &&
      saveToMyInfo &&
      !isPractice &&
      !isAiDraft &&
      finalVal.trim() &&
      field.label.length <= 42 &&
      field.tagName !== 'textarea' &&
      field.tagName !== 'contenteditable' &&
      field.type !== 'radio_group' &&
      field.type !== 'aria_radio_group' &&
      field.type !== 'checkbox_group'
    ) {
      const key = field.label
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const saveRes = onSaveToMyInfo(key, field.label, rawValue);
      if (saveRes.conflict) {
        hapticWarning();
        appendFieldChatMsg(field.selector, {
          role: 'assistant',
          text: `Heads up! You already have "${saveRes.conflict.existingLabel}" saved. To keep it safe, I saved your new one as "${saveRes.conflict.datedLabel}".`,
          conflict: saveRes.conflict,
        });
      }
    }

    const nextList: HydratedFieldMapping[] = finalVal.trim()
      ? [
          ...appliedMappings.filter((m) => m.selector !== field.selector),
          {
            selector: field.selector,
            value: finalVal,
            tokenizedValue: finalVal,
            hydratedValue: finalVal,
            confidence: 1,
            is_ai_generated: isAiDraft,
            source: isAiDraft ? 'layer2_ai' : 'layer1_vault',
            label: field.label,
          },
        ]
      : appliedMappings.filter((m) => m.selector !== field.selector);

    setAppliedMappings(nextList);
    appliedMappingsRef.current = nextList;
    if (finalVal.trim()) setHasAttemptedFill(true);
    emitSnapshot(allFields, nextList, hasAttemptedFill || finalVal.trim().length > 0);
  };

  const clearActiveField = () => {
    applyValueToActiveField('', false, false, false);
  };

  const jumpToNextEmpty = () => {
    const filledSet = new Set(appliedMappings.map((m) => m.selector));
    for (let offset = 1; offset <= allFields.length; offset++) {
      const idx = (activeIdx + offset) % allFields.length;
      if (!filledSet.has(allFields[idx].selector)) {
        selectFieldIndex(idx);
        return;
      }
    }
    // If no empty fields left, check for any amber AI drafts needing review!
    const nextAmberIdx = allFields.findIndex((f, i) => {
      const m = mappingBySelector.get(f.selector);
      return i !== activeIdx && Boolean(m?.is_ai_generated);
    });
    if (nextAmberIdx >= 0) {
      selectFieldIndex(nextAmberIdx);
      setToastMsg('Jumping to an amber AI draft so you can double-check it!');
      window.setTimeout(() => setToastMsg(null), 2600);
      return;
    }
    hapticSuccess();
    setShowFinalCheck(true);
  };

  const jumpToNextAmberDraft = () => {
    const idx = allFields.findIndex((f) => mappingBySelector.get(f.selector)?.is_ai_generated);
    if (idx >= 0) {
      setShowFinalCheck(false);
      selectFieldIndex(idx);
      if (!isDesktopSplit) switchPane('assistant');
    }
  };

  const showActiveFieldOnForm = () => {
    if (!isDesktopSplit) switchPane('form');
    const field = allFields[activeIdx];
    const root = getFormRoot();
    if (field && root) {
      window.setTimeout(() => {
        scrollAndHighlightField(root, field.selector);
        refreshBadges(root, allFields, appliedMappings, field.selector);
      }, isDesktopSplit ? 40 : 180);
    }
  };

  const goToSubmitButton = () => {
    setShowFinalCheck(false);
    if (!isDesktopSplit) switchPane('form');
    const root = getFormRoot();
    if (root) {
      window.setTimeout(() => {
        const found = scrollAndHighlightSubmitButton(root);
        if (found) {
          hapticSuccess();
          setToastMsg('Ready whenever you are — tap the green-highlighted Submit button!');
          window.setTimeout(() => setToastMsg(null), 3500);
        }
      }, isDesktopSplit ? 60 : 240);
    }
  };

  const sendFieldChat = async (rawMessage: string) => {
    const raw = rawMessage.trim();
    if (!raw || isAskingAi) return;

    if (looksLikeFillNowCommand(raw)) {
      setAskText('');
      await triggerFillFormNow();
      return;
    }

    const field = allFields[activeIdx];
    if (!field) return;

    const cleaned = raw.replace(/^@ai\s*/i, '').trim();

    // CRITICAL PRIVACY FIX: On-device PII guardrail on Pane 2 Ask bar!
    const pii = detectSensitivePii(cleaned);
    if (pii.isSuspicious) {
      hapticWarning();
      setFieldPiiBlocked(
        `Private info spotted (${pii.reasons.join(', ')}) — blocked from leaving your device! Type it directly into the Answer box above instead.`
      );
      return;
    }

    setFieldPiiBlocked(null);
    setAskText('');
    appendFieldChatMsg(field.selector, { role: 'user', text: cleaned });

    setIsAskingAi(true);
    try {
      const root = getFormRoot();
      const history = (fieldChats[field.selector] ?? []).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const prevVal = mappingBySelector.get(field.selector)?.hydratedValue ?? '';

      const cleanDomain = domain.split('?')[0].split('#')[0];
      const nearby = [activeIdx - 1, activeIdx + 1]
        .filter((i) => i >= 0 && i < allFields.length)
        .map((i) => ({
          num: i + 1,
          label: allFields[i].label,
          filled: mappingBySelector.has(allFields[i].selector),
        }));

      const res = await chatWithFormBuddyField({
        field,
        userMessage: cleaned,
        fieldHistory: history,
        currentFieldStatus: prevVal ? 'filled' : 'empty',
        currentFieldValue: prevVal,
        vault: effectiveVault,
        settings,
        shareStoryNotes,
        contextProvider: {
          formTitle: root ? extractPageTitleHint(root) : undefined,
          issuerDomain: cleanDomain,
          nearbyFields: nearby,
        },
      });

      let filledDisplay: string | undefined;
      if (res.fill_value !== null && res.fill_value !== undefined) {
        const rawFill = Array.isArray(res.fill_value)
          ? res.fill_value.join(', ')
          : String(res.fill_value);
        const { value: hydratedVal } = hydrateTokenString(rawFill, effectiveVault);
        applyValueToActiveField(hydratedVal, res.is_ai_generated ?? true, true, false);
        filledDisplay = hydratedVal.trim() ? hydratedVal : undefined;
      }

      let conflict: VaultOverwriteConflict | undefined;
      let savedLabel: string | undefined;
      if (res.save_entry && res.save_entry.value?.trim() && saveToMyInfo && !isPractice) {
        const { value: hydratedSaveVal } = hydrateTokenString(res.save_entry.value, effectiveVault);
        if (hydratedSaveVal.trim()) {
          const saveRes = onSaveToMyInfo(
            res.save_entry.key || res.save_entry.label,
            res.save_entry.label || field.label,
            hydratedSaveVal,
            res.save_entry.category || 'custom'
          );
          if (saveRes.conflict) {
            hapticWarning();
            conflict = saveRes.conflict;
          } else {
            savedLabel = saveRes.savedEntry.label;
          }
        }
      }

      const replyText = conflict
        ? `${res.reply}\n\nHeads up! You already have "${conflict.existingLabel}" saved — I kept it safe and saved the new one as "${conflict.datedLabel}".`
        : res.reply;

      appendFieldChatMsg(field.selector, {
        role: 'assistant',
        text: replyText,
        filledValue: filledDisplay,
        previousValue: prevVal,
        suggestedChips: res.suggested_chips,
        conflict,
        savedLabel,
      });
    } catch (err) {
      appendFieldChatMsg(field.selector, {
        role: 'assistant',
        text:
          err instanceof Error
            ? err.message
            : 'FormBuddy could not look that up right now — try again in a second.',
      });
    } finally {
      setIsAskingAi(false);
    }
  };

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendFieldChat(askText);
  };

  const updateFieldChatMsg = (
    selector: string,
    msgId: string,
    updater: (msg: PersistedFieldChatMessage) => PersistedFieldChatMessage
  ) => {
    setFieldChats((prev) => {
      const next = {
        ...prev,
        [selector]: (prev[selector] ?? []).map((m) => (m.id === msgId ? updater(m) : m)),
      };
      onFieldChatsChangeRef.current(next);
      return next;
    });
  };

  const mappingBySelector = new Map(appliedMappings.map((m) => [m.selector, m]));
  const totalFields = allFields.length;
  const verifiedCount = appliedMappings.filter((m) => !m.is_ai_generated && m.source !== 'manual_file').length;
  const aiDraftCount = appliedMappings.filter((m) => m.is_ai_generated).length;
  const fileFields = allFields.filter((f) => f.isFileUpload);
  const missingFileCount = fileFields.filter((f) => !mappingBySelector.has(f.selector)).length;
  const filledCount = appliedMappings.length;
  const remainingCount = Math.max(0, totalFields - filledCount);
  const currentField = allFields[activeIdx] ?? null;
  const currentMapping = currentField ? mappingBySelector.get(currentField.selector) : undefined;
  const prevField = activeIdx > 0 ? allFields[activeIdx - 1] : null;
  const nextField = activeIdx + 1 < allFields.length ? allFields[activeIdx + 1] : null;
  const guidance = currentField ? getFieldGuidance(currentField) : null;

  const isEssayField =
    currentField?.tagName === 'textarea' || currentField?.tagName === 'contenteditable';

  const mascotMood: MascotMood =
    isAiScanning || isAskingAi
      ? 'thinking'
      : fieldPiiBlocked || currentField?.isFileUpload
        ? 'reassure'
        : totalFields > 0 && remainingCount === 0
          ? 'celebrate'
          : currentMapping
            ? 'idle'
            : 'excited';

  const currentStatusClass = !currentMapping
    ? currentField?.isFileUpload
      ? 'file'
      : 'empty'
    : currentMapping.is_ai_generated
      ? 'ai'
      : 'vault';

  const activeFieldMessages = currentField ? fieldChats[currentField.selector] ?? [] : [];

  const renderMirroredControl = () => {
    if (!currentField) return null;
    const currentValue = currentMapping?.hydratedValue ?? '';
    const isCheckable = currentField.type === 'checkbox' || currentField.type === 'radio';

    // First-class File Upload Card (never silently ignored!)
    if (currentField.isFileUpload) {
      const attachedName = currentMapping?.hydratedValue || currentField.currentValue;
      return (
        <div className={`file-upload-status-card ${attachedName ? 'attached' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Paperclip size={16} color={attachedName ? '#059669' : '#0284c7'} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: 'block', fontSize: '0.83rem' }}>
                {attachedName ? `Attached: ${attachedName}` : 'Attach this file directly on the form'}
              </strong>
              <span style={{ fontSize: '0.73rem', color: '#475569' }}>
                {attachedName
                  ? 'Looks great! Your file is ready to submit.'
                  : 'For your safety, browsers only let YOU pick files from your device.'}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="tray-chip accent"
            style={{ alignSelf: 'flex-start' }}
            onClick={showActiveFieldOnForm}
          >
            <Eye size={12} />
            <span>{attachedName ? 'View upload box' : 'Jump to Upload Button'}</span>
          </button>
        </div>
      );
    }

    if (
      (currentField.type === 'radio_group' || currentField.type === 'aria_radio_group') &&
      currentField.groupChoices?.length
    ) {
      return (
        <div className="mirrored-choice-grid" role="radiogroup" aria-label={currentField.label}>
          {currentField.groupChoices.map((choice) => {
            const isSelected =
              currentValue.trim().toLowerCase() === choice.label.trim().toLowerCase() ||
              currentValue.trim().toLowerCase() === choice.value.trim().toLowerCase();
            return (
              <button
                key={choice.selector}
                type="button"
                className={`mirrored-choice-pill ${isSelected ? `selected ${currentStatusClass}` : ''}`}
                onClick={() => applyValueToActiveField(choice.label, false, false, false)}
              >
                <span className="choice-dot">{isSelected ? '✓' : ''}</span>
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    if (currentField.type === 'checkbox_group' && currentField.groupChoices?.length) {
      const selectedSet = new Set(
        currentValue
          .split(/\s*,\s*/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );
      return (
        <div className="mirrored-choice-grid" role="group" aria-label={currentField.label}>
          {currentField.groupChoices.map((choice) => {
            const isSelected =
              selectedSet.has(choice.label.trim().toLowerCase()) ||
              selectedSet.has(choice.value.trim().toLowerCase());
            return (
              <button
                key={choice.selector}
                type="button"
                className={`mirrored-choice-pill ${isSelected ? `selected ${currentStatusClass}` : ''}`}
                onClick={() => {
                  const next = new Set(selectedSet);
                  const key = choice.label.trim().toLowerCase();
                  if (isSelected) {
                    next.delete(key);
                    next.delete(choice.value.trim().toLowerCase());
                  } else {
                    next.add(key);
                  }
                  const labels = currentField.groupChoices!
                    .filter(
                      (c) =>
                        next.has(c.label.trim().toLowerCase()) ||
                        next.has(c.value.trim().toLowerCase())
                    )
                    .map((c) => c.label);
                  applyValueToActiveField(labels.join(', '), false, false, false);
                }}
              >
                <span className="choice-box">{isSelected ? '✓' : ''}</span>
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    if (currentField.tagName === 'select') {
      const opts = currentField.selectOptions ?? [];
      // Resolve option value cleanly so <select> never falsely displays "Choose an option..."
      const resolvedSelectVal = currentValue ? resolveOptionValue(currentValue, opts) : '';
      return (
        <div className="mirrored-input-row">
          <select
            className={`mirrored-field-control ${currentStatusClass}`}
            value={resolvedSelectVal}
            onChange={(e) => applyValueToActiveField(e.target.value, false, false, true)}
          >
            <option value="">Choose an option…</option>
            {opts.map((opt) => (
              <option key={`${opt.value}-${opt.label}`} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {currentValue && (
            <button
              type="button"
              className="mirrored-clear-btn"
              aria-label="Clear field"
              title="Clear"
              onClick={clearActiveField}
            >
              <X size={14} />
            </button>
          )}
        </div>
      );
    }

    if (isEssayField) {
      const words = countWords(currentValue);
      const maxWords = currentField.wordLimit?.max;
      const minWords = currentField.wordLimit?.min;
      const isOverLimit = Boolean(maxWords && words > maxWords);
      const isInRange = Boolean(
        words > 0 && (!minWords || words >= minWords) && (!maxWords || words <= maxWords)
      );

      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea
            rows={5}
            className={`mirrored-field-control essay-textarea ${currentStatusClass}`}
            value={currentValue}
            placeholder="Write directly, or jot 2–3 messy bullet points and tap 'Polish my bullets' below…"
            onChange={(e) => applyValueToActiveField(e.target.value, false, false, false)}
          />
          <div className="word-counter-row">
            <span
              className={`word-count-pill ${isOverLimit ? 'over' : isInRange ? 'ok' : ''}`}
            >
              {words} word{words === 1 ? '' : 's'}
              {minWords && maxWords
                ? ` • target ${minWords}–${maxWords}`
                : maxWords
                  ? ` / ${maxWords} max`
                  : ''}
            </span>
            {currentValue && (
              <button
                type="button"
                className="essay-clear-link"
                onClick={clearActiveField}
              >
                Clear
              </button>
            )}
          </div>

          <div className="essay-quick-actions">
            <button
              type="button"
              className="field-suggest-pill"
              disabled={isAskingAi}
              onClick={() =>
                void sendFieldChat(
                  currentValue.trim().length > 10
                    ? 'Polish my bullet points into a natural, heartfelt answer'
                    : 'Draft a warm, specific answer using my background'
                )
              }
            >
              <Wand2 size={12} />
              <span>
                {currentValue.trim().length > 10 ? 'Polish my bullets' : 'Draft with FormBuddy'}
              </span>
            </button>
            {currentValue.trim().length > 35 && (
              <>
                <button
                  type="button"
                  className="field-suggest-pill muted"
                  disabled={isAskingAi}
                  onClick={() => void sendFieldChat('Make it shorter and tighter')}
                >
                  <span>✂️ Shorter</span>
                </button>
                <button
                  type="button"
                  className="field-suggest-pill muted"
                  disabled={isAskingAi}
                  onClick={() => void sendFieldChat('Make it warmer and more personal')}
                >
                  <span>💛 Warmer</span>
                </button>
              </>
            )}
          </div>

          <label className="story-optin-row">
            <input
              type="checkbox"
              checked={shareStoryNotes}
              onChange={(e) => setShareStoryNotes(e.target.checked)}
            />
            <span>Use my Story Bank notes for this draft (contact info stays private)</span>
          </label>
        </div>
      );
    }

    if (isCheckable) {
      const isChecked = Boolean(currentValue);
      return (
        <button
          type="button"
          className={`mirrored-check-btn ${isChecked ? 'checked' : ''}`}
          onClick={() => applyValueToActiveField(isChecked ? '' : 'true', false, false, false)}
        >
          <span>{isChecked ? `Selected: ${currentField.label}` : `Select "${currentField.label}"`}</span>
          <span>{isChecked ? '✓ On' : 'Off'}</span>
        </button>
      );
    }

    const inputType = ['email', 'tel', 'date', 'number', 'url', 'password'].includes(
      currentField.type
    )
      ? currentField.type
      : 'text';

    return (
      <div className="mirrored-input-row">
        <input
          type={inputType}
          className={`mirrored-field-control ${currentStatusClass}`}
          value={currentValue}
          placeholder={`Type ${currentField.label}…`}
          onChange={(e) => applyValueToActiveField(e.target.value, false, false, false)}
          onBlur={(e) => {
            if (e.target.value.trim()) {
              applyValueToActiveField(e.target.value, false, true, saveToMyInfo);
            }
          }}
        />
        {currentValue && (
          <button
            type="button"
            className="mirrored-clear-btn"
            aria-label="Clear field"
            title="Clear"
            onClick={clearActiveField}
          >
            <X size={14} />
          </button>
        )}
      </div>
    );
  };

  const isImmersive = fullScreen && (isDesktopSplit || activePane === 'form');
  const hidePagerForKeyboard = isKeyboardOpen && activePane === 'assistant';
  const showSampleBanner = isPractice && vault.length < 3;

  return (
    <div
      className={`workspace-screen ${isImmersive ? 'immersive-fullscreen' : ''} ${
        isDesktopSplit ? 'desktop-split-mode' : ''
      }`}
      style={{ padding: isImmersive ? 0 : '4px 0 0', gap: 0 }}
    >
      {/* Mobile-Only Top Sliding Segmented Pager Bar (Desktop renders side-by-side!) */}
      {!isDesktopSplit && !isImmersive && !hidePagerForKeyboard && (
        <div className="horizontal-pager-bar">
          <div className={`pager-segmented-track ${activePane === 'assistant' ? 'right' : ''}`}>
            <span className="pager-slider-thumb" aria-hidden="true" />
            <button
              type="button"
              className={`pager-pill ${activePane === 'form' ? 'active' : ''}`}
              data-haptic="custom"
              onClick={() => switchPane('form')}
            >
              <FileText size={14} />
              <span>
                Form {totalFields > 0 ? `(${filledCount}/${totalFields})` : ''}
              </span>
            </button>
            <button
              type="button"
              className={`pager-pill ${activePane === 'assistant' ? 'active' : ''}`}
              data-haptic="custom"
              onClick={() => switchPane('assistant')}
            >
              <Sparkles size={14} />
              <span>
                FormBuddy
                {currentField
                  ? ` • #${activeIdx + 1}`
                  : remainingCount > 0
                    ? ` • ${remainingCount} left`
                    : ''}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Calm Final Check Modal Overlay */}
      {showFinalCheck && (
        <div className="final-check-overlay" onClick={() => setShowFinalCheck(false)}>
          <div className="final-check-card" onClick={(e) => e.stopPropagation()}>
            <div className="final-check-icon">
              <CheckCircle2 size={28} />
            </div>
            <h2>Calm Final Check</h2>
            <p className="final-check-note" style={{ margin: 0 }}>
              Take a quick breath and review before you submit. FormBuddy <strong>never</strong> clicks Submit for you.
            </p>

            <div className="final-check-stats">
              <div className="stat-line">
                <span className="dot-green" />
                <span>
                  <strong>{verifiedCount}</strong> verified from your info / typed by you
                </span>
              </div>
              <div className="stat-line">
                <span className="dot-amber" />
                <span>
                  <strong>{aiDraftCount}</strong> AI draft{aiDraftCount === 1 ? '' : 's'} to double-check
                </span>
              </div>
              {fileFields.length > 0 && (
                <div className="stat-line">
                  <span className="dot-sky" />
                  <span>
                    <strong>{fileFields.length - missingFileCount}/{fileFields.length}</strong> file upload
                    {fileFields.length === 1 ? '' : 's'} attached
                    {missingFileCount > 0 ? ' (attach on form)' : ' ✓'}
                  </span>
                </div>
              )}
              {remainingCount > missingFileCount && (
                <div className="stat-line">
                  <span className="dot-gray" />
                  <span>
                    <strong>{remainingCount - missingFileCount}</strong> box
                    {remainingCount - missingFileCount === 1 ? '' : 'es'} still empty
                  </span>
                </div>
              )}
            </div>

            <div className="final-check-actions">
              {aiDraftCount > 0 && (
                <button
                  type="button"
                  className="btn-amber-outline"
                  onClick={jumpToNextAmberDraft}
                >
                  Double-check Amber AI Draft{aiDraftCount === 1 ? '' : 's'} ({aiDraftCount})
                </button>
              )}
              <button
                type="button"
                className="card-cta-btn"
                style={{ marginTop: 0, background: '#10b981' }}
                onClick={goToSubmitButton}
              >
                <span>Looks Good — Jump to Submit Button</span>
                <ArrowRight size={15} />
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

      {/* Main Viewport: Horizontal 2-Pane Slider on Mobile, True Side-by-Side Split on Desktop! */}
      <div className="horizontal-viewport">
        {toastMsg && (
          <div className="floating-toast">
            <span>{toastMsg}</span>
            <button
              type="button"
              className="mini-icon-btn"
              style={{ color: '#cbd5e1' }}
              onClick={() => setToastMsg(null)}
            >
              <X size={15} />
            </button>
          </div>
        )}

        <div
          className={`horizontal-track ${
            !isDesktopSplit && activePane === 'assistant' ? 'show-assistant' : ''
          }`}
        >
          {/* ==================== PANE 1: FLOATING FORM CARD ==================== */}
          <div
            className={`horizontal-pane form-pane ${
              isDesktopSplit || activePane === 'form' ? 'is-active-pane' : 'is-inactive-pane'
            } ${isImmersive ? 'immersive-pane' : ''}`}
          >
            {isImmersive && (
              <div className="fullscreen-floating-bar">
                {isLiveUrl && (
                  <button
                    type="button"
                    className="fullscreen-exit-pill"
                    aria-label="Toggle page zoom"
                    onClick={() =>
                      setPageZoom((z) => (z === 1 ? 0.75 : z === 0.75 ? 0.5 : 1))
                    }
                  >
                    <span>{Math.round(pageZoom * 100)}%</span>
                  </button>
                )}
                <button
                  type="button"
                  className="fullscreen-exit-pill"
                  aria-label="Exit full screen"
                  onClick={() => onFullScreenChange(false)}
                >
                  <Minimize2 size={13} />
                  <span>Exit</span>
                </button>
              </div>
            )}

            {/* Instant 1-Tap Sample Student Banner for Practice Mode visitors! */}
            {showSampleBanner && !isImmersive && (
              <div className={`practice-sample-bar ${useSampleProfile ? 'active' : ''}`}>
                {useSampleProfile ? (
                  <>
                    <span>
                      <strong>Demo Profile Active</strong> (Maya Chen) — safe sandbox, won&apos;t touch your real My Info.
                    </span>
                    <button
                      type="button"
                      className="practice-sample-btn secondary"
                      onClick={() => {
                        setUseSampleProfile(false);
                        setToastMsg('Switched back to your real My Info.');
                        window.setTimeout(() => setToastMsg(null), 2200);
                      }}
                    >
                      Use My Info
                    </button>
                  </>
                ) : (
                  <>
                    <span>
                      <strong>Want instant magic?</strong> Try auto-filling with a sample student profile (zero typing).
                    </span>
                    <button
                      type="button"
                      className="practice-sample-btn"
                      onClick={() => {
                        hapticSuccess();
                        setUseSampleProfile(true);
                        const root = getFormRoot();
                        if (root) void triggerFillFormNow(root, DEMO_SAMPLE_VAULT);
                      }}
                    >
                      <Zap size={13} />
                      <span>Auto-Fill with Sample Student</span>
                    </button>
                  </>
                )}
              </div>
            )}

            {isSpaPortal && !isImmersive && (
              <div className="spa-notice-bar">
                <Laptop size={14} style={{ flexShrink: 0 }} />
                <span>
                  Modern portal detected — for live login &amp; interactive controls, open this link in Chrome with the FormBuddy Side Panel extension.
                </span>
              </div>
            )}

            <div className={`subject-card-frame ${expanded ? 'expanded' : ''}`}>
              {!isImmersive && (
                <div className="subject-card-header">
                  <div className="domain-pill">
                    <Lock size={12} style={{ flexShrink: 0 }} />
                    <span>{domain}</span>
                  </div>
                  <div className="subject-card-actions">
                    <button
                      type="button"
                      className="header-fill-pill"
                      disabled={isLoadingPage || isAiScanning}
                      onClick={() => void triggerFillFormNow()}
                    >
                      <Zap size={13} />
                      <span>{isAiScanning ? 'Filling…' : hasAttemptedFill ? 'Re-Fill' : 'Auto-Fill'}</span>
                    </button>
                    {isLiveUrl && (
                      <button
                        type="button"
                        className="mini-icon-btn"
                        aria-label="Rescan form"
                        title="Rescan form"
                        onClick={() => {
                          const root = getFormRoot();
                          if (root) passiveScanRoot(root);
                        }}
                      >
                        <RefreshCw size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label={expanded ? 'Exit full screen' : 'Full screen'}
                      title={expanded ? 'Exit full screen' : 'Full screen'}
                      onClick={() => onFullScreenChange(!expanded)}
                    >
                      {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                  </div>
                </div>
              )}

              <div
                className="subject-card-scroll"
                style={
                  isLiveUrl
                    ? {
                        padding: 0,
                        overflow: pageZoom < 1 ? 'auto' : 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        position: 'relative',
                      }
                    : { paddingBottom: 120 }
                }
                onInput={(e) => {
                  if (!isLiveUrl && formRef.current) {
                    syncManualInputFromDom(e.target, formRef.current);
                  }
                }}
                onChange={(e) => {
                  if (!isLiveUrl && formRef.current) {
                    syncManualInputFromDom(e.target, formRef.current);
                  }
                }}
                onFocusCapture={(e) => {
                  if (!isLiveUrl) handleFieldFocusFromPage(e.target);
                }}
                onBlurCapture={() => {
                  if (!isLiveUrl) handleFieldBlurFromPage();
                }}
              >
                {isLiveUrl && url ? (
                  loadError ? (
                    <div style={{ padding: 24, color: '#475569', fontSize: '0.9rem' }}>
                      <strong style={{ color: '#0f172a', display: 'block', marginBottom: 6 }}>
                        Couldn&apos;t preview this page directly
                      </strong>
                      <p style={{ margin: '0 0 12px', lineHeight: 1.5 }}>{loadError}</p>
                      <p style={{ margin: 0, fontSize: '0.82rem' }}>
                        Tip: Use the <strong>FormBuddy Chrome Extension</strong> to fill any protected portal directly in your browser, or paste questions into <strong>Q&amp;A Copy-Pack</strong>.
                      </p>
                    </div>
                  ) : proxyHtml ? (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        flex: 1,
                        position: 'relative',
                        overflow: pageZoom < 1 ? 'auto' : 'hidden',
                      }}
                    >
                      <iframe
                        ref={iframeRef}
                        title={domain}
                        srcDoc={proxyHtml}
                        /* SECURITY: NO allow-scripts! Untrusted scripts stripped so parent localStorage is 100% isolated */
                        sandbox="allow-forms allow-same-origin"
                        onLoad={handleIframeLoad}
                        style={{
                          width: `${100 / pageZoom}%`,
                          height: `${100 / pageZoom}%`,
                          transform: pageZoom < 1 ? `scale(${pageZoom})` : undefined,
                          transformOrigin: 'top left',
                          border: 'none',
                          background: '#ffffff',
                          display: 'block',
                        }}
                      />
                    </div>
                  ) : (
                    <div style={{ padding: 24, color: '#64748b', fontSize: '0.9rem' }}>
                      Loading {domain}…
                    </div>
                  )
                ) : (
                  <DemoPortal
                    formRef={formRef}
                    practiceKind={practiceFormId}
                    onSwitchPracticeKind={onSwitchPracticeKind}
                    onManualSubmitted={() =>
                      onBackToChatWithNote(
                        `🎉 Awesome! You completed and submitted the practice form on ${domain}.`
                      )
                    }
                  />
                )}
              </div>
            </div>

            {/* Clean Mobile-Only Bottom Action Dock (Never covers bottom inputs or duplicates sample CTA!) */}
            {!isDesktopSplit && !hasAttemptedFill && !(showSampleBanner && !useSampleProfile) && (
              <div className="compact-form-dock">
                <FormBuddyMascot size={30} mood="excited" />
                <div className="compact-dock-text">
                  <strong>Ready to fill together?</strong>
                  <span>Tap once to fill your saved info</span>
                </div>
                <button
                  type="button"
                  className="compact-dock-cta"
                  disabled={isLoadingPage || isAiScanning}
                  onClick={() => void triggerFillFormNow()}
                >
                  <Zap size={13} />
                  <span>{isAiScanning ? 'Filling…' : 'Fill Now'}</span>
                </button>
              </div>
            )}

            {!isDesktopSplit && hasAttemptedFill && (
              <div className="compact-form-dock">
                <FormBuddyMascot size={32} mood={mascotMood} />
                <div className="compact-dock-text">
                  <strong>
                    {remainingCount === 0
                      ? `All ${totalFields} boxes ready!`
                      : `${filledCount}/${totalFields} filled`}
                  </strong>
                  <span>
                    {remainingCount > 0
                      ? `${remainingCount} left${aiDraftCount > 0 ? ` • ${aiDraftCount} draft` : ''}`
                      : 'Tap Review to double-check'}
                  </span>
                </div>
                {canUndoBatch && (
                  <button
                    type="button"
                    className="mascot-undo-btn"
                    onClick={handleUndoLastBatch}
                  >
                    <RotateCcw size={12} />
                    <span>Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  className="compact-dock-cta"
                  onClick={() =>
                    remainingCount === 0 ? setShowFinalCheck(true) : switchPane('assistant')
                  }
                >
                  <span>{remainingCount === 0 ? 'Review' : 'Finish'}</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            )}
          </div>

          {/* ==================== PANE 2: CALM FORM-BUDDY ASSISTANT ==================== */}
          <div
            className={`horizontal-pane assistant-pane ${
              isDesktopSplit || activePane === 'assistant' ? 'is-active-pane' : 'is-inactive-pane'
            }`}
            aria-hidden={!isDesktopSplit && activePane !== 'assistant'}
          >
            <div className="assistant-shell">
              <div className={`assistant-column ${isKeyboardOpen ? 'keyboard-compact' : ''}`}>
                {/* Segmented Traffic-Light Progress Bar + Step Jump Trigger */}
                {totalFields > 0 && (
                  <div className="progress-header-card">
                    <div className="progress-top-row">
                      <button
                        type="button"
                        className="num-nav-btn"
                        aria-label="Previous box"
                        onClick={() => selectFieldIndex(activeIdx - 1, undefined, undefined, isDesktopSplit)}
                      >
                        <ChevronLeft size={16} />
                      </button>

                      <button
                        type="button"
                        className="progress-jump-trigger"
                        onClick={() => setShowJumpSheet((v) => !v)}
                      >
                        <ListChecks size={14} color="#4f46e5" />
                        <span>
                          Box <strong>#{activeIdx + 1}</strong> of {totalFields}
                          {aiDraftCount > 0 ? ` • ${aiDraftCount} AI draft${aiDraftCount === 1 ? '' : 's'}` : ''}
                        </span>
                        <ChevronDown size={14} />
                      </button>

                      <button
                        type="button"
                        className="num-nav-btn"
                        aria-label="Next box"
                        onClick={() => selectFieldIndex(activeIdx + 1, undefined, undefined, isDesktopSplit)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>

                    {/* Visual Traffic-Light Segmented Bar */}
                    <div
                      className="traffic-bar-track"
                      role="button"
                      tabIndex={0}
                      title="Tap to jump to any question"
                      onClick={() => setShowJumpSheet((v) => !v)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setShowJumpSheet((v) => !v);
                      }}
                    >
                      {allFields.map((f, idx) => {
                        const m = mappingBySelector.get(f.selector);
                        const segCls =
                          idx === activeIdx
                            ? 'active'
                            : !m
                              ? f.isFileUpload
                                ? 'file'
                                : 'empty'
                              : m.is_ai_generated
                                ? 'ai'
                                : 'vault';
                        return <span key={f.selector} className={`traffic-seg ${segCls}`} />;
                      })}
                    </div>

                    {/* Collapsible Jump Sheet showing every box by plain label */}
                    {showJumpSheet && (
                      <div className="jump-sheet-list">
                        {allFields.map((f, idx) => {
                          const m = mappingBySelector.get(f.selector);
                          const dotCls = !m
                            ? f.isFileUpload
                              ? 'dot-sky'
                              : 'dot-gray'
                            : m.is_ai_generated
                              ? 'dot-amber'
                              : 'dot-green';
                          return (
                            <button
                              key={f.selector}
                              type="button"
                              className={`jump-sheet-row ${idx === activeIdx ? 'active' : ''}`}
                              onClick={() => {
                                selectFieldIndex(idx, undefined, undefined, isDesktopSplit);
                                setShowJumpSheet(false);
                              }}
                            >
                              <span className={dotCls} />
                              <span className="jump-row-num">#{idx + 1}</span>
                              <span className="jump-row-label">{f.label}</span>
                              <span className="jump-row-status">
                                {m
                                  ? m.is_ai_generated
                                    ? 'AI draft'
                                    : 'Done'
                                  : f.isFileUpload
                                    ? 'Upload'
                                    : 'Empty'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Calm Single-Focus Question Card */}
                <div className={`question-story-card ${isKeyboardOpen ? 'keyboard-open' : ''}`}>
                  {totalFields === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b' }}>
                      <FormBuddyMascot size={56} mood="idle" />
                      <p style={{ fontWeight: 700, color: '#0f172a', margin: '10px 0 4px' }}>
                        Waiting for form boxes…
                      </p>
                      <p style={{ fontSize: '0.82rem', margin: 0 }}>
                        Open the form and tap Auto-Fill whenever you&apos;re ready.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Reassuring Completion Banner -> Opens Calm Final Check! */}
                      {remainingCount === 0 && (
                        <div className="celebrate-banner">
                          <span>
                            🎉 All {totalFields} boxes ready
                            {aiDraftCount > 0 ? ` (${aiDraftCount} draft${aiDraftCount === 1 ? '' : 's'} to peek)` : '!'}
                          </span>
                          <button
                            type="button"
                            className="celebrate-btn"
                            onClick={() => setShowFinalCheck(true)}
                          >
                            Final Check →
                          </button>
                        </div>
                      )}

                      {currentField && guidance && (
                        <>
                          <div
                            key={currentField.selector}
                            className={`pinned-question-zone question-slide-body dir-${fieldNavDir}`}
                          >
                            <div className="question-speech-box">
                              <div className="question-speech-title">
                                <FormBuddyMascot size={26} mood={mascotMood} />
                                <span className="q-num-circle">#{activeIdx + 1}</span>
                                <span className="q-label-text">
                                  {currentField.label}
                                  {currentField.required ? ' *' : ''}
                                </span>
                                {currentStatusClass !== 'empty' && (
                                  <span
                                    className={`mirrored-status-tag ${currentStatusClass}`}
                                    style={{ marginLeft: 'auto' }}
                                  >
                                    {currentStatusClass === 'vault'
                                      ? 'Verified ✓'
                                      : currentStatusClass === 'file'
                                        ? 'Upload'
                                        : 'AI draft'}
                                  </span>
                                )}
                              </div>

                              {/* Auto-Surfaced ELI5 Jargon Card for Scary Bureaucratic Fields! */}
                              {guidance.isJargon ? (
                                <div className="eli5-inline-card">
                                  <div className="eli5-card-head">
                                    <HelpCircle size={13} />
                                    <span>Plain-English Translator</span>
                                  </div>
                                  <div>{guidance.explanation}</div>
                                  {guidance.normalChoice && (
                                    <div className="eli5-sub-tip">
                                      <strong>What most students pick:</strong> {guidance.normalChoice}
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

                              {/* Hero Answer Box */}
                              <div className="mirrored-field-box">{renderMirroredControl()}</div>
                            </div>
                          </div>

                          {/* Contextual Helper Chips & Per-Field Mini-Chat */}
                          <div className="field-chat-thread">
                            {activeFieldMessages.length === 0 ? (
                              !currentField.isFileUpload && (
                                <div className="field-quick-suggest-row">
                                  {!isEssayField && (
                                    <button
                                      type="button"
                                      className="field-suggest-pill"
                                      disabled={isAskingAi}
                                      onClick={() =>
                                        void sendFieldChat(
                                          currentField.type === 'radio_group' ||
                                            currentField.type === 'aria_radio_group' ||
                                            currentField.type === 'checkbox_group' ||
                                            currentField.tagName === 'select'
                                            ? 'Suggest the best choice for me and explain why briefly'
                                            : 'Suggest the best answer for this box'
                                        )
                                      }
                                    >
                                      <Sparkles size={12} />
                                      <span>Suggest answer</span>
                                    </button>
                                  )}
                                  {!guidance.isJargon && (
                                    <button
                                      type="button"
                                      className="field-suggest-pill muted"
                                      disabled={isAskingAi}
                                      onClick={() =>
                                        void sendFieldChat('Explain what this box means like I am 5')
                                      }
                                    >
                                      <HelpCircle size={12} />
                                      <span>Explain like I&apos;m 5</span>
                                    </button>
                                  )}
                                </div>
                              )
                            ) : (
                              activeFieldMessages.map((msg) => (
                                <div
                                  key={msg.id}
                                  className={`field-chat-msg ${msg.role}`}
                                >
                                  <div className="field-chat-bubble">
                                    {msg.role === 'assistant' && (
                                      <div className="field-chat-sender">
                                        <FormBuddyMascot size={18} mood="idle" />
                                        <span>FormBuddy</span>
                                      </div>
                                    )}
                                    <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>

                                    {msg.filledValue && (
                                      <div className="field-chat-filled-row">
                                        <span className="field-filled-pill">
                                          <Check size={11} />
                                          <span>Updated #{activeIdx + 1}</span>
                                        </span>
                                        <button
                                          type="button"
                                          className="field-undo-pill"
                                          onClick={() =>
                                            applyValueToActiveField(
                                              msg.previousValue ?? '',
                                              false,
                                              false,
                                              false
                                            )
                                          }
                                        >
                                          <RotateCcw size={10} />
                                          <span>Undo</span>
                                        </button>
                                      </div>
                                    )}

                                    {msg.savedLabel && (
                                      <div className="field-saved-pill">
                                        <Bookmark size={10} />
                                        <span>Saved to My Info: {msg.savedLabel}</span>
                                      </div>
                                    )}

                                    {msg.conflict && (
                                      <div className="conflict-flag-card">
                                        <div className="conflict-flag-head">
                                          <AlertTriangle size={13} />
                                          <span>Saved info conflict protected</span>
                                        </div>
                                        {msg.conflictResolved ? (
                                          <div className="conflict-resolved-note">
                                            {msg.conflictResolved === 'replaced'
                                              ? `✓ Replaced original "${msg.conflict.existingLabel}".`
                                              : `✓ Kept both — saved as "${msg.conflict.datedLabel}".`}
                                          </div>
                                        ) : (
                                          <>
                                            {msg.peekedOld && (
                                              <div className="conflict-peek-box">
                                                Previous value (on-device only):{' '}
                                                <strong>{msg.conflict.existingValue}</strong>
                                              </div>
                                            )}
                                            <div className="conflict-flag-actions">
                                              <button
                                                type="button"
                                                className="conflict-btn keep"
                                                onClick={() =>
                                                  updateFieldChatMsg(
                                                    currentField.selector,
                                                    msg.id,
                                                    (m) => ({ ...m, conflictResolved: 'kept' })
                                                  )
                                                }
                                              >
                                                Keep both
                                              </button>
                                              <button
                                                type="button"
                                                className="conflict-btn replace"
                                                onClick={() => {
                                                  onResolveVaultConflict(
                                                    msg.conflict!.existingKey,
                                                    msg.conflict!.datedKey,
                                                    msg.conflict!.newValue
                                                  );
                                                  updateFieldChatMsg(
                                                    currentField.selector,
                                                    msg.id,
                                                    (m) => ({ ...m, conflictResolved: 'replaced' })
                                                  );
                                                }}
                                              >
                                                Replace original
                                              </button>
                                              <button
                                                type="button"
                                                className="conflict-btn peek"
                                                onClick={() =>
                                                  updateFieldChatMsg(
                                                    currentField.selector,
                                                    msg.id,
                                                    (m) => ({ ...m, peekedOld: !m.peekedOld })
                                                  )
                                                }
                                              >
                                                <Eye size={11} />
                                                <span>{msg.peekedOld ? 'Hide' : 'Peek old'}</span>
                                              </button>
                                            </div>
                                          </>
                                        )}
                                      </div>
                                    )}

                                    {msg.suggestedChips && msg.suggestedChips.length > 0 && (
                                      <div className="field-chat-chips">
                                        {msg.suggestedChips.map((chip) => (
                                          <button
                                            key={chip}
                                            type="button"
                                            className="field-suggest-pill"
                                            disabled={isAskingAi}
                                            onClick={() => void sendFieldChat(chip)}
                                          >
                                            <span>{chip}</span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))
                            )}

                            {isAskingAi && (
                              <div className="field-chat-msg assistant">
                                <div className="field-chat-bubble thinking">
                                  FormBuddy is thinking…
                                </div>
                              </div>
                            )}
                            <div ref={fieldChatEndRef} />
                          </div>

                          {/* Simple Footer with Always-Reachable Final Check */}
                          <div className="simple-card-footer">
                            <button
                              type="button"
                              className="tray-chip"
                              onClick={showActiveFieldOnForm}
                            >
                              <Eye size={12} />
                              <span>Show</span>
                            </button>

                            <div className="simple-card-footer-right">
                              {filledCount > 0 && remainingCount > 0 && (
                                <button
                                  type="button"
                                  className="tray-chip accent"
                                  onClick={() => setShowFinalCheck(true)}
                                >
                                  <ShieldCheck size={13} />
                                  <span>Review</span>
                                </button>
                              )}

                              <button
                                type="button"
                                className={`tray-chip ${showMoreTools ? 'accent' : ''}`}
                                aria-expanded={showMoreTools}
                                aria-label="More options"
                                onClick={() => setShowMoreTools((v) => !v)}
                              >
                                <MoreHorizontal size={14} />
                                <span>More</span>
                              </button>

                              {remainingCount > 0 ? (
                                <button
                                  type="button"
                                  className="simple-next-btn"
                                  onClick={jumpToNextEmpty}
                                >
                                  <span>Next</span>
                                  <ArrowRight size={13} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="simple-next-btn done"
                                  onClick={() => setShowFinalCheck(true)}
                                >
                                  <ShieldCheck size={14} />
                                  <span>Final Check</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Collapsible Extra Tools */}
                          {showMoreTools && (
                            <div className="more-tools-drawer">
                              {(prevField || nextField) && (
                                <div className="more-tools-section">
                                  <span className="more-tools-label">Nearby boxes</span>
                                  <div className="neighborhood-map compact">
                                    {prevField && (
                                      <button
                                        type="button"
                                        className="mm-row"
                                        onClick={() =>
                                          selectFieldIndex(activeIdx - 1, undefined, undefined, isDesktopSplit)
                                        }
                                      >
                                        <span>↑ Before:</span>
                                        <strong>
                                          #{activeIdx} {prevField.label}
                                        </strong>
                                      </button>
                                    )}
                                    {nextField && (
                                      <button
                                        type="button"
                                        className="mm-row"
                                        onClick={() =>
                                          selectFieldIndex(activeIdx + 1, undefined, undefined, isDesktopSplit)
                                        }
                                      >
                                        <span>↓ After:</span>
                                        <strong>
                                          #{activeIdx + 2} {nextField.label}
                                        </strong>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="more-tools-chips">
                                <button
                                  type="button"
                                  className="tray-chip accent"
                                  onClick={() => {
                                    setShowMoreTools(false);
                                    onOpenMyInfo();
                                  }}
                                >
                                  <BookUser size={12} />
                                  <span>My Info →</span>
                                </button>

                                {!isEssayField && !currentField.isFileUpload && !isPractice && (
                                  <button
                                    type="button"
                                    className={`tray-chip ${saveToMyInfo ? 'save-on' : ''}`}
                                    aria-pressed={saveToMyInfo}
                                    onClick={() => setSaveToMyInfo((v) => !v)}
                                  >
                                    <Bookmark size={11} />
                                    <span>{saveToMyInfo ? 'Remember: On' : 'Remember: Off'}</span>
                                  </button>
                                )}

                                {canUndoBatch && (
                                  <button
                                    type="button"
                                    className="tray-chip"
                                    onClick={handleUndoLastBatch}
                                  >
                                    <RotateCcw size={12} />
                                    <span>Undo last fill</span>
                                  </button>
                                )}

                                {currentMapping && !currentField.isFileUpload && (
                                  <button
                                    type="button"
                                    className="tray-chip"
                                    style={{
                                      color: '#b91c1c',
                                      borderColor: '#fecaca',
                                      background: '#fef2f2',
                                    }}
                                    onClick={clearActiveField}
                                  >
                                    <X size={12} />
                                    <span>Clear box</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>

                {/* PII Guardrail Alert on Ask Bar */}
                {fieldPiiBlocked && (
                  <div className="field-pii-alert">
                    <ShieldAlert size={14} style={{ flexShrink: 0 }} />
                    <span>{fieldPiiBlocked}</span>
                    <button
                      type="button"
                      className="mini-icon-btn"
                      onClick={() => setFieldPiiBlocked(null)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                {/* Clearly Secondary "Ask FormBuddy" Helper Bar */}
                <form
                  className={`ask-formfilla-bar secondary-ask-bar ${isAskingAi ? 'is-thinking-aura' : ''}`}
                  onSubmit={(e) => void handleAskSubmit(e)}
                >
                  <span className="ask-formfilla-badge">
                    <Sparkles size={12} />
                    <span>Ask</span>
                  </span>
                  <input
                    type="text"
                    value={askText}
                    disabled={isAskingAi}
                    onChange={(e) => {
                      if (fieldPiiBlocked) setFieldPiiBlocked(null);
                      setAskText(e.target.value);
                    }}
                    placeholder={
                      isAskingAi
                        ? 'FormBuddy is thinking…'
                        : 'Ask for wording help or ELI5…'
                    }
                  />
                  <button
                    type="submit"
                    className="composer-send-btn ask-send-btn"
                    disabled={!askText.trim() || isAskingAi}
                    aria-label="Ask FormBuddy"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
