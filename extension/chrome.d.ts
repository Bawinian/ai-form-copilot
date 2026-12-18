/* Minimal Chrome MV3 type definitions for FormBuddy extension */
declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      tab?: { id?: number; windowId?: number };
      frameId?: number;
    }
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
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
      removeListener(
        callback: (
          message: any,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
  }

  namespace windows {
    function update(windowId: number, updateInfo: { focused?: boolean }): Promise<unknown>;
  }

  namespace action {
    const onClicked: {
      addListener(callback: (tab: tabs.Tab) => void): void;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      title?: string;
      windowId?: number;
    }
    function get(tabId: number): Promise<Tab>;
    function query(queryInfo: {
      active?: boolean;
      currentWindow?: boolean;
      url?: string | string[];
    }): Promise<Tab[]>;
    function create(createProperties: { url: string }): Promise<Tab>;
    function update(tabId: number, updateProperties: { active?: boolean; url?: string }): Promise<Tab>;
    function remove(tabIds: number | number[]): Promise<void>;
    function sendMessage(tabId: number, message: unknown, options?: { frameId?: number }): Promise<any>;
    const onActivated: {
      addListener(callback: (activeInfo: { tabId: number; windowId: number }) => void): void;
      removeListener(callback: (activeInfo: { tabId: number; windowId: number }) => void): void;
    };
    const onUpdated: {
      addListener(
        callback: (tabId: number, changeInfo: { status?: string; url?: string }, tab: Tab) => void
      ): void;
      removeListener(
        callback: (tabId: number, changeInfo: { status?: string; url?: string }, tab: Tab) => void
      ): void;
    };
    const onRemoved: {
      addListener(callback: (tabId: number) => void): void;
      removeListener(callback: (tabId: number) => void): void;
    };
  }

  namespace scripting {
    interface InjectionResult<T = any> {
      frameId: number;
      result?: T;
    }
    function executeScript<T = any>(injection: {
      target: { tabId: number; allFrames?: boolean; frameIds?: number[] };
      files?: string[];
      func?: () => T;
    }): Promise<InjectionResult<T>[]>;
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
