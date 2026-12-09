import type { AppSettings, VaultEntry } from '../types/copilot';

const VAULT_STORAGE_KEY = 'form_copilot_local_vault_v1';
const SETTINGS_STORAGE_KEY = 'form_copilot_settings_v1';
const ONBOARDING_DISMISSED_KEY = 'formbuddy_onboarding_done_v1';

/**
 * Brand-new real users start with a clean, empty vault — never pre-filled with fake PII
 * that could accidentally be submitted on a real scholarship or job application.
 */
export const DEFAULT_VAULT_ENTRIES: VaultEntry[] = [];

/**
 * Isolated sample student profile used ONLY inside interactive Practice Forms
 * when a visitor clicks "Try with Sample Student" — never auto-saved to real My Info.
 */
export const DEMO_SAMPLE_VAULT: VaultEntry[] = [
  { key: 'FIRST_NAME', label: 'First Name', category: 'personal', value: 'Maya' },
  { key: 'LAST_NAME', label: 'Last Name', category: 'personal', value: 'Chen' },
  { key: 'FULL_NAME', label: 'Full Name', category: 'personal', value: 'Maya Chen' },
  { key: 'EMAIL', label: 'Email Address', category: 'personal', value: 'maya.chen@stateuniversity.edu' },
  { key: 'PHONE', label: 'Phone Number', category: 'personal', value: '+1 (512) 555-0194' },
  { key: 'CITY', label: 'City', category: 'personal', value: 'Austin' },
  { key: 'STATE', label: 'State', category: 'personal', value: 'Texas' },
  { key: 'COUNTRY', label: 'Country', category: 'personal', value: 'United States' },
  { key: 'UNIVERSITY', label: 'University / Institution', category: 'academic', value: 'University of Texas at Austin' },
  { key: 'MAJOR', label: 'Major / Field of Study', category: 'academic', value: 'Computer Science & Cognitive Science' },
  { key: 'GPA', label: 'Cumulative GPA', category: 'academic', value: '3.87' },
  { key: 'GRADUATION_YEAR', label: 'Expected Graduation Year', category: 'academic', value: '2027' },
  { key: 'ACADEMIC_REFERENCE', label: 'Academic Reference', category: 'academic', value: 'Dr. Elena Rostova' },
  { key: 'LINKEDIN_URL', label: 'LinkedIn Profile', category: 'professional', value: 'https://linkedin.com/in/maya-chen-dev' },
  { key: 'PORTFOLIO_URL', label: 'Portfolio / GitHub', category: 'professional', value: 'https://github.com/mayachen-builds' },
  {
    key: 'ACADEMIC_BIO',
    label: 'Short Academic Bio',
    category: 'academic',
    value:
      'Junior Computer Science student building accessible study tools for first-generation and neurodivergent students while tutoring introductory programming.',
  },
  {
    key: 'LEADERSHIP_STORY',
    label: 'Leadership & Challenge Story',
    category: 'professional',
    value:
      'Co-founded a peer study lab after noticing freshman CS students dropping out before midterms; organized weekly review nights that grew to 45 active members and raised exam pass rates across our cohort.',
  },
  {
    key: 'CAREER_GOALS',
    label: 'Career Goals',
    category: 'professional',
    value:
      'Build human-centered educational technology that removes bureaucratic and accessibility barriers for under-resourced students.',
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

export function hasCompletedOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1');
  } catch {
    // ignore
  }
}

export function loadVault(): VaultEntry[] {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return DEFAULT_VAULT_ENTRIES;
    const parsed = JSON.parse(raw) as VaultEntry[];
    if (!Array.isArray(parsed)) return DEFAULT_VAULT_ENTRIES;
    // Automatically migrate away legacy hardcoded "Jordan Rivera" seed if untouched
    const looksLikeLegacySeed =
      parsed.length > 0 &&
      parsed.some((e) => e.key === 'EMAIL' && e.value === 'jordan.rivera@university.edu') &&
      parsed.every((e) => !e.updatedAt);
    if (looksLikeLegacySeed) {
      localStorage.removeItem(VAULT_STORAGE_KEY);
      return [];
    }
    return parsed;
  } catch {
    return DEFAULT_VAULT_ENTRIES;
  }
}

export function saveVault(entries: VaultEntry[]): void {
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage restrictions (e.g. Private Mode / sandboxed embeds)
  }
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

