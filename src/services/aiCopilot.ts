import type { AppSettings, CoPilotActionResponse, ScrapedField, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { getEffectiveApiKey } from './vault';

export interface Layer2InvocationResult {
  response: CoPilotActionResponse;
  latencyMs: number;
  usedFallback: boolean;
}

export type PullContextScope = 'form_title' | 'issuer_domain' | 'nearby_fields' | 'all_vault_keys';

export interface FormContextProvider {
  formTitle?: string;
  issuerDomain?: string; // Hostname/clean path only — query strings stripped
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

// Prefix-stable system prompts (identical byte-for-byte across calls for DeepSeek KV cache hits!)
const BATCH_SYSTEM_PROMPT = [
  'You are FormFilla, a concise, privacy-first form co-pilot.',
  'PRIVACY: Never see/invent raw PII. Map personal fields ONLY using exact {{KEY}} placeholders from vk (is_ai_generated:false). Never request/invent passwords, PINs, SSNs, cards, or IDs.',
  'QUIZ/CHOICE RULE: For knowledge, trivia, exam, or objective multiple-choice questions (radio_group/checkbox_group/select) where no personal vk applies, pick the most likely correct option label verbatim (is_ai_generated:true).',
  'PERSONAL RULE: Never fabricate personal facts (street, postal code, reference name, phone, DOB) if missing from vk — omit them.',
  'ESSAYS: For open-ended textareas, draft a warm 2-sentence answer using {{MAJOR}}/{{UNIVERSITY}}/{{ACADEMIC_BIO}} if present (is_ai_generated:true).',
  'Return ONLY valid JSON: {"action":"AUTO_FILL"|"ASK_USER","short_prompt":string,"suggested_chips"?:string[],"field_mappings":[{"selector":string,"value":string,"confidence":number,"is_ai_generated":boolean}]}',
].join('\n');

const FIELD_CHAT_SYSTEM_PROMPT = [
  'You are FormFilla, a warm, playful, ultra-concise form assistant (concise, zero jargon).',
  'FORMATTING: Format `reply` in clean, scannable Markdown — use **bold** for key concepts, short `-` bullets for tips/steps, and `>` blockquotes for sample answers. Keep it brief and easy to skim.',
  'PRIVACY: You only see vault key names vk=[{k,l}], never raw values. Reference stored info via {{KEY}} tokens (is_ai_generated:false). Never ask for passwords, SSNs, cards, or PINs.',
  'DIRECT FILL vs ADVICE:',
  '- If the user asks a question or needs advice (not asking to fill yet), set fill_value:null and give crisp guidance + 1-3 short suggested_chips.',
  '- If the user asks to fill, suggest/pick the best answer, look up a fact/code, solve a quiz/multiple-choice question, or draft text, put the clean final answer in fill_value (string, or string[] for checkbox_group) matching options format when given.',
  '- For quiz/test or choice fields with no matching vk, ALWAYS pick the most likely correct option (is_ai_generated:true) and explain briefly why.',
  '- TEMPORAL PICKERS: If field type is date/time/datetime-local/month, ALWAYS convert natural language (e.g. "tomorrow", "3:30pm", "March 12") into strict HTML5 format: date="YYYY-MM-DD", time="HH:MM" (24h), datetime-local="YYYY-MM-DDTHH:MM", month="YYYY-MM".',
  'ON-DEMAND CONTEXT: You do NOT see the website/company by default. ONLY if genuinely needed (e.g. "Why this company?"), return {"reply":"","need_context":["form_title","issuer_domain"]} (allowed: form_title, issuer_domain, nearby_fields, all_vault_keys). Otherwise never set need_context.',
  'AUTO-SAVE: If the user shares a reusable personal/academic/professional fact (NOT confidential PII/passwords and NOT quiz trivia), include save_entry:{key,label,value,category} using clean SCREAMING_SNAKE_CASE keys (reusing matching keys from vk when appropriate).',
  'Return ONLY valid JSON: {"reply":string,"fill_value"?:string|string[]|null,"is_ai_generated"?:boolean,"suggested_chips"?:string[],"need_context"?:string[],"save_entry"?:{"key":string,"label":string,"value":string,"category":"personal"|"academic"|"professional"|"custom"}|null}',
].join('\n');

/**
 * Compact vault key schema ({k, l}) filtered to top relevant entries when vault grows large.
 */
function compactVaultKeys(vault: VaultEntry[], hintText = '', maxKeys = 14): Array<{ k: string; l: string }> {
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

/**
 * Token-safe field serializer: sends full labels for small choice lists (<= 25),
 * and only count + 3 format samples for huge dropdowns (like 250 countries/schools).
 */
function serializeFieldCompact(f: ScrapedField, includeSelector = false): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    l: f.label,
    t: f.type,
  };
  if (includeSelector) obj.s = f.selector;
  if (f.description) obj.d = f.description.slice(0, 160);
  if (f.tagName === 'textarea') obj.tag = 'textarea';
  if (f.maxLength && f.maxLength <= 64) obj.max = f.maxLength;
  if (f.autocomplete) obj.ac = f.autocomplete;
  if (f.placeholder && f.placeholder.toLowerCase() !== f.label.toLowerCase()) {
    obj.ph = f.placeholder.slice(0, 60);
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

/**
 * Checks whether calling Layer 2 batch AI is worthwhile (saves tokens by skipping
 * forms whose remaining fields are purely unguessable personal facts with no essays/quizzes).
 */
function hasBatchAiCandidate(unmatchedFields: ScrapedField[], vault: VaultEntry[]): boolean {
  const vaultWords = new Set(
    vault
      .flatMap((v) => `${v.key} ${v.label}`.toLowerCase().split(/[^a-z0-9]+/))
      .filter((w) => w.length >= 3 && !['name', 'info', 'code', 'number', 'address'].includes(w))
  );

  for (const f of unmatchedFields) {
    if (f.tagName === 'textarea') return true;
    if (f.type === 'radio_group' || f.type === 'checkbox_group' || f.tagName === 'select') return true;
    const words = `${f.label} ${f.name} ${f.autocomplete || ''}`.toLowerCase().split(/[^a-z0-9]+/);
    if (words.some((w) => vaultWords.has(w))) return true;
  }
  return false;
}

/**
 * Layer 2: Token-optimized, prefix-cached DeepSeek batch form co-pilot.
 * Zero PII leaves the device: only compact field descriptors and {k,l} vault keys are sent.
 */
export async function runLayer2CoPilot(
  unmatchedFields: ScrapedField[],
  vault: VaultEntry[],
  settings: AppSettings,
  userHint?: string
): Promise<Layer2InvocationResult> {
  const start = performance.now();

  if (unmatchedFields.length === 0) {
    return {
      response: {
        action: 'AUTO_FILL',
        short_prompt: 'All fields matched locally. Review green highlights before submitting.',
        suggested_chips: ['Review Highlighted Fields'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: false,
    };
  }

  const effectiveKey = getEffectiveApiKey(settings);
  if (!effectiveKey || (!userHint && !hasBatchAiCandidate(unmatchedFields, vault))) {
    const firstField = unmatchedFields[0];
    return {
      response: {
        action: 'ASK_USER',
        target_field_id: firstField.selector,
        short_prompt: `Tap FormFilla to finish the remaining ${unmatchedFields.length} box${unmatchedFields.length === 1 ? '' : 'es'}.`,
        suggested_chips: ['Open FormFilla'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: true,
    };
  }

  const allLabels = unmatchedFields.map((f) => f.label).join(' ');
  const payload: Record<string, unknown> = {
    vk: compactVaultKeys(vault, allLabels, 20),
    fields: unmatchedFields.map((f) => serializeFieldCompact(f, true)),
  };
  if (userHint) payload.hint = userHint;

  const parsed = await callDeepSeekJson<CoPilotActionResponse>({
    apiKey: effectiveKey,
    model: settings.model,
    maxTokens: 420,
    messages: [
      { role: 'system', content: BATCH_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(payload) },
    ],
  });

  // Normalize compact selector keys (s or selector)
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
 * Need-to-Know Per-Field Mini-Chat + On-Demand Context Pull (max 1 round-trip).
 * - Never sends URL, company/issuer, other fields, or raw vault values by default.
 * - If DeepSeek returns `need_context`, locally attaches ONLY the requested slice and retries once.
 */
export async function chatWithFormFillaField(params: {
  field: ScrapedField;
  userMessage: string;
  fieldHistory: FieldChatTurn[];
  currentFieldStatus: 'empty' | 'filled';
  vault: VaultEntry[];
  settings: AppSettings;
  contextProvider?: FormContextProvider;
}): Promise<FieldChatResponse> {
  const {
    field,
    userMessage,
    fieldHistory,
    currentFieldStatus,
    vault,
    settings,
    contextProvider,
  } = params;

  const trimmed = userMessage.trim();

  // $0 Local fast-path for trivial clear/reset commands
  if (/^(clear|empty|erase|reset)(\s+(this|box|field|it))?$/i.test(trimmed)) {
    return {
      reply: `Cleared "${field.label}" for you!`,
      fill_value: '',
      is_ai_generated: false,
      suggested_chips: ['Suggest best answer'],
    };
  }

  const effectiveKey = getEffectiveApiKey(settings);
  if (!effectiveKey) {
    return {
      reply: 'Add a DeepSeek API key in AI & Privacy so FormFilla can chat and suggest answers.',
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
        : compactVaultKeys(vault, `${field.label} ${trimmed}`, 12),
      msg: trimmed,
    };

    const tinyHistory = fieldHistory.slice(-4);
    if (tinyHistory.length > 0) {
      data.hist = tinyHistory.map((h) => ({ r: h.role === 'user' ? 'u' : 'a', t: h.text.slice(0, 160) }));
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

  // Turn 1: strict Need-to-Know minimal payload
  let parsed = await callDeepSeekJson<FieldChatResponse>({
    apiKey: effectiveKey,
    model: settings.model,
    maxTokens: 260,
    messages: [
      { role: 'system', content: FIELD_CHAT_SYSTEM_PROMPT },
      { role: 'user', content: buildPayload() },
    ],
  });

  // Optional Turn 2 (capped at 1): On-Demand context pull ONLY if DeepSeek explicitly requested it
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
      maxTokens: 280,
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

export interface ResolvedFieldInput {
  resolved_value: string;
  is_ai_generated: boolean;
  note?: string;
}

export interface WholeFormPlanItem {
  selector: string;
  label: string;
  value: string;
  is_ai_generated: boolean;
}

export interface WholeFormInstructionResult {
  summary: string;
  items: WholeFormPlanItem[];
}

/**
 * Detects when the user asks RapidFill Owl to fill multiple boxes or the entire form
 * based on a topic, podcast, person, or custom instruction.
 */
export function looksLikeWholeFormInstruction(text: string): boolean {
  const t = text.trim();
  if (t.length < 10) return false;
  return /\b(fill\s+(in\s+)?(everything|all(\s+the)?(\s+boxes|\s+fields|\s+inputs)?|the\s+(whole\s+)?form|the\s+rest|remaining|boxes\s+\d|multiple)|complete\s+(the\s+)?(whole\s+)?form|auto[\s-]?fill\s+(about|with|for|everything))\b/i.test(
    t
  );
}

const WHOLE_FORM_INSTRUCTION_PROMPT = [
  'You are RapidFill Owl, a transparent form co-pilot.',
  'The user gave a WHOLE-FORM instruction (e.g. "fill everything you know about X podcast" or "fill all boxes about Y").',
  'INPUT JSON: {fields:[{s,l,d?,t,ph?,opts?}], vk:[{k,l}], form_title?, instruction}.',
  'RULES:',
  '- Read EVERY field label (l) AND written description/constraints (d) carefully (word limits, date formats, radio/select opts).',
  '- Map as many fields as genuinely fit the user instruction or {{KEY}} vault tokens.',
  '- For radio_group/checkbox_group/select fields, pick ONLY verbatim values from opts.',
  '- Never fabricate sensitive personal secrets (SSN, cards, passwords). If you are unsure of a specific recent fact, mention it briefly in summary.',
  '- Return ONLY valid JSON: {"summary":string,"mappings":[{"selector":string,"value":string,"is_ai_generated":boolean}]}',
].join('\n');

export async function runWholeFormInstruction(
  fields: ScrapedField[],
  instruction: string,
  vault: VaultEntry[],
  settings: AppSettings,
  formTitle?: string
): Promise<WholeFormInstructionResult> {
  const fillable = fields.filter((f) => f.type !== 'submit');
  const effectiveKey = getEffectiveApiKey(settings);
  if (!effectiveKey || fillable.length === 0) {
    return {
      summary: 'No fillable boxes or AI key available right now.',
      items: [],
    };
  }

  const payload: Record<string, unknown> = {
    fields: fillable.slice(0, 28).map((f) => serializeFieldCompact(f, true)),
    vk: compactVaultKeys(vault, `${instruction} ${fillable.map((f) => f.label).join(' ')}`, 16),
    instruction: instruction.trim(),
  };
  if (formTitle) payload.form_title = formTitle.slice(0, 120);

  const parsed = await callDeepSeekJson<{
    summary?: string;
    mappings?: Array<{ selector: string; value: string; is_ai_generated?: boolean }>;
  }>({
    apiKey: effectiveKey,
    model: settings.model,
    maxTokens: 650,
    messages: [
      { role: 'system', content: WHOLE_FORM_INSTRUCTION_PROMPT },
      { role: 'user', content: JSON.stringify(payload) },
    ],
  });

  const fieldBySel = new Map(fillable.map((f) => [f.selector, f]));
  const items: WholeFormPlanItem[] = [];
  for (const m of parsed.mappings ?? []) {
    const field = fieldBySel.get(m.selector);
    const val = typeof m.value === 'string' ? m.value.trim() : '';
    if (!field || !val) continue;
    items.push({
      selector: field.selector,
      label: field.label,
      value: val,
      is_ai_generated: m.is_ai_generated ?? true,
    });
  }

  return {
    summary:
      parsed.summary?.trim() ||
      (items.length > 0
        ? `Here's my plan for ${items.length} box${items.length === 1 ? '' : 'es'} — review or tweak any value below before launching Laser Fill!`
        : "I couldn't find confident matches for that instruction — try giving a bit more detail!"),
    items,
  };
}

/**
 * Backwards-compatible wrapper around chatWithFormFillaField.
 */
export async function resolveUserFieldInput(
  field: ScrapedField,
  userInstruction: string,
  vault: VaultEntry[],
  settings: AppSettings
): Promise<ResolvedFieldInput> {
  const res = await chatWithFormFillaField({
    field,
    userMessage: userInstruction,
    fieldHistory: [],
    currentFieldStatus: 'empty',
    vault,
    settings,
  });
  const val = Array.isArray(res.fill_value)
    ? res.fill_value.join(', ')
    : typeof res.fill_value === 'string'
      ? res.fill_value
      : userInstruction;
  return {
    resolved_value: val.trim(),
    is_ai_generated: res.is_ai_generated ?? true,
    note: res.reply,
  };
}
