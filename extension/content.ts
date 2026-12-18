import {
  applyHydratedMappings,
  clearFieldValue,
  injectFieldValue,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
  scrollAndHighlightSubmitButton,
  syncFieldNumberBadges,
  type FieldBadgeStatus,
} from '../src/engine/domBridge';
import { FormLaserPointer } from '../src/engine/laserPointer';
import type { HydratedFieldMapping, ScrapedField } from '../src/types/copilot';

const BADGE_HOST_ID = 'formbuddy-owl-peek-host';
const LOADED_FLAG = '__formbuddyContentLoaded_v2';
let activeLaser: FormLaserPointer | null = null;
let cachedFields: ScrapedField[] = [];
const badgeStatuses = new Map<string, FieldBadgeStatus>();

function getOrCreatePageLaser(): FormLaserPointer {
  if (activeLaser && activeLaser.isAlive()) return activeLaser;
  activeLaser?.destroy();
  activeLaser = new FormLaserPointer(document.body);
  return activeLaser;
}

function refreshPageBadges(activeSelector: string | null): void {
  if (!document.body) return;
  if (cachedFields.length === 0) {
    cachedFields = scrapeFormFields(document.body);
  }
  syncFieldNumberBadges(document.body, cachedFields, badgeStatuses, activeSelector);
}

function findScrapedFieldForEl(el: HTMLElement): ScrapedField | undefined {
  if (cachedFields.length === 0 && document.body) {
    cachedFields = scrapeFormFields(document.body);
  }
  const id = el.getAttribute('id');
  if (id) {
    const sel = `#${CSS.escape(id)}`;
    const byId =
      cachedFields.find((f) => f.selector === sel) ??
      cachedFields.find((f) => f.groupChoices?.some((c) => c.selector === sel));
    if (byId) return byId;
  }
  const name = el.getAttribute('name')?.trim();
  if (name) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const val = (el as HTMLInputElement).value;
    if ((type === 'radio' || type === 'checkbox') && val) {
      const sel = `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"][value="${CSS.escape(val)}"]`;
      const inGroup = cachedFields.find(
        (f) => f.selector === sel || f.groupChoices?.some((c) => c.selector === sel)
      );
      if (inGroup) return inGroup;
    }
    const byName = cachedFields.find((f) => f.name === name || f.groupName === name);
    if (byName) return byName;
  }
  const idx = el.getAttribute('data-copilot-idx');
  if (idx) {
    const sel = `${el.tagName.toLowerCase()}[data-copilot-idx="${idx}"]`;
    const byIdx = cachedFields.find((f) => f.selector === sel);
    if (byIdx) return byIdx;
  }
  return undefined;
}

