import type { AppSettings, VaultEntry } from '../types/copilot';
import { callDeepSeekJson } from './deepseekClient';
import { getEffectiveApiKey } from './vault';

export interface PrepSprintField {
  key: string;
  label: string;
  category: VaultEntry['category'];
  placeholder: string;
  hint: string;
}

export interface PrepSprintResult {
  topic: string;
  fields: PrepSprintField[];
  usedAi: boolean;
}

export const PREP_SPRINT_PRESETS = [
  "International STEM Master's Scholarship",
  'Nigerian Undergrad Scholarship',
  'Tech / Software Internship',
  'University Admission Application',
] as const;

const PREP_SPRINT_SYSTEM_PROMPT = [
  'You are FormBuddy Prep Coach. Given an application goal/type and the user\'s EXISTING vault key names vk=[{k,l}] (never raw values), generate 6 to 8 high-probability reusable profile fields that applications of this type commonly ask for AND that are NOT already covered by vk.',
  'STRICT RULES:',
  '- ZERO DUPLICATES: Do NOT suggest any key or synonym already present in vk (e.g. if FIRST_NAME or FULL_NAME exists, do not suggest Name; if GPA exists, do not suggest CGPA).',
  '- SAFE & REUSABLE ONLY: Never ask for passwords, PINs, card numbers, SSNs, BVN, NIN, bank account numbers, or one-off essay paragraphs.',
  '- Clean SCREAMING_SNAKE_CASE keys, crisp 2-4 word labels, realistic example placeholders, and 4-8 word helpful hints.',
  'Return ONLY valid JSON: {"fields":[{"key":string,"label":string,"category":"personal"|"academic"|"professional"|"custom","placeholder":string,"hint":string}]}',
].join('\n');

const FALLBACK_BANK: Record<string, PrepSprintField[]> = {
  stem: [
    {
      key: 'RESEARCH_INTERESTS',
      label: 'Research Interests',
      category: 'academic',
      placeholder: 'e.g. Biomedical Imaging, Machine Learning',
      hint: 'Asked on almost every grad fellowship',
    },
    {
      key: 'EXPECTED_GRADUATION',
      label: 'Expected Graduation',
      category: 'academic',
      placeholder: 'e.g. July 2026',
      hint: 'Month & year of current degree',
    },
    {
      key: 'UNDERGRAD_DEGREE',
      label: 'Degree Type',
      category: 'academic',
      placeholder: 'e.g. B.Sc. / B.Eng.',
      hint: 'Short degree classification',
    },
    {
      key: 'ENGLISH_TEST_SCORE',
      label: 'IELTS / TOEFL Score',
      category: 'academic',
      placeholder: 'e.g. IELTS 8.0 (or Native)',
      hint: 'Required for international portals',
    },
    {
      key: 'ACADEMIC_REFEREE_1',
      label: 'Academic Referee 1',
      category: 'academic',
      placeholder: 'e.g. Dr. Amina Bello (Professor)',
      hint: 'Name & title of recommender',
    },
    {
      key: 'ACADEMIC_REFEREE_1_EMAIL',
      label: 'Referee 1 Email',
      category: 'academic',
      placeholder: 'e.g. abello@university.edu',
      hint: 'Institutional email for recommendation link',
    },
    {
      key: 'PUBLICATIONS_OR_PROJECTS',
      label: 'Key Project / Publication',
      category: 'professional',
      placeholder: 'e.g. Low-cost ECG classifier (IEEE 2025)',
      hint: '1-line highlight for research forms',
    },
    {
      key: 'NATIONALITY',
      label: 'Nationality',
      category: 'personal',
      placeholder: 'e.g. Nigerian',
      hint: 'Used for scholarship eligibility checks',
    },
  ],
  nigerian: [
    {
      key: 'STATE_OF_ORIGIN',
      label: 'State of Origin',
      category: 'personal',
      placeholder: 'e.g. Anambra State',
      hint: 'Asked on nearly all Nigerian scholarships',
    },
    {
      key: 'LGA_OF_ORIGIN',
      label: 'Local Government (LGA)',
      category: 'personal',
      placeholder: 'e.g. Awka South',
      hint: 'Required alongside State of Origin',
    },
    {
      key: 'MATRIC_NUMBER',
      label: 'Matriculation Number',
      category: 'academic',
      placeholder: 'e.g. 210407024',
      hint: 'University student registration ID',
    },
    {
      key: 'CURRENT_LEVEL',
      label: 'Current Level',
      category: 'academic',
      placeholder: 'e.g. 300 Level',
      hint: '100L–500L academic standing',
    },
    {
      key: 'FACULTY',
      label: 'Faculty / College',
      category: 'academic',
      placeholder: 'e.g. Faculty of Engineering',
      hint: 'Your school faculty or college',
    },
    {
      key: 'JAMB_SCORE',
      label: 'JAMB / UTME Score',
      category: 'academic',
      placeholder: 'e.g. 312',
      hint: 'Commonly asked for 100L–200L awards',
    },
    {
      key: 'NEXT_OF_KIN_NAME',
      label: 'Next of Kin Name',
      category: 'personal',
      placeholder: 'e.g. Chidi Okafor (Father)',
      hint: 'Emergency/guardian contact',
    },
    {
      key: 'NEXT_OF_KIN_PHONE',
      label: 'Next of Kin Phone',
      category: 'personal',
      placeholder: 'e.g. +234 803 000 0000',
      hint: 'Phone number of guardian/next of kin',
    },
  ],
  internship: [
    {
      key: 'GITHUB_URL',
      label: 'GitHub Profile',
      category: 'professional',
      placeholder: 'e.g. https://github.com/username',
      hint: 'Almost every tech role asks for this',
    },
    {
      key: 'PORTFOLIO_URL',
      label: 'Portfolio Website',
      category: 'professional',
      placeholder: 'e.g. https://yourname.dev',
      hint: 'Personal site or showcase link',
    },
    {
      key: 'LINKEDIN_URL',
      label: 'LinkedIn URL',
      category: 'professional',
      placeholder: 'e.g. https://linkedin.com/in/username',
      hint: 'Standard recruiting form field',
    },
    {
      key: 'PRIMARY_SKILLS',
      label: 'Top Technical Skills',
      category: 'professional',
      placeholder: 'e.g. TypeScript, React, Python, SQL',
      hint: 'Quick comma-separated stack list',
    },
    {
      key: 'WORK_AUTHORIZATION',
      label: 'Work Authorization',
      category: 'professional',
      placeholder: 'e.g. Authorized / Requires Sponsorship',
      hint: 'Asked on Greenhouse & Lever forms',
    },
    {
      key: 'AVAILABILITY_DATE',
      label: 'Available Start Date',
      category: 'professional',
      placeholder: 'e.g. June 2026',
      hint: 'When you can start your internship',
    },
    {
      key: 'EXPECTED_GRADUATION',
      label: 'Expected Graduation',
      category: 'academic',
      placeholder: 'e.g. May 2027',
      hint: 'Used to verify intern eligibility',
    },
  ],
};

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function deduplicateAgainstVault(
  candidates: PrepSprintField[],
  vault: VaultEntry[]
): PrepSprintField[] {
  const existing = new Set<string>();
  for (const v of vault) {
    existing.add(normalizeToken(v.key));
    existing.add(normalizeToken(v.label));
  }

  const seen = new Set<string>();
  const out: PrepSprintField[] = [];
  for (const c of candidates) {
    const cleanKey = c.key
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40);
    const normKey = normalizeToken(cleanKey);
    const normLabel = normalizeToken(c.label);
    if (!cleanKey || !c.label.trim()) continue;
    if (existing.has(normKey) || existing.has(normLabel)) continue;
    if (seen.has(normKey) || seen.has(normLabel)) continue;
    // Never suggest sensitive/payment keys in non-secure sprint
    if (/\b(password|passcode|pin|cvv|card|ssn|bvn|nin|bank|routing|passport_num)\b/i.test(`${cleanKey} ${c.label}`)) {
      continue;
    }
    seen.add(normKey);
    seen.add(normLabel);
    out.push({
      key: cleanKey,
      label: c.label.trim(),
      category:
        c.category === 'personal' ||
        c.category === 'academic' ||
        c.category === 'professional'
          ? c.category
          : 'custom',
      placeholder: c.placeholder?.trim() || `Enter ${c.label.trim()}…`,
      hint: c.hint?.trim() || 'Commonly requested on applications',
    });
  }
  return out.slice(0, 8);
}

