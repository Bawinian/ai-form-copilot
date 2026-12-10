import type { ScrapedField } from '../types/copilot';

const COUNTRY_NAME_TO_ISO2: Record<string, string> = {
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  'u.s.a.': 'US',
  'u.s.': 'US',
  america: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  canada: 'CA',
  australia: 'AU',
  nigeria: 'NG',
  ghana: 'GH',
  kenya: 'KE',
  'south africa': 'ZA',
  india: 'IN',
  pakistan: 'PK',
  germany: 'DE',
  france: 'FR',
  spain: 'ES',
  italy: 'IT',
  netherlands: 'NL',
  ireland: 'IE',
  sweden: 'SE',
  norway: 'NO',
  switzerland: 'CH',
  brazil: 'BR',
  mexico: 'MX',
  japan: 'JP',
  'south korea': 'KR',
  korea: 'KR',
  china: 'CN',
  singapore: 'SG',
  philippines: 'PH',
  'new zealand': 'NZ',
  egypt: 'EG',
  'united arab emirates': 'AE',
  uae: 'AE',
};

const US_STATE_TO_CODE: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD',
  massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO',
  montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'district of columbia': 'DC',
};

export function isTemporalFieldType(type?: string): boolean {
  const t = (type || '').toLowerCase();
  return t === 'date' || t === 'time' || t === 'datetime-local' || t === 'month';
}

