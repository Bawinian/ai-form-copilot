import {
  applyHydratedMappings,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
} from '../src/engine/domBridge';
import type { HydratedFieldMapping } from '../src/types/copilot';

const BADGE_HOST_ID = 'formbuddy-owl-peek-host';

function mountPeekingOwlBadge(fieldCount: number): void {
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
        border-bottom: 4px solid #4f46e5;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 13px;
        font-weight: 700;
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
      <span>Fill ${fieldCount} fields</span>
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
      mountPeekingOwlBadge(fields.length);
    }
  } catch {
    // ignore pages without body
  }
}, 900);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  try {
    if (msg?.type === 'SCRAPE_FORM') {
      const fields = scrapeFormFields(document);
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
      const applied = applyHydratedMappings(document, mappings);
      sendResponse({ ok: true, applied });
      return true;
    }

    if (msg?.type === 'FILL_SINGLE') {
      const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        msg.selector
      );
      if (el) {
        injectInputValue(el, msg.value, Boolean(msg.isAi));
        scrollAndHighlightField(document, msg.selector);
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
      return true;
    }

    if (msg?.type === 'HIGHLIGHT_FIELD') {
      const found = scrollAndHighlightField(document, msg.selector);
      sendResponse({ ok: found });
      return true;
    }
  } catch (err) {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : 'DOM error' });
  }
  return false;
});
