/// <reference path="./chrome.d.ts" />
import {
  clearFieldNumberBadges,
  clearFieldValue,
  detectLoginWall,
  extractPageTitleHint,
  injectFieldValue,
  scrapeFormFields,
  scrollAndHighlightField,
  scrollAndHighlightSubmitButton,
  syncFieldNumberBadges,
  type FieldBadgeStatus,
} from '../src/engine/domBridge';
import type { ScrapedField } from '../src/types/copilot';

declare global {
  interface Window {
    __FORMBUDDY_CONTENT_LOADED__?: boolean;
  }
}

if (!window.__FORMBUDDY_CONTENT_LOADED__) {
  window.__FORMBUDDY_CONTENT_LOADED__ = true;

  let cachedFields: ScrapedField[] = [];
  const statusMap = new Map<string, FieldBadgeStatus>();
  let activeSelector: string | null = null;
  let observerTimer: number | null = null;

  const rescanAndSyncBadges = () => {
    if (!document.body) return cachedFields;
    cachedFields = scrapeFormFields(document.body);
    for (const f of cachedFields) {
      if (f.isFileUpload) {
        statusMap.set(f.selector, f.currentValue ? 'vault' : 'file');
      } else if (f.currentValue && !statusMap.has(f.selector)) {
        statusMap.set(f.selector, 'vault');
      }
    }
    syncFieldNumberBadges(document.body, cachedFields, statusMap, activeSelector, null);
    return cachedFields;
  };

  const notifyPanelFieldsChanged = () => {
    const prevCount = cachedFields.length;
    const fields = rescanAndSyncBadges();
    void chrome.runtime
      .sendMessage({
        source: 'formbuddy-content',
        event: 'FIELDS_UPDATED',
        fields,
        addedCount: Math.max(0, fields.length - prevCount),
        pageTitle: extractPageTitleHint(document.body),
        url: window.location.href,
      })
      .catch(() => {});
  };

  // Watch for conditional follow-up fields & multi-step wizards live!
  const observer = new MutationObserver(() => {
    if (observerTimer) window.clearTimeout(observerTimer);
    observerTimer = window.setTimeout(() => {
      const prevSels = cachedFields.map((f) => f.selector).join('|');
      const next = scrapeFormFields(document.body);
      const nextSels = next.map((f) => f.selector).join('|');
      if (prevSels !== nextSels) {
        notifyPanelFieldsChanged();
      }
    }, 350);
  });

  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'disabled', 'aria-checked'],
    });
  }

  // Keep badges aligned on scroll/resize
  let rafId = 0;
  const syncBadgePositions = () => {
    if (rafId || cachedFields.length === 0) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      if (document.body) {
        syncFieldNumberBadges(document.body, cachedFields, statusMap, activeSelector, null);
      }
    });
  };
  window.addEventListener('scroll', syncBadgePositions, true);
  window.addEventListener('resize', syncBadgePositions);

  // Sync manual user input/file-pick back to Side Panel
  const handleManualDomChange = () => {
    if (observerTimer) window.clearTimeout(observerTimer);
    observerTimer = window.setTimeout(notifyPanelFieldsChanged, 220);
  };
  document.addEventListener('input', handleManualDomChange, true);
  document.addEventListener('change', handleManualDomChange, true);

  type ContentMsg =
    | { type: 'FB_PING' }
    | { type: 'FB_SCAN' }
    | { type: 'FB_INJECT_BATCH'; items: Array<{ selector: string; value: string; isAi: boolean }> }
    | { type: 'FB_INJECT_ONE'; selector: string; value: string; isAi: boolean }
    | { type: 'FB_CLEAR_ONE'; selector: string }
    | { type: 'FB_CLEAR_BATCH'; selectors: string[] }
    | { type: 'FB_HIGHLIGHT'; selector: string }
    | { type: 'FB_HIGHLIGHT_SUBMIT' }
    | { type: 'FB_CLEAR_BADGES' };

  chrome.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
    const msg = rawMsg as ContentMsg | undefined;
    if (!msg?.type) return;

    if (msg.type === 'FB_PING') {
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'FB_SCAN') {
      const loginWall = detectLoginWall(document.body);
      const fields = loginWall ? [] : rescanAndSyncBadges();
      sendResponse({
        ok: true,
        loginWall,
        fields,
        pageTitle: extractPageTitleHint(document.body),
        url: window.location.href,
      });
      return;
    }

    if (msg.type === 'FB_INJECT_BATCH') {
      if (cachedFields.length === 0) cachedFields = scrapeFormFields(document.body);
      let applied = 0;
      for (const item of msg.items) {
        const field = cachedFields.find((f) => f.selector === item.selector);
        if (field && injectFieldValue(document.body, field, item.value, item.isAi)) {
          statusMap.set(item.selector, item.isAi ? 'ai' : 'vault');
          applied++;
        }
      }
      const updatedFields = rescanAndSyncBadges();
      sendResponse({ ok: true, applied, fields: updatedFields });
      return;
    }

    if (msg.type === 'FB_INJECT_ONE') {
      if (cachedFields.length === 0) cachedFields = scrapeFormFields(document.body);
      const field = cachedFields.find((f) => f.selector === msg.selector);
      const ok = Boolean(field && injectFieldValue(document.body, field, msg.value, msg.isAi));
      if (ok) statusMap.set(msg.selector, msg.isAi ? 'ai' : 'vault');
      activeSelector = msg.selector;
      const updatedFields = rescanAndSyncBadges();
      sendResponse({ ok, fields: updatedFields });
      return;
    }

    if (msg.type === 'FB_CLEAR_ONE') {
      const field = cachedFields.find((f) => f.selector === msg.selector);
      if (field) {
        clearFieldValue(document.body, field);
        statusMap.delete(msg.selector);
      }
      const updatedFields = rescanAndSyncBadges();
      sendResponse({ ok: true, fields: updatedFields });
      return;
    }

    if (msg.type === 'FB_CLEAR_BATCH') {
      for (const sel of msg.selectors) {
        const field = cachedFields.find((f) => f.selector === sel);
        if (field) {
          clearFieldValue(document.body, field);
          statusMap.delete(sel);
        }
      }
      const updatedFields = rescanAndSyncBadges();
      sendResponse({ ok: true, fields: updatedFields });
      return;
    }

    if (msg.type === 'FB_HIGHLIGHT') {
      activeSelector = msg.selector;
      const found = scrollAndHighlightField(document.body, msg.selector);
      rescanAndSyncBadges();
      sendResponse({ ok: found });
      return;
    }

    if (msg.type === 'FB_HIGHLIGHT_SUBMIT') {
      const found = scrollAndHighlightSubmitButton(document.body);
      sendResponse({ ok: found });
      return;
    }

    if (msg.type === 'FB_CLEAR_BADGES') {
      clearFieldNumberBadges(document.body);
      sendResponse({ ok: true });
    }
  });
}
