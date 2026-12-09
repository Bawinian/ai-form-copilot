import { resolveOptionValue } from '../services/fieldHelpers';
import type { HydratedFieldMapping, ScrapedField, WordLimitHint } from '../types/copilot';

function cleanLabelText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/[\s:*]+$/, '')
    .trim();
}

function readLabelTextWithoutBadges(labelEl: Element | null): string {
  if (!labelEl) return '';
  const clone = labelEl.cloneNode(true) as Element;
  clone.querySelectorAll('[data-copilot-badge], [data-copilot-badge-layer]').forEach((b) => b.remove());
  return cleanLabelText(clone.textContent || '');
}

/**
 * Parses word-limit hints from labels or helper text (e.g. "100-250 words", "max 300 words", "under 500 words").
 */
export function extractWordLimitHint(text: string): WordLimitHint | undefined {
  if (!text) return undefined;
  const rangeMatch = text.match(/\b(\d{2,4})\s*(?:-|–|—|to)\s*(\d{2,4})\s*words?\b/i);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (max >= min && max <= 5000) return { min, max };
  }
  const maxMatch = text.match(/\b(?:max(?:imum)?|up\s*to|under|limit(?:\s*of)?|no\s*more\s*than)\s*(\d{2,4})\s*words?\b/i);
  if (maxMatch) {
    const max = Number(maxMatch[1]);
    if (max >= 10 && max <= 5000) return { max };
  }
  const simpleMax = text.match(/\((\d{2,4})\s*words?\s*(?:max)?\)/i);
  if (simpleMax) {
    const max = Number(simpleMax[1]);
    if (max >= 10 && max <= 5000) return { max };
  }
  return undefined;
}

function getHelperText(el: HTMLElement, root: ParentNode): string {
  const describedBy = el.getAttribute('aria-describedby');
  if (describedBy) {
    const parts = describedBy
      .split(/\s+/)
      .map((id) => readLabelTextWithoutBadges(root.querySelector(`#${CSS.escape(id)}`)))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ').slice(0, 220);
  }
  const group = el.closest('.field-group, .form-group, [role="listitem"], fieldset');
  if (group) {
    const hint = group.querySelector('small, .field-hint, .help-text, .form-hint, [data-field-hint]');
    if (hint && !hint.contains(el)) {
      const txt = readLabelTextWithoutBadges(hint);
      if (txt && txt.length >= 4 && txt.length <= 220) return txt;
    }
  }
  return '';
}

function getChoiceText(el: HTMLElement, root: ParentNode): string {
  const id = el.getAttribute('id');
  if (id) {
    const explicitText = readLabelTextWithoutBadges(
      root.querySelector(`label[for="${CSS.escape(id)}"]`)
    );
    if (explicitText) return explicitText;
  }

  const wrappingText = readLabelTextWithoutBadges(el.closest('label'));
  if (wrappingText) return wrappingText;

  // ARIA radio / checkbox text directly inside element or aria-label
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'radio' || role === 'checkbox') {
    const aria = el.getAttribute('aria-label');
    if (aria?.trim()) return cleanLabelText(aria);
    const inner = readLabelTextWithoutBadges(el);
    if (inner) return inner;
    const dataVal = el.getAttribute('data-value');
    if (dataVal?.trim()) return cleanLabelText(dataVal);
  }

  let sib: ChildNode | null = el.nextSibling;
  while (sib) {
    if (sib.nodeType === 3) {
      const txt = cleanLabelText(sib.textContent || '');
      if (txt) return txt;
    } else if (sib.nodeType === 1) {
      const sibEl = sib as HTMLElement;
      const tag = sibEl.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'BR' || tag === 'DIV' || tag === 'P') break;
      const txt = readLabelTextWithoutBadges(sibEl);
      if (txt) return txt;
    }
    sib = sib.nextSibling;
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel?.trim()) return cleanLabelText(ariaLabel);

  return cleanLabelText((el as HTMLInputElement).value || el.getAttribute('name') || 'Option');
}

