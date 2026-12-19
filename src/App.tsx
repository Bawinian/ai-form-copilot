import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Lock,
  Menu,
  MessageCircle,
  Plus,
  Settings,
  Sparkles,
  SquarePen,
  Timer,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { ChatHome } from './components/ChatHome';
import { MemoryToast, type MemoryToastData } from './components/MemoryToast';
import { MyInfoView } from './components/MyInfoView';
import { PipTutorialOverlay } from './components/PipTutorialOverlay';
import { SettingsView } from './components/SettingsView';
import { SpotlightTutorial, type SpotlightStep } from './components/SpotlightTutorial';
import {
  SubjectCardWorkspace,
  type WorkspaceFormSnapshot,
} from './components/SubjectCardWorkspace';
import { useChatController } from './hooks/useChatController';
import {
  hapticSnap,
  hapticSuccess,
  initAndroidStatusBar,
  syncFullScreenStatusBar,
} from './services/androidFeel';
import { buildStructuredFollowUp, isSecureField } from './services/piiGuard';
import {
  clearThreads,
  createBlankThread,
  getThreadCardsSorted,
  updateActiveCardFormValues,
  updateActiveCardProgress,
} from './services/threads';
import {
  createProfile,
  DEFAULT_PROFILE_ID,
  DEFAULT_SETTINGS,
  DEFAULT_VAULT_ENTRIES,
  deleteProfile,
  deleteVaultEntry,
  getActiveProfileId,
  hasCompletedSpotlightTutorial,
  hasUserCustomizedVault,
  loadProfiles,
  loadSettings,
  loadVault,
  markSpotlightTutorialDone,
  resolveVaultConflictReplace,
  safeSaveVaultEntry,
  saveSettings,
  setActiveProfileId,
  upsertVaultEntry,
  wipeVaultAndSettings,
  type SafeVaultSaveResult,
  type VaultProfile,
} from './services/vault';
import type { AppSettings, VaultEntry } from './types/copilot';

