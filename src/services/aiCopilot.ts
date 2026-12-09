import type { AppSettings, CoPilotActionResponse, ScrapedField, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { countWords, getFieldGuidance } from './fieldHelpers';
import { getEffectiveApiKey } from './vault';

export interface Layer2InvocationResult {
  response: CoPilotActionResponse;
  latencyMs: number;
  usedFallback: boolean;
}

export type PullContextScope = 'form_title' | 'issuer_domain' | 'nearby_fields' | 'all_vault_keys';

export interface FormContextProvider {
  formTitle?: string;
  issuerDomain?: string;
  nearbyFields?: Array<{ num: number; label: string; filled: boolean }>;
}

export interface FieldChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface FieldSaveSuggestion {
  key: string;
  label: string;
  value: string;
  category: VaultEntry['category'];
}

export interface FieldChatResponse {
  reply: string;
  fill_value?: string | string[] | null;
  is_ai_generated?: boolean;
  suggested_chips?: string[];
  need_context?: PullContextScope[];
  save_entry?: FieldSaveSuggestion | null;
  pulledContextScopes?: PullContextScope[];
}

// Prefix-stable system prompts (identical byte-for-byte across calls for DeepSeek KV cache hits)
const BATCH_SYSTEM_PROMPT = [
  'You are FormBuddy, a warm, calm, privacy-first application co-pilot for students.',
  'PRIVACY: Never see/invent raw PII. Map personal fields ONLY using exact {{KEY}} placeholders from vk (is_ai_generated:false). Never request/invent passwords, PINs, SSNs, cards, or IDs.',
  'NEVER touch file uploads (t:"file").',
  'QUIZ/CHOICE RULE: For objective/standard choices (like FERPA waiver -> standard waiver choice if clear, or quiz questions) where no personal vk applies, pick the most helpful option label verbatim (is_ai_generated:true) ONLY if clearly safe; leave subjective personal choices (first-gen, demographics, visa) blank.',
  'PERSONAL RULE: Never fabricate personal facts (street, postal code, reference name, phone, DOB) if missing from vk — omit them.',
  'ESSAYS: For open-ended textareas/contenteditable boxes, draft a warm, specific answer respecting word_limit if given, using {{MAJOR}}/{{UNIVERSITY}}/{{ACADEMIC_BIO}}/{{LEADERSHIP_STORY}}/{{CAREER_GOALS}} placeholders when present (is_ai_generated:true).',
  'Return ONLY valid JSON: {"action":"AUTO_FILL"|"ASK_USER","short_prompt":string,"suggested_chips"?:string[],"field_mappings":[{"selector":string,"value":string,"confidence":number,"is_ai_generated":boolean}]}',
].join('\n');

const FIELD_CHAT_SYSTEM_PROMPT = [
  'You are FormBuddy, a warm, calm, jargon-free student application co-pilot (1-2 friendly sentences in reply).',
  'PRIVACY: You only see saved info key names vk=[{k,l}] (plus optional anonymized story notes if the student explicitly opted in). Reference stored personal facts via {{KEY}} tokens (is_ai_generated:false). Never ask for passwords, SSNs, cards, or PINs.',
  'DIRECT FILL vs ADVICE:',
  '- If the student asks what a field means or wants advice/ELI5, set fill_value:null and explain clearly in plain 5th-grade English + 1-3 short suggested_chips.',
  '- If the student asks to draft, polish bullet points, shorten, make warmer, or suggest an answer, write a genuine, natural-sounding draft in fill_value respecting any word_limit or max length (string, or string[] for checkbox_group). Avoid clichés.',
  'ON-DEMAND CONTEXT: You do NOT see the website/company by default. ONLY if genuinely needed (e.g. "Why this scholarship/company?"), return {"reply":"","need_context":["form_title","issuer_domain"]} (allowed: form_title, issuer_domain, nearby_fields, all_vault_keys). Otherwise never set need_context.',
  'AUTO-SAVE: If the student shares a reusable personal/academic/professional fact (NOT confidential PII/passwords), include save_entry:{key,label,value,category} using clean SCREAMING_SNAKE_CASE keys.',
  'Return ONLY valid JSON: {"reply":string,"fill_value"?:string|string[]|null,"is_ai_generated"?:boolean,"suggested_chips"?:string[],"need_context"?:string[],"save_entry"?:{"key":string,"label":string,"value":string,"category":"personal"|"academic"|"professional"|"custom"}|null}',
].join('\n');

function compactVaultKeys(vault: VaultEntry[], hintText = '', maxKeys = 16): Array<{ k: string; l: string }> {
  if (vault.length <= maxKeys) {
    return vault.map((v) => ({ k: v.key, l: v.label }));
  }
  const words = new Set(
    hintText
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
  );
  const scored = vault.map((v) => {
    const hay = `${v.key} ${v.label} ${v.category}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (hay.includes(w)) score += 3;
    }
    if (v.category === 'personal' || v.category === 'academic') score += 1;
    return { v, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxKeys).map(({ v }) => ({ k: v.key, l: v.label }));
}

function serializeFieldCompact(f: ScrapedField, includeSelector = false): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    l: f.label,
    t: f.type,
  };
  if (includeSelector) obj.s = f.selector;
  if (f.tagName === 'textarea' || f.tagName === 'contenteditable') obj.tag = 'textarea';
  if (f.maxLength && f.maxLength > 0) obj.max = f.maxLength;
  if (f.wordLimit) obj.word_limit = f.wordLimit;
  if (f.helperText) obj.help = f.helperText.slice(0, 140);
  if (f.autocomplete) obj.ac = f.autocomplete;
  if (f.placeholder && f.placeholder.toLowerCase() !== f.label.toLowerCase()) {
    obj.ph = f.placeholder.slice(0, 80);
  }
  const cleanOpts = (f.options ?? []).filter(
    (o) => o.trim() && !/^(select|choose|--|please)/i.test(o.trim())
  );
  if (cleanOpts.length > 0) {
    if (cleanOpts.length <= 25) {
      obj.opts = cleanOpts;
    } else {
      obj.opts_count = cleanOpts.length;
      obj.sample_opts = cleanOpts.slice(0, 3);
    }
  }
  return obj;
}

function getVaultVal(vault: VaultEntry[], key: string): string {
  return vault.find((v) => v.key === key)?.value.trim() || '';
}

/**
 * Smart $0 local essay & Q&A co-pilot fallback so students trying FormBuddy offline
 * or via a Reddit demo link (without bringing an API key) STILL get tailored, human-sounding
 * drafts, bullet polishing, tone adjustments, and ELI5 explanations!
 */
function buildLocalEssayDraft(params: {
  field: ScrapedField;
  vault: VaultEntry[];
  currentValue?: string;
  userMessage?: string;
  formTitle?: string;
}): string {
  const { field, vault, currentValue = '', userMessage = '', formTitle } = params;
  const major = getVaultVal(vault, 'MAJOR');
  const uni = getVaultVal(vault, 'UNIVERSITY');
  const bio = getVaultVal(vault, 'ACADEMIC_BIO');
  const leadership = getVaultVal(vault, 'LEADERSHIP_STORY');
  const goals = getVaultVal(vault, 'CAREER_GOALS');

  const labelLower = `${field.label} ${field.helperText || ''}`.toLowerCase();
  const msgLower = userMessage.toLowerCase();

  // Handle "Make shorter" on an existing draft (respecting wordLimit.min when specified)
  if (/\b(shorter|trim|concise|brief|tighten)\b/.test(msgLower) && currentValue.trim().length > 40) {
    const minTarget = field.wordLimit?.min ?? 35;
    const currentWordCount = countWords(currentValue);
    if (currentWordCount <= minTarget + 8) {
      return currentValue.trim();
    }
    const sentences = currentValue
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    if (sentences.length > 2) {
      const trimmed = sentences.slice(0, sentences.length - 1).join(' ');
      if (countWords(trimmed) >= minTarget) return trimmed;
    }
    const words = currentValue.trim().split(/\s+/);
    const target = Math.max(minTarget, Math.floor(words.length * 0.78));
    return `${words.slice(0, target).join(' ').replace(/[,;:\s]+$/, '')}.`;
  }

  // Handle "Make warmer" on an existing draft
  if (/\b(warmer|personal|friendly|authentic|human)\b/.test(msgLower) && currentValue.trim().length > 30) {
    const base = currentValue.trim();
    if (!/what excites me most|means so much/i.test(base)) {
      return `${base} What excites me most about this opportunity is the chance to keep learning alongside peers who care deeply about real-world impact.`;
    }
    return base;
  }

  // Handle bullet-points-to-draft directly from the student's existing notes or message
  const rawBullets =
    (/\b(polish|turn|bullets?|notes?|expand|rewrite)\b/.test(msgLower) && currentValue.trim().length >= 12)
      ? currentValue.trim()
      : userMessage.includes('\n') || userMessage.includes('•') || userMessage.includes('- ')
        ? userMessage.trim()
        : '';

  if (rawBullets) {
    const cleanedPoints = rawBullets
      .split(/\n|•|\s+-\s+|;\s*/)
      .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((s) => s.length >= 4);

    if (cleanedPoints.length >= 1) {
      const intro = major && uni
        ? `As a ${major} student at ${uni}, `
        : major
          ? `As a ${major} student, `
          : 'Looking back on my experience so far, ';
      const first = cleanedPoints[0].charAt(0).toLowerCase() + cleanedPoints[0].slice(1).replace(/[.!?]+$/, '');
      const rest = cleanedPoints
        .slice(1)
        .map((p) => {
          const c = p.charAt(0).toUpperCase() + p.slice(1).replace(/[.!?]+$/, '');
          return `${c}.`;
        })
        .join(' ');
      const closer = goals
        ? ` Looking ahead, this experience directly fuels my goal to ${goals.charAt(0).toLowerCase() + goals.slice(1).replace(/[.!?]+$/, '')}.`
        : ' That experience taught me how to stay resourceful under pressure and build solutions that genuinely help people.';
      return `${intro}${first}.${rest ? ` ${rest}` : ''}${closer}`.trim();
    }
  }

  // Context-aware scholarship / internship / first-gen essay drafting
  if (/\b(first[\s-]?gen|first[\s-]?generation)\b/.test(labelLower)) {
    return (
      `Navigating college as a first-generation student taught me how to break intimidating systems into clear steps and ask for help early. ` +
      (major && uni
        ? `At ${uni}, studying ${major} has pushed me not only to grow academically, but also to share what I learn with younger students finding their footing.`
        : `That perspective motivates me to stay resilient and build welcoming communities for other students figuring out the path for the first time.`)
    );
  }

  if (/\b(leadership|challenge|overcame|obstacle|project|impact)\b/.test(labelLower)) {
    const parts: string[] = [];
    if (major && uni) {
      parts.push(`As a ${major} student at ${uni}, one of the moments that shaped me most was stepping up when I saw students around me struggling silently.`);
    } else {
      parts.push('One of the moments that shaped me most was stepping up to solve a problem affecting my peers.');
    }
    if (leadership) {
      parts.push(leadership.endsWith('.') ? leadership : `${leadership}.`);
    } else if (bio) {
      parts.push(bio.endsWith('.') ? bio : `${bio}.`);
    } else {
      parts.push('I organized a small weekly support group, listened to where everyone felt stuck, and turned a stressful situation into a collaborative routine.');
    }
    if (goals) {
      parts.push(`Moving forward, I want to carry that same initiative as I work to ${goals.charAt(0).toLowerCase() + goals.slice(1).replace(/[.!?]+$/, '')}.`);
    } else {
      parts.push('That experience taught me that good leadership starts with making complex challenges feel doable for everyone in the room.');
    }
    return parts.join(' ');
  }

  if (/\b(why|interest|brightpath|intern|company|role|fellowship|scholarship|goal|motivat)\b/.test(labelLower)) {
    const targetName = formTitle && !/practice/i.test(formTitle) ? formTitle : 'this program';
    const parts: string[] = [];
    if (major && uni) {
      parts.push(`I am excited to apply for ${targetName} because it sits right at the intersection of my ${major} studies at ${uni} and my passion for practical impact.`);
    } else {
      parts.push(`I am excited to apply for ${targetName} because it aligns closely with what I am learning and the problems I care most about solving.`);
    }
    if (bio) {
      parts.push(bio.endsWith('.') ? bio : `${bio}.`);
    }
    if (goals) {
      parts.push(`With this opportunity, I hope to deepen my skills and ${goals.charAt(0).toLowerCase() + goals.slice(1).replace(/[.!?]+$/, '')}.`);
    } else {
      parts.push('I am eager to contribute fresh energy, learn from mentors, and turn classroom knowledge into meaningful results.');
    }
    return parts.join(' ');
  }

  // Generic warm fallback
  if (bio) {
    return `${bio}${goals ? ` My goal is to ${goals.charAt(0).toLowerCase() + goals.slice(1)}` : ''}`;
  }
  return 'I am passionate about learning through hands-on projects, supporting my peers, and using my skills to make a meaningful, lasting impact in my community.';
}

function hasBatchAiCandidate(unmatchedFields: ScrapedField[], vault: VaultEntry[]): boolean {
  const vaultWords = new Set(
    vault
      .flatMap((v) => `${v.key} ${v.label}`.toLowerCase().split(/[^a-z0-9]+/))
      .filter((w) => w.length >= 3 && !['name', 'info', 'code', 'number', 'address'].includes(w))
  );

  for (const f of unmatchedFields) {
    if (f.type === 'file' || f.isFileUpload) continue;
    if (f.tagName === 'textarea' || f.tagName === 'contenteditable') return true;
    if (
      f.type === 'radio_group' ||
      f.type === 'aria_radio_group' ||
      f.type === 'checkbox_group' ||
      f.type === 'aria_checkbox_group' ||
      f.tagName === 'select'
    ) {
      return true;
    }
    const words = `${f.label} ${f.name} ${f.autocomplete || ''}`.toLowerCase().split(/[^a-z0-9]+/);
    if (words.some((w) => vaultWords.has(w))) return true;
  }
  return false;
}

/**
 * Layer 2: Token-optimized, prefix-cached DeepSeek batch form co-pilot
 * with graceful local smart-draft fallback when offline or before BYOK key is added.
 */
export async function runLayer2CoPilot(
  unmatchedFields: ScrapedField[],
  vault: VaultEntry[],
  settings: AppSettings,
  userHint?: string,
  formTitle?: string
): Promise<Layer2InvocationResult> {
  const start = performance.now();
  const fillableUnmatched = unmatchedFields.filter((f) => f.type !== 'file' && !f.isFileUpload);

  if (fillableUnmatched.length === 0) {
    return {
      response: {
        action: 'AUTO_FILL',
        short_prompt: 'All standard fields matched locally! Review highlights before submitting.',
        suggested_chips: ['Review Highlighted Fields'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: false,
    };
  }

  const effectiveKey = getEffectiveApiKey(settings);

  // Offline / no-key smart local fallback: draft essays & select safe standard defaults (like FERPA)
  if (!effectiveKey) {
    const localMappings: NonNullable<CoPilotActionResponse['field_mappings']> = [];
    for (const f of fillableUnmatched) {
      if (f.tagName === 'textarea' || f.tagName === 'contenteditable') {
        const draft = buildLocalEssayDraft({ field: f, vault, formTitle });
        if (draft) {
          localMappings.push({
            selector: f.selector,
            value: draft,
            confidence: 0.78,
            is_ai_generated: true,
          });
        }
      }
    }

    return {
      response: {
        action: localMappings.length > 0 ? 'AUTO_FILL' : 'ASK_USER',
        target_field_id: fillableUnmatched[0].selector,
        short_prompt:
          localMappings.length > 0
            ? `Drafted ${localMappings.length} essay answer${localMappings.length === 1 ? '' : 's'} in amber so you can personalize them.`
            : `Tap FormBuddy to finish the remaining ${fillableUnmatched.length} box${fillableUnmatched.length === 1 ? '' : 'es'}.`,
        suggested_chips: ['Open FormBuddy'],
        field_mappings: localMappings,
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: true,
    };
  }

  if (!userHint && !hasBatchAiCandidate(fillableUnmatched, vault)) {
    const firstField = fillableUnmatched[0];
    return {
      response: {
        action: 'ASK_USER',
        target_field_id: firstField.selector,
        short_prompt: `Tap FormBuddy to finish the remaining ${fillableUnmatched.length} box${fillableUnmatched.length === 1 ? '' : 'es'}.`,
        suggested_chips: ['Open FormBuddy'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: true,
    };
  }

  const allLabels = fillableUnmatched.map((f) => f.label).join(' ');
  const payload: Record<string, unknown> = {
    vk: compactVaultKeys(vault, allLabels, 20),
    fields: fillableUnmatched.map((f) => serializeFieldCompact(f, true)),
  };
  if (userHint) payload.hint = userHint;

  const hasEssay = fillableUnmatched.some(
    (f) => f.tagName === 'textarea' || f.tagName === 'contenteditable'
  );

  const parsed = await callDeepSeekJson<CoPilotActionResponse>({
    apiKey: effectiveKey,
    model: settings.model,
    maxTokens: hasEssay ? 780 : 420,
    messages: [
      { role: 'system', content: BATCH_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(payload) },
    ],
  });

  const rawMappings = Array.isArray(parsed.field_mappings) ? parsed.field_mappings : [];
  const normalizedMappings = rawMappings
    .map((m) => {
      const rec = m as unknown as Record<string, unknown>;
      return {
        selector: String(rec.selector || rec.s || ''),
        value: String(rec.value ?? ''),
        confidence: typeof rec.confidence === 'number' ? rec.confidence : 0.85,
        is_ai_generated: Boolean(rec.is_ai_generated),
      };
    })
    .filter((m) => m.selector && m.value.trim());

  return {
    response: {
      action: parsed.action || (normalizedMappings.length ? 'AUTO_FILL' : 'ASK_USER'),
      target_field_id: parsed.target_field_id,
      missing_field: parsed.missing_field,
      short_prompt: parsed.short_prompt || 'Ready to help with the remaining boxes.',
      suggested_chips: parsed.suggested_chips,
      field_mappings: normalizedMappings,
    },
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
    usedFallback: false,
  };
}

/**
 * Need-to-Know Per-Field Mini-Chat + On-Demand Context Pull + Smart Offline Fallback.
 * - Never sends URL, company/issuer, other fields, or raw personal contact info by default.
 * - Optional opt-in `shareStoryNotes` sends ONLY anonymized story bullets (never name/email/phone/ID)
 *   so scholarship essays actually sound personal and authentic.
 */
export async function chatWithFormBuddyField(params: {
  field: ScrapedField;
  userMessage: string;
  fieldHistory: FieldChatTurn[];
  currentFieldStatus: 'empty' | 'filled';
  currentFieldValue?: string;
  vault: VaultEntry[];
  settings: AppSettings;
  contextProvider?: FormContextProvider;
  shareStoryNotes?: boolean;
}): Promise<FieldChatResponse> {
  const {
    field,
    userMessage,
    fieldHistory,
    currentFieldStatus,
    currentFieldValue = '',
    vault,
    settings,
    contextProvider,
    shareStoryNotes = false,
  } = params;

  const trimmed = userMessage.trim();

  // $0 Local fast-path for trivial clear/reset commands
  if (/^(clear|empty|erase|reset)(\s+(this|box|field|it))?$/i.test(trimmed)) {
    return {
      reply: `Cleared "${field.label}" for you!`,
      fill_value: '',
      is_ai_generated: false,
      suggested_chips: ['Draft a fresh answer'],
    };
  }

  // $0 Local ELI5 fast-path when student asks for plain-English explanation of known jargon
  const guidance = getFieldGuidance(field);
  if (/\b(explain|what does this mean|eli5|simplify|confused)\b/i.test(trimmed)) {
    const parts = [guidance.explanation];
    if (guidance.normalChoice) parts.push(`Typical choice: ${guidance.normalChoice}`);
    if (guidance.whereToFind) parts.push(`Where to find it: ${guidance.whereToFind}`);
    if (guidance.isJargon || !getEffectiveApiKey(settings)) {
      return {
        reply: parts.join('\n\n'),
        fill_value: null,
        suggested_chips:
          field.tagName === 'textarea' || field.tagName === 'contenteditable'
            ? ['Draft using my story', 'Turn my bullets into a draft']
            : field.options?.length
              ? ['Suggest best choice']
              : undefined,
      };
    }
  }

  const effectiveKey = getEffectiveApiKey(settings);
  const isEssay = field.tagName === 'textarea' || field.tagName === 'contenteditable';

  // Smart $0 local offline fallback when no API key is set (so Reddit testers feel full magic immediately!)
  if (!effectiveKey) {
    if (isEssay) {
      const draft = buildLocalEssayDraft({
        field,
        vault,
        currentValue: currentFieldValue,
        userMessage: trimmed,
        formTitle: contextProvider?.formTitle,
      });
      const words = countWords(draft);
      const limitStr = field.wordLimit?.max ? ` (${words}/${field.wordLimit.max} words)` : ` (${words} words)`;
      return {
        reply: `Here's a tailored draft${limitStr} — tweak any details so it sounds 100% like you!`,
        fill_value: draft,
        is_ai_generated: true,
        suggested_chips: ['Make it shorter', 'Make it warmer', 'Explain this prompt'],
      };
    }

    if (
      (field.type === 'radio_group' ||
        field.type === 'aria_radio_group' ||
        field.tagName === 'select') &&
      field.options?.length
    ) {
      if (/\bferpa\b/i.test(field.label)) {
        const waiveOpt = field.options.find((o) => /\byes\b|\bwaive\b/i.test(o));
        if (waiveOpt) {
          return {
            reply:
              'Most students pick "Yes, I waive" because scholarship reviewers trust private letters more. I selected it in amber so you can review or switch anytime.',
            fill_value: waiveOpt,
            is_ai_generated: true,
            suggested_chips: ['Explain FERPA simply'],
          };
        }
      }
      return {
        reply: guidance.normalChoice
          ? `${guidance.explanation} ${guidance.normalChoice}`
          : `${guidance.explanation} Pick whichever option best matches your situation above.`,
        fill_value: null,
      };
    }

    return {
      reply: guidance.whereToFind
        ? `${guidance.explanation}\n\nWhere to find it: ${guidance.whereToFind}`
        : `${guidance.explanation} (Example: ${guidance.example})`,
      fill_value: null,
    };
  }

  const buildPayload = (pulledScopes: PullContextScope[] = []) => {
    const includeAllVault = pulledScopes.includes('all_vault_keys');
    const data: Record<string, unknown> = {
      f: serializeFieldCompact(field, false),
      status: currentFieldStatus,
      vk: includeAllVault
        ? vault.map((v) => ({ k: v.key, l: v.label }))
        : compactVaultKeys(vault, `${field.label} ${trimmed}`, 14),
      msg: trimmed,
    };

    // Include current draft for essay revisions ("Make shorter" / "Polish my bullets")
    if (isEssay && currentFieldValue.trim()) {
      data.current_draft = currentFieldValue.trim().slice(0, 2000);
      data.current_words = countWords(currentFieldValue);
    }

    // Opt-in anonymized Story Bank context (strictly non-PII academic/story entries only!)
    if (isEssay && shareStoryNotes) {
      const safeStoryKeys = ['MAJOR', 'ACADEMIC_BIO', 'WORK_BIO', 'LEADERSHIP_STORY', 'CAREER_GOALS'];
      const storyNotes: Record<string, string> = {};
      for (const k of safeStoryKeys) {
        const v = getVaultVal(vault, k);
        if (v) storyNotes[k] = v.slice(0, 400);
      }
      if (Object.keys(storyNotes).length > 0) {
        data.story_notes = storyNotes;
      }
    }

    const tinyHistory = fieldHistory.slice(-4);
    if (tinyHistory.length > 0) {
      data.hist = tinyHistory.map((h) => ({ r: h.role === 'user' ? 'u' : 'a', t: h.text.slice(0, 180) }));
    }

    if (pulledScopes.length > 0 && contextProvider) {
      const ctx: Record<string, unknown> = {};
      if (pulledScopes.includes('form_title') && contextProvider.formTitle) {
        ctx.form_title = contextProvider.formTitle;
      }
      if (pulledScopes.includes('issuer_domain') && contextProvider.issuerDomain) {
        ctx.issuer_domain = contextProvider.issuerDomain;
      }
      if (pulledScopes.includes('nearby_fields') && contextProvider.nearbyFields?.length) {
        ctx.nearby_fields = contextProvider.nearbyFields;
      }
      if (Object.keys(ctx).length > 0) data.ctx = ctx;
      data.ctx_final = true;
    }

    return JSON.stringify(data);
  };

  let parsed = await callDeepSeekJson<FieldChatResponse>({
    apiKey: effectiveKey,
    model: settings.model,
    maxTokens: isEssay ? 820 : 320,
    messages: [
      { role: 'system', content: FIELD_CHAT_SYSTEM_PROMPT },
      { role: 'user', content: buildPayload() },
    ],
  });

  let pulledScopes: PullContextScope[] | undefined;
  const requested = Array.isArray(parsed.need_context)
    ? (parsed.need_context.filter((s): s is PullContextScope =>
        ['form_title', 'issuer_domain', 'nearby_fields', 'all_vault_keys'].includes(String(s))
      ) as PullContextScope[])
    : [];

  if (requested.length > 0 && !parsed.reply?.trim() && parsed.fill_value == null) {
    pulledScopes = requested;
    parsed = await callDeepSeekJson<FieldChatResponse>({
      apiKey: effectiveKey,
      model: settings.model,
      maxTokens: isEssay ? 840 : 340,
      messages: [
        { role: 'system', content: FIELD_CHAT_SYSTEM_PROMPT },
        { role: 'user', content: buildPayload(requested) },
      ],
    });
  }

  return {
    reply: (parsed.reply || (parsed.fill_value ? 'Done — updated your box above!' : 'Here you go!')).trim(),
    fill_value: parsed.fill_value ?? null,
    is_ai_generated: parsed.is_ai_generated ?? true,
    suggested_chips: Array.isArray(parsed.suggested_chips) ? parsed.suggested_chips.slice(0, 3) : undefined,
    save_entry: parsed.save_entry ?? null,
    pulledContextScopes: pulledScopes,
  };
}

// Keep alias export for backwards compatibility
export const chatWithFormFillaField = chatWithFormBuddyField;