function readDomValueForField(field: ScrapedField): string {
  const root = document.body ?? document;
  if (field.type === 'radio_group' && field.groupChoices?.length) {
    const picked = field.groupChoices.find((c) => {
      const node = root.querySelector<HTMLElement>(c.selector);
      if (!node) return false;
      return node.tagName.toUpperCase() === 'INPUT'
        ? Boolean((node as HTMLInputElement).checked)
        : node.getAttribute('aria-checked') === 'true';
    });
    return picked ? picked.label : '';
  }
  if ((field.type === 'checkbox_group' || (field.type === 'checkbox' && field.groupChoices?.length)) && field.groupChoices?.length) {
    return field.groupChoices
      .filter((c) => {
        const node = root.querySelector<HTMLElement>(c.selector);
        if (!node) return false;
        return node.tagName.toUpperCase() === 'INPUT'
          ? Boolean((node as HTMLInputElement).checked)
          : node.getAttribute('aria-checked') === 'true';
      })
      .map((c) => c.label)
      .join(', ');
  }
  const el = root.querySelector<HTMLElement>(field.selector);
  if (!el) return '';
  if (el.getAttribute('role') === 'listbox') {
    const selOpt = el.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    return (selOpt?.getAttribute('data-value') || '').trim();
  }
  const isCheck =
    el.tagName.toUpperCase() === 'INPUT' &&
    ['checkbox', 'radio'].includes((el as HTMLInputElement).type.toLowerCase());
  if (isCheck) return (el as HTMLInputElement).checked ? (el as HTMLInputElement).value || 'true' : '';
  return (el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value || '';
}

let focusSyncTimer: number | null = null;
let valueSyncTimer: number | null = null;

// Two-way Page -> Extension sync: clicking/focusing any field on the page jumps the Side Panel & purple laser!
document.addEventListener('focusin', (e) => {
  const el = e.target as HTMLElement | null;
  if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
  const matched = findScrapedFieldForEl(el);
  if (!matched) return;

  if (focusSyncTimer) window.clearTimeout(focusSyncTimer);
  focusSyncTimer = window.setTimeout(() => {
    focusSyncTimer = null;
    if (activeLaser && activeLaser.isAlive()) {
      void activeLaser.restOnElement(el, { scroll: false });
      refreshPageBadges(matched.selector);
    }
    try {
      chrome.runtime.sendMessage({
        type: 'PAGE_FIELD_FOCUSED',
        selector: matched.selector,
        value: readDomValueForField(matched),
      });
    } catch {
      // Side panel might be closed
    }
  }, 35);
});

const notifyPageValueChange = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
  const matched = findScrapedFieldForEl(el);
  if (!matched) return;
  const val = readDomValueForField(matched);
  if (val.trim()) {
    badgeStatuses.set(matched.selector, 'vault');
  } else {
    badgeStatuses.delete(matched.selector);
  }
  if (activeLaser && activeLaser.isAlive()) {
    refreshPageBadges(matched.selector);
  }
  try {
    chrome.runtime.sendMessage({
      type: 'PAGE_FIELD_CHANGED',
      selector: matched.selector,
      value: val,
    });
  } catch {
    // Side panel might be closed
  }
};

document.addEventListener('change', (e) => notifyPageValueChange(e.target), true);
document.addEventListener(
  'input',
  (e) => {
    if (valueSyncTimer) window.clearTimeout(valueSyncTimer);
    valueSyncTimer = window.setTimeout(() => notifyPageValueChange(e.target), 260);
  },
  true
);

// Multi-page wizard & SPA step detector (Google Forms Next page, Workday steps, etc.)
let lastFormFingerprint = '';
let mutationDebounceTimer: number | null = null;
const computeFormFingerprint = (fields: ScrapedField[]): string =>
  fields
    .filter((f) => f.type !== 'submit')
    .map((f) => `${f.selector}|${f.label}`)
    .join(';;');

