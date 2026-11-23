import type { ActiveSubjectCard, ChatMessage } from '../components/ChatHome';

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  formValues: Record<string, { value: string; isAi: boolean }>;
}

const THREADS_STORAGE_KEY = 'formbuddy_chat_threads_v1';

export function createSeedThread(): ChatThread {
  return {
    id: 'thread-demo-fellowship',
    title: 'Future Innovators Fellowship',
    updatedAt: Date.now(),
    activeCard: {
      title: 'Future Innovators Fellowship',
      domain: 'innovators.org/fellowship',
      filledCount: 9,
      totalCount: 11,
    },
    formValues: {},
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
    formValues: {},
  };
}

export function loadThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [createSeedThread()];
    const parsed = JSON.parse(raw) as ChatThread[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [createSeedThread()];
  } catch {
    return [createSeedThread()];
  }
}

export function saveThreads(threads: ChatThread[]): void {
  localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads));
}

export function clearThreads(): void {
  localStorage.removeItem(THREADS_STORAGE_KEY);
}
