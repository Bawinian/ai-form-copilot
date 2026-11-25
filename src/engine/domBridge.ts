import type { HydratedFieldMapping, ScrapedField } from '../types/copilot';

function cleanLabelText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/[\s:*]+$/, '')
    .trim();
}

function readLabelTextWithoutBadges(labelEl: Element | null): string {
  if (!labelEl) return '';
  const clone = labelEl.cloneNode(true) as Element;
  clone.querySelectorAll('[data-copilot-badge]').forEach((b) => b.remove());
  return cleanLabelText(clone.textContent || '');
}

function getFieldLabel(el: HTMLElement, root: ParentNode): string {
  const id = el.getAttribute('id');
  if (id) {
    const explicitText = readLabelTextWithoutBadges(
      root.querySelector(`label[for="${CSS.escape(id)}"]`)
    );
    if (explicitText) return explicitText;
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const labelledText = readLabelTextWithoutBadges(
      root.querySelector(`#${CSS.escape(labelledBy.split(/\s+/)[0])}`)
    );
    if (labelledText) return labelledText;
  }

  const wrappingText = readLabelTextWithoutBadges(el.closest('label'));
  if (wrappingText) return wrappingText;

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel?.trim()) return cleanLabelText(ariaLabel);

  const placeholder = el.getAttribute('placeholder');
  if (placeholder?.trim()) return cleanLabelText(placeholder);

  return cleanLabelText(el.getAttribute('name') || id || 'Unnamed Field');
}

function buildUniqueSelector(el: HTMLElement, index: number): string {
  const id = el.getAttribute('id');
  if (id) return `#${CSS.escape(id)}`;

  const name = el.getAttribute('name');
  if (name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;

  return `${el.tagName.toLowerCase()}[data-copilot-idx="${index}"]`;
}

export function scrapeFormFields(root: ParentNode): ScrapedField[] {
  const elements = Array.from(
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]), textarea, select'
    )
  );

  return elements.map((el, index) => {
    if (!el.getAttribute('id') && !el.getAttribute('name')) {
      el.setAttribute('data-copilot-idx', String(index));
    }

    const tagName = el.tagName.toLowerCase() as 'input' | 'textarea' | 'select';
    const selectOptions =
      tagName === 'select'
        ? Array.from((el as HTMLSelectElement).options).map((opt) => ({
            value: opt.value,
            label: opt.text.trim() || opt.value,
          }))
        : undefined;
    const options = selectOptions
      ? selectOptions.map((o) => o.label).filter(Boolean)
      : undefined;
    const inputType = tagName === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : tagName;
    const isCheckable = inputType === 'checkbox' || inputType === 'radio';

    return {
      selector: buildUniqueSelector(el, index),
      id: el.id || '',
      name: el.getAttribute('name') || '',
      type: inputType,
      tagName,
      label: getFieldLabel(el, root),
      placeholder: el.getAttribute('placeholder') || '',
      autocomplete: el.getAttribute('autocomplete') || '',
      maxLength:
        'maxLength' in el && typeof el.maxLength === 'number' && el.maxLength > 0
          ? el.maxLength
          : undefined,
      required: el.hasAttribute('required'),
      currentValue: el.value || '',
      options,
      selectOptions,
      checked: isCheckable ? (el as HTMLInputElement).checked : undefined,
    };
  });
}

/**
 * Modern Framework Input Dispatch (React / Angular / Vue compatible, iframe-safe)
 * + Visual Safety Review color coding:
 *   - Green (#10B981): Verified exact match from Local Vault
 *   - Amber (#F59E0B): AI-drafted or transformed response
 */
