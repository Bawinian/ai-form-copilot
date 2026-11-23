import type { HydratedFieldMapping, ScrapedField } from '../types/copilot';

function cleanLabelText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/[\s:*]+$/, '')
    .trim();
}

function getFieldLabel(el: HTMLElement, root: ParentNode): string {
  const id = el.getAttribute('id');
  if (id) {
    const explicitLabel = root.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (explicitLabel?.textContent?.trim()) {
      return cleanLabelText(explicitLabel.textContent);
    }
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const labelEl = root.querySelector(`#${CSS.escape(labelledBy.split(/\s+/)[0])}`);
    if (labelEl?.textContent?.trim()) {
      return cleanLabelText(labelEl.textContent);
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel?.textContent?.trim()) {
    return cleanLabelText(wrappingLabel.textContent);
  }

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
    const options =
      tagName === 'select'
        ? Array.from((el as HTMLSelectElement).options)
            .map((opt) => opt.text.trim())
            .filter(Boolean)
        : undefined;

    return {
      selector: buildUniqueSelector(el, index),
      id: el.id || '',
      name: el.getAttribute('name') || '',
      type: el.getAttribute('type') || tagName,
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