export function bulkUpsertVaultEntries(entries: VaultEntry[]): VaultEntry[] {
  let updated = loadVault();
  for (const entry of entries) {
    if (!entry.value.trim()) continue;
    const normalizedKey = normalizeVaultKey(entry.key || entry.label);
    const idx = updated.findIndex((item) => item.key === normalizedKey);
    const nextEntry: VaultEntry = {
      ...entry,
      key: normalizedKey,
      value: entry.value.trim(),
      updatedAt: Date.now(),
    };
    updated =
      idx >= 0
        ? updated.map((item, i) => (i === idx ? nextEntry : item))
        : [...updated, nextEntry];
  }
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
  try {
    localStorage.removeItem(VAULT_STORAGE_KEY);
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    localStorage.removeItem(ONBOARDING_DISMISSED_KEY);
  } catch {
    // ignore
  }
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
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

/**
 * Local $0 resume / bio snippet extractor — lets students paste a quick bio or resume header
 * and immediately populate My Info without sending personal info to any server.
 */
export function extractProfileFromText(rawText: string): VaultEntry[] {
  const text = rawText.trim();
  if (!text) return [];
  const extracted: VaultEntry[] = [];
  const push = (key: string, label: string, category: VaultEntry['category'], value: string) => {
    const clean = value.trim().replace(/[.,;]+$/, '');
    if (clean && !extracted.some((e) => e.key === key)) {
      extracted.push({ key, label, category, value: clean });
    }
  };

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) push('EMAIL', 'Email Address', 'personal', emailMatch[0]);

  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/);
  if (phoneMatch) push('PHONE', 'Phone Number', 'personal', phoneMatch[0]);

  const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s,|)]+/i);
  if (linkedinMatch) push('LINKEDIN_URL', 'LinkedIn Profile', 'professional', linkedinMatch[0]);

  const githubMatch = text.match(/https?:\/\/(?:www\.)?github\.com\/[^\s,|)]+/i);
  if (githubMatch) push('PORTFOLIO_URL', 'Portfolio / GitHub', 'professional', githubMatch[0]);

  const gpaMatch = text.match(/\b(?:gpa|cgpa)\s*[:=-]?\s*([0-4]\.\d{1,2})/i);
  if (gpaMatch) push('GPA', 'Cumulative GPA', 'academic', gpaMatch[1]);

  const gradMatch = text.match(/\b(?:class of|grad(?:uation)?(?:\s*year)?|expected\s*(?:may|dec|spring|fall)?)\s*[:=-]?\s*(202\d|203\d)\b/i);
  if (gradMatch) push('GRADUATION_YEAR', 'Expected Graduation Year', 'academic', gradMatch[1]);

  const uniMatch = text.match(/\b((?:University of [A-Z][A-Za-z\s&-]{2,40}|[A-Z][A-Za-z\s&-]{2,35}\s+(?:University|College|Institute of Technology)))\b/);
  if (uniMatch) push('UNIVERSITY', 'University / Institution', 'academic', uniMatch[1]);

  const majorMatch = text.match(/\b(?:major(?:ing)?\s*(?:in)?|B\.?S\.?|B\.?A\.?|studying)\s*[:=-]?\s*([A-Z][A-Za-z\s&/]{2,42}?)(?=[.,;\n]|(?:\s+(?:at|with|gpa|class|202|203))|$)/i);
  if (majorMatch) push('MAJOR', 'Major / Field of Study', 'academic', majorMatch[1]);

  // First line heuristic for resume header name ("Jordan Rivera" on line 1)
  const firstLine = text.split('\n')[0]?.trim() || '';
  if (
    /^[A-Z][a-z'-]+(?:\s+[A-Z][a-z'-]+){1,2}$/.test(firstLine) &&
    !/university|college|resume|curriculum/i.test(firstLine)
  ) {
    const parts = firstLine.split(/\s+/);
    push('FULL_NAME', 'Full Name', 'personal', firstLine);
    push('FIRST_NAME', 'First Name', 'personal', parts[0]);
    push('LAST_NAME', 'Last Name', 'personal', parts.slice(1).join(' '));
  }

  return extracted;
}

export interface VaultReadiness {
  completed: number;
  total: number;
  percent: number;
  missingBasics: Array<{ key: string; label: string; category: VaultEntry['category']; placeholder: string }>;
}

