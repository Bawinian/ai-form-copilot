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
 * Fast on-device guardrail that checks normal chat messages for high-sensitivity
 * confidential data (SSNs, payment cards, bank accounts, passwords, national IDs)
 * before anything is sent to the AI API.
 */
export function detectSensitivePii(text: string): PiiCheckResult {
  const reasons: string[] = [];

  // US Social Security Number pattern (e.g. 123-45-6789)
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) {
    reasons.push('Social Security Number');
  }

  // Payment card number (13–19 digits with optional spaces/dashes + Luhn check)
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

  // Explicit password / PIN sharing
  if (/\b(my\s+)?(password|passcode|pin\s*code|cvv|cvc)\s*(is|=|:)\s*\S+/i.test(text)) {
    reasons.push('Password or PIN');
  }

  // Government / financial ID keywords paired with a numeric/alphanumeric ID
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
 * Classifies whether a scraped form field should be treated as Secure Information
 * (requiring Secure Input Mode so raw values never touch the AI API).
 */
export function isSecureField(field: ScrapedField): boolean {
  if (field.type.toLowerCase() === 'password') return true;
  const meta = `${field.label} ${field.name} ${field.id} ${field.autocomplete || ''}`.toLowerCase();
  return /\b(password|passcode|ssn|social[\s_-]*security|tax[\s_-]*id|tin|ein|passport|national[\s_-]*id|nin|bvn|bank|routing|account[\s_-]*num|iban|credit[\s_-]*card|card[\s_-]*num|cvv|cvc|cc-number|cc-csc|pin|driver[\s_-]*licen[sc]e|date[\s_-]*of[\s_-]*birth|dob|bday)\b/i.test(
    meta
  );
}

export interface StructuredFollowUp {
  text: string;
  hasSecureFields: boolean;
  normalFields: ScrapedField[];
  secureFields: ScrapedField[];
}

/**
 * Builds a clean, numbered follow-up chat prompt split into:
 *   A. Normal Information (safe to reply directly in chat)
 *   B. Secure Information (must be entered using Secure Mode)
 */
export function buildStructuredFollowUp(
  domain: string,
  missingFields: ScrapedField[]
): StructuredFollowUp {
  const normalFields = missingFields.filter((f) => !isSecureField(f));
  const secureFields = missingFields.filter((f) => isSecureField(f));

  const lines: string[] = [
    `I filled what I could on ${domain}, and ${missingFields.length} field${missingFields.length === 1 ? '' : 's'} still need your input:`,
  ];

  if (normalFields.length > 0) {
    lines.push('\nNormal Information (reply with numbers, e.g. "1. 123 Main St"):');
    normalFields.forEach((f, idx) => {
      const g = getFieldGuidance(f);
      lines.push(`${idx + 1}. ${f.label} — e.g. ${g.example}`);
    });
  }

  if (secureFields.length > 0) {
    lines.push('\n🔒 Ultra-Secure Inputs (use Ultra-Secure Mode below so raw values stay masked on-device):');
    secureFields.forEach((f, idx) => {
      const g = getFieldGuidance(f);
      lines.push(`${idx + 1}. ${f.label} — e.g. ${g.example}`);
    });
  }

  return {
    text: lines.join('\n'),
    hasSecureFields: secureFields.length > 0,
    normalFields,
    secureFields,
  };
}