function getGroupQuestionLabel(els: HTMLElement[], root: ParentNode, groupName: string): string {
  const first = els[0];
  const radioGroup = first.closest('[role="radiogroup"], [role="group"]');
  const labelledBy = radioGroup?.getAttribute('aria-labelledby');
  if (labelledBy) {
    const lbl = readLabelTextWithoutBadges(
      root.querySelector(`#${CSS.escape(labelledBy.split(/\s+/)[0])}`)
    );
    if (lbl) return lbl;
  }
  const groupAria = radioGroup?.getAttribute('aria-label');
  if (groupAria?.trim()) return cleanLabelText(groupAria);

  const fieldset = first.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (legend) {
    const txt = readLabelTextWithoutBadges(legend);
    if (txt) return txt;
  }

  const row = first.closest('tr');
  if (row) {
    const firstCell = row.querySelector('th, td');
    if (firstCell && !firstCell.contains(first)) {
      const txt = readLabelTextWithoutBadges(firstCell);
      if (txt) return txt;
    }
  }

  const container = first.closest('[role="listitem"], .field-group, div, section, li, article, p');
  if (container) {
    const promptEl = container.querySelector(
      '[role="heading"], h1, h2, h3, h4, h5, label, p, legend, strong, [class*="question"], [class*="prompt"], [class*="title"], [class*="label"]'
    );
    if (promptEl && !promptEl.contains(first)) {
      const txt = readLabelTextWithoutBadges(promptEl);
      if (txt && txt.length >= 3 && txt.length <= 240) return txt;
    }

    const prevEl = container.previousElementSibling;
    if (prevEl && /^H[1-6]|P|LABEL|LEGEND|STRONG|DIV$/i.test(prevEl.tagName)) {
      const txt = readLabelTextWithoutBadges(prevEl);
      if (txt && txt.length >= 3 && txt.length <= 220 && !prevEl.querySelector('input, select, textarea')) {
        return txt;
      }
    }
  }

  const prevInputSibling = first.previousElementSibling;
  if (prevInputSibling && /^H[1-6]|P|LABEL|STRONG|SPAN$/i.test(prevInputSibling.tagName)) {
    const txt = readLabelTextWithoutBadges(prevInputSibling);
    if (txt && txt.length >= 3 && txt.length <= 200) return txt;
  }

  const formEl = first.closest('form');
  const beforeForm = formEl?.previousElementSibling;
  if (beforeForm && /^H[1-6]|P|DIV|LEGEND|STRONG$/i.test(beforeForm.tagName)) {
    const txt = readLabelTextWithoutBadges(beforeForm);
    if (txt && txt.length >= 6 && txt.length <= 240 && !beforeForm.querySelector('input, select, textarea')) {
      return txt;
    }
  }

  return cleanLabelText(groupName.replace(/[_-]+/g, ' ')) || 'Choose an option';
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

  // Google Forms / modern card wrappers with [role="heading"]
  const listItem = el.closest('[role="listitem"], .field-group, .form-group');
  if (listItem) {
    const heading = listItem.querySelector('[role="heading"], label, .field-label');
    if (heading && !heading.contains(el)) {
      const txt = readLabelTextWithoutBadges(heading);
      if (txt && txt.length <= 200) return txt;
    }
  }

  const cell = el.closest('td');
  const prevCell = cell?.previousElementSibling;
  if (prevCell && (prevCell.tagName === 'TD' || prevCell.tagName === 'TH')) {
    const cellText = readLabelTextWithoutBadges(prevCell);
    if (cellText && cellText.length <= 120) return cellText;
  }

  const placeholder = el.getAttribute('placeholder') || el.getAttribute('data-placeholder');
  if (placeholder?.trim()) return cleanLabelText(placeholder);

  return cleanLabelText(el.getAttribute('name') || id || 'Unnamed Field');
}

/**
 * Safe Shadow-DOM-aware element lookup supporting both standard CSS selectors
 * and FormBuddy's unique `data-copilot-idx` fallback for duplicate `name[]` fields.
 */
export function queryFieldElement<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string
): T | null {
  try {
    const direct = root.querySelector<T>(selector);
    if (direct) return direct;
  } catch {
    return null;
  }

  // Fallback walk into open shadowRoots (ignoring FormBuddy's own badge layer)
  const walker = (node: ParentNode): T | null => {
    const children = Array.from(node.querySelectorAll<HTMLElement>('*'));
    for (const child of children) {
      if (child.hasAttribute(BADGE_LAYER_ATTR)) continue;
      if (child.shadowRoot) {
        const match = child.shadowRoot.querySelector<T>(selector);
        if (match) return match;
        const deep = walker(child.shadowRoot);
        if (deep) return deep;
      }
    }
    return null;
  };
  return walker(root);
}

function buildUniqueSelector(
  el: HTMLElement,
  root: ParentNode,
  index: number,
  forceIdx = false
): string {
  const existingIdx = el.getAttribute('data-copilot-idx');
  if (existingIdx && forceIdx) {
    return `${el.tagName.toLowerCase()}[data-copilot-idx="${existingIdx}"]`;
  }

  const id = el.getAttribute('id');
  if (id && !forceIdx) {
    const candidate = `#${CSS.escape(id)}`;
    try {
      if (root.querySelectorAll(candidate).length === 1) return candidate;
    } catch {
      // fall through
    }
  }

  const name = el.getAttribute('name');
  const tag = el.tagName.toLowerCase();
  if (name && !forceIdx) {
    const val = (el as HTMLInputElement).value;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const candidate =
      (type === 'radio' || type === 'checkbox') && val
        ? `${tag}[name="${CSS.escape(name)}"][value="${CSS.escape(val)}"]`
        : `${tag}[name="${CSS.escape(name)}"]`;
    try {
      // Verify uniqueness! Repeatable fields like name="school[]" get unique data-copilot-idx instead of clobbering #1.
      if (root.querySelectorAll(candidate).length === 1) return candidate;
    } catch {
      // fall through
    }
  }

  const idxVal = existingIdx || String(index);
  el.setAttribute('data-copilot-idx', idxVal);
  return `${tag}[data-copilot-idx="${idxVal}"]`;
}

