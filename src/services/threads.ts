import type { ActiveSubjectCard, ChatMessage } from '../components/ChatHome';
import type { PracticeFormId } from '../types/copilot';
import type { VaultOverwriteConflict } from './vault';

export interface PendingMissingField {
  selector: string;
  fieldNumber?: number;
  label: string;
  isSecure: boolean;
}

export interface PersistedFieldChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  filledValue?: string;
  previousValue?: string;
  suggestedChips?: string[];
  conflict?: VaultOverwriteConflict;
  conflictResolved?: 'kept' | 'replaced';
  peekedOld?: boolean;
  savedLabel?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  formValues: Record<string, { value: string; isAi: boolean }>;
  fieldChats?: Record<string, PersistedFieldChatMessage[]>;
  draft: string;
  pendingMissingFields?: PendingMissingField[];
}

const THREADS_STORAGE_KEY = 'formbuddy_chat_threads_v2';

export function createPracticeThread(kind: PracticeFormId = 'scholarship'): ChatThread {
  const isScholarship = kind === 'scholarship';
  const title = isScholarship
    ? 'Meridian STEM & Leadership Scholarship (Practice)'
    : 'BrightPath Summer Internship (Practice)';
  const domain = isScholarship
    ? 'meridianscholars.org/apply'
    : 'careers.brightpath.io/internships';

  return {
    id: `thread-practice-${kind}-${Date.now()}`,
    title: isScholarship ? 'Meridian Scholarship (Practice)' : 'BrightPath Internship (Practice)',
    updatedAt: Date.now(),
    activeCard: {
      title,
      domain,
      practiceFormId: kind,
      isPractice: true,
      filledCount: 0,
      totalCount: 0,
    },
    formValues: {},
    fieldChats: {},
    draft: '',
    messages: [
      {
        id: `practice-intro-${Date.now()}`,
        role: 'assistant',
        text: isScholarship
          ? 'Practice scholarship ready! Try auto-filling standard info, exploring the FERPA plain-English explainer, triggering a conditional question, catching the transcript upload, and drafting the essay.'
          : 'Practice internship application ready! Test instant auto-fill, the Work Authorization plain-English helper, resume upload tracking, and short-answer Q&A drafting.',
        linkPreview: { title, domain },
        ctaLabel: 'Open Practice Form',
        quickFillLabel: 'Open & Auto-Fill Now',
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
    fieldChats: {},
    draft: '',
  };
}

export function loadThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [createBlankThread()];
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [createBlankThread()];
    return parsed.map((t) => ({
      ...t,
      draft: typeof t.draft === 'string' ? t.draft : '',
      fieldChats: t.fieldChats && typeof t.fieldChats === 'object' ? t.fieldChats : {},
    }));
  } catch {
    return [createBlankThread()];
  }
}

export function saveThreads(threads: ChatThread[]): void {
  try {
    localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads));
  } catch {
    // ignore
  }
}

export function clearThreads(): void {
  try {
    localStorage.removeItem(THREADS_STORAGE_KEY);
    localStorage.removeItem('formbuddy_chat_threads_v1');
  } catch {
    // ignore
  }
}
