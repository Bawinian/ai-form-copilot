import type { AppSettings, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { getEffectiveApiKey, hasUserCustomizedVault } from './vault';

export interface SavedInfoItem {
  key: string;
  label: string;
  value: string;
  category: VaultEntry['category'];
}

export type ProposedAction =
  | {
      type: 'create_form_link';
      url: string;
      title?: string;
      domain?: string;
      label?: string;
    }
  | {
      type: 'open_active_form';
      auto_fill?: boolean;
      label?: string;
    }
  | {
      type: 'open_my_info';
      label?: string;
    }
  | {
      type: 'open_secure_mode';
      labels?: string[];
      label?: string;
    };

export interface ChatTurnResponse {
  reply: string;
  save_to_info?: SavedInfoItem[];
  form_updates?: Array<{ selector: string; label: string; value: string }>;
  suggested_chips?: string[];
  open_active_card?: boolean;
  proposed_action?: ProposedAction;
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
 * Extracts a scheme-less URL like "www.selenium.dev/selenium/web/web-form.html"
 * or "forms.gle/abc123" while ignoring normal emails (foo@bar.com) and decimals (3.92).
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
      title: domain.includes('innovators.org/fellowship') ? 'Future Innovators Fellowship' : hostTitle,
    };
  } catch {
    return null;
  }
}

export function normalizeProposedAction(raw?: Partial<ProposedAction> | null): ProposedAction | undefined {
  if (!raw || !raw.type) return undefined;

  if (raw.type === 'create_form_link') {
    const candidate = (raw as { url?: string }).url?.trim();
    if (!candidate) return undefined;
    const normalizedUrl = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    try {
      const parsed = new URL(normalizedUrl);
      const domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
      const title =
        (raw as { title?: string }).title?.trim() ||
        (domain.includes('innovators.org/fellowship')
          ? 'Future Innovators Fellowship'
          : parsed.hostname.replace(/^www\./, ''));
      return {
        type: 'create_form_link',
        url: parsed.href,
        domain,
        title,
        label: raw.label || `Open form link (${parsed.hostname.replace(/^www\./, '')})`,
      };
    } catch {
      return undefined;
    }
  }

  if (raw.type === 'open_active_form') {
    const autoFill = Boolean((raw as { auto_fill?: boolean }).auto_fill);
    return {
      type: 'open_active_form',
      auto_fill: autoFill,
      label: raw.label || (autoFill ? 'Open & fill your form' : 'Open your active form'),
    };
  }

  if (raw.type === 'open_my_info') {
    return {
      type: 'open_my_info',
      label: raw.label || 'Open My Info',
    };
  }

  if (raw.type === 'open_secure_mode') {
    const labels = Array.isArray((raw as { labels?: string[] }).labels)
      ? (raw as { labels?: string[] }).labels!.filter((l) => typeof l === 'string' && l.trim())
      : undefined;
    return {
      type: 'open_secure_mode',
      labels,
      label: raw.label || 'Open Secure Input Mode',
    };
  }

  return undefined;
}

/**
 * Parses numbered replies like:
 * - "1. 123 Main St\n2. 902101"
 * - "1) 123 Main St, 2) 902101"
 * - "1. none 2. divinebawa212 3. no11 bc lake city avenue 4. no address 2 5. 902101"
 * against pending missing normal form fields, skipping explicit "none" / "n/a" / "skip" answers.
 */
function parseNumberedReplies(
  text: string,
  pendingNormalFields?: Array<{ selector: string; label: string }>
): Array<{ selector: string; label: string; value: string }> {
  if (!pendingNormalFields || pendingNormalFields.length === 0) return [];
  const updates: Array<{ selector: string; label: string; value: string }> = [];

  // Find every numbered marker "1.", "2)", "3:" preceded by start-of-string, whitespace, comma, or semicolon
  const markerRe = /(?:^|[\s,;])(\d{1,2})\s*[.):]\s+/g;
  const markers: Array<{ num: number; valueStart: number; matchStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(text)) !== null) {
    const num = Number(m[1]);
    if (num >= 1 && num <= pendingNormalFields.length) {
      markers.push({
        num,
        valueStart: m.index + m[0].length,
        matchStart: m.index,
      });
    }
  }

  for (let i = 0; i < markers.length; i += 1) {
    const cur = markers[i];
    const endPos = i + 1 < markers.length ? markers[i + 1].matchStart : text.length;
    const rawVal = text
      .slice(cur.valueStart, endPos)
      .replace(/[,;\s]+$/, '')
      .trim();

    if (!rawVal) continue;
    // Skip explicit negative/skip responses like "none", "n/a", "skip", "no address 2"
    if (/^(none|n\/a|na|skip|nothing|nil|no\s+address(\s*2)?|no\s+promo(\s*code)?)$/i.test(rawVal)) {
      continue;
    }

    const target = pendingNormalFields[cur.num - 1];
    if (target) {
      updates.push({ selector: target.selector, label: target.label, value: rawVal });
    }
  }
  return updates;
}

