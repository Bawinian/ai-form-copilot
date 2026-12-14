import { useEffect, useRef, useState } from 'react';
import {
  getSubjectCardKey,
  type ActiveSubjectCard,
  type ChatMessage,
  type SecureEntryInput,
  type StructuredEntryInput,
} from '../components/ChatHome';
import type { EditableConfirmRow } from '../components/InlineConfirmCard';
import type { MemoryToastData } from '../components/MemoryToast';
import { scrapeFormFields } from '../engine/domBridge';
import { hapticSuccess } from '../services/androidFeel';
import { routeChatMessage, type ProposedAction } from '../services/chatRouter';
import { fetchExternalFormHtml } from '../services/formFetcher';
import { runLayer1Matcher } from '../services/layer1Matcher';
import { isSecureField } from '../services/piiGuard';
import { generatePrepSprintKeys, PREP_SPRINT_PRESETS } from '../services/prepSprint';
import { scanScreenshotOnDevice } from '../services/screenshotScanner';
import { parseSecureInputText } from '../services/secureParser';
import {
  activateThreadCardByKey,
  createBlankThread,
  getThreadCardsSorted,
  loadThreads,
  saveThreads,
  updateActiveCardFormValues,
  updateActiveCardProgress,
  upsertThreadCard,
  type ChatThread,
} from '../services/threads';
import { hydrateFieldMappings } from '../services/tokenizer';
import { safeSaveVaultEntry, upsertVaultEntry } from '../services/vault';
import type { AppSettings, VaultEntry } from '../types/copilot';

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

export interface UseChatControllerOptions {
  vault: VaultEntry[];
  setVault: React.Dispatch<React.SetStateAction<VaultEntry[]>>;
  settings: AppSettings;
  activeProfileName: string;
  pushMemoryToast: (
    kind: MemoryToastData['kind'],
    message: string,
    undoEntry?: VaultEntry
  ) => void;
  onOpenFormCard: (card: ActiveSubjectCard, autoFill: boolean) => void;
  onOpenMyInfo: () => void;
  onBeforePrepSprint?: () => void;
}

