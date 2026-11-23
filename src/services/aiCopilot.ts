import type { AppSettings, CoPilotActionResponse, ScrapedField, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { buildMaskedVaultSchema } from './tokenizer';
import { getEffectiveApiKey } from './vault';

export interface Layer2InvocationResult {
  response: CoPilotActionResponse;
  latencyMs: number;
  usedFallback: boolean;
}

/**
 * Layer 2: Stateless DeepSeek structured JSON form-filling co-pilot.
 * Zero PII leaves the device: only scraped DOM labels/selectors and {{TOKEN}} keys are sent.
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
  if (!effectiveKey) {
    const firstField = unmatchedFields[0];
    const isEssay = firstField.tagName === 'textarea';
    return {
      response: {
        action: isEssay ? 'AUTO_FILL' : 'ASK_USER',
        target_field_id: firstField.selector,
        missing_field: isEssay
          ? undefined
          : firstField.label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
        short_prompt: isEssay
          ? `Add a DeepSeek API key in Settings for tailored AI drafts, or tap a chip to insert a saved bio into "${firstField.label}".`
          : `I couldn't find "${firstField.label}" in your saved info. Type it once and save it for future forms.`,
        suggested_chips: isEssay
          ? ['Use Academic Bio', 'Use Work Bio', 'Skip Field']
          : ['Skip Field'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: true,
    };
  }

  const maskedVault = buildMaskedVaultSchema(vault);
  const sanitizedFields = unmatchedFields.map((f) => ({
    selector: f.selector,
    label: f.label,
    tagName: f.tagName,
    type: f.type,
    autocomplete: f.autocomplete || '',
    placeholder: f.placeholder,
    required: f.required,
    options: f.options,
  }));

  const systemPrompt = [
    'You are a stateless, ADHD-friendly form-filling co-pilot.',
    'STRICT PRIVACY RULE: You NEVER see raw user PII. Use exact {{TOKEN}} placeholders from available_vault_tokens whenever a field maps to stored data (set is_ai_generated: false).',
    'STRICT SECURITY RULE: Never request or invent passwords, PINs, SSNs, credit/debit card numbers, bank accounts, or passport/national ID numbers in normal text — direct the user to Secure Input Mode for confidential fields.',
    'ONLY map fields that genuinely correspond to a token in available_vault_tokens (for example, "Organization" or "School" -> "{{UNIVERSITY}}", "Address Level 2" or "Town" -> "{{CITY}}", "Full Name" or "Name" -> "{{FULL_NAME}}").',
    'NEVER invent or hallucinate personal facts (like street addresses, postal codes, phone numbers, dates of birth, or reference names) if no matching token exists — simply omit those fields from field_mappings so the app asks the user directly.',
    'For open-ended essay/motivation/query/comment textarea fields, draft a concise, warm 2-sentence response referencing {{MAJOR}}, {{UNIVERSITY}}, or {{ACADEMIC_BIO}} where helpful, and set is_ai_generated: true.',
    'Keep short_prompt under 140 characters. Provide 2-3 quick-tap suggested_chips.',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{"action": "AUTO_FILL"|"ASK_USER"|"SOLVE_CAPTCHA"|"UPLOAD_FILE", "target_field_id"?: string, "missing_field"?: string, "short_prompt": string, "suggested_chips"?: string[], "field_mappings": [{"selector": string, "value": string, "confidence": number, "is_ai_generated": boolean}]}',
  ].join('\n');

  const userPayload = [
    userHint ? `User quick-tap hint: ${userHint}` : '',
    `available_vault_tokens: ${JSON.stringify(maskedVault)}`,
    `unmatched_form_fields: ${JSON.stringify(sanitizedFields)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const parsed = await callDeepSeekJson<CoPilotActionResponse>({
    apiKey: effectiveKey,
    model: settings.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
  });

  return {
    response: {
      action: parsed.action || (parsed.field_mappings?.length ? 'AUTO_FILL' : 'ASK_USER'),
      target_field_id: parsed.target_field_id,
      missing_field: parsed.missing_field,
      short_prompt: parsed.short_prompt || 'Ready to help with the remaining fields.',
      suggested_chips: parsed.suggested_chips,
      field_mappings: Array.isArray(parsed.field_mappings) ? parsed.field_mappings : [],
    },
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
    usedFallback: false,
  };
}

export interface ResolvedFieldInput {
  resolved_value: string;
  is_ai_generated: boolean;
  note?: string;
}

/**
 * Resolves a user's natural-language instruction for a specific form field
 * (e.g. "whatever the postal code for gwagwalada, nigeria is" -> "902101")
 * using DeepSeek without exposing raw vault PII.
 */
export async function resolveUserFieldInput(
  field: ScrapedField,
  userInstruction: string,
  vault: VaultEntry[],
  settings: AppSettings
): Promise<ResolvedFieldInput> {
  const effectiveKey = getEffectiveApiKey(settings);
  if (!effectiveKey) {
    return { resolved_value: userInstruction, is_ai_generated: false };
  }

  const maskedVault = buildMaskedVaultSchema(vault);
  const systemPrompt = [
    'You are FormBuddy, a helpful form-filling co-pilot.',
    'The user typed a natural-language instruction or rough answer for a specific form field.',
    'Resolve their request into ONLY the exact, clean value that belongs inside that form box.',
    'Examples:',
    '- Field "Postal Code", user says "whatever the postal code for gwagwalada, nigeria is" -> {"resolved_value": "902101", "is_ai_generated": true, "note": "Filled 902101 for Gwagwalada, Abuja (double-check yellow box)."}',
    '- Field "Country (2-digit abbreviation)", user says "code for nigeria" -> {"resolved_value": "NG", "is_ai_generated": true}',
    '- Field "Organization", user says "use my university" -> {"resolved_value": "{{UNIVERSITY}}", "is_ai_generated": false}',
    '- For essay/textarea prompts, polish the user\'s rough thoughts into a concise, warm 2-sentence answer.',
    'Respect field constraints like maxLength or select options when provided.',
    'Return ONLY a valid JSON object: {"resolved_value": string, "is_ai_generated": boolean, "note"?: string}',
  ].join('\n');

  const userPayload = JSON.stringify({
    field: {
      label: field.label,
      type: field.type,
      tagName: field.tagName,
      maxLength: field.maxLength,
      options: field.options,
      autocomplete: field.autocomplete,
    },
    available_vault_tokens: maskedVault,
    user_input: userInstruction,
  });

  const parsed = await callDeepSeekJson<ResolvedFieldInput>({
    apiKey: effectiveKey,
    model: settings.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
  });

  return {
    resolved_value: (parsed.resolved_value || userInstruction).trim(),
    is_ai_generated: parsed.is_ai_generated ?? true,
    note: parsed.note,
  };
}
