import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookUser,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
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
  clearFieldValue,
  clearInputValue,
  detectLoginWall,
  extractPageTitleHint,
  injectFieldValue,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
  scrollAndHighlightSubmitButton,
  syncFieldNumberBadges,
  type FieldBadgeStatus,
  type FocusedFieldActionOptions,
} from '../engine/domBridge';
import { FormLaserPointer } from '../engine/laserPointer';
import { chatWithFormFillaField, runLayer2CoPilot } from '../services/aiCopilot';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import {
  formatValueForField,
  getFieldGuidance,
  getRelevantVaultSuggestions,
  isStrictTemporalValid,
  isTemporalFieldType,
  resolveOptionValue,
  shouldRememberFieldByDefault,
} from '../services/fieldHelpers';
import { fetchExternalFormHtml } from '../services/formFetcher';
import { runLayer1Matcher } from '../services/layer1Matcher';
import { getMascotBubbleCopy } from '../services/mascotCopy';
import { hydrateFieldMappings, hydrateTokenString } from '../services/tokenizer';
import {
  getEffectiveApiKey,
  type SafeVaultSaveResult,
  type VaultOverwriteConflict,
} from '../services/vault';
import type {
  AppSettings,
  HydratedFieldMapping,
  ScrapedField,
  VaultEntry,
} from '../types/copilot';
import { DemoPortal } from './DemoPortal';
import { FormFillaMascot, type MascotMood } from './FormFillaMascot';
import { MarkdownMessage } from './MarkdownMessage';
import { VaultSuggestionStrip } from './VaultSuggestionStrip';

export interface WorkspaceFormSnapshot {
  hasAttemptedFill: boolean;
  totalFields: number;
  filledCount: number;
  missingFields: ScrapedField[];
}

interface FieldChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  filledValue?: string;
  previousValue?: string;
  suggestedChips?: string[];
  conflict?: VaultOverwriteConflict;
  conflictResolved?: 'kept' | 'replaced';
  peekedOld?: boolean;
  savedLabel?: string;
}

interface SubjectCardWorkspaceProps {
  isActive?: boolean;
  threadId: string;
  domain: string;
  url?: string;
  autoFillOnOpen: boolean;
  fullScreen: boolean;
  onFullScreenChange: (next: boolean) => void;
  backFromAssistantRef?: React.MutableRefObject<(() => boolean) | null>;
  vault: VaultEntry[];
  settings: AppSettings;
  savedFormValues: Record<string, { value: string; isAi: boolean }>;
  onFormValuesChange: (values: Record<string, { value: string; isAi: boolean }>) => void;
  onSaveToMyInfo: (
    key: string,
    label: string,
    value: string,
    category?: VaultEntry['category']
  ) => SafeVaultSaveResult;
  onResolveVaultConflict: (existingKey: string, datedKey: string, newValue: string) => void;
  onDeleteFromMyInfo?: (entry: VaultEntry) => void;
  onOpenMyInfo: () => void;
  onProgressChange: (filledCount: number, totalCount: number) => void;
  onSnapshotChange: (snapshot: WorkspaceFormSnapshot) => void;
  onLoginWallDetected: (domain: string) => void;
  onExitToChat?: () => void;
  onBackToChatWithNote: (note: string) => void;
}

