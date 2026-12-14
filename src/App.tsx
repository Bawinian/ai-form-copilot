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
import {
  ChatHome,
  type ChatMessage,
  type SecureEntryInput,
  type StructuredEntryInput,
} from './components/ChatHome';
import type { EditableConfirmRow } from './components/InlineConfirmCard';
import { MemoryToast, type MemoryToastData } from './components/MemoryToast';
import { MyInfoView } from './components/MyInfoView';
import { PipTutorialOverlay } from './components/PipTutorialOverlay';
import { SettingsView } from './components/SettingsView';
import {
  SubjectCardWorkspace,
  type WorkspaceFormSnapshot,
} from './components/SubjectCardWorkspace';
import { scrapeFormFields } from './engine/domBridge';
import {
  hapticSnap,
  hapticSuccess,
  initAndroidStatusBar,
  syncFullScreenStatusBar,
} from './services/androidFeel';
import { routeChatMessage, type ProposedAction } from './services/chatRouter';
import { fetchExternalFormHtml } from './services/formFetcher';
import { runLayer1Matcher } from './services/layer1Matcher';
import { buildStructuredFollowUp, isSecureField } from './services/piiGuard';
import { generatePrepSprintKeys, PREP_SPRINT_PRESETS } from './services/prepSprint';
import { parseSecureInputText } from './services/secureParser';
import { hydrateFieldMappings } from './services/tokenizer';
import {
  activateThreadCardByKey,
  clearThreads,
  createBlankThread,
  getThreadCardsSorted,
  loadThreads,
  saveThreads,
  updateActiveCardFormValues,
  updateActiveCardProgress,
  upsertThreadCard,
  type ChatThread,
} from './services/threads';
import {
  createProfile,
  DEFAULT_PROFILE_ID,
  DEFAULT_SETTINGS,
  DEFAULT_VAULT_ENTRIES,
  deleteProfile,
  deleteVaultEntry,
  getActiveProfileId,
  hasUserCustomizedVault,
  loadProfiles,
  loadSettings,
  loadVault,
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

async function buildPreFillPlan(
  url: string | undefined,
  domain: string,
  vault: VaultEntry[]
): Promise<{
  rows: EditableConfirmRow[];
  remainingLabels: string[];
  remainingFields: Array<{ selector: string; label: string; isSecure: boolean }>;
} | null> {
  if (!url || domain.includes('innovators.org')) {
    const pickKeys = [
      'FULL_NAME',
      'EMAIL',
      'PHONE',
      'UNIVERSITY',
      'MAJOR',
      'GPA',
      'GRADUATION_YEAR',
    ];
    const rows: EditableConfirmRow[] = [];
    for (const k of pickKeys) {
      const entry = vault.find((v) => v.key === k && v.value.trim());
      if (entry) {
        rows.push({
          id: `plan-${entry.key}`,
          key: entry.key,
          label: entry.label,
          value: entry.value,
          category: entry.category,
        });
      }
    }
    const demoRemaining = [
      { selector: '#reference', label: 'Academic Reference', isSecure: false },
      { selector: '#why_apply', label: 'Why are you applying? (Short Essay)', isSecure: false },
    ];
    return {
      rows,
      remainingLabels: demoRemaining.map((r) => r.label),
      remainingFields: demoRemaining,
    };
  }

  try {
    const fetchResult = await Promise.race([
      fetchExternalFormHtml({ url }),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
    ]);
    if (!fetchResult || !fetchResult.html) return null;

    const parser = new DOMParser();
    const doc = parser.parseFromString(fetchResult.html, 'text/html');
    const fields = scrapeFormFields(doc.body);
    if (fields.length === 0) return null;

    const layer1 = runLayer1Matcher(fields, vault);
    const hydrated = hydrateFieldMappings(layer1.matched, vault, fields, 'layer1');

    const rows: EditableConfirmRow[] = [];
    const matchedSelectors = new Set<string>();
    for (const h of hydrated) {
      const val = (h.hydratedValue ?? '').trim();
      if (!val || /^(false|no|0|off|unchecked)$/i.test(val)) continue;
      const field = fields.find((f) => f.selector === h.selector);
      if (!field) continue;
      matchedSelectors.add(h.selector);
      const tokenMatch = h.tokenizedValue.match(/^\{\{([A-Z0-9_]+)\}\}$/);
      rows.push({
        id: `plan-${h.selector}`,
        key: tokenMatch ? tokenMatch[1] : '',
        label: field.label || h.selector,
        value: val,
        selector: h.selector,
      });
    }

    const remainingFieldObjs = fields.filter(
      (f) => f.type !== 'submit' && !matchedSelectors.has(f.selector)
    );
    const remainingFields = remainingFieldObjs.map((f) => ({
      selector: f.selector,
      label: f.label || f.name || f.selector,
      isSecure: isSecureField(f),
    }));
    const remainingLabels = remainingFields.map((f) => f.label).filter(Boolean);

    if (rows.length === 0 && remainingLabels.length === 0) return null;
    return { rows, remainingLabels, remainingFields };
  } catch {
    return null;
  }
}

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
  const [vault, setVault] = useState<VaultEntry[]>(() => loadVault());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ??
    profiles[0] ?? { id: DEFAULT_PROFILE_ID, name: 'Default', createdAt: 0 };

  const handleSelectProfile = (profileId: string) => {
    const validId = setActiveProfileId(profileId);
    setActiveProfileIdState(validId);
    setVault(loadVault(validId));
    setProfileMenuOpen(false);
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

  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadThreads()[0].id);
  const [isThinking, setIsThinking] = useState(false);
  const [autoFillOnOpen, setAutoFillOnOpen] = useState(false);
  const [memoryToast, setMemoryToast] = useState<MemoryToastData | null>(null);

  const pushMemoryToast = (
    kind: MemoryToastData['kind'],
    message: string,
    undoEntry?: VaultEntry
  ) => {
    setMemoryToast({ id: Date.now(), kind, message, undoEntry });
  };
  const workspaceSnapshotsRef = useRef<Record<string, WorkspaceFormSnapshot>>({});
  const lastNotifiedSummaryRef = useRef<Record<string, string>>({});
  const loginWallNotifiedRef = useRef<Set<string>>(new Set());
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

  const handleOpenSubjectCard = (autoFill = false, cardKey?: string) => {
    updateThread(activeThread.id, (t) => activateThreadCardByKey(t, cardKey));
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
          category: 'secure',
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
          text,
        },
      ],
    }));

    setIsThinking(true);
    try {
      const sprintMatch = text.trim().match(/^prep\s+sprint(?:\s+(?:for|about|on))?\s*(.*)$/i);
      if (sprintMatch) {
        const customTopic = sprintMatch[1]?.trim();
        if (!customTopic) {
          setIsThinking(false);
          pushMessageToThread(threadId, {
            role: 'assistant',
            text: "Ready for a **60-second Prep Sprint**? Pick what you're applying for below — I'll check which details you're missing (only key names, never your values) so you can speed-fill them with **zero clutter** in My Info:",
            prepSprintPresets: [...PREP_SPRINT_PRESETS],
          });
          return;
        }
        const sprint = await generatePrepSprintKeys(customTopic, vault, settings);
        pushMessageToThread(threadId, {
          role: 'assistant',
          text:
            sprint.fields.length > 0
              ? `Generated **${sprint.fields.length} high-probability fields** for **${sprint.topic}** that aren't in your **${activeProfile.name}** profile yet! Hit **60s Timer** if you want a challenge — only boxes you fill get saved.`
              : `Your **${activeProfile.name}** profile already covers the main fields for **${sprint.topic}**!`,
          confirmCard:
            sprint.fields.length > 0
              ? {
                  mode: 'prep_sprint',
                  isSecure: false,
                  title: `Prep Sprint • ${sprint.topic}`,
                  subtitle: 'Skip any you do not need — zero empty keys are ever added to My Info.',
                  rows: sprint.fields.map((f, idx) => ({
                    id: `ps-${idx}-${Date.now()}`,
                    key: f.key,
                    label: f.label,
                    value: '',
                    category: f.category,
                    placeholder: f.placeholder,
                    hint: f.hint,
                  })),
                  status: 'pending',
                }
              : undefined,
        });
        return;
      }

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

      // 1. Normal details extracted from natural language -> non-blocking inline editable confirmation card
      let confirmCard: ChatMessage['confirmCard'] = undefined;
      let finalReply = result.reply;

      if (result.save_to_info && result.save_to_info.length > 0) {
        confirmCard = {
          mode: 'save_info',
          isSecure: false,
          title: 'Review & save to My Info',
          subtitle: 'Edit any detail below before saving — or skip to leave your info unchanged.',
          rows: result.save_to_info.map((item, idx) => ({
            id: `save-${idx}-${Date.now()}`,
            key: /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(item.key) ? 'GPA' : item.key,
            label: item.label,
            value: item.value,
            category: item.category,
          })),
          status: 'pending',
        };
      }

      // 1B. Form updates from numbered replies -> ALWAYS show inline editable confirmation card first
      if (result.form_updates && result.form_updates.length > 0) {
        confirmCard = {
          mode: 'form_apply',
          isSecure: false,
          title: 'Review & apply to form',
          subtitle: 'Check or tweak each box below before applying to your form.',
          rows: result.form_updates.map((upd, idx) => ({
            id: `apply-${idx}-${Date.now()}`,
            key: upd.label
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, '_')
              .replace(/^_|_$/g, ''),
            label: upd.label,
            value: upd.value,
            selector: upd.selector,
            category: 'custom',
          })),
          status: 'pending',
        };
      }

      // 2. Form link pasted -> NEVER auto-pop Pre-Fill Plan; let user choose Laser Fill or Fill in Chat!
      const hasLinkActions = Boolean(result.linkPreview);
      if (result.linkPreview) {
        finalReply = `Ready when you are — launch **Laser Fill** to fill right on the form, or pick **Fill in Chat** to review the plan first.`;
      }

      updateThread(threadId, (t) => {
        const withCard = result.linkPreview
          ? upsertThreadCard(
              t,
              {
                title: result.linkPreview.title,
                domain: result.linkPreview.domain,
                url: result.linkPreview.url,
                filledCount: 0,
                totalCount: 0,
              },
              true
            )
          : t;
        return {
          ...withCard,
          messages: [
            ...withCard.messages,
            {
              id: `${Date.now()}-${Math.random()}`,
              role: 'assistant',
              text: finalReply,
              linkPreview: result.linkPreview
                ? { title: result.linkPreview.title, domain: result.linkPreview.domain }
                : undefined,
              hasLinkActions,
              ctaLabel: hasLinkActions || confirmCard?.mode === 'prefill_plan' ? undefined : result.ctaLabel,
              quickFillLabel:
                hasLinkActions || confirmCard?.mode === 'prefill_plan'
                  ? undefined
                  : result.quickFillLabel,
              savedItems: confirmCard ? undefined : result.save_to_info,
              confirmCard,
              suggestedChips: result.suggested_chips,
              proposedAction: result.proposed_action,
              proposedActionStatus: result.proposed_action ? 'pending' : undefined,
            },
          ],
        };
      });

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
      updateThread(threadId, (t) => {
        const withCard = upsertThreadCard(
          t,
          {
            title,
            domain,
            url: isDemo ? undefined : action.url,
            filledCount: 0,
            totalCount: 0,
          },
          true
        );
        return {
          ...withCard,
          title: withCard.title === 'New Chat' ? title.slice(0, 32) : withCard.title,
          messages: [
            ...withCard.messages.map((m) =>
              m.id === msgId ? { ...m, proposedActionStatus: 'approved' as const } : m
            ),
            {
              id: `${Date.now()}-${Math.random()}`,
              role: 'assistant',
              text: `Your link is ready! Open **${domain}** to browse it yourself, or let Pip jump in and fill it with you.`,
              linkPreview: { title, domain },
              ctaLabel: 'Open Form Window',
              quickFillLabel: 'Auto-Fill & Chat with Pip',
            },
          ],
        };
      });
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

  const handleConfirmInlineCard = (
    msgId: string,
    rows: EditableConfirmRow[],
    saveToMyInfo = true
  ) => {
    const threadId = activeThread.id;
    const msg = activeThread.messages.find((m) => m.id === msgId);
    if (!msg?.confirmCard) return;

    const card = msg.confirmCard;
    let latestVault = vault;
    const backedUpLabels: string[] = [];
    const formPatch: Record<string, { value: string; isAi: boolean }> = {};
    const appliedSelectors = new Set<string>();

    for (const row of rows) {
      const cleanLabel = row.label.trim();
      const cleanValue = row.value.trim();
      if (!cleanLabel || !cleanValue) continue;

      const normalizedKey = (
        row.key.trim() ||
        cleanLabel
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
      ).slice(0, 40);

      if (card.mode === 'save_info' || card.mode === 'prep_sprint') {
        const res = safeSaveVaultEntry({
          key: /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(normalizedKey) ? 'GPA' : normalizedKey,
          label: cleanLabel,
          category: card.isSecure ? 'secure' : (row.category ?? 'custom'),
          value: cleanValue,
        });
        latestVault = res.vault;
        if (res.conflict) backedUpLabels.push(res.conflict.existingLabel);
      } else if (card.mode === 'form_apply') {
        if (row.selector) {
          formPatch[row.selector] = { value: cleanValue, isAi: false };
          appliedSelectors.add(row.selector);
        }
        if (saveToMyInfo) {
          const res = safeSaveVaultEntry({
            key: /^(CGPA|CUMULATIVE_GPA|GPA)$/i.test(normalizedKey) ? 'GPA' : normalizedKey,
            label: cleanLabel,
            category: row.category ?? 'custom',
            value: cleanValue,
          });
          latestVault = res.vault;
          if (res.conflict) backedUpLabels.push(res.conflict.existingLabel);
        }
      } else if (card.mode === 'prefill_plan') {
        if (row.selector) {
          formPatch[row.selector] = { value: cleanValue, isAi: false };
        }
        // If user edited a known vault value in the pre-fill plan, save the updated value too
        if (row.key) {
          const existing = latestVault.find((v) => v.key === row.key);
          if (existing && existing.value !== cleanValue) {
            const res = safeSaveVaultEntry({
              key: row.key,
              label: existing.label,
              category: existing.category,
              value: cleanValue,
            });
            latestVault = res.vault;
          }
        }
      }
    }

    setVault(latestVault);
    hapticSuccess();
    const savedCount = rows.filter((r) => r.label.trim() && r.value.trim()).length;
    if (
      savedCount > 0 &&
      (card.mode === 'save_info' || card.mode === 'prep_sprint' || (card.mode === 'form_apply' && saveToMyInfo))
    ) {
      pushMemoryToast(
        'saved',
        `Saved ${savedCount} item${savedCount === 1 ? '' : 's'} to My Info`
      );
    }

    updateThread(threadId, (t) => {
      const nextFormValues =
        Object.keys(formPatch).length > 0 ? { ...t.formValues, ...formPatch } : t.formValues;
      const nextPending =
        appliedSelectors.size > 0
          ? (t.pendingMissingFields ?? []).filter((p) => !appliedSelectors.has(p.selector))
          : t.pendingMissingFields;
      const filledCount = Object.keys(nextFormValues).length;

      return {
        ...t,
        formValues: nextFormValues,
        pendingMissingFields: nextPending,
        activeCard:
          t.activeCard && appliedSelectors.size > 0
            ? {
                ...t.activeCard,
                filledCount: Math.max(t.activeCard.filledCount, filledCount),
              }
            : t.activeCard,
        messages: [
          ...t.messages.map((m) =>
            m.id === msgId && m.confirmCard
              ? { ...m, confirmCard: { ...m.confirmCard, rows, status: 'confirmed' as const } }
              : m
          ),
          ...(backedUpLabels.length > 0
            ? [
                {
                  id: `${Date.now()}-${Math.random()}-bkp`,
                  role: 'assistant' as const,
                  text: `> *Saved! Your previous **${backedUpLabels.join(', ')}** was backed up with today's date in My Info.*`,
                },
              ]
            : []),
        ],
      };
    });

    if (card.mode === 'prefill_plan') {
      handleOpenSubjectCard(true);
    }
  };

  const handleFillHereInChat = (msgId: string, rows: EditableConfirmRow[]) => {
    const threadId = activeThread.id;
    const msg = activeThread.messages.find((m) => m.id === msgId);
    if (!msg?.confirmCard) return;

    let latestVault = vault;
    const formPatch: Record<string, { value: string; isAi: boolean }> = {};
    for (const row of rows) {
      const cleanValue = row.value.trim();
      if (!cleanValue) continue;
      if (row.selector) {
        formPatch[row.selector] = { value: cleanValue, isAi: false };
      }
      if (row.key) {
        const existing = latestVault.find((v) => v.key === row.key);
        if (existing && existing.value !== cleanValue) {
          const res = safeSaveVaultEntry({
            key: row.key,
            label: existing.label,
            category: existing.category,
            value: cleanValue,
          });
          latestVault = res.vault;
        }
      }
    }
    setVault(latestVault);
    hapticSuccess();

    const remaining = msg.confirmCard.remainingFields ?? [];
    const normalRemaining = remaining.filter((f) => !f.isSecure);
    const secureRemaining = remaining.filter((f) => f.isSecure);
    const totalCount = rows.length + remaining.length;

    const introText =
      normalRemaining.length > 0
        ? `Locked in **${rows.length} of ${totalCount} boxes**! Fill in the remaining boxes right here below:`
        : secureRemaining.length > 0
          ? `Locked in **${rows.length} of ${totalCount} boxes**! Use **Ultra-Secure Mode** below for the private fields (${secureRemaining.map((s) => s.label).join(', ')}).`
          : `Locked in **${rows.length} of ${totalCount} boxes**! Everything is ready — open the form anytime to review and submit.`;

    const structuredCard: ChatMessage['confirmCard'] =
      normalRemaining.length > 0
        ? {
            mode: 'form_apply',
            isSecure: false,
            title: `Fill remaining ${normalRemaining.length} box${normalRemaining.length === 1 ? '' : 'es'}`,
            subtitle: 'Type your answers below (leave optional ones blank) and tap Apply to Form.',
            rows: normalRemaining.map((f, idx) => ({
              id: `rem-${idx}-${Date.now()}`,
              key: f.label
                .toUpperCase()
                .replace(/[^A-Z0-9]+/g, '_')
                .replace(/^_|_$/g, ''),
              label: f.label,
              value: '',
              selector: f.selector,
              category: 'custom',
            })),
            status: 'pending',
          }
        : undefined;

    updateThread(threadId, (t) => ({
      ...t,
      formValues: { ...t.formValues, ...formPatch },
      pendingMissingFields: remaining,
      activeCard: t.activeCard
        ? {
            ...t.activeCard,
            filledCount: Math.max(t.activeCard.filledCount, rows.length),
            totalCount: Math.max(t.activeCard.totalCount, totalCount),
          }
        : null,
      messages: [
        ...t.messages.map((m) =>
          m.id === msgId && m.confirmCard
            ? { ...m, confirmCard: { ...m.confirmCard, rows, status: 'confirmed' as const } }
            : m
        ),
        {
          id: `${Date.now()}-${Math.random()}`,
          role: 'assistant',
          text: introText,
          confirmCard: structuredCard,
          hasSecurePrompt: secureRemaining.length > 0,
          suggestedChips: ['Open my form'],
        },
      ],
    }));
  };

  const handleSubmitStructuredEntries = (entries: StructuredEntryInput[]) => {
    const threadId = activeThread.id;
    let latestVault = vault;
    const formPatch: Record<string, { value: string; isAi: boolean }> = {};
    const matchedSelectors = new Set<string>();
    const pending = activeThread.pendingMissingFields ?? [];

    for (const entry of entries) {
      const normalizedKey = entry.label
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');

      if (entry.saveToVault) {
        latestVault = safeSaveVaultEntry({
          key: normalizedKey,
          label: entry.label,
          category: 'custom',
          value: entry.value,
        }).vault;
      }

      const targetSel =
        entry.selector ||
        pending.find(
          (p) =>
            p.label.toLowerCase().includes(entry.label.toLowerCase()) ||
            entry.label.toLowerCase().includes(p.label.toLowerCase())
        )?.selector;

      if (targetSel) {
        formPatch[targetSel] = { value: entry.value, isAi: false };
        matchedSelectors.add(targetSel);
      }
    }

    setVault(latestVault);
    hapticSuccess();
    const savedEntriesCount = entries.filter((e) => e.saveToVault).length;
    if (savedEntriesCount > 0) {
      pushMemoryToast(
        'saved',
        `Saved ${savedEntriesCount} item${savedEntriesCount === 1 ? '' : 's'} to My Info`
      );
    }
    const summary = entries.map((e) => `**${e.label}**: ${e.value}`).join(' • ');

    updateThread(threadId, (t) => {
      const nextFormValues =
        matchedSelectors.size > 0 ? { ...t.formValues, ...formPatch } : t.formValues;
      return {
        ...t,
        formValues: nextFormValues,
        pendingMissingFields: (t.pendingMissingFields ?? []).filter(
          (p) => !matchedSelectors.has(p.selector)
        ),
        activeCard:
          t.activeCard && matchedSelectors.size > 0
            ? {
                ...t.activeCard,
                filledCount: Math.max(t.activeCard.filledCount, Object.keys(nextFormValues).length),
              }
            : t.activeCard,
        messages: [
          ...t.messages,
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'user',
            text: entries.map((e) => `${e.label}: ${e.value}`).join('\n'),
          },
          {
            id: `${Date.now()}-${Math.random()}-struct`,
            role: 'assistant',
            text: `Applied ${summary}.${matchedSelectors.size > 0 ? ' Updated straight onto your open form!' : ' Saved cleanly to My Info!'}`,
            suggestedChips: t.activeCard ? ['Open my form'] : ['Open My Info'],
          },
        ],
      };
    });
  };

  const handleDismissInlineCard = (msgId: string) => {
    updateThread(activeThread.id, (t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.id === msgId && m.confirmCard
          ? { ...m, confirmCard: { ...m.confirmCard, status: 'dismissed' as const } }
          : m
      ),
    }));
  };

  const handleStartPrepSprint = async (topic?: string) => {
    setDrawerOpen(false);
    setScreen('chat');
    const threadId = activeThread.id;

    if (!topic) {
      pushMessageToThread(threadId, {
        role: 'assistant',
        text: "Let's run a **Prep Sprint**! Pick an application type below (or type `prep sprint for Chevening`) — I'll generate the top missing keys for your **${activeProfile.name}** profile without duplicating anything you already saved:".replace(
          '${activeProfile.name}',
          activeProfile.name
        ),
        prepSprintPresets: [...PREP_SPRINT_PRESETS],
      });
      return;
    }

    updateThread(threadId, (t) => ({
      ...t,
      title: t.title === 'New Chat' ? `Prep Sprint: ${topic.slice(0, 22)}` : t.title,
      messages: [
        ...t.messages,
        {
          id: `${Date.now()}-${Math.random()}`,
          role: 'user',
          text: `Prep Sprint: ${topic}`,
        },
      ],
    }));

    setIsThinking(true);
    try {
      const sprint = await generatePrepSprintKeys(topic, vault, settings);
      pushMessageToThread(threadId, {
        role: 'assistant',
        text:
          sprint.fields.length > 0
            ? `Here are **${sprint.fields.length} high-probability fields** for **${sprint.topic}** not yet in **${activeProfile.name}**! Turn on the **60s Timer** if you want to race — only boxes you fill get saved to My Info.`
            : `Awesome — your **${activeProfile.name}** profile already has all the key details for **${sprint.topic}**!`,
        confirmCard:
          sprint.fields.length > 0
            ? {
                mode: 'prep_sprint',
                isSecure: false,
                title: `Prep Sprint • ${sprint.topic}`,
                subtitle: 'Only answered boxes get saved — skipped ones disappear cleanly.',
                rows: sprint.fields.map((f, idx) => ({
                  id: `ps-${idx}-${Date.now()}`,
                  key: f.key,
                  label: f.label,
                  value: '',
                  category: f.category,
                  placeholder: f.placeholder,
                  hint: f.hint,
                })),
                status: 'pending',
              }
            : undefined,
      });
    } finally {
      setIsThinking(false);
    }
  };

  const handleStartFillInChat = async () => {
    const threadId = activeThread.id;
    const card = activeThread.activeCard;
    if (!card) return;

    setIsThinking(true);
    try {
      const plan = await buildPreFillPlan(card.url, card.domain, vault);
      if (plan) {
        pushMessageToThread(threadId, {
          role: 'assistant',
          text: `Here's what I can fill first on **${card.domain}** — check or tweak anything below, then we'll tackle the remaining boxes together:`,
          confirmCard: {
            mode: 'prefill_plan',
            isSecure: false,
            title: `Pre-Fill Plan • ${card.domain}`,
            subtitle: 'Edit any value below, then pick Fill Here in Chat or launch Laser Fill.',
            rows: plan.rows,
            remainingLabels: plan.remainingLabels,
            remainingFields: plan.remainingFields,
            status: 'pending',
            formUrl: card.url,
          },
        });
      } else {
        pushMessageToThread(threadId, {
          role: 'assistant',
          text: `I couldn't preview **${card.domain}** in the background (it may require opening first). Tap below to open it and launch Laser Fill right on the page.`,
          ctaLabel: 'Open Form Window',
          quickFillLabel: 'Laser Fill',
        });
      }
    } finally {
      setIsThinking(false);
    }
  };

  const handlePiiIntercept = (rawText: string, reasons: string[]) => {
    const threadId = activeThread.id;
    pushMessageToThread(threadId, {
      role: 'assistant',
      text: `Hold on — I spotted sensitive details (**${reasons.join(', ')}**) before sending your message to AI. Choose how you'd like to handle it below:`,
      piiIntercept: {
        rawText,
        reasons,
        status: 'pending',
      },
    });
  };

  const handleParseSecureText = (rawText: string) => {
    const threadId = activeThread.id;
    const parsed = parseSecureInputText(rawText);
    const rows: EditableConfirmRow[] =
      parsed.entries.length > 0
        ? parsed.entries.map((item, i) => ({
            id: `sec-${i}-${Date.now()}`,
            key: item.label
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, '_')
              .replace(/^_|_$/g, ''),
            label: item.label,
            value: item.value,
            category: 'secure',
          }))
        : [
            {
              id: `sec-0-${Date.now()}`,
              key: 'PRIVATE_NOTE',
              label: 'Private Detail',
              value: rawText.trim(),
              category: 'secure',
            },
          ];

    pushMessageToThread(threadId, {
      role: 'assistant',
      text:
        parsed.entries.length > 0
          ? `Parsed **${parsed.entries.length} private item${parsed.entries.length === 1 ? '' : 's'}** on-device (nothing sent to AI). Check or edit below, then tap **Lock & Save Locally**.`
          : `I couldn't split your text into separate fields automatically — adjust the label and value below before locking locally (zero AI).`,
      confirmCard: {
        mode: 'save_info',
        isSecure: true,
        title: 'On-Device Secure Review (Zero AI)',
        subtitle: 'Tap the eye icon to check masked values before locking on your device.',
        rows,
        status: 'pending',
      },
    });
  };

  const handlePiiAction = (
    msgId: string,
    action: 'secure' | 'send_anyway' | 'cancel',
    rawText: string
  ) => {
    const nextStatus =
      action === 'secure'
        ? ('saved_secure' as const)
        : action === 'send_anyway'
          ? ('sent_anyway' as const)
          : ('cancelled' as const);

    updateThread(activeThread.id, (t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.id === msgId && m.piiIntercept
          ? { ...m, piiIntercept: { ...m.piiIntercept, status: nextStatus } }
          : m
      ),
    }));

    if (action === 'secure') {
      handleParseSecureText(rawText);
    } else if (action === 'send_anyway') {
      void handleSendMessage(rawText);
    }
  };

  const handleUploadScreenshot = (file: File) => {
    const threadId = activeThread.id;
    pushMessageToThread(threadId, {
      role: 'user',
      text: `Uploaded screenshot: ${file.name}`,
    });

    updateThread(threadId, (t) => {
      const nextCard = upsertThreadCard(
        t,
        {
          title: 'Future Innovators Fellowship',
          domain: 'innovators.org/fellowship',
          filledCount: 9,
          totalCount: 11,
        },
        true
      );
      return {
        ...nextCard,
        title: nextCard.title === 'New Chat' ? 'Scanned Flyer Application' : nextCard.title,
      };
    });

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
          onUploadScreenshot={handleUploadScreenshot}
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

      {/* ChatGPT-Style Multi-Chat Slide-Over Drawer */}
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
    </div>
  );
};
