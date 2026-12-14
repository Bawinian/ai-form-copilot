import { getSubjectCardKey, type ActiveSubjectCard, type ChatMessage } from '../components/ChatHome';

export interface PendingMissingField {
  selector: string;
  label: string;
  isSecure: boolean;
}

export type FormValuesMap = Record<string, { value: string; isAi: boolean }>;

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  activeCards?: ActiveSubjectCard[];
  formValues: FormValuesMap;
  formValuesByCard?: Record<string, FormValuesMap>;
  draft: string;
  pendingMissingFields?: PendingMissingField[];
}

const THREADS_STORAGE_KEY = 'formbuddy_chat_threads_v1';

/**
 * Returns all unique applications in a chat thread, strictly sorted by most recently opened first.
 */
export function getThreadCardsSorted(thread: ChatThread): ActiveSubjectCard[] {
  const byKey = new Map<string, ActiveSubjectCard>();
  const rawList = [...(thread.activeCards ?? []), ...(thread.activeCard ? [thread.activeCard] : [])];
  for (const card of rawList) {
    const key = getSubjectCardKey(card);
    const prev = byKey.get(key);
    if (!prev || (card.lastOpenedAt ?? 0) >= (prev.lastOpenedAt ?? 0)) {
      byKey.set(key, {
        ...prev,
        ...card,
        filledCount: Math.max(card.filledCount, prev?.filledCount ?? 0),
        totalCount: Math.max(card.totalCount, prev?.totalCount ?? 0),
        lastOpenedAt: Math.max(card.lastOpenedAt ?? 0, prev?.lastOpenedAt ?? 0),
      });
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)
  );
}

/**
 * Upserts an application card into a chat thread, saves the previous card's formValues,
 * activates the target card, and updates `lastOpenedAt` so it rises to the front of the strip.
 */
export function upsertThreadCard(
  thread: ChatThread,
  incoming: ActiveSubjectCard,
  touchLastOpened = true
): ChatThread {
  const now = Date.now();
  const targetKey = getSubjectCardKey(incoming);

  const nextValuesByCard: Record<string, FormValuesMap> = {
    ...(thread.formValuesByCard ?? {}),
  };
  if (thread.activeCard) {
    const prevKey = getSubjectCardKey(thread.activeCard);
    nextValuesByCard[prevKey] = thread.formValues ?? {};
  }

  const existingList = getThreadCardsSorted(thread);
  const existing = existingList.find((c) => getSubjectCardKey(c) === targetKey);
  const mergedCard: ActiveSubjectCard = {
    ...existing,
    ...incoming,
    filledCount:
      incoming.filledCount > 0 ? incoming.filledCount : (existing?.filledCount ?? 0),
    totalCount:
      incoming.totalCount > 0 ? incoming.totalCount : (existing?.totalCount ?? 0),
    lastOpenedAt: touchLastOpened ? now : (existing?.lastOpenedAt ?? now),
  };

  const nextCards = [
    mergedCard,
    ...existingList.filter((c) => getSubjectCardKey(c) !== targetKey),
  ].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));

  const nextFormValues = nextValuesByCard[targetKey] ?? {};

  return {
    ...thread,
    activeCard: mergedCard,
    activeCards: nextCards,
    formValues: nextFormValues,
    formValuesByCard: {
      ...nextValuesByCard,
      [targetKey]: nextFormValues,
    },
  };
}

/**
 * Activates an existing application card by its canonical key (or refreshes the active card),
 * bumping `lastOpenedAt = Date.now()` so the multi-application strip stays sorted by last opened.
 */
export function activateThreadCardByKey(thread: ChatThread, cardKey?: string): ChatThread {
  const cards = getThreadCardsSorted(thread);
  const target = cardKey
    ? cards.find((c) => getSubjectCardKey(c) === cardKey)
    : thread.activeCard ?? cards[0];
  if (!target) return thread;
  return upsertThreadCard(thread, target, true);
}