export function extractPageTitleHint(root: ParentNode): string {
  const rootEl = root as HTMLElement;
  const doc = rootEl.ownerDocument ?? document;
  const h1 = readLabelTextWithoutBadges(root.querySelector('h1, h2, legend, [role="heading"]'));
  const title = cleanLabelText(doc.title || '');
  return (h1 || title).slice(0, 120);
}

/**
 * Collects elements across the root and any open Shadow DOMs (skipping FormBuddy's own overlay).
 */
function collectFormElements(root: ParentNode): HTMLElement[] {
  const selector = [
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[role="textbox"]:not(input):not(textarea)',
    '[role="radiogroup"]',
  ].join(', ');

  const collected: HTMLElement[] = [];
  const walk = (node: ParentNode) => {
    const matches = Array.from(node.querySelectorAll<HTMLElement>(selector));
    for (const m of matches) {
      if (m.closest(`[${BADGE_LAYER_ATTR}]`)) continue;
      collected.push(m);
    }
    const all = Array.from(node.querySelectorAll<HTMLElement>('*'));
    for (const el of all) {
      if (el.hasAttribute(BADGE_LAYER_ATTR)) continue;
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return collected;
}

/**
 * Universal Semantic Form Scraper (v2):
 * Supports native inputs, selects, textareas, radio/checkbox groups, file uploads,
 * Google-Forms-style ARIA radiogroups, contenteditable rich-text essay boxes,
 * duplicate name[] arrays, helper text, and word-limit hints.
 */
export function scrapeFormFields(root: ParentNode): ScrapedField[] {
  const rootEl = root as HTMLElement;
  const rootVisible =
    typeof rootEl.getBoundingClientRect === 'function' && rootEl.getBoundingClientRect().width > 0;

  const rawElements = collectFormElements(root);

  const elements = rawElements.filter((el) => {
    if ((el as HTMLInputElement).disabled) return false;
    if ('readOnly' in el && (el as HTMLInputElement).readOnly) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;

    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();

    // Skip radiogroups that simply wrap native <input type="radio"> (those are grouped below)
    if (role === 'radiogroup' && el.querySelector('input[type="radio"]')) {
      return false;
    }
    // Skip empty radiogroups with no ARIA radios inside
    if (role === 'radiogroup' && el.querySelectorAll('[role="radio"]').length === 0) {
      return false;
    }

    const inSiteChrome = Boolean(
      el.closest('nav, header, footer, [role="navigation"], [role="search"], #topnav, #pagetop, .topnav, .w3-bar')
    );
    if (inSiteChrome && !el.closest('form[action*="quiz"], form[id*="form"], form[class*="form"]')) {
      return false;
    }
    if (type === 'search' && rawElements.length > 1) return false;

    if (rootVisible && tag !== 'input') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
    } else if (rootVisible && type !== 'file') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
    } else if (rootVisible && type === 'file') {
      // Custom file upload widgets often visually hide the <input type="file"> inside a visible <label>
      const rect = el.getBoundingClientRect();
      const wrapLabel = el.closest('label, .file-upload-box, .field-group');
      const wrapRect = wrapLabel?.getBoundingClientRect();
      const hasVisibleWrapper = Boolean(wrapRect && wrapRect.width > 0 && wrapRect.height > 0);
      if (rect.width === 0 && rect.height === 0 && !hasVisibleWrapper) return false;
    }

    return true;
  });

  // Pre-count named native radio & multi-checkbox groups
  const namedGroupBuckets = new Map<string, HTMLInputElement[]>();
  elements.forEach((el) => {
    if (el.tagName.toLowerCase() !== 'input') return;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    const name = el.getAttribute('name')?.trim();
    if (!name) return;
    if (type === 'radio' || type === 'checkbox') {
      const key = `${type}::${name}`;
      const list = namedGroupBuckets.get(key) ?? [];
      list.push(el as HTMLInputElement);
      namedGroupBuckets.set(key, list);
    }
  });

  const handledGroups = new Set<string>();
  const fields: ScrapedField[] = [];
  let idxCounter = 1;

  elements.forEach((el) => {
    const index = idxCounter++;
    const tagLower = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();

    // 1. ARIA Radio Group (e.g. Google Forms, Radix, custom portals)
    if (role === 'radiogroup') {
      const ariaRadios = Array.from(el.querySelectorAll<HTMLElement>('[role="radio"]'));
      if (ariaRadios.length === 0) return;
      const groupChoices = ariaRadios.map((radio, rIdx) => {
        const sel = buildUniqueSelector(radio, root, index * 100 + rIdx, true);
        const choiceLabel = getChoiceText(radio, root);
        const val = radio.getAttribute('data-value') || choiceLabel;
        const checked = radio.getAttribute('aria-checked') === 'true';
        return { selector: sel, value: val, label: choiceLabel, checked };
      });
      const checkedChoice = groupChoices.find((c) => c.checked);
      const groupLabel = getGroupQuestionLabel(ariaRadios, root, el.getAttribute('aria-label') || 'Choice');
      const helperText = getHelperText(el, root);
      const groupSel = buildUniqueSelector(el, root, index);

      fields.push({
        selector: groupSel,
        id: el.id || '',
        name: el.getAttribute('data-name') || '',
        type: 'aria_radio_group',
        tagName: 'aria',
        label: groupLabel,
        placeholder: '',
        helperText,
        required: el.getAttribute('aria-required') === 'true',
        currentValue: checkedChoice?.label || '',
        options: groupChoices.map((c) => c.label),
        selectOptions: groupChoices.map((c) => ({ value: c.value, label: c.label })),
        groupChoices,
        checked: Boolean(checkedChoice),
      });
      return;
    }

    // 2. ContentEditable / Rich-Text Essay Box (Quill, TinyMCE, Submittable, ProseMirror)
    if (el.getAttribute('contenteditable') === 'true' || (role === 'textbox' && tagLower !== 'input' && tagLower !== 'textarea')) {
      const sel = buildUniqueSelector(el, root, index);
      const label = getFieldLabel(el, root);
      const helperText = getHelperText(el, root);
      const wordLimit = extractWordLimitHint(`${label} ${helperText} ${el.getAttribute('data-placeholder') || ''}`);
      fields.push({
        selector: sel,
        id: el.id || '',
        name: el.getAttribute('name') || el.getAttribute('data-name') || '',
        type: 'contenteditable',
        tagName: 'contenteditable',
        label,
        placeholder: el.getAttribute('data-placeholder') || el.getAttribute('aria-placeholder') || '',
        helperText,
        wordLimit,
        required: el.getAttribute('aria-required') === 'true',
        currentValue: (el.innerText || el.textContent || '').trim(),
      });
      return;
    }

    const tagName = tagLower as 'input' | 'textarea' | 'select';
    const inputType = tagName === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : tagName;
    const name = el.getAttribute('name')?.trim() || '';

    // 3. First-Class File Upload Field (never silently drop!)
    if (tagName === 'input' && inputType === 'file') {
      const fileInput = el as HTMLInputElement;
      const sel = buildUniqueSelector(el, root, index);
      const label = getFieldLabel(el, root);
      const helperText = getHelperText(el, root);
      const fileName = fileInput.files?.[0]?.name || '';
      fields.push({
        selector: sel,
        id: el.id || '',
        name,
        type: 'file',
        tagName: 'input',
        label,
        placeholder: '',
        helperText,
        accept: el.getAttribute('accept') || undefined,
        required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
        currentValue: fileName,
        isFileUpload: true,
      });
      return;
    }

    // 4. Native Radio Groups & Multi-Checkbox Groups
    if (tagName === 'input' && name && (inputType === 'radio' || inputType === 'checkbox')) {
      const bucketKey = `${inputType}::${name}`;
      const members = namedGroupBuckets.get(bucketKey) ?? [];
      const shouldGroup = inputType === 'radio' ? members.length >= 1 : members.length >= 2;

      if (shouldGroup) {
        if (handledGroups.has(bucketKey)) return;
        handledGroups.add(bucketKey);

        const groupChoices = members.map((member, mIdx) => {
          const sel = buildUniqueSelector(member, root, index * 100 + mIdx);
          const choiceLabel = getChoiceText(member, root);
          const val = member.value && member.value !== 'on' ? member.value : choiceLabel;
          return {
            selector: sel,
            value: val,
            label: choiceLabel,
            checked: member.checked,
          };
        });

        const checkedChoices = groupChoices.filter((c) => c.checked);
        const selectOptions = groupChoices.map((c) => ({ value: c.value, label: c.label }));
        const groupLabel = getGroupQuestionLabel(members, root, name);
        const helperText = getHelperText(members[0], root);

        fields.push({
          selector: groupChoices[0].selector,
          id: members[0].id || '',
          name,
          type: inputType === 'radio' ? 'radio_group' : 'checkbox_group',
          tagName: 'input',
          label: groupLabel,
          placeholder: '',
          helperText,
          required: members.some((m) => m.hasAttribute('required')),
          currentValue:
            inputType === 'radio'
              ? checkedChoices[0]?.label || ''
              : checkedChoices.map((c) => c.label).join(', '),
          options: groupChoices.map((c) => c.label),
          selectOptions,
          groupName: name,
          groupChoices,
          checked: checkedChoices.length > 0,
        });
        return;
      }
    }

    // 5. Standard Input, Select, Textarea
    const selectOptions =
      tagName === 'select'
        ? Array.from((el as HTMLSelectElement).options).map((opt) => ({
            value: opt.value,
            label: opt.text.trim() || opt.value,
          }))
        : undefined;
    const options = selectOptions ? selectOptions.map((o) => o.label).filter(Boolean) : undefined;
    const isCheckable = inputType === 'checkbox' || inputType === 'radio';
    const label = getFieldLabel(el, root);
    const helperText = getHelperText(el, root);
    const placeholder = el.getAttribute('placeholder') || '';
    const wordLimit =
      tagName === 'textarea' ? extractWordLimitHint(`${label} ${helperText} ${placeholder}`) : undefined;

    fields.push({
      selector: buildUniqueSelector(el, root, index),
      id: el.id || '',
      name,
      type: inputType,
      tagName,
      label,
      placeholder,
      helperText,
      wordLimit,
      autocomplete: el.getAttribute('autocomplete') || '',
      maxLength:
        'maxLength' in el && typeof (el as HTMLInputElement).maxLength === 'number' && (el as HTMLInputElement).maxLength > 0
          ? (el as HTMLInputElement).maxLength
          : undefined,
      required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
      currentValue: isCheckable
        ? (el as HTMLInputElement).checked
          ? (el as HTMLInputElement).value || 'true'
          : ''
        : (el as HTMLInputElement).value || '',
      options,
      selectOptions,
      checked: isCheckable ? (el as HTMLInputElement).checked : undefined,
    });
  });

  return fields;
}