type Screen = 'chat' | 'subject_card' | 'my_info' | 'settings';

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('chat');
  const [returnToFormFromInfo, setReturnToFormFromInfo] = useState(false);
  const [isFormFullScreen, setIsFormFullScreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [privacyToast, setPrivacyToast] = useState(false);

  const [profiles, setProfiles] = useState<VaultProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileIdState] = useState<string>(() => getActiveProfileId());
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [spotlightActive, setSpotlightActive] = useState<boolean>(
    () => !hasCompletedSpotlightTutorial()
  );
  const [spotlightStep, setSpotlightStep] = useState<number>(0);
  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ??
    profiles[0] ?? { id: DEFAULT_PROFILE_ID, name: 'Demo', createdAt: 0 };

  // Auto-advance spotlight when the user opens the real profile dropdown on Step 0
  useEffect(() => {
    if (spotlightActive && spotlightStep === 0 && profileMenuOpen) {
      setSpotlightStep(1);
    }
  }, [spotlightActive, spotlightStep, profileMenuOpen]);

  const finishSpotlight = () => {
    markSpotlightTutorialDone();
    setSpotlightActive(false);
    setSpotlightStep(0);
  };

  const spotlightSteps: SpotlightStep[] = [
    {
      id: 'profile-pill',
      targetSelector: '.profile-pill-btn',
      title: 'Choose your profile first',
      body: 'You start in Demo mode (sample details). Tap Demo above to test right away or create your own profile.',
      ctaLabel: 'Open profiles →',
      shape: 'pill',
      onCtaClick: () => {
        setProfileMenuOpen(true);
        setSpotlightStep(1);
      },
    },
    {
      id: 'profile-dropdown',
      targetSelector: '.profile-dropdown',
      title: 'Stay in Demo or add yours',
      body: 'Pick Demo to test with sample data, or type your name below and tap + to create your personal profile.',
      ctaLabel: 'Keep Demo →',
      shape: 'rect',
      padding: 6,
      onCtaClick: () => {
        setProfileMenuOpen(false);
        setSpotlightStep(2);
      },
    },
    {
      id: 'composer-bar',
      targetSelector: '.composer-bar',
      title: 'Paste any link or tell Owl about you',
      body: 'Paste a scholarship/job link, drop a screenshot, or chat your details naturally — RapidFill never submits without you.',
      ctaLabel: 'Start using RapidFill →',
      shape: 'rect',
    },
  ];

  const handleSelectProfile = (profileId: string) => {
    const validId = setActiveProfileId(profileId);
    setActiveProfileIdState(validId);
    setVault(loadVault(validId));
    setProfileMenuOpen(false);
    if (spotlightActive && spotlightStep <= 1) {
      setSpotlightStep(2);
    }
    hapticSnap();
  };

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    const { profiles: nextProfiles, created } = createProfile(newProfileName);
    setProfiles(nextProfiles);
    setActiveProfileIdState(created.id);
    setVault(loadVault(created.id));
    setNewProfileName('');
    setProfileMenuOpen(false);
    if (spotlightActive && spotlightStep <= 1) {
      setSpotlightStep(2);
    }
    hapticSuccess();
  };

  const handleDeleteProfile = (profileId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const { profiles: nextProfiles, activeId } = deleteProfile(profileId);
    setProfiles(nextProfiles);
    setActiveProfileIdState(activeId);
    setVault(loadVault(activeId));
    hapticSnap();
  };

  const [autoFillOnOpen, setAutoFillOnOpen] = useState(false);
  const [memoryToast, setMemoryToast] = useState<MemoryToastData | null>(null);
  const [appViewportHeight, setAppViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    const syncVv = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const shrunk = window.innerHeight - vv.height > 120;
      setAppViewportHeight(shrunk ? Math.round(vv.height) : null);
    };
    syncVv();
    window.visualViewport?.addEventListener('resize', syncVv);
    window.addEventListener('resize', syncVv);
    return () => {
      window.visualViewport?.removeEventListener('resize', syncVv);
      window.removeEventListener('resize', syncVv);
    };
  }, []);

  const pushMemoryToast = (
    kind: MemoryToastData['kind'],
    message: string,
    undoEntry?: VaultEntry
  ) => {
    setMemoryToast({ id: Date.now(), kind, message, undoEntry });
  };

  const chat = useChatController({
    vault,
    setVault,
    settings,
    activeProfileName: activeProfile.name,
    pushMemoryToast,
    onOpenFormCard: (_card, autoFill) => {
      setAutoFillOnOpen(autoFill);
      setScreen('subject_card');
    },
    onOpenMyInfo: () => {
      setReturnToFormFromInfo(false);
      setScreen('my_info');
    },
    onBeforePrepSprint: () => {
      setDrawerOpen(false);
      setScreen('chat');
    },
  });

  const {
    threads,
    setThreads,
    setActiveThreadId,
    activeThread,
    isThinking,
    updateThread,
    pushMessageToThread,
    handleOpenSubjectCard,
    handleSendMessage,
    handleApproveAction,
    handleDeclineAction,
    handleConfirmInlineCard,
    handleFillHereInChat,
    handleDismissInlineCard,
    handleSubmitSecureEntries,
    handleSubmitStructuredEntries,
    handleStartPrepSprint,
    handleStartFillInChat,
    handlePiiIntercept,
    handlePiiAction,
    handleParseSecureText,
    handleUploadScreenshot,
  } = chat;

  const workspaceSnapshotsRef = useRef<Record<string, WorkspaceFormSnapshot>>({});
  const lastNotifiedSummaryRef = useRef<Record<string, string>>({});
  const loginWallNotifiedRef = useRef<Set<string>>(new Set());
  const backFromAssistantRef = useRef<(() => boolean) | null>(null);
  const androidBackHandlerRef = useRef<() => void>(() => {});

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

  const handleCreateNewChat = () => {
    chat.handleCreateNewChat();
    setAutoFillOnOpen(false);
    setScreen('chat');
    setDrawerOpen(false);
  };

  const handleSelectThread = (threadId: string) => {
    chat.handleSelectThread(threadId);
    setAutoFillOnOpen(false);
    setScreen('chat');
    setDrawerOpen(false);
  };

  const handleSaveToMyInfo = (
    key: string,
    label: string,
    value: string,
    category: VaultEntry['category'] = 'custom'
  ): SafeVaultSaveResult => {
    const res = safeSaveVaultEntry({ key, label, category, value });
    setVault(res.vault);
    pushMemoryToast('saved', `Saved "${label}" to My Info`);
    return res;
  };

  const handleDeleteFromVaultWithToast = (entry: VaultEntry) => {
    setVault(deleteVaultEntry(entry.key));
    pushMemoryToast('deleted', `Removed "${entry.label}" from My Info`, entry);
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
    const freshBlank = createBlankThread();
    setProfiles(loadProfiles());
    setActiveProfileIdState(DEFAULT_PROFILE_ID);
    setVault(DEFAULT_VAULT_ENTRIES);
    setSettings(DEFAULT_SETTINGS);
    setThreads([freshBlank]);
    setActiveThreadId(freshBlank.id);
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
    <div
      className={`phone-viewport ${screen === 'subject_card' && isFormFullScreen ? 'desktop-fullscreen' : ''}`}
      style={
        appViewportHeight
          ? { height: `${appViewportHeight}px`, maxHeight: `${appViewportHeight}px` }
          : undefined
      }
    >
      {screen !== 'subject_card' && (
        <header className="top-bar">
          {screen === 'my_info' && returnToFormFromInfo && activeThread.activeCard ? (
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

          <div className="top-bar-center">
            <span className="brand-title">RapidFill</span>
            <div className="profile-switcher-wrap">
              <button
                type="button"
                className="profile-pill-btn"
                aria-label="Switch profile"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                <UserRound size={12} />
                <span>{activeProfile.name}</span>
                <ChevronDown size={12} />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="profile-backdrop"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="profile-dropdown" role="menu">
                    <div className="profile-dropdown-head">Active Profile</div>
                    {profiles.map((p) => {
                      const isCurrent = p.id === activeProfile.id;
                      return (
                        <div
                          key={p.id}
                          role="menuitem"
                          tabIndex={0}
                          className={`profile-option-row ${isCurrent ? 'active' : ''}`}
                          onClick={() => handleSelectProfile(p.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') handleSelectProfile(p.id);
                          }}
                        >
                          <span className="profile-option-name">{p.name}</span>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            {isCurrent && <Check size={13} color="#4f46e5" />}
                            {p.id !== DEFAULT_PROFILE_ID && (
                              <button
                                type="button"
                                className="profile-del-btn"
                                aria-label={`Delete profile ${p.name}`}
                                onClick={(e) => handleDeleteProfile(p.id, e)}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <form className="profile-create-form" onSubmit={handleCreateProfile}>
                      <input
                        type="text"
                        placeholder="New profile (e.g. Work)"
                        value={newProfileName}
                        onChange={(e) => setNewProfileName(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="profile-create-btn"
                        disabled={!newProfileName.trim()}
                        aria-label="Create profile"
                      >
                        <Plus size={13} />
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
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
          activeCards={getThreadCardsSorted(activeThread)}
          draft={activeThread.draft}
          isThinking={isThinking}
          pendingSecureLabels={(activeThread.pendingMissingFields ?? [])
            .filter((f) => f.isSecure)
            .map((f) => f.label)}
          pendingNormalFields={(activeThread.pendingMissingFields ?? [])
            .filter((f) => !f.isSecure)
            .map((f) => ({ selector: f.selector, label: f.label }))}
          onDraftChange={(value) =>
            updateThread(activeThread.id, (t) => ({ ...t, draft: value }))
          }
          onSendMessage={(text) => void handleSendMessage(text)}
          onSubmitSecureEntries={handleSubmitSecureEntries}
          onSubmitStructuredEntries={handleSubmitStructuredEntries}
          onOpenSubjectCard={handleOpenSubjectCard}
          onUploadScreenshot={(file) => void handleUploadScreenshot(file)}
          onApproveAction={handleApproveAction}
          onDeclineAction={handleDeclineAction}
          onConfirmInlineCard={handleConfirmInlineCard}
          onFillHereInChat={handleFillHereInChat}
          onDismissInlineCard={handleDismissInlineCard}
          onPiiIntercept={handlePiiIntercept}
          onPiiAction={handlePiiAction}
          onParseSecureText={handleParseSecureText}
          onStartFillInChat={() => void handleStartFillInChat()}
          hasCustomVault={hasUserCustomizedVault()}
          activeProfileName={activeProfile.name}
          isDefaultProfile={activeProfile.id === DEFAULT_PROFILE_ID}
          onOpenTutorial={() => setTutorialOpen(true)}
          onStartPrepSprint={(topic) => void handleStartPrepSprint(topic)}
          onOpenMyInfo={() => {
            setReturnToFormFromInfo(false);
            setScreen('my_info');
          }}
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
              updateThread(activeThread.id, (t) => updateActiveCardFormValues(t, values))
            }
            onSaveToMyInfo={handleSaveToMyInfo}
            onResolveVaultConflict={handleResolveVaultConflict}
            onDeleteFromMyInfo={handleDeleteFromVaultWithToast}
            onOpenMyInfo={() => {
              setIsFormFullScreen(false);
              setReturnToFormFromInfo(true);
              setScreen('my_info');
            }}
            onProgressChange={(filledCount, totalCount) =>
              updateThread(activeThread.id, (t) =>
                updateActiveCardProgress(t, filledCount, totalCount)
              )
            }
            onSnapshotChange={(snap) => {
              workspaceSnapshotsRef.current[activeThread.id] = snap;
            }}
            onLoginWallDetected={(dom) => {
              const dedupeKey = `${activeThread.id}::${dom}`;
              if (loginWallNotifiedRef.current.has(dedupeKey)) return;
              loginWallNotifiedRef.current.add(dedupeKey);
              pushMessageToThread(activeThread.id, {
                role: 'assistant',
                text: `Heads up! **${dom}** looks like it requires a login first. Sign in inside the window, then tap Pip when the form appears.`,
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
          onSyncImported={() => {
            setProfiles(loadProfiles());
            const nextId = getActiveProfileId();
            setActiveProfileIdState(nextId);
            setVault(loadVault(nextId));
          }}
          onNotifyMemory={pushMemoryToast}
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

      {/* Multi-Chat Slide-Over Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <span className="brand-title">RapidFill</span>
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
                      onClick={(e) => chat.handleDeleteThread(thread.id, e)}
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
              className="drawer-item"
              onClick={() => {
                setDrawerOpen(false);
                setTutorialOpen(true);
              }}
            >
              <Sparkles size={18} />
              <span>Quick Tour</span>
            </button>

            <button
              type="button"
              className="drawer-item"
              onClick={() => void handleStartPrepSprint()}
            >
              <Timer size={18} />
              <span>Prep Sprint</span>
            </button>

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
      {tutorialOpen && (
        <PipTutorialOverlay
          onClose={() => setTutorialOpen(false)}
          onStartSetup={() => {
            setTutorialOpen(false);
            setScreen('chat');
            pushMessageToThread(activeThread.id, {
              role: 'assistant',
              text: "Awesome! Tell me about yourself in **one quick message** (name, email, school, major, GPA — or paste your CV/bio) and I'll organize it into a review card before saving.\n\n> *Tip: For private info like cards or passport numbers, tap **🔒** in the bar below.*",
            });
          }}
          onTryDemo={() => {
            setTutorialOpen(false);
            setScreen('chat');
            void handleSendMessage('https://innovators.org/fellowship');
          }}
        />
      )}
      <MemoryToast
        toast={memoryToast}
        onDismiss={() => setMemoryToast(null)}
        onUndo={(entry) => {
          setVault(upsertVaultEntry(entry));
          pushMemoryToast('saved', `Restored "${entry.label}" to My Info`);
        }}
      />
      {spotlightActive && (screen === 'chat' || profileMenuOpen) && (
        <SpotlightTutorial
          steps={spotlightSteps}
          stepIndex={spotlightStep}
          onNext={() => setSpotlightStep((s) => Math.min(s + 1, spotlightSteps.length - 1))}
          onFinish={finishSpotlight}
        />
      )}
    </div>
  );
};
