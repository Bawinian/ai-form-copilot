import { GoogleGenAI } from '@google/genai';
import type { AppSettings, CoPilotActionResponse, ScrapedField, VaultEntry } from '../types/copilot';
import { buildMaskedVaultSchema } from './tokenizer';
import { getEffectiveApiKey } from './vault';

const COPILOT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['AUTO_FILL', 'ASK_USER', 'SOLVE_CAPTCHA', 'UPLOAD_FILE'],
    },
    target_field_id: { type: 'string' },
    missing_field: { type: 'string' },
    short_prompt: { type: 'string' },
    suggested_chips: {
      type: 'array',
      items: { type: 'string' },
    },
    field_mappings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          value: { type: 'string' },
          confidence: { type: 'number' },
          is_ai_generated: { type: 'boolean' },
        },
        required: ['selector', 'value', 'confidence', 'is_ai_generated'],
      },
    },
  },
  required: ['action', 'short_prompt'],
} as const;

export interface Layer2InvocationResult {
  response: CoPilotActionResponse;
  latencyMs: number;
  usedFallback: boolean;
}

/**
 * Layer 2: Stateless Gemini Flash tool-calling / structured JSON engine.
 * Zero PII leaves the device: only scraped DOM labels and {{TOKEN}} keys are sent.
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
        short_prompt: 'All fields matched locally via Layer 1 ($0, 0 tokens). Review green highlights before submitting.',
        suggested_chips: ['Review Highlighted Fields'],
        field_mappings: [],
      },
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      usedFallback: false,
    };
  }

  // If neither built-in nor BYOK key is configured yet, return a helpful deterministic fallback
  const effectiveKey = getEffectiveApiKey(settings);
  if (!effectiveKey) {
    const firstField = unmatchedFields[0];
    const isEssay = firstField.tagName === 'textarea';
    return {
      response: {
        action: isEssay ? 'AUTO_FILL' : 'ASK_USER',
        target_field_id: firstField.selector,
        missing_field: isEssay ? undefined : firstField.label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
        short_prompt: isEssay
          ? `Add a Gemini API key in Settings for tailored AI drafts, or tap a chip to insert a saved bio into "${firstField.label}".`
          : `I couldn't find "${firstField.label}" in your Local Vault. Type it once and save it for future forms.`,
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
    placeholder: f.placeholder,
    required: f.required,
    options: f.options,
  }));

  const prompt = [
    'You are a stateless, ADHD-friendly form-filling co-pilot.',
    'STRICT PRIVACY RULE: You NEVER see raw user PII. Use exact {{TOKEN}} placeholders from available_vault_tokens whenever a field maps to stored data (set is_ai_generated: false).',
    'For open-ended essay/motivation/short-answer fields, draft a concise, warm 2-3 sentence response referencing {{MAJOR}}, {{UNIVERSITY}}, or {{ACADEMIC_BIO}} where helpful, and set is_ai_generated: true.',
    'If a required personal/specific field has no matching vault token and cannot be drafted, set action to "ASK_USER", set missing_field to a SCREAMING_SNAKE_CASE key, and provide a short, encouraging micro-prompt.',
    'Keep short_prompt under 140 characters. Provide 2-3 quick-tap suggested_chips.',
    userHint ? `User quick-tap hint: ${userHint}` : '',
    `available_vault_tokens: ${JSON.stringify(maskedVault)}`,
    `unmatched_form_fields: ${JSON.stringify(sanitizedFields)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const client = new GoogleGenAI({ apiKey: effectiveKey });

  const interaction = await client.interactions.create({
    model: settings.model,
    input: prompt,
    store: false,
    response_format: COPILOT_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
  });

  const rawText = interaction.output_text;
  if (!rawText) {
    throw new Error('Gemini returned an empty structured response.');
  }

  const parsed = JSON.parse(rawText) as CoPilotActionResponse;

  return {
    response: parsed,
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
    usedFallback: false,
  };
}
