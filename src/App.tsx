import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  ArrowLeft,
  FileText,
  GraduationCap,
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
import { CopyPackWorkspace } from './components/CopyPackWorkspace';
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
import { routeChatMessage } from './services/chatRouter';
import { buildStructuredFollowUp, isSecureField } from './services/piiGuard';
import {
  clearThreads,
  createBlankThread,
  createPracticeThread,
  loadThreads,
  saveThreads,
  type ChatThread,
} from './services/threads';
import {
  bulkUpsertVaultEntries,
  DEFAULT_SETTINGS,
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
import type { AppSettings, PracticeFormId, VaultEntry } from './types/copilot';

type Screen = 'chat' | 'subject_card' | 'copy_pack' | 'my_info' | 'settings';

function getInitialDemoParam(): PracticeFormId | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const demo = (params.get('demo') || '').toLowerCase();
  if (demo === 'scholarship' || demo === 'fellowship') return 'scholarship';
  if (demo === 'internship' || demo === 'job') return 'internship';
  return null;
}

export const App: React.FC = () => {
  const initialDemoRef = useRef<PracticeFormId | null>(getInitialDemoParam());

  const [initialState] = useState<{
    threads: ChatThread[];
    activeId: string;
    initialScreen: Screen;
  }>(() => {
    const loaded = loadThreads();
    if (initialDemoRef.current) {
      const demoThread = createPracticeThread(initialDemoRef.current);
      return {
        threads: [demoThread, ...loaded.filter((t) => t.messages.length > 0)],
        activeId: demoThread.id,
        initialScreen: 'subject_card',
      };
    }
    return {
      threads: loaded,
      activeId: loaded[0].id,
      initialScreen: 'chat',
    };
  });

  const [screen, setScreen] = useState<Screen>(initialState.initialScreen);
  const [returnToFormFromInfo, setReturnToFormFromInfo] = useState(false);
  const [isFormFullScreen, setIsFormFullScreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [privacyToast, setPrivacyToast] = useState(false);

  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [threads, setThreads] = useState<ChatThread[]>(initialState.threads);
  const [activeThreadId, setActiveThreadId] = useState<string>(initialState.activeId);
  const [isThinking, setIsThinking] = useState(false);
  const [autoFillOnOpen, setAutoFillOnOpen] = useState(false);
  const [subjectInitialPane, setSubjectInitialPane] = useState<'form' | 'assistant'>('form');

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

  const handleOpenSubjectCard = (autoFill = false, initialPane: 'form' | 'assistant' = 'form') => {
    setAutoFillOnOpen(autoFill);
    setSubjectInitialPane(initialPane);
    setScreen('subject_card');
  };

  const handleStartPracticeForm = (kind: PracticeFormId, autoFill = false) => {
    hapticSuccess();
    const fresh = createPracticeThread(kind);
    setThreads((prev) => [fresh, ...prev.filter((t) => t.messages.length > 0 || t.activeCard)]);
    setActiveThreadId(fresh.id);
    setAutoFillOnOpen(autoFill);
    setSubjectInitialPane('form');
    setDrawerOpen(false);
    setScreen('subject_card');
  };

  const handleSwitchPracticeKind = (nextKind: PracticeFormId) => {
    const isScholarship = nextKind === 'scholarship';
    const title = isScholarship
      ? 'Meridian STEM & Leadership Scholarship (Practice)'
      : 'BrightPath Summer Internship (Practice)';
    const domain = isScholarship
      ? 'meridianscholars.org/apply'
      : 'careers.brightpath.io/internships';
    updateThread(activeThread.id, (t) => ({
      ...t,
      title: isScholarship ? 'Meridian Scholarship (Practice)' : 'BrightPath Internship (Practice)',
      formValues: {},
      fieldChats: {},
      activeCard: {
        title,
        domain,
        practiceFormId: nextKind,
        isPractice: true,
        filledCount: 0,
        totalCount: 0,
      },
    }));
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
        text: `🎉 Awesome! All ${snap.totalFields} boxes on ${thread.activeCard.domain} are filled. Open the form anytime to double-check and submit!`,
        ctaLabel: 'Open Form',
      });
      return;
    }

    const followUp = buildStructuredFollowUp(
      thread.activeCard.domain,
      snap.missingFields,
      snap.allFields
    );
    const numMap = new Map(snap.allFields.map((f, i) => [f.selector, i + 1]));
    updateThread(thread.id, (t) => ({
      ...t,
      pendingMissingFields: snap.missingFields
        .filter((f) => !f.isFileUpload)
        .map((f) => ({
          selector: f.selector,
          fieldNumber: numMap.get(f.selector),
          label: f.label,
          isSecure: isSecureField(f),
        })),
    }));
    pushMessageToThread(thread.id, {
      role: 'assistant',
      text: followUp.text,
      hasSecurePrompt: followUp.hasSecureFields,
      suggestedChips: ['Open my form', 'Do just 1 question'],
    });
  };

  const handleSubmitSecureEntries = (entries: SecureEntryInput[]) => {
    const threadId = activeThread.id;
    let latestVault = vault;
    const savedLabels: string[] = [];
    const formPatch: Record<string, { value: string; isAi: boolean }> = {};
    const matchedSelectors = new Set<string>();
    const pending = activeThread.pendingMissingFields ?? [];

    for (const entry of entries) {
      const normalizedKey = entry.label
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      savedLabels.push(entry.label.trim());

      if (entry.saveToVault) {
        latestVault = upsertVaultEntry({
          key: normalizedKey,
          label: entry.label,
          category: 'custom',
          value: entry.value,
        });
      }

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
          text: `🔒 Saved privately on-device: ${savedLabels.join(', ')}`,
        },
        {
          id: `${Date.now()}-${Math.random()}-reply`,
          role: 'assistant',
          text: `Locked and stored privately on your device!${matchedSelectors.size > 0 ? ' I also applied them straight to your open form.' : ''}`,
          ctaLabel: t.activeCard ? 'Open Form' : undefined,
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
          ? urlMatch[0].replace(/^https?:\/\/(www\.)?/i, '').slice(0, 32)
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
                title: 'Application Form',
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
        .map((f) => ({ selector: f.selector, fieldNumber: f.fieldNumber, label: f.label }));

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

      if (result.open_practice_form) {
        handleStartPracticeForm(result.open_practice_form, false);
        return;
      }

      const overwriteNotices: string[] = [];
      if (result.save_to_info && result.save_to_info.length > 0) {
        let latestVault = vault;
        for (const item of result.save_to_info) {
          const normalizedKey = /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(item.key) ? 'GPA' : item.key;
          const saved = safeSaveVaultEntry({ ...item, key: normalizedKey });
          latestVault = saved.vault;
          if (saved.conflict) {
            overwriteNotices.push(
              `⚠️ You already had "${saved.conflict.existingLabel}" saved — to avoid overwriting it, I kept both and saved your new value as "${saved.conflict.datedLabel}" in My Info.`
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
              practiceFormId: result.linkPreview.practiceFormId,
              isPractice: result.linkPreview.isPractice,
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
            hasSecurePrompt: result.open_secure_mode,
          },
        ],
      }));

      if (result.open_my_info) {
        window.setTimeout(() => {
          setReturnToFormFromInfo(false);
          setScreen('my_info');
        }, 280);
      } else if (result.open_active_card && (activeThread.activeCard || result.linkPreview)) {
        window.setTimeout(
          () =>
            handleOpenSubjectCard(
              Boolean(result.auto_fill_on_open),
              result.open_active_card_pane ?? 'form'
            ),
          280
        );
      }
    } finally {
      setIsThinking(false);
    }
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

  // Fixed: Truly erases all local data to a clean empty profile + fresh welcome chat!
  const handleWipeAll = () => {
    wipeVaultAndSettings();
    clearThreads();
    const freshBlank = createBlankThread();
    setVault([]);
    setSettings(DEFAULT_SETTINGS);
    setThreads([freshBlank]);
    setActiveThreadId(freshBlank.id);
    setScreen('chat');
  };

  androidBackHandlerRef.current = () => {
    if (drawerOpen) {
      hapticSnap();
      setDrawerOpen(false);
      return;
    }
    if (screen === 'my_info' || screen === 'settings' || screen === 'copy_pack') {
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
      if (backFromAssistantRef.current?.()) return;
      hapticSnap();
      handleExitSubjectCard();
      return;
    }
    void CapacitorApp.minimizeApp().catch(() => {});
  };

  return (
    <div className={`phone-viewport ${screen === 'subject_card' ? 'workspace-wide' : 'content-wide'}`}>
      {!(screen === 'subject_card' && isFormFullScreen) && (
        <header className="top-bar">
          {screen === 'subject_card' ? (
            <button
              type="button"
              className="top-left-btn mobile-only-back"
              onClick={() => {
                setIsFormFullScreen(false);
                handleExitSubjectCard();
              }}
            >
              <ArrowLeft size={18} />
              <span>Home</span>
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
          ) : screen === 'copy_pack' ? (
            <button
              type="button"
              className="top-left-btn mobile-only-back"
              onClick={() => setScreen('chat')}
            >
              <ArrowLeft size={18} />
              <span>Home</span>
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

          <div className="top-center-brand">
            <span className="brand-title">FormBuddy</span>
            <nav className="desktop-top-nav" aria-label="Primary">
              <button
                type="button"
                className={`desktop-nav-pill ${screen === 'chat' ? 'active' : ''}`}
                onClick={() => setScreen('chat')}
              >
                Home
              </button>
              <button
                type="button"
                className={`desktop-nav-pill ${screen === 'subject_card' ? 'active' : ''}`}
                onClick={() =>
                  activeThread.activeCard
                    ? handleOpenSubjectCard(false, 'form')
                    : handleStartPracticeForm('scholarship', false)
                }
              >
                Practice Form
              </button>
              <button
                type="button"
                className={`desktop-nav-pill ${screen === 'copy_pack' ? 'active' : ''}`}
                onClick={() => setScreen('copy_pack')}
              >
                Q&amp;A Copy-Pack
              </button>
              <button
                type="button"
                className={`desktop-nav-pill ${screen === 'my_info' ? 'active' : ''}`}
                onClick={() => {
                  setReturnToFormFromInfo(false);
                  setScreen('my_info');
                }}
              >
                My Info ({vault.length})
              </button>
              <button
                type="button"
                className={`desktop-nav-pill ${screen === 'settings' ? 'active' : ''}`}
                onClick={() => setScreen('settings')}
              >
                Chrome &amp; Privacy
              </button>
            </nav>
          </div>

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
                window.setTimeout(() => setPrivacyToast(false), 3200);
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
          100% On-Device Privacy: Your contact info stays on this device, and FormBuddy never submits without you.
        </div>
      )}

      {screen === 'chat' && (
        <ChatHome
          messages={activeThread.messages}
          activeCard={activeThread.activeCard}
          draft={activeThread.draft}
          isThinking={isThinking}
          vaultCount={vault.length}
          pendingSecureLabels={(activeThread.pendingMissingFields ?? [])
            .filter((f) => f.isSecure)
            .map((f) => f.label)}
          onDraftChange={(value) =>
            updateThread(activeThread.id, (t) => ({ ...t, draft: value }))
          }
          onSendMessage={(text) => void handleSendMessage(text)}
          onSubmitSecureEntries={handleSubmitSecureEntries}
          onQuickSaveBasics={(entries) => setVault(bulkUpsertVaultEntries(entries))}
          onOpenSubjectCard={handleOpenSubjectCard}
          onStartPracticeForm={handleStartPracticeForm}
          onOpenCopyPack={() => setScreen('copy_pack')}
          onOpenSettings={() => setScreen('settings')}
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
            key={`${activeThread.id}-${activeThread.activeCard.url ?? activeThread.activeCard.practiceFormId ?? 'demo'}`}
            isActive={screen === 'subject_card'}
            threadId={activeThread.id}
            domain={activeThread.activeCard.domain}
            url={activeThread.activeCard.url}
            practiceFormId={activeThread.activeCard.practiceFormId}
            isPractice={Boolean(activeThread.activeCard.isPractice || !activeThread.activeCard.url)}
            initialPane={subjectInitialPane}
            autoFillOnOpen={autoFillOnOpen}
            fullScreen={isFormFullScreen}
            onFullScreenChange={setIsFormFullScreen}
            onSwitchPracticeKind={
              !activeThread.activeCard.url ? handleSwitchPracticeKind : undefined
            }
            backFromAssistantRef={backFromAssistantRef}
            vault={vault}
            settings={settings}
            savedFormValues={activeThread.formValues}
            persistedFieldChats={activeThread.fieldChats ?? {}}
            onFormValuesChange={(values) =>
              updateThread(activeThread.id, (t) => ({ ...t, formValues: values }))
            }
            onFieldChatsChange={(chats) =>
              updateThread(activeThread.id, (t) => ({ ...t, fieldChats: chats }))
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
                text: `Heads up! ${dom} requires a login first. Open it in Chrome with the FormBuddy Side Panel extension so you stay signed in seamlessly.`,
              });
            }}
            onBackToChatWithNote={(note) => {
              setIsFormFullScreen(false);
              pushMessageToThread(activeThread.id, { role: 'assistant', text: note });
              setAutoFillOnOpen(false);
              setScreen('chat');
            }}
          />
        </div>
      )}

      {screen === 'copy_pack' && (
        <CopyPackWorkspace vault={vault} settings={settings} />
      )}

      {screen === 'my_info' && (
        <MyInfoView
          entries={vault}
          onUpsert={(entry) => setVault(upsertVaultEntry(entry))}
          onBulkUpsert={(entries) => setVault(bulkUpsertVaultEntries(entries))}
          onDelete={(key) => setVault(deleteVaultEntry(key))}
          onAddByChatting={() => {
            setReturnToFormFromInfo(false);
            setScreen('chat');
            pushMessageToThread(activeThread.id, {
              role: 'assistant',
              text: 'Just tell me what to remember! For example: "My university is UT Austin and my GPA is 3.9".',
            });
          }}
        />
      )}

      {screen === 'settings' && (
        <SettingsView
          settings={settings}
          vault={vault}
          onChange={handleSettingsChange}
          onImportVault={(merged) => setVault(merged)}
          onWipeAll={handleWipeAll}
        />
      )}

      {/* Slide-Over Navigation Drawer */}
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
              <span>New Application</span>
            </button>

            <button
              type="button"
              className="drawer-item"
              onClick={() => handleStartPracticeForm('scholarship', false)}
            >
              <GraduationCap size={18} color="#4f46e5" />
              <span>Try Practice Scholarship</span>
            </button>

            <button
              type="button"
              className={`drawer-item ${screen === 'copy_pack' ? 'active' : ''}`}
              onClick={() => {
                setScreen('copy_pack');
                setDrawerOpen(false);
              }}
            >
              <FileText size={18} />
              <span>Q&amp;A Copy-Pack</span>
            </button>

            <div className="drawer-section-label">Your Applications</div>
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
                      {thread.activeCard && thread.activeCard.totalCount > 0 && (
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
                setReturnToFormFromInfo(false);
                setScreen('my_info');
                setDrawerOpen(false);
              }}
            >
              <UserRound size={18} />
              <span>My Info ({vault.length})</span>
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
              <span>Chrome &amp; Privacy</span>
            </button>

            <div className="drawer-footer">
              <strong>100% On-Device Privacy</strong>
              <br />
              Your personal info never leaves your device without your permission.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
