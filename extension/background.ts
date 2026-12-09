const CONTEXT_MENU_ID = 'formbuddy-apply-link';

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Apply with FormBuddy 🦉',
      contexts: ['link'],
    });
  });
});

// Right-click any scholarship link in WhatsApp Web / Telegram Web / Discord / Gmail
chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !info.linkUrl) return;
  void chrome.tabs.create({ url: info.linkUrl }).then((tab) => {
    if (tab?.id) {
      void chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
  });
});

// Peeking Owl badge on-page click opens the Side Panel directly
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'OPEN_SIDEPANEL' && sender.tab?.id) {
    void chrome.sidePanel
      .open({ tabId: sender.tab.id })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
