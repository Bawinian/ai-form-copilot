import type { ScrapedField } from '../types/copilot';
import { getFieldGuidance } from './fieldHelpers';

export interface PiiCheckResult {
  isSuspicious: boolean;
  reasons: string[];
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Fast on-device guardrail that checks chat messages for high-sensitivity
 * confidential data (SSNs, payment cards, bank accounts, passwords, national IDs)
 * before anything is sent to the AI API.
 */
export function detectSensitivePii(text: string): PiiCheckResult {
  const reasons: string[] = [];

  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) {
    reasons.push('Social Security Number');
  }

  const cardMatches = text.match(/(?:\d[ -]*?){13,19}/g);
  if (cardMatches) {
    for (const raw of cardMatches) {
      const digits = raw.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
        reasons.push('Payment card number');
        break;
      }
    }
  }

  if (/\b(my\s+)?(password|passcode|pin\s*code|cvv|cvc)\s*(is|=|:)\s*\S+/i.test(text)) {
    reasons.push('Password or PIN');
  }

  if (
    /\b(ssn|social\s*security|passport(\s*no|\s*number)?|nin|bvn|tax\s*id|tin|ein|routing\s*number|account\s*number|iban|driver'?s?\s*licen[sc]e)\b[\s:#=-]*[A-Z0-9-]{5,}/i.test(
      text
    )
  ) {
    reasons.push('Government or financial ID');
  }

  return {
    isSuspicious: reasons.length > 0,
    reasons,
  };
}

/**
 * Classifies whether a scraped form field should be treated as Private / Sensitive
 * (requiring on-device Private Input Mode so raw values never touch AI).
 */
export function isSecureField(field: ScrapedField): boolean {
  if (field.type.toLowerCase() === 'password') return true;
  const meta = `${field.label} ${field.name} ${field.id} ${field.autocomplete || ''}`.toLowerCase();
  return /\b(password|passcode|ssn|social[\s_-]*security|tax[\s_-]*id|tin|ein|passport|national[\s_-]*id|nin|bvn|bank|routing|account[\s_-]*num|iban|credit[\s_-]*card|card[\s_-]*num|cvv|cvc|cc-number|cc-csc|pin|driver[\s_-]*licen[sc]e|date[\s_-]*of[\s_-]*birth|dob|bday)\b/i.test(
    meta
  );
}

export interface NumberedMissingField {
  field: ScrapedField;
  fieldNumber: number;
}

export interface StructuredFollowUp {
  text: string;
  hasSecureFields: boolean;
  normalFields: NumberedMissingField[];
  secureFields: NumberedMissingField[];
  fileFields: NumberedMissingField[];
}

/**
 * Builds a calm, numbered follow-up chat prompt preserving the EXACT #N numbers
 * from the form so students never have to reconcile two numbering systems.
 */
export function buildStructuredFollowUp(
  domain: string,
  missingFields: ScrapedField[],
  allFields?: ScrapedField[]
): StructuredFollowUp {
  const indexBySelector = new Map((allFields ?? []).map((f, i) => [f.selector, i + 1]));
  const numbered: NumberedMissingField[] = missingFields.map((field, fallbackIdx) => ({
    field,
    fieldNumber: indexBySelector.get(field.selector) ?? fallbackIdx + 1,
  }));

  const fileFields = numbered.filter((x) => x.field.type === 'file' || x.field.isFileUpload);
  const nonFile = numbered.filter((x) => x.field.type !== 'file' && !x.field.isFileUpload);
  const normalFields = nonFile.filter((x) => !isSecureField(x.field));
  const secureFields = nonFile.filter((x) => isSecureField(x.field));

  const lines: string[] = [
    `Great progress on ${domain}! Here's what's left (${missingFields.length} box${missingFields.length === 1 ? '' : 'es'}):`,
  ];

  if (normalFields.length > 0) {
    lines.push('\nQuick answers (reply using the same # numbers, e.g. "#10 Dr. Lin"):');
    normalFields.forEach(({ field, fieldNumber }) => {
      const g = getFieldGuidance(field);
      lines.push(`#${fieldNumber} ${field.label} — e.g. ${g.example}`);
    });
  }

  if (fileFields.length > 0) {
    lines.push('\n📎 Files to attach directly on the form:');
    fileFields.forEach(({ field, fieldNumber }) => {
      lines.push(`#${fieldNumber} ${field.label}`);
    });
  }

  if (secureFields.length > 0) {
    lines.push('\n🔒 Private info (use Private Input below so it stays strictly on your device):');
    secureFields.forEach(({ field, fieldNumber }) => {
      lines.push(`#${fieldNumber} ${field.label}`);
    });
  }

  return {
    text: lines.join('\n'),
    hasSecureFields: secureFields.length > 0,
    normalFields,
    secureFields,
    fileFields,
  };
}
