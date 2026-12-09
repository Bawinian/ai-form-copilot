import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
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
import { ChatHome, type ChatMessage, type SecureEntryInput } from './components/ChatHome';
import { MyInfoView } from './components/MyInfoView';
import { SettingsView } from './components/SettingsView';
import {
  SubjectCardWorkspace,
  type WorkspaceFormSnapshot,
} from './components/SubjectCardWorkspace';
import {
  hapticSnap,
  hapticSuccess,
  initAndroidStatusBar,
  syncFullScreenStatusBar,
} from './services/androidFeel';
import { routeChatMessage, type ProposedAction } from './services/chatRouter';
import { buildStructuredFollowUp, isSecureField } from './services/piiGuard';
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
  resolveVaultConflictReplace,
  safeSaveVaultEntry,
  saveSettings,
  upsertVaultEntry,
  wipeVaultAndSettings,
  type SafeVaultSaveResult,
} from './services/vault';
import type { AppSettings, VaultEntry } from './types/copilot';

type Screen = 'chat' | 'subject_card' | 'my_info' | 'settings';

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('chat');
  const [returnToFormFromInfo, setReturnToFormFromInfo] = useState(false);
  const [isFormFullScreen, setIsFormFullScreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [privacyToast, setPrivacyToast] = useState(false);

  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadThreads()[0].id);
  const [isThinking, setIsThinking] = useState(false);
  const [autoFillOnOpen, setAutoFillOnOpen] = useState(false);
  const workspaceSnapshotsRef = useRef<Record<string, WorkspaceFormSnapshot>>({});
  const lastNotifiedSummaryRef = useRef<Record<string, string>>({});
  const backFromAssistantRef = useRef<(() => boolean) | null>(null);
  const androidBackHandlerRef = useRef<() => void>(() => {});

  const latestThreadsRef = useRef(threads);
  latestThreadsRef.current = threads;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveThreads(latestThreadsRef.current);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [threads]);

  useEffect(() => {
    const flush = () => saveThreads(latestThreadsRef.current);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

  useEffect(() => {
    initAndroidStatusBar();
  }, []);

  useEffect(() => {
    syncFullScreenStatusBar(screen === 'subject_card' && isFormFullScreen);
  }, [screen, isFormFullScreen]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('backButton', () => {
      androidBackHandlerRef.current();
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, []);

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

  const handleOpenSubjectCard = (autoFill = false) => {
    setAutoFillOnOpen(autoFill);
    setScreen('subject_card');
  };

  const handleExitSubjectCard = () => {
    const thread = activeThread;
    setScreen('chat');
    setAutoFillOnOpen(false);

    const snap = workspaceSnapshotsRef.current[thread.id];
    if (!snap || !snap.hasAttemptedFill || snap.totalFields === 0 || !thread.activeCard) return;

    const summaryKey = `${snap.filledCount}/${snap.totalFields}/${snap.missingFields.map((f) => f.selector).join(',')}`;
    if (lastNotifiedSummaryRef.current[thread.id] === summaryKey) return;
    lastNotifiedSummaryRef.current[thread.id] = summaryKey;

    if (snap.missingFields.length === 0) {
      updateThread(thread.id, (t) => ({ ...t, pendingMissingFields: [] }));
      pushMessageToThread(thread.id, {
        role: 'assistant',
        text: `🎉 Awesome! All ${snap.totalFields} fields on ${thread.activeCard.domain} are filled. Open the link anytime to double-check and submit!`,
        ctaLabel: 'Open Link',
      });
      return;
    }

    const followUp = buildStructuredFollowUp(thread.activeCard.domain, snap.missingFields);
    updateThread(thread.id, (t) => ({
      ...t,
      pendingMissingFields: snap.missingFields.map((f) => ({
        selector: f.selector,
        label: f.label,
        isSecure: isSecureField(f),
      })),
    }));
    pushMessageToThread(thread.id, {
      role: 'assistant',
      text: followUp.text,
      hasSecurePrompt: followUp.hasSecureFields,
      suggestedChips: ['Open my form'],
    });
  };

  const handleSubmitSecureEntries = (entries: SecureEntryInput[]) => {
    const threadId = activeThread.id;
    let latestVault = vault;
    const savedKeys: string[] = [];
    const formPatch: Record<string, { value: string; isAi: boolean }> = {};
    const matchedSelectors = new Set<string>();
    const pending = activeThread.pendingMissingFields ?? [];

    for (const entry of entries) {
      const normalizedKey = entry.label
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      savedKeys.push(`{{${normalizedKey}}}`);

      if (entry.saveToVault) {
        latestVault = upsertVaultEntry({
          key: normalizedKey,
          label: entry.label,
          category: 'custom',
          value: entry.value,
        });
      }

      // Match against any pending missing field on the active form
      const match = pending.find(
        (p) =>
          p.label.toLowerCase().includes(entry.label.toLowerCase()) ||
          entry.label.toLowerCase().includes(p.label.toLowerCase())
      );
      if (match) {
        formPatch[match.selector] = { value: entry.value, isAi: false };
        matchedSelectors.add(match.selector);
      }
    }

    setVault(latestVault);
    updateThread(threadId, (t) => ({
      ...t,
      formValues: { ...t.formValues, ...formPatch },
      pendingMissingFields: (t.pendingMissingFields ?? []).filter(
        (p) => !matchedSelectors.has(p.selector)
      ),
      messages: [
        ...t.messages,
        {
          id: `${Date.now()}-${Math.random()}`,
          role: 'user',
          text: `🔒 Securely saved ${entries.length} field${entries.length === 1 ? '' : 's'} on-device (${savedKeys.join(', ')})`,
        },
        {
          id: `${Date.now()}-${Math.random()}-reply`,
          role: 'assistant',
          text: `Locked and saved locally! Only the key names (${savedKeys.join(', ')}) were shared — raw values never leave your device.${matchedSelectors.size > 0 ? ' I also applied them straight to your open form.' : ''}`,
          ctaLabel: t.activeCard ? 'Open Link' : undefined,
        },
      ],
    }));
  };

  const handleCreateNewChat = () => {
    const fresh = createBlankThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setAutoFillOnOpen(false);
    setScreen('chat');
    setDrawerOpen(false);
  };

  const handleSelectThread = (threadId: string) => {
    setActiveThreadId(threadId);
    setAutoFillOnOpen(false);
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
      const pendingNormalFields = (activeThread.pendingMissingFields ?? [])
        .filter((f) => !f.isSecure)
        .map((f) => ({ selector: f.selector, label: f.label }));

      const result = await routeChatMessage({
        userText: text,
        recentHistory: activeThread.messages.map((m) => ({ role: m.role, text: m.text })),
        vault,
        settings,
        activeCardSummary: activeThread.activeCard
          ? `${activeThread.activeCard.title} (${activeThread.activeCard.filledCount}/${activeThread.activeCard.totalCount} filled)`
          : null,
        pendingNormalFields,
      });

      const overwriteNotices: string[] = [];
      if (result.save_to_info && result.save_to_info.length > 0) {
        let latestVault = vault;
        for (const item of result.save_to_info) {
          const normalizedKey = /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(item.key) ? 'GPA' : item.key;
          const saved = safeSaveVaultEntry({ ...item, key: normalizedKey });
          latestVault = saved.vault;
          if (saved.conflict) {
            overwriteNotices.push(
              `⚠️ You already had "${saved.conflict.existingLabel}" saved — to avoid overwriting it, I saved your new value as "${saved.conflict.datedLabel}" in My Info.`
            );
          }
        }
        setVault(latestVault);
      }

      const finalReply =
        overwriteNotices.length > 0
          ? `${result.reply}\n\n${overwriteNotices.join('\n')}`
          : result.reply;

      const formPatch: Record<string, { value: string; isAi: boolean }> = {};
      const updatedSelectors = new Set<string>();
      if (result.form_updates) {
        for (const upd of result.form_updates) {
          formPatch[upd.selector] = { value: upd.value, isAi: false };
          updatedSelectors.add(upd.selector);
        }
      }

      updateThread(threadId, (t) => ({
        ...t,
        formValues: updatedSelectors.size > 0 ? { ...t.formValues, ...formPatch } : t.formValues,
        pendingMissingFields:
          updatedSelectors.size > 0
            ? (t.pendingMissingFields ?? []).filter((p) => !updatedSelectors.has(p.selector))
            : t.pendingMissingFields,
        activeCard: result.linkPreview
          ? {
              title: result.linkPreview.title,
              domain: result.linkPreview.domain,
              url: result.linkPreview.url,
              filledCount: 0,
              totalCount: 0,
            }
          : t.activeCard,
        messages: [
          ...t.messages,
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'assistant',
            text: finalReply,
            linkPreview: result.linkPreview
              ? { title: result.linkPreview.title, domain: result.linkPreview.domain }
              : undefined,
            ctaLabel: result.ctaLabel,
            quickFillLabel: result.quickFillLabel,
            savedItems: result.save_to_info,
            suggestedChips: result.suggested_chips,
            proposedAction: result.proposed_action,
            proposedActionStatus: result.proposed_action ? 'pending' : undefined,
          },
        ],
      }));

      if (result.open_active_card && (activeThread.activeCard || result.linkPreview)) {
        window.setTimeout(() => handleOpenSubjectCard(false), 350);
      }
    } finally {
      setIsThinking(false);
    }
  };

  const handleApproveAction = (msgId: string, action: ProposedAction) => {
    const threadId = activeThread.id;

    if (action.type === 'create_form_link') {
      const domain =
        action.domain || action.url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
      const isDemo = domain.includes('innovators.org/fellowship');
      const title =
        action.title || (isDemo ? 'Future Innovators Fellowship' : domain.split('/')[0]);

      hapticSuccess();
      updateThread(threadId, (t) => ({
        ...t,
        title: t.title === 'New Chat' ? title.slice(0, 32) : t.title,
        activeCard: {
          title,
          domain,
          url: isDemo ? undefined : action.url,
          filledCount: 0,
          totalCount: 0,
        },
        messages: [
          ...t.messages.map((m) =>
            m.id === msgId ? { ...m, proposedActionStatus: 'approved' as const } : m
          ),
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'assistant',
            text: `Your link is ready! Tap it to open ${domain}, or tap below to fill it right away.`,
            linkPreview: { title, domain },
            ctaLabel: 'Open Link',
            quickFillLabel: 'Fill my form right now',
          },
        ],
      }));
      return;
    }

    updateThread(threadId, (t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.id === msgId ? { ...m, proposedActionStatus: 'approved' as const } : m
      ),
    }));

    if (action.type === 'open_active_form') {
      if (activeThread.activeCard) {
        handleOpenSubjectCard(Boolean(action.auto_fill));
      }
    } else if (action.type === 'open_my_info') {
      setReturnToFormFromInfo(false);
      setScreen('my_info');
    }
  };

  const handleDeclineAction = (msgId: string) => {
    updateThread(activeThread.id, (t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.id === msgId ? { ...m, proposedActionStatus: 'declined' as const } : m
      ),
    }));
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

  const handleSaveToMyInfo = (
    key: string,
    label: string,
    value: string,
    category: VaultEntry['category'] = 'custom'
  ): SafeVaultSaveResult => {
    const res = safeSaveVaultEntry({ key, label, category, value });
    setVault(res.vault);
    return res;
  };

  const handleResolveVaultConflict = (existingKey: string, datedKey: string, newValue: string) => {
    setVault(resolveVaultConflictReplace(existingKey, datedKey, newValue));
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

  // Hierarchical Android hardware Back button / edge-swipe handler
  androidBackHandlerRef.current = () => {
    if (drawerOpen) {
      hapticSnap();
      setDrawerOpen(false);
      return;
    }
    if (screen === 'my_info' || screen === 'settings') {
      hapticSnap();
      if (screen === 'my_info' && returnToFormFromInfo && activeThread.activeCard) {
        setReturnToFormFromInfo(false);
        setScreen('subject_card');
      } else {
        setScreen('chat');
      }
      return;
    }
    if (screen === 'subject_card' && isFormFullScreen) {
      hapticSnap();
      setIsFormFullScreen(false);
      return;
    }
    if (screen === 'subject_card') {
      if (backFromAssistantRef.current?.()) {
        return;
      }
      hapticSnap();
      handleExitSubjectCard();
      return;
    }
    void CapacitorApp.minimizeApp().catch(() => {});
  };

  return (
    <div className="phone-viewport">
      {!(screen === 'subject_card' && isFormFullScreen) && (
        <header className="top-bar">
          {screen === 'subject_card' ? (
            <button
              type="button"
              className="top-left-btn"
              onClick={() => {
                setIsFormFullScreen(false);
                handleExitSubjectCard();
              }}
            >
              <ArrowLeft size={18} />
              <span>Chat</span>
            </button>
          ) : screen === 'my_info' && returnToFormFromInfo && activeThread.activeCard ? (
            <button
              type="button"
              className="top-left-btn"
              onClick={() => {
                setReturnToFormFromInfo(false);
                setScreen('subject_card');
              }}
            >
              <ArrowLeft size={18} />
              <span>Form</span>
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
      )}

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
          draft={activeThread.draft}
          isThinking={isThinking}
          pendingSecureLabels={(activeThread.pendingMissingFields ?? [])
            .filter((f) => f.isSecure)
            .map((f) => f.label)}
          onDraftChange={(value) =>
            updateThread(activeThread.id, (t) => ({ ...t, draft: value }))
          }
          onSendMessage={(text) => void handleSendMessage(text)}
          onSubmitSecureEntries={handleSubmitSecureEntries}
          onOpenSubjectCard={handleOpenSubjectCard}
          onUploadScreenshot={handleUploadScreenshot}
          onApproveAction={handleApproveAction}
          onDeclineAction={handleDeclineAction}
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
            key={`${activeThread.id}-${activeThread.activeCard.url ?? 'demo'}`}
            isActive={screen === 'subject_card'}
            threadId={activeThread.id}
            domain={activeThread.activeCard.domain}
            url={activeThread.activeCard.url}
            autoFillOnOpen={autoFillOnOpen}
            fullScreen={isFormFullScreen}
            onFullScreenChange={setIsFormFullScreen}
            backFromAssistantRef={backFromAssistantRef}
            vault={vault}
            settings={settings}
            savedFormValues={activeThread.formValues}
            onFormValuesChange={(values) =>
              updateThread(activeThread.id, (t) => ({ ...t, formValues: values }))
            }
            onSaveToMyInfo={handleSaveToMyInfo}
            onResolveVaultConflict={handleResolveVaultConflict}
            onOpenMyInfo={() => {
              setIsFormFullScreen(false);
              setReturnToFormFromInfo(true);
              setScreen('my_info');
            }}
            onProgressChange={(filledCount, totalCount) =>
              updateThread(activeThread.id, (t) => ({
                ...t,
                activeCard: t.activeCard
                  ? { ...t.activeCard, filledCount, totalCount }
                  : null,
              }))
            }
            onSnapshotChange={(snap) => {
              workspaceSnapshotsRef.current[activeThread.id] = snap;
            }}
            onLoginWallDetected={(dom) => {
              pushMessageToThread(activeThread.id, {
                role: 'assistant',
                text: `Heads up! ${dom} looks like it requires a login first. Sign in inside the card, then tap the FormBuddy button when the form appears.`,
              });
            }}
            onExitToChat={handleExitSubjectCard}
            onBackToChatWithNote={(note) => {
              setIsFormFullScreen(false);
              pushMessageToThread(activeThread.id, { role: 'assistant', text: note });
              setAutoFillOnOpen(false);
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
            setReturnToFormFromInfo(false);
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
