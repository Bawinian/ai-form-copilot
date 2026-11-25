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

export function normalizeVaultKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export interface VaultOverwriteConflict {
  existingKey: string;
  existingLabel: string;
  existingValue: string; // Strictly local on-device — NEVER sent to AI
  datedKey: string;
  datedLabel: string;
  newValue: string;
}

export interface SafeVaultSaveResult {
  vault: VaultEntry[];
  savedEntry: VaultEntry;
  conflict?: VaultOverwriteConflict;
}

export function upsertVaultEntry(entry: VaultEntry): VaultEntry[] {
  const normalizedKey = normalizeVaultKey(entry.key || entry.label);

  const current = loadVault();
  const idx = current.findIndex((item) => item.key === normalizedKey);
  const nextEntry: VaultEntry = { ...entry, key: normalizedKey, updatedAt: Date.now() };

  const updated =
    idx >= 0
      ? current.map((item, i) => (i === idx ? nextEntry : item))
      : [...current, nextEntry];

  saveVault(updated);
  return updated;
}

/**
 * Zero-exposure safe auto-save:
 * - If the key is new (or has the same value), saves under its clean semantic key.
 * - If the key already exists with a DIFFERENT value, preserves the original untouched,
 *   saves the new value under a date-tagged key (e.g. KEY_2026_11_25), and returns a
 *   conflict payload so the UI can flag & let the user Keep Both or Replace Original.
 */
export function safeSaveVaultEntry(entry: VaultEntry): SafeVaultSaveResult {
  const normalizedKey = normalizeVaultKey(entry.key || entry.label) || `INFO_${Date.now()}`;
  const cleanValue = entry.value.trim();
  const current = loadVault();

  const existing = current.find(
    (item) =>
      item.key === normalizedKey ||
      item.label.trim().toLowerCase() === entry.label.trim().toLowerCase()
  );

  // New entry or exact same value -> save cleanly with zero conflict
  if (!existing || existing.value.trim().toLowerCase() === cleanValue.toLowerCase()) {
    const nextEntry: VaultEntry = {
      ...entry,
      key: existing?.key || normalizedKey,
      value: cleanValue,
      updatedAt: Date.now(),
    };
    const updated = existing
      ? current.map((item) => (item.key === existing.key ? nextEntry : item))
      : [...current, nextEntry];
    saveVault(updated);
    return { vault: updated, savedEntry: nextEntry };
  }

  // Conflict! Save incoming value under a date-tagged key so nothing is silently overwritten
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const dateTag = `${yyyy}_${mm}_${dd}`;
  const prettyDate = now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  let datedKey = `${existing.key}_${dateTag}`;
  let suffix = 2;
  while (current.some((item) => item.key === datedKey)) {
    datedKey = `${existing.key}_${dateTag}_${suffix}`;
    suffix++;
  }

  const datedLabel = `${existing.label} (${prettyDate})`;
  const datedEntry: VaultEntry = {
    key: datedKey,
    label: datedLabel,
    category: entry.category || existing.category,
    value: cleanValue,
    updatedAt: Date.now(),
  };

  const updated = [...current, datedEntry];
  saveVault(updated);

  return {
    vault: updated,
    savedEntry: datedEntry,
    conflict: {
      existingKey: existing.key,
      existingLabel: existing.label,
      existingValue: existing.value,
      datedKey,
      datedLabel,
      newValue: cleanValue,
    },
  };
}

/**
 * Resolves an overwrite conflict by replacing the original entry's value with the new one
 * and removing the temporary date-tagged duplicate.
 */
export function resolveVaultConflictReplace(
  existingKey: string,
  datedKey: string,
  newValue: string
): VaultEntry[] {
  const current = loadVault();
  const updated = current
    .filter((item) => item.key !== datedKey)
    .map((item) =>
      item.key === existingKey ? { ...item, value: newValue, updatedAt: Date.now() } : item
    );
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
