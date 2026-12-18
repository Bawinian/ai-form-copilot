import { resolveOptionValue } from '../services/fieldHelpers';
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

  // Classic HTML forms/quizzes often put option text as the immediate text/span sibling right after <input type="radio">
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

function getGroupQuestionLabel(els: HTMLInputElement[], root: ParentNode, groupName: string): string {
  const first = els[0];
  const fieldset = first.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (legend) {
    const txt = readLabelTextWithoutBadges(legend);
    if (txt) return txt;
  }

  // Look for a question container (e.g., quiz div/tr/section) and grab its heading/prompt element
  const row = first.closest('tr');
  if (row) {
    const firstCell = row.querySelector('th, td');
    if (firstCell && !firstCell.contains(first)) {
      const txt = readLabelTextWithoutBadges(firstCell);
      if (txt) return txt;
    }
  }

  const container = first.closest('div, section, li, article, p');
  if (container) {
    const promptEl = container.querySelector(
      'h1, h2, h3, h4, h5, p, legend, strong, [class*="question"], [class*="prompt"], [class*="title"], [class*="label"]'
    );
    if (promptEl && !promptEl.contains(first)) {
      const txt = readLabelTextWithoutBadges(promptEl);
      if (txt && txt.length >= 3 && txt.length <= 240) return txt;
    }

    // Check immediate previous sibling element of container or first radio's wrapper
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

  // Check aria-labelledby on parent radiogroup
  const radioGroup = first.closest('[role="radiogroup"], [role="group"]');
  const labelledBy = radioGroup?.getAttribute('aria-labelledby');
  if (labelledBy) {
    const lbl = readLabelTextWithoutBadges(root.querySelector(`#${CSS.escape(labelledBy.split(/\s+/)[0])}`));
    if (lbl) return lbl;
  }
  const groupAria = radioGroup?.getAttribute('aria-label');
  if (groupAria?.trim()) return cleanLabelText(groupAria);

  // Quiz pages (like W3Schools) often place the question <p id="qtext"> or <h3> immediately before <form>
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

  // Table-based forms (e.g. <tr><td>Label</td><td><input></td></tr>)
  const cell = el.closest('td');
  const prevCell = cell?.previousElementSibling;
  if (prevCell && (prevCell.tagName === 'TD' || prevCell.tagName === 'TH')) {
    const cellText = readLabelTextWithoutBadges(prevCell);
    if (cellText && cellText.length <= 120) return cellText;
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel?.trim()) return cleanLabelText(ariaLabel);

  const placeholder = el.getAttribute('placeholder');
  if (placeholder?.trim()) return cleanLabelText(placeholder);

  return cleanLabelText(el.getAttribute('name') || id || 'Unnamed Field');
}

function buildUniqueSelector(el: HTMLElement, index: number, forceIdx = false): string {
  const id = el.getAttribute('id');
  if (id) return `#${CSS.escape(id)}`;

  const name = el.getAttribute('name');
  const tag = el.tagName.toLowerCase();
  if (name && !forceIdx) {
    const val = (el as HTMLInputElement).value;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if ((type === 'radio' || type === 'checkbox') && val) {
      return `${tag}[name="${CSS.escape(name)}"][value="${CSS.escape(val)}"]`;
    }
    return `${tag}[name="${CSS.escape(name)}"]`;
  }

  el.setAttribute('data-copilot-idx', String(index));
  return `${tag}[data-copilot-idx="${index}"]`;
}

/**
 * Extracts minimal, sanitized page title/heading for on-demand `need_context` pulls only.
 */
export function extractPageTitleHint(root: ParentNode): string {
  const rootEl = root as HTMLElement;
  const doc = rootEl.ownerDocument ?? document;
  const h1 = readLabelTextWithoutBadges(root.querySelector('h1, h2, legend'));
  const title = cleanLabelText(doc.title || '');
  return (h1 || title).slice(0, 120);
}

function triggerAriaClick(el: HTMLElement): void {
  const view = el.ownerDocument?.defaultView ?? window;
  el.dispatchEvent(new view.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new view.MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new view.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function getAriaQuestionLabel(containerEl: HTMLElement, root: ParentNode): string {
  const labelledBy = containerEl.getAttribute('aria-labelledby');
  if (labelledBy) {
    const firstId = labelledBy.split(/\s+/).filter(Boolean)[0];
    if (firstId) {
      const lbl = readLabelTextWithoutBadges(root.querySelector(`#${CSS.escape(firstId)}`));
      if (lbl) return lbl;
    }
  }
  const ariaLabel = containerEl.getAttribute('aria-label');
  if (ariaLabel?.trim()) return cleanLabelText(ariaLabel);

  // Google Forms wraps each question card in [role="listitem"] with a [role="heading"]
  const listItem = containerEl.closest('[role="listitem"]');
  if (listItem) {
    const heading = listItem.querySelector('[role="heading"], h1, h2, h3, h4');
    const headingTxt = readLabelTextWithoutBadges(heading);
    if (headingTxt) return headingTxt;
  }
  return 'Choose an option';
}

/**
 * Recursively queries elements across light DOM and open Shadow DOMs
 * (Workday, Salesforce, Web Components) while skipping RapidFill's own Shadow overlays.
 */
export function queryAllDeep<T extends Element>(root: ParentNode, selector: string): T[] {
  const results: T[] = [];
  const visit = (node: ParentNode) => {
    try {
      results.push(...Array.from(node.querySelectorAll<T>(selector)));
    } catch {
      // ignore invalid selector edge cases
    }
    const all = node.querySelectorAll('*');
    for (let i = 0; i < all.length; i += 1) {
      const el = all[i] as HTMLElement;
      if (
        el.shadowRoot &&
        !el.hasAttribute('data-copilot-badge-layer') &&
        el.id !== 'formbuddy-owl-peek-host'
      ) {
        visit(el.shadowRoot);
      }
    }
  };
  visit(root);
  return results;
}

export function queryOneDeep<T extends Element>(root: ParentNode, selector: string): T | null {
  try {
    const direct = root.querySelector<T>(selector);
    if (direct) return direct;
  } catch {
    return null;
  }
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i] as HTMLElement;
    if (
      el.shadowRoot &&
      !el.hasAttribute('data-copilot-badge-layer') &&
      el.id !== 'formbuddy-owl-peek-host'
    ) {
      const found = queryOneDeep<T>(el.shadowRoot, selector);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Extracts written question descriptions, subtitles, format rules, and helper hints
 * (Google Forms aria-describedby / .gubaDc, Bootstrap .form-text, <small>, etc.)
 * so AI understands exact constraints (word limits, date formats, "Enter N/A", etc.).
 */
function getFieldDescription(el: HTMLElement, root: ParentNode, label: string): string | undefined {
  const parts: string[] = [];
  const normLabel = label.trim().toLowerCase();

  const pushUnique = (raw: string) => {
    const clean = cleanLabelText(raw);
    if (!clean || clean.length < 3) return;
    if (clean.toLowerCase() === normLabel) return;
    if (/^(required|optional|\*|your answer|choose)$/i.test(clean)) return;
    if (!parts.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      parts.push(clean);
    }
  };

  // 1. Explicit aria-describedby (standard accessible forms + Google Forms!)
  const describedBy = el.getAttribute('aria-describedby');
  if (describedBy) {
    for (const id of describedBy.split(/\s+/).filter(Boolean)) {
      const refEl = queryOneDeep(root, `#${CSS.escape(id)}`);
      if (refEl) pushUnique(readLabelTextWithoutBadges(refEl));
    }
  }

  // 2. Google Forms question subtitle inside [role="listitem"]
  const listItem = el.closest('[role="listitem"]');
  if (listItem) {
    const subEl = listItem.querySelector('.gubaDc, .cBGGJ, [class*="description"], [class*="subtitle"]');
    if (subEl && !subEl.contains(el)) {
      pushUnique(readLabelTextWithoutBadges(subEl));
    }
  }

  // 3. Standard Bootstrap / portal helper text inside same form group
  const group = el.closest('.form-group, .mb-3, .field, fieldset, [role="listitem"]');
  if (group && parts.length === 0) {
    const hint = group.querySelector('.form-text, .help-block, .field-hint, small');
    if (hint && !hint.contains(el)) {
      pushUnique(readLabelTextWithoutBadges(hint));
    }
  }

  if (parts.length === 0) return undefined;
  return parts.join(' • ').slice(0, 180);
}

function buildAriaSelector(el: HTMLElement, token: string): string {
  const id = el.getAttribute('id');
  if (id) return `#${CSS.escape(id)}`;
  el.setAttribute('data-copilot-aria', token);
  return `[data-copilot-aria="${token}"]`;
}

export function scrapeFormFields(root: ParentNode): ScrapedField[] {
  const rootEl = root as HTMLElement;
  const rootVisible =
    typeof rootEl.getBoundingClientRect === 'function' && rootEl.getBoundingClientRect().width > 0;

  const rawElements = queryAllDeep<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    root,
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]), textarea, select'
  );

  const elements = rawElements.filter((el) => {
    if (el.disabled) return false;
    if ('readOnly' in el && el.readOnly) return false;
    const type = (el.getAttribute('type') || '').toLowerCase();
    // Skip site-wide header/navbar search bars & theme toggles outside the actual form content
    const inSiteChrome = Boolean(
      el.closest('nav, header, footer, [role="navigation"], [role="search"], #topnav, #pagetop, .topnav, .w3-bar')
    );
    if (inSiteChrome && !el.closest('form[action*="quiz"], form[id*="form"], form[class*="form"]')) {
      return false;
    }
    if (type === 'search' && rawElements.length > 1) return false;
    if (rootVisible) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
    }
    return true;
  });

  // Pre-count named radio & multi-checkbox groups so we collapse them into single logical questions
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

  elements.forEach((el, index) => {
    const tagName = el.tagName.toLowerCase() as 'input' | 'textarea' | 'select';
    const inputType = tagName === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : tagName;
    const name = el.getAttribute('name')?.trim() || '';

    // Collapse radio groups (always) and multi-checkbox groups (>= 2 sharing name) into ONE logical field
    if (tagName === 'input' && name && (inputType === 'radio' || inputType === 'checkbox')) {
      const bucketKey = `${inputType}::${name}`;
      const members = namedGroupBuckets.get(bucketKey) ?? [];
      const shouldGroup = inputType === 'radio' ? members.length >= 1 : members.length >= 2;

      if (shouldGroup) {
        if (handledGroups.has(bucketKey)) return;
        handledGroups.add(bucketKey);

        const groupChoices = members.map((member, mIdx) => {
          const sel = buildUniqueSelector(member, index * 100 + mIdx);
          const choiceLabel = getChoiceText(member, root);
          const val = member.value && member.value !== 'on' ? member.value : choiceLabel;
          return {
            selector: sel,
            value: val,
            label: choiceLabel,
            checked: member.checked,
          };
        });

        const checkedValues = groupChoices.filter((c) => c.checked).map((c) => c.value);
        const selectOptions = groupChoices.map((c) => ({ value: c.value, label: c.label }));
        const groupLabel = getGroupQuestionLabel(members, root, name);

        fields.push({
          selector: groupChoices[0].selector,
          id: members[0].id || '',
          name,
          type: inputType === 'radio' ? 'radio_group' : 'checkbox_group',
          tagName: 'input',
          label: groupLabel,
          placeholder: '',
          required: members.some((m) => m.hasAttribute('required')),
          currentValue:
            inputType === 'radio' ? checkedValues[0] || '' : checkedValues.join(', '),
          options: groupChoices.map((c) => c.label),
          selectOptions,
          groupName: name,
          groupChoices,
          checked: checkedValues.length > 0,
        });
        return;
      }
    }

    if (!el.getAttribute('id') && !name) {
      el.setAttribute('data-copilot-idx', String(index));
    }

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
    const isCheckable = inputType === 'checkbox' || inputType === 'radio';

    const resolvedLabel = getFieldLabel(el, root);
    const resolvedDesc = getFieldDescription(el, root, resolvedLabel);
    fields.push({
      selector: buildUniqueSelector(el, index),
      id: el.id || '',
      name,
      type: inputType,
      tagName,
      label: resolvedLabel,
      description: resolvedDesc,
      placeholder: el.getAttribute('placeholder') || '',
      autocomplete: el.getAttribute('autocomplete') || '',
      maxLength:
        'maxLength' in el && typeof el.maxLength === 'number' && el.maxLength > 0
          ? el.maxLength
          : undefined,
      required:
        el.hasAttribute('required') ||
        el.hasAttribute('data-val-required') ||
        el.getAttribute('aria-required') === 'true' ||
        /\*\s*$/.test(resolvedLabel),
      currentValue: el.value || '',
      options,
      selectOptions,
      checked: isCheckable ? (el as HTMLInputElement).checked : undefined,
    });
  });

  // ---- ARIA / Google Forms Custom Controls (div[role="radiogroup"], div[role="checkbox"], div[role="listbox"]) ----
  let ariaIdx = 0;

  // 1. ARIA Radio Groups (Google Forms Multiple Choice & Linear Scales)
  queryAllDeep<HTMLElement>(root, '[role="radiogroup"]').forEach((groupEl) => {
    if (groupEl.querySelector('input[type="radio"]')) return;
    if (rootVisible) {
      const rect = groupEl.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
    }
    const radioEls = Array.from(groupEl.querySelectorAll<HTMLElement>('[role="radio"]')).filter(
      (r) => !rootVisible || (r.getBoundingClientRect().width > 0 && r.getBoundingClientRect().height > 0)
    );
    if (radioEls.length === 0) return;

    const groupChoices = radioEls.map((r, rIdx) => {
      const sel = buildAriaSelector(r, `rg-${ariaIdx}-${rIdx}`);
      const rawVal = r.getAttribute('data-value') || r.getAttribute('aria-label') || readLabelTextWithoutBadges(r);
      const label = cleanLabelText(r.getAttribute('aria-label') || rawVal || `Option ${rIdx + 1}`);
      return {
        selector: sel,
        value: rawVal || label,
        label,
        checked: r.getAttribute('aria-checked') === 'true',
      };
    });
    const checked = groupChoices.find((c) => c.checked);
    const groupLabel = getAriaQuestionLabel(groupEl, root);
    const groupDesc = getFieldDescription(groupEl, root, groupLabel);
    const rawHeading =
      groupEl.closest('[role="listitem"]')?.querySelector('[role="heading"]')?.textContent || '';
    fields.push({
      selector: groupChoices[0].selector,
      id: groupEl.id || '',
      name: `aria_rg_${ariaIdx}`,
      type: 'radio_group',
      tagName: 'input',
      label: groupLabel,
      description: groupDesc,
      placeholder: '',
      required:
        groupEl.getAttribute('aria-required') === 'true' || /\*\s*$/.test(rawHeading.trim()),
      currentValue: checked?.label || '',
      options: groupChoices.map((c) => c.label),
      selectOptions: groupChoices.map((c) => ({ value: c.value, label: c.label })),
      groupName: `aria_rg_${ariaIdx}`,
      groupChoices,
      checked: Boolean(checked),
    });
    ariaIdx += 1;
  });

  // 2. ARIA Checkbox Groups (Google Forms Checkboxes inside [role="list"] / [role="listitem"])
  const handledAriaCheckboxes = new Set<HTMLElement>();
  const checkboxContainers = Array.from(
    root.querySelectorAll<HTMLElement>('[role="listitem"], [role="group"]')
  );
  checkboxContainers.forEach((containerEl) => {
    const cbEls = Array.from(containerEl.querySelectorAll<HTMLElement>('[role="checkbox"]')).filter(
      (cb) =>
        !handledAriaCheckboxes.has(cb) &&
        !cb.querySelector('input[type="checkbox"]') &&
        (!rootVisible || (cb.getBoundingClientRect().width > 0 && cb.getBoundingClientRect().height > 0))
    );
    if (cbEls.length === 0) return;
    cbEls.forEach((cb) => handledAriaCheckboxes.add(cb));

    const groupChoices = cbEls.map((cb, cIdx) => {
      const sel = buildAriaSelector(cb, `cg-${ariaIdx}-${cIdx}`);
      const rawVal =
        cb.getAttribute('data-answer-value') ||
        cb.getAttribute('data-value') ||
        cb.getAttribute('aria-label') ||
        readLabelTextWithoutBadges(cb);
      const label = cleanLabelText(cb.getAttribute('aria-label') || rawVal || `Option ${cIdx + 1}`);
      return {
        selector: sel,
        value: rawVal || label,
        label,
        checked: cb.getAttribute('aria-checked') === 'true',
      };
    });
    const checkedLabels = groupChoices.filter((c) => c.checked).map((c) => c.label);
    const groupLabel = getAriaQuestionLabel(containerEl, root);
    const groupDesc = getFieldDescription(containerEl, root, groupLabel);
    const rawHeading = containerEl.querySelector('[role="heading"]')?.textContent || '';
    fields.push({
      selector: groupChoices[0].selector,
      id: containerEl.id || '',
      name: `aria_cg_${ariaIdx}`,
      type: groupChoices.length >= 2 ? 'checkbox_group' : 'checkbox',
      tagName: 'input',
      label: groupLabel,
      description: groupDesc,
      placeholder: '',
      required:
        containerEl.getAttribute('aria-required') === 'true' || /\*\s*$/.test(rawHeading.trim()),
      currentValue: checkedLabels.join(', '),
      options: groupChoices.map((c) => c.label),
      selectOptions: groupChoices.map((c) => ({ value: c.value, label: c.label })),
      groupName: `aria_cg_${ariaIdx}`,
      groupChoices,
      checked: checkedLabels.length > 0,
    });
    ariaIdx += 1;
  });

  // 3. ARIA Listboxes (Google Forms Dropdowns)
  Array.from(root.querySelectorAll<HTMLElement>('[role="listbox"]')).forEach((lbEl) => {
    if (lbEl.closest('nav, header, footer, [role="navigation"]')) return;
    if (rootVisible) {
      const rect = lbEl.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
    }
    const optEls = Array.from(lbEl.querySelectorAll<HTMLElement>('[role="option"]'));
    const selectOptions = optEls
      .map((o) => {
        const val = (o.getAttribute('data-value') ?? '').trim();
        const lbl = cleanLabelText(o.textContent || val);
        return { value: val, label: lbl };
      })
      .filter((o) => o.value.length > 0);
    if (selectOptions.length === 0) return;

    const sel = buildAriaSelector(lbEl, `lb-${ariaIdx}`);
    const selectedOpt = optEls.find(
      (o) => o.getAttribute('aria-selected') === 'true' && (o.getAttribute('data-value') ?? '').trim()
    );
    const lbLabel = getAriaQuestionLabel(lbEl, root);
    const lbDesc = getFieldDescription(lbEl, root, lbLabel);
    const rawHeading =
      lbEl.closest('[role="listitem"]')?.querySelector('[role="heading"]')?.textContent || '';
    fields.push({
      selector: sel,
      id: lbEl.id || '',
      name: `aria_lb_${ariaIdx}`,
      type: 'select-one',
      tagName: 'select',
      label: lbLabel,
      description: lbDesc,
      placeholder: '',
      required:
        lbEl.getAttribute('aria-required') === 'true' || /\*\s*$/.test(rawHeading.trim()),
      currentValue: selectedOpt ? (selectedOpt.getAttribute('data-value') ?? '').trim() : '',
      options: selectOptions.map((o) => o.label),
      selectOptions,
    });
    ariaIdx += 1;
  });

  // Sort all scraped fields strictly in natural visual DOM order so #1, #2, #3... match page layout!
  fields.sort((a, b) => {
    const elA = root.querySelector(a.selector);
    const elB = root.querySelector(b.selector);
    if (!elA || !elB || elA === elB) return 0;
    const pos = elA.compareDocumentPosition(elB);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });

  // Always mark the primary Submit button as the LAST numbered item on the form (never auto-clicked!)
  if (fields.length > 0) {
    const submitEl = findPrimarySubmitButton(root);
    if (submitEl) {
      const submitId = submitEl.getAttribute('id');
      let submitSelector: string;
      if (submitId) {
        submitSelector = `#${CSS.escape(submitId)}`;
      } else {
        submitEl.setAttribute('data-copilot-submit', 'true');
        submitSelector = '[data-copilot-submit="true"]';
      }
      const rawSubmitLabel = (
        (submitEl as HTMLInputElement).value ||
        submitEl.textContent ||
        'Submit'
      )
        .replace(/\s+/g, ' ')
        .trim();

      fields.push({
        selector: submitSelector,
        id: submitId || '',
        name: submitEl.getAttribute('name') || '',
        type: 'submit',
        tagName: submitEl.tagName.toLowerCase() === 'input' ? 'input' : 'button',
        label: rawSubmitLabel || 'Submit',
        placeholder: '',
        required: false,
        currentValue: '',
      });
    }
  }

  return fields;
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
): boolean {
  const tag = element.tagName.toUpperCase();
  const inputType = tag === 'INPUT' ? (element as HTMLInputElement).type.toLowerCase() : '';
  if (inputType === 'file') {
    return false;
  }

  const view = element.ownerDocument?.defaultView ?? window;

  if (inputType === 'checkbox' || inputType === 'radio') {
    const inputEl = element as HTMLInputElement;
    const shouldCheck = !/^(false|no|0|off|unchecked)$/i.test(value.trim());
    inputEl.checked = shouldCheck;
    inputEl.dispatchEvent(new view.Event('click', { bubbles: true }));
    inputEl.dispatchEvent(new view.Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
    inputEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return true;
  }

  let finalValue = value;
  let matchedSelectIndex = -1;
  if (tag === 'SELECT') {
    const selectEl = element as HTMLSelectElement;
    const rawOptions = Array.from(selectEl.options);
    const opts = rawOptions.map((o) => ({
      value: o.value,
      label: o.text.trim() || o.value,
    }));
    finalValue = resolveOptionValue(value, opts);
    const targetLower = finalValue.trim().toLowerCase();
    matchedSelectIndex = rawOptions.findIndex(
      (o) =>
        o.value.trim().toLowerCase() === targetLower ||
        o.text.trim().toLowerCase() === targetLower
    );
    // Never paint a <select> green or blank it out if no real option actually matched!
    if (matchedSelectIndex < 0 || !rawOptions[matchedSelectIndex].value.trim()) {
      return false;
    }
    finalValue = rawOptions[matchedSelectIndex].value;
  }

  const proto =
    tag === 'TEXTAREA'
      ? view.HTMLTextAreaElement.prototype
      : tag === 'SELECT'
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;

  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (tag === 'SELECT' && matchedSelectIndex >= 0) {
    (element as HTMLSelectElement).selectedIndex = matchedSelectIndex;
  }
  if (nativeSetter) {
    nativeSetter.call(element, finalValue);
  } else {
    element.value = finalValue;
  }

  element.dispatchEvent(new view.Event('input', { bubbles: true }));
  element.dispatchEvent(new view.Event('change', { bubbles: true }));
  element.dispatchEvent(new view.Event('blur', { bubbles: true }));

  const borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
  const bgTint = isAiGenerated ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.16)';
  const glowRing = isAiGenerated
    ? '0 0 0 2px rgba(245, 158, 11, 0.22)'
    : '0 0 0 2px rgba(16, 185, 129, 0.22)';
  element.style.borderColor = borderColor;
  element.style.backgroundColor = bgTint;
  element.style.boxShadow = glowRing;
  element.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
  return true;
}