export function useChatController({
  vault,
  setVault,
  settings,
  activeProfileName,
  pushMemoryToast,
  onOpenFormCard,
  onOpenMyInfo,
  onBeforePrepSprint,
}: UseChatControllerOptions) {
  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads());
  const [activeThreadId, setActiveThreadId] = useState<string>(() => loadThreads()[0].id);
  const [isThinking, setIsThinking] = useState(false);

  const latestThreadsRef = useRef(threads);
  latestThreadsRef.current = threads;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveThreads(latestThreadsRef.current);
    }, 350);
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
    const cards = getThreadCardsSorted(activeThread);
    const targetCard = cardKey
      ? cards.find((c) => getSubjectCardKey(c) === cardKey)
      : activeThread.activeCard ?? cards[0];
    if (!targetCard) return;

    updateThread(activeThread.id, (t) => activateThreadCardByKey(t, cardKey));
    onOpenFormCard(targetCard, autoFill);
  };

  const syncExternalFormCard = (card: ActiveSubjectCard, touchLastOpened = false) => {
    updateThread(activeThread.id, (t) => upsertThreadCard(t, card, touchLastOpened));
  };

  const handleCreateNewChat = () => {
    const fresh = createBlankThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    return fresh;
  };

  const handleSelectThread = (threadId: string) => {
    setActiveThreadId(threadId);
  };

  const handleDeleteThread = (threadId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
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
    pushMemoryToast(
      'saved',
      `Locked ${entries.length} private item${entries.length === 1 ? '' : 's'} on-device`
    );
    updateThread(threadId, (t) => {
      const nextVals = { ...t.formValues, ...formPatch };
      const withVals = updateActiveCardFormValues(t, nextVals);
      return {
        ...withVals,
        pendingMissingFields: (withVals.pendingMissingFields ?? []).filter(
          (p) => !matchedSelectors.has(p.selector)
        ),
        messages: [
          ...withVals.messages,
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'user',
            text: `🔒 Securely saved ${entries.length} field${entries.length === 1 ? '' : 's'} on-device (${savedKeys.join(', ')})`,
          },
          {
            id: `${Date.now()}-${Math.random()}-reply`,
            role: 'assistant',
            text: `Locked and saved locally! Only the key names (${savedKeys.join(', ')}) were shared — raw values never leave your device.${matchedSelectors.size > 0 ? ' I also applied them straight to your open form.' : ''}`,
            ctaLabel: withVals.activeCard ? 'Open Link' : undefined,
          },
        ],
      };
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
              ? `Generated **${sprint.fields.length} high-probability fields** for **${sprint.topic}** that aren't in your **${activeProfileName}** profile yet! Hit **60s Timer** if you want a challenge — only boxes you fill get saved.`
              : `Your **${activeProfileName}** profile already covers the main fields for **${sprint.topic}**!`,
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

      const hasLinkActions = Boolean(result.linkPreview);
      if (result.linkPreview) {
        finalReply = `Ready when you are — launch **Laser Fill** to fill right on the form, or pick **Fill in Chat** to review the plan first.`;
      }

      let createdCard: ActiveSubjectCard | null = null;
      if (result.linkPreview) {
        createdCard = {
          title: result.linkPreview.title,
          domain: result.linkPreview.domain,
          url: result.linkPreview.url,
          filledCount: 0,
          totalCount: 0,
        };
      }

      updateThread(threadId, (t) => {
        const withCard = createdCard ? upsertThreadCard(t, createdCard, true) : t;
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
              ctaLabel:
                hasLinkActions || confirmCard?.mode === 'prefill_plan'
                  ? undefined
                  : result.ctaLabel,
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

      if (result.open_active_card) {
        const cardToOpen = createdCard ?? activeThread.activeCard;
        if (cardToOpen) {
          window.setTimeout(() => onOpenFormCard(cardToOpen, false), 350);
        }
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
              text: `Your link is ready! Open **${domain}** to browse it yourself, or let RapidFill Owl jump in and fill it with you.`,
              linkPreview: { title, domain },
              hasLinkActions: true,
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
      onOpenMyInfo();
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
      (card.mode === 'save_info' ||
        card.mode === 'prep_sprint' ||
        (card.mode === 'form_apply' && saveToMyInfo))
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
      const withVals = updateActiveCardFormValues(t, nextFormValues);
      const withProgress =
        withVals.activeCard && appliedSelectors.size > 0
          ? updateActiveCardProgress(
              withVals,
              Math.max(withVals.activeCard.filledCount, filledCount),
              withVals.activeCard.totalCount
            )
          : withVals;

      return {
        ...withProgress,
        pendingMissingFields: nextPending,
        messages: [
          ...withProgress.messages.map((m) =>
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

    updateThread(threadId, (t) => {
      const nextVals = { ...t.formValues, ...formPatch };
      const withVals = updateActiveCardFormValues(t, nextVals);
      const withProg = withVals.activeCard
        ? updateActiveCardProgress(
            withVals,
            Math.max(withVals.activeCard.filledCount, rows.length),
            Math.max(withVals.activeCard.totalCount, totalCount)
          )
        : withVals;
      return {
        ...withProg,
        pendingMissingFields: remaining,
        messages: [
          ...withProg.messages.map((m) =>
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
      };
    });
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
      const withVals = updateActiveCardFormValues(t, nextFormValues);
      const withProg =
        withVals.activeCard && matchedSelectors.size > 0
          ? updateActiveCardProgress(
              withVals,
              Math.max(withVals.activeCard.filledCount, Object.keys(nextFormValues).length),
              withVals.activeCard.totalCount
            )
          : withVals;
      return {
        ...withProg,
        pendingMissingFields: (withProg.pendingMissingFields ?? []).filter(
          (p) => !matchedSelectors.has(p.selector)
        ),
        messages: [
          ...withProg.messages,
          {
            id: `${Date.now()}-${Math.random()}`,
            role: 'user',
            text: entries.map((e) => `${e.label}: ${e.value}`).join('\n'),
          },
          {
            id: `${Date.now()}-${Math.random()}-struct`,
            role: 'assistant',
            text: `Applied ${summary}.${matchedSelectors.size > 0 ? ' Updated straight onto your open form!' : ' Saved cleanly to My Info!'}`,
            suggestedChips: withProg.activeCard ? ['Open my form'] : ['Open My Info'],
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
    onBeforePrepSprint?.();
    const threadId = activeThread.id;

    if (!topic) {
      pushMessageToThread(threadId, {
        role: 'assistant',
        text: `Let's run a **Prep Sprint**! Pick an application type below (or type \`prep sprint for Chevening\`) — I'll generate the top missing keys for your **${activeProfileName}** profile without duplicating anything you already saved:`,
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
            ? `Here are **${sprint.fields.length} high-probability fields** for **${sprint.topic}** not yet in **${activeProfileName}**! Turn on the **60s Timer** if you want to race — only boxes you fill get saved to My Info.`
            : `Awesome — your **${activeProfileName}** profile already has all the key details for **${sprint.topic}**!`,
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
          text: `I couldn't preview **${card.domain}** in the background (it may require opening in a real tab first). Tap below to open it and launch **Laser Fill** right on the page.`,
          hasLinkActions: true,
        });
      }
    } finally {
      setIsThinking(false);
    }
  };

  const handlePiiIntercept = (rawText: string, reasons: string[]) => {
    pushMessageToThread(activeThread.id, {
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

    pushMessageToThread(activeThread.id, {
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

  const handleUploadScreenshot = async (file: File) => {
    const threadId = activeThread.id;
    try {
      const scanned = await scanScreenshotOnDevice(file);

      pushMessageToThread(threadId, {
        role: 'user',
        text: `Screenshot: ${scanned.fileName}`,
        imagePreviewUrl: scanned.thumbnailDataUrl,
      });

      if (scanned.detectedUrl) {
        const cleanDomain = scanned.detectedUrl
          .replace(/^https?:\/\/(www\.)?/i, '')
          .replace(/\/$/, '');
        const cleanTitle = cleanDomain.split('/')[0] || 'Scanned Form Link';
        hapticSuccess();
        updateThread(threadId, (t) => {
          const withCard = upsertThreadCard(
            t,
            {
              title: cleanTitle,
              domain: cleanDomain,
              url: scanned.detectedUrl!,
              filledCount: 0,
              totalCount: 0,
            },
            true
          );
          return {
            ...withCard,
            title: withCard.title === 'New Chat' ? cleanTitle.slice(0, 30) : withCard.title,
            messages: [
              ...withCard.messages,
              {
                id: `${Date.now()}-${Math.random()}-qr`,
                role: 'assistant',
                text: `Scanned your screenshot **100% on-device** (no image uploaded) and spotted a QR link to **${cleanDomain}**! Ready to launch **Laser Fill**?`,
                linkPreview: { title: cleanTitle, domain: cleanDomain },
                hasLinkActions: true,
              },
            ],
          };
        });
      } else if (scanned.detectedText) {
        pushMessageToThread(threadId, {
          role: 'assistant',
          text: `Scanned your image on-device and found QR text:\n\n> ${scanned.detectedText}\n\nTell me if you'd like to save any of that to **My Info**, or paste the form URL below!`,
        });
      } else {
        pushMessageToThread(threadId, {
          role: 'assistant',
          text: `Saved your screenshot preview on-device (nothing was uploaded to the cloud). I didn't see a QR code in it — paste the **application link** or type the **details** you want me to remember or fill below!`,
        });
      }
    } catch {
      pushMessageToThread(threadId, {
        role: 'assistant',
        text: `I couldn't read that image file — try pasting another PNG/JPG screenshot or pasting the form link directly.`,
      });
    }
  };

  return {
    threads,
    setThreads,
    activeThreadId,
    setActiveThreadId,
    activeThread,
    isThinking,
    updateThread,
    pushMessageToThread,
    handleOpenSubjectCard,
    syncExternalFormCard,
    handleCreateNewChat,
    handleSelectThread,
    handleDeleteThread,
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
  };
}