/**
 * Modern Framework Input Dispatch (React / Angular / Vue / iframe / contenteditable compatible)
 */
export function injectInputValue(
  element: HTMLElement,
  value: string,
  isAiGenerated: boolean
): void {
  const tag = element.tagName.toUpperCase();
  const inputType = tag === 'INPUT' ? (element as HTMLInputElement).type.toLowerCase() : '';
  if (inputType === 'file') return;

  const view = element.ownerDocument?.defaultView ?? window;

  // ContentEditable rich-text essay boxes
  if (
    element.getAttribute('contenteditable') === 'true' ||
    (element.getAttribute('role') === 'textbox' && tag !== 'INPUT' && tag !== 'TEXTAREA')
  ) {
    element.textContent = value;
    element.dispatchEvent(new view.Event('input', { bubbles: true }));
    element.dispatchEvent(new view.Event('change', { bubbles: true }));
    element.dispatchEvent(new view.Event('blur', { bubbles: true }));
    element.style.borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
    element.style.backgroundColor = isAiGenerated ? '#FFFBEB' : '#ECFDF5';
    element.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return;
  }

  if (inputType === 'checkbox' || inputType === 'radio') {
    const inputEl = element as HTMLInputElement;
    const shouldCheck = !/^(false|no|0|off|unchecked)$/i.test(value.trim());
    inputEl.checked = shouldCheck;
    inputEl.dispatchEvent(new view.Event('click', { bubbles: true }));
    inputEl.dispatchEvent(new view.Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
    inputEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return;
  }

  const formEl = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  let finalValue = value;
  if (tag === 'SELECT') {
    const selectEl = element as HTMLSelectElement;
    const opts = Array.from(selectEl.options).map((o) => ({
      value: o.value,
      label: o.text.trim() || o.value,
    }));
    finalValue = resolveOptionValue(value, opts);
  }

  const proto =
    tag === 'TEXTAREA'
      ? view.HTMLTextAreaElement.prototype
      : tag === 'SELECT'
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;

  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(formEl, finalValue);
  } else {
    formEl.value = finalValue;
  }

  formEl.dispatchEvent(new view.Event('input', { bubbles: true }));
  formEl.dispatchEvent(new view.Event('change', { bubbles: true }));
  formEl.dispatchEvent(new view.Event('blur', { bubbles: true }));

  const borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
  const bgTint = isAiGenerated ? '#FFFBEB' : '#ECFDF5';
  formEl.style.borderColor = borderColor;
  formEl.style.backgroundColor = bgTint;
  formEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
}

