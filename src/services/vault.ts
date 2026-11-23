import type { AppSettings, VaultEntry } from '../types/copilot';

const VAULT_STORAGE_KEY = 'form_copilot_local_vault_v1';
const SETTINGS_STORAGE_KEY = 'form_copilot_settings_v1';

export const DEFAULT_VAULT_ENTRIES: VaultEntry[] = [
  { key: 'FIRST_NAME', label: 'First Name', category: 'personal', value: 'Jordan' },
  { key: 'LAST_NAME', label: 'Last Name', category: 'personal', value: 'Rivera' },
  { key: 'FULL_NAME', label: 'Full Name', category: 'personal', value: 'Jordan Rivera' },
  { key: 'EMAIL', label: 'Email Address', category: 'personal', value: 'jordan.rivera@university.edu' },
  { key: 'PHONE', label: 'Phone Number', category: 'personal', value: '+1 (555) 234-8910' },
  { key: 'CITY', label: 'City', category: 'personal', value: 'Austin, TX' },
  { key: 'UNIVERSITY', label: 'University / Institution', category: 'academic', value: 'University of Texas at Austin' },
  { key: 'MAJOR', label: 'Major / Field of Study', category: 'academic', value: 'Computer Science & Cognitive Psychology' },
  { key: 'GPA', label: 'Cumulative GPA', category: 'academic', value: '3.87' },
  { key: 'GRADUATION_YEAR', label: 'Expected Graduation Year', category: 'academic', value: '2027' },
  { key: 'LINKEDIN_URL', label: 'LinkedIn Profile', category: 'professional', value: 'https://linkedin.com/in/jordan-rivera-dev' },
  { key: 'PORTFOLIO_URL', label: 'Portfolio / GitHub', category: 'professional', value: 'https://github.com/jordan-rivera' },
  {
    key: 'ACADEMIC_BIO',
    label: 'Short Academic Bio',
    category: 'academic',
    value: 'Junior Computer Science student researching assistive AI tools for neurodivergent learners and accessible mobile interfaces.',
  },
  {
    key: 'WORK_BIO',
    label: 'Short Work Bio',
    category: 'professional',
    value: 'Frontend & mobile developer focused on low-friction accessibility tools, React/TypeScript, and privacy-first local software.',
  },
];

const ENV_DEEPSEEK_API_KEY =
  (import.meta.env.VITE_DEEPSEEK_API_KEY as string | undefined)?.trim() || '';

export const HAS_BUILTIN_AI_KEY = ENV_DEEPSEEK_API_KEY.length > 0;

/**
 * Resolves the active API key: user's BYOK key overrides the built-in default key.
 */
export function getEffectiveApiKey(settings: AppSettings): string {
  return (settings.apiKey || '').trim() || ENV_DEEPSEEK_API_KEY;
}

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  model: 'deepseek-chat',
  zeroExposureMode: true,
};

export function loadVault(): VaultEntry[] {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return DEFAULT_VAULT_ENTRIES;
    const parsed = JSON.parse(raw) as VaultEntry[];
    return Array.isArray(parsed) ? parsed : DEFAULT_VAULT_ENTRIES;
  } catch {
    return DEFAULT_VAULT_ENTRIES;
  }
}

export function saveVault(entries: VaultEntry[]): void {
  localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(entries));
}

export function upsertVaultEntry(entry: VaultEntry): VaultEntry[] {
  const normalizedKey = entry.key
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

  const current = loadVault();
  const idx = current.findIndex((item) => item.key === normalizedKey);
  const nextEntry: VaultEntry = { ...entry, key: normalizedKey };

  const updated =
    idx >= 0
      ? current.map((item, i) => (i === idx ? nextEntry : item))
      : [...current, nextEntry];

  saveVault(updated);
  return updated;
}

export function deleteVaultEntry(key: string): VaultEntry[] {
  const updated = loadVault().filter((item) => item.key !== key);
  saveVault(updated);
  return updated;
}

export function wipeVaultAndSettings(): void {
  localStorage.removeItem(VAULT_STORAGE_KEY);
  localStorage.removeItem(SETTINGS_STORAGE_KEY);
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validModel =
      parsed.model === 'deepseek-chat' || parsed.model === 'deepseek-reasoner'
        ? parsed.model
        : DEFAULT_SETTINGS.model;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: validModel,
      zeroExposureMode:
        typeof parsed.zeroExposureMode === 'boolean'
          ? parsed.zeroExposureMode
          : DEFAULT_SETTINGS.zeroExposureMode,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}
