import type { AppSettings, VaultEntry } from '../types/copilot';

const VAULT_STORAGE_KEY = 'form_copilot_local_vault_v1';
const VAULT_CUSTOMIZED_KEY = 'formbuddy_vault_customized_v1';
const VAULT_PROFILES_KEY = 'formbuddy_profiles_v1';
const ACTIVE_PROFILE_KEY = 'formbuddy_active_profile_v1';
const SETTINGS_STORAGE_KEY = 'form_copilot_settings_v1';

export const DEFAULT_PROFILE_ID = 'default';

export interface VaultProfile {
  id: string;
  name: string;
  createdAt: number;
}

const DEFAULT_PROFILES: VaultProfile[] = [
  { id: DEFAULT_PROFILE_ID, name: 'Demo', createdAt: 0 },
];

function vaultKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? VAULT_STORAGE_KEY
    : `form_copilot_local_vault_profile_${profileId}`;
}

function customizedKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? VAULT_CUSTOMIZED_KEY
    : `formbuddy_vault_customized_${profileId}`;
}

export function loadProfiles(): VaultProfile[] {
  try {
    const raw = localStorage.getItem(VAULT_PROFILES_KEY);
    if (!raw) return DEFAULT_PROFILES;
    const parsed = JSON.parse(raw) as VaultProfile[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_PROFILES;
    let changed = false;
    const normalized = parsed.map((p) => {
      if (p.id === DEFAULT_PROFILE_ID && p.name === 'Default') {
        changed = true;
        return { ...p, name: 'Demo' };
      }
      return p;
    });
    if (changed) {
      saveProfiles(normalized);
    }
    if (!normalized.some((p) => p.id === DEFAULT_PROFILE_ID)) {
      return [...DEFAULT_PROFILES, ...normalized];
    }
    return normalized;
  } catch {
    return DEFAULT_PROFILES;
  }
}

function saveProfiles(profiles: VaultProfile[]): void {
  localStorage.setItem(VAULT_PROFILES_KEY, JSON.stringify(profiles));
}

export function getActiveProfileId(): string {
  try {
    const id = localStorage.getItem(ACTIVE_PROFILE_KEY) || DEFAULT_PROFILE_ID;
    const profiles = loadProfiles();
    return profiles.some((p) => p.id === id) ? id : DEFAULT_PROFILE_ID;
  } catch {
    return DEFAULT_PROFILE_ID;
  }
}

export function setActiveProfileId(profileId: string): string {
  const profiles = loadProfiles();
  const validId = profiles.some((p) => p.id === profileId) ? profileId : DEFAULT_PROFILE_ID;
  localStorage.setItem(ACTIVE_PROFILE_KEY, validId);
  return validId;
}

export function createProfile(name: string): { profiles: VaultProfile[]; created: VaultProfile } {
  const cleanName = name.trim().slice(0, 24) || 'Profile';
  const id = `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const created: VaultProfile = { id, name: cleanName, createdAt: Date.now() };
  const profiles = [...loadProfiles(), created];
  saveProfiles(profiles);
  localStorage.setItem(vaultKeyForProfile(id), JSON.stringify([]));
  setActiveProfileId(id);
  return { profiles, created };
}

export function deleteProfile(profileId: string): { profiles: VaultProfile[]; activeId: string } {
  if (profileId === DEFAULT_PROFILE_ID) {
    return { profiles: loadProfiles(), activeId: getActiveProfileId() };
  }
  const profiles = loadProfiles().filter((p) => p.id !== profileId);
  saveProfiles(profiles);
  localStorage.removeItem(vaultKeyForProfile(profileId));
  localStorage.removeItem(customizedKeyForProfile(profileId));
  const nextActive = getActiveProfileId() === profileId ? DEFAULT_PROFILE_ID : getActiveProfileId();
  setActiveProfileId(nextActive);
  return { profiles, activeId: nextActive };
}

export function hasUserCustomizedVault(profileId = getActiveProfileId()): boolean {
  try {
    return localStorage.getItem(customizedKeyForProfile(profileId)) === '1';
  } catch {
    return false;
  }
}

export function markVaultCustomized(profileId = getActiveProfileId()): void {
  try {
    localStorage.setItem(customizedKeyForProfile(profileId), '1');
  } catch {
    // ignore
  }
}

const SPOTLIGHT_TUTORIAL_KEY = 'rapidfill_spotlight_tutorial_v1';

export function hasCompletedSpotlightTutorial(): boolean {
  try {
    return localStorage.getItem(SPOTLIGHT_TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSpotlightTutorialDone(): void {
  try {
    localStorage.setItem(SPOTLIGHT_TUTORIAL_KEY, '1');
  } catch {
    // ignore
  }
}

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

// Strictly dev-only env fallback; dead-code eliminated in production builds so zero API keys ever bundle!
const ENV_DEEPSEEK_API_KEY = import.meta.env.DEV
  ? (import.meta.env.VITE_DEEPSEEK_API_KEY as string | undefined)?.trim() || ''
  : '';

export const PROXY_API_SENTINEL = '__RAPIDFILL_PROXY__';
export const HAS_BUILTIN_AI_KEY = import.meta.env.PROD || ENV_DEEPSEEK_API_KEY.length > 0;

/**
 * Resolves the active API key:
 * - User BYOK key overrides everything.
 * - Dev mode uses local .env key via Vite dev proxy.
 * - Production & Extension use RapidFill's Cloudflare proxy (secret stays server-side).
 */
export function getEffectiveApiKey(settings: AppSettings): string {
  const userKey = (settings.apiKey || '').trim();
  if (userKey) return userKey;
  if (import.meta.env.DEV && ENV_DEEPSEEK_API_KEY) return ENV_DEEPSEEK_API_KEY;
  return PROXY_API_SENTINEL;
}

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  model: 'deepseek-chat',
  zeroExposureMode: true,
};

export function isSensitiveVaultEntry(entry: Pick<VaultEntry, 'key' | 'label' | 'value'>): boolean {
  const meta = `${entry.key} ${entry.label}`.toLowerCase();
  if (
    /\b(card|credit|debit|cvv|cvc|security.?code|expir|exp\b|ssn|social.?security|passport|password|passcode|pin\b|bank|routing|iban|swift|tax.?id|tin\b|secret|private)\b/i.test(
      meta
    )
  ) {
    return true;
  }
  const val = (entry.value || '').trim();
  if (/^(?:\d[ -]*?){13,19}$/.test(val) || /^\d{3}-\d{2}-\d{4}$/.test(val)) {
    return true;
  }
  return false;
}

export function loadVault(profileId = getActiveProfileId()): VaultEntry[] {
  try {
    const raw = localStorage.getItem(vaultKeyForProfile(profileId));
    if (!raw) return profileId === DEFAULT_PROFILE_ID ? DEFAULT_VAULT_ENTRIES : [];
    const parsed = JSON.parse(raw) as VaultEntry[];
    if (!Array.isArray(parsed)) {
      return profileId === DEFAULT_PROFILE_ID ? DEFAULT_VAULT_ENTRIES : [];
    }
    // Non-destructive migration: promote legacy cached sensitive items to category: 'secure'
    // while keeping 100% of their key, label, value, and updatedAt untouched.
    let migrated = false;
    const normalized = parsed.map((item) => {
      if (item.category !== 'secure' && isSensitiveVaultEntry(item)) {
        migrated = true;
        return { ...item, category: 'secure' as const };
      }
      return item;
    });
    if (migrated) {
      saveVault(normalized, profileId);
    }
    return normalized;
  } catch {
    return profileId === DEFAULT_PROFILE_ID ? DEFAULT_VAULT_ENTRIES : [];
  }
}

export function saveVault(entries: VaultEntry[], profileId = getActiveProfileId()): void {
  localStorage.setItem(vaultKeyForProfile(profileId), JSON.stringify(entries));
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
  const effectiveCategory: VaultEntry['category'] =
    entry.category === 'secure' || isSensitiveVaultEntry(entry) ? 'secure' : entry.category;

  const current = loadVault();
  const idx = current.findIndex((item) => item.key === normalizedKey);
  const nextEntry: VaultEntry = {
    ...entry,
    key: normalizedKey,
    category: effectiveCategory,
    updatedAt: Date.now(),
  };

  const updated =
    idx >= 0
      ? current.map((item, i) => (i === idx ? nextEntry : item))
      : [nextEntry, ...current];

  saveVault(updated);
  markVaultCustomized();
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
  const effectiveCategory: VaultEntry['category'] =
    entry.category === 'secure' || isSensitiveVaultEntry(entry) ? 'secure' : entry.category;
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
      category: effectiveCategory,
      value: cleanValue,
      updatedAt: Date.now(),
    };
    const updated = existing
      ? current.map((item) => (item.key === existing.key ? nextEntry : item))
      : [nextEntry, ...current];
    saveVault(updated);
    markVaultCustomized();
    return { vault: updated, savedEntry: nextEntry };
  }

  // Update-first + dated backup: update the active key immediately so forms use the new detail,
  // and archive the former value with today's date stamp so nothing is ever lost.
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

  let datedKey = `${existing.key}_BACKUP_${dateTag}`;
  let suffix = 2;
  while (current.some((item) => item.key === datedKey)) {
    datedKey = `${existing.key}_BACKUP_${dateTag}_${suffix}`;
    suffix++;
  }

  const datedLabel = `${existing.label} (Backup • ${prettyDate})`;
  const backupEntry: VaultEntry = {
    key: datedKey,
    label: datedLabel,
    category: existing.category === 'secure' ? 'secure' : 'custom',
    value: existing.value,
    updatedAt: existing.updatedAt ?? Date.now(),
  };

  const updatedActiveEntry: VaultEntry = {
    ...existing,
    value: cleanValue,
    updatedAt: Date.now(),
  };

  const updated = [
    ...current.map((item) => (item.key === existing.key ? updatedActiveEntry : item)),
    backupEntry,
  ];
  saveVault(updated);
  markVaultCustomized();

  return {
    vault: updated,
    savedEntry: updatedActiveEntry,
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
  markVaultCustomized();
  return updated;
}

export function deleteVaultEntry(key: string): VaultEntry[] {
  const updated = loadVault().filter((item) => item.key !== key);
  saveVault(updated);
  markVaultCustomized();
  return updated;
}

export function wipeVaultAndSettings(): void {
  const profiles = loadProfiles();
  for (const p of profiles) {
    localStorage.removeItem(vaultKeyForProfile(p.id));
    localStorage.removeItem(customizedKeyForProfile(p.id));
  }
  localStorage.removeItem(VAULT_PROFILES_KEY);
  localStorage.removeItem(ACTIVE_PROFILE_KEY);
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

export interface FullProfilesBackup {
  v: 2;
  exportedAt: number;
  activeProfileId: string;
  profiles: VaultProfile[];
  vaultsByProfile: Record<string, VaultEntry[]>;
}

/**
 * Snapshots ALL local profiles and their My Info vaults for zero-knowledge encrypted sync.
 */
export function exportAllProfilesData(): FullProfilesBackup {
  const profiles = loadProfiles();
  const vaultsByProfile: Record<string, VaultEntry[]> = {};
  for (const p of profiles) {
    vaultsByProfile[p.id] = loadVault(p.id);
  }
  return {
    v: 2,
    exportedAt: Date.now(),
    activeProfileId: getActiveProfileId(),
    profiles,
    vaultsByProfile,
  };
}

/**
 * Merges a decrypted multi-profile backup cleanly into local storage without wiping existing keys.
 */
export function importAllProfilesData(backup: FullProfilesBackup): {
  profiles: VaultProfile[];
  activeProfileId: string;
  activeVault: VaultEntry[];
  importedEntriesCount: number;
} {
  const existingProfiles = loadProfiles();
  const byId = new Map<string, VaultProfile>(existingProfiles.map((p) => [p.id, p]));
  for (const p of backup.profiles || []) {
    if (p?.id && p?.name && !byId.has(p.id)) {
      byId.set(p.id, p);
    }
  }
  const mergedProfiles = Array.from(byId.values());
  saveProfiles(mergedProfiles);

  let importedEntriesCount = 0;
  for (const [profileId, incomingEntries] of Object.entries(backup.vaultsByProfile || {})) {
    if (!Array.isArray(incomingEntries)) continue;
    const existingEntries = loadVault(profileId);
    const mergedMap = new Map<string, VaultEntry>(existingEntries.map((e) => [e.key, e]));
    for (const item of incomingEntries) {
      if (!item?.key || !item?.value) continue;
      const prev = mergedMap.get(item.key);
      if (!prev || (item.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
        mergedMap.set(item.key, item);
      }
      importedEntriesCount += 1;
    }
    saveVault(Array.from(mergedMap.values()), profileId);
    markVaultCustomized(profileId);
  }

  const nextActive = setActiveProfileId(
    byId.has(backup.activeProfileId) ? backup.activeProfileId : getActiveProfileId()
  );
  return {
    profiles: mergedProfiles,
    activeProfileId: nextActive,
    activeVault: loadVault(nextActive),
    importedEntriesCount,
  };
}