/**
 * Syncs live filledCount/totalCount onto both `activeCard` and its entry in `activeCards`.
 */
export function updateActiveCardProgress(
  thread: ChatThread,
  filledCount: number,
  totalCount: number
): ChatThread {
  if (!thread.activeCard) return thread;
  const activeKey = getSubjectCardKey(thread.activeCard);
  const updatedActive: ActiveSubjectCard = {
    ...thread.activeCard,
    filledCount,
    totalCount,
  };
  const existingCards = getThreadCardsSorted(thread);
  const updatedList = existingCards.map((c) =>
    getSubjectCardKey(c) === activeKey ? { ...c, filledCount, totalCount } : c
  );
  return {
    ...thread,
    activeCard: updatedActive,
    activeCards: updatedList,
  };
}

/**
 * Persists `formValues` on the currently active application card without clobbering other cards in the chat.
 */
export function updateActiveCardFormValues(
  thread: ChatThread,
  values: FormValuesMap
): ChatThread {
  const nextByCard: Record<string, FormValuesMap> = {
    ...(thread.formValuesByCard ?? {}),
  };
  if (thread.activeCard) {
    nextByCard[getSubjectCardKey(thread.activeCard)] = values;
  }
  return {
    ...thread,
    formValues: values,
    formValuesByCard: nextByCard,
  };
}

export function createSeedThread(): ChatThread {
  const now = Date.now();
  const seedCard: ActiveSubjectCard = {
    title: 'Future Innovators Fellowship',
    domain: 'innovators.org/fellowship',
    filledCount: 9,
    totalCount: 11,
    lastOpenedAt: now,
  };
  return {
    id: 'thread-demo-fellowship',
    title: 'Future Innovators Fellowship',
    updatedAt: now,
    activeCard: seedCard,
    activeCards: [seedCard],
    formValues: {},
    formValuesByCard: { [getSubjectCardKey(seedCard)]: {} },
    draft: '',
    messages: [
      {
        id: 'seed-user-1',
        role: 'user',
        text: 'Can you help me apply to this?',
        linkPreview: {
          title: 'Future Innovators Fellowship',
          domain: 'innovators.org/fellowship',
        },
      },
      {
        id: 'seed-assistant-1',
        role: 'assistant',
        text: 'Got it! Future Innovators Fellowship (Due Nov 30). I already have 9 of 11 answers ready from your saved info — tap below to open the card and finish the last 2 together.',
        ctaLabel: 'Start Filling Together',
      },
    ],
  };
}

export function createBlankThread(): ChatThread {
  return {
    id: `thread-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Chat',
    updatedAt: Date.now(),
    messages: [],
    activeCard: null,
    activeCards: [],
    formValues: {},
    formValuesByCard: {},
    draft: '',
  };
}

export function loadThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [createBlankThread()];
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [createBlankThread()];
    return parsed.map((t) => {
      const normalizedActive = t.activeCard
        ? {
            ...t.activeCard,
            lastOpenedAt: t.activeCard.lastOpenedAt ?? t.updatedAt ?? Date.now(),
          }
        : null;
      const cards = getThreadCardsSorted({
        ...t,
        activeCard: normalizedActive,
      });
      const valuesByCard = { ...(t.formValuesByCard ?? {}) };
      if (normalizedActive) {
        const key = getSubjectCardKey(normalizedActive);
        if (!valuesByCard[key]) valuesByCard[key] = t.formValues ?? {};
      }
      return {
        ...t,
        activeCard: normalizedActive,
        activeCards: cards,
        formValuesByCard: valuesByCard,
        draft: typeof t.draft === 'string' ? t.draft : '',
      };
    });
  } catch {
    return [createBlankThread()];
  }
}

export function saveThreads(threads: ChatThread[]): void {
  localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads));
}

export function clearThreads(): void {
  localStorage.removeItem(THREADS_STORAGE_KEY);
}