export function isStrictTemporalValid(value: string, type?: string): boolean {
  const v = value.trim();
  const t = (type || '').toLowerCase();
  if (t === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (t === 'time') return /^\d{2}:\d{2}(:\d{2})?$/.test(v);
  if (t === 'datetime-local') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v);
  if (t === 'month') return /^\d{4}-\d{2}$/.test(v);
  return true;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function normalizeTemporalValue(raw: string, type: string): string {
  const t = type.toLowerCase();
  const v = raw.trim();
  if (!v || isStrictTemporalValid(v, t)) return v;

  if (t === 'time') {
    // Require either an explicit colon (e.g. "19:15") or am/pm (e.g. "7pm", "7:15 pm")
    // so typing the first digit "7" doesn't prematurely snap to "07:00".
    const hasColon = v.includes(':');
    const hasMeridiem = /\b(am|pm)\b/i.test(v) || /\d\s*(am|pm)$/i.test(v);
    if (!hasColon && !hasMeridiem) return v;

    const m = v.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (m) {
      let hh = parseInt(m[1], 10);
      const mm = m[2] ? parseInt(m[2], 10) : 0;
      const meridiem = m[3]?.toLowerCase();
      if (meridiem === 'pm' && hh < 12) hh += 12;
      if (meridiem === 'am' && hh === 12) hh = 0;
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return `${pad2(hh)}:${pad2(mm)}`;
      }
    }
    return v;
  }

  if (t === 'date') {
    const lower = v.toLowerCase();
    const now = new Date();
    if (lower === 'today') return toIsoDate(now);
    if (lower === 'tomorrow') {
      now.setDate(now.getDate() + 1);
      return toIsoDate(now);
    }
    if (lower === 'yesterday') {
      now.setDate(now.getDate() - 1);
      return toIsoDate(now);
    }
    const parsed = new Date(v);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1900) {
      return toIsoDate(parsed);
    }
    return v;
  }

  if (t === 'month') {
    const parsed = new Date(`${v} 1`);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1900) {
      return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}`;
    }
    return v;
  }

  return v;
}

/**
 * Local, zero-PII format adapter: adapts saved "normal" values (like "United States", "Texas",
 * or natural dates/times like "3:30 pm") to strict HTML5 field constraints right on-device.
 */
export function formatValueForField(value: string, field?: ScrapedField): string {
  const trimmed = value.trim();
  if (!trimmed || !field) return trimmed;

  if (isTemporalFieldType(field.type)) {
    return normalizeTemporalValue(trimmed, field.type);
  }

  const meta = `${field.label} ${field.name} ${field.placeholder} ${field.autocomplete || ''}`.toLowerCase();
  const wantsTwoChar =
    field.maxLength === 2 || /\b(2[\s-]?(digit|letter|char)|iso|abbrev|code)\b/i.test(meta);

  if (wantsTwoChar && /\bcountry\b/i.test(meta)) {
    const mapped = COUNTRY_NAME_TO_ISO2[trimmed.toLowerCase()];
    if (mapped) return mapped;
    if (/^[a-z]{2}$/i.test(trimmed)) return trimmed.toUpperCase();
  }

  if (wantsTwoChar && /\b(state|address-level1|province|region)\b/i.test(meta)) {
    const mapped = US_STATE_TO_CODE[trimmed.toLowerCase()];
    if (mapped) return mapped;
    if (/^[a-z]{2}$/i.test(trimmed)) return trimmed.toUpperCase();
  }

  return trimmed;
}

/**
 * Local $0 fuzzy option resolver for <select> dropdowns (including huge 250-country lists)
 * and radio/checkbox choice groups. Matches exact value, exact label, ISO2 country/state code,
 * or best substring match.
 */
export function resolveOptionValue(
  rawValue: string,
  options?: Array<{ value: string; label: string }>
): string {
  const trimmed = rawValue.trim();
  if (!trimmed || !options || options.length === 0) return trimmed;
  const lower = trimmed.toLowerCase();

  // 1. Exact value or label match
  const exact = options.find(
    (o) => o.value.trim().toLowerCase() === lower || o.label.trim().toLowerCase() === lower
  );
  if (exact) return exact.value;

  // 2. Country / US State ISO2 alias match (both directions)
  const isoCountry = COUNTRY_NAME_TO_ISO2[lower]?.toLowerCase();
  const isoState = US_STATE_TO_CODE[lower]?.toLowerCase();
  if (isoCountry || isoState) {
    const code = isoCountry || isoState!;
    const byCode = options.find(
      (o) => o.value.trim().toLowerCase() === code || o.label.trim().toLowerCase() === code
    );
    if (byCode) return byCode.value;
  }

  // 3. Starts-with or contains match (ignoring placeholder options like "Select...")
  const realOptions = options.filter(
    (o) => o.value.trim() !== '' && !/^(select|choose|--|please)/i.test(o.label.trim())
  );
  const startsWith = realOptions.find(
    (o) => o.label.trim().toLowerCase().startsWith(lower) || lower.startsWith(o.label.trim().toLowerCase())
  );
  if (startsWith) return startsWith.value;

  const contains = realOptions.find(
    (o) => o.label.trim().toLowerCase().includes(lower) || lower.includes(o.label.trim().toLowerCase())
  );
  if (contains) return contains.value;

  return trimmed;
}

export interface FieldGuidance {
  explanation: string;
  example: string;
}

/**
 * Produces a calm, plain-English explanation and concrete input example for any form field.
 */
export function getFieldGuidance(field: ScrapedField): FieldGuidance {
  if (field.type === 'submit') {
    return {
      explanation: 'Final step — double-check your entries on the form, then tap Submit yourself.',
      example: '',
    };
  }
  const meta = `${field.label} ${field.name} ${field.autocomplete || ''}`.toLowerCase();

  if (/\bcountry\b/.test(meta)) {
    if (field.maxLength === 2 || /\b(2[\s-]?(digit|letter)|abbrev|iso|code)\b/.test(meta)) {
      return {
        explanation: 'Enter your 2-letter country code (you can also type your full country name and I will convert it).',
        example: 'US, GB, CA, NG',
      };
    }
    return {
      explanation: 'The country where you currently live or reside.',
      example: 'United States',
    };
  }

  if (/\b(street|address-line1|street-address)\b/.test(meta)) {
    return {
      explanation: 'Your house/building number and street name (plus apartment or unit if applicable).',
      example: '123 Main St, Apt 4B',
    };
  }

  if (/\b(address-level1|state|province|region)\b/.test(meta)) {
    return {
      explanation: 'Your state, province, or region.',
      example: field.maxLength === 2 ? 'TX, CA, NY' : 'Texas (or TX)',
    };
  }

  if (/\b(address-level2|city|town)\b/.test(meta)) {
    return {
      explanation: 'The city or town for your address.',
      example: 'Austin',
    };
  }

  if (/\b(postal|zip)\b/.test(meta)) {
    return {
      explanation: 'Your mailing ZIP or postal code.',
      example: '78701 or SW1A 1AA',
    };
  }

  if (field.type === 'date' || /\b(dob|birth)\b/.test(meta)) {
    return {
      explanation: 'Enter the date in standard year-month-day format.',
      example: '2004-05-14',
    };
  }

  if (field.type === 'email' || /\be-?mail\b/.test(meta)) {
    return {
      explanation: 'An email address you check regularly for application updates.',
      example: 'name@university.edu',
    };
  }

  if (field.type === 'tel' || /\b(phone|mobile|tel)\b/.test(meta)) {
    return {
      explanation: 'Your phone number including area code.',
      example: '+1 (555) 234-8910',
    };
  }

  if (/\b(reference|recommender|advisor)\b/.test(meta)) {
    return {
      explanation: 'A professor, teacher, or mentor who can vouch for your work.',
      example: 'Dr. Maya Lin',
    };
  }

  if (field.type === 'radio_group' && field.options && field.options.length > 0) {
    return {
      explanation: 'Pick one option below — or ask FormFilla to suggest the best answer.',
      example: field.options.slice(0, 3).join(' / '),
    };
  }

  if (field.type === 'checkbox_group' && field.options && field.options.length > 0) {
    return {
      explanation: 'Select one or more options that apply.',
      example: field.options.slice(0, 3).join(', '),
    };
  }

  if (field.tagName === 'select' && field.options && field.options.length > 0) {
    const sample = field.options.filter((o) => !/^select|^choose/i.test(o)).slice(0, 3);
    return {
      explanation: 'Pick one of the dropdown options below (or ask FormFilla).',
      example: sample.length > 0 ? sample.join(', ') : field.options[0],
    };
  }

  if (field.tagName === 'textarea') {
    return {
      explanation: 'A short 2–3 sentence answer in your own words — or let FormFilla draft one for you.',
      example: 'Share your motivation, relevant experience, or goals.',
    };
  }

  if (field.placeholder) {
    return {
      explanation: `Fill in your ${field.label.toLowerCase()} as requested by this form.`,
      example: field.placeholder,
    };
  }

  return {
    explanation: `Enter your ${field.label.toLowerCase()} — or ask FormFilla below for help.`,
    example: `Your ${field.label.toLowerCase()}`,
  };
}
