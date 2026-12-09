/* Minimal Chrome MV3 type definitions for FormBuddy extension */
declare namespace chrome {
  namespace runtime {
    const lastError: { message?: string } | undefined;
    function getURL(path: string): string;
    function sendMessage(message: unknown, callback?: (response: unknown) => void): void;
    const onInstalled: {
      addListener(callback: () => void): void;
    };
    const onMessage: {
      addListener(
        callback: (
          message: any,
          sender: { tab?: { id?: number; windowId?: number } },
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      title?: string;
      windowId?: number;
    }
    function query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    function create(createProperties: { url: string }): Promise<Tab>;
    function sendMessage(tabId: number, message: unknown): Promise<any>;
  }

  namespace sidePanel {
    function setPanelBehavior(options: { openPanelOnActionClick?: boolean }): Promise<void>;
    function open(options: { tabId?: number; windowId?: number }): Promise<void>;
  }

  namespace contextMenus {
    function removeAll(callback?: () => void): void;
    function create(createProperties: {
      id: string;
      title: string;
      contexts: string[];
    }): void;
    const onClicked: {
      addListener(callback: (info: { menuItemId: string; linkUrl?: string }, tab?: tabs.Tab) => void): void;
    };
  }
}