export function injectInputValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
  isAiGenerated: boolean
): void {
  const tag = element.tagName.toUpperCase();
  const inputType = tag === 'INPUT' ? (element as HTMLInputElement).type.toLowerCase() : '';
  if (inputType === 'file') {
    return;
  }

  const view = element.ownerDocument?.defaultView ?? window;

  if (inputType === 'checkbox' || inputType === 'radio') {
    const inputEl = element as HTMLInputElement;
    const shouldCheck = !/^(false|no|0|off|unchecked)$/i.test(value.trim());
    inputEl.checked = shouldCheck;
    inputEl.dispatchEvent(new view.Event('click', { bubbles: true }));
    inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
    inputEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return;
  }

  let finalValue = value;
  if (tag === 'SELECT') {
    const selectEl = element as HTMLSelectElement;
    const lowerVal = value.trim().toLowerCase();
    const matchByValue = Array.from(selectEl.options).find(
      (o) => o.value.trim().toLowerCase() === lowerVal
    );
    const matchByText = Array.from(selectEl.options).find(
      (o) => o.text.trim().toLowerCase() === lowerVal
    );
    const matchPartial = Array.from(selectEl.options).find(
      (o) => o.text.trim().toLowerCase().includes(lowerVal) && o.value.trim().length > 0
    );
    if (matchByValue) finalValue = matchByValue.value;
    else if (matchByText) finalValue = matchByText.value;
    else if (matchPartial) finalValue = matchPartial.value;
  }

  const proto =
    tag === 'TEXTAREA'
      ? view.HTMLTextAreaElement.prototype
      : tag === 'SELECT'
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;

  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(element, finalValue);
  } else {
    element.value = finalValue;
  }

  element.dispatchEvent(new view.Event('input', { bubbles: true }));
  element.dispatchEvent(new view.Event('change', { bubbles: true }));
  element.dispatchEvent(new view.Event('blur', { bubbles: true }));

  const borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
  const bgTint = isAiGenerated ? '#FFFBEB' : '#ECFDF5';
  element.style.borderColor = borderColor;
  element.style.backgroundColor = bgTint;
  element.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
}

export function clearInputValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
): void {
  const tag = element.tagName.toUpperCase();
  const inputType = tag === 'INPUT' ? (element as HTMLInputElement).type.toLowerCase() : '';
  if (inputType === 'file') return;

  const view = element.ownerDocument?.defaultView ?? window;

  if (inputType === 'checkbox' || inputType === 'radio') {
    const inputEl = element as HTMLInputElement;
    inputEl.checked = false;
    inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
  } else {
    const proto =
      tag === 'TEXTAREA'
        ? view.HTMLTextAreaElement.prototype
        : tag === 'SELECT'
          ? view.HTMLSelectElement.prototype
          : view.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(element, '');
    } else {
      element.value = '';
    }
    element.dispatchEvent(new view.Event('input', { bubbles: true }));
    element.dispatchEvent(new view.Event('change', { bubbles: true }));
  }

  element.style.borderColor = '';
  element.style.backgroundColor = '';
  delete element.dataset.copilotStatus;
}

export function applyHydratedMappings(root: ParentNode, mappings: HydratedFieldMapping[]): number {
  let appliedCount = 0;
  for (const mapping of mappings) {
    const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      mapping.selector
    );
    if (!el) continue;
    injectInputValue(el, mapping.hydratedValue, mapping.is_ai_generated);
    appliedCount += 1;
  }
  return appliedCount;
}

export function clearActiveFieldHighlight(root: ParentNode): void {
  const activeEls = root.querySelectorAll<HTMLElement>('[data-copilot-active="true"]');
  for (const prev of activeEls) {
    prev.style.outline = prev.dataset.copilotPrevOutline ?? '';
    prev.style.outlineOffset = prev.dataset.copilotPrevOutlineOffset ?? '';
    prev.style.boxShadow = prev.dataset.copilotPrevBoxShadow ?? '';
    delete prev.dataset.copilotActive;
    delete prev.dataset.copilotPrevOutline;
    delete prev.dataset.copilotPrevOutlineOffset;
    delete prev.dataset.copilotPrevBoxShadow;
  }
}

export function scrollAndHighlightField(root: ParentNode, selector: string): boolean {
  clearActiveFieldHighlight(root);
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) return false;

  el.dataset.copilotPrevOutline = el.style.outline;
  el.dataset.copilotPrevOutlineOffset = el.style.outlineOffset;
  el.dataset.copilotPrevBoxShadow = el.style.boxShadow;
  el.dataset.copilotActive = 'true';

  el.style.scrollMarginTop = '56px';
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.style.outline = '2.5px solid #4F46E5';
  el.style.outlineOffset = '2px';
  el.style.boxShadow = '0 0 0 5px rgba(79, 70, 229, 0.22)';

  return true;
}

