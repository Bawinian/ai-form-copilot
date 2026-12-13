import { RAPIDFILL_API_ORIGIN } from './deepseekClient';
import {
  exportAllProfilesData,
  importAllProfilesData,
  type FullProfilesBackup,
} from './vault';

const SYNC_CODE_STORAGE_KEY = 'rapidfill_sync_code_v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface EncryptedCloudEnvelope {
  v: 2;
  app: 'RapidFill';
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: number;
}

function resolveSyncEndpoint(): string {
  if (typeof window !== 'undefined' && /^(chrome|moz|edge)-extension:/i.test(window.location.protocol)) {
    return `${RAPIDFILL_API_ORIGIN}/api/sync`;
  }
  return '/api/sync';
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveSyncKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Generates a high-entropy, easy-to-read Sync Code like RF-7K3M-9X2P-4Q8W (>60 bits entropy).
 */
export function generateSyncCode(): string {
  const rand = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(rand).map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]);
  return `RF-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function loadSavedSyncCode(): string {
  try {
    return localStorage.getItem(SYNC_CODE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveSyncCode(code: string): void {
  try {
    const clean = code.trim().toUpperCase();
    if (clean) localStorage.setItem(SYNC_CODE_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
}

export async function pushEncryptedCloudSync(
  syncCode: string,
  pin: string
): Promise<{ profileCount: number; updatedAt: number }> {
  const cleanCode = syncCode.trim().toUpperCase();
  if (cleanCode.replace(/[^A-Z0-9]/g, '').length < 8) {
    throw new Error('Sync Code must be at least 8 letters/numbers (tap Generate to create one).');
  }
  if (pin.trim().length < 4) {
    throw new Error('Choose a Master PIN of at least 4 characters to lock your backup.');
  }

  const backup = exportAllProfilesData();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveSyncKey(pin, salt);

  const plaintext = new TextEncoder().encode(JSON.stringify(backup));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    plaintext
  );

  const envelope: EncryptedCloudEnvelope = {
    v: 2,
    app: 'RapidFill',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: Date.now(),
  };

  const res = await fetch(resolveSyncEndpoint(), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Sync-Code': cleanCode,
    },
    body: JSON.stringify(envelope),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Cloud sync upload failed (${res.status}).`);
  }

  saveSyncCode(cleanCode);
  return { profileCount: backup.profiles.length, updatedAt: envelope.updatedAt };
}

export async function pullEncryptedCloudSync(
  syncCode: string,
  pin: string
): Promise<{ importedEntriesCount: number; profileCount: number }> {
  const cleanCode = syncCode.trim().toUpperCase();
  if (cleanCode.replace(/[^A-Z0-9]/g, '').length < 8) {
    throw new Error('Enter your Sync Code first (e.g. RF-XXXX-XXXX-XXXX).');
  }
  if (pin.trim().length < 4) {
    throw new Error('Enter the Master PIN you used when saving this backup.');
  }

  const res = await fetch(resolveSyncEndpoint(), {
    method: 'GET',
    headers: {
      'X-Sync-Code': cleanCode,
    },
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Could not find a backup for this Sync Code (${res.status}).`);
  }

  const envelope = (await res.json()) as EncryptedCloudEnvelope;
  if (!envelope?.salt || !envelope?.iv || !envelope?.ciphertext) {
    throw new Error('Corrupted encrypted backup envelope.');
  }

  let backup: FullProfilesBackup;
  try {
    const key = await deriveSyncKey(pin, base64ToBytes(envelope.salt));
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(envelope.iv).buffer as ArrayBuffer },
      key,
      base64ToBytes(envelope.ciphertext).buffer as ArrayBuffer
    );
    backup = JSON.parse(new TextDecoder().decode(decrypted)) as FullProfilesBackup;
  } catch {
    throw new Error('Wrong Master PIN — could not unlock your encrypted backup.');
  }

  const merged = importAllProfilesData(backup);
  saveSyncCode(cleanCode);
  return {
    importedEntriesCount: merged.importedEntriesCount,
    profileCount: merged.profiles.length,
  };
}

export async function deleteEncryptedCloudSync(syncCode: string): Promise<void> {
  const cleanCode = syncCode.trim().toUpperCase();
  if (cleanCode.replace(/[^A-Z0-9]/g, '').length < 8) {
    throw new Error('Enter your Sync Code to delete its cloud backup.');
  }

  const res = await fetch(resolveSyncEndpoint(), {
    method: 'DELETE',
    headers: {
      'X-Sync-Code': cleanCode,
    },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Could not delete cloud backup (${res.status}).`);
  }
}