/**
 * Group-aware injection helper supporting text, select, single checkbox, radio_group, and checkbox_group.
 */
export function injectFieldValue(
  root: ParentNode,
  field: ScrapedField,
  value: string,
  isAiGenerated: boolean
): boolean {
  if (field.type === 'submit') return false;
  if (field.type === 'radio_group' && field.groupChoices?.length) {
    const resolved = resolveOptionValue(value, field.selectOptions);
    const targetChoice =
      field.groupChoices.find(
        (c) =>
          c.value.trim().toLowerCase() === resolved.trim().toLowerCase() ||
          c.label.trim().toLowerCase() === resolved.trim().toLowerCase()
      ) ?? field.groupChoices.find((c) => c.label.trim().toLowerCase().includes(value.trim().toLowerCase()));

    if (!targetChoice) return false;
    const radioEl = queryOneDeep<HTMLElement>(root, targetChoice.selector);
    if (!radioEl) return false;

    if (radioEl.tagName.toUpperCase() === 'INPUT') {
      const inputEl = radioEl as HTMLInputElement;
      const view = inputEl.ownerDocument?.defaultView ?? window;
      inputEl.checked = true;
      inputEl.dispatchEvent(new view.Event('click', { bubbles: true }));
      inputEl.dispatchEvent(new view.Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
    } else {
      // Google Forms / ARIA div[role="radio"] requires mousedown + mouseup + click for JsAction sync
      if (radioEl.getAttribute('aria-checked') !== 'true') {
        triggerAriaClick(radioEl);
      }
      radioEl.style.boxShadow = isAiGenerated
        ? '0 0 0 2px rgba(245, 158, 11, 0.55)'
        : '0 0 0 2px rgba(16, 185, 129, 0.55)';
    }
    radioEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
    return true;
  }

  if ((field.type === 'checkbox_group' || (field.type === 'checkbox' && field.groupChoices?.length)) && field.groupChoices?.length) {
    const wantedItems = value
      .split(/\s*,\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const wantedValues = new Set(
      wantedItems.map((item) => resolveOptionValue(item, field.selectOptions).toLowerCase())
    );
    const isSingleCheckTrue =
      field.groupChoices.length === 1 && /^(true|yes|1|on|checked)$/i.test(value.trim());

    let anyMatched = false;
    for (const choice of field.groupChoices) {
      const cbEl = root.querySelector<HTMLElement>(choice.selector);
      if (!cbEl) continue;
      const shouldCheck =
        isSingleCheckTrue ||
        wantedValues.has(choice.value.trim().toLowerCase()) ||
        wantedValues.has(choice.label.trim().toLowerCase());

      if (cbEl.tagName.toUpperCase() === 'INPUT') {
        const inputEl = cbEl as HTMLInputElement;
        const view = inputEl.ownerDocument?.defaultView ?? window;
        if (inputEl.checked !== shouldCheck) {
          inputEl.checked = shouldCheck;
          inputEl.dispatchEvent(new view.Event('click', { bubbles: true }));
          inputEl.dispatchEvent(new view.Event('change', { bubbles: true }));
        }
      } else {
        const isChecked = cbEl.getAttribute('aria-checked') === 'true';
        if (isChecked !== shouldCheck) {
          triggerAriaClick(cbEl);
        }
        cbEl.style.boxShadow = shouldCheck
          ? isAiGenerated
            ? '0 0 0 2px rgba(245, 158, 11, 0.55)'
            : '0 0 0 2px rgba(16, 185, 129, 0.55)'
          : '';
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

  const rawEl = queryOneDeep<HTMLElement>(root, field.selector);
  if (!rawEl) return false;

  // Google Forms ARIA Listbox Dropdown (div[role="listbox"] -> div[role="option"][data-value])
  if (rawEl.getAttribute('role') === 'listbox') {
    const resolved = resolveOptionValue(value, field.selectOptions);
    const targetLower = resolved.trim().toLowerCase();
    const matchOption = (container: ParentNode) =>
      Array.from(container.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => {
        const dv = (o.getAttribute('data-value') ?? '').trim().toLowerCase();
        const txt = cleanLabelText(o.textContent || '').toLowerCase();
        return Boolean(dv) && (dv === targetLower || txt === targetLower);
      });

    triggerAriaClick(rawEl);
    const doc = rawEl.ownerDocument ?? document;
    const directOpt = matchOption(rawEl) ?? matchOption(doc);
    if (directOpt) {
      window.setTimeout(() => {
        const openOpt = matchOption(doc) ?? directOpt;
        triggerAriaClick(openOpt);
      }, 60);
      rawEl.style.borderColor = isAiGenerated ? '#F59E0B' : '#10B981';
      rawEl.style.boxShadow = isAiGenerated
        ? '0 0 0 2px rgba(245, 158, 11, 0.28)'
        : '0 0 0 2px rgba(16, 185, 129, 0.28)';
      rawEl.dataset.copilotStatus = isAiGenerated ? 'ai' : 'vault';
      return true;
    }
    return false;
  }

  return injectInputValue(
    rawEl as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
    value,
    isAiGenerated
  );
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

export function clearFieldValue(root: ParentNode, field: ScrapedField): void {
  if ((field.type === 'radio_group' || field.type === 'checkbox_group' || (field.type === 'checkbox' && field.groupChoices?.length)) && field.groupChoices?.length) {
    for (const choice of field.groupChoices) {
      const el = root.querySelector<HTMLElement>(choice.selector);
      if (!el) continue;
      if (el.tagName.toUpperCase() === 'INPUT') {
        clearInputValue(el as HTMLInputElement);
      } else {
        if (el.getAttribute('role') === 'checkbox' && el.getAttribute('aria-checked') === 'true') {
          triggerAriaClick(el);
        }
        el.style.boxShadow = '';
        delete el.dataset.copilotStatus;
      }
    }
    return;
  }
  const el = root.querySelector<HTMLElement>(field.selector);
  if (!el) return;
  if (el.getAttribute('role') === 'listbox') {
    el.style.borderColor = '';
    el.style.boxShadow = '';
    delete el.dataset.copilotStatus;
    return;
  }
  clearInputValue(el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement);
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
  const el = queryOneDeep<HTMLElement>(root, selector);
  if (!el) return false;

  el.dataset.copilotPrevOutline = el.style.outline;
  el.dataset.copilotPrevOutlineOffset = el.style.outlineOffset;
  el.dataset.copilotPrevBoxShadow = el.style.boxShadow;
  el.dataset.copilotActive = 'true';

  const doc = el.ownerDocument ?? document;
  const view = doc.defaultView ?? window;
  if (doc !== document) {
    const rect = el.getBoundingClientRect();
    const targetTop = Math.max(0, view.scrollY + rect.top - 72);
    view.scrollTo({ top: targetTop, behavior: 'smooth' });
  } else {
    el.style.scrollMarginTop = '56px';
    el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
  }
  el.style.outline = '1.5px solid rgba(15, 23, 42, 0.28)';
  el.style.outlineOffset = '1px';
  el.style.boxShadow = '0 0 0 3px rgba(15, 23, 42, 0.06)';

  return true;
}

/**
 * Locates the primary submit/next/send button on the form so it can be marked
 * as the last numbered step AND spotlighted when ready to submit manually.
 */
export function findPrimarySubmitButton(root: ParentNode): HTMLElement | null {
  const isVisibleButton = (el: HTMLElement): boolean => {
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const view = el.ownerDocument?.defaultView;
    if (view) {
      const style = view.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };

  // 1. Explicit submit buttons first
  const explicitSubmits = Array.from(
    root.querySelectorAll<HTMLElement>('button[type="submit"], input[type="submit"]')
  ).filter(isVisibleButton);

  // 2. Semantic submit/next/finish/apply/check buttons (including Google Forms div[role="button"]!)
  const semanticBtns = Array.from(
    root.querySelectorAll<HTMLElement>(
      'form button, form input[type="button"], form [role="button"], button'
    )
  ).filter((el) => {
    if (!isVisibleButton(el)) return false;
    if (el.closest('nav, header, footer, #topnav, #pagetop, .topnav')) return false;
    const txt = ((el as HTMLInputElement).value || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^(clear\s*form|reset|back|previous|cancel|learn\s*more|sign\s*in)$/i.test(txt)) return false;
    return /\b(submit|next|send|continue|finish|apply|check\s*answer|confirm|order|save|complete)\b|送信|次へ/i.test(
      txt
    );
  });

  // 3. Fallback: last visible button inside a <form>
  const formButtons = Array.from(root.querySelectorAll<HTMLElement>('form button')).filter(
    isVisibleButton
  );

  return (
    explicitSubmits[explicitSubmits.length - 1] ??
    semanticBtns[semanticBtns.length - 1] ??
    formButtons[formButtons.length - 1] ??
    null
  );
}

/**
 * Locates the primary submit/next/send button on the form, smoothly scrolls it into clear view,
 * and spotlights it with a glowing emerald ring so the user can tap it immediately.
 */
export function scrollAndHighlightSubmitButton(root: ParentNode): boolean {
  clearActiveFieldHighlight(root);
  const target = findPrimarySubmitButton(root);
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

export type FieldBadgeStatus = 'empty' | 'vault' | 'ai' | 'missing';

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
        @keyframes fbBadgeVibrate {
          0%, 100% { transform: translateX(0) scale(1); }
          18% { transform: translateX(-3px) rotate(-6deg) scale(1.16); }
          36% { transform: translateX(3px) rotate(6deg) scale(1.16); }
          54% { transform: translateX(-2.5px) rotate(-4deg) scale(1.12); }
          72% { transform: translateX(2.5px) rotate(4deg) scale(1.08); }
          88% { transform: translateX(-1px) scale(1.03); }
        }
        @keyframes fbBadgePop {
          0% { transform: scale(0.85); }
          48% { transform: scale(1.34); }
          100% { transform: scale(1); }
        }
        .fb-badge.is-vibrating {
          animation: fbBadgeVibrate 380ms cubic-bezier(0.36, 0.07, 0.19, 0.97) 2;
        }
        .fb-badge.is-popping {
          animation: fbBadgePop 260ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        @media (prefers-reduced-motion: reduce) {
          .fb-badge.is-vibrating,
          .fb-badge.is-popping {
            animation: none !important;
          }
        }
        .fb-focus-pill {
          all: initial;
          position: absolute;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 4px;
          border-radius: 999px;
          background: #FFFFFF;
          border: 1.5px solid rgba(124, 58, 237, 0.34);
          box-shadow: 0 10px 24px rgba(15, 23, 42, 0.16), 0 0 0 4px rgba(139, 92, 246, 0.14);
          pointer-events: auto;
          user-select: none;
          font-family: system-ui, -apple-system, sans-serif;
          z-index: 2;
          max-width: calc(100vw - 16px);
          animation: fbPillPop 0.22s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .fb-focus-btn {
          all: initial;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 999px;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 12.5px;
          font-weight: 800;
          line-height: 1.1;
          white-space: nowrap;
          cursor: pointer;
          transition: transform 0.1s ease, filter 0.12s ease;
        }
        .fb-focus-btn:active {
          transform: scale(0.96);
        }
        .fb-focus-btn.primary {
          background: linear-gradient(135deg, #6D28D9, #7C3AED);
          color: #FFFFFF;
          box-shadow: 0 3px 10px rgba(109, 40, 217, 0.3);
        }
        .fb-focus-owl {
          width: 18px;
          height: 18px;
          flex-shrink: 0;
          display: inline-block;
        }
        .fb-focus-btn.fill {
          background: #ECFDF5;
          color: #065F46;
          border: 1px solid #A7F3D0;
          padding: 6px 10px;
          font-size: 11.5px;
        }
        .fb-focus-btn.clear {
          background: #FEF2F2;
          color: #B91C1C;
          padding: 6px 9px;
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
    const el = queryOneDeep<HTMLElement>(root, field.selector);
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

    const rawStatus = statusBySelector.get(field.selector) ?? 'empty';
    const domMissing = el.dataset.copilotStatus === 'missing';
    const status: FieldBadgeStatus =
      rawStatus === 'empty' && domMissing ? 'missing' : rawStatus;
    const isActive = activeSelector === field.selector;
    const prevStatus = badge.dataset.fbStatus || '';

    const rawTop = isIframeDoc ? rect.top - 9 : rect.top - rootRect!.top - 9;
    const rawLeft = isIframeDoc ? rect.right - 13 : rect.right - rootRect!.left - 13;
    const top = rawTop;
    const left = isIframeDoc
      ? Math.max(4, Math.min(rawLeft, view.innerWidth - 24))
      : Math.max(2, rawLeft);

    const bg = isActive
      ? '#4F46E5'
      : field.type === 'submit'
        ? '#059669'
        : status === 'vault'
          ? '#10B981'
          : status === 'ai'
            ? '#F59E0B'
            : status === 'missing'
              ? '#EF4444'
              : '#64748B';
    const shadow = isActive
      ? '0 0 0 3px rgba(79, 70, 229, 0.28), 0 2px 6px rgba(15, 23, 42, 0.2)'
      : status === 'missing'
        ? '0 0 0 3px rgba(239, 68, 68, 0.3), 0 2px 6px rgba(239, 68, 68, 0.25)'
        : '0 2px 5px rgba(15, 23, 42, 0.18)';

    badge.textContent = String(index + 1);
    badge.style.display = 'flex';
    badge.style.top = `${Math.round(top)}px`;
    badge.style.left = `${Math.round(left)}px`;
    badge.style.background = bg;

    if (prevStatus !== status) {
      badge.dataset.fbStatus = status;
      badge.classList.remove('is-vibrating', 'is-popping');
      if (status === 'missing') {
        void badge.offsetWidth;
        badge.classList.add('is-vibrating');
      } else if (status === 'vault' || status === 'ai') {
        void badge.offsetWidth;
        badge.classList.add('is-popping');
      }
    }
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
    const owlSvg = `<svg class="fb-focus-owl" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M5 6.5L7.8 9C9 8.4 10.4 8 12 8C13.6 8 15 8.4 16.2 9L19 6.5L18.4 11.2C19.4 12.4 20 13.9 20 15.6C20 19.3 16.6 22 12 22C7.4 22 4 19.3 4 15.6C4 13.9 4.6 12.4 5.6 11.2L5 6.5Z" fill="#FFFFFF"/><circle cx="9.1" cy="13.8" r="2.2" fill="#6D28D9"/><circle cx="14.9" cy="13.8" r="2.2" fill="#6D28D9"/><circle cx="9.6" cy="13.3" r="0.7" fill="#FFFFFF"/><circle cx="15.4" cy="13.3" r="0.7" fill="#FFFFFF"/><path d="M12 15.8L10.7 17.5H13.3L12 15.8Z" fill="#F59E0B"/></svg>`;
    const isNarrowViewport = (isIframeDoc ? view.innerWidth : rootRect!.width) < 350;
    const primaryLabel = focusedAction.isFilled
      ? `Edit #${focusedAction.fieldNumber} with Owl →`
      : focusedAction.quickFillLabel || isNarrowViewport
        ? `Owl help #${focusedAction.fieldNumber} →`
        : `Owl wants to help with #${focusedAction.fieldNumber} →`;
    openBtn.innerHTML = `${owlSvg}<span>${primaryLabel}</span>`;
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
