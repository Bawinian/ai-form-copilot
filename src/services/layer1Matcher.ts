import type { FieldMapping, ScrapedField, VaultEntry } from '../types/copilot';

interface MatchRule {
  vaultKey: string;
  patterns: RegExp[];
}

const LAYER1_RULES: MatchRule[] = [
  { vaultKey: 'FIRST_NAME', patterns: [/\bfirst[\s_-]*name\b/i, /\bgiven[\s_-]*name\b/i, /\bfname\b/i] },
  { vaultKey: 'LAST_NAME', patterns: [/\blast[\s_-]*name\b/i, /\bsurname\b/i, /\bfamily[\s_-]*name\b/i, /\blname\b/i] },
  { vaultKey: 'FULL_NAME', patterns: [/\bfull[\s_-]*name\b/i, /^name$/i, /\bapplicant[\s_-]*name\b/i] },
  { vaultKey: 'EMAIL', patterns: [/\be-?mail\b/i] },
  { vaultKey: 'PHONE', patterns: [/\bphone\b/i, /\bmobile\b/i, /\btel(ephone)?\b/i] },
  { vaultKey: 'CITY', patterns: [/\bcity\b/i, /\blocation\b/i] },
  { vaultKey: 'UNIVERSITY', patterns: [/\buniversity\b/i, /\bcollege\b/i, /\binstitution\b/i, /\bschool\b/i] },
  { vaultKey: 'MAJOR', patterns: [/\bmajor\b/i, /\bfield[\s_-]*of[\s_-]*study\b/i, /\bdegree[\s_-]*program\b/i] },
  { vaultKey: 'GPA', patterns: [/\bgpa\b/i, /\bgrade[\s_-]*point\b/i] },
  { vaultKey: 'GRADUATION_YEAR', patterns: [/\bgrad(uation)?[\s_-]*year\b/i, /\bclass[\s_-]*of\b/i] },
  { vaultKey: 'LINKEDIN_URL', patterns: [/\blinkedin\b/i] },
  { vaultKey: 'PORTFOLIO_URL', patterns: [/\bportfolio\b/i, /\bgithub\b/i, /\bwebsite\b/i] },
];

export interface Layer1Result {
  matched: FieldMapping[];
  unmatched: ScrapedField[];
  latencyMs: number;
}

/**
 * Layer 1: Local $0 / 0-token deterministic field matcher.
 * Returns tokenized mappings ({{KEY}}) and leaves complex/open-ended fields for Layer 2.
 */
export function runLayer1Matcher(fields: ScrapedField[], vault: VaultEntry[]): Layer1Result {
  const start = performance.now();
  const availableKeys = new Set(vault.filter((v) => v.value.trim().length > 0).map((v) => v.key));

  const matched: FieldMapping[] = [];
  const unmatched: ScrapedField[] = [];

  for (const field of fields) {
    // Skip file inputs or hidden fields
    if (field.type === 'file' || field.type === 'hidden') {
      continue;
    }

    const haystack = `${field.label} ${field.name} ${field.id} ${field.placeholder}`.trim();
    let foundKey: string | null = null;

    // Textareas are usually essays/open-ended prompts -> route to Layer 2
    if (field.tagName !== 'textarea') {
      for (const rule of LAYER1_RULES) {
        if (!availableKeys.has(rule.vaultKey)) continue;
        if (rule.patterns.some((rx) => rx.test(haystack))) {
          foundKey = rule.vaultKey;
          break;
        }
      }
    }

    if (foundKey) {
      matched.push({
        selector: field.selector,
        value: `{{${foundKey}}}`,
        confidence: 0.96,
        is_ai_generated: false,
      });
    } else {
      unmatched.push(field);
    }
  }

  return {
    matched,
    unmatched,
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
  };
}