function startMultiPageFormObserver(): void {
  if (!document.body || typeof MutationObserver === 'undefined') return;
  try {
    const initial = scrapeFormFields(document.body);
    lastFormFingerprint = computeFormFingerprint(initial);
  } catch {
    // ignore
  }

  const observer = new MutationObserver((mutations) => {
    // Ignore our own badge/laser overlay mutations
    const isRelevant = mutations.some((m) => {
      const target = m.target as HTMLElement | null;
      if (!target) return false;
      if (
        target.id === BADGE_HOST_ID ||
        target.hasAttribute?.('data-copilot-badge-layer') ||
        target.hasAttribute?.('data-copilot-laser-layer')
      ) {
        return false;
      }
      return m.addedNodes.length > 0;
    });
    if (!isRelevant) return;

    if (mutationDebounceTimer) window.clearTimeout(mutationDebounceTimer);
    mutationDebounceTimer = window.setTimeout(() => {
      mutationDebounceTimer = null;
      if (!document.body) return;
      const latest = scrapeFormFields(document.body);
      const nextFp = computeFormFingerprint(latest);
      const fillableCount = latest.filter((f) => f.type !== 'submit').length;
      if (nextFp && nextFp !== lastFormFingerprint && fillableCount >= 1) {
        lastFormFingerprint = nextFp;
        cachedFields = latest;
        if (fillableCount >= 2) mountPeekingOwlBadge();
        try {
          chrome.runtime.sendMessage({
            type: 'PAGE_FORM_CHANGED',
            fieldCount: fillableCount,
            title: document.title,
            url: location.href,
          });
        } catch {
          // Side panel might be closed
        }
      }
    }, 750);
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

window.setTimeout(startMultiPageFormObserver, 1200);

function mountPeekingOwlBadge(): void {
  // Never mount duplicate floating pills inside embedded form iframes (Jotform, Typeform, etc.)
  if (window !== window.top) return;
  if (document.getElementById(BADGE_HOST_ID)) return;

  const host = document.createElement('div');
  host.id = BADGE_HOST_ID;
  host.style.position = 'fixed';
  host.style.right = '16px';
  host.style.bottom = '20px';
  host.style.zIndex = '2147483645';

  const shadow = host.attachShadow({ mode: 'open' });
  const owlUrl = chrome.runtime.getURL('assets/mascot-happy.jpg');

  shadow.innerHTML = `
    <style>
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 9px;
        padding: 7px 12px 7px 7px;
        border-radius: 999px;
        background: #ffffff;
        color: #1e293b;
        border: 1.5px solid #e2e8f0;
        border-bottom: 4px solid #7c3aed;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 13px;
        font-weight: 800;
        cursor: pointer;
        user-select: none;
      }
      .pill:hover { transform: translateY(-1px); }
      .owl {
        width: 30px;
        height: 30px;
        border-radius: 50%;
        object-fit: cover;
      }
      .close {
        margin-left: 2px;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: none;
        background: #f1f5f9;
        color: #64748b;
        font-size: 13px;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
    </style>
    <div class="pill" id="open-btn" role="button" tabindex="0">
      <img class="owl" src="${owlUrl}" alt="" />
      <span>Open RapidFill</span>
      <button class="close" id="close-btn" title="Hide on this page" aria-label="Hide">&times;</button>
    </div>
  `;

  shadow.getElementById('open-btn')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
  });

  shadow.getElementById('close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    host.remove();
  });

  document.body.appendChild(host);
}

// Quietly detect scholarship/application forms (≥ 2 fillable fields) without spamming normal sites
window.setTimeout(() => {
  try {
    const fields = scrapeFormFields(document);
    if (fields.length >= 2) {
      mountPeekingOwlBadge();
    }
  } catch {
    // ignore pages without body
  }
}, 900);

