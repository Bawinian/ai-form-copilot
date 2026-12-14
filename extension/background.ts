const CONTEXT_MENU_ID = 'rapidfill-apply-link';
const SIDEPANEL_REL_PATH = 'extension/sidepanel.html';

/**
 * Opens RapidFill natively in the desktop Side Panel when available,
 * and falls back cleanly to a reusable browser tab (?targetTabId=<id>)
 * on mobile browsers like Microsoft Edge for Android where chrome.sidePanel is unavailable.
 */
async function openRapidFillForTab(sourceTabId?: number): Promise<void> {
  if (typeof chrome.sidePanel?.open === 'function' && sourceTabId) {
    try {
      await chrome.sidePanel.open({ tabId: sourceTabId });
      return;
    } catch {
      // Fall through to mobile/standalone tab fallback
    }
  }

  const baseUrl = chrome.runtime.getURL(SIDEPANEL_REL_PATH);
  const fullUrl = sourceTabId ? `${baseUrl}?targetTabId=${sourceTabId}` : baseUrl;

  try {
    const allTabs = await chrome.tabs.query({});
    const existing = allTabs.find((t) => t.id !== undefined && t.url?.startsWith(baseUrl));
    if (existing?.id) {
      if (existing.windowId) {
        await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      await chrome.tabs.update(existing.id, { active: true, url: fullUrl });
      return;
    }
  } catch {
    // ignore query error and create fresh tab
  }

  await chrome.tabs.create({ url: fullUrl });
}

chrome.runtime.onInstalled.addListener(() => {
  if (typeof chrome.sidePanel?.setPanelBehavior === 'function') {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Apply with RapidFill 🦉',
      contexts: ['link'],
    });
  });
});

// Fallback click handler for browsers (e.g. Microsoft Edge Mobile Android) where sidePanel is unsupported
if (typeof chrome.action?.onClicked?.addListener === 'function') {
  chrome.action.onClicked.addListener((tab) => {
    const isSelfExtensionTab = Boolean(tab?.url?.startsWith(chrome.runtime.getURL('')));
    void openRapidFillForTab(isSelfExtensionTab ? undefined : tab?.id);
  });
}

// Right-click any scholarship link in WhatsApp Web / Telegram Web / Discord / Gmail
chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !info.linkUrl) return;
  void chrome.tabs.create({ url: info.linkUrl }).then((tab) => {
    void openRapidFillForTab(tab?.id);
  });
});

// Peeking Owl badge ("Open RapidFill") on-page click opens Side Panel (or Mobile Tab Fallback)
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'OPEN_SIDEPANEL') {
    void openRapidFillForTab(sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
