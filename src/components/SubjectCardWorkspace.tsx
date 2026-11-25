import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookUser,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  applyBottomClearance,
  applyHydratedMappings,
  clearFieldNumberBadges,
  clearInputValue,
  detectLoginWall,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
  syncFieldNumberBadges,
  type FieldBadgeStatus,
  type FocusedFieldActionOptions,
} from '../engine/domBridge';
import { resolveUserFieldInput, runLayer2CoPilot } from '../services/aiCopilot';
import { formatValueForField, getFieldGuidance } from '../services/fieldHelpers';
import { runLayer1Matcher } from '../services/layer1Matcher';
import { hydrateFieldMappings, hydrateTokenString } from '../services/tokenizer';
import { getEffectiveApiKey } from '../services/vault';
import type {
  AppSettings,
  HydratedFieldMapping,
  ScrapedField,
  VaultEntry,
} from '../types/copilot';
import { DemoPortal } from './DemoPortal';
import { FormFillaMascot, type MascotMood } from './FormFillaMascot';

export interface WorkspaceFormSnapshot {
  hasAttemptedFill: boolean;
  totalFields: number;
  filledCount: number;
  missingFields: ScrapedField[];
}

interface SubjectCardWorkspaceProps {
  threadId: string;
  domain: string;
  url?: string;
  autoFillOnOpen: boolean;
  vault: VaultEntry[];
  settings: AppSettings;
  savedFormValues: Record<string, { value: string; isAi: boolean }>;
  onFormValuesChange: (values: Record<string, { value: string; isAi: boolean }>) => void;
  onSaveToMyInfo: (key: string, label: string, value: string) => void;
  onProgressChange: (filledCount: number, totalCount: number) => void;
  onSnapshotChange: (snapshot: WorkspaceFormSnapshot) => void;
  onLoginWallDetected: (domain: string) => void;
  onBackToChatWithNote: (note: string) => void;
}

