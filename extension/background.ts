/// <reference path="./chrome.d.ts" />

// Click toolbar icon -> open Side Panel directly on the active tab
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

chrome.action?.onClicked?.addListener((tab) => {
  if (tab.id !== undefined) {
    void chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  }
});

interface PanelBridgeRequest {
  source: 'formbuddy-panel';
  action: 'ENSURE_INJECTED' | 'RELAY_TO_TAB';
  payload?: unknown;
}

chrome.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
  const msg = rawMsg as PanelBridgeRequest | undefined;
  if (!msg || msg.source !== 'formbuddy-panel') return;

  (async () => {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) {
        sendResponse({ ok: false, error: 'No active browser tab found.' });
        return;
      }

      if (msg.action === 'ENSURE_INJECTED') {
        const url = activeTab.url || '';
        if (/^(chrome|edge|about|chrome-extension):/i.test(url)) {
          sendResponse({
            ok: false,
            restricted: true,
            url,
            error: 'Browser system pages cannot be scanned — open any scholarship, Google Form, or practice page!',
          });
          return;
        }
        try {
          await chrome.tabs.sendMessage(activeTab.id, { type: 'FB_PING' });
        } catch {
          await chrome.scripting.executeScript({
            target: { tabId: activeTab.id, allFrames: true },
            files: ['content.js'],
          });
        }
        sendResponse({ ok: true, tabId: activeTab.id, url, title: activeTab.title || '' });
        return;
      }

      if (msg.action === 'RELAY_TO_TAB') {
        try {
          const tabRes = await chrome.tabs.sendMessage(activeTab.id, msg.payload);
          sendResponse({ ok: true, data: tabRes, url: activeTab.url || '' });
        } catch {
          // Inject on demand and retry once
          await chrome.scripting.executeScript({
            target: { tabId: activeTab.id, allFrames: true },
            files: ['content.js'],
          });
          const tabRes = await chrome.tabs.sendMessage(activeTab.id, msg.payload);
          sendResponse({ ok: true, data: tabRes, url: activeTab.url || '' });
        }
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not communicate with the active tab.',
      });
    }
  })();

  return true; // keep message channel open for async response
});
