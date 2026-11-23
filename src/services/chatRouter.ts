import type { AppSettings, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { getEffectiveApiKey } from './vault';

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
  linkPreview?: {
    title: string;
    domain: string;
    url?: string;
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
 * Parses numbered replies like "1. 123 Main St\n2. 902101" or "1) 123 Main St, 2) 902101"
 * against pending missing normal form fields.
 */
function parseNumberedReplies(
  text: string,
  pendingNormalFields?: Array<{ selector: string; label: string }>
): Array<{ selector: string; label: string; value: string }> {
  if (!pendingNormalFields || pendingNormalFields.length === 0) return [];
  const updates: Array<{ selector: string; label: string; value: string }> = [];
  const matches = Array.from(text.matchAll(/(?:^|[\n,;])\s*(\d+)\s*[.):-]\s*([^\n,;]+)/g));
  for (const m of matches) {
    const idx = Number(m[1]) - 1;
    const value = m[2].trim();
    if (idx >= 0 && idx < pendingNormalFields.length && value) {
      const target = pendingNormalFields[idx];
      updates.push({ selector: target.selector, label: target.label, value });
    }
  }
  return updates;
}

/**
 * Lane 1 (Local $0 fast-path) + Lane 2 (Warm Mini-Brain via DeepSeek, stateless, zero PII).
 * Never sends raw vault values — only field names and a tiny 4-message rolling window.
 */
export async function routeChatMessage(params: {
  userText: string;
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
  vault: VaultEntry[];
  settings: AppSettings;
  activeCardSummary: string | null;
  pendingNormalFields?: Array<{ selector: string; label: string }>;
}): Promise<ChatTurnResponse> {
  const { userText, recentHistory, vault, settings, activeCardSummary, pendingNormalFields } = params;

  // LANE 1A: Instant $0 local URL fast-path -> Link Ready card + "Fill my form right now" action
  const urlMatch = userText.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) {
    const rawUrl = urlMatch[0];
    let domain = 'innovators.org/fellowship';
    try {
      const parsed = new URL(rawUrl);
      domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    } catch {
      // keep default
    }

    const isDemo = domain.includes('innovators.org/fellowship');
    return {
      reply: `Your link is ready! Tap it to open ${domain}, or tap below to fill it right away.`,
      linkPreview: {
        title: isDemo ? 'Future Innovators Fellowship' : domain.split('/')[0],
        domain,
        url: isDemo ? undefined : rawUrl,
      },
      ctaLabel: 'Open Link',
      quickFillLabel: 'Fill my form right now',
    };
  }

  // LANE 1B: Structured numbered reply for pending normal form fields (instant local mapping)
  const numberedUpdates = parseNumberedReplies(userText, pendingNormalFields);
  if (numberedUpdates.length > 0) {
    const summary = numberedUpdates.map((u) => `${u.label}: ${u.value}`).join(', ');
    return {
      reply: `Got it! I updated ${numberedUpdates.length} field${numberedUpdates.length === 1 ? '' : 's'} on your form (${summary}) and saved them for next time.`,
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

  // LANE 2: Warm Mini-Brain (DeepSeek, stateless, zero PII)
  const effectiveKey = getEffectiveApiKey(settings);
  if (effectiveKey) {
    const fieldNamesOnly = vault.map((v) => ({ key: v.key, label: v.label, category: v.category }));
    const tinyHistory = recentHistory.slice(-4);

    const systemPrompt = [
      'You are FormBuddy, a warm, calm, encouraging application co-pilot designed for everyday beginners and people with ADHD.',
      'Keep replies super concise (1-2 friendly sentences), zero jargon, zero preachiness.',
      'STRICT SECURITY RULE: NEVER ask the user to type passwords, PINs, SSNs, credit/debit card numbers, bank account numbers, or passport/national ID numbers in normal chat — and NEVER extract or save those in save_to_info. If a form needs confidential info, tell the user to switch on Secure Mode (🔒) below so raw values stay strictly on-device.',
      'If the user shares normal personal/academic/professional facts (e.g. "my gpa is 3.92", "I go to NYU now", "my reference is Dr. Lin"), extract EVERY fact into save_to_info with SCREAMING_SNAKE_CASE keys (reusing existing keys from known_info_fields when they match).',
      'If the user wants to work on, open, or finish their current application form, set open_active_card: true.',
      'Always include 1-3 short, helpful suggested_chips (under 5 words each) so the user can tap instead of typing.',
      'Return ONLY a valid JSON object matching this exact shape:',
      '{"reply": string, "save_to_info"?: [{"key": string, "label": string, "value": string, "category": "personal"|"academic"|"professional"|"custom"}], "suggested_chips"?: string[], "open_active_card"?: boolean}',
    ].join('\n');

    const userPayload = [
      `known_info_fields (names only, no private values): ${JSON.stringify(fieldNamesOnly)}`,
      `active_application: ${activeCardSummary ?? 'none'}`,
      `pending_normal_form_fields: ${JSON.stringify(pendingNormalFields ?? [])}`,
      `recent_chat: ${JSON.stringify(tinyHistory)}`,
      `user_message: ${JSON.stringify(userText)}`,
    ].join('\n');

    try {
      const parsed = await callDeepSeekJson<ChatTurnResponse>({
        apiKey: effectiveKey,
        model: 'deepseek-chat',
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
        };
      }
    } catch (err) {
      console.warn('[FormBuddy] Chat AI fallback:', err);
    }
  }

  // GRACEFUL LOCAL FALLBACK (Works offline or before BYOK key is added)
  const lower = userText.toLowerCase();

  if (/\b(open|fill|start|continue|finish|form|card|fellowship)\b/i.test(lower) && activeCardSummary) {
    return {
      reply: 'Let’s jump right back into your card — everything you already filled is still right there.',
      open_active_card: true,
    };
  }

  // Extract one or more "my X is Y" facts locally
  const extracted: SavedInfoItem[] = [];
  const segments = userText.split(/\band\b|,|;/i);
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
          category: /gpa|school|university|major|grad/i.test(rawLabel)
            ? 'academic'
            : /name|email|phone|city/i.test(rawLabel)
              ? 'personal'
              : 'custom',
        });
      }
    }
  }

  if (extracted.length > 0) {
    const summary = extracted.map((e) => `${e.label}: ${e.value}`).join(', ');
    return {
      reply: `Got it — saved ${summary} privately on your phone! Want to jump back into your form now?`,
      save_to_info: extracted,
      suggested_chips: activeCardSummary
        ? ['Open Fellowship Card', 'Update something else']
        : ['Paste a scholarship link'],
    };
  }

  if (/\b(stress|overwhelm|tired|hate|ugh|hard|anxious|stuck)\b/i.test(lower)) {
    return {
      reply:
        'Totally hear you — applications are exhausting. No rush at all; we can knock out just one tiny question whenever you’re ready.',
      suggested_chips: activeCardSummary
        ? ['Do just 1 question', 'Update my info']
        : ['Paste a link later'],
    };
  }

  return {
    reply:
      'I’m right here! Paste a link, upload a flyer screenshot, or tell me something like "My GPA is 3.92". (Tip: add a Gemini key in AI & Privacy for full natural chat.)',
    suggested_chips: activeCardSummary
      ? ['Open Fellowship Card', 'My GPA is 3.92']
      : ['Paste a scholarship link', 'My GPA is 3.92'],
  };
}
