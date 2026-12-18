import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Link2,
  ListChecks,
  Lock,
  Paperclip,
  Plus,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Timer,
  UserRound,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useProjectedProgress } from '../hooks/useProjectedProgress';
import { hapticSnap, hapticWarning } from '../services/androidFeel';
import type { ProposedAction, SavedInfoItem } from '../services/chatRouter';
import { copyScholarshipGroupShare } from '../services/groupShare';
import { detectSensitivePii } from '../services/piiGuard';
import { FormFillaMascot } from './FormFillaMascot';
import { InlineConfirmCard, type EditableConfirmRow } from './InlineConfirmCard';
import { hasStreamedMessage, isFreshMessageId, MarkdownMessage } from './MarkdownMessage';

export interface ChatMessageConfirmCard {
  mode: 'save_info' | 'prefill_plan' | 'form_apply' | 'prep_sprint';
  isSecure?: boolean;
  title: string;
  subtitle?: string;
  rows: EditableConfirmRow[];
  remainingLabels?: string[];
  remainingFields?: Array<{ selector: string; label: string; isSecure: boolean }>;
  status: 'pending' | 'confirmed' | 'dismissed';
  formUrl?: string;
}

export interface ChatMessagePiiIntercept {
  rawText: string;
  reasons: string[];
  status: 'pending' | 'saved_secure' | 'sent_anyway' | 'cancelled';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imagePreviewUrl?: string;
  linkPreview?: {
    title: string;
    domain: string;
  };
  ctaLabel?: string;
  quickFillLabel?: string;
  hasLinkActions?: boolean;
  hasSecurePrompt?: boolean;
  savedItems?: SavedInfoItem[];
  suggestedChips?: string[];
  proposedAction?: ProposedAction;
  proposedActionStatus?: 'pending' | 'approved' | 'declined';
  confirmCard?: ChatMessageConfirmCard;
  piiIntercept?: ChatMessagePiiIntercept;
  prepSprintPresets?: string[];
}

export interface ActiveSubjectCard {
  title: string;
  domain: string;
  url?: string;
  filledCount: number;
  totalCount: number;
  lastOpenedAt?: number;
}

export function getSubjectCardKey(card: { url?: string; domain: string }): string {
  return (card.url || card.domain).trim().toLowerCase().replace(/\/+$/, '');
}

export interface SecureEntryInput {
  label: string;
  value: string;
  saveToVault: boolean;
}

export interface StructuredEntryInput {
  selector?: string;
  label: string;
  value: string;
  saveToVault: boolean;
}

interface ChatHomeProps {
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  activeCards?: ActiveSubjectCard[];
  openTabUrl?: string;
  draft: string;
  isThinking: boolean;
  pendingSecureLabels?: string[];
  pendingNormalFields?: Array<{ selector: string; label: string }>;
  onDraftChange: (value: string) => void;
  onSendMessage: (text: string) => void;
  onSubmitSecureEntries: (entries: SecureEntryInput[]) => void;
  onSubmitStructuredEntries?: (entries: StructuredEntryInput[]) => void;
  onOpenSubjectCard: (autoFill?: boolean, cardKey?: string) => void;
  onUploadScreenshot: (file: File) => void;
  onApproveAction: (msgId: string, action: ProposedAction) => void;
  onDeclineAction: (msgId: string) => void;
  onConfirmInlineCard?: (msgId: string, rows: EditableConfirmRow[], saveToMyInfo?: boolean) => void;
  onFillHereInChat?: (msgId: string, rows: EditableConfirmRow[]) => void;
  onDismissInlineCard?: (msgId: string) => void;
  onPiiIntercept?: (rawText: string, reasons: string[]) => void;
  onPiiAction?: (
    msgId: string,
    action: 'secure' | 'send_anyway' | 'cancel',
    rawText: string
  ) => void;
  onParseSecureText?: (rawText: string) => void;
  onStartFillInChat?: () => void;
  hasCustomVault?: boolean;
  activeProfileName?: string;
  isDefaultProfile?: boolean;
  onOpenMyInfo?: () => void;
  onOpenTutorial?: () => void;
  onStartPrepSprint?: (topic?: string) => void;
}

interface StarterSuggestion {
  tag: string;
  label: string;
  prompt: string;
  action: 'draft' | 'send' | 'secure';
}

const STARTER_SUGGESTIONS: StarterSuggestion[] = [
  {
    tag: 'Try saving info',
    label: '“Remember my name as John Doe, firstname: John, surname: Doe”',
    prompt: 'Remember my name as John Doe, firstname: John, surname: Doe',
    action: 'draft',
  },
  {
    tag: 'Generate with AI',
    label: '“Based on my details, give me my ATS-friendly CV”',
    prompt: 'Based on my details, give me an ATS-friendly CV',
    action: 'send',
  },
  {
    tag: 'Save academic details',
    label: '“My university is MIT, major is Computer Science, GPA is 3.92”',
    prompt: 'My university is MIT, major is Computer Science, GPA is 3.92',
    action: 'draft',
  },
  {
    tag: 'On-device private info',
    label: '“Lock sensitive details like card or ID numbers privately on-device”',
    prompt: '',
    action: 'secure',
  },
  {
    tag: 'Quick check',
    label: '“What details do I have saved in this profile?”',
    prompt: 'show my saved info',
    action: 'send',
  },
  {
    tag: 'Essay helper',
    label: '“Draft a 3-sentence scholarship bio using my saved background”',
    prompt: 'Draft a 3-sentence scholarship bio using my saved background',
    action: 'send',
  },
  {
    tag: 'Test a live form',
    label: '“Paste https://httpbin.org/forms/post to test Laser Fill live”',
    prompt: 'https://httpbin.org/forms/post',
    action: 'send',
  },
  {
    tag: 'Update a detail',
    label: '“Update my email to maya.chen@stanford.edu (keep old one backed up)”',
    prompt: 'Update my email to maya.chen@stanford.edu',
    action: 'draft',
  },
];