/**
 * Group-aware & ARIA-aware injection helper supporting text, select, single checkbox,
 * native radio_group, checkbox_group, aria_radio_group, and contenteditable rich-text boxes.
 */
export function injectFieldValue(
  root: ParentNode,
  field: ScrapedField,
  value: string,
  isAiGenerated: boolean
): boolean {
  if (field.type === 'file' || field.isFileUpload) return false;

  if (field.type === 'aria_radio_group' && field.groupChoices?.length) {
    const resolved = resolveOptionValue(value, field.selectOptions);
    const targetChoice =
      field.groupChoices.find(
        (c) =>
          c.value.trim().toLowerCase() === resolved.trim().toLowerCase() ||
          c.label.trim().toLowerCase() === resolved.trim().toLowerCase()
      ) ??
      field.groupChoices.find((c) =>
        c.label.trim().toLowerCase().includes(value.trim().toLowerCase())
      );

    if (!targetChoice) return false;
    const radioEl = queryFieldElement(root, targetChoice.selector);
    if (!radioEl) return false;

    for (const c of field.groupChoices) {
      const node = queryFieldElement(root, c.selector);
      if (node) {
        node.setAttribute('aria-checked', c.selector === targetChoice.selector ? 'true' : 'false');
      }
    }
    radioEl.click();
    radioEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return true;
  }

  if (field.type === 'radio_group' && field.groupChoices?.length) {
    const resolved = resolveOptionValue(value, field.selectOptions);
    const targetChoice =
      field.groupChoices.find(
        (c) =>
          c.value.trim().toLowerCase() === resolved.trim().toLowerCase() ||
          c.label.trim().toLowerCase() === resolved.trim().toLowerCase()
      ) ??
      field.groupChoices.find((c) =>
        c.label.trim().toLowerCase().includes(value.trim().toLowerCase())
      );

    if (!targetChoice) return false;
    const radioEl = queryFieldElement<HTMLInputElement>(root, targetChoice.selector);
    if (!radioEl) return false;

    const view = radioEl.ownerDocument?.defaultView ?? window;
    radioEl.checked = true;
    radioEl.dispatchEvent(new view.Event('click', { bubbles: true }));
    radioEl.dispatchEvent(new view.Event('input', { bubbles: true }));
    radioEl.dispatchEvent(new view.Event('change', { bubbles: true }));
    radioEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return true;
  }

  if (field.type === 'checkbox_group' && field.groupChoices?.length) {
    const wantedItems = value
      .split(/\s*,\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const wantedValues = new Set(
      wantedItems.map((item) => resolveOptionValue(item, field.selectOptions).toLowerCase())
    );

    let anyMatched = false;
    for (const choice of field.groupChoices) {
      const cbEl = queryFieldElement<HTMLInputElement>(root, choice.selector);
      if (!cbEl) continue;
      const shouldCheck =
        wantedValues.has(choice.value.trim().toLowerCase()) ||
        wantedValues.has(choice.label.trim().toLowerCase());
      const view = cbEl.ownerDocument?.defaultView ?? window;
      if (cbEl.checked !== shouldCheck) {
        cbEl.checked = shouldCheck;
        cbEl.dispatchEvent(new view.Event('click', { bubbles: true }));
        cbEl.dispatchEvent(new view.Event('change', { bubbles: true }));
      }
      if (shouldCheck) {
        cbEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
        anyMatched = true;
      } else {
        delete cbEl.dataset.copilotStatus;
      }
    }
    return anyMatched;
  }

  const el = queryFieldElement(root, field.selector);
  if (!el) return false;
  injectInputValue(el, value, isAiGenerated);
  return true;
}

export function clearInputValue(element: HTMLElement): void {
  const tag = element.tagName.toUpperCase();
  const inputType = tag === 'INPUT' ? (element as HTMLInputElement).type.toLowerCase() : '';
  if (inputType === 'file') return;

  const view = element.ownerDocument?.defaultView ?? window;

  if (
    element.getAttribute('contenteditable') === 'true' ||
    (element.getAttribute('role') === 'textbox' && tag !== 'INPUT' && tag !== 'TEXTAREA')
  ) {
    element.textContent = '';
    element.dispatchEvent(new view.Event('input', { bubbles: true }));
    element.dispatchEvent(new view.Event('change', { bubbles: true }));
    element.style.borderColor = '';
    element.style.backgroundColor = '';
    delete element.dataset.copilotStatus;
    return;
  }

  if (inputType === 'checkbox' || inputType === 'radio') {
    const inputEl = element as HTMLInputElement;
    inputEl.checked = false;
    inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
  } else {
    const formEl = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const proto =
      tag === 'TEXTAREA'
        ? view.HTMLTextAreaElement.prototype
        : tag === 'SELECT'
          ? view.HTMLSelectElement.prototype
          : view.HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(formEl, '');
    } else {
      formEl.value = '';
    }
    formEl.dispatchEvent(new view.Event('input', { bubbles: true }));
    formEl.dispatchEvent(new view.Event('change', { bubbles: true }));
  }

  element.style.borderColor = '';
  element.style.backgroundColor = '';
  delete element.dataset.copilotStatus;
}

