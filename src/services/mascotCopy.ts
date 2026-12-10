import type { MascotMood } from '../components/FormFillaMascot';

export interface MascotBubbleState {
  stageKey: string;
  headline: string;
  subtext?: string;
  ctaLabel: string;
  mood: MascotMood;
}

export interface MascotCopyInput {
  hasAttemptedFill: boolean;
  isLoadingPage: boolean;
  isAiScanning: boolean;
  hoppingProgress?: { current: number; total: number; label: string } | null;
  filledCount: number;
  totalFields: number;
  remainingCount: number;
  electiveUncheckedCount?: number;
  focusedEmptyLabel?: string;
  focusedBoxNumber?: number;
}

/**
 * Generates warm, ADHD-friendly, gently celebratory micro-copy for Pip the Owl
 * based on exact form progress — never robotic, never cluttered.
 */
export function getMascotBubbleCopy(input: MascotCopyInput): MascotBubbleState {
  const {
    hasAttemptedFill,
    isLoadingPage,
    isAiScanning,
    hoppingProgress,
    filledCount,
    totalFields,
    remainingCount,
    electiveUncheckedCount = 0,
    focusedEmptyLabel,
    focusedBoxNumber,
  } = input;

  if (hoppingProgress) {
    const shortLbl =
      hoppingProgress.label.length > 26
        ? `${hoppingProgress.label.slice(0, 25)}…`
        : hoppingProgress.label;
    return {
      stageKey: 'hopping',
      headline: `Filling ${hoppingProgress.current} of ${hoppingProgress.total}…`,
      subtext: `Hopping into “${shortLbl}”`,
      ctaLabel: 'Skip Animation ⚡',
      mood: 'excited',
    };
  }

  if (isLoadingPage) {
    return {
      stageKey: 'loading',
      headline: 'Opening your form…',
      subtext: 'Give me one second to spot the boxes.',
      ctaLabel: 'Loading…',
      mood: 'thinking',
    };
  }

  if (isAiScanning) {
    return {
      stageKey: 'scanning',
      headline: 'Reading the questions for you…',
      subtext: 'Matching what you already saved in My Info.',
      ctaLabel: 'Filling…',
      mood: 'thinking',
    };
  }

  if (!hasAttemptedFill) {
    return {
      stageKey: 'prefill',
      headline: 'Ready when you are!',
      subtext:
        totalFields > 0
          ? `I spotted ${totalFields} boxes — let's knock out the easy ones first.`
          : "Tap below and I'll fill the easy stuff for you.",
      ctaLabel: 'Fill Easy Boxes',
      mood: 'idle',
    };
  }

  if (remainingCount === 0 && totalFields > 0) {
    if (electiveUncheckedCount > 0) {
      return {
        stageKey: `done-elective-${electiveUncheckedCount}`,
        headline: 'All required boxes are ready!',
        subtext: `${electiveUncheckedCount} optional checkbox${electiveUncheckedCount === 1 ? ' is' : 'es are'} still unchecked — peek before submitting.`,
        ctaLabel: 'Review & Submit',
        mood: 'celebrate',
      };
    }
    return {
      stageKey: 'done',
      headline: 'Woohoo! Every box is ready.',
      subtext: 'Give it a quick peek, then tap Submit on the page.',
      ctaLabel: 'Review & Submit',
      mood: 'celebrate',
    };
  }

  if (focusedEmptyLabel && focusedBoxNumber) {
    const shortLabel =
      focusedEmptyLabel.length > 34 ? `${focusedEmptyLabel.slice(0, 33)}…` : focusedEmptyLabel;
    return {
      stageKey: `focus-${focusedBoxNumber}`,
      headline: `Want help with “${shortLabel}”?`,
      subtext: 'We can fill or draft it together in 1 tap.',
      ctaLabel: `Help with #${focusedBoxNumber}`,
      mood: 'thinking',
    };
  }

  if (remainingCount === 1) {
    return {
      stageKey: 'almost-1',
      headline: "You're SO close — just 1 tiny box left!",
      subtext: `${filledCount} of ${totalFields} already done.`,
      ctaLabel: 'Finish last box',
      mood: 'reassuring',
    };
  }

  if (remainingCount === 2) {
    return {
      stageKey: 'almost-2',
      headline: `Nice! ${filledCount} boxes done — only 2 left.`,
      subtext: "Let's wrap up the last two together.",
      ctaLabel: 'Finish 2 left',
      mood: 'reassuring',
    };
  }

  return {
    stageKey: `progress-${filledCount}-${remainingCount}`,
    headline:
      filledCount > 0
        ? `Nice! ${filledCount} boxes filled already.`
        : 'Ready to tackle this together?',
    subtext: `${remainingCount} quick ones left — one calm step at a time.`,
    ctaLabel: `Finish ${remainingCount} left`,
    mood: 'excited',
  };
}
