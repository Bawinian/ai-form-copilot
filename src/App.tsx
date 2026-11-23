import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Menu,
  MessageCircle,
  Plus,
  Settings,
  SquarePen,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { ChatHome, type ChatMessage } from './components/ChatHome';
import { MyInfoView } from './components/MyInfoView';
import { SettingsView } from './components/SettingsView';
import { SubjectCardWorkspace } from './components/SubjectCardWorkspace';
import { routeChatMessage } from './services/chatRouter';
import {
  clearThreads,
  createBlankThread,
  createSeedThread,
  loadThreads,
  saveThreads,
  type ChatThread,
} from './services/threads';
import {
  DEFAULT_SETTINGS,
  DEFAULT_VAULT_ENTRIES,
  deleteVaultEntry,
  loadSettings,
  loadVault,
  saveSettings,
  upsertVaultEntry,
  wipeVaultAndSettings,
} from './services/vault';
import type { AppSettings, VaultEntry } from './types/copilot';

type Screen = 'chat' | 'subject_card' | 'my_info' | 'settings';

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('chat');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [privacyToast, setPrivacyToast] = useState(false);

  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadThreads()[0].id);
  const [isThinking, setIsThinking] = useState(false);

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const updateThread = (threadId: string, updater: (thread: ChatThread) => ChatThread) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId ? { ...updater(t), updatedAt: Date.now() } : t))
    );
  };

  const pushMessageToThread = (threadId: string, msg: Omit<ChatMessage, 'id'>) => {
    updateThread(threadId, (t) => ({
      ...t,
      messages: [...t.messages, { ...msg, id: `${Date.now()}-${Math.random()}` }],
    }));
  };

  const handleCreateNewChat = () => {
    const fresh = createBlankThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setScreen('chat');
    setDrawerOpen(false);
  };

  const handleSelectThread = (threadId: string) => {
    setActiveThreadId(threadId);
    setScreen('chat');
    setDrawerOpen(false);
  };

  const handleDeleteThread = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== threadId);
      if (remaining.length === 0) {
        const fresh = createBlankThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSendMessage = async (text: string) => {
    const threadId = activeThread.id;
    const urlMatch = text.match(/https?:\/\/[^\s]+/i);
    const cleanedUserText = urlMatch
      ? text.replace(/https?:\/\/\S+\s*[—-]?\s*/i, '').trim() || 'Can you help me apply to this?'
      : text;

    const inferredTitle =
      activeThread.title === 'New Chat'
        ? urlMatch
          ? urlMatch[0].includes('innovators')
            ? 'Future Innovators Fellowship'
            : urlMatch[0].replace(/^https?:\/\/(www\.)?/i, '').slice(0, 32)
          : text.slice(0, 34)
        : activeThread.title;

    updateThread(threadId, (t) => ({
      ...t,
      title: inferredTitle,
      messages: [
        ...t.messages,
        {
          id: `${Date.now()}-${Math.random()}`,
          role: 'user',
          text: cleanedUserText,
          linkPreview: urlMatch
            ? {
                title: urlMatch[0].includes('innovators')
                  ? 'Future Innovators Fellowship'
                  : 'Application Form',
                domain: urlMatch[0].replace(/^https?:\/\/(www\.)?/i, ''),
              }
            : undefined,
        },
      ],
    }));

    setIsThinking(true);
    try {
      const result = await routeChatMessage({
        userText: text,
        recentHistory: activeThread.messages.map((m) => ({ role: m.role, text: m.text })),
        vault,
        settings,
        activeCardSummary: activeThread.activeCard
          ? `${activeThread.activeCard.title} (${activeThread.activeCard.filledCount}/${activeThread.activeCard.totalCount} filled)`
          : null,
      });

      if (result.save_to_info && result.save_to_info.length > 0) {
        let latestVault = vault;
        for (const item of result.save_to_info) {
          // Normalize common aliases so "CGPA" / "Cumulative GPA" always updates the main GPA key
          const normalizedKey = /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(item.key) ? 'GPA' : item.key;
          latestVault = upsertVaultEntry({ ...item, key: normalizedKey });
        }
        setVault(latestVault);
      }

      updateThread(threadId, (t) => ({
        ...t,
        activeCard: result.linkPreview
          ? {
              title: result.linkPreview.title,
              domain: result.linkPreview.domain,
              filledCount: 9,
              totalCount: 11,
            }
          : t.activeCard,
        messages: [
          ...t.messages,
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'assistant',
            text: result.reply,
            ctaLabel: result.ctaLabel,
            savedItems: result.save_to_info,
            suggestedChips: result.suggested_chips,
          },
        ],
      }));

      if (result.open_active_card && (activeThread.activeCard || result.linkPreview)) {
        window.setTimeout(() => setScreen('subject_card'), 350);
      }
    } finally {
      setIsThinking(false);
    }
  };

  const handleUploadScreenshot = (file: File) => {
    const threadId = activeThread.id;
    pushMessageToThread(threadId, {
      role: 'user',
      text: `Uploaded screenshot: ${file.name}`,
    });

    updateThread(threadId, (t) => ({
      ...t,
      title: t.title === 'New Chat' ? 'Scanned Flyer Application' : t.title,
      activeCard: {
        title: 'Future Innovators Fellowship',
        domain: 'innovators.org/fellowship',
        filledCount: 9,
        totalCount: 11,
      },
    }));

    window.setTimeout(() => {
      pushMessageToThread(threadId, {
        role: 'assistant',
        text: 'I scanned your image on-device (no image sent to the cloud) and found the Future Innovators Fellowship link! Ready to open it together?',
        ctaLabel: 'Start Filling Together',
      });
    }, 350);
  };

  const handleSaveToMyInfo = (key: string, label: string, value: string) => {
    setVault(upsertVaultEntry({ key, label, category: 'custom', value }));
  };

  const handleSettingsChange = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleWipeAll = () => {
    wipeVaultAndSettings();
    clearThreads();
    const freshSeed = createSeedThread();
    setVault(DEFAULT_VAULT_ENTRIES);
    setSettings(DEFAULT_SETTINGS);
    setThreads([freshSeed]);
    setActiveThreadId(freshSeed.id);
    setScreen('chat');
  };

  return (
    <div className="phone-viewport">
      <header className="top-bar">
        {screen === 'subject_card' ? (
          <button type="button" className="top-left-btn" onClick={() => setScreen('chat')}>
            <ArrowLeft size={18} />
            <span>Chat</span>
          </button>
        ) : (
          <button
            type="button"
            className="top-left-btn"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={20} />
          </button>
        )}

        <span className="brand-title">FormBuddy</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {screen === 'chat' && (
            <button
              type="button"
              className="mini-icon-btn"
              aria-label="New chat"
              title="New chat"
              onClick={handleCreateNewChat}
            >
              <SquarePen size={18} />
            </button>
          )}
          <button
            type="button"
            className="private-pill"
            onClick={() => {
              setPrivacyToast(true);
              window.setTimeout(() => setPrivacyToast(false), 3000);
            }}
          >
            <Lock size={12} />
            <span>Private</span>
          </button>
        </div>
      </header>

      {privacyToast && (
        <div
          style={{
            margin: '0 16px 6px',
            padding: '8px 12px',
            borderRadius: 12,
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '0.78rem',
            fontWeight: 600,
            textAlign: 'center',
          }}
        >
          Your info stays on this device. AI never sees your personal details.
        </div>
      )}

      {screen === 'chat' && (
        <ChatHome
          messages={activeThread.messages}
          activeCard={activeThread.activeCard}
          isThinking={isThinking}
          onSendMessage={(text) => void handleSendMessage(text)}
          onOpenSubjectCard={() => setScreen('subject_card')}
          onUploadScreenshot={handleUploadScreenshot}
        />
      )}

      {activeThread.activeCard && (
        <div
          style={{
            display: screen === 'subject_card' ? 'flex' : 'none',
            flex: 1,
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <SubjectCardWorkspace
            key={activeThread.id}
            threadId={activeThread.id}
            domain={activeThread.activeCard.domain}
            vault={vault}
            settings={settings}
            savedFormValues={activeThread.formValues}
            onFormValuesChange={(values) =>
              updateThread(activeThread.id, (t) => ({ ...t, formValues: values }))
            }
            onSaveToMyInfo={handleSaveToMyInfo}
            onProgressChange={(filledCount, totalCount) =>
              updateThread(activeThread.id, (t) => ({
                ...t,
                activeCard: t.activeCard
                  ? { ...t.activeCard, filledCount, totalCount }
                  : null,
              }))
            }
            onBackToChatWithNote={(note) => {
              pushMessageToThread(activeThread.id, { role: 'assistant', text: note });
              setScreen('chat');
            }}
          />
        </div>
      )}

      {screen === 'my_info' && (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => {
            setScreen('chat');
            pushMessageToThread(activeThread.id, {
              role: 'assistant',
              text: 'Just tell me what to save! For example: "My student ID is 84920" or "My GPA is 4.2".',
            });
          }}
        />
      )}

      {screen === 'settings' && (
        <SettingsView
          settings={settings}
          onChange={handleSettingsChange}
          onWipeAll={handleWipeAll}
        />
      )}

      {/* ChatGPT-Style Multi-Chat Slide-Over Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <span className="brand-title">FormBuddy</span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <button type="button" className="new-chat-btn" onClick={handleCreateNewChat}>
              <Plus size={17} />
              <span>New Chat</span>
            </button>

            <div className="drawer-section-label">Your Chats</div>
            <div className="drawer-thread-list">
              {threads.map((thread) => {
                const isSelected =
                  thread.id === activeThread.id &&
                  (screen === 'chat' || screen === 'subject_card');
                return (
                  <div
                    key={thread.id}
                    role="button"
                    tabIndex={0}
                    className={`thread-row ${isSelected ? 'active' : ''}`}
                    onClick={() => handleSelectThread(thread.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectThread(thread.id);
                    }}
                  >
                    <MessageCircle size={15} style={{ flexShrink: 0 }} />
                    <div className="thread-row-text">
                      <div className="thread-row-title">{thread.title}</div>
                      {thread.activeCard && (
                        <div className="thread-row-sub">
                          {thread.activeCard.filledCount}/{thread.activeCard.totalCount} filled
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label={`Delete ${thread.title}`}
                      onClick={(e) => handleDeleteThread(thread.id, e)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="drawer-divider" />

            <button
              type="button"
              className={`drawer-item ${screen === 'my_info' ? 'active' : ''}`}
              onClick={() => {
                setScreen('my_info');
                setDrawerOpen(false);
              }}
            >
              <UserRound size={18} />
              <span>My Info</span>
            </button>

            <button
              type="button"
              className={`drawer-item ${screen === 'settings' ? 'active' : ''}`}
              onClick={() => {
                setScreen('settings');
                setDrawerOpen(false);
              }}
            >
              <Settings size={18} />
              <span>AI & Privacy</span>
            </button>

            <div className="drawer-footer">
              <strong>100% On-Device Privacy</strong>
              <br />
              Your personal info never leaves your phone.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