export function detectLoginWall(root: ParentNode): boolean {
  const passwordInputs = root.querySelectorAll('input[type="password"]');
  if (passwordInputs.length === 0) return false;

  const visibleInputs = root.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select'
  );

  // Small form with a password field (e.g. email/username + password + optional remember-me)
  if (visibleInputs.length <= 4) {
    return true;
  }

  // Check page/form text for explicit sign-in wall cues without signup/register cues
  const textSample = (root.textContent || '').slice(0, 1200).toLowerCase();
  const hasLoginCue = /\b(sign in|log in|login to continue|forgot password)\b/i.test(textSample);
  const hasRegisterCue = /\b(create account|sign up|registration form|register now)\b/i.test(textSample);
  return hasLoginCue && !hasRegisterCue;
}

export function applyBottomClearance(root: ParentNode, clearance = '50vh'): void {
  const el = root as HTMLElement;
  if (el && el.style) {
    el.style.paddingBottom = clearance;
  }
}

export type FieldBadgeStatus = 'empty' | 'vault' | 'ai';

export interface FocusedFieldActionOptions {
  selector: string;
  fieldNumber: number;
  isFilled: boolean;
  quickFillLabel?: string;
  onOpenAssistant: (selector: string) => void;
  onQuickFill?: (selector: string) => void;
  onClear?: (selector: string) => void;
}

const BADGE_LAYER_ATTR = 'data-copilot-badge-layer';

/**
 * Zero-mutation Paint-by-Numbers circle badges (1, 2, 3...) and focused-input action pill
 * rendered in a detached Shadow DOM overlay layer using getBoundingClientRect() — never injects
 * children into host form containers and shields styles from host CSS, so it cannot break
 * React/Vue/Angular reconciliation, Flexbox/Grid layouts, or login walls.
 */
