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

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Local, zero-PII format adapter: adapts saved "normal" values (like "United States" or "Texas")
 * to strict field constraints (like a 2-letter country or state code box) right on-device.
 */
export function formatValueForField(value: string, field?: ScrapedField): string {
  const trimmed = value.trim();
  if (!trimmed || !field) return trimmed;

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
 * and radio/checkbox choice groups.
 */
export function resolveOptionValue(
  rawValue: string,
  options?: Array<{ value: string; label: string }>
): string {
  const trimmed = rawValue.trim();
  if (!trimmed || !options || options.length === 0) return trimmed;
  const lower = trimmed.toLowerCase();

  const exact = options.find(
    (o) => o.value.trim().toLowerCase() === lower || o.label.trim().toLowerCase() === lower
  );
  if (exact) return exact.value;

  const isoCountry = COUNTRY_NAME_TO_ISO2[lower]?.toLowerCase();
  const isoState = US_STATE_TO_CODE[lower]?.toLowerCase();
  if (isoCountry || isoState) {
    const code = isoCountry || isoState!;
    const byCode = options.find(
      (o) => o.value.trim().toLowerCase() === code || o.label.trim().toLowerCase() === code
    );
    if (byCode) return byCode.value;
  }

  const realOptions = options.filter(
    (o) => o.value.trim() !== '' && !/^(select|choose|--|please)/i.test(o.label.trim())
  );
  const startsWith = realOptions.find(
    (o) =>
      o.label.trim().toLowerCase().startsWith(lower) ||
      lower.startsWith(o.label.trim().toLowerCase())
  );
  if (startsWith) return startsWith.value;

  const contains = realOptions.find(
    (o) =>
      o.label.trim().toLowerCase().includes(lower) || lower.includes(o.label.trim().toLowerCase())
  );
  if (contains) return contains.value;

  return trimmed;
}

export interface FieldGuidance {
  explanation: string;
  example: string;
  normalChoice?: string;
  whereToFind?: string;
  isJargon?: boolean;
}

/**
 * Local $0 Student Jargon ELI5 Simplifier & Plain-English Field Guide.
 * Translates intimidating scholarship, university, financial aid, and job portal terms
 * into warm, reassuring, jargon-free guidance.
 */
export function getFieldGuidance(field: ScrapedField): FieldGuidance {
  const meta = `${field.label} ${field.name} ${field.helperText || ''} ${field.autocomplete || ''}`.toLowerCase();

  // 1. File uploads (resumes, transcripts, letters)
  if (field.type === 'file' || field.isFileUpload) {
    if (/\btranscript\b/.test(meta)) {
      return {
        explanation: 'Attach a PDF of your unofficial transcript directly on the form (browsers require you to pick files yourself for safety).',
        whereToFind: 'Download "Unofficial Transcript" from your school\'s student portal as a PDF.',
        example: 'Unofficial_Transcript_2026.pdf',
        isJargon: true,
      };
    }
    if (/\b(resume|cv)\b/.test(meta)) {
      return {
        explanation: 'Attach your 1-page resume PDF directly on the form. Tap "Show on form" to jump straight to the upload button.',
        whereToFind: 'Use a clean PDF file named FirstName_LastName_Resume.pdf.',
        example: 'Maya_Chen_Resume.pdf',
      };
    }
    return {
      explanation: 'This box asks for a file upload. Tap "Show on form" to pick the file from your device — FormBuddy tracks it so you won\'t forget!',
      example: field.accept ? `Accepted: ${field.accept}` : 'PDF or DOCX file',
    };
  }

  // 2. High-anxiety scholarship & university jargon (ELI5 auto-highlight!)
  if (/\bferpa\b/.test(meta)) {
    return {
      explanation: 'Plain English: Choosing "Yes, I waive my right" simply means you agree not to read your professor\'s private recommendation letter later.',
      normalChoice: 'Almost all students pick "Yes, I waive" — scholarship reviewers trust confidential letters much more.',
      example: 'Yes, I waive my right to access',
      isJargon: true,
    };
  }

  if (/\b(first[\s-]?gen|first[\s-]?generation)\b/.test(meta)) {
    return {
      explanation: 'Plain English: This usually means neither of your parents/guardians completed a 4-year college degree (even if a sibling attended).',
      normalChoice: 'Answer honestly — many scholarships give extra consideration or support for first-gen students.',
      example: 'Yes / No',
      isJargon: true,
    };
  }

  if (/\b(fafsa|sai\b|efc\b|student aid index|expected family contribution)\b/.test(meta)) {
    return {
      explanation: 'Plain English: A number from your FAFSA summary that estimates financial need (lower = higher financial aid eligibility).',
      whereToFind: 'Log into studentaid.gov → open your FAFSA Submission Summary.',
      example: 'e.g. 1250 or -1500',
      isJargon: true,
    };
  }

  if (/\b(sponsor|sponsorship|work\s*authori[sz]ation|visa|authorized to work)\b/.test(meta)) {
    return {
      explanation: 'Plain English: Employers ask whether you legally have permission to work in this country now, and whether you\'ll need a company visa later (like H-1B after OPT).',
      normalChoice: 'US citizens/permanent residents select "Yes" (authorized) and "No" (no sponsorship). F-1 international students typically need future sponsorship.',
      example: 'Authorized: Yes • Future Sponsorship: No',
      isJargon: true,
    };
  }

  if (/\b(eeo|equal employment|veteran|disability|ethnicity|race|demographic|self[\s-]?id)\b/.test(meta)) {
    return {
      explanation: 'Plain English: Optional anonymous government reporting survey. It is legally separated from your application and never hurts your chances.',
      normalChoice: 'Totally okay to pick "I prefer not to answer" if you\'d rather skip it.',
      example: 'Prefer not to say',
      isJargon: true,
    };
  }

  if (/\b(unweighted|weighted)?\s*(cumulative\s*)?gpa\b|\bgrade\s*point\b/.test(meta)) {
    const isUnweighted = /\bunweighted\b/.test(meta);
    return {
      explanation: isUnweighted
        ? 'Your GPA on a standard 4.0 scale without extra honors/AP bonus points.'
        : 'Your overall average grades across all completed semesters so far.',
      whereToFind: 'Top of your unofficial transcript or degree audit in your school portal.',
      example: '3.85',
      isJargon: isUnweighted,
    };
  }

  if (/\b(class\s*rank|standing|classification|academic\s*level|year\s*in\s*school)\b/.test(meta)) {
    return {
      explanation: 'Your current academic year based on credits completed (Freshman, Sophomore, Junior, Senior, or Grad).',
      example: 'Junior (Class of 2027)',
    };
  }

  if (/\b(agi|adjusted gross income|household income|financial need)\b/.test(meta)) {
    return {
      explanation: 'Plain English: Your household\'s total yearly income before taxes (or Adjusted Gross Income from Line 11 of US Form 1040).',
      whereToFind: 'Ask a parent/guardian for an estimate or check Line 11 on last year\'s tax return.',
      example: '$55,000 (estimate is usually fine unless tax form is requested)',
      isJargon: true,
    };
  }

  if (/\b(pronoun)\b/.test(meta)) {
    return {
      explanation: 'Optional pronouns you\'d like reviewers or interviewers to use for you.',
      example: 'she/her, he/him, they/them',
    };
  }

  if (/\b(preferred\s*name|nickname)\b/.test(meta)) {
    return {
      explanation: 'The name you go by day-to-day if it differs from your legal name on official documents.',
      example: 'Alex',
    };
  }

  if (/\b(country)\b/.test(meta)) {
    if (field.maxLength === 2 || /\b(2[\s-]?(digit|letter)|abbrev|iso|code)\b/.test(meta)) {
      return {
        explanation: 'Enter your 2-letter country code — or type your full country name and FormBuddy will convert it automatically.',
        example: 'US, GB, CA, NG',
      };
    }
    return {
      explanation: 'The country where you currently live or attend school.',
      example: 'United States',
    };
  }

  if (/\b(street|address-line1|street-address)\b/.test(meta)) {
    return {
      explanation: 'Your house/building number and street name (plus apartment or dorm room if applicable).',
      example: '123 Main St, Apt 4B',
    };
  }

  if (/\b(address-level1|state|province|region)\b/.test(meta)) {
    return {
      explanation: 'Your state, province, or region.',
      example: field.maxLength === 2 ? 'TX, CA, NY' : 'Texas',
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
      explanation: 'An email address you check often (your .edu email is great for scholarships).',
      example: 'name@university.edu',
    };
  }

  if (field.type === 'tel' || /\b(phone|mobile|tel)\b/.test(meta)) {
    return {
      explanation: 'A phone number where they can reach you for interview or award calls.',
      example: '+1 (555) 234-8910',
    };
  }

  if (/\b(reference|recommender|advisor)\b/.test(meta)) {
    return {
      explanation: 'A professor, teacher, club advisor, or manager who knows your work and agreed to vouch for you.',
      normalChoice: 'Tip: Give them a quick heads-up email so they expect the recommendation link!',
      example: 'Dr. Elena Rostova',
    };
  }

  if (/\b(linkedin)\b/.test(meta)) {
    return {
      explanation: 'The full web link to your LinkedIn profile (usually optional if you don\'t have one yet).',
      example: 'https://linkedin.com/in/your-name',
    };
  }

  if (/\b(github|portfolio|website)\b/.test(meta)) {
    return {
      explanation: 'A link to your projects, code, design work, or personal site.',
      example: 'https://github.com/your-handle',
    };
  }

  if (/\b(university|college|institution|school)\b/.test(meta)) {
    return {
      explanation: 'The full official name of your current (or upcoming) school or university.',
      example: 'University of Texas at Austin',
    };
  }

  if (/\b(major|field of study|concentration|degree program)\b/.test(meta)) {
    return {
      explanation: 'Your primary area of study (if undecided, write "Undecided" plus your top interest).',
      example: 'Computer Science',
    };
  }

  if (/\b(grad(uation)?[\s_-]*year|class[\s_-]*of|expected[\s_-]*grad)\b/.test(meta)) {
    return {
      explanation: 'The year you expect to finish your current degree.',
      example: '2027',
    };
  }

  if (
    (field.type === 'radio_group' || field.type === 'aria_radio_group') &&
    field.options &&
    field.options.length > 0
  ) {
    return {
      explanation: 'Pick one option below — or tap "Explain this" if you\'re unsure which fits best.',
      example: field.options.slice(0, 3).join(' / '),
    };
  }

  if (
    (field.type === 'checkbox_group' || field.type === 'aria_checkbox_group') &&
    field.options &&
    field.options.length > 0
  ) {
    return {
      explanation: 'Select every option that applies to you.',
      example: field.options.slice(0, 3).join(', '),
    };
  }

  if (field.tagName === 'select' && field.options && field.options.length > 0) {
    const sample = field.options.filter((o) => !/^select|^choose/i.test(o)).slice(0, 3);
    return {
      explanation: 'Pick one of the dropdown options below.',
      example: sample.length > 0 ? sample.join(', ') : field.options[0],
    };
  }

  if (field.tagName === 'textarea' || field.tagName === 'contenteditable') {
    const limitNote = field.wordLimit?.max
      ? ` Aim for ${field.wordLimit.min ? `${field.wordLimit.min}–` : 'up to '}${field.wordLimit.max} words.`
      : '';
    return {
      explanation: `Share a short, genuine answer in your own voice — or jot 2–3 messy bullet points and tap "Polish my bullets" below.${limitNote}`,
      example: 'What happened → What you did → What you learned or want to build next.',
    };
  }

  if (field.helperText) {
    return {
      explanation: field.helperText,
      example: field.placeholder || `Your ${field.label.toLowerCase()}`,
    };
  }

  if (field.placeholder) {
    return {
      explanation: `Enter your ${field.label.toLowerCase()} below — you can also ask FormBuddy for help anytime.`,
      example: field.placeholder,
    };
  }

  return {
    explanation: `Enter your ${field.label.toLowerCase()} below — or tap "Explain this" if the wording feels unclear.`,
    example: `Your ${field.label.toLowerCase()}`,
  };
}
