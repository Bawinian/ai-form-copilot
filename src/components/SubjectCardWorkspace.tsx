import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookUser,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Maximize2,
  Minimize2,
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
  clearActiveFieldHighlight,
  clearInputValue,
  detectLoginWall,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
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

function looksLikeNaturalLanguageRequest(text: string): boolean {
  const trimmed = text.trim();
  if (/^@ai\b/i.test(trimmed)) return true;
  return (
    /\b(whatever|what is|what's|whats|find|look ?up|search|code for|postal code for|zip code for|zip for|make it|rewrite|rephrase|polish|write me|draft|sound more|same as|use my|put my|fill my|idk|i don't know|don't know)\b/i.test(
      trimmed
    ) || /\?$/.test(trimmed)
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

  const [proxyHtml, setProxyHtml] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(isLiveUrl);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const [hasAttemptedFill, setHasAttemptedFill] = useState(false);
  const [canUndoBatch, setCanUndoBatch] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [allFields, setAllFields] = useState<ScrapedField[]>([]);
  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  const [pillText, setPillText] = useState('');
  const [aiModeOn, setAiModeOn] = useState(false);
  const [saveToMyInfo, setSaveToMyInfo] = useState(true);
  const [showInfoPicker, setShowInfoPicker] = useState(false);
  const [showAllFieldsStrip, setShowAllFieldsStrip] = useState(false);
  const [infoSearch, setInfoSearch] = useState('');
  const [keyboardOffset, setKeyboardOffset] = useState(0);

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

  const allFieldsRef = useRef<ScrapedField[]>([]);
  allFieldsRef.current = allFields;
  const appliedMappingsRef = useRef<HydratedFieldMapping[]>([]);
  appliedMappingsRef.current = appliedMappings;

  // Keyboard-avoiding viewport listener so floating pill stays above mobile keyboards
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(diff > 60 ? diff : 0);
    };
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    };
  }, []);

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

  const focusFieldByIndex = useCallback(
    (
      idx: number,
      fieldsOverride?: ScrapedField[],
      mappingsOverride?: HydratedFieldMapping[]
    ) => {
      const fieldsList = fieldsOverride ?? allFieldsRef.current;
      const mappingsList = mappingsOverride ?? appliedMappingsRef.current;
      if (fieldsList.length === 0) return;

      const clamped = ((idx % fieldsList.length) + fieldsList.length) % fieldsList.length;
      const field = fieldsList[clamped];
      const existing = mappingsList.find((m) => m.selector === field.selector);

      setFocusedIdx(clamped);
      setPillText(existing?.hydratedValue ?? '');
      setShowInfoPicker(false);

      const root = getFormRoot();
      if (root) {
        scrollAndHighlightField(root, field.selector);
      }
    },
    [getFormRoot]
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
      if (selector && el.value.trim()) {
        snapshot[selector] = {
          value: el.value,
          isAi: el.dataset.copilotStatus === 'ai',
        };
      }
    }
    onFormValuesChangeRef.current(snapshot);
  }, []);

  // Passive scan on mount/load: scrapes fields, restores previously saved thread values, applies 50vh bottom clearance,
  // and does NOT auto-fill until the user taps the FAB (or opened via "Fill my form right now").
  const passiveScanRoot = useCallback(
    (root: ParentNode) => {
      applyBottomClearance(root, '50vh');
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
      emitSnapshot(scraped, restored, alreadyHadProgress);
      return { scraped, restored };
    },
    [savedFormValues, emitSnapshot]
  );

  // Explicit Fill Trigger (FAB click, "Fill my form right now" from chat, or pill command)
  const triggerFillFormNow = useCallback(
    async (rootOverride?: ParentNode) => {
      const root = rootOverride ?? getFormRoot();
      if (!root) return;

      // 1. Login wall detection!
      if (detectLoginWall(root)) {
        const msg =
          'This page looks like a login screen — sign in first, then tap the FormBuddy button when the form appears.';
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
      setToastMsg(null);

      // 2. Layer 1 ($0 local vault fill)
      const layer1 = runLayer1Matcher(scraped, vault);
      const hydrated1 = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');

      const existingMap = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));
      const newlyFilledSelectors: string[] = [];

      isApplyingRef.current = true;
      try {
        for (const item of hydrated1) {
          if (!existingMap.has(item.selector)) {
            newlyFilledSelectors.push(item.selector);
          }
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

      // 3. Batch Layer 2 DeepSeek triage on remaining fields (zero PII)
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

      // Enable 6-second Batch Undo if we newly filled at least 1 field
      if (newlyFilledSelectors.length > 0) {
        lastBatchSelectorsRef.current = newlyFilledSelectors;
        setCanUndoBatch(true);
        window.setTimeout(() => setCanUndoBatch(false), 6000);
      }

      // Auto-focus first empty field (or first amber AI field) so user can immediately review/finish
      const finalFilledSet = new Set(currentMerged.map((m) => m.selector));
      const firstEmptyIdx = scraped.findIndex((f) => !finalFilledSet.has(f.selector));
      if (firstEmptyIdx >= 0) {
        focusFieldByIndex(firstEmptyIdx, scraped, currentMerged);
      } else {
        const firstAmber = currentMerged.find((m) => m.is_ai_generated);
        const amberIdx = firstAmber
          ? scraped.findIndex((f) => f.selector === firstAmber.selector)
          : 0;
        focusFieldByIndex(amberIdx >= 0 ? amberIdx : 0, scraped, currentMerged);
      }

      const remainingCount = scraped.length - currentMerged.length;
      setToastMsg(
        remainingCount === 0
          ? `All ${scraped.length} fields filled! Use ‹ › below to review, then submit.`
          : `Filled ${currentMerged.length} of ${scraped.length} fields.`
      );
      window.setTimeout(() => setToastMsg(null), 3500);
    },
    [getFormRoot, domain, vault, settings, emitSnapshot, persistSnapshotFromDom, focusFieldByIndex]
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

  // Mount DemoPortal passively (and auto-fill only if opened via "Fill my form right now")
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

  // Trigger auto-fill if user re-enters an already mounted card via "Fill my form right now"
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

  // Cross-realm safe focus detection (works for both DemoPortal AND same-origin iframe elements!)
  const handleFieldFocusFromPage = useCallback(
    (target: EventTarget | null) => {
      if (isApplyingRef.current || !target) return;
      const el = target as HTMLElement;
      if (typeof el.getAttribute !== 'function') return;
      const selector = getElementSelector(el);
      if (!selector) return;
      const idx = allFieldsRef.current.findIndex((f) => f.selector === selector);
      if (idx >= 0) {
        focusFieldByIndex(idx);
      }
    },
    [focusFieldByIndex]
  );

  const handleIframeLoad = () => {
    setIsLoadingPage(false);
    const root = getFormRoot();
    if (!root) return;

    const { scraped } = passiveScanRoot(root);

    const doc = iframeRef.current?.contentDocument;
    if (doc) {
      const onDocInput = () => {
        if (doc.body) persistSnapshotFromDom(doc.body);
      };
      const onDocFocusOrClick = (e: Event) => handleFieldFocusFromPage(e.target);
      doc.addEventListener('input', onDocInput);
      doc.addEventListener('change', onDocInput);
      doc.addEventListener('focusin', onDocFocusOrClick);
      doc.addEventListener('click', onDocFocusOrClick);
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

  // Sync updated vault values & savedFormValues from chat (e.g. numbered chat replies or Secure Mode!)
  useEffect(() => {
    const root = getFormRoot();
    if (!root) return;
    const scraped = scrapeFormFields(root);
    if (scraped.length === 0) return;

    let changed = false;
    const bySelector = new Map(appliedMappingsRef.current.map((m) => [m.selector, m]));

    isApplyingRef.current = true;
    try {
      // Apply any newly saved thread formValues (e.g., from chat numbered reply / Secure Mode)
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

      // If user already triggered fill, also live-sync updated vault entries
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

  const mappingBySelector = new Map(appliedMappings.map((m) => [m.selector, m]));
  const focusedField = focusedIdx !== null ? allFields[focusedIdx] ?? null : null;
  const focusedMapping = focusedField ? mappingBySelector.get(focusedField.selector) : undefined;
  const totalFields = allFields.length;

  const dismissFocus = () => {
    const root = getFormRoot();
    if (root) clearActiveFieldHighlight(root);
    setFocusedIdx(null);
    setShowInfoPicker(false);
    setInfoSearch('');
    setPillText('');
  };

  const focusNextEmpty = () => {
    const start = focusedIdx ?? -1;
    for (let offset = 1; offset <= allFields.length; offset++) {
      const idx = (start + offset) % allFields.length;
      if (!mappingBySelector.has(allFields[idx].selector)) {
        setFocusedIdx(idx);
        setPillText('');
        setShowInfoPicker(false);
        const root = getFormRoot();
        if (root) scrollAndHighlightField(root, allFields[idx].selector);
        return;
      }
    }
    setToastMsg('Every field on this page is filled!');
    window.setTimeout(() => setToastMsg(null), 3000);
  };

  const fillFocusedField = (rawValue: string, isAiDraft: boolean) => {
    const root = getFormRoot();
    if (!focusedField || !root) return;
    const formatted = formatValueForField(rawValue, focusedField);
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      focusedField.selector
    );

    if (el) {
      isApplyingRef.current = true;
      try {
        injectInputValue(el, formatted, isAiDraft);
      } finally {
        isApplyingRef.current = false;
      }
      persistSnapshotFromDom(root);
    }

    if (saveToMyInfo && !isAiDraft && focusedField.tagName !== 'textarea') {
      const key = focusedField.label
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      onSaveToMyInfo(key, focusedField.label, rawValue);
    }

    const nextMapping: HydratedFieldMapping = {
      selector: focusedField.selector,
      value: formatted,
      tokenizedValue: formatted,
      hydratedValue: formatted,
      confidence: 1,
      is_ai_generated: isAiDraft,
      source: isAiDraft ? 'layer2_ai' : 'layer1_vault',
      label: focusedField.label,
    };

    const nextList = [
      ...appliedMappings.filter((m) => m.selector !== focusedField.selector),
      nextMapping,
    ];
    setAppliedMappings(nextList);
    setHasAttemptedFill(true);
    emitSnapshot(allFields, nextList, true);
    setPillText(formatted);
    setShowInfoPicker(false);
  };

  const clearFocusedField = () => {
    const root = getFormRoot();
    if (!focusedField || !root) return;
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      focusedField.selector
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
    const nextList = appliedMappings.filter((m) => m.selector !== focusedField.selector);
    setAppliedMappings(nextList);
    emitSnapshot(allFields, nextList, hasAttemptedFill);
    setPillText('');
  };

  const handlePillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = pillText.trim();
    if (!raw || isDrafting) return;

    // Allow triggering form fill right from the floating pill!
    if (looksLikeFillNowCommand(raw)) {
      setPillText('');
      await triggerFillFormNow();
      return;
    }

    // If no field is focused yet, focus the first empty field automatically
    let targetField = focusedField;
    if (!targetField && allFields.length > 0) {
      const firstEmptyIdx = allFields.findIndex((f) => !mappingBySelector.has(f.selector));
      const idx = firstEmptyIdx >= 0 ? firstEmptyIdx : 0;
      setFocusedIdx(idx);
      targetField = allFields[idx];
      const root = getFormRoot();
      if (root) scrollAndHighlightField(root, targetField.selector);
    }
    if (!targetField) return;

    const shouldUseAi = aiModeOn || looksLikeNaturalLanguageRequest(raw);
    if (shouldUseAi && getEffectiveApiKey(settings)) {
      setIsDrafting(true);
      try {
        const cleaned = raw.replace(/^@ai\s*/i, '').trim();
        const resolved = await resolveUserFieldInput(targetField, cleaned, vault, settings);
        const { value } = hydrateTokenString(resolved.resolved_value, vault);
        fillFocusedField(value, resolved.is_ai_generated);
        if (resolved.note) {
          setToastMsg(resolved.note);
          window.setTimeout(() => setToastMsg(null), 3500);
        }
      } catch (err) {
        setToastMsg(err instanceof Error ? err.message : 'AI lookup failed — try typing directly.');
        window.setTimeout(() => setToastMsg(null), 3500);
      } finally {
        setIsDrafting(false);
      }
      return;
    }

    fillFocusedField(raw, false);
  };

  // Build compact horizontal suggestions for Tray B
  const buildSuggestions = (): Array<{ label: string; onClick: () => void; accent?: boolean }> => {
    if (!focusedField) return [];
    const chips: Array<{ label: string; onClick: () => void; accent?: boolean }> = [];

    if (focusedField.tagName === 'select' && focusedField.options) {
      for (const opt of focusedField.options.filter((o) => !/^select|^choose/i.test(o)).slice(0, 4)) {
        chips.push({ label: opt, onClick: () => fillFocusedField(opt, false) });
      }
    }

    if (focusedField.tagName === 'textarea') {
      chips.push({
        label: 'Academic Story',
        accent: true,
        onClick: () => {
          const { value } = hydrateTokenString('{{ACADEMIC_BIO}}', vault);
          fillFocusedField(value, false);
        },
      });
    }

    // Surface matching vault entries as 1-tap horizontal suggestions (ignoring generic stop-words)
    const STOP_WORDS = new Set(['address', 'code', 'number', 'name', 'level', 'info', 'field', 'your']);
    const labelWords = focusedField.label
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
    const matchingVault =
      labelWords.length === 0
        ? []
        : vault
            .filter((v) =>
              labelWords.some(
                (w) => v.label.toLowerCase().includes(w) || v.key.toLowerCase().includes(w)
              )
            )
            .slice(0, 2);

    for (const entry of matchingVault) {
      chips.push({
        label: `${entry.label}: ${entry.value.slice(0, 18)}${entry.value.length > 18 ? '…' : ''}`,
        onClick: () => fillFocusedField(entry.value, false),
      });
    }

    chips.push({
      label: showInfoPicker ? 'Close My Info' : 'My Info',
      accent: showInfoPicker,
      onClick: () => setShowInfoPicker((v) => !v),
    });

    return chips;
  };

  const suggestions = buildSuggestions();
  const guidance = focusedField ? getFieldGuidance(focusedField) : null;
  const filteredVault = vault.filter((v) => {
    const q = infoSearch.trim().toLowerCase();
    if (!q) return true;
    return v.label.toLowerCase().includes(q) || v.value.toLowerCase().includes(q);
  });

  return (
    <div className="workspace-screen">
      {/* Full-Height Floating Subject Card — Zero Vertical Dock Stealing Space! */}
      <div className={`subject-card-frame ${expanded ? 'expanded' : ''}`}>
        <div className="subject-card-header">
          <div className="domain-pill">
            <Lock size={12} />
            <span>{domain}</span>
          </div>
          <div className="subject-card-actions">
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
              : { paddingBottom: '50vh' }
          }
          onInput={() => {
            if (!isLiveUrl && formRef.current) persistSnapshotFromDom(formRef.current);
          }}
          onFocusCapture={(e) => {
            if (!isLiveUrl) handleFieldFocusFromPage(e.target);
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

      {/* True Floating Overlay Anchor (Keyboard-Avoiding) */}
      <div
        className="floating-overlay-anchor"
        style={keyboardOffset > 0 ? { bottom: keyboardOffset + 12 } : undefined}
      >
        {/* Status / Login Toast */}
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

        {/* Morphing FormBuddy FAB Row (Right before fill -> Left as 'Form filled' after fill) */}
        <div className={`fab-row ${hasAttemptedFill ? 'filled' : ''}`}>
          {!hasAttemptedFill ? (
            <button
              type="button"
              className="formbuddy-fab"
              disabled={isLoadingPage || isAiScanning}
              onClick={() => void triggerFillFormNow()}
            >
              <Zap size={15} />
              <span>{isAiScanning ? 'Filling…' : 'Fill my form right now'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="formbuddy-fab filled"
                disabled={isAiScanning}
                title="Tap to re-scan & fill any new fields"
                onClick={() => void triggerFillFormNow()}
              >
                <Check size={13} />
                <span>
                  {isAiScanning
                    ? 'AI checking…'
                    : `Form filled (${appliedMappings.length}/${totalFields})`}
                </span>
              </button>
              {canUndoBatch && (
                <button
                  type="button"
                  className="formbuddy-fab undo"
                  onClick={handleUndoLastBatch}
                >
                  <RotateCcw size={12} />
                  <span>Undo</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Unified Frosted Sheet: Rank #4 (Suggestions) -> #3 (2-line Example & Explanation) -> #2 (Dark Anchor Scroller) -> #1 (Hero Input Pill) */}
        <div className="unified-sheet">
          {/* Expandable All-Fields Horizontal Strip (when user taps center scroller label) */}
          {showAllFieldsStrip && totalFields > 0 && (
            <div className="sheet-sec-suggestions">
              <div className="h-scroll-strip">
                {allFields.map((f, idx) => {
                  const m = mappingBySelector.get(f.selector);
                  const dotColor = !m
                    ? '#cbd5e1'
                    : m.is_ai_generated
                      ? '#f59e0b'
                      : '#10b981';
                  const isAct = idx === focusedIdx;
                  return (
                    <button
                      key={f.selector}
                      type="button"
                      className={`tray-chip ${isAct ? 'accent' : ''}`}
                      onClick={() => {
                        focusFieldByIndex(idx);
                        setShowAllFieldsStrip(false);
                      }}
                    >
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: dotColor,
                          flexShrink: 0,
                        }}
                      />
                      <span>{f.label.length > 16 ? `${f.label.slice(0, 15)}…` : f.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Rank #4: Quiet Suggestions, My Info & Save toggle (only when a field is focused) */}
          {focusedField && (
            <div className="sheet-sec-suggestions">
              <div className="h-scroll-strip">
                {focusedField.tagName !== 'textarea' && (
                  <button
                    type="button"
                    className="tray-chip"
                    aria-pressed={saveToMyInfo}
                    title="Toggle whether your answer is saved to My Info for future forms"
                    onClick={() => setSaveToMyInfo((v) => !v)}
                    style={
                      saveToMyInfo
                        ? {
                            background: '#ecfdf5',
                            borderColor: '#a7f3d0',
                            color: '#065f46',
                          }
                        : undefined
                    }
                  >
                    <Bookmark size={11} />
                    <span>{saveToMyInfo ? 'Save to My Info: On' : 'Save: Off'}</span>
                  </button>
                )}
                {suggestions.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className={`tray-chip ${chip.accent ? 'accent' : ''}`}
                    onClick={chip.onClick}
                  >
                    {chip.label === 'My Info' || chip.label === 'Close My Info' ? (
                      <BookUser size={12} />
                    ) : null}
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Compact Inline Searchable My Info Picker */}
          {focusedField && showInfoPicker && (
            <div
              style={{
                padding: '7px 10px',
                background: '#ffffff',
                borderBottom: '1px solid rgba(15,23,42,0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              <input
                type="text"
                value={infoSearch}
                onChange={(e) => setInfoSearch(e.target.value)}
                placeholder="Search My Info..."
                style={{
                  width: '100%',
                  padding: '5px 9px',
                  borderRadius: 8,
                  border: '1px solid rgba(15,23,42,0.12)',
                  fontSize: '0.78rem',
                  boxSizing: 'border-box',
                }}
              />
              <div className="h-scroll-strip">
                {filteredVault.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className="tray-chip"
                    onClick={() => fillFocusedField(entry.value, false)}
                  >
                    <strong>{entry.label}:</strong> {entry.value.slice(0, 20)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Rank #3: 2-line Example (distinct colored badge) + Muted Explanation */}
          {focusedField && guidance && (
            <div className="sheet-sec-explain">
              <div className="explain-example-line">
                <span className="example-tag">Example</span>
                <span className="example-value">{guidance.example}</span>
                <button
                  type="button"
                  className="mini-icon-btn"
                  aria-label="Hide field details"
                  onClick={dismissFocus}
                  style={{ marginLeft: 'auto', padding: 2 }}
                >
                  <X size={13} />
                </button>
              </div>
              <div className="explain-why-line">{guidance.explanation}</div>
            </div>
          )}

          {/* Current Filled Data bar with Cancel/Clear (when editing a filled box) */}
          {focusedField && focusedMapping && (
            <div className={`tray-current ${focusedMapping.is_ai_generated ? 'ai' : ''}`}>
              <span className="tray-current-val">
                <strong>{focusedMapping.is_ai_generated ? 'AI filled:' : 'Filled:'}</strong>{' '}
                {focusedMapping.hydratedValue}
              </span>
              <button
                type="button"
                className="tray-cancel-btn"
                onClick={clearFocusedField}
              >
                <X size={12} />
                <span>Cancel</span>
              </button>
            </div>
          )}

          {/* Rank #2: Dark Anchor Field Scroller */}
          {(hasAttemptedFill || focusedField) && totalFields > 0 && (
            <div className="field-stepper-row">
              <button
                type="button"
                className="stepper-caret-btn"
                aria-label="Previous field"
                title="Previous field"
                onClick={() => focusFieldByIndex((focusedIdx ?? 0) - 1)}
              >
                <ChevronLeft size={15} />
              </button>

              <button
                type="button"
                className="stepper-center-btn"
                title="Tap to see all fields"
                onClick={() => setShowAllFieldsStrip((v) => !v)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    flexShrink: 0,
                    background: !focusedMapping
                      ? '#cbd5e1'
                      : focusedMapping.is_ai_generated
                        ? '#f59e0b'
                        : '#10b981',
                  }}
                />
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {focusedField
                    ? `${(focusedIdx ?? 0) + 1}/${totalFields} • ${focusedField.label}`
                    : `Browse all ${totalFields} fields`}
                </span>
              </button>

              <button
                type="button"
                className="stepper-caret-btn"
                aria-label="Next field"
                title="Next field"
                onClick={() => focusFieldByIndex((focusedIdx ?? -1) + 1)}
              >
                <ChevronRight size={15} />
              </button>

              {appliedMappings.length < totalFields && (
                <button
                  type="button"
                  className="stepper-next-empty"
                  onClick={focusNextEmpty}
                >
                  Next empty
                </button>
              )}
            </div>
          )}

          {/* Rank #1: Hero Floating Pill Input with ✨ AI Toggler */}
          <div className="sheet-input-wrap">
            <form className="floating-pill-bar" onSubmit={(e) => void handlePillSubmit(e)}>
              <button
                type="button"
                className={`ai-mode-toggle ${aiModeOn ? 'on' : ''}`}
                aria-pressed={aiModeOn}
                title="Toggle AI mode to look up, draft, or rewrite"
                onClick={() => setAiModeOn((v) => !v)}
              >
                <Sparkles size={12} />
                <span>AI</span>
              </button>
              <input
                type="text"
                value={pillText}
                disabled={isDrafting}
                onChange={(e) => setPillText(e.target.value)}
                placeholder={
                  isDrafting
                    ? 'Asking FormBuddy AI…'
                    : focusedField
                      ? aiModeOn
                        ? `Ask AI for "${focusedField.label}"…`
                        : `Fill "${focusedField.label}"…`
                      : 'Type "fill my form right now" or tap a box…'
                }
              />
              <button
                type="submit"
                className="composer-send-btn"
                disabled={!pillText.trim() || isDrafting}
                aria-label="Submit"
                style={{ width: 32, height: 32 }}
              >
                <Send size={14} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
