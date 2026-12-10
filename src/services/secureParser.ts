export interface ParsedSecureRow {
  id: string;
  label: string;
  value: string;
  masked: boolean;
}

export interface SecureParseResult {
  entries: ParsedSecureRow[];
  warnings: string[];
}

function prettyLabel(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Foolproof on-device ($0, zero cloud AI) regex parser for Secure Input.
 * Handles:
 * - "Label: Value", "Label = Value", "Label - Value"
 * - Natural phrases: "my password is ...", "my cvv is 884", "exp 09/28"
 * - Unlabeled sensitive patterns: 13-19 digit card numbers, MM/YY expiry, SSN, 3-4 digit CVV
 */
export function parseSecureInputText(rawText: string): SecureParseResult {
  const entries: ParsedSecureRow[] = [];
  const warnings: string[] = [];

  const chunks = rawText
    .replace(/\r\n/g, '\n')
    .split(/[\n,;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  let idx = 0;

  for (const chunk of chunks) {
    // 1. Explicit "Label: Value" or "Label = Value" or "Label - Value"
    const kvMatch = chunk.match(/^([A-Za-z][A-Za-z0-9\s/_-]{1,36}?)\s*(?::|=|\s-\s)\s*(.+)$/);
    if (kvMatch) {
      const label = prettyLabel(kvMatch[1]);
      const value = kvMatch[2].trim();
      if (label && value) {
        entries.push({ id: `sec-${idx++}`, label, value, masked: true });
        continue;
      }
    }

    // 2. Natural phrasing: "my <label> is <value>"
    const naturalMatch = chunk.match(/^my\s+([A-Za-z][A-Za-z0-9\s_-]{1,32}?)\s+(?:is|are|=)\s+(.+)$/i);
    if (naturalMatch) {
      entries.push({
        id: `sec-${idx++}`,
        label: prettyLabel(naturalMatch[1]),
        value: naturalMatch[2].trim().replace(/[.!]+$/, ''),
        masked: true,
      });
      continue;
    }

    // 3. Shorthand keyword + value (e.g. "cvv 884", "pin 4821", "exp 09/28", "ssn 123-45-6789")
    const shortMatch = chunk.match(
      /^(cvv|cvc|pin|password|passcode|ssn|exp|expiry|expiration|card|passport|routing|account)\s+(.+)$/i
    );
    if (shortMatch) {
      const rawKey = shortMatch[1].toLowerCase();
      const labelMap: Record<string, string> = {
        cvv: 'CVV',
        cvc: 'CVV',
        pin: 'PIN',
        password: 'Password',
        passcode: 'Passcode',
        ssn: 'SSN',
        exp: 'Card Expiration',
        expiry: 'Card Expiration',
        expiration: 'Card Expiration',
        card: 'Credit Card Number',
        passport: 'Passport Number',
        routing: 'Routing Number',
        account: 'Account Number',
      };
      entries.push({
        id: `sec-${idx++}`,
        label: labelMap[rawKey] || prettyLabel(rawKey),
        value: shortMatch[2].trim(),
        masked: true,
      });
      continue;
    }

    // 4. Unlabeled auto-detection for standard sensitive formats
    const digitsOnly = chunk.replace(/[\s-]/g, '');
    if (/^\d{13,19}$/.test(digitsOnly)) {
      entries.push({ id: `sec-${idx++}`, label: 'Credit Card Number', value: chunk, masked: true });
      continue;
    }
    if (/^\d{3}-\d{2}-\d{4}$/.test(chunk)) {
      entries.push({ id: `sec-${idx++}`, label: 'SSN', value: chunk, masked: true });
      continue;
    }
    if (/^(0[1-9]|1[0-2])\/(\d{2}|\d{4})$/.test(chunk)) {
      entries.push({ id: `sec-${idx++}`, label: 'Card Expiration', value: chunk, masked: true });
      continue;
    }
    if (/^\d{3,4}$/.test(chunk)) {
      entries.push({ id: `sec-${idx++}`, label: 'CVV / PIN', value: chunk, masked: true });
      continue;
    }

    warnings.push(`Could not auto-label “${chunk.slice(0, 28)}” — please add a label below.`);
    entries.push({ id: `sec-${idx++}`, label: '', value: chunk, masked: true });
  }

  return { entries, warnings };
}
