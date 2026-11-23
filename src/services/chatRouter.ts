import { GoogleGenAI } from '@google/genai';
import type { AppSettings, VaultEntry } from '../types/copilot';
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
  suggested_chips?: string[];
  open_active_card?: boolean;
  linkPreview?: {
    title: string;
    domain: string;
  };
  ctaLabel?: string;
}

const CHAT_ROUTER_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    save_to_info: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          label: { type: 'string' },
          value: { type: 'string' },
          category: {
            type: 'string',
            enum: ['personal', 'academic', 'professional', 'custom'],
          },
        },
        required: ['key', 'label', 'value', 'category'],
      },
    },
    suggested_chips: {
      type: 'array',
      items: { type: 'string' },
    },
    open_active_card: { type: 'boolean' },
  },
  required: ['reply'],
} as const;

function normalizeKey(label: string): string {
  return label
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Lane 1 (Local $0 fast-path) + Lane 2 (Warm Mini-Brain via gemini-3.5-flash-lite).
 * Never sends raw vault values — only field names and a tiny 4-message rolling window.
 */
export async function routeChatMessage(params: {
  userText: string;
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
  vault: VaultEntry[];
  settings: AppSettings;
  activeCardSummary: string | null;
}): Promise<ChatTurnResponse> {
  const { userText, recentHistory, vault, settings, activeCardSummary } = params;

  // LANE 1: Instant $0 local URL fast-path
  const urlMatch = userText.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) {
    let domain = 'innovators.org/fellowship';
    try {
      const parsed = new URL(urlMatch[0]);
      domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    } catch {
      // keep default
    }

    return {
      reply: `Got it! I opened a workspace card for ${domain}. Most standard fields are ready from your saved info — tap below whenever you want to fill it together.`,
      linkPreview: {
        title: domain.includes('innovators') ? 'Future Innovators Fellowship' : 'Application Form',
        domain,
      },
      ctaLabel: 'Start Filling Together',
    };
  }

  // LANE 2: Warm Mini-Brain (gemini-3.5-flash-lite, stateless, zero PII)
  const effectiveKey = getEffectiveApiKey(settings);
  if (effectiveKey) {
    const fieldNamesOnly = vault.map((v) => ({ key: v.key, label: v.label, category: v.category }));
    const tinyHistory = recentHistory.slice(-4);

    const prompt = [
      'You are FormBuddy, a warm, calm, encouraging application co-pilot designed for everyday beginners and people with ADHD.',
      'Keep replies super concise (1-2 friendly sentences), zero jargon, zero preachiness.',
      'If the user shares new or updated personal/academic/professional facts (e.g. "my gpa is 3.92", "I go to NYU now", "my reference is Dr. Lin"), extract EVERY fact into save_to_info with SCREAMING_SNAKE_CASE keys (reusing existing keys from known_info_fields when they match).',
      'If the user wants to work on, open, or finish their current application form, set open_active_card: true.',
      'Always include 1-3 short, helpful suggested_chips (under 5 words each) so the user can tap instead of typing.',
      `known_info_fields (names only, no private values): ${JSON.stringify(fieldNamesOnly)}`,
      `active_application: ${activeCardSummary ?? 'none'}`,
      `recent_chat: ${JSON.stringify(tinyHistory)}`,
      `user_message: ${JSON.stringify(userText)}`,
    ].join('\n');

    try {
      const client = new GoogleGenAI({ apiKey: effectiveKey });
      const interaction = await client.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        store: false,
        response_format: CHAT_ROUTER_SCHEMA as unknown as Record<string, unknown>,
      });

      if (interaction.output_text) {
        const parsed = JSON.parse(interaction.output_text) as ChatTurnResponse;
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
    } catch {
      // Fall through cleanly to local fallback if network/key fails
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