export function syncFieldNumberBadges(
  root: ParentNode,
  fields: ScrapedField[],
  statusBySelector: Map<string, FieldBadgeStatus>,
  activeSelector: string | null,
  focusedAction?: FocusedFieldActionOptions | null
): void {
  if (detectLoginWall(root)) {
    clearFieldNumberBadges(root);
    return;
  }

  const rootEl = root as HTMLElement;
  const doc = rootEl.ownerDocument ?? document;
  const view = doc.defaultView ?? window;
  const isIframeDoc = doc !== document;

  // For iframe docs, use a viewport-fixed overlay on documentElement (auto-clipped to iframe).
  // For inline DemoPortal, use a relative overlay on the form root (auto-scrolls & clips inside card).
  const hostContainer = isIframeDoc ? doc.documentElement : rootEl;
  if (!isIframeDoc && getComputedStyle(rootEl).position === 'static') {
    rootEl.style.position = 'relative';
  }

  let host = hostContainer.querySelector<HTMLElement>(`:scope > [${BADGE_LAYER_ATTR}]`);
  if (!host) {
    host = doc.createElement('div');
    host.setAttribute(BADGE_LAYER_ATTR, 'true');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = isIframeDoc
      ? 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;'
      : 'all:initial;position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;z-index:15;overflow:visible;';
    if (typeof host.attachShadow === 'function') {
      const shadow = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = `
        .fb-badge {
          all: initial;
          position: absolute;
          width: 20px;
          height: 20px;
          min-width: 20px;
          max-width: 20px;
          border-radius: 50%;
          border: 2px solid #FFFFFF;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #FFFFFF;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 10px;
          font-weight: 800;
          line-height: 1;
          pointer-events: none;
          user-select: none;
          transition: background 0.15s ease, box-shadow 0.15s ease;
        }
        @keyframes fbPillPop {
          from {
            opacity: 0;
            transform: translateY(5px) scale(0.92);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        .fb-focus-pill {
          all: initial;
          position: absolute;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px;
          border-radius: 999px;
          background: #FFFFFF;
          border: 1.5px solid rgba(79, 70, 229, 0.28);
          box-shadow: 0 8px 20px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(79, 70, 229, 0.12);
          pointer-events: auto;
          user-select: none;
          font-family: system-ui, -apple-system, sans-serif;
          z-index: 2;
          animation: fbPillPop 0.22s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .fb-focus-btn {
          all: initial;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 5px 10px;
          border-radius: 999px;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 11px;
          font-weight: 800;
          line-height: 1;
          white-space: nowrap;
          cursor: pointer;
          transition: transform 0.1s ease, filter 0.12s ease;
        }
        .fb-focus-btn:active {
          transform: scale(0.96);
        }
        .fb-focus-btn.primary {
          background: linear-gradient(135deg, #4F46E5, #6366F1);
          color: #FFFFFF;
        }
        .fb-focus-btn.fill {
          background: #ECFDF5;
          color: #065F46;
          border: 1px solid #A7F3D0;
        }
        .fb-focus-btn.clear {
          background: #FEF2F2;
          color: #B91C1C;
          padding: 5px 8px;
        }
      `;
      shadow.appendChild(style);
    }
    hostContainer.appendChild(host);
  }

  const badgeRoot: ParentNode = host.shadowRoot ?? host;
  const rootRect = isIframeDoc ? null : rootEl.getBoundingClientRect();
  const validSelectors = new Set(fields.map((f) => f.selector));

  // Remove stale circles
  Array.from(badgeRoot.querySelectorAll<HTMLElement>('[data-copilot-badge]')).forEach((b) => {
    const sel = b.getAttribute('data-copilot-badge') || '';
    if (!validSelectors.has(sel)) b.remove();
  });

  fields.forEach((field, index) => {
    const el = root.querySelector<HTMLElement>(field.selector);
    let badge = badgeRoot.querySelector<HTMLElement>(
      `[data-copilot-badge="${CSS.escape(field.selector)}"]`
    );

    if (!el) {
      badge?.remove();
      return;
    }

    const rect = el.getBoundingClientRect();
    const isHidden =
      rect.width === 0 ||
      rect.height === 0 ||
      (isIframeDoc &&
        (rect.bottom < -10 ||
          rect.top > view.innerHeight + 10 ||
          rect.right < -10 ||
          rect.left > view.innerWidth + 10));

    if (!badge) {
      badge = doc.createElement('span');
      badge.className = 'fb-badge';
      badge.setAttribute('data-copilot-badge', field.selector);
      badgeRoot.appendChild(badge);
    }

    if (isHidden) {
      badge.style.display = 'none';
      return;
    }

    const status = statusBySelector.get(field.selector) ?? 'empty';
    const isActive = activeSelector === field.selector;

    const rawTop = isIframeDoc ? rect.top - 9 : rect.top - rootRect!.top - 9;
    const rawLeft = isIframeDoc ? rect.right - 13 : rect.right - rootRect!.left - 13;
    const top = rawTop;
    const left = isIframeDoc
      ? Math.max(4, Math.min(rawLeft, view.innerWidth - 24))
      : Math.max(2, rawLeft);

    const bg = isActive
      ? '#4F46E5'
      : status === 'vault'
        ? '#10B981'
        : status === 'ai'
          ? '#F59E0B'
          : '#64748B';
    const shadow = isActive
      ? '0 0 0 3px rgba(79, 70, 229, 0.28), 0 2px 6px rgba(15, 23, 42, 0.2)'
      : '0 2px 5px rgba(15, 23, 42, 0.18)';

    badge.textContent = String(index + 1);
    badge.style.display = 'flex';
    badge.style.top = `${Math.round(top)}px`;
    badge.style.left = `${Math.round(left)}px`;
    badge.style.background = bg;
    badge.style.boxShadow = shadow;
  });

  // Render or clear the Floating Focused-Input Action Pill inside the Shadow DOM
  const existingPill = badgeRoot.querySelector<HTMLElement>('[data-copilot-focus-pill]');
  if (!focusedAction) {
    existingPill?.remove();
    return;
  }

  const focusedEl = root.querySelector<HTMLElement>(focusedAction.selector);
  if (!focusedEl) {
    existingPill?.remove();
    return;
  }

  const fRect = focusedEl.getBoundingClientRect();
  const isFocusHidden =
    fRect.width === 0 ||
    fRect.height === 0 ||
    (isIframeDoc &&
      (fRect.bottom < 0 ||
        fRect.top > view.innerHeight ||
        fRect.right < 0 ||
        fRect.left > view.innerWidth));

  if (isFocusHidden) {
    existingPill?.remove();
    return;
  }

  const pill = existingPill ?? doc.createElement('div');
  if (!existingPill) {
    pill.className = 'fb-focus-pill';
    pill.setAttribute('data-copilot-focus-pill', 'true');
    badgeRoot.appendChild(pill);
  }

  // Rebuild pill buttons cleanly when state/field changes
  const stateKey = `${focusedAction.selector}|${focusedAction.fieldNumber}|${focusedAction.isFilled ? 1 : 0}|${focusedAction.quickFillLabel ?? ''}`;
  if (pill.getAttribute('data-pill-key') !== stateKey) {
    pill.setAttribute('data-pill-key', stateKey);
    pill.innerHTML = '';

    const bindNoBlurClick = (btn: HTMLButtonElement, fn: () => void) => {
      const stop = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
      };
      btn.addEventListener('pointerdown', stop);
      btn.addEventListener('mousedown', stop);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
    };

    if (!focusedAction.isFilled && focusedAction.quickFillLabel && focusedAction.onQuickFill) {
      const fillBtn = doc.createElement('button');
      fillBtn.type = 'button';
      fillBtn.className = 'fb-focus-btn fill';
      fillBtn.textContent = `⚡ ${focusedAction.quickFillLabel}`;
      bindNoBlurClick(fillBtn, () => focusedAction.onQuickFill?.(focusedAction.selector));
      pill.appendChild(fillBtn);
    }

    const openBtn = doc.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'fb-focus-btn primary';
    openBtn.textContent = focusedAction.isFilled
      ? `✨ Edit #${focusedAction.fieldNumber}`
      : focusedAction.quickFillLabel
        ? `✨ #${focusedAction.fieldNumber}`
        : `✨ Help #${focusedAction.fieldNumber}`;
    bindNoBlurClick(openBtn, () => focusedAction.onOpenAssistant(focusedAction.selector));
    pill.appendChild(openBtn);

    if (focusedAction.isFilled && focusedAction.onClear) {
      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'fb-focus-btn clear';
      clearBtn.setAttribute('aria-label', `Clear box #${focusedAction.fieldNumber}`);
      clearBtn.textContent = '✕';
      bindNoBlurClick(clearBtn, () => focusedAction.onClear?.(focusedAction.selector));
      pill.appendChild(clearBtn);
    }
  }

  // Position cleanly above the focused input (or below if near the top edge)
  const pillWidth = pill.offsetWidth || 156;
  const pillHeight = pill.offsetHeight || 30;
  const rawTop = isIframeDoc
    ? fRect.top - pillHeight - 6
    : fRect.top - rootRect!.top - pillHeight - 6;
  const fallbackBelowTop = isIframeDoc
    ? fRect.bottom + 6
    : fRect.bottom - rootRect!.top + 6;
  const top = rawTop < 4 ? fallbackBelowTop : rawTop;

  const rawLeft = isIframeDoc ? fRect.left : fRect.left - rootRect!.left;
  const maxWidth = isIframeDoc ? view.innerWidth : rootRect!.width;
  const left = Math.max(4, Math.min(rawLeft, Math.max(4, maxWidth - pillWidth - 4)));

  pill.style.top = `${Math.round(top)}px`;
  pill.style.left = `${Math.round(left)}px`;
}

export function clearFieldNumberBadges(root: ParentNode): void {
  const rootEl = root as HTMLElement;
  const doc = rootEl.ownerDocument ?? document;
  doc.querySelectorAll(`[${BADGE_LAYER_ATTR}]`).forEach((layer) => layer.remove());
}

/**
 * Generates a self-contained JS payload for Android WebView `evaluateJavascript()`.
 */
export function buildWebViewInjectionScript(mappings: HydratedFieldMapping[]): string {
  const payload = JSON.stringify(
    mappings.map((m) => ({
      selector: m.selector,
      value: m.hydratedValue,
      isAi: m.is_ai_generated,
    }))
  );

  return `(() => {
    const items = ${payload};
    let count = 0;
    for (const item of items) {
      const el = document.querySelector(item.selector);
      if (!el) continue;
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? window.HTMLSelectElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, item.value);
      else el.value = item.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      el.style.outline = item.isAi ? '2px solid #EAB308' : '2px solid #22C55E';
      count++;
    }
    return count;
  })();`;
}