function getElementSelector(el: HTMLElement): string | null {
  const id = el.getAttribute('id');
  if (id) return `#${CSS.escape(id)}`;
  const name = el.getAttribute('name');
  if (name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;
  const idx = el.getAttribute('data-copilot-idx');
  if (idx) return `${el.tagName.toLowerCase()}[data-copilot-idx="${idx}"]`;
  return null;
}

function looksLikeFillNowCommand(text: string): boolean {
  return /\b(fill\s+(my|the|this)?\s*form(\s+right\s+now|\s+now)?|auto[\s-]?fill(\s+now)?)\b/i.test(
    text.trim()
  );
}

export const SubjectCardWorkspace: React.FC<SubjectCardWorkspaceProps> = ({
  threadId,
  domain,
  url,
  autoFillOnOpen,
  vault,
  settings,
  savedFormValues,
  onFormValuesChange,
  onSaveToMyInfo,
  onProgressChange,
  onSnapshotChange,
  onLoginWallDetected,
  onBackToChatWithNote,
}) => {
  const isLiveUrl = Boolean(url);
  const formRef = useRef<HTMLFormElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; locked?: 'h' | 'v' } | null>(null);
  const bubbleStripRef = useRef<HTMLDivElement | null>(null);
  const bubbleBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [activePane, setActivePane] = useState<'form' | 'assistant'>('form');
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDraggingPane, setIsDraggingPane] = useState(false);
  const [fieldNavDir, setFieldNavDir] = useState<'next' | 'prev'>('next');
  const [proxyHtml, setProxyHtml] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(isLiveUrl);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [isAskingAi, setIsAskingAi] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const [hasAttemptedFill, setHasAttemptedFill] = useState(false);
  const [bubbleDismissed, setBubbleDismissed] = useState(false);
  const [canUndoBatch, setCanUndoBatch] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [allFields, setAllFields] = useState<ScrapedField[]>([]);
  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [focusedSelector, setFocusedSelector] = useState<string | null>(null);

  const [askText, setAskText] = useState('');
  const [saveToMyInfo, setSaveToMyInfo] = useState(true);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [showInfoPicker, setShowInfoPicker] = useState(false);
  const [infoSearch, setInfoSearch] = useState('');

  const isApplyingRef = useRef(false);
  const lastBatchSelectorsRef = useRef<string[]>([]);
  const autoFillConsumedRef = useRef(false);

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onFormValuesChangeRef = useRef(onFormValuesChange);
  onFormValuesChangeRef.current = onFormValuesChange;
  const onSnapshotChangeRef = useRef(onSnapshotChange);
  onSnapshotChangeRef.current = onSnapshotChange;
  const onLoginWallDetectedRef = useRef(onLoginWallDetected);
  onLoginWallDetectedRef.current = onLoginWallDetected;

  const vaultRef = useRef<VaultEntry[]>(vault);
  vaultRef.current = vault;
  const allFieldsRef = useRef<ScrapedField[]>([]);
  allFieldsRef.current = allFields;
  const appliedMappingsRef = useRef<HydratedFieldMapping[]>([]);
  appliedMappingsRef.current = appliedMappings;
  const activeIdxRef = useRef<number>(0);
  activeIdxRef.current = activeIdx;
  const focusedSelectorRef = useRef<string | null>(null);
  focusedSelectorRef.current = focusedSelector;
  const activePaneRef = useRef<'form' | 'assistant'>('form');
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
      for (const m of mappingsList) {
        statusMap.set(m.selector, m.is_ai_generated ? 'ai' : 'vault');
      }

      const targetFocusSel =
        focusedSelOverride !== undefined ? focusedSelOverride : focusedSelectorRef.current;

      let focusedAction: FocusedFieldActionOptions | null = null;
      if (targetFocusSel && activePaneRef.current === 'form') {
        const fIdx = fieldsList.findIndex((f) => f.selector === targetFocusSel);
        if (fIdx >= 0) {
          const field = fieldsList[fIdx];
          const isFilled = statusMap.has(field.selector);
          let quickFillLabel: string | undefined;

          if (!isFilled) {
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
            onClear: isFilled ? (sel) => clearFieldHandlerRef.current(sel) : undefined,
          };
        }
      }

      syncFieldNumberBadges(root, fieldsList, statusMap, selectedSelector, focusedAction);
    },
    []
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
        missingFields: missing,
      });
    },
    []
  );

  const persistSnapshotFromDom = useCallback((root: ParentNode) => {
    if (isApplyingRef.current) return;
    const inputs = Array.from(
      root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]), textarea, select'
      )
    );
    const snapshot: Record<string, { value: string; isAi: boolean }> = {};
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
    onFormValuesChangeRef.current(snapshot);
  }, []);

  // Keep badges and focused-input pill in sync whenever fields, mappings, focus, or layout change
  useEffect(() => {
    if (activePane === 'assistant' && focusedSelector !== null) {
      setFocusedSelector(null);
      focusedSelectorRef.current = null;
    }
    const syncNow = () => {
      const root = getFormRoot();
      if (!root || allFieldsRef.current.length === 0) return;
      const selectedSelector = allFieldsRef.current[activeIdxRef.current]?.selector ?? null;
      refreshBadges(root, allFieldsRef.current, appliedMappingsRef.current, selectedSelector);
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
      window.clearTimeout(timer);
      window.removeEventListener('resize', syncNow);
      ro?.disconnect();
    };
  }, [
    allFields,
    appliedMappings,
    activeIdx,
    focusedSelector,
    vault,
    expanded,
    activePane,
    getFormRoot,
    refreshBadges,
  ]);

  // Smoothly auto-center the active #N pill in the FormFilla bubble strip
  useEffect(() => {
    const container = bubbleStripRef.current;
    const activeBtn = bubbleBtnRefs.current[activeIdx];
    if (!container || !activeBtn) return;

    const centerPill = () => {
      const targetLeft =
        activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
      container.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: 'smooth',
      });
    };

    const rafId = window.requestAnimationFrame(centerPill);
    const timer = window.setTimeout(centerPill, 180);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
    };
  }, [activeIdx, activePane, allFields.length]);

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
      setShowInfoPicker(false);

      const root = getFormRoot();
      if (root) {
        const sel = fieldsList[clamped].selector;
        if (scrollOnForm) scrollAndHighlightField(root, sel);
        refreshBadges(root, fieldsList, mappingsList, sel);
      }
    },
    [getFormRoot, refreshBadges]
  );

  // Passive scan on load (does NOT auto-fill until FAB or "Fill my form right now" is triggered)
  const passiveScanRoot = useCallback(
    (root: ParentNode) => {
      if (detectLoginWall(root)) {
        clearFieldNumberBadges(root);
        setAllFields([]);
        setAppliedMappings([]);
        emitSnapshot([], [], false);
        return { scraped: [], restored: [] };
      }

      applyBottomClearance(root, '140px');
      const scraped = scrapeFormFields(root);
      setAllFields(scraped);

      const restored: HydratedFieldMapping[] = [];
      isApplyingRef.current = true;
      try {
        for (const [selector, entry] of Object.entries(savedFormValues)) {
          const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            selector
          );
          if (el && entry.value.trim()) {
            injectInputValue(el, entry.value, entry.isAi);
            const meta = scraped.find((f) => f.selector === selector);
            restored.push({
              selector,
              value: entry.value,
              tokenizedValue: entry.value,
              hydratedValue: entry.value,
              confidence: 1,
              is_ai_generated: entry.isAi,
              source: entry.isAi ? 'layer2_ai' : 'layer1_vault',
              label: meta?.label || selector,
            });
          }
        }
      } finally {
        isApplyingRef.current = false;
      }

      setAppliedMappings(restored);
      const alreadyHadProgress = restored.length > 0;
      if (alreadyHadProgress) setHasAttemptedFill(true);
      const firstEmpty = scraped.findIndex((f) => !restored.some((r) => r.selector === f.selector));
      const initialIdx = firstEmpty >= 0 ? firstEmpty : 0;
      setActiveIdx(initialIdx);
      refreshBadges(root, scraped, restored, scraped[initialIdx]?.selector ?? null);
      emitSnapshot(scraped, restored, alreadyHadProgress);
      return { scraped, restored };
    },
    [savedFormValues, emitSnapshot, refreshBadges]
  );

  // Sync manual typing done directly inside the webpage back into React state so the Mirrored Control stays 2-way synced!
  const syncManualInputFromDom = useCallback(
    (target: EventTarget | null, root: ParentNode) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      if (typeof el.getAttribute !== 'function') return;
      const selector = getElementSelector(el);
      if (!selector) return;

      const meta = allFieldsRef.current.find((f) => f.selector === selector);
      if (!meta) return;

      const isCheckable =
        el.tagName.toUpperCase() === 'INPUT' &&
        ['checkbox', 'radio'].includes((el as HTMLInputElement).type.toLowerCase());
      const val = isCheckable
        ? (el as HTMLInputElement).checked
          ? el.value || 'true'
          : ''
        : el.value;

      setAppliedMappings((prev) => {
        const filtered = prev.filter((m) => m.selector !== selector);
        const next = val.trim()
          ? [
              ...filtered,
              {
                selector,
                value: val,
                tokenizedValue: val,
                hydratedValue: val,
                confidence: 1,
                is_ai_generated: false,
                source: 'layer1_vault' as const,
                label: meta.label,
              },
            ]
          : filtered;
        emitSnapshot(allFieldsRef.current, next, hasAttemptedFill || next.length > 0);
        return next;
      });
      persistSnapshotFromDom(root);
    },
    [emitSnapshot, hasAttemptedFill, persistSnapshotFromDom]
  );

  // Explicit Fill Trigger (FAB click, "Fill my form right now" from chat, or AI bar command)
  const triggerFillFormNow = useCallback(
    async (rootOverride?: ParentNode) => {
      const root = rootOverride ?? getFormRoot();
      if (!root) return;

      if (detectLoginWall(root)) {
        const msg =
          'This page looks like a login screen — sign in first, then tap FormFilla when the form appears.';
        setToastMsg(msg);
        onLoginWallDetectedRef.current(domain);
        return;
      }

      const scraped = scrapeFormFields(root);
      setAllFields(scraped);
      if (scraped.length === 0) {
        setToastMsg('No fillable form boxes found yet — tap refresh if the page is still loading.');
        return;
      }

      setHasAttemptedFill(true);
      setBubbleDismissed(false);
      setToastMsg(null);

      // Layer 1 ($0 local vault fill)
      const layer1 = runLayer1Matcher(scraped, vault);
      const hydrated1 = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');

      const existingMap = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));
      const newlyFilledSelectors: string[] = [];

      isApplyingRef.current = true;
      try {
        for (const item of hydrated1) {
          if (!existingMap.has(item.selector)) newlyFilledSelectors.push(item.selector);
          existingMap.set(item.selector, item);
        }
        applyHydratedMappings(root, hydrated1);
      } finally {
        isApplyingRef.current = false;
      }

      let currentMerged = Array.from(existingMap.values());
      setAppliedMappings(currentMerged);
      emitSnapshot(scraped, currentMerged, true);
      persistSnapshotFromDom(root);

      const filledSet = new Set(currentMerged.map((m) => m.selector));
      const unmatched = scraped.filter((f) => !filledSet.has(f.selector));

      // Layer 2 Batch DeepSeek Triage (zero PII)
      if (unmatched.length > 0 && getEffectiveApiKey(settings)) {
        setIsAiScanning(true);
        try {
          const result = await runLayer2CoPilot(
            unmatched,
            vault,
            settings,
            'Map any field that matches an available_vault_tokens placeholder (set is_ai_generated: false). Draft concise answers ONLY for open-ended textarea prompts (set is_ai_generated: true). Omit fields that require unknown personal info.'
          );
          const rawMappings = result.response.field_mappings ?? [];
          const hydrated2 = hydrateFieldMappings(rawMappings, vault, unmatched, 'layer2').filter(
            (m) => m.hydratedValue.trim().length > 0 && !/\{\{[A-Z0-9_]+\}\}/.test(m.hydratedValue)
          );

          if (hydrated2.length > 0) {
            isApplyingRef.current = true;
            try {
              applyHydratedMappings(root, hydrated2);
            } finally {
              isApplyingRef.current = false;
            }
            for (const m of hydrated2) {
              if (!existingMap.has(m.selector)) newlyFilledSelectors.push(m.selector);
              existingMap.set(m.selector, m);
            }
            currentMerged = Array.from(existingMap.values());
            setAppliedMappings(currentMerged);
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
        lastBatchSelectorsRef.current = newlyFilledSelectors;
        setCanUndoBatch(true);
        window.setTimeout(() => setCanUndoBatch(false), 6000);
      }

      // Highlight the first empty field (or first amber AI field) so Paint-by-Numbers points right at it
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
    [getFormRoot, domain, vault, settings, emitSnapshot, persistSnapshotFromDom, selectFieldIndex]
  );

  const handleUndoLastBatch = () => {
    const root = getFormRoot();
    if (!root) return;
    const toClear = new Set(lastBatchSelectorsRef.current);
    isApplyingRef.current = true;
    try {
      for (const sel of toClear) {
        const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
        if (el) clearInputValue(el);
      }
    } finally {
      isApplyingRef.current = false;
    }
    const nextMappings = appliedMappings.filter((m) => !toClear.has(m.selector));
    setAppliedMappings(nextMappings);
    setCanUndoBatch(false);
    persistSnapshotFromDom(root);
    emitSnapshot(allFields, nextMappings, nextMappings.length > 0);
    setToastMsg('Undid the last fill.');
    window.setTimeout(() => setToastMsg(null), 2500);
  };

  // Mount DemoPortal passively
  useEffect(() => {
    if (isLiveUrl) return;
    const root = formRef.current;
    if (!root) return;
    passiveScanRoot(root);
    if (autoFillOnOpen && !autoFillConsumedRef.current) {
      autoFillConsumedRef.current = true;
      void triggerFillFormNow(root);
    }
  }, [threadId, isLiveUrl]);

  // Trigger auto-fill if opened via "Fill my form right now"
  useEffect(() => {
    if (!autoFillOnOpen || autoFillConsumedRef.current) return;
    const root = getFormRoot();
    if (!root || isLoadingPage) return;
    autoFillConsumedRef.current = true;
    void triggerFillFormNow(root);
  }, [autoFillOnOpen, isLoadingPage, getFormRoot, triggerFillFormNow]);

  // Fetch external form HTML through the dev proxy
  useEffect(() => {
    if (!isLiveUrl || !url) return;
    let cancelled = false;
    setIsLoadingPage(true);
    setLoadError(null);
    setProxyHtml(null);
    autoFillConsumedRef.current = false;

    fetch(`/api/form-proxy?url=${encodeURIComponent(url)}`)
      .then(async (res) => {
        const text = await res.text();
        if (!res.ok) throw new Error(`Could not load page (HTTP ${res.status})`);
        if (!cancelled) setProxyHtml(text);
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
    setShowInfoPicker(false);
    setShowMoreTools(false);
    setActivePane('assistant');
  };

  quickFillHandlerRef.current = (selector: string) => {
    const root = getFormRoot();
    const field = allFieldsRef.current.find((f) => f.selector === selector);
    if (!root || !field) return;
    const match = runLayer1Matcher([field], vaultRef.current);
    if (match.matched.length === 0) return;
    const hydrated = hydrateFieldMappings(match.matched, vaultRef.current, [field], 'layer1')[0];
    if (!hydrated?.hydratedValue?.trim()) return;

    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      field.selector
    );
    if (!el) return;

    isApplyingRef.current = true;
    try {
      injectInputValue(el, hydrated.hydratedValue, false);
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
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      selector
    );
    if (el) {
      isApplyingRef.current = true;
      try {
        clearInputValue(el);
      } finally {
        isApplyingRef.current = false;
      }
      persistSnapshotFromDom(root);
    }
    const nextList = appliedMappingsRef.current.filter((m) => m.selector !== selector);
    setAppliedMappings(nextList);
    appliedMappingsRef.current = nextList;
    emitSnapshot(allFieldsRef.current, nextList, hasAttemptedFill || nextList.length > 0);
    refreshBadges(root, allFieldsRef.current, nextList, selector, selector);
  };

  // Cross-realm focus tracking: attaches the Shadow DOM action pill on the focused input & syncs FormFilla!
  const handleFieldFocusFromPage = useCallback(
    (target: EventTarget | null) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLElement;
      if (typeof el.getAttribute !== 'function') return;
      const selector = getElementSelector(el);
      if (!selector) return;
      const idx = allFieldsRef.current.findIndex((f) => f.selector === selector);
      if (idx >= 0) {
        setActiveIdx(idx);
        activeIdxRef.current = idx;
        setFocusedSelector(selector);
        focusedSelectorRef.current = selector;
        setBubbleDismissed(false);
        const root = getFormRoot();
        if (root) {
          scrollAndHighlightField(root, selector);
          refreshBadges(root, allFieldsRef.current, appliedMappingsRef.current, selector, selector);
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
      doc.addEventListener('input', onDocInput);
      doc.addEventListener('change', onDocInput);
      doc.addEventListener('focusin', onDocFocus);
      doc.addEventListener('focusout', onDocBlur);
      doc.addEventListener('click', onDocFocus);
      doc.addEventListener('scroll', onDocScrollOrResize, true);
      win?.addEventListener('resize', onDocScrollOrResize);
    }

    if (autoFillOnOpen && !autoFillConsumedRef.current) {
      autoFillConsumedRef.current = true;
      void triggerFillFormNow(root);
    } else if (scraped.length === 0) {
      window.setTimeout(() => {
        const delayedRoot = getFormRoot();
        if (delayedRoot) passiveScanRoot(delayedRoot);
      }, 900);
    }
  };

  // Sync updated vault values & savedFormValues from chat (e.g. numbered chat replies or Secure Mode)
  useEffect(() => {
    const root = getFormRoot();
    if (!root) return;
    const scraped = scrapeFormFields(root);
    if (scraped.length === 0) return;

    let changed = false;
    const bySelector = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));

    isApplyingRef.current = true;
    try {
      for (const [selector, entry] of Object.entries(savedFormValues)) {
        const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          selector
        );
        if (el && entry.value.trim() && el.value !== entry.value) {
          injectInputValue(el, entry.value, entry.isAi);
          const meta = scraped.find((f) => f.selector === selector);
          bySelector.set(selector, {
            selector,
            value: entry.value,
            tokenizedValue: entry.value,
            hydratedValue: entry.value,
            confidence: 1,
            is_ai_generated: entry.isAi,
            source: entry.isAi ? 'layer2_ai' : 'layer1_vault',
            label: meta?.label || selector,
          });
          changed = true;
        }
      }

      if (hasAttemptedFill) {
        const layer1 = runLayer1Matcher(scraped, vault);
        const hydrated = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');
        for (const item of hydrated) {
          const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            item.selector
          );
          if (el && el.value !== item.hydratedValue) {
            injectInputValue(el, item.hydratedValue, false);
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
      emitSnapshot(scraped, next, hasAttemptedFill || next.length > 0);
    }
  }, [vault, savedFormValues, hasAttemptedFill, getFormRoot, emitSnapshot]);

  // Write a value from the Mirrored Control or Ask FormFilla directly into the real form DOM
  const applyValueToActiveField = (
    rawValue: string,
    isAiDraft: boolean,
    shouldFormat = true,
    persistToVault = true
  ) => {
    const field = allFields[activeIdx];
    const root = getFormRoot();
    if (!field || !root) return;

    const finalVal = shouldFormat ? formatValueForField(rawValue, field) : rawValue;
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      field.selector
    );

    if (el) {
      isApplyingRef.current = true;
      try {
        if (!finalVal.trim()) {
          clearInputValue(el);
        } else {
          injectInputValue(el, finalVal, isAiDraft);
        }
      } finally {
        isApplyingRef.current = false;
      }
      persistSnapshotFromDom(root);
    }

    if (
      persistToVault &&
      saveToMyInfo &&
      !isAiDraft &&
      finalVal.trim() &&
      field.tagName !== 'textarea'
    ) {
      const key = field.label
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      onSaveToMyInfo(key, field.label, rawValue);
    }

    const nextList = finalVal.trim()
      ? [
          ...appliedMappings.filter((m) => m.selector !== field.selector),
          {
            selector: field.selector,
            value: finalVal,
            tokenizedValue: finalVal,
            hydratedValue: finalVal,
            confidence: 1,
            is_ai_generated: isAiDraft,
            source: (isAiDraft ? 'layer2_ai' : 'layer1_vault') as 'layer2_ai' | 'layer1_vault',
            label: field.label,
          },
        ]
      : appliedMappings.filter((m) => m.selector !== field.selector);

    setAppliedMappings(nextList);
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
    setToastMsg('🎉 Every box on this form is filled!');
    window.setTimeout(() => setToastMsg(null), 2800);
  };

  const showActiveFieldOnForm = () => {
    setActivePane('form');
    const field = allFields[activeIdx];
    const root = getFormRoot();
    if (field && root) {
      window.setTimeout(() => {
        scrollAndHighlightField(root, field.selector);
        refreshBadges(root, allFields, appliedMappings, field.selector);
      }, 180);
    }
  };

  const handleAskFormFillaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = askText.trim();
    if (!raw || isAskingAi) return;

    if (looksLikeFillNowCommand(raw)) {
      setAskText('');
      await triggerFillFormNow();
      return;
    }

    const field = allFields[activeIdx];
    if (!field) return;

    if (!getEffectiveApiKey(settings)) {
      setToastMsg('Add a DeepSeek API key in AI & Privacy to ask FormFilla.');
      window.setTimeout(() => setToastMsg(null), 3500);
      return;
    }

    setIsAskingAi(true);
    try {
      const cleaned = raw.replace(/^@ai\s*/i, '').trim();
      const resolved = await resolveUserFieldInput(field, cleaned, vault, settings);
      const { value } = hydrateTokenString(resolved.resolved_value, vault);
      applyValueToActiveField(value, resolved.is_ai_generated, true, true);
      setAskText('');
      if (resolved.note) {
        setToastMsg(resolved.note);
        window.setTimeout(() => setToastMsg(null), 3500);
      }
    } catch (err) {
      setToastMsg(err instanceof Error ? err.message : 'FormFilla could not look that up right now.');
      window.setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setIsAskingAi(false);
    }
  };

  // Live finger-following horizontal swipe handlers (with edge rubber-banding)
  const handleSwipeStart = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('.h-scroll-strip, input, textarea, select, [data-no-swipe]')) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleSwipeMove = (e: React.PointerEvent) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'h' : 'v';
      if (start.locked === 'h') setIsDraggingPane(true);
    }

    if (start.locked !== 'h') return;

    // Gentle rubber-band resistance if pulling past an edge
    const pullingPastEdge =
      (activePane === 'form' && dx > 0) || (activePane === 'assistant' && dx < 0);
    const damped = pullingPastEdge ? dx * 0.24 : dx;
    setDragOffsetX(damped);
  };

  const finishSwipe = (endX?: number) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const wasHorizontal = start?.locked === 'h';
    const rawDx = start && typeof endX === 'number' ? endX - start.x : dragOffsetX;

    setIsDraggingPane(false);
    setDragOffsetX(0);

    if (!start || !wasHorizontal) return;
    if (rawDx < -48 && activePane === 'form') {
      setActivePane('assistant');
    } else if (rawDx > 48 && activePane === 'assistant') {
      setActivePane('form');
    }
  };

  const handleSwipeEnd = (e: React.PointerEvent) => {
    finishSwipe(e.clientX);
  };

  const handleSwipeCancel = () => {
    finishSwipe();
  };

  const mappingBySelector = new Map(appliedMappings.map((m) => [m.selector, m]));
  const totalFields = allFields.length;
  const filledCount = appliedMappings.length;
  const remainingCount = Math.max(0, totalFields - filledCount);
  const currentField = allFields[activeIdx] ?? null;
  const currentMapping = currentField ? mappingBySelector.get(currentField.selector) : undefined;
  const prevField = activeIdx > 0 ? allFields[activeIdx - 1] : null;
  const nextField = activeIdx + 1 < allFields.length ? allFields[activeIdx + 1] : null;
  const guidance = currentField ? getFieldGuidance(currentField) : null;

  const mascotMood: MascotMood =
    isAiScanning || isAskingAi
      ? 'thinking'
      : totalFields > 0 && remainingCount === 0
        ? 'celebrate'
        : currentMapping
          ? 'idle'
          : 'excited';

  const currentStatusClass = !currentMapping
    ? 'empty'
    : currentMapping.is_ai_generated
      ? 'ai'
      : 'vault';

  const filteredVault = vault.filter((v) => {
    const q = infoSearch.trim().toLowerCase();
    if (!q) return true;
    return v.label.toLowerCase().includes(q) || v.value.toLowerCase().includes(q);
  });

  const renderMirroredControl = () => {
    if (!currentField) return null;
    const currentValue = currentMapping?.hydratedValue ?? '';
    const isCheckable = currentField.type === 'checkbox' || currentField.type === 'radio';

    if (currentField.tagName === 'select') {
      const opts = currentField.selectOptions ?? [];
      return (
        <div className="mirrored-input-row">
          <select
            className={`mirrored-field-control ${currentStatusClass}`}
            value={currentValue}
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

    if (currentField.tagName === 'textarea') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <textarea
            rows={3}
            className={`mirrored-field-control ${currentStatusClass}`}
            value={currentValue}
            placeholder={`Write your answer for "${currentField.label}"…`}
            onChange={(e) => applyValueToActiveField(e.target.value, false, false, false)}
            style={{ resize: 'vertical', minHeight: 82 }}
          />
          <button
            type="button"
            className="tray-chip accent"
            style={{ alignSelf: 'flex-start' }}
            disabled={isAskingAi}
            onClick={() => {
              setAskText('Draft a warm 2-sentence answer using my background');
            }}
          >
            <Sparkles size={12} />
            <span>Draft with FormFilla</span>
          </button>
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
              applyValueToActiveField(e.target.value, false, true, true);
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

  return (
    <div className="workspace-screen" style={{ padding: '4px 0 0', gap: 0 }}>
      {/* Top Sliding Segmented Pager Bar (Form <-> FormFilla) */}
      <div className="horizontal-pager-bar">
        <div className={`pager-segmented-track ${activePane === 'assistant' ? 'right' : ''}`}>
          <span className="pager-slider-thumb" aria-hidden="true" />
          <button
            type="button"
            className={`pager-pill ${activePane === 'form' ? 'active' : ''}`}
            onClick={() => setActivePane('form')}
          >
            <FileText size={13} />
            <span>
              Form {totalFields > 0 ? `(${filledCount}/${totalFields})` : ''}
            </span>
          </button>
          <button
            type="button"
            className={`pager-pill ${activePane === 'assistant' ? 'active' : ''}`}
            onClick={() => setActivePane('assistant')}
          >
            <Sparkles size={13} />
            <span>
              FormFilla
              {currentField
                ? ` • #${activeIdx + 1}`
                : remainingCount > 0
                  ? ` • ${remainingCount} left`
                  : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Horizontal 2-Pane Swipe Viewport */}
      <div
        className="horizontal-viewport"
        onPointerDown={handleSwipeStart}
        onPointerMove={handleSwipeMove}
        onPointerUp={handleSwipeEnd}
        onPointerCancel={handleSwipeCancel}
      >
        {toastMsg && (
          <div className="floating-toast">
            <span>{toastMsg}</span>
            <button
              type="button"
              className="mini-icon-btn"
              style={{ color: '#cbd5e1', padding: 2 }}
              onClick={() => setToastMsg(null)}
            >
              <X size={13} />
            </button>
          </div>
        )}

        <div
          className={`horizontal-track ${activePane === 'assistant' ? 'show-assistant' : ''} ${
            isDraggingPane ? 'dragging' : ''
          }`}
          style={
            dragOffsetX !== 0
              ? {
                  transform: `translate3d(calc(${activePane === 'assistant' ? '-50%' : '0%'} + ${Math.round(dragOffsetX)}px), 0, 0)`,
                }
              : undefined
          }
        >
          {/* ==================== PANE 1: 100% FULL-HEIGHT FORM ==================== */}
          <div
            className={`horizontal-pane ${activePane === 'form' ? 'is-active-pane' : 'is-inactive-pane'}`}
          >
            <div className={`subject-card-frame ${expanded ? 'expanded' : ''}`}>
              <div className="subject-card-header">
                <div className="domain-pill">
                  <Lock size={12} />
                  <span>{domain}</span>
                </div>
                <div className="subject-card-actions">
                  {hasAttemptedFill && (
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label="Fill new fields"
                      title="Re-fill form"
                      onClick={() => void triggerFillFormNow()}
                    >
                      <Zap size={14} color="#4f46e5" />
                    </button>
                  )}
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
                    aria-label={expanded ? 'Shrink card' : 'Expand card'}
                    onClick={() => setExpanded((v) => !v)}
                  >
                    {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                </div>
              </div>

              <div
                className="subject-card-scroll"
                style={
                  isLiveUrl
                    ? { padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }
                    : { paddingBottom: 140 }
                }
                onInput={(e) => {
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
                        Couldn&apos;t open this form
                      </strong>
                      <span>{loadError}</span>
                    </div>
                  ) : proxyHtml ? (
                    <iframe
                      ref={iframeRef}
                      title={domain}
                      srcDoc={proxyHtml}
                      sandbox="allow-forms allow-scripts allow-same-origin"
                      onLoad={handleIframeLoad}
                      style={{
                        width: '100%',
                        height: '100%',
                        flex: 1,
                        border: 'none',
                        background: '#ffffff',
                      }}
                    />
                  ) : (
                    <div style={{ padding: 24, color: '#64748b', fontSize: '0.9rem' }}>
                      Loading {domain}…
                    </div>
                  )
                ) : (
                  <DemoPortal
                    formRef={formRef}
                    onManualSubmitted={() =>
                      onBackToChatWithNote(
                        `🎉 Success! You completed and submitted the ${domain} form.`
                      )
                    }
                  />
                )}
              </div>
            </div>

            {/* Pre-fill Playful FAB */}
            {!hasAttemptedFill && (
              <button
                type="button"
                className="formbuddy-fab"
                disabled={isLoadingPage || isAiScanning}
                onClick={() => void triggerFillFormNow()}
              >
                <Zap size={15} />
                <span>{isAiScanning ? 'Filling…' : 'Fill my form right now'}</span>
              </button>
            )}

            {/* Post-fill Peeking FormFilla Mascot on the Right Edge */}
            {hasAttemptedFill && (
              <div className="mascot-peek-wrap">
                {!bubbleDismissed && (
                  <div
                    className="mascot-speech-bubble"
                    role="button"
                    tabIndex={0}
                    onClick={() => setActivePane('assistant')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setActivePane('assistant');
                    }}
                  >
                    <div className="mascot-speech-head">
                      <span>
                        {isAiScanning
                          ? 'Checking the rest of your form…'
                          : remainingCount > 0
                            ? currentField && !currentMapping
                              ? `Fill Box #${activeIdx + 1} (${currentField.label})?`
                              : `I filled ${filledCount}! Fill in the rest of the form?`
                            : `All ${totalFields} boxes filled! Double-check & submit.`}
                      </span>
                      <button
                        type="button"
                        className="mascot-speech-x"
                        aria-label="Hide FormFilla message"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBubbleDismissed(true);
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                    <div className="mascot-speech-actions">
                      <button
                        type="button"
                        className="mascot-speech-cta"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePane('assistant');
                        }}
                      >
                        <span>
                          {remainingCount > 0 ? 'Fill the rest' : 'Inspect boxes'}
                        </span>
                        <ArrowRight size={13} />
                      </button>
                      {canUndoBatch && (
                        <button
                          type="button"
                          className="mascot-undo-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUndoLastBatch();
                          }}
                        >
                          <RotateCcw size={11} />
                          <span>Undo</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="mascot-head-tab"
                  aria-label="Open FormFilla Assistant"
                  title="Tap or swipe left to open FormFilla"
                  onClick={() => setActivePane('assistant')}
                >
                  <span className={`mascot-count-badge ${remainingCount === 0 ? 'done' : ''}`}>
                    {remainingCount > 0 ? remainingCount : '✓'}
                  </span>
                  <FormFillaMascot size={50} mood={mascotMood} />
                </button>
              </div>
            )}
          </div>

          {/* ==================== PANE 2: ULTRA-SIMPLE FORMFILLA ASSISTANT ==================== */}
          <div
            className={`horizontal-pane ${activePane === 'assistant' ? 'is-active-pane' : 'is-inactive-pane'}`}
          >
            <div className="assistant-shell">
              {/* Left-edge peek handle back to Form */}
              <button
                type="button"
                className="left-form-edge-handle"
                aria-label="Back to Form"
                title="Swipe right or tap to see Form"
                onClick={() => setActivePane('form')}
              >
                ← FORM
              </button>

              <div className="assistant-column">
                {/* Top Auto-Centering Paint-by-Numbers Bubble Strip */}
                {totalFields > 0 && (
                  <div className="number-strip-bar">
                    <button
                      type="button"
                      className="num-nav-btn"
                      aria-label="Previous box"
                      onClick={() => selectFieldIndex(activeIdx - 1, undefined, undefined, false)}
                    >
                      <ChevronLeft size={14} />
                    </button>

                    <div ref={bubbleStripRef} className="h-scroll-strip" style={{ flex: 1 }}>
                      {allFields.map((f, idx) => {
                        const m = mappingBySelector.get(f.selector);
                        const cls =
                          idx === activeIdx
                            ? 'active'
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
                            onClick={() => selectFieldIndex(idx, undefined, undefined, false)}
                          >
                            <span>#{idx + 1}</span>
                            {m ? <Check size={11} /> : null}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      className="num-nav-btn"
                      aria-label="Next box"
                      onClick={() => selectFieldIndex(activeIdx + 1, undefined, undefined, false)}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}

                {/* Calm, Single-Focus Question Card */}
                <div className="question-story-card">
                  {totalFields === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b' }}>
                      <FormFillaMascot size={56} mood="idle" />
                      <p style={{ fontWeight: 700, color: '#0f172a', margin: '10px 0 4px' }}>
                        Waiting for form boxes…
                      </p>
                      <p style={{ fontSize: '0.8rem', margin: 0 }}>
                        Swipe right to the Form tab and tap Fill when your form is visible.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Celebratory Completion Banner */}
                      {remainingCount === 0 && (
                        <div className="celebrate-banner">
                          <span>🎉 All {totalFields} boxes filled!</span>
                          <button
                            type="button"
                            className="celebrate-btn"
                            onClick={() => setActivePane('form')}
                          >
                            Go Submit →
                          </button>
                        </div>
                      )}

                      {/* Mascot + Plain-English Question + Clean Input (Directional Page-Turn!) */}
                      {currentField && guidance && (
                        <>
                          <div
                            key={currentField.selector}
                            className={`question-slide-body dir-${fieldNavDir}`}
                          >
                            <div className="question-mascot-head">
                              <FormFillaMascot size={46} mood={mascotMood} />
                              <div className="question-speech-box">
                                <div className="question-speech-title">
                                  <span className="q-num-circle">#{activeIdx + 1}</span>
                                  <span>{currentField.label}</span>
                                  {currentStatusClass !== 'empty' && (
                                    <span
                                      className={`mirrored-status-tag ${currentStatusClass}`}
                                      style={{ marginLeft: 'auto' }}
                                    >
                                      {currentStatusClass === 'vault' ? 'Filled ✓' : 'AI draft'}
                                    </span>
                                  )}
                                </div>
                                <div>{guidance.explanation}</div>
                                <div className="question-inline-example">
                                  e.g. <span>{guidance.example.replace(/^e\.g\.?\s*/i, '')}</span>
                                </div>
                                <div className="mirrored-field-box">{renderMirroredControl()}</div>
                              </div>
                            </div>
                          </div>

                          {/* Simple 3-Control Footer (Zero Clutter, Fits Any Phone Width) */}
                          <div className="simple-card-footer">
                            <button
                              type="button"
                              className="tray-chip"
                              onClick={showActiveFieldOnForm}
                            >
                              <Eye size={12} />
                              <span>Show on form</span>
                            </button>

                            <div className="simple-card-footer-right">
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
                                  onClick={() => setActivePane('form')}
                                >
                                  <span>Done</span>
                                  <Check size={13} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Collapsible Advanced / Extra Tools (Hidden by Default) */}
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
                                          selectFieldIndex(activeIdx - 1, undefined, undefined, false)
                                        }
                                      >
                                        <span>↑ Before:</span>
                                        <strong>
                                          #{activeIdx} {prevField.label}
                                        </strong>
                                        <span>
                                          (
                                          {mappingBySelector.get(prevField.selector)
                                            ?.hydratedValue || 'empty'}
                                          )
                                        </span>
                                      </button>
                                    )}
                                    {nextField && (
                                      <button
                                        type="button"
                                        className="mm-row"
                                        onClick={() =>
                                          selectFieldIndex(activeIdx + 1, undefined, undefined, false)
                                        }
                                      >
                                        <span>↓ After:</span>
                                        <strong>
                                          #{activeIdx + 2} {nextField.label}
                                        </strong>
                                        <span>
                                          (
                                          {mappingBySelector.get(nextField.selector)
                                            ?.hydratedValue || 'empty'}
                                          )
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="more-tools-chips">
                                <button
                                  type="button"
                                  className={`tray-chip ${showInfoPicker ? 'accent' : ''}`}
                                  onClick={() => setShowInfoPicker((v) => !v)}
                                >
                                  <BookUser size={12} />
                                  <span>Pick from My Info</span>
                                </button>

                                {currentField.tagName !== 'textarea' && (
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

                                {currentField.tagName === 'textarea' && (
                                  <button
                                    type="button"
                                    className="tray-chip"
                                    onClick={() => {
                                      const { value } = hydrateTokenString('{{ACADEMIC_BIO}}', vault);
                                      applyValueToActiveField(value, false, false, false);
                                    }}
                                  >
                                    Use Academic Story
                                  </button>
                                )}

                                {currentMapping && (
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

                              {/* Inline Searchable My Info Picker */}
                              {showInfoPicker && (
                                <div className="info-picker-box">
                                  <input
                                    type="text"
                                    value={infoSearch}
                                    onChange={(e) => setInfoSearch(e.target.value)}
                                    placeholder="Search your saved info…"
                                  />
                                  <div className="h-scroll-strip">
                                    {filteredVault.map((entry) => (
                                      <button
                                        key={entry.key}
                                        type="button"
                                        className="tray-chip"
                                        onClick={() => {
                                          applyValueToActiveField(entry.value, false, true, false);
                                          setShowInfoPicker(false);
                                        }}
                                      >
                                        <strong>{entry.label}:</strong> {entry.value.slice(0, 18)}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>

                {/* Dedicated ✨ Ask FormFilla AI Bar */}
                <form
                  className="ask-formfilla-bar"
                  onSubmit={(e) => void handleAskFormFillaSubmit(e)}
                >
                  <span className="ask-formfilla-badge">
                    <Sparkles size={12} />
                    <span>Ask</span>
                  </span>
                  <input
                    type="text"
                    value={askText}
                    disabled={isAskingAi}
                    onChange={(e) => setAskText(e.target.value)}
                    placeholder={
                      isAskingAi
                        ? 'FormFilla is thinking…'
                        : currentField
                          ? `Ask FormFilla about #${activeIdx + 1}…`
                          : 'Ask FormFilla anything…'
                    }
                  />
                  <button
                    type="submit"
                    className="composer-send-btn"
                    disabled={!askText.trim() || isAskingAi}
                    aria-label="Ask FormFilla"
                    style={{ width: 32, height: 32 }}
                  >
                    <Send size={14} />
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
