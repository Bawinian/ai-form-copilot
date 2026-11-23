import type { HydratedFieldMapping, ScrapedField } from '../types/copilot';

function getFieldLabel(el: HTMLElement, root: ParentNode): string {
  const id = el.getAttribute('id');
  if (id) {
    const explicitLabel = root.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (explicitLabel?.textContent?.trim()) {
      return explicitLabel.textContent.trim();
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel?.textContent?.trim()) {
    return wrappingLabel.textContent.trim();
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel?.trim()) return ariaLabel.trim();

  const placeholder = el.getAttribute('placeholder');
  if (placeholder?.trim()) return placeholder.trim();

  return el.getAttribute('name') || id || 'Unnamed Field';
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
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select'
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
      required: el.hasAttribute('required'),
      currentValue: el.value || '',
      options,
    };
  });
}

/**
 * Modern Framework Input Dispatch (React / Angular / Vue compatible)
 * + Visual Safety Review color coding:
 *   - Green (#22C55E): Verified exact match from Local Vault
 *   - Yellow (#EAB308): AI-drafted or transformed response
 */
export function injectInputValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
  isAiGenerated: boolean
): void {
  const proto =
    element instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;

  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(element, value);
  } else {
    element.value = value;
  }

  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));

  const borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
  const bgTint = isAiGenerated ? '#FFFBEB' : '#ECFDF5';
  element.style.borderColor = borderColor;
  element.style.backgroundColor = bgTint;
  element.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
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

export function scrollAndHighlightField(root: ParentNode, selector: string): boolean {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) return false;

  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const prevBoxShadow = el.style.boxShadow;

  el.style.boxShadow = '0 0 0 4px rgba(79, 70, 229, 0.28)';
  el.focus();

  window.setTimeout(() => {
    el.style.boxShadow = prevBoxShadow;
  }, 1800);

  return true;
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
