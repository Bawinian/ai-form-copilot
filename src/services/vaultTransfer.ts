import type { VaultEntry } from '../types/copilot';

interface EncryptedVaultEnvelope {
  v: 1;
  app: 'FormBuddy';
  salt: string;
  iv: string;
  ciphertext: string;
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

async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin.trim()),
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
 * Encrypts My Info locally using Web Crypto AES-GCM + PBKDF2 with a user-chosen PIN.
 * Zero cloud servers involved.
 */
export async function encryptVaultToPayload(entries: VaultEntry[], pin: string): Promise<string> {
  if (pin.trim().length < 4) {
    throw new Error('Please choose a PIN of at least 4 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pin, salt);

  const plaintext = new TextEncoder().encode(JSON.stringify({ entries }));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    plaintext
  );

  const envelope: EncryptedVaultEnvelope = {
    v: 1,
    app: 'FormBuddy',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptVaultFromPayload(rawJson: string, pin: string): Promise<VaultEntry[]> {
  let envelope: EncryptedVaultEnvelope;
  try {
    envelope = JSON.parse(rawJson) as EncryptedVaultEnvelope;
  } catch {
    throw new Error('This file does not look like a valid .formbuddy backup.');
  }

  if (envelope.app !== 'FormBuddy' || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error('Unsupported FormBuddy sync file format.');
  }

  try {
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const key = await deriveKey(pin, salt);

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      ciphertext.buffer as ArrayBuffer
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as { entries?: VaultEntry[] };
    if (!Array.isArray(parsed.entries)) {
      throw new Error('Invalid vault contents.');
    }
    return parsed.entries;
  } catch {
    throw new Error('Wrong PIN or corrupted file. Double-check your PIN and try again.');
  }
}

export function downloadEncryptedVaultFile(payload: string): void {
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `my-info-${new Date().toISOString().slice(0, 10)}.formbuddy`;
  a.click();
  URL.revokeObjectURL(url);
}
