import type { AppSettings, PracticeFormId, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { extractProfileFromText, getEffectiveApiKey } from './vault';

export interface SavedInfoItem {
  key: string;
  label: string;
  value: string;
  category: VaultEntry['category'];
}

export interface ChatTurnResponse {
  reply: string;
  save_to_info?: SavedInfoItem[];
  form_updates?: Array<{ selector: string; label: string; value: string }>;
  suggested_chips?: string[];
  open_active_card?: boolean;
  open_active_card_pane?: 'form' | 'assistant';
  auto_fill_on_open?: boolean;
  open_my_info?: boolean;
  open_secure_mode?: boolean;
  open_practice_form?: PracticeFormId;
  linkPreview?: {
    title: string;
    domain: string;
    url?: string;
    practiceFormId?: PracticeFormId;
    isPractice?: boolean;
  };
  ctaLabel?: string;
  quickFillLabel?: string;
}

function normalizeKey(label: string): string {
  return label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Extracts a scheme-less URL like "forms.gle/abc123" or "www.selenium.dev/..."
 * while ignoring emails (foo@bar.com) and decimals (3.92).
 */
export function extractBareUrlCandidate(text: string): {
  raw: string;
  normalizedUrl: string;
  domain: string;
  title: string;
} | null {
  const match = text.match(
    /(?:^|[\s(])((?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(?:com|org|net|edu|gov|io|dev|app|co|ai|gle|me|us|uk|ca|de|fr|in|ng|gh|ke|za|info|biz|xyz|form|forms|page|site|online)(?:\/[^\s),!?]*)?)/i
  );
  if (!match) return null;

  const startIdx = match.index ?? 0;
  const before = text.slice(Math.max(0, startIdx - 1), startIdx + 1);
  if (before.includes('@')) return null;

  const raw = match[1].replace(/[.,;:!?)]+$/, '');
  if (!raw || raw.includes('@')) return null;

  const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(normalizedUrl);
    const domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    const hostTitle = parsed.hostname.replace(/^www\./, '');
    return {
      raw,
      normalizedUrl: parsed.href,
      domain,
      title: hostTitle,
    };
  } catch {
    return null;
  }
}

/**
 * Parses replies matching the exact form #N numbering (e.g. "#10 Dr. Lin" or "10. Dr. Lin").
 */
function parseNumberedReplies(
  text: string,
  pendingNormalFields?: Array<{ selector: string; fieldNumber?: number; label: string }>
): Array<{ selector: string; label: string; value: string }> {
  if (!pendingNormalFields || pendingNormalFields.length === 0) return [];
  const updates: Array<{ selector: string; label: string; value: string }> = [];
  const matches = Array.from(text.matchAll(/(?:^|[\n,;])\s*#?(\d+)\s*[.):-\s]\s*([^\n,;]+)/g));

  for (const m of matches) {
    const num = Number(m[1]);
    const value = m[2].trim();
    if (!value) continue;
    const byFormNum = pendingNormalFields.find((f) => f.fieldNumber === num);
    const byPosition = num >= 1 && num <= pendingNormalFields.length ? pendingNormalFields[num - 1] : undefined;
    const target = byFormNum ?? byPosition;
    if (target) {
      updates.push({ selector: target.selector, label: target.label, value });
    }
  }
  return updates;
}

/**
 * Direct, low-friction hybrid chat router (zero bureaucratic approval dialogs for benign navigation!).
 */
export async function routeChatMessage(params: {
  userText: string;
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
  vault: VaultEntry[];
  settings: AppSettings;
  activeCardSummary: string | null;
  pendingNormalFields?: Array<{ selector: string; fieldNumber?: number; label: string }>;
}): Promise<ChatTurnResponse> {
  const { userText, recentHistory, vault, settings, activeCardSummary, pendingNormalFields } = params;

  // LANE 1A: Explicit URL or bare domain fast-path -> immediately ready (no 3-tap approval gate!)
  const explicitUrlMatch = userText.match(/https?:\/\/[^\s]+/i);
  const bareCandidate = explicitUrlMatch ? null : extractBareUrlCandidate(userText);

  if (explicitUrlMatch || bareCandidate) {
    const rawUrl = explicitUrlMatch
      ? explicitUrlMatch[0].replace(/[.,;:!?)]+$/, '')
      : bareCandidate!.normalizedUrl;
    let domain = bareCandidate?.domain || 'application';
    let hostTitle = bareCandidate?.title || 'Application Form';
    try {
      const parsed = new URL(rawUrl);
      domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
      hostTitle = parsed.hostname.replace(/^www\./, '');
    } catch {
      // keep default
    }

    const isDemoScholarship = /meridianscholars\.org|innovators\.org\/fellowship/i.test(domain);
    const isDemoInternship = /brightpath\.io/i.test(domain);

    if (isDemoScholarship || isDemoInternship) {
      const practiceId: PracticeFormId = isDemoInternship ? 'internship' : 'scholarship';
      const title = isDemoInternship
        ? 'BrightPath Summer Internship (Practice)'
        : 'Meridian STEM & Leadership Scholarship (Practice)';
      return {
        reply: `Practice form ready! Tap below to open it and watch FormBuddy handle auto-fill, plain-English jargon tips, conditional questions, and essays.`,
        linkPreview: { title, domain, practiceFormId: practiceId, isPractice: true },
        ctaLabel: 'Open Practice Form',
        quickFillLabel: 'Open & Auto-Fill Now',
      };
    }

    const isComplexPortal =
      /docs\.google\.com\/forms|workday|greenhouse\.io|lever\.co|ashbyhq|commonapp\.org|typeform\.com|submittable\.com/i.test(
        rawUrl
      );

    return {
      reply: isComplexPortal
        ? `Link ready for ${hostTitle}! Tip: modern portals like this work best right inside Chrome with the FormBuddy Side Panel extension (so you stay logged in), or tap below to preview it here.`
        : `Your form link is ready! Tap to open ${hostTitle}, or jump straight into auto-fill.`,
      linkPreview: { title: hostTitle, domain, url: rawUrl },
      ctaLabel: 'Open Form',
      quickFillLabel: 'Open & Auto-Fill Now',
    };
  }

  // LANE 1B: Structured #N replies for pending normal fields
  const numberedUpdates = parseNumberedReplies(userText, pendingNormalFields);
  if (numberedUpdates.length > 0) {
    const summary = numberedUpdates.map((u) => `${u.label}: ${u.value}`).join(', ');
    return {
      reply: `Got it! Updated ${numberedUpdates.length} box${numberedUpdates.length === 1 ? '' : 'es'} on your form (${summary}) and remembered them for next time.`,
      form_updates: numberedUpdates,
      save_to_info: numberedUpdates.map((u) => ({
        key: normalizeKey(u.label),
        label: u.label,
        value: u.value,
        category: 'custom',
      })),
      suggested_chips: ['Open my form', 'Review & Submit'],
    };
  }

  const lower = userText.toLowerCase();

  // LANE 1C: Instant practice form triggers
  if (/\b(practice|demo|sample|try)\b.*\b(scholarship|fellowship|form)\b/i.test(lower)) {
    return {
      reply: 'Opening the interactive practice scholarship so you can test auto-fill, plain-English ELI5 tips, conditional fields, file uploads, and essay drafting!',
      open_practice_form: 'scholarship',
    };
  }
  if (/\b(practice|demo|sample|try)\b.*\b(intern|job)\b/i.test(lower)) {
    return {
      reply: 'Opening the interactive internship quick-apply practice form!',
      open_practice_form: 'internship',
    };
  }

  // LANE 1D: Direct benign navigation (zero bureaucratic approval dialogs!)
  if (/^(open|show|view|edit)\s+(my\s+info|profile|saved\s+info)$/i.test(lower.trim())) {
    return {
      reply: 'Opening your saved My Info now!',
      open_my_info: true,
    };
  }

  if (/\b(do just 1|one question|take it slow|1 box)\b/i.test(lower) && activeCardSummary) {
    return {
      reply: 'No pressure at all — opening just one box at a time so you can breathe and go at your own pace.',
      open_active_card: true,
      open_active_card_pane: 'assistant',
    };
  }

  // LANE 2: Warm Mini-Brain via DeepSeek (stateless, zero PII)
  const effectiveKey = getEffectiveApiKey(settings);
  if (effectiveKey) {
    const fieldNamesOnly = vault.map((v) => ({ k: v.key, l: v.label }));
    const tinyHistory = recentHistory.slice(-4);

    const systemPrompt = [
      'You are FormBuddy, a warm, calm, ADHD-friendly student application co-pilot (1-2 friendly sentences, zero jargon).',
      'SECURITY: Never ask for or extract passwords, PINs, SSNs, cards, bank accounts, or passport/ID numbers in normal chat — set open_secure_mode:true instead.',
      'AUTO-SAVE: Whenever the student shares normal personal/academic/professional facts (e.g. "my gpa is 3.92", "my reference is Dr. Lin"), extract EVERY fact into save_to_info with SCREAMING_SNAKE_CASE keys (reusing matching keys from vk when appropriate).',
      'Include 1-3 short suggested_chips (< 5 words each). Never mention "Fellowship Card" unless active.',
      'Return ONLY valid JSON: {"reply":string,"save_to_info"?:[{"key":string,"label":string,"value":string,"category":"personal"|"academic"|"professional"|"custom"}],"suggested_chips"?:string[],"open_active_card"?:boolean,"open_my_info"?:boolean,"open_secure_mode"?:boolean}',
    ].join('\n');

    const userPayload = JSON.stringify({
      vk: fieldNamesOnly,
      app: activeCardSummary ?? 'none',
      pending: pendingNormalFields ?? [],
      hist: tinyHistory.map((h) => ({ r: h.role === 'user' ? 'u' : 'a', t: h.text.slice(0, 160) })),
      msg: userText,
    });

    try {
      const parsed = await callDeepSeekJson<ChatTurnResponse>({
        apiKey: effectiveKey,
        model: 'deepseek-chat',
        maxTokens: 280,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload },
        ],
      });

      if (parsed?.reply) {
        return {
          reply: parsed.reply,
          save_to_info: parsed.save_to_info?.map((item) => ({
            ...item,
            key: normalizeKey(item.key || item.label),
          })),
          suggested_chips: parsed.suggested_chips,
          open_active_card: parsed.open_active_card,
          open_my_info: parsed.open_my_info,
          open_secure_mode: parsed.open_secure_mode,
        };
      }
    } catch (err) {
      console.warn('[FormBuddy] Chat AI fallback:', err);
    }
  }

  // GRACEFUL LOCAL FALLBACK (Works 100% offline / zero API key!)
  if (/\b(my info|saved info|profile)\b/i.test(lower)) {
    return {
      reply: 'Here is your saved My Info — everything stays strictly on your device.',
      open_my_info: true,
    };
  }

  if (/\b(open|fill|start|continue|finish|form|card)\b/i.test(lower) && activeCardSummary) {
    const wantsAutoFill = /\bfill\b/i.test(lower);
    return {
      reply: wantsAutoFill
        ? 'Jumping right into your form to auto-fill it!'
        : 'Opening your form — everything you already entered is safe and waiting.',
      open_active_card: true,
      auto_fill_on_open: wantsAutoFill,
    };
  }

  // Extract one or more "my X is Y" facts OR resume/bio snippets locally
  const extracted: SavedInfoItem[] = [];
  const segments = userText.split(/\band\b|,|;|\n/i);
  for (const seg of segments) {
    const m = seg.match(/my\s+(.+?)\s+(?:is|are|was|went up to|changed to)\s+(.+)/i);
    if (m) {
      const rawLabel = m[1].trim();
      const rawVal = m[2].trim().replace(/[.!?]+$/, '');
      if (rawLabel && rawVal) {
        const prettyLabel = rawLabel.replace(/\b\w/g, (c) => c.toUpperCase());
        extracted.push({
          key: normalizeKey(rawLabel),
          label: prettyLabel,
          value: rawVal,
          category: /gpa|school|university|major|grad|reference|advisor/i.test(rawLabel)
            ? 'academic'
            : /name|email|phone|city|state|country/i.test(rawLabel)
              ? 'personal'
              : 'custom',
        });
      }
    }
  }

  // Also try local resume/bio extractor if they pasted a block of profile details
  if (extracted.length === 0 && userText.length > 25) {
    const bioFacts = extractProfileFromText(userText);
    for (const f of bioFacts) {
      extracted.push({
        key: f.key,
        label: f.label,
        value: f.value,
        category: f.category,
      });
    }
  }

  if (extracted.length > 0) {
    const summary = extracted.map((e) => `${e.label}: ${e.value}`).join(', ');
    return {
      reply: `Saved ${summary} privately on your device! Ready to use it on an application?`,
      save_to_info: extracted,
      suggested_chips: activeCardSummary
        ? ['Open my form', 'Update something else']
        : ['Try practice scholarship', 'Open My Info'],
    };
  }

  if (/\b(stress|overwhelm|tired|hate|ugh|hard|anxious|stuck|exhaust)\b/i.test(lower)) {
    return {
      reply:
        'Totally hear you — applications are exhausting. Zero rush; we can knock out just one tiny box whenever you’re ready.',
      suggested_chips: activeCardSummary
        ? ['Do just 1 question', 'Open My Info']
        : ['Try practice scholarship', 'Open My Info'],
    };
  }

  return {
    reply:
      'I’m right here! Paste any scholarship/job link, paste a quick bio (like "My GPA is 3.85 and my school is UT Austin"), or try the 30-second practice scholarship below.',
    suggested_chips: activeCardSummary
      ? ['Open my form', 'Do just 1 question']
      : ['Try practice scholarship', 'Try internship demo'],
  };
}