function getFallbackFields(topic: string, vault: VaultEntry[]): PrepSprintField[] {
  const lower = topic.toLowerCase();
  const bank =
    /nigeri|jamb|waec|utme|undergrad.*nigeria/i.test(lower)
      ? FALLBACK_BANK.nigerian
      : /intern|software|tech|job|engineer|developer/i.test(lower)
        ? FALLBACK_BANK.internship
        : FALLBACK_BANK.stem;
  const deduped = deduplicateAgainstVault(bank, vault);
  if (deduped.length >= 4) return deduped;
  // Blend remaining banks if user already filled most of one bank
  const combined = [...bank, ...FALLBACK_BANK.stem, ...FALLBACK_BANK.internship, ...FALLBACK_BANK.nigerian];
  return deduplicateAgainstVault(combined, vault);
}

/**
 * Generates high-probability missing reusable fields for a scholarship/application goal.
 * Zero-Exposure privacy: sends ONLY existing vault key names & labels (never values).
 */
export async function generatePrepSprintKeys(
  topic: string,
  vault: VaultEntry[],
  settings: AppSettings
): Promise<PrepSprintResult> {
  const cleanTopic = topic.trim() || "International STEM Master's Scholarship";
  const apiKey = getEffectiveApiKey(settings);

  if (!apiKey) {
    return {
      topic: cleanTopic,
      fields: getFallbackFields(cleanTopic, vault),
      usedAi: false,
    };
  }

  try {
    const vk = vault.map((v) => ({ k: v.key, l: v.label }));
    const parsed = await callDeepSeekJson<{ fields?: PrepSprintField[] }>({
      apiKey,
      model: settings.model || 'deepseek-chat',
      temperature: 0.4,
      maxTokens: 650,
      messages: [
        { role: 'system', content: PREP_SPRINT_SYSTEM_PROMPT },
        {
          role: 'user',
          content: JSON.stringify({
            goal: cleanTopic,
            vk,
            count: 7,
          }),
        },
      ],
    });

    const raw = Array.isArray(parsed?.fields) ? parsed.fields : [];
    const deduped = deduplicateAgainstVault(raw, vault);
    if (deduped.length > 0) {
      return { topic: cleanTopic, fields: deduped, usedAi: true };
    }
  } catch {
    // Gracefully fall back to curated offline bank
  }

  return {
    topic: cleanTopic,
    fields: getFallbackFields(cleanTopic, vault),
    usedAi: false,
  };
}