export const ChatHome: React.FC<ChatHomeProps> = ({
  messages,
  activeCard,
  activeCards,
  openTabUrl,
  draft,
  isThinking,
  pendingSecureLabels = [],
  pendingNormalFields = [],
  onDraftChange,
  onSendMessage,
  onSubmitSecureEntries,
  onSubmitStructuredEntries,
  onOpenSubjectCard,
  onUploadScreenshot,
  onApproveAction,
  onDeclineAction,
  onConfirmInlineCard,
  onFillHereInChat,
  onDismissInlineCard,
  onPiiIntercept,
  onPiiAction,
  onParseSecureText,
  onStartFillInChat,
  hasCustomVault = true,
  activeProfileName = 'Default',
  isDefaultProfile = true,
  onOpenMyInfo,
  onOpenTutorial,
  onStartPrepSprint,
}) => {
  const [localDraft, setLocalDraft] = useState(draft ?? '');
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalDraft(draft ?? '');
  }, [draft]);

  const [secureMode, setSecureMode] = useState(false);
  const [secureQuickText, setSecureQuickText] = useState('');
  const [structuredMode, setStructuredMode] = useState(false);
  const [structuredRows, setStructuredRows] = useState<
    Array<{ selector?: string; label: string; value: string }>
  >([{ label: '', value: '' }]);
  const [structuredSaveToVault, setStructuredSaveToVault] = useState(true);
  const [disclaimerDismissed, setDisclaimerDismissed] = useState(false);
  const [streamDoneIds, setStreamDoneIds] = useState<Record<string, boolean>>({});
  const [carouselIdx, setCarouselIdx] = useState<number>(() =>
    Math.floor(Math.random() * STARTER_SUGGESTIONS.length)
  );
  const [carouselDir, setCarouselDir] = useState<'next' | 'prev'>('next');
  const [carouselPaused, setCarouselPaused] = useState(false);

  useEffect(() => {
    if (messages.length === 0) {
      setCarouselIdx(Math.floor(Math.random() * STARTER_SUGGESTIONS.length));
    }
  }, [messages.length]);

  useEffect(() => {
    if (messages.length > 0 || carouselPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setCarouselDir('next');
      setCarouselIdx((prev) => (prev + 1) % STARTER_SUGGESTIONS.length);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [messages.length, carouselPaused]);

  const stepCarousel = (delta: 1 | -1) => {
    hapticSnap();
    setCarouselDir(delta === 1 ? 'next' : 'prev');
    setCarouselIdx(
      (prev) => (prev + delta + STARTER_SUGGESTIONS.length) % STARTER_SUGGESTIONS.length
    );
  };

  const activeSuggestion = STARTER_SUGGESTIONS[carouselIdx];
  const [secureRows, setSecureRows] = useState<Array<{ label: string; value: string }>>([
    { label: '', value: '' },
  ]);
  const [secureSaveToVault, setSecureSaveToVault] = useState(true);
  const [piiWarning, setPiiWarning] = useState<{ text: string; reasons: string[] } | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [sharedMsgId, setSharedMsgId] = useState<string | null>(null);

  const handleCopyReply = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      hapticSnap();
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId((cur) => (cur === msgId ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleSpeak = (msgId: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanSpeech = text.replace(/[*_`>#]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    const utter = new SpeechSynthesisUtterance(cleanSpeech);
    utter.onend = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    utter.onerror = () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utter);
  };

  const handleShareLinkReply = async (msg: ChatMessage) => {
    if (!msg.linkPreview) return;
    const url = activeCard?.url || `https://${msg.linkPreview.domain}`;
    const ok = await copyScholarshipGroupShare({ title: msg.linkPreview.title, url });
    if (ok) {
      hapticSnap();
      setSharedMsgId(msg.id);
      window.setTimeout(() => setSharedMsgId((cur) => (cur === msg.id ? null : cur)), 2200);
    }
  };

  useEffect(() => {
    if (messages.length === 0) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const openSecureMode = (prefillLabel?: string) => {
    setPiiWarning(null);
    setStructuredMode(false);
    setSecureMode(true);
    setSecureRows((prev) => {
      if (prefillLabel) {
        return [{ label: prefillLabel, value: '' }];
      }
      if (prev.length === 1 && !prev[0].label && !prev[0].value && pendingSecureLabels.length > 0) {
        return pendingSecureLabels.slice(0, 3).map((lbl) => ({ label: lbl, value: '' }));
      }
      return prev;
    });
  };

  const openStructuredMode = () => {
    setPiiWarning(null);
    setSecureMode(false);
    setStructuredMode(true);
    if (pendingNormalFields.length > 0) {
      setStructuredRows(
        pendingNormalFields.slice(0, 8).map((f) => ({
          selector: f.selector,
          label: f.label,
          value: '',
        }))
      );
    } else {
      setStructuredRows([
        { label: '', value: '' },
        { label: '', value: '' },
      ]);
    }
  };

  const handleStructuredSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = structuredRows
      .map((r) => ({
        selector: r.selector,
        label: r.label.trim(),
        value: r.value.trim(),
        saveToVault: structuredSaveToVault,
      }))
      .filter((r) => r.label.length > 0 && r.value.length > 0);

    if (valid.length === 0) return;
    onSubmitStructuredEntries?.(valid);
    setStructuredRows([{ label: '', value: '' }]);
    setStructuredMode(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = localDraft.trim();
    if (!trimmed || isThinking) return;

    // On-device PII guardrail before sending normal chat text to AI
    const pii = detectSensitivePii(trimmed);
    if (pii.isSuspicious) {
      hapticWarning();
      if (onPiiIntercept) {
        setPiiWarning(null);
        setLocalDraft('');
        onDraftChange('');
        onPiiIntercept(trimmed, pii.reasons);
      } else {
        setPiiWarning({ text: trimmed, reasons: pii.reasons });
      }
      return;
    }

    setPiiWarning(null);
    setLocalDraft('');
    onDraftChange('');
    onSendMessage(trimmed);
  };

  const handleSecureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = secureRows
      .map((r) => ({
        label: r.label.trim(),
        value: r.value.trim(),
        saveToVault: secureSaveToVault,
      }))
      .filter((r) => r.label.length > 0 && r.value.length > 0);

    if (valid.length === 0) return;

    onSubmitSecureEntries(valid);
    setSecureRows([{ label: '', value: '' }]);
    setSecureMode(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadScreenshot(file);
      e.target.value = '';
    }
  };

  const handleQuickChip = (chip: string) => {
    if (/my info/i.test(chip) && onOpenMyInfo) {
      onOpenMyInfo();
      return;
    }
    if (/open|card|form|review|question/i.test(chip) && activeCard) {
      onOpenSubjectCard(false);
      return;
    }
    if (/fill.*right now/i.test(chip) && activeCard) {
      onOpenSubjectCard(true);
      return;
    }
    if (/paste a scholarship/i.test(chip)) {
      onSendMessage('https://innovators.org/fellowship — Can you help me apply to this?');
      return;
    }
    onSendMessage(chip);
  };

  const handleApproveCardAction = (msgId: string, action: ProposedAction) => {
    hapticSnap();
    if (action.type === 'open_secure_mode') {
      openSecureMode(action.labels?.[0]);
    }
    onApproveAction(msgId, action);
  };

  const continueStripRef = useRef<HTMLDivElement | null>(null);
  const continueCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [stripCanLeft, setStripCanLeft] = useState(false);
  const [stripCanRight, setStripCanRight] = useState(false);

  const thinkingProgress = useProjectedProgress(
    isThinking,
    ['Understanding your message…', 'Checking your saved profile…', 'RapidFill Owl preparing reply…'],
    2600
  );

  const normalizedOpenTabKey = React.useMemo(() => {
    if (!openTabUrl) return '';
    return openTabUrl.split('#')[0].split('?')[0].trim().toLowerCase().replace(/\/+$/, '');
  }, [openTabUrl]);

  const isCardLiveTab = React.useCallback(
    (card: ActiveSubjectCard) => {
      if (!normalizedOpenTabKey) return false;
      const cardUrlNorm = (card.url || '').split('#')[0].split('?')[0].trim().toLowerCase().replace(/\/+$/, '');
      if (cardUrlNorm && cardUrlNorm === normalizedOpenTabKey) return true;
      const cardDom = card.domain.trim().toLowerCase().replace(/\/+$/, '');
      return Boolean(cardDom && normalizedOpenTabKey.includes(cardDom));
    },
    [normalizedOpenTabKey]
  );

  const sortedContinueCards = React.useMemo(() => {
    const byKey = new Map<string, ActiveSubjectCard>();
    const raw = [...(activeCards ?? []), ...(activeCard ? [activeCard] : [])];
    for (const c of raw) {
      const k = getSubjectCardKey(c);
      const prev = byKey.get(k);
      if (!prev || (c.lastOpenedAt ?? 0) >= (prev.lastOpenedAt ?? 0)) {
        byKey.set(k, c);
      }
    }
    return Array.from(byKey.values()).sort(
      (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)
    );
  }, [activeCards, activeCard]);

  const updateContinueScrollArrows = React.useCallback(() => {
    const el = continueStripRef.current;
    if (!el) return;
    setStripCanLeft(el.scrollLeft > 6);
    setStripCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 6);
  }, []);

  useEffect(() => {
    updateContinueScrollArrows();
    const timer = window.setTimeout(updateContinueScrollArrows, 180);
    window.addEventListener('resize', updateContinueScrollArrows);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', updateContinueScrollArrows);
    };
  }, [sortedContinueCards.length, updateContinueScrollArrows]);

  // Auto-scroll smoothly to the card matching the user's currently open browser tab!
  useEffect(() => {
    if (!normalizedOpenTabKey || sortedContinueCards.length <= 1) return;
    const match = sortedContinueCards.find((c) => isCardLiveTab(c));
    if (!match) return;
    const node = continueCardRefs.current[getSubjectCardKey(match)];
    if (!node) return;
    const timer = window.setTimeout(() => {
      node.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      window.setTimeout(updateContinueScrollArrows, 320);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [normalizedOpenTabKey, sortedContinueCards, isCardLiveTab, updateContinueScrollArrows]);

  const scrollContinueStrip = (delta: number) => {
    const el = continueStripRef.current;
    if (!el) return;
    hapticSnap();
    el.scrollBy({ left: delta, behavior: 'smooth' });
    window.setTimeout(updateContinueScrollArrows, 260);
  };

  const handleClipboardImagePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          hapticSnap();
          onUploadScreenshot(file);
          return;
        }
      }
    }
  };

  return (
    <div className="chat-screen screen-enter" onPaste={handleClipboardImagePaste}>
      {/* High-Contrast Scrollable Multi-Application "Continue with ..." Strip (PC arrows + wheel + pulsing Live Tab cue!) */}
      {sortedContinueCards.length > 0 && (
        <div className="continue-strip-shell">
          {sortedContinueCards.length > 1 && stripCanLeft && (
            <button
              type="button"
              className="continue-scroll-btn left"
              aria-label="Scroll applications left"
              title="Previous application"
              onClick={() => scrollContinueStrip(-260)}
            >
              <ChevronLeft size={16} />
            </button>
          )}

          <div
            ref={continueStripRef}
            className={`continue-cards-strip ${sortedContinueCards.length > 1 ? 'has-multiple' : ''}`}
            role="region"
            aria-label="Continue your applications"
            onScroll={updateContinueScrollArrows}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && continueStripRef.current) {
                continueStripRef.current.scrollLeft += e.deltaY;
                updateContinueScrollArrows();
              }
            }}
          >
            {sortedContinueCards.map((card, idx) => {
              const cardKey = getSubjectCardKey(card);
              const pct =
                card.totalCount > 0
                  ? Math.min(100, Math.round((card.filledCount / card.totalCount) * 100))
                  : 0;
              const isComplete = card.totalCount > 0 && card.filledCount >= card.totalCount;
              const isLive = isCardLiveTab(card);
              return (
                <div
                  key={cardKey}
                  ref={(node) => {
                    continueCardRefs.current[cardKey] = node;
                  }}
                  className={`continue-app-card ${idx === 0 ? 'is-latest' : ''} ${
                    isLive ? 'is-live-tab' : ''
                  }`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    hapticSnap();
                    onOpenSubjectCard(false, cardKey);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      hapticSnap();
                      onOpenSubjectCard(false, cardKey);
                    }
                  }}
                >
                  <div className="continue-app-avatar">
                    <FormFillaMascot size={38} mood={isComplete ? 'celebrate' : 'idle'} />
                  </div>
                  <div className="continue-app-info">
                    <div className="continue-app-kicker-row">
                      <span className="continue-app-kicker">Continue with</span>
                      {isLive && (
                        <span className="live-tab-pill">
                          <span className="live-tab-dot" aria-hidden="true" />
                          <span>Open tab</span>
                        </span>
                      )}
                    </div>
                    <div className="continue-app-title">{card.title}</div>
                    <div className="continue-app-meta">
                      <span>
                        {card.totalCount > 0
                          ? `${card.filledCount}/${card.totalCount} filled`
                          : 'Ready to fill'}
                      </span>
                      {card.totalCount > 0 && (
                        <div className="continue-app-progress-track">
                          <div
                            className="continue-app-progress-fill"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="continue-app-arrow" aria-hidden="true">
                    <ArrowRight size={17} />
                  </span>
                </div>
              );
            })}
          </div>

          {sortedContinueCards.length > 1 && stripCanRight && (
            <button
              type="button"
              className="continue-scroll-btn right"
              aria-label="Scroll applications right"
              title="Next application"
              onClick={() => scrollContinueStrip(260)}
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      )}

      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="empty-hero">
            <div className="duo-hero-mascot">
              <FormFillaMascot size={108} mood="idle" />
            </div>
            <h1>What are we applying for?</h1>
            <p>
              Paste any scholarship or job link below — we&apos;ll fill it together, one calm step at a time.
            </p>

            <div className="duo-hero-actions">
              {!hasCustomVault ? (
                <button
                  type="button"
                  className="duo-primary-btn hero-stagger-1"
                  onClick={() => {
                    hapticSnap();
                    if (onOpenTutorial) {
                      onOpenTutorial();
                    } else {
                      onDraftChange('My name is ');
                      composerInputRef.current?.focus();
                    }
                  }}
                >
                  <Sparkles size={18} />
                  <span>I&apos;m New — Set Up My Info</span>
                  <ArrowRight size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  className="duo-primary-btn hero-stagger-1"
                  onClick={() =>
                    onSendMessage('https://innovators.org/fellowship')
                  }
                >
                  <Link2 size={18} />
                  <span>Try Demo Scholarship</span>
                  <ArrowRight size={18} />
                </button>
              )}

              <div
                className="suggestion-carousel hero-stagger-2"
                aria-label="Suggested prompts"
                onMouseEnter={() => setCarouselPaused(true)}
                onMouseLeave={() => setCarouselPaused(false)}
                onFocus={() => setCarouselPaused(true)}
                onBlur={() => setCarouselPaused(false)}
              >
                <button
                  type="button"
                  className="carousel-nav-btn"
                  aria-label="Previous suggestion"
                  onClick={() => stepCarousel(-1)}
                >
                  <ChevronLeft size={17} />
                </button>

                <button
                  key={`${carouselIdx}-${carouselDir}`}
                  type="button"
                  className={`starter-prompt-card carousel-slide-${carouselDir}`}
                  onClick={() => {
                    if (activeSuggestion.action === 'secure') {
                      openSecureMode();
                    } else if (activeSuggestion.action === 'send') {
                      onSendMessage(activeSuggestion.prompt);
                    } else {
                      onDraftChange(activeSuggestion.prompt);
                      composerInputRef.current?.focus();
                    }
                  }}
                >
                  <div className="carousel-card-top">
                    <span className="starter-prompt-tag">{activeSuggestion.tag}</span>
                    <span className="carousel-counter">
                      {carouselIdx + 1} / {STARTER_SUGGESTIONS.length}
                    </span>
                  </div>
                  <span>{activeSuggestion.label}</span>
                </button>

                <button
                  type="button"
                  className="carousel-nav-btn"
                  aria-label="Next suggestion"
                  onClick={() => stepCarousel(1)}
                >
                  <ChevronRight size={17} />
                </button>
              </div>

              <div className="duo-quiet-links hero-stagger-4">
                {!hasCustomVault && (
                  <>
                    <button
                      type="button"
                      className="duo-quiet-btn"
                      onClick={() => onSendMessage('https://innovators.org/fellowship')}
                    >
                      <Link2 size={14} />
                      <span>Try demo</span>
                    </button>
                    <span className="duo-quiet-dot" aria-hidden="true">•</span>
                  </>
                )}
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => {
                    hapticSnap();
                    onStartPrepSprint?.();
                  }}
                >
                  <Timer size={14} />
                  <span>Prep Sprint</span>
                </button>
                <span className="duo-quiet-dot" aria-hidden="true">•</span>
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={14} />
                  <span>Scan a flyer</span>
                </button>
                <span className="duo-quiet-dot" aria-hidden="true">•</span>
                <button
                  type="button"
                  className="duo-quiet-btn"
                  onClick={() => {
                    onDraftChange('My name is ');
                    window.setTimeout(() => composerInputRef.current?.focus(), 40);
                  }}
                >
                  <UserRound size={14} />
                  <span>Tell me about you</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg, msgIndex) => {
            const isLatestMessage = msgIndex === messages.length - 1;
            const willStream =
              msg.role === 'assistant' &&
              isLatestMessage &&
              !hasStreamedMessage(msg.id) &&
              isFreshMessageId(msg.id) &&
              msg.text.trim().split(/\s+/).length > 1;
            const isPostTextReady = !willStream || Boolean(streamDoneIds[msg.id]);

            return (
            <div key={msg.id} className={`msg-row ${msg.role}`}>
              <div className="msg-bubble">
                {msg.role === 'assistant' && msg.linkPreview && (
                  <div className="link-detected-pill" role="note">
                    <Link2 size={12} />
                    <span>Link detected</span>
                  </div>
                )}

                {msg.linkPreview && (
                  <div
                    className="link-preview-chip"
                    role="button"
                    tabIndex={0}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onOpenSubjectCard(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard(false);
                    }}
                  >
                    <strong>{msg.linkPreview.title}</strong>
                    <span>{msg.linkPreview.domain}</span>
                  </div>
                )}

                {msg.role === 'assistant' ? (
                  <MarkdownMessage
                    content={msg.text}
                    streamKey={isLatestMessage ? msg.id : undefined}
                    onStreamTick={() => endRef.current?.scrollIntoView({ behavior: 'auto' })}
                    onStreamComplete={() =>
                      setStreamDoneIds((prev) => (prev[msg.id] ? prev : { ...prev, [msg.id]: true }))
                    }
                  />
                ) : (
                  <>
                    {msg.imagePreviewUrl && (
                      <img
                        src={msg.imagePreviewUrl}
                        alt="Uploaded screenshot preview"
                        className="chat-image-thumb"
                      />
                    )}
                    <div style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{msg.text}</div>
                  </>
                )}

                {isPostTextReady && (
                  <div className={willStream ? 'reveal-after-text' : undefined}>

                {msg.savedItems && msg.savedItems.length > 0 && !msg.confirmCard && (
                  <div className="saved-pills-wrap">
                    {msg.savedItems.map((item) => (
                      <span key={item.key} className="saved-info-pill">
                        <Check size={12} /> Saved {item.label}: {item.value}
                      </span>
                    ))}
                  </div>
                )}

                {msg.prepSprintPresets && msg.prepSprintPresets.length > 0 && (
                  <div className="prep-sprint-presets">
                    {msg.prepSprintPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="prep-preset-chip"
                        disabled={isThinking}
                        onClick={() => {
                          hapticSnap();
                          onStartPrepSprint?.(preset);
                        }}
                      >
                        ⚡ {preset}
                      </button>
                    ))}
                  </div>
                )}

                {msg.confirmCard && (
                  <InlineConfirmCard
                    mode={msg.confirmCard.mode}
                    isSecure={msg.confirmCard.isSecure}
                    title={msg.confirmCard.title}
                    subtitle={msg.confirmCard.subtitle}
                    initialRows={msg.confirmCard.rows}
                    remainingLabels={msg.confirmCard.remainingLabels}
                    status={msg.confirmCard.status}
                    onConfirm={(rows, saveToMyInfo) => {
                      hapticSnap();
                      onConfirmInlineCard?.(msg.id, rows, saveToMyInfo);
                    }}
                    onFillHereInChat={
                      msg.confirmCard.mode === 'prefill_plan'
                        ? (rows) => {
                            hapticSnap();
                            onFillHereInChat?.(msg.id, rows);
                          }
                        : undefined
                    }
                    onDismiss={() => onDismissInlineCard?.(msg.id)}
                    onSecondaryOpen={
                      msg.confirmCard.mode === 'prefill_plan'
                        ? () => onOpenSubjectCard(false)
                        : undefined
                    }
                  />
                )}

                {msg.piiIntercept && (
                  <div className="inline-confirm-card is-secure">
                    <div className="inline-confirm-head">
                      <ShieldAlert size={15} color="#d97706" />
                      <strong>Held on-device ({msg.piiIntercept.reasons.join(', ')})</strong>
                    </div>
                    <p className="inline-confirm-sub">
                      This looks like sensitive info, so I paused before sending it to AI. Want to
                      parse &amp; lock it locally instead?
                    </p>
                    {msg.piiIntercept.status === 'pending' ? (
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="ic-confirm-btn secure"
                          onClick={() => {
                            hapticSnap();
                            onPiiAction?.(msg.id, 'secure', msg.piiIntercept!.rawText);
                          }}
                        >
                          <Lock size={14} />
                          <span>Save Privately On-Device</span>
                        </button>
                        <button
                          type="button"
                          className="ic-secondary-btn"
                          onClick={() =>
                            onPiiAction?.(msg.id, 'send_anyway', msg.piiIntercept!.rawText)
                          }
                        >
                          <span>Send to AI Anyway</span>
                        </button>
                        <button
                          type="button"
                          className="ic-skip-btn"
                          onClick={() =>
                            onPiiAction?.(msg.id, 'cancel', msg.piiIntercept!.rawText)
                          }
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="inline-confirm-dismissed">
                        <span>
                          {msg.piiIntercept.status === 'saved_secure'
                            ? '🔒 Moved to on-device Ultra-Secure Review below.'
                            : msg.piiIntercept.status === 'sent_anyway'
                              ? 'Sent to AI as requested.'
                              : 'Cancelled — nothing was sent.'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {msg.proposedAction && (
                  <div className="action-approval-card">
                    <div className="action-approval-head">
                      <Sparkles size={13} />
                      <span>FormBuddy requests approval</span>
                    </div>
                    <div className="action-approval-detail">
                      {msg.proposedAction.type === 'create_form_link' ? (
                        <>
                          <strong>Create clickable form link</strong>
                          <span className="action-approval-url">
                            {msg.proposedAction.domain || msg.proposedAction.url}
                          </span>
                        </>
                      ) : msg.proposedAction.type === 'open_active_form' ? (
                        <strong>
                          {msg.proposedAction.auto_fill
                            ? 'Open & auto-fill your active form'
                            : 'Open your active form'}
                        </strong>
                      ) : msg.proposedAction.type === 'open_my_info' ? (
                        <strong>Open your saved My Info vault</strong>
                      ) : (
                        <strong>Open on-device Ultra-Secure Mode</strong>
                      )}
                    </div>

                    {msg.proposedActionStatus === 'approved' ? (
                      <div className="action-approval-status approved">
                        <Check size={13} />
                        <span>Approved</span>
                      </div>
                    ) : msg.proposedActionStatus === 'declined' ? (
                      <div className="action-approval-status declined">
                        <X size={13} />
                        <span>Cancelled</span>
                      </div>
                    ) : (
                      <div className="action-approval-btns">
                        <button
                          type="button"
                          className="action-approval-btn approve"
                          data-haptic="custom"
                          onClick={() => handleApproveCardAction(msg.id, msg.proposedAction!)}
                        >
                          <Check size={15} style={{ flexShrink: 0 }} />
                          <span>
                            {msg.proposedAction.type === 'open_secure_mode'
                              ? 'Open Ultra-Secure'
                              : 'Approve'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="action-approval-btn decline"
                          onClick={() => onDeclineAction(msg.id)}
                        >
                          <X size={15} style={{ flexShrink: 0 }} />
                          <span>Decline</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {msg.hasLinkActions && (
                  <div className="link-dual-actions link-action-split">
                    <button
                      type="button"
                      className="fill-in-chat-secondary-btn"
                      onClick={() => {
                        hapticSnap();
                        onStartFillInChat?.();
                      }}
                    >
                      <Sparkles size={15} />
                      <span>Fill in Chat</span>
                    </button>
                    <button
                      type="button"
                      className="laser-fill-primary-btn"
                      onClick={() => {
                        hapticSnap();
                        onOpenSubjectCard(true);
                      }}
                    >
                      <Zap size={16} />
                      <span>Laser Fill</span>
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}

                {msg.ctaLabel && (() => {
                  const normalizedCta =
                    msg.ctaLabel === 'Open Link' ? 'Open Form Window' : msg.ctaLabel;
                  const normalizedQuick =
                    msg.quickFillLabel === 'Fill my form right now'
                      ? 'Auto-Fill & Chat with Pip'
                      : msg.quickFillLabel;
                  return (
                    <div className="link-dual-actions">
                      {normalizedQuick && (
                        <button
                          type="button"
                          className="card-cta-btn"
                          style={{ marginTop: 0 }}
                          onClick={() => onOpenSubjectCard(true)}
                        >
                          <Zap size={16} />
                          <span>{normalizedQuick}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className={normalizedQuick ? 'card-secondary-btn' : 'card-cta-btn'}
                        style={{ marginTop: 0 }}
                        onClick={() => onOpenSubjectCard(false)}
                      >
                        <Link2 size={15} />
                        <span>{normalizedCta}</span>
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  );
                })()}

                {msg.hasSecurePrompt && (
                  <button
                    type="button"
                    className="card-cta-btn"
                    style={{
                      marginTop: 8,
                      background: '#0f172a',
                      color: '#ffffff',
                    }}
                    onClick={() => openSecureMode()}
                  >
                    <Lock size={14} />
                    <span>Open Ultra-Secure Mode</span>
                  </button>
                )}
                  </div>
                )}
              </div>

              {msg.role === 'assistant' && isPostTextReady && (
                <div className={`reply-action-bar ${willStream ? 'reveal-after-text' : ''}`}>
                  <button
                    type="button"
                    className={`reply-action-btn ${copiedMsgId === msg.id ? 'active' : ''}`}
                    title="Copy reply"
                    onClick={() => void handleCopyReply(msg.id, msg.text)}
                  >
                    {copiedMsgId === msg.id ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    className={`reply-action-btn ${speakingMsgId === msg.id ? 'active' : ''}`}
                    title={speakingMsgId === msg.id ? 'Stop reading' : 'Read aloud'}
                    onClick={() => handleToggleSpeak(msg.id, msg.text)}
                  >
                    {speakingMsgId === msg.id ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    <span>{speakingMsgId === msg.id ? 'Stop' : 'Read'}</span>
                  </button>

                  {msg.linkPreview && (
                    <button
                      type="button"
                      className={`reply-action-btn ${sharedMsgId === msg.id ? 'active' : ''}`}
                      title="Copy scholarship card for WhatsApp/Discord group"
                      onClick={() => void handleShareLinkReply(msg)}
                    >
                      {sharedMsgId === msg.id ? <Check size={14} /> : <Share2 size={14} />}
                      <span>{sharedMsgId === msg.id ? 'Shared!' : 'Share'}</span>
                    </button>
                  )}
                </div>
              )}

              {msg.role === 'assistant' &&
                isPostTextReady &&
                msg.suggestedChips &&
                msg.suggestedChips.length > 0 && (
                <div className={`chat-chips-row ${willStream ? 'reveal-after-text' : ''}`}>
                  {msg.suggestedChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="chat-chip-btn"
                      onClick={() => handleQuickChip(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>
            );
          })
        )}

        {isThinking && (
          <div className="msg-row assistant">
            <div className="enlightened-progress-pill" role="status" aria-live="polite" style={{ maxWidth: 340 }}>
              <span className="enlightened-spinner" aria-hidden="true" />
              <div className="enlightened-progress-body">
                <div className="enlightened-progress-top">
                  <span>{thinkingProgress.stageText}</span>
                  <strong>{thinkingProgress.percent}%</strong>
                </div>
                <div className="enlightened-progress-track">
                  <div
                    className="enlightened-progress-fill"
                    style={{ width: `${thinkingProgress.percent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="composer-wrap">
        {!hasCustomVault && !disclaimerDismissed && !secureMode && !structuredMode && (
          <div className="offline-demo-disclaimer" role="note">
            <span className="odd-text">
              {isDefaultProfile ? (
                <>
                  Using demo info — chat naturally to save yours, or tap <strong>🔒</strong> for
                  private details.
                </>
              ) : (
                <>
                  No details saved in <strong>{activeProfileName}</strong> yet — tell me about you
                  to save yours, or tap <strong>🔒</strong> for private details.
                </>
              )}
            </span>
            <div className="odd-actions">
              {onOpenMyInfo && (
                <button type="button" className="odd-link-btn" onClick={onOpenMyInfo}>
                  My Info
                </button>
              )}
              <button
                type="button"
                className="odd-close-btn"
                aria-label="Dismiss disclaimer"
                onClick={() => setDisclaimerDismissed(true)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        {/* On-device PII Guardrail Warning Banner */}
        {piiWarning && (
          <div className="pii-warning-banner">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.78rem', lineHeight: 1.38 }}>
                <strong>Sensitive info detected ({piiWarning.reasons.join(', ')}).</strong>
                <div>Switch to Ultra-Secure Mode so raw values stay masked on-device and never touch AI.</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button
                type="button"
                className="pii-btn primary"
                onClick={() => {
                  openSecureMode(piiWarning.reasons[0]);
                  setLocalDraft('');
                  onDraftChange('');
                }}
              >
                <Lock size={12} />
                <span>Use Ultra-Secure Mode</span>
              </button>
              <button
                type="button"
                className="pii-btn"
                onClick={() => {
                  const text = piiWarning.text;
                  setPiiWarning(null);
                  setLocalDraft('');
                  onDraftChange('');
                  onSendMessage(text);
                }}
              >
                Send anyway
              </button>
              <button
                type="button"
                className="pii-btn"
                onClick={() => setPiiWarning(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {secureMode ? (
          <form className="secure-composer" onSubmit={handleSecureSubmit}>
            <div className="secure-composer-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Lock size={13} /> Ultra-Secure Inputs • Masked on-device (keys only to AI)
              </span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Exit secure mode"
                onClick={() => setSecureMode(false)}
                style={{ color: '#cbd5e1' }}
              >
                <X size={15} />
              </button>
            </div>

            {onParseSecureText && (
              <div className="secure-quick-parse">
                <input
                  type="text"
                  value={secureQuickText}
                  onChange={(e) => setSecureQuickText(e.target.value)}
                  placeholder="Quick paste: Card: 4111..., CVV: 123, Exp: 08/28"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && secureQuickText.trim()) {
                      e.preventDefault();
                      onParseSecureText(secureQuickText.trim());
                      setSecureQuickText('');
                      setSecureMode(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="secure-parse-btn"
                  disabled={!secureQuickText.trim()}
                  onClick={() => {
                    if (!secureQuickText.trim()) return;
                    onParseSecureText(secureQuickText.trim());
                    setSecureQuickText('');
                    setSecureMode(false);
                  }}
                >
                  Parse &amp; Review
                </button>
              </div>
            )}

            <div className="secure-rows">
              {secureRows.map((row, idx) => (
                <div key={idx} className="secure-kv-row">
                  <input
                    type="text"
                    placeholder="Field name (e.g. Passport No)"
                    value={row.label}
                    onChange={(e) =>
                      setSecureRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                      )
                    }
                  />
                  <input
                    type="password"
                    placeholder="Secret value"
                    value={row.value}
                    onChange={(e) =>
                      setSecureRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                      )
                    }
                  />
                  {secureRows.length > 1 && (
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label="Remove row"
                      onClick={() => setSecureRows((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ color: '#94a3b8' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="secure-composer-foot">
              <button
                type="button"
                className="secure-add-btn"
                onClick={() => setSecureRows((prev) => [...prev, { label: '', value: '' }])}
              >
                <Plus size={13} />
                <span>Add field</span>
              </button>

              <label className="secure-save-check">
                <input
                  type="checkbox"
                  checked={secureSaveToVault}
                  onChange={(e) => setSecureSaveToVault(e.target.checked)}
                />
                <span>Save locally</span>
              </label>

              <button
                type="submit"
                className="secure-submit-btn"
                disabled={!secureRows.some((r) => r.label.trim() && r.value.trim())}
              >
                <Lock size={12} />
                <span>Save Securely</span>
              </button>
            </div>
          </form>
        ) : structuredMode ? (
          <form className="secure-composer structured-composer" onSubmit={handleStructuredSubmit}>
            <div className="secure-composer-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <ListChecks size={14} /> Structured Input • Fill fields directly
              </span>
              <button
                type="button"
                className="mini-icon-btn"
                aria-label="Exit structured input"
                onClick={() => setStructuredMode(false)}
                style={{ color: '#475569' }}
              >
                <X size={15} />
              </button>
            </div>

            <div className="secure-rows">
              {structuredRows.map((row, idx) => (
                <div key={idx} className="secure-kv-row">
                  <input
                    type="text"
                    placeholder="Field name (e.g. City)"
                    value={row.label}
                    onChange={(e) =>
                      setStructuredRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                      )
                    }
                  />
                  <input
                    type="text"
                    placeholder={row.label ? `Type ${row.label}…` : 'Value'}
                    value={row.value}
                    onChange={(e) =>
                      setStructuredRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                      )
                    }
                  />
                  {structuredRows.length > 1 && (
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label="Remove row"
                      onClick={() => setStructuredRows((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ color: '#64748b' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="secure-composer-foot">
              <button
                type="button"
                className="secure-add-btn"
                onClick={() => setStructuredRows((prev) => [...prev, { label: '', value: '' }])}
              >
                <Plus size={13} />
                <span>Add field</span>
              </button>

              <label className="secure-save-check">
                <input
                  type="checkbox"
                  checked={structuredSaveToVault}
                  onChange={(e) => setStructuredSaveToVault(e.target.checked)}
                />
                <span>Save to My Info</span>
              </label>

              <button
                type="submit"
                className="secure-submit-btn"
                disabled={!structuredRows.some((r) => r.label.trim() && r.value.trim())}
              >
                <Check size={13} />
                <span>Apply</span>
              </button>
            </div>
          </form>
        ) : (
          <form className="composer-bar" onSubmit={handleSubmit}>
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Switch to Ultra-Secure Mode"
              title="Ultra-Secure Inputs (masked on-device, keys only sent to AI)"
              onClick={() => openSecureMode()}
              style={{ color: '#059669' }}
            >
              <Lock size={16} />
            </button>
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Open Structured Input"
              title="Structured Input (key-value fields)"
              onClick={openStructuredMode}
              style={{ color: '#4f46e5' }}
            >
              <ListChecks size={17} />
            </button>
            <input
              ref={composerInputRef}
              type="text"
              value={localDraft}
              onChange={(e) => {
                if (piiWarning) setPiiWarning(null);
                setLocalDraft(e.target.value);
              }}
              onBlur={() => {
                if (localDraft !== draft) onDraftChange(localDraft);
              }}
              placeholder="Paste link, screenshot (Ctrl+V), or type..."
            />
            <button
              type="button"
              className="composer-icon-btn"
              aria-label="Attach screenshot or photo"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={18} />
            </button>
            <button
              type="submit"
              className="composer-send-btn"
              disabled={!localDraft.trim() || isThinking}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