/**
 * Lane 1 (Local $0 fast-path) + Lane 2 (Warm Mini-Brain via DeepSeek, stateless, zero PII,
 * with approval-gated app functions via `proposed_action`).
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

  // LANE 1A: Instant $0 local URL fast-path for explicit https:// links OR standalone bare form URLs
  const urlMatch = userText.match(/https?:\/\/[^\s]+/i);
  const bareUrlCandidate = !urlMatch ? extractBareUrlCandidate(userText) : null;
  const isStandaloneBareUrl =
    Boolean(bareUrlCandidate) &&
    userText
      .replace(bareUrlCandidate!.raw, '')
      .replace(/\b(fill|help|apply|open|this|form|link|please|pls|me|to|for|can|you)\b/gi, '')
      .replace(/[—–\-:,?!.\s]+/g, '').length === 0;

  if (urlMatch || isStandaloneBareUrl) {
    const rawUrl = urlMatch
      ? urlMatch[0].replace(/[.,;:!?)]+$/, '')
      : bareUrlCandidate!.normalizedUrl;
    let domain = bareUrlCandidate?.domain ?? 'innovators.org/fellowship';
    try {
      const parsed = new URL(rawUrl);
      domain = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    } catch {
      // keep default
    }

    const isDemo = domain.includes('innovators.org/fellowship');
    return {
      reply: `Your link is ready! Open **${domain}** to browse it yourself, or let Pip jump in and fill it with you.`,
      linkPreview: {
        title: isDemo ? 'Future Innovators Fellowship' : domain.split('/')[0],
        domain,
        url: isDemo ? undefined : rawUrl,
      },
      ctaLabel: 'Open Form Window',
      quickFillLabel: 'Auto-Fill & Chat with Pip',
    };
  }

  // LANE 1B: Structured numbered reply for pending normal form fields (parsed locally into confirmation card)
  const numberedUpdates = parseNumberedReplies(userText, pendingNormalFields);
  if (numberedUpdates.length > 0) {
    return {
      reply: `Got it — I mapped **${numberedUpdates.length} field${numberedUpdates.length === 1 ? '' : 's'}** for your form. Double-check or tweak anything below before applying:`,
      form_updates: numberedUpdates,
      suggested_chips: ['Open my form'],
    };
  }

  // LANE 1C: Instant $0 offline vault-status query (never needs DeepSeek)
  if (
    /^\s*(have i saved anything|do you have my (info|details|data)|what (info|details) (do you have|have i saved)|show my (saved )?(info|details|vault)|my saved info)\??\s*$/i.test(
      userText.trim()
    )
  ) {
    const customized = hasUserCustomizedVault();
    if (!customized) {
      return {
        reply:
          'Nothing personal saved yet — only starter demo info is loaded. Tell me about yourself naturally to save yours, or tap **🔒** below for private info.',
        suggested_chips: ['Open My Info'],
        proposed_action: { type: 'open_my_info', label: 'Open My Info' },
      };
    }
    const labels = vault
      .filter((v) => v.value.trim().length > 0)
      .map((v) => `**${v.label}**`);
    return {
      reply: `You have **${labels.length} saved detail${labels.length === 1 ? '' : 's'}** stored locally on your device: ${labels.slice(0, 8).join(', ')}${labels.length > 8 ? ` (+${labels.length - 8} more)` : ''}.`,
      suggested_chips: ['Open My Info'],
      proposed_action: { type: 'open_my_info', label: 'Open My Info' },
    };
  }

  // LANE 2: Warm Mini-Brain (DeepSeek, stateless, zero PII, prefix-cached, approval-gated actions)
  const effectiveKey = getEffectiveApiKey(settings);
  if (effectiveKey) {
    const fieldNamesOnly = vault.map((v) => ({ k: v.key, l: v.label }));
    const tinyHistory = recentHistory.slice(-4);

    const systemPrompt = [
      'You are FormBuddy, a warm, calm, ADHD-friendly form co-pilot (concise, zero jargon).',
      'FORMATTING: Format `reply` in clean, scannable Markdown — use **bold** for key terms/deadlines/saved fields, short `-` bullet or `1.` numbered lists when giving steps or multiple items, and `>` blockquotes for example answers or quick tips. Keep replies crisp (no walls of text).',
      'SECURITY: Never ask for or extract passwords, PINs, SSNs, cards, bank accounts, or passport/ID numbers in normal chat — propose open_secure_mode instead.',
      'AUTO-SAVE: Whenever the user shares normal personal/academic/professional facts (e.g. "my gpa is 3.92", "my reference is Dr. Lin"), extract EVERY fact into save_to_info with SCREAMING_SNAKE_CASE keys (reusing matching keys from vk when appropriate).',
      'APPROVAL ACTIONS (use proposed_action whenever the user mentions a web link/domain without https://, asks to open a form, view My Info, or enter sensitive info):',
      '- {"type":"create_form_link","url":"https://...","title":"Short Title"} — asks approval to create a clickable form link card',
      '- {"type":"open_active_form","auto_fill":boolean} — asks approval to open (or auto-fill) the active form',
      '- {"type":"open_my_info"} — asks approval to open saved My Info',
      '- {"type":"open_secure_mode","labels":["..."]} — asks approval to open on-device Secure Input Mode',
      'Include 1-3 short suggested_chips (< 5 words each).',
      'Return ONLY valid JSON: {"reply":string,"save_to_info"?:[{"key":string,"label":string,"value":string,"category":"personal"|"academic"|"professional"|"custom"}],"proposed_action"?:object,"suggested_chips"?:string[],"open_active_card"?:boolean}',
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
        maxTokens: 380,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload },
        ],
      });

      if (parsed?.reply) {
        let proposedAction = normalizeProposedAction(parsed.proposed_action);
        // Safety net: if user typed a bare domain like www.selenium.dev/... and DeepSeek didn't attach the action, attach approval automatically
        if (!proposedAction && bareUrlCandidate) {
          proposedAction = {
            type: 'create_form_link',
            url: bareUrlCandidate.normalizedUrl,
            domain: bareUrlCandidate.domain,
            title: bareUrlCandidate.title,
            label: `Create link for ${bareUrlCandidate.domain}`,
          };
        }

        return {
          reply: parsed.reply,
          save_to_info: parsed.save_to_info?.map((item) => ({
            ...item,
            key: normalizeKey(item.key || item.label),
          })),
          proposed_action: proposedAction,
          suggested_chips: parsed.suggested_chips,
          open_active_card: parsed.open_active_card,
        };
      }
    } catch (err) {
      console.warn('[FormBuddy] Chat AI fallback:', err);
    }
  }

  // GRACEFUL LOCAL FALLBACK (Works offline or before BYOK key is added)
  if (bareUrlCandidate) {
    return {
      reply: `That looks like a form link (${bareUrlCandidate.domain})! Approve below and I’ll create the Link Ready card so we can open and fill it together.`,
      proposed_action: {
        type: 'create_form_link',
        url: bareUrlCandidate.normalizedUrl,
        domain: bareUrlCandidate.domain,
        title: bareUrlCandidate.title,
        label: `Create link for ${bareUrlCandidate.domain}`,
      },
    };
  }

  const lower = userText.toLowerCase();

  if (/\b(my info|saved info|vault|profile)\b/i.test(lower)) {
    return {
      reply: 'Want me to take you straight to your saved info?',
      proposed_action: {
        type: 'open_my_info',
        label: 'Open My Info',
      },
    };
  }

  if (/\b(open|fill|start|continue|finish|form|card|fellowship)\b/i.test(lower) && activeCardSummary) {
    const wantsAutoFill = /\bfill\b/i.test(lower);
    return {
      reply: wantsAutoFill
        ? 'Ready to jump into your active form and auto-fill it?'
        : 'Let’s jump right back into your card — everything you already filled is still right there.',
      proposed_action: {
        type: 'open_active_form',
        auto_fill: wantsAutoFill,
        label: wantsAutoFill ? 'Open & fill active form' : 'Open active form',
      },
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
      'I’m right here! Paste a link, upload a flyer screenshot, or tell me something like "My GPA is 3.92". (Tip: add a DeepSeek key in AI & Privacy for full natural chat.)',
    suggested_chips: activeCardSummary
      ? ['Open Fellowship Card', 'My GPA is 3.92']
      : ['Paste a scholarship link', 'My GPA is 3.92'],
  };
}