const SCHOLARSHIP_BASICS: Array<{
  key: string;
  label: string;
  category: VaultEntry['category'];
  placeholder: string;
}> = [
  { key: 'FIRST_NAME', label: 'First Name', category: 'personal', placeholder: 'e.g. Maya' },
  { key: 'LAST_NAME', label: 'Last Name', category: 'personal', placeholder: 'e.g. Chen' },
  { key: 'EMAIL', label: 'Email Address', category: 'personal', placeholder: 'you@university.edu' },
  { key: 'UNIVERSITY', label: 'University / School', category: 'academic', placeholder: 'e.g. UT Austin' },
  { key: 'MAJOR', label: 'Major / Field of Study', category: 'academic', placeholder: 'e.g. Computer Science' },
  { key: 'GPA', label: 'Cumulative GPA', category: 'academic', placeholder: 'e.g. 3.85' },
  { key: 'GRADUATION_YEAR', label: 'Graduation Year', category: 'academic', placeholder: 'e.g. 2027' },
  {
    key: 'LEADERSHIP_STORY',
    label: 'Leadership & Challenge Story',
    category: 'professional',
    placeholder: '2–3 bullet points about a challenge you overcame or project you led',
  },
];

export function getVaultReadiness(entries: VaultEntry[]): VaultReadiness {
  const filledKeys = new Set(entries.filter((e) => e.value.trim().length > 0).map((e) => e.key));
  const missingBasics = SCHOLARSHIP_BASICS.filter((b) => !filledKeys.has(b.key));
  const completed = SCHOLARSHIP_BASICS.length - missingBasics.length;
  return {
    completed,
    total: SCHOLARSHIP_BASICS.length,
    percent: Math.round((completed / SCHOLARSHIP_BASICS.length) * 100),
    missingBasics,
  };
}

/**
 * Local JSON / Sync-Code Backup & Transfer (works offline between Web, Android & Chrome Extension).
 * Optionally encrypts with Web Crypto AES-GCM when a passphrase is supplied.
 */
async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: 100_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function exportVaultBackup(entries: VaultEntry[], passphrase = ''): Promise<string> {
  const payload = JSON.stringify({ version: 1, exportedAt: Date.now(), entries });
  const trimmedPass = passphrase.trim();
  if (!trimmedPass || typeof crypto === 'undefined' || !crypto.subtle) {
    return JSON.stringify({ format: 'formbuddy-backup-v1', encrypted: false, entries }, null, 2);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(trimmedPass, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(payload)
  );
  return JSON.stringify(
    {
      format: 'formbuddy-backup-v1',
      encrypted: true,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(cipherBuf)),
    },
    null,
    2
  );
}

export async function importVaultBackup(rawBackup: string, passphrase = ''): Promise<VaultEntry[]> {
  const parsed = JSON.parse(rawBackup.trim()) as {
    format?: string;
    encrypted?: boolean;
    entries?: VaultEntry[];
    salt?: string;
    iv?: string;
    data?: string;
  };
  if (parsed.format !== 'formbuddy-backup-v1') {
    throw new Error('This does not look like a FormBuddy backup file.');
  }
  if (!parsed.encrypted) {
    if (!Array.isArray(parsed.entries)) throw new Error('Backup contains no saved items.');
    return bulkUpsertVaultEntries(parsed.entries);
  }
  const trimmedPass = passphrase.trim();
  if (!trimmedPass) {
    throw new Error('This backup is locked — please enter your backup passphrase.');
  }
  if (!parsed.salt || !parsed.iv || !parsed.data) {
    throw new Error('Encrypted backup is incomplete.');
  }
  try {
    const key = await deriveAesKey(trimmedPass, base64ToBytes(parsed.salt));
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(parsed.iv) as unknown as BufferSource },
      key,
      base64ToBytes(parsed.data) as unknown as BufferSource
    );
    const inner = JSON.parse(new TextDecoder().decode(plainBuf)) as { entries?: VaultEntry[] };
    if (!Array.isArray(inner.entries)) throw new Error('Decrypted backup is empty.');
    return bulkUpsertVaultEntries(inner.entries);
  } catch {
    throw new Error('Wrong passphrase or corrupted backup file.');
  }
}
