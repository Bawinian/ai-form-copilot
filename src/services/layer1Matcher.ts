import type { FieldMapping, ScrapedField, VaultEntry } from '../types/copilot';

interface MatchRule {
  vaultKey: string;
  patterns: RegExp[];
}

const AUTOCOMPLETE_MAP: Record<string, string> = {
  name: 'FULL_NAME',
  'given-name': 'FIRST_NAME',
  'family-name': 'LAST_NAME',
  email: 'EMAIL',
  tel: 'PHONE',
  'tel-national': 'PHONE',
  organization: 'UNIVERSITY',
  'street-address': 'STREET_ADDRESS',
  'address-line1': 'STREET_ADDRESS',
  'address-level2': 'CITY',
  'address-level1': 'STATE',
  'postal-code': 'POSTAL_CODE',
  country: 'COUNTRY',
  'country-name': 'COUNTRY',
  url: 'PORTFOLIO_URL',
};

const LAYER1_RULES: MatchRule[] = [
  { vaultKey: 'FIRST_NAME', patterns: [/\bfirst[\s_-]*name\b/i, /\bgiven[\s_-]*name\b/i, /\bfname\b/i] },
  { vaultKey: 'LAST_NAME', patterns: [/\blast[\s_-]*name\b/i, /\bsurname\b/i, /\bfamily[\s_-]*name\b/i, /\blname\b/i] },
  { vaultKey: 'PREFERRED_NAME', patterns: [/\bpreferred[\s_-]*name\b/i, /\bnickname\b/i] },
  { vaultKey: 'FULL_NAME', patterns: [/\bfull[\s_-]*name\b/i, /^name$/i, /\bapplicant[\s_-]*name\b/i, /\byour[\s_-]*name\b/i] },
  { vaultKey: 'PRONOUNS', patterns: [/\bpronouns?\b/i] },
  { vaultKey: 'EMAIL', patterns: [/\be-?mail\b/i] },
  { vaultKey: 'PHONE', patterns: [/\bphone\b/i, /\bmobile\b/i, /\btel(ephone)?\b/i] },
  { vaultKey: 'STREET_ADDRESS', patterns: [/\bstreet[\s_-]*address\b/i, /\baddress[\s_-]*line[\s_-]*1\b/i] },
  { vaultKey: 'CITY', patterns: [/\bcity\b/i, /\btown\b/i] },
  { vaultKey: 'STATE', patterns: [/\bstate\b/i, /\bprovince\b/i, /\baddress[\s_-]*level[\s_-]*1\b/i] },
  { vaultKey: 'POSTAL_CODE', patterns: [/\bpostal[\s_-]*code\b/i, /\bzip[\s_-]*(code)?\b/i] },
  { vaultKey: 'COUNTRY', patterns: [/\bcountry\b/i] },
  { vaultKey: 'UNIVERSITY', patterns: [/\buniversity\b/i, /\bcollege\b/i, /\binstitution\b/i, /\bschool\b/i] },
  { vaultKey: 'MAJOR', patterns: [/\bmajor\b/i, /\bfield[\s_-]*of[\s_-]*study\b/i, /\bdegree[\s_-]*program\b/i, /\bconcentration\b/i] },
  { vaultKey: 'GPA', patterns: [/\bgpa\b/i, /\bgrade[\s_-]*point\b/i] },
  { vaultKey: 'GRADUATION_YEAR', patterns: [/\bgrad(uation)?[\s_-]*year\b/i, /\bclass[\s_-]*of\b/i, /\bexpected[\s_-]*grad/i] },
  { vaultKey: 'ACADEMIC_REFERENCE', patterns: [/\bacademic[\s_-]*reference\b/i, /\brecommender[\s_-]*name\b/i, /\badvisor[\s_-]*name\b/i, /\breference[\s_-]*name\b/i] },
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
 * Checks standard HTML @autocomplete attributes first, then normalized labels/names.
 */
export function runLayer1Matcher(fields: ScrapedField[], vault: VaultEntry[]): Layer1Result {
  const start = performance.now();
  const availableKeys = new Set(vault.filter((v) => v.value.trim().length > 0).map((v) => v.key));

  const matched: FieldMapping[] = [];
  const unmatched: ScrapedField[] = [];

  for (const field of fields) {
    if (field.type === 'hidden') {
      continue;
    }

    // File uploads & open-ended essay boxes are never verbatim Layer-1 filled
    if (field.type === 'file' || field.isFileUpload) {
      unmatched.push(field);
      continue;
    }

    let foundKey: string | null = null;

    if (
      field.tagName !== 'textarea' &&
      field.tagName !== 'contenteditable' &&
      field.type !== 'radio_group' &&
      field.type !== 'aria_radio_group' &&
      field.type !== 'checkbox_group' &&
      field.type !== 'aria_checkbox_group'
    ) {
      // 1. Standard HTML autocomplete attribute (most reliable signal)
      const acToken = (field.autocomplete || '').trim().toLowerCase().split(/\s+/).pop() || '';
      if (acToken && AUTOCOMPLETE_MAP[acToken] && availableKeys.has(AUTOCOMPLETE_MAP[acToken])) {
        foundKey = AUTOCOMPLETE_MAP[acToken];
      }

      // 2. Normalized label / name / id / placeholder heuristics
      if (!foundKey) {
        const cleanLabel = field.label.replace(/[\s:*]+$/, '').trim();
        const haystack = `${cleanLabel} ${field.name} ${field.id} ${field.placeholder}`.trim();
        for (const rule of LAYER1_RULES) {
          if (!availableKeys.has(rule.vaultKey)) continue;
          if (rule.patterns.some((rx) => rx.test(cleanLabel) || rx.test(haystack))) {
            foundKey = rule.vaultKey;
            break;
          }
        }
      }

      // 3. Exact custom vault label match (for user-saved fields like "Student ID")
      if (!foundKey) {
        const normFieldLabel = field.label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const exactVault = vault.find(
          (v) =>
            v.value.trim().length > 0 &&
            v.label.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === normFieldLabel
        );
        if (exactVault) {
          foundKey = exactVault.key;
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