export function clearFieldValue(root: ParentNode, field: ScrapedField): void {
  if (field.type === 'file' || field.isFileUpload) return;

  if (field.type === 'aria_radio_group' && field.groupChoices?.length) {
    for (const choice of field.groupChoices) {
      const node = queryFieldElement(root, choice.selector);
      if (node) {
        node.setAttribute('aria-checked', 'false');
        delete node.dataset.copilotStatus;
      }
    }
    return;
  }

  if ((field.type === 'radio_group' || field.type === 'checkbox_group') && field.groupChoices?.length) {
    for (const choice of field.groupChoices) {
      const inputEl = queryFieldElement<HTMLInputElement>(root, choice.selector);
      if (inputEl) clearInputValue(inputEl);
    }
    return;
  }
  const el = queryFieldElement(root, field.selector);
  if (el) clearInputValue(el);
}

export function applyHydratedMappings(
  root: ParentNode,
  mappings: HydratedFieldMapping[],
  fields?: ScrapedField[]
): number {
  let appliedCount = 0;
  const fieldBySel = new Map((fields ?? []).map((f) => [f.selector, f]));

  for (const mapping of mappings) {
    const field = fieldBySel.get(mapping.selector);
    if (field) {
      if (injectFieldValue(root, field, mapping.hydratedValue, mapping.is_ai_generated)) {
        appliedCount += 1;
      }
      continue;
    }

    const el = queryFieldElement(root, mapping.selector);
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
  const el = queryFieldElement(root, selector);
  if (!el) return false;

  const target =
    (el as HTMLInputElement).type === 'file' && el.getBoundingClientRect().width === 0
      ? (el.closest('label, .file-upload-box, .field-group') as HTMLElement) || el
      : el;

  target.dataset.copilotPrevOutline = target.style.outline;
  target.dataset.copilotPrevOutlineOffset = target.style.outlineOffset;
  target.dataset.copilotPrevBoxShadow = target.style.boxShadow;
  target.dataset.copilotActive = 'true';

  const doc = target.ownerDocument ?? document;
  const view = doc.defaultView ?? window;
  if (doc !== document) {
    const rect = target.getBoundingClientRect();
    const targetTop = Math.max(0, view.scrollY + rect.top - 72);
    view.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    target.style.scrollMarginTop = '72px';
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  }
  target.style.outline = '2px solid rgba(79, 70, 229, 0.55)';
  target.style.outlineOffset = '2px';
  target.style.boxShadow = '0 0 0 4px rgba(79, 70, 229, 0.14)';

  return true;
}

export function scrollAndHighlightSubmitButton(root: ParentNode): boolean {
  clearActiveFieldHighlight(root);

  const isVisibleButton = (el: HTMLElement): boolean => {
    if ((el as HTMLButtonElement).disabled) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const explicitSubmits = Array.from(
    root.querySelectorAll<HTMLElement>('button[type="submit"], input[type="submit"]')
  ).filter(isVisibleButton);

  const semanticBtns = Array.from(
    root.querySelectorAll<HTMLElement>(
      'form button, form input[type="button"], form a[role="button"], [role="button"], button'
    )
  ).filter((el) => {
    if (!isVisibleButton(el)) return false;
    if (el.closest('nav, header, footer, #topnav, #pagetop, .topnav')) return false;
    const txt = ((el as HTMLInputElement).value || el.textContent || '').trim();
    return /\b(submit|next|send|continue|finish|apply|check\s*answer|confirm|order|save|complete)\b/i.test(
      txt
    );
  });

  const formButtons = Array.from(root.querySelectorAll<HTMLElement>('form button')).filter(
    isVisibleButton
  );

  const target =
    explicitSubmits[explicitSubmits.length - 1] ??
    semanticBtns[semanticBtns.length - 1] ??
    formButtons[formButtons.length - 1];

  if (!target) return false;

  target.dataset.copilotPrevOutline = target.style.outline;
  target.dataset.copilotPrevOutlineOffset = target.style.outlineOffset;
  target.dataset.copilotPrevBoxShadow = target.style.boxShadow;
  target.dataset.copilotActive = 'true';

  const doc = target.ownerDocument ?? document;
  const view = doc.defaultView ?? window;
  if (doc !== document) {
    const rect = target.getBoundingClientRect();
    const targetTop = Math.max(0, view.scrollY + rect.top - Math.round(view.innerHeight * 0.42));
    view.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    target.style.scrollMarginTop = '80px';
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  }
  target.style.outline = '3px solid #10B981';
  target.style.outlineOffset = '3px';
  target.style.boxShadow = '0 0 0 8px rgba(16, 185, 129, 0.28)';

  return true;
}

export function detectLoginWall(root: ParentNode): boolean {
  const passwordInputs = root.querySelectorAll('input[type="password"]');
  if (passwordInputs.length === 0) return false;

  const visibleInputs = root.querySelectorAll(
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select'
  );

  if (visibleInputs.length <= 4) {
    return true;
  }

  const textSample = (root.textContent || '').slice(0, 1200).toLowerCase();
  const hasLoginCue = /\b(sign in|log in|login to continue|forgot password)\b/i.test(textSample);
  const hasRegisterCue = /\b(create account|sign up|registration form|register now)\b/i.test(textSample);
  return hasLoginCue && !hasRegisterCue;
}

export function applyBottomClearance(root: ParentNode, clearance = '120px'): void {
  const el = root as HTMLElement;
  if (el && el.style) {
    el.style.paddingBottom = clearance;
  }
}

export type FieldBadgeStatus = 'empty' | 'vault' | 'ai' | 'file';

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
 * rendered in a detached Shadow DOM overlay layer using getBoundingClientRect().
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
  const isFullPageDoc = doc !== document || rootEl === doc.body;

  const hostContainer = isFullPageDoc ? doc.documentElement : rootEl;
  if (!isFullPageDoc && getComputedStyle(rootEl).position === 'static') {
    rootEl.style.position = 'relative';
  }

  let host = hostContainer.querySelector<HTMLElement>(`:scope > [${BADGE_LAYER_ATTR}]`);
  if (!host) {
    host = doc.createElement('div');
    host.setAttribute(BADGE_LAYER_ATTR, 'true');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = isFullPageDoc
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
          transition: background 0.15s ease, transform 0.15s ease;
        }
        @keyframes fbPillPop {
          from { opacity: 0; transform: translateY(5px) scale(0.92); }
          to { opacity: 1; transform: translateY(0) scale(1); }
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
          transition: transform 0.1s ease;
        }
        .fb-focus-btn:active { transform: scale(0.96); }
        .fb-focus-btn.primary { background: linear-gradient(135deg, #4F46E5, #6366F1); color: #FFFFFF; }
        .fb-focus-btn.fill { background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; }
        .fb-focus-btn.clear { background: #FEF2F2; color: #B91C1C; padding: 5px 8px; }
      `;
      shadow.appendChild(style);
    }
    hostContainer.appendChild(host);
  }

  const badgeRoot: ParentNode = host.shadowRoot ?? host;
  const rootRect = isFullPageDoc ? null : rootEl.getBoundingClientRect();
  const validSelectors = new Set(fields.map((f) => f.selector));

  Array.from(badgeRoot.querySelectorAll<HTMLElement>('[data-copilot-badge]')).forEach((b) => {
    const sel = b.getAttribute('data-copilot-badge') || '';
    if (!validSelectors.has(sel)) b.remove();
  });

  fields.forEach((field, index) => {
    const rawEl = queryFieldElement(root, field.selector);
    let badge = badgeRoot.querySelector<HTMLElement>(
      `[data-copilot-badge="${CSS.escape(field.selector)}"]`
    );

    if (!rawEl) {
      badge?.remove();
      return;
    }

    const el =
      field.type === 'radio_group' ||
      field.type === 'checkbox_group' ||
      field.type === 'aria_radio_group'
        ? (rawEl.closest('fieldset, [role="radiogroup"], .field-group') as HTMLElement) || rawEl
        : field.isFileUpload && rawEl.getBoundingClientRect().width === 0
          ? (rawEl.closest('label, .file-upload-box, .field-group') as HTMLElement) || rawEl
          : rawEl;

    const rect = el.getBoundingClientRect();
    const isHidden =
      rect.width === 0 ||
      rect.height === 0 ||
      (isFullPageDoc &&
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

    const status = statusBySelector.get(field.selector) ?? (field.isFileUpload ? 'file' : 'empty');
    const isActive = activeSelector === field.selector;

    const rawTop = isFullPageDoc ? rect.top - 9 : rect.top - rootRect!.top - 9;
    const rawLeft = isFullPageDoc ? rect.right - 22 : rect.right - rootRect!.left - 22;
    const top = Math.max(0, rawTop);
    const left = isFullPageDoc
      ? Math.max(4, Math.min(rawLeft, view.innerWidth - 24))
      : Math.max(2, Math.min(rawLeft, Math.max(2, rootRect!.width - 22)));

    const bg = isActive
      ? '#4F46E5'
      : status === 'vault'
        ? '#10B981'
        : status === 'ai'
          ? '#F59E0B'
          : status === 'file'
            ? '#0EA5E9'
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

  const existingPill = badgeRoot.querySelector<HTMLElement>('[data-copilot-focus-pill]');
  if (!focusedAction) {
    existingPill?.remove();
    return;
  }

  const focusedEl = queryFieldElement(root, focusedAction.selector);
  if (!focusedEl) {
    existingPill?.remove();
    return;
  }

  const fRect = focusedEl.getBoundingClientRect();
  const isFocusHidden =
    fRect.width === 0 ||
    fRect.height === 0 ||
    (isFullPageDoc &&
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

  // Position cleanly BELOW the focused input (right-aligned) so it NEVER covers the field's label!
  const pillWidth = pill.offsetWidth || 156;
  const belowTop = isFullPageDoc
    ? fRect.bottom + 5
    : fRect.bottom - rootRect!.top + 5;
  const rawLeft = isFullPageDoc
    ? fRect.right - pillWidth
    : fRect.right - rootRect!.left - pillWidth;
  const maxWidth = isFullPageDoc ? view.innerWidth : rootRect!.width;
  const left = Math.max(4, Math.min(rawLeft, Math.max(4, maxWidth - pillWidth - 4)));

  pill.style.top = `${Math.round(belowTop)}px`;
  pill.style.left = `${Math.round(left)}px`;
}

export function clearFieldNumberBadges(root: ParentNode): void {
  const rootEl = root as HTMLElement;
  const doc = rootEl.ownerDocument ?? document;
  doc.querySelectorAll(`[${BADGE_LAYER_ATTR}]`).forEach((layer) => layer.remove());
}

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
      if (el.getAttribute('contenteditable') === 'true') {
        el.textContent = item.value;
      } else {
        const proto = el.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : el.tagName === 'SELECT'
            ? window.HTMLSelectElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, item.value);
        else el.value = item.value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      el.style.outline = item.isAi ? '2px solid #F59E0B' : '2px solid #10B981';
      count++;
    }
    return count;
  })();`;
}