if (!(window as unknown as Record<string, boolean>)[LOADED_FLAG]) {
  (window as unknown as Record<string, boolean>)[LOADED_FLAG] = true;

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  try {
    if (msg?.type === 'SCRAPE_FORM') {
      const root = document.body ?? document;
      const fields = scrapeFormFields(root);
      cachedFields = fields;
      refreshPageBadges(null);
      sendResponse({
        ok: true,
        title: document.title || location.hostname,
        url: location.href,
        fields,
      });
      return true;
    }

    if (msg?.type === 'APPLY_MAPPINGS') {
      const mappings = (msg.mappings || []) as HydratedFieldMapping[];
      void (async () => {
        try {
          const root = document.body ?? document;
          cachedFields = scrapeFormFields(root);
          const orderBySelector = new Map(cachedFields.map((f, idx) => [f.selector, idx]));
          const sorted = [...mappings].sort(
            (a, b) => (orderBySelector.get(a.selector) ?? 999) - (orderBySelector.get(b.selector) ?? 999)
          );

          const laser = getOrCreatePageLaser();
          let appliedCount = 0;
          const appliedSelectors: string[] = [];

          // Beat 1: Glide the glowing purple laser box-by-box and fill one by one
          for (const item of sorted) {
            const targetEl = document.querySelector<HTMLElement>(item.selector);
            if (targetEl) {
              await laser.moveToElement(targetEl);
            }
            const didApply = applyHydratedMappings(root, [item], cachedFields);
            if (didApply > 0) {
              appliedCount += didApply;
              appliedSelectors.push(item.selector);
              badgeStatuses.set(item.selector, item.is_ai_generated ? 'ai' : 'vault');
            }
            refreshPageBadges(item.selector);
          }

          // Beat 2: Highlight required unfilled boxes in translucent red + vibrate red badges
          const filledSet = new Set(badgeStatuses.keys());
          const missingFields = cachedFields.filter(
            (f) =>
              f.type !== 'submit' &&
              !filledSet.has(f.selector) &&
              (f.required || !/\boptional\b/i.test(f.label))
          );

          for (const mf of missingFields) {
            const el = document.querySelector<HTMLElement>(mf.selector);
            if (!el) continue;
            el.style.borderColor = '#EF4444';
            el.style.backgroundColor = 'rgba(239, 68, 68, 0.14)';
            el.style.boxShadow = '0 0 0 2px rgba(239, 68, 68, 0.24)';
            el.dataset.copilotStatus = 'missing';
            refreshPageBadges(null);
            await new Promise((r) => window.setTimeout(r, 110));
          }

          // Rest the living red laser on the first unfilled box (or Submit button if done!)
          const restTarget =
            missingFields[0] ?? cachedFields.find((f) => f.type === 'submit') ?? cachedFields[0];
          if (restTarget) {
            const restEl = document.querySelector<HTMLElement>(restTarget.selector);
            if (restEl) {
              await laser.restOnElement(restEl);
              refreshPageBadges(restTarget.selector);
            }
          }

          sendResponse({ ok: true, applied: appliedCount, appliedSelectors });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Laser fill error' });
        }
      })();
      return true;
    }

    if (msg?.type === 'FILL_SINGLE') {
      const root = document.body ?? document;
      if (cachedFields.length === 0) cachedFields = scrapeFormFields(root);
      const fieldMeta =
        (msg.field as ScrapedField | undefined) ??
        cachedFields.find((f) => f.selector === msg.selector);
      const el = document.querySelector<HTMLElement>(msg.selector);

      if (el || fieldMeta) {
        let ok = false;
        if (fieldMeta) {
          ok = injectFieldValue(root, fieldMeta, String(msg.value ?? ''), Boolean(msg.isAi));
        } else if (el) {
          ok = injectInputValue(
            el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
            String(msg.value ?? ''),
            Boolean(msg.isAi)
          );
        }
        if (ok) {
          if (String(msg.value ?? '').trim()) {
            badgeStatuses.set(msg.selector, msg.isAi ? 'ai' : 'vault');
          } else {
            badgeStatuses.delete(msg.selector);
          }
        }
        refreshPageBadges(msg.selector);
        sendResponse({ ok });
      } else {
        sendResponse({ ok: false });
      }
      return true;
    }

    if (msg?.type === 'CLEAR_SINGLE') {
      const root = document.body ?? document;
      const fieldMeta =
        (msg.field as ScrapedField | undefined) ??
        cachedFields.find((f) => f.selector === msg.selector);
      if (fieldMeta) {
        clearFieldValue(root, fieldMeta);
        badgeStatuses.delete(fieldMeta.selector);
        refreshPageBadges(fieldMeta.selector);
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
      return true;
    }

    if (msg?.type === 'SPOTLIGHT_SUBMIT') {
      const root = document.body ?? document;
      const found = scrollAndHighlightSubmitButton(root);
      const submitField = cachedFields.find((f) => f.type === 'submit');
      if (submitField) {
        const el = document.querySelector<HTMLElement>(submitField.selector);
        if (el) {
          void getOrCreatePageLaser().restOnElement(el);
          refreshPageBadges(submitField.selector);
        }
      }
      sendResponse({ ok: found });
      return true;
    }

    if (msg?.type === 'HIGHLIGHT_FIELD') {
      const found = scrollAndHighlightField(document, msg.selector);
      const el = document.querySelector<HTMLElement>(msg.selector);
      if (el) {
        void getOrCreatePageLaser().restOnElement(el);
        refreshPageBadges(msg.selector);
      }
      sendResponse({ ok: found });
      return true;
    }
  } catch (err) {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : 'DOM error' });
  }
  return false;
});
}