function getElementSelector(el: HTMLElement): string | null {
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
  const idx = el.getAttribute('data-copilot-idx');
  if (idx) return `${tag}[data-copilot-idx="${idx}"]`;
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
  autoFillOnOpen,
  fullScreen,
  onFullScreenChange,
  backFromAssistantRef,
  vault,
  settings,
  savedFormValues,
  onFormValuesChange,
  onSaveToMyInfo,
  onResolveVaultConflict,
  onDeleteFromMyInfo,
  onOpenMyInfo,
  onProgressChange,
  onSnapshotChange,
  onLoginWallDetected,
  onExitToChat,
  onBackToChatWithNote,
}) => {
  const isLiveUrl = Boolean(url);
  const formRef = useRef<HTMLFormElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentLiveUrlRef = useRef<string>(url || '');
  const bubbleStripRef = useRef<HTMLDivElement | null>(null);
  const bubbleBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fieldChatEndRef = useRef<HTMLDivElement | null>(null);

  const [activePane, setActivePane] = useState<'form' | 'assistant'>('form');
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [fieldNavDir, setFieldNavDir] = useState<'next' | 'prev'>('next');
  const [proxyHtml, setProxyHtml] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(isLiveUrl);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [isAskingAi, setIsAskingAi] = useState(false);
  const expanded = fullScreen;
  const [pageZoom, setPageZoom] = useState<1 | 0.75 | 0.5>(1);

  const [hasAttemptedFill, setHasAttemptedFill] = useState(false);
  const [bubbleDismissed, setBubbleDismissed] = useState(false);
  const [temporalDraft, setTemporalDraft] = useState<string | null>(null);
  const [bubbleRevealed, setBubbleRevealed] = useState(false);
  const [hoppingProgress, setHoppingProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const skipFillAnimRef = useRef(false);
  const [mascotBottomOffset, setMascotBottomOffset] = useState(18);
  const [isDraggingMascot, setIsDraggingMascot] = useState(false);
  const mascotDragRef = useRef<{
    startY: number;
    startBottom: number;
    moved: boolean;
  } | null>(null);

  // Delightful 650ms entrance delay so Pip peeks first, then her glowing speech bubble pops in
  useEffect(() => {
    setBubbleRevealed(false);
    const timer = window.setTimeout(() => setBubbleRevealed(true), 650);
    return () => window.clearTimeout(timer);
  }, [threadId, url]);
  const [canUndoBatch, setCanUndoBatch] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [allFields, setAllFields] = useState<ScrapedField[]>([]);
  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  useEffect(() => {
    setTemporalDraft(null);
    const f = allFieldsRef.current[activeIdx];
    setSaveToMyInfo(shouldRememberFieldByDefault(f));
  }, [activeIdx, threadId, allFields.length]);
  const [focusedSelector, setFocusedSelector] = useState<string | null>(null);
  const [fieldChats, setFieldChats] = useState<Record<string, FieldChatMessage[]>>({});

  const [askText, setAskText] = useState('');
  const [askPulse, setAskPulse] = useState(false);
  const [detectedApplyUrl, setDetectedApplyUrl] = useState<{ label: string; href: string } | null>(
    null
  );
  const [saveToMyInfo, setSaveToMyInfo] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [stripFilter, setStripFilter] = useState<'all' | 'empty'>('all');

  const askInputRef = useRef<HTMLInputElement | null>(null);
  const laserRef = useRef<FormLaserPointer | null>(null);
  const laserDocRef = useRef<Document | null>(null);

  const getOrCreateLaser = useCallback((root: ParentNode): FormLaserPointer => {
    const doc =
      root instanceof Document
        ? root
        : (root as Element).ownerDocument ?? document;
    if (laserRef.current && laserRef.current.isAlive() && laserDocRef.current === doc) {
      return laserRef.current;
    }
    laserRef.current?.destroy();
    const next = new FormLaserPointer(root);
    laserRef.current = next;
    laserDocRef.current = doc;
    return next;
  }, []);

  useEffect(() => {
    return () => {
      laserRef.current?.destroy();
      laserRef.current = null;
      laserDocRef.current = null;
    };
  }, []);

  const switchPane = useCallback((next: 'form' | 'assistant') => {
    setActivePane((prev) => {
      if (prev !== next) hapticSnap();
      return next;
    });
  }, []);

  // Detect soft keyboard / compact vertical viewport so FormFilla un-pins and scrolls freely
  useEffect(() => {
    const checkViewport = () => {
      const vv = window.visualViewport;
      const effectiveHeight = vv ? vv.height : window.innerHeight;
      const shrunkByKeyboard = vv ? window.innerHeight - vv.height > 140 : false;
      setIsKeyboardOpen(shrunkByKeyboard || effectiveHeight <= 520);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.visualViewport?.addEventListener('resize', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.visualViewport?.removeEventListener('resize', checkViewport);
    };
  }, []);

  // Let Android hardware Back glide FormFilla -> Form before exiting the form
  useEffect(() => {
    if (!backFromAssistantRef) return;
    backFromAssistantRef.current = () => {
      if (activePaneRef.current === 'assistant') {
        switchPane('form');
        return true;
      }
      return false;
    };
    return () => {
      backFromAssistantRef.current = null;
    };
  }, [backFromAssistantRef, switchPane]);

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

  // Hide red laser immediately when leaving Form (Chat or Mobile FormFilla) and re-sync on resize
  useEffect(() => {
    const syncLaserVisibility = () => {
      const isDesktopSplit = window.innerWidth >= 960;
      const formVisible = Boolean(isActive) && (isDesktopSplit || activePane === 'form');
      if (!formVisible) {
        laserRef.current?.hide();
        return;
      }
      if (laserRef.current?.isAlive()) {
        const root = getFormRoot();
        const sel = allFieldsRef.current[activeIdxRef.current]?.selector;
        const targetEl = root && sel ? root.querySelector<HTMLElement>(sel) : null;
        if (targetEl) {
          void laserRef.current.restOnElement(targetEl, { scroll: false });
        }
      }
    };

    syncLaserVisibility();
    window.addEventListener('resize', syncLaserVisibility);
    return () => window.removeEventListener('resize', syncLaserVisibility);
  }, [isActive, activePane, getFormRoot]);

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
      const fillable = fieldsList.filter((f) => f.type !== 'submit');
      const filledSet = new Set(mappingsList.map((m) => m.selector));
      const missing = fillable.filter((f) => !filledSet.has(f.selector));
      onProgressChangeRef.current(mappingsList.length, fillable.length);
      onSnapshotChangeRef.current({
        hasAttemptedFill: attempted,
        totalFields: fillable.length,
        filledCount: mappingsList.length,
        missingFields: missing,
      });
    },
    []
  );

  const persistTimerRef = useRef<number | null>(null);
  const lastEmittedFormValuesRef = useRef<Record<string, { value: string; isAi: boolean }> | null>(null);
  const lastSyncedVaultRef = useRef<VaultEntry[]>(vault);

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
      lastEmittedFormValuesRef.current = snapshot;
      onFormValuesChangeRef.current(snapshot);
    }, 320);
  }, []);

  // Keep badges and focused-input pill in sync ONLY when the Form pane is actually visible
  useEffect(() => {
    if (activePane === 'assistant' && focusedSelector !== null) {
      setFocusedSelector(null);
      focusedSelectorRef.current = null;
    }
    if (!isActive || activePane !== 'form') return;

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

      const root = getFormRoot();
      if (root) {
        const sel = fieldsList[clamped].selector;
        if (scrollOnForm) scrollAndHighlightField(root, sel);
        refreshBadges(root, fieldsList, mappingsList, sel);
        const targetEl = root.querySelector<HTMLElement>(sel);
        if (targetEl) {
          void getOrCreateLaser(root).restOnElement(targetEl, { scroll: scrollOnForm });
        }
      }
    },
    [getFormRoot, getOrCreateLaser, refreshBadges]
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

      if (scraped.length === 0 && isLiveUrl) {
        const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'));
        const applyLink = anchors.find((a) => {
          const txt = (a.textContent || '').trim();
          const href = a.getAttribute('href') || '';
          if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
          return /\b(apply(\s+now)?|application(\s+form)?|register(\s+now)?|start\s+application|submit\s+application)\b/i.test(
            txt
          );
        });
        if (applyLink) {
          try {
            const resolved = new URL(applyLink.getAttribute('href') || '', url).href;
            setDetectedApplyUrl({
              label: (applyLink.textContent || 'Apply Now').trim().slice(0, 32),
              href: resolved,
            });
          } catch {
            setDetectedApplyUrl(null);
          }
        } else {
          setDetectedApplyUrl(null);
        }
      } else {
        setDetectedApplyUrl(null);
      }

      const restored: HydratedFieldMapping[] = [];
      isApplyingRef.current = true;
      try {
        for (const [selector, entry] of Object.entries(savedFormValues)) {
          const meta = scraped.find((f) => f.selector === selector);
          if (meta && entry.value.trim()) {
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

  // Sync manual typing/clicking done directly inside the webpage back into React state (2-way sync!)
  const syncManualInputFromDom = useCallback(
    (target: EventTarget | null, root: ParentNode) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      if (typeof el.getAttribute !== 'function') return;

      const meta = findFieldForElement(el, allFieldsRef.current);
      if (!meta) return;

      let val = '';
      if (meta.type === 'radio_group' && meta.groupChoices?.length) {
        const checkedChoice = meta.groupChoices.find((c) => {
          const node = root.querySelector<HTMLInputElement>(c.selector);
          return Boolean(node?.checked);
        });
        val = checkedChoice ? checkedChoice.label : '';
      } else if (meta.type === 'checkbox_group' && meta.groupChoices?.length) {
        const checkedLabels = meta.groupChoices
          .filter((c) => Boolean(root.querySelector<HTMLInputElement>(c.selector)?.checked))
          .map((c) => c.label);
        val = checkedLabels.join(', ');
      } else {
        const isCheckable =
          el.tagName.toUpperCase() === 'INPUT' &&
          ['checkbox', 'radio'].includes((el as HTMLInputElement).type.toLowerCase());
        val = isCheckable
          ? (el as HTMLInputElement).checked
            ? el.value || 'true'
            : ''
          : el.value;
      }

      setAppliedMappings((prev) => {
        const filtered = prev.filter((m) => m.selector !== meta.selector);
        const next = val.trim()
          ? [
              ...filtered,
              {
                selector: meta.selector,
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
        hapticWarning();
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

      hapticSnap();
      setHasAttemptedFill(true);
      setBubbleDismissed(false);
      setToastMsg(null);

      // Layer 1 ($0 local vault fill) — sorted strictly in #1 → #2 → #3 visual badge order!
      const layer1 = runLayer1Matcher(scraped, vault);
      const orderBySelector = new Map(scraped.map((f, idx) => [f.selector, idx]));
      const fieldBySelector = new Map(scraped.map((f) => [f.selector, f]));
      const isFalsyCheckboxVal = (sel: string, val: string) => {
        const meta = fieldBySelector.get(sel);
        if (!meta || (meta.type !== 'checkbox' && meta.type !== 'checkbox_group')) return false;
        return !val.trim() || /^(false|no|0|off|unchecked)$/i.test(val.trim());
      };

      const hydrated1 = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1')
        .filter((m) => !isFalsyCheckboxVal(m.selector, m.hydratedValue))
        .sort(
          (a, b) =>
            (orderBySelector.get(a.selector) ?? 999) - (orderBySelector.get(b.selector) ?? 999)
        );

      const existingMap = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));
      const newlyFilledSelectors: string[] = [];
      skipFillAnimRef.current = false;

      if (hydrated1.length > 0) {
        const laser = getOrCreateLaser(root);
        try {
          for (let i = 0; i < hydrated1.length; i += 1) {
            const item = hydrated1[i];

            if (!skipFillAnimRef.current) {
              const boxNum = (orderBySelector.get(item.selector) ?? i) + 1;
              setHoppingProgress({
                current: i + 1,
                total: hydrated1.length,
                label: `#${boxNum} ${item.label}`,
              });
              const targetEl = root.querySelector<HTMLElement>(item.selector);
              if (targetEl) {
                await laser.moveToElement(targetEl);
              }
            } else {
              laser.hide();
            }

            let didApply = 0;
            isApplyingRef.current = true;
            try {
              didApply = applyHydratedMappings(root, [item], scraped);
            } finally {
              isApplyingRef.current = false;
            }

            if (didApply > 0) {
              if (!existingMap.has(item.selector)) newlyFilledSelectors.push(item.selector);
              existingMap.set(item.selector, item);
              if (!skipFillAnimRef.current) {
                setAppliedMappings(Array.from(existingMap.values()));
              }
            }
          }
        } finally {
          setHoppingProgress(null);
        }
      }

      let currentMerged = Array.from(existingMap.values());
      setAppliedMappings(currentMerged);
      emitSnapshot(scraped, currentMerged, true);
      persistSnapshotFromDom(root);

      const filledSet = new Set(currentMerged.map((m) => m.selector));
      const unmatched = scraped.filter((f) => f.type !== 'submit' && !filledSet.has(f.selector));

      // Layer 2 Batch DeepSeek Triage (zero PII, prefix-cached, quiz/choice & essay smart fill)
      if (unmatched.length > 0 && getEffectiveApiKey(settings)) {
        setIsAiScanning(true);
        try {
          const result = await runLayer2CoPilot(unmatched, vault, settings);
          const rawMappings = result.response.field_mappings ?? [];
          const hydrated2 = hydrateFieldMappings(rawMappings, vault, unmatched, 'layer2').filter(
            (m) =>
              m.hydratedValue.trim().length > 0 &&
              !/\{\{[A-Z0-9_]+\}\}/.test(m.hydratedValue) &&
              !isFalsyCheckboxVal(m.selector, m.hydratedValue)
          );

          if (hydrated2.length > 0) {
            const sorted2 = [...hydrated2].sort(
              (a, b) =>
                (orderBySelector.get(a.selector) ?? 999) -
                (orderBySelector.get(b.selector) ?? 999)
            );
            const laser2 = !skipFillAnimRef.current ? getOrCreateLaser(root) : null;
            try {
              for (let i = 0; i < sorted2.length; i += 1) {
                const m = sorted2[i];

                if (laser2 && !skipFillAnimRef.current) {
                  const boxNum = (orderBySelector.get(m.selector) ?? i) + 1;
                  setHoppingProgress({
                    current: i + 1,
                    total: sorted2.length,
                    label: `#${boxNum} ${m.label}`,
                  });
                  const targetEl = root.querySelector<HTMLElement>(m.selector);
                  if (targetEl) {
                    await laser2.moveToElement(targetEl);
                  }
                } else {
                  laser2?.hide();
                }

                let didApply = 0;
                isApplyingRef.current = true;
                try {
                  didApply = applyHydratedMappings(root, [m], scraped);
                } finally {
                  isApplyingRef.current = false;
                }

                if (didApply > 0) {
                  if (!existingMap.has(m.selector)) newlyFilledSelectors.push(m.selector);
                  existingMap.set(m.selector, m);
                  if (!skipFillAnimRef.current) {
                    setAppliedMappings(Array.from(existingMap.values()));
                  }
                }
              }
            } finally {
              setHoppingProgress(null);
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

      const postLaserFilledSet = new Set(currentMerged.map((m) => m.selector));
      const finalMissing = scraped.filter(
        (f) =>
          f.type !== 'submit' &&
          !postLaserFilledSet.has(f.selector) &&
          (f.required || !/\boptional\b/i.test(f.label)) &&
          !/promo\s*code/i.test(f.label)
      );

      // Beat 2: After the laser fill pass finishes, highlight REQUIRED unfilled boxes in translucent red ONE BY ONE
      if (finalMissing.length > 0) {
        for (let i = 0; i < finalMissing.length; i += 1) {
          const mf = finalMissing[i];
          const el = root.querySelector<HTMLElement>(mf.selector);
          if (!el) continue;

          if (!skipFillAnimRef.current) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }

          el.style.borderColor = '#EF4444';
          el.style.backgroundColor = 'rgba(239, 68, 68, 0.14)';
          el.style.boxShadow = '0 0 0 2px rgba(239, 68, 68, 0.24)';
          el.dataset.copilotStatus = 'missing';
          refreshBadges(root, scraped, currentMerged, null);

          if (!skipFillAnimRef.current) {
            await new Promise((r) => window.setTimeout(r, 130));
          }
        }
      }

      if (newlyFilledSelectors.length > 0) {
        hapticSuccess();
        lastBatchSelectorsRef.current = newlyFilledSelectors;
        setCanUndoBatch(true);
        window.setTimeout(() => setCanUndoBatch(false), 6000);
      }

      // Highlight the first empty fillable field (or land on the final Submit step when all done!)
      const finalFilledSet = new Set(currentMerged.map((m) => m.selector));
      const firstEmptyIdx = scraped.findIndex(
        (f) => f.type !== 'submit' && !finalFilledSet.has(f.selector)
      );
      const submitIdx = scraped.findIndex((f) => f.type === 'submit');
      const nextIdx =
        firstEmptyIdx >= 0
          ? firstEmptyIdx
          : submitIdx >= 0
            ? submitIdx
            : Math.max(
                0,
                scraped.findIndex((f) =>
                  currentMerged.some((m) => m.selector === f.selector && m.is_ai_generated)
                )
              );
      selectFieldIndex(nextIdx, scraped, currentMerged, true);
    },
    [
      getFormRoot,
      getOrCreateLaser,
      domain,
      vault,
      settings,
      emitSnapshot,
      persistSnapshotFromDom,
      selectFieldIndex,
    ]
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

  // Fetch external form HTML (native CapacitorHttp on Android APK, Vite dev proxy in browser)
  useEffect(() => {
    if (!isLiveUrl || !url) return;
    let cancelled = false;
    setIsLoadingPage(true);
    setLoadError(null);
    setProxyHtml(null);
    autoFillConsumedRef.current = false;

    fetchExternalFormHtml({ url })
      .then(({ html, finalUrl }) => {
        if (!cancelled) {
          currentLiveUrlRef.current = finalUrl;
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
        const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          selector
        );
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

  // Cross-realm focus tracking: attaches the Shadow DOM action pill on the focused input & syncs FormFilla!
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
        setBubbleDismissed(false);
        const root = getFormRoot();
        if (root) {
          scrollAndHighlightField(root, matched.selector);
          refreshBadges(
            root,
            allFieldsRef.current,
            appliedMappingsRef.current,
            matched.selector,
            matched.selector
          );
          void getOrCreateLaser(root).restOnElement(el, { scroll: false });
        }
      }
    },
    [getFormRoot, getOrCreateLaser, refreshBadges]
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
      // DEV-ONLY: Intercept form submissions inside srcDoc iframe so multi-step POST forms (like W3Schools Next) work live!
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
        if (submitter?.name) {
          fd.append(submitter.name, submitter.value || '');
        }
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
            setFieldChats({});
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

      // Auto-fit non-responsive desktop forms that overflow horizontally on slim mobile screens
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
      }, 900);
    }
  };

  // Sync updated vault values & savedFormValues from chat (ignoring our own DOM persist echoes!)
  useEffect(() => {
    const isOwnEcho =
      savedFormValues === lastEmittedFormValuesRef.current &&
      vault === lastSyncedVaultRef.current;
    if (isOwnEcho) return;
    const vaultChanged = vault !== lastSyncedVaultRef.current;
    lastSyncedVaultRef.current = vault;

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

      if (hasAttemptedFill && vaultChanged) {
        const layer1 = runLayer1Matcher(scraped, vault);
        const hydrated = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');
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
      emitSnapshot(scraped, next, hasAttemptedFill || next.length > 0);
    }
  }, [vault, savedFormValues, hasAttemptedFill, getFormRoot, emitSnapshot]);

  const appendFieldChatMsg = useCallback((selector: string, msg: Omit<FieldChatMessage, 'id'>) => {
    setFieldChats((prev) => ({
      ...prev,
      [selector]: [
        ...(prev[selector] ?? []),
        { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ],
    }));
    window.setTimeout(() => {
      fieldChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
  }, []);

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

    const isTemporal = isTemporalFieldType(field.type);
    let finalVal = shouldFormat || isTemporal ? formatValueForField(rawValue, field) : rawValue;

    // For strict HTML5 date/time pickers: if the value isn't valid strict format yet (e.g. mid-typing
    // or natural language like "next Friday"), never falsely mark it Filled ✓!
    if (isTemporal && finalVal.trim() && !isStrictTemporalValid(finalVal, field.type)) {
      if (shouldFormat && getEffectiveApiKey(settings)) {
        const todayIso = new Date().toISOString().slice(0, 10);
        void chatWithFormFillaField({
          field,
          userMessage: `Translate "${finalVal}" into strict HTML5 ${field.type} picker format (today is ${todayIso}).`,
          fieldHistory: [],
          currentFieldStatus: 'empty',
          vault: vaultRef.current,
          settings,
        })
          .then((res) => {
            const translated =
              typeof res.fill_value === 'string'
                ? formatValueForField(res.fill_value, field)
                : '';
            const liveRoot = getFormRoot();
            if (translated && isStrictTemporalValid(translated, field.type) && liveRoot) {
              isApplyingRef.current = true;
              try {
                injectFieldValue(liveRoot, field, translated, true);
              } finally {
                isApplyingRef.current = false;
              }
              persistSnapshotFromDom(liveRoot);
              const nextItem: HydratedFieldMapping = {
                selector: field.selector,
                value: translated,
                tokenizedValue: translated,
                hydratedValue: translated,
                confidence: 1,
                is_ai_generated: true,
                source: 'layer2_ai',
                label: field.label,
              };
              const nextList = [
                ...appliedMappingsRef.current.filter((m) => m.selector !== field.selector),
                nextItem,
              ];
              setAppliedMappings(nextList);
              emitSnapshot(allFieldsRef.current, nextList, true);
              setToastMsg(`Translated “${finalVal}” → ${translated}`);
              window.setTimeout(() => setToastMsg(null), 2600);
            }
          })
          .catch(() => {});
      }
      return;
    }

    if (finalVal.trim() && (field.tagName === 'select' || field.type === 'radio_group')) {
      const resolvedOpt = resolveOptionValue(finalVal, field.selectOptions);
      if (field.type === 'radio_group') {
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

    if (
      persistToVault &&
      saveToMyInfo &&
      !isAiDraft &&
      finalVal.trim() &&
      field.tagName !== 'textarea' &&
      field.type !== 'radio_group' &&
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
          text: `Heads up! You already have "${saveRes.conflict.existingLabel}" saved on your phone. To keep it safe, I saved your new one as "${saveRes.conflict.datedLabel}".`,
          conflict: saveRes.conflict,
        });
      }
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
    hapticSuccess();
    setToastMsg('🎉 Every box on this form is filled!');
    window.setTimeout(() => setToastMsg(null), 2800);
  };

  const showActiveFieldOnForm = () => {
    switchPane('form');
    const field = allFields[activeIdx];
    const root = getFormRoot();
    if (field && root) {
      window.setTimeout(() => {
        scrollAndHighlightField(root, field.selector);
        refreshBadges(root, allFields, appliedMappings, field.selector);
      }, 180);
    }
  };

  const goToSubmitButton = () => {
    switchPane('form');
    const root = getFormRoot();
    if (root) {
      window.setTimeout(() => {
        const found = scrollAndHighlightSubmitButton(root);
        if (found) {
          hapticSuccess();
          setToastMsg('Ready to submit — tap the green-highlighted button!');
          window.setTimeout(() => setToastMsg(null), 3200);
        }
      }, 240);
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
    setAskText('');
    appendFieldChatMsg(field.selector, { role: 'user', text: cleaned });

    if (!getEffectiveApiKey(settings)) {
      appendFieldChatMsg(field.selector, {
        role: 'assistant',
        text: 'Add a DeepSeek API key in AI & Privacy to chat and get smart suggestions.',
      });
      return;
    }

    setIsAskingAi(true);
    try {
      const root = getFormRoot();
      const history = (fieldChats[field.selector] ?? []).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const prevVal = mappingBySelector.get(field.selector)?.hydratedValue ?? '';

      // Prepared locally, ONLY sent if DeepSeek explicitly asks via `need_context`
      const cleanDomain = domain.split('?')[0].split('#')[0];
      const nearby = [activeIdx - 1, activeIdx + 1]
        .filter((i) => i >= 0 && i < allFields.length)
        .map((i) => ({
          num: i + 1,
          label: allFields[i].label,
          filled: mappingBySelector.has(allFields[i].selector),
        }));

      const res = await chatWithFormFillaField({
        field,
        userMessage: cleaned,
        fieldHistory: history,
        currentFieldStatus: prevVal ? 'filled' : 'empty',
        vault,
        settings,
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
        const { value: hydratedVal } = hydrateTokenString(rawFill, vault);
        applyValueToActiveField(hydratedVal, res.is_ai_generated ?? true, true, false);
        filledDisplay = hydratedVal.trim() ? hydratedVal : undefined;
      }

      let conflict: VaultOverwriteConflict | undefined;
      let savedLabel: string | undefined;
      if (res.save_entry && res.save_entry.value?.trim() && saveToMyInfo) {
        const { value: hydratedSaveVal } = hydrateTokenString(res.save_entry.value, vault);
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
            : 'FormFilla could not look that up right now — try again in a second.',
      });
    } finally {
      setIsAskingAi(false);
    }
  };

  const handleAskFormFillaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendFieldChat(askText);
  };

  const updateFieldChatMsg = (
    selector: string,
    msgId: string,
    updater: (msg: FieldChatMessage) => FieldChatMessage
  ) => {
    setFieldChats((prev) => ({
      ...prev,
      [selector]: (prev[selector] ?? []).map((m) => (m.id === msgId ? updater(m) : m)),
    }));
  };

  const mappingBySelector = new Map(appliedMappings.map((m) => [m.selector, m]));
  const fillableFields = allFields.filter((f) => f.type !== 'submit');
  const totalFields = fillableFields.length;
  const filledCount = appliedMappings.length;
  const isCheckboxField = (f: ScrapedField) =>
    f.type === 'checkbox' || f.type === 'checkbox_group';
  const isRequiredCheckbox = (f: ScrapedField) =>
    Boolean(f.required) ||
    /agree|terms|privacy|consent|certify|accept|confirm|acknowledge/i.test(f.label);
  const electiveUncheckedCheckboxes = fillableFields.filter(
    (f) => !mappingBySelector.has(f.selector) && isCheckboxField(f) && !isRequiredCheckbox(f)
  );
  const requiredRemainingFields = fillableFields.filter(
    (f) => !mappingBySelector.has(f.selector) && !(isCheckboxField(f) && !isRequiredCheckbox(f))
  );
  const remainingCount = requiredRemainingFields.length;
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

  const activeFieldMessages = currentField ? fieldChats[currentField.selector] ?? [] : [];

  const renderMirroredControl = () => {
    if (!currentField) return null;

    if (currentField.type === 'submit') {
      return (
        <div
          className="mirrored-submit-card"
          style={{
            marginTop: 8,
            padding: '10px 12px',
            borderRadius: 14,
            background: remainingCount === 0 ? '#ecfdf5' : '#fffbeb',
            border: `1.5px solid ${remainingCount === 0 ? '#6ee7b7' : '#fcd34d'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#0f172a', lineHeight: 1.4 }}>
            {remainingCount === 0 ? (
              <>
                <strong>Finish line!</strong> Every required box is ready. Tap below to spotlight{' '}
                <strong>{currentField.label}</strong> on the form and submit manually.
              </>
            ) : (
              <>
                <strong>{remainingCount} required box{remainingCount === 1 ? '' : 'es'} still left</strong>{' '}
                before submitting — or spotlight <strong>{currentField.label}</strong> on the form now.
              </>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="celebrate-btn"
              style={{ padding: '7px 12px' }}
              onClick={goToSubmitButton}
            >
              Spotlight “{currentField.label}” →
            </button>
            {remainingCount > 0 && (
              <button
                type="button"
                className="ic-secondary-btn"
                style={{ padding: '6px 10px', fontSize: '0.76rem' }}
                onClick={() => {
                  const firstMissing = allFields.findIndex(
                    (f) => f.type !== 'submit' && !mappingBySelector.has(f.selector)
                  );
                  if (firstMissing >= 0) selectFieldIndex(firstMissing, undefined, undefined, true);
                }}
              >
                Back to missing boxes
              </button>
            )}
          </div>
        </div>
      );
    }

    const currentValue = currentMapping?.hydratedValue ?? '';
    const isCheckable = currentField.type === 'checkbox' || currentField.type === 'radio';

    if (currentField.type === 'radio_group' && currentField.groupChoices?.length) {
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
                    .filter((c) => next.has(c.label.trim().toLowerCase()) || next.has(c.value.trim().toLowerCase()))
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
            style={{ resize: 'vertical', minHeight: 74 }}
          />
          <button
            type="button"
            className="tray-chip accent"
            style={{ alignSelf: 'flex-start' }}
            disabled={isAskingAi}
            onClick={() => void sendFieldChat('Draft a warm 2-sentence answer using my background')}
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

    const isTemporal = isTemporalFieldType(currentField.type);
    const inputType = isTemporal
      ? 'text'
      : ['email', 'tel', 'number', 'url', 'password'].includes(currentField.type)
        ? currentField.type
        : 'text';
    const displayValue = isTemporal ? (temporalDraft ?? currentValue) : currentValue;

    return (
      <div className="mirrored-input-row">
        <input
          type={inputType}
          className={`mirrored-field-control ${currentStatusClass}`}
          value={displayValue}
          placeholder={
            currentField.type === 'time'
              ? 'Type time directly (e.g. 7:15 pm)…'
              : currentField.type === 'date'
                ? 'Type date directly (e.g. 2026-05-12)…'
                : `Type ${currentField.label} directly…`
          }
          onChange={(e) => {
            if (isTemporal) setTemporalDraft(e.target.value);
            applyValueToActiveField(e.target.value, false, false, false);
          }}
          onBlur={(e) => {
            if (e.target.value.trim()) {
              applyValueToActiveField(e.target.value, false, true, true);
            }
          }}
        />
        {displayValue && (
          <button
            type="button"
            className="mirrored-clear-btn"
            aria-label="Clear field"
            title="Clear"
            onClick={() => {
              setTemporalDraft(null);
              clearActiveField();
            }}
          >
            <X size={14} />
          </button>
        )}
        <button
          type="button"
          className="mirrored-confirm-btn"
          aria-label="Confirm and go to next empty box"
          title="Confirm & Next empty box"
          onClick={() => {
            hapticSnap();
            jumpToNextEmpty();
          }}
        >
          <Check size={17} strokeWidth={2.8} />
        </button>
      </div>
    );
  };

  const isImmersive = fullScreen && activePane === 'form';
  const hidePagerForKeyboard = isKeyboardOpen && activePane === 'assistant';

  return (
    <div
      className={`workspace-screen ${isImmersive ? 'immersive-fullscreen' : ''}`}
      style={{ padding: isImmersive ? 0 : '4px 0 0', gap: 0 }}
    >
      {/* Unified Single In-App Browser Bar (Replaces redundant double top bar) */}
      {!isImmersive && !hidePagerForKeyboard && (
        <div className="unified-browser-bar">
          <button
            type="button"
            className="browser-back-btn"
            aria-label="Back to chat"
            onClick={() => {
              onFullScreenChange(false);
              onExitToChat?.();
            }}
          >
            <ArrowLeft size={17} />
            <span>Chat</span>
          </button>

          <div className="browser-address-pill" title={domain}>
            <Lock size={12} style={{ flexShrink: 0, color: '#10b981' }} />
            <span className="browser-domain-text">{domain}</span>
            {isLiveUrl && (
              <>
                <button
                  type="button"
                  className="browser-mini-btn"
                  title="Zoom page (100% / 75% / 50%)"
                  onClick={() => setPageZoom((z) => (z === 1 ? 0.75 : z === 0.75 ? 0.5 : 1))}
                >
                  {Math.round(pageZoom * 100)}%
                </button>
                <button
                  type="button"
                  className="browser-mini-btn"
                  title="Rescan form"
                  onClick={() => {
                    const root = getFormRoot();
                    if (root) passiveScanRoot(root);
                  }}
                >
                  <RefreshCw size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              className="browser-mini-btn"
              title={expanded ? 'Exit full screen' : 'Full screen'}
              onClick={() => onFullScreenChange(!expanded)}
            >
              {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          </div>

          <button
            type="button"
            className={`browser-formfilla-toggle ${activePane === 'assistant' ? 'is-open' : ''}`}
            data-haptic="custom"
            onClick={() => switchPane(activePane === 'assistant' ? 'form' : 'assistant')}
          >
            <Sparkles size={14} />
            <span>
              {activePane === 'assistant'
                ? `Form (${filledCount}/${totalFields})`
                : remainingCount > 0
                  ? `FormFilla (${remainingCount})`
                  : 'FormFilla'}
            </span>
          </button>
        </div>
      )}

      {/* Horizontal 2-Pane Sliding Viewport (No Fighting Drag-Panning — Crisp Animated Transitions) */}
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

        <div className={`horizontal-track ${activePane === 'assistant' ? 'show-assistant' : ''}`}>
          {/* ==================== PANE 1: 100% FULL-HEIGHT FORM ==================== */}
          <div
            className={`horizontal-pane ${activePane === 'form' ? 'is-active-pane' : 'is-inactive-pane'} ${
              isImmersive ? 'immersive-pane' : ''
            }`}
          >
            {isImmersive && (
              <div className="fullscreen-floating-bar duo-fs-bar">
                <button
                  type="button"
                  className="fullscreen-exit-pill"
                  aria-label="Back to chat"
                  onClick={() => {
                    onFullScreenChange(false);
                    onExitToChat?.();
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>Chat</span>
                </button>

                <button
                  type="button"
                  className="fullscreen-exit-pill duo-fs-formfilla"
                  aria-label="Switch to FormFilla assistant"
                  onClick={() => switchPane('assistant')}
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

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
                        aria-label="Toggle page zoom"
                        title="Zoom page (100% / 75% / 50%)"
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '3px 7px',
                          borderRadius: 999,
                          background: pageZoom < 1 ? '#eef2ff' : 'transparent',
                          color: pageZoom < 1 ? '#4f46e5' : '#475569',
                        }}
                        onClick={() =>
                          setPageZoom((z) => (z === 1 ? 0.75 : z === 0.75 ? 0.5 : 1))
                        }
                      >
                        {Math.round(pageZoom * 100)}%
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
                    <div className="portal-fallback-card">
                      <FormFillaMascot size={62} mood="reassuring" />
                      <strong>This scholarship portal blocks in-app previews</strong>
                      <p>
                        Government &amp; corporate portals (like banking, university, or national
                        scholarship sites) often block embedded previews for security. Open it
                        directly in your browser with the <strong>FormBuddy Extension</strong>, or
                        copy your saved details from <strong>My Info</strong> in 1 tap.
                      </p>
                      <div className="portal-fallback-actions">
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="laser-fill-primary-btn"
                          style={{ textDecoration: 'none' }}
                        >
                          <span>Open in Browser Tab</span>
                          <ArrowRight size={15} />
                        </a>
                        <button
                          type="button"
                          className="fill-in-chat-secondary-btn"
                          onClick={onOpenMyInfo}
                        >
                          <BookUser size={15} />
                          <span>Open My Info (Copy)</span>
                        </button>
                      </div>
                      <span className="portal-fallback-detail">Details: {loadError}</span>
                    </div>
                  ) : proxyHtml ? (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        flex: 1,
                        position: 'relative',
                        overflow: pageZoom < 1 ? 'auto' : 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      {detectedApplyUrl && (
                        <div className="apply-link-banner">
                          <span>
                            Landing page detected (0 form boxes) — found{' '}
                            <strong>“{detectedApplyUrl.label}”</strong>
                          </span>
                          <a
                            href={detectedApplyUrl.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="apply-link-btn"
                          >
                            Open Apply Page →
                          </a>
                        </div>
                      )}
                      <iframe
                        ref={iframeRef}
                        title={domain}
                        srcDoc={proxyHtml}
                        sandbox="allow-forms allow-scripts allow-same-origin"
                        onLoad={handleIframeLoad}
                        style={{
                          width: `${100 / pageZoom}%`,
                          height: `${100 / pageZoom}%`,
                          flex: 1,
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
                    onManualSubmitted={() =>
                      onBackToChatWithNote(
                        `🎉 Success! You completed and submitted the ${domain} form.`
                      )
                    }
                  />
                )}
              </div>
            </div>

            {/* Unified Lively Pip the Owl + Delayed Glowing Speech Bubble (Pre-fill, Hopping & Post-fill) */}
            {(() => {
              const bubbleState = getMascotBubbleCopy({
                hasAttemptedFill,
                isLoadingPage,
                isAiScanning,
                hoppingProgress,
                filledCount,
                totalFields,
                remainingCount,
                electiveUncheckedCount: electiveUncheckedCheckboxes.length,
                focusedEmptyLabel: currentField && !currentMapping ? currentField.label : undefined,
                focusedBoxNumber: currentField && !currentMapping ? activeIdx + 1 : undefined,
              });
              const fillPct =
                totalFields > 0 ? Math.min(100, Math.round((filledCount / totalFields) * 100)) : 0;

              const handlePrimaryBubbleAction = () => {
                if (hoppingProgress) {
                  skipFillAnimRef.current = true;
                  return;
                }
                if (!hasAttemptedFill) {
                  void triggerFillFormNow();
                } else {
                  switchPane('assistant');
                }
              };

              const handleOwlPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
                mascotDragRef.current = {
                  startY: e.clientY,
                  startBottom: mascotBottomOffset,
                  moved: false,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              };

              const handleOwlPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
                const drag = mascotDragRef.current;
                if (!drag) return;
                const dy = drag.startY - e.clientY;
                if (!drag.moved && Math.abs(dy) > 6) {
                  drag.moved = true;
                  setIsDraggingMascot(true);
                }
                if (drag.moved) {
                  const maxBottom = Math.max(120, Math.round(window.innerHeight * 0.62));
                  const nextBottom = Math.min(maxBottom, Math.max(16, drag.startBottom + dy));
                  setMascotBottomOffset(nextBottom);
                }
              };

              const handleOwlPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
                const drag = mascotDragRef.current;
                mascotDragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                if (drag?.moved) {
                  setIsDraggingMascot(false);
                  return;
                }
                if (bubbleDismissed) {
                  setBubbleDismissed(false);
                } else {
                  handlePrimaryBubbleAction();
                }
              };

              return (
                <div
                  className={`mascot-peek-wrap duo-mascot-dock ${isDraggingMascot ? 'is-dragging' : ''}`}
                  style={{ bottom: `${mascotBottomOffset}px` }}
                >
                  {bubbleRevealed && !bubbleDismissed && (
                    <div
                      key={bubbleState.stageKey}
                      className={`mascot-speech-bubble duo-plush-bubble duo-glow-bubble ${
                        hoppingProgress ? 'is-hopping' : ''
                      }`}
                      role="button"
                      tabIndex={0}
                      onClick={handlePrimaryBubbleAction}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handlePrimaryBubbleAction();
                      }}
                    >
                      <div className="duo-bubble-top">
                        <div className="duo-bubble-copy">
                          <strong className="duo-bubble-headline">{bubbleState.headline}</strong>
                          {bubbleState.subtext && (
                            <span className="duo-bubble-subtext">{bubbleState.subtext}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="mascot-speech-x"
                          aria-label="Hide FormBuddy message"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBubbleDismissed(true);
                          }}
                        >
                          <X size={14} />
                        </button>
                      </div>

                      {hasAttemptedFill && totalFields > 0 && (
                        <div className="duo-progress-track" style={{ height: 6 }}>
                          <div className="duo-progress-fill" style={{ width: `${fillPct}%` }} />
                        </div>
                      )}

                      <div className="mascot-speech-actions">
                        <button
                          type="button"
                          className="mascot-speech-cta duo-bubble-cta"
                          data-haptic="custom"
                          disabled={!hoppingProgress && (isLoadingPage || isAiScanning)}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrimaryBubbleAction();
                          }}
                        >
                          {!hasAttemptedFill && <Zap size={14} />}
                          <span>{bubbleState.ctaLabel}</span>
                          {!isLoadingPage && !isAiScanning && <ArrowRight size={14} />}
                        </button>

                        {hasAttemptedFill && canUndoBatch && (
                          <button
                            type="button"
                            className="mascot-undo-btn duo-quiet-undo"
                            title="Undo last auto-fill"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleUndoLastBatch();
                            }}
                          >
                            <RotateCcw size={12} />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    className="mascot-head-tab duo-owl-peep-btn"
                    data-haptic="custom"
                    aria-label={hasAttemptedFill ? 'Open FormFilla Assistant (drag to move)' : 'Fill my form (drag to move)'}
                    title="Tap to open • Drag up or down to move"
                    onPointerDown={handleOwlPointerDown}
                    onPointerMove={handleOwlPointerMove}
                    onPointerUp={handleOwlPointerUp}
                    onPointerCancel={() => {
                      mascotDragRef.current = null;
                      setIsDraggingMascot(false);
                    }}
                  >
                    {hasAttemptedFill && (
                      <span className={`mascot-count-badge duo-peep-badge ${remainingCount === 0 ? 'done' : ''}`}>
                        {remainingCount > 0 ? remainingCount : '✓'}
                      </span>
                    )}
                    <FormFillaMascot size={94} mood={bubbleState.mood} variant="peep" />
                  </button>
                </div>
              );
            })()}
          </div>

          {/* ==================== PANE 2: ULTRA-SIMPLE FORMFILLA ASSISTANT ==================== */}
          <div
            className={`horizontal-pane ${activePane === 'assistant' ? 'is-active-pane' : 'is-inactive-pane'}`}
          >
            <div className="assistant-shell">
              <div className={`assistant-column ${isKeyboardOpen ? 'keyboard-compact' : ''}`}>
                {/* Unified FormFilla Conversation Frame (Question + Chat + Bottom Numbers + Integrated Ask AI) */}
                <div className={`question-story-card ${isKeyboardOpen ? 'keyboard-open' : ''}`}>
                  {totalFields === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b' }}>
                      <FormFillaMascot size={56} mood="idle" />
                      <p style={{ fontWeight: 700, color: '#0f172a', margin: '10px 0 4px' }}>
                        Waiting for form boxes…
                      </p>
                      <p style={{ fontSize: '0.82rem', margin: 0 }}>
                        Tap the Form tab above and press Fill when your form is visible.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Celebratory Completion Banner */}
                      {remainingCount === 0 && (
                        <div className="celebrate-banner">
                          <span>
                            {electiveUncheckedCheckboxes.length > 0
                              ? `✅ Required boxes ready! (${electiveUncheckedCheckboxes.length} optional checkbox${electiveUncheckedCheckboxes.length === 1 ? '' : 'es'} unchecked: ${electiveUncheckedCheckboxes
                                  .slice(0, 2)
                                  .map((f) => f.label)
                                  .join(', ')})`
                              : `🎉 All ${totalFields} boxes filled!`}
                          </span>
                          <button
                            type="button"
                            className="celebrate-btn"
                            onClick={goToSubmitButton}
                          >
                            Go Submit →
                          </button>
                        </div>
                      )}

                      {/* Main Question Bubble (Pinned normally, un-pins cleanly when keyboard is open) */}
                      {currentField && guidance && (
                        <>
                          <div
                            key={currentField.selector}
                            className={`pinned-question-zone question-slide-body dir-${fieldNavDir}`}
                          >
                            <div className="question-speech-box chat-indented-bubble">
                              <div className="question-speech-title">
                                <FormFillaMascot size={26} mood={mascotMood} />
                                <span className="q-num-circle">#{activeIdx + 1}</span>
                                <span className="q-label-text">{currentField.label}</span>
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
                              {currentField.type !== 'radio_group' &&
                                currentField.type !== 'checkbox_group' &&
                                currentField.type !== 'submit' &&
                                guidance.example && (
                                  <div className="question-inline-example">
                                    e.g. <span>{guidance.example.replace(/^e\.g\.?\s*/i, '')}</span>
                                  </div>
                                )}
                              <div className="mirrored-field-box">{renderMirroredControl()}</div>
                              {currentField.type !== 'submit' && (
                                <label
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    marginTop: 7,
                                    fontSize: '0.73rem',
                                    fontWeight: 600,
                                    color: '#475569',
                                    cursor: 'pointer',
                                    userSelect: 'none',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={saveToMyInfo}
                                    onChange={(e) => setSaveToMyInfo(e.target.checked)}
                                  />
                                  <span>Remember this detail</span>
                                </label>
                              )}
                            </div>
                          </div>

                          {/* Persistent Compact Action Chips + Viewable Vault Key Suggestion Chips */}
                          {currentField.type !== 'submit' && (
                            <div className="compact-chip-bar">
                              <div className="compact-chip-row">
                                <button
                                  type="button"
                                  className="compact-chip primary"
                                  disabled={isAskingAi}
                                  onClick={() =>
                                    void sendFieldChat(
                                      currentField.type === 'radio_group' ||
                                        currentField.type === 'checkbox_group' ||
                                        currentField.tagName === 'select'
                                        ? 'Pick the most likely correct answer for me and explain briefly'
                                        : 'Suggest the best answer for this box'
                                    )
                                  }
                                >
                                  <Sparkles size={11} />
                                  <span>
                                    {currentField.type === 'radio_group' ||
                                    currentField.type === 'checkbox_group' ||
                                    currentField.tagName === 'select'
                                      ? 'Suggest best'
                                      : 'AI suggest'}
                                  </span>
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
                                  disabled={isAskingAi}
                                  onClick={() => {
                                    hapticSnap();
                                    setAskPulse(true);
                                    askInputRef.current?.focus();
                                    window.setTimeout(() => setAskPulse(false), 750);
                                  }}
                                >
                                  <Send size={10} />
                                  <span>Ask AI</span>
                                </button>
                              </div>

                              <VaultSuggestionStrip
                                suggestions={getRelevantVaultSuggestions(currentField, vault, 6)}
                                onPickValue={(entry) =>
                                  applyValueToActiveField(entry.value, false, false, false)
                                }
                                onDeleteFromMemory={onDeleteFromMyInfo}
                              />
                            </div>
                          )}

                          {/* Internally Scrollable Per-Field Mini-Chat */}
                          <div className="field-chat-thread">
                            {activeFieldMessages.map((msg) => (
                                <div
                                  key={msg.id}
                                  className={`field-chat-msg ${msg.role}`}
                                >
                                  <div className="field-chat-bubble">
                                    {msg.role === 'assistant' && (
                                      <div className="field-chat-sender">
                                        <FormFillaMascot size={18} mood="idle" />
                                        <span>FormFilla</span>
                                      </div>
                                    )}
                                    {msg.role === 'assistant' ? (
                                      <MarkdownMessage content={msg.text} streamKey={msg.id} />
                                    ) : (
                                      <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>
                                    )}

                                    {msg.filledValue && (
                                      <div className="field-chat-filled-row">
                                        <span className="field-filled-pill">
                                          <Check size={11} />
                                          <span>Filled #{activeIdx + 1}</span>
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

                                    {/* Zero-Exposure Overwrite Flag Card */}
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
                              ))}

                            {isAskingAi && (
                              <div className="field-chat-msg assistant">
                                <div className="field-chat-bubble thinking">
                                  FormFilla is thinking…
                                </div>
                              </div>
                            )}
                            <div ref={fieldChatEndRef} />
                          </div>

                          {/* Simple 3-Control Footer (Pinned at Bottom of Card) */}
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
                                  onClick={goToSubmitButton}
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
                                  className="tray-chip accent"
                                  onClick={() => {
                                    setShowMoreTools(false);
                                    onOpenMyInfo();
                                  }}
                                >
                                  <BookUser size={12} />
                                  <span>Go to My Info →</span>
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
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}

                  {/* Bottom-Anchored Numbers Strip (with All / Left filter) + Integrated ✨ Ask AI Composer */}
                  <div className="formfilla-bottom-dock">
                    {totalFields > 0 && (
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
                            className={`strip-filter-btn ${remainingCount > 0 ? 'has-left' : ''} ${stripFilter === 'empty' ? 'active' : ''}`}
                            onClick={() => setStripFilter('empty')}
                          >
                            Left ({remainingCount})
                          </button>
                        </div>

                        <button
                          type="button"
                          className="num-nav-btn"
                          aria-label="Previous box"
                          onClick={() => selectFieldIndex(activeIdx - 1, undefined, undefined, true)}
                        >
                          <ChevronLeft size={15} />
                        </button>

                        <div ref={bubbleStripRef} className="h-scroll-strip" style={{ flex: 1 }}>
                          {allFields.map((f, idx) => {
                            const m = mappingBySelector.get(f.selector);
                            const isSubmitStep = f.type === 'submit';
                            if (
                              stripFilter === 'empty' &&
                              (Boolean(m) || isSubmitStep) &&
                              idx !== activeIdx
                            ) {
                              return null;
                            }
                            const cls =
                              idx === activeIdx
                                ? 'active'
                                : isSubmitStep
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
                                onClick={() => selectFieldIndex(idx, undefined, undefined, true)}
                              >
                                <span>{isSubmitStep ? `#${idx + 1} Submit` : `#${idx + 1}`}</span>
                                {!isSubmitStep && m ? <Check size={12} /> : null}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          className="num-nav-btn"
                          aria-label="Next empty box"
                          onClick={jumpToNextEmpty}
                        >
                          <ChevronRight size={15} />
                        </button>
                      </div>
                    )}

                    <form
                      className={`ask-formfilla-bar embedded ${isAskingAi ? 'is-thinking-aura' : ''} ${askPulse ? 'is-focus-pulse' : ''}`}
                      onSubmit={(e) => void handleAskFormFillaSubmit(e)}
                    >
                      <span className="ask-formfilla-badge">
                        <Sparkles size={13} />
                        <span>Ask AI</span>
                      </span>
                      <input
                        ref={askInputRef}
                        type="text"
                        value={askText}
                        disabled={isAskingAi}
                        onChange={(e) => setAskText(e.target.value)}
                        placeholder={
                          isAskingAi
                            ? 'FormFilla is thinking…'
                            : currentField
                              ? `Ask AI anything about #${activeIdx + 1} (${currentField.label})…`
                              : 'Ask FormFilla anything…'
                        }
                      />
                      <button
                        type="submit"
                        className="composer-send-btn ask-send-btn"
                        disabled={!askText.trim() || isAskingAi}
                        aria-label="Ask FormFilla"
                      >
                        <Send size={16} />
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
