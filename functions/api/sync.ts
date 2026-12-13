interface Env {
  VAULT_SYNC_KV?: KVNamespace;
}

const MAX_BLOB_BYTES = 262_144; // 256 KB max encrypted backup per sync locker

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '*';
  const allowed =
    origin === 'https://rapidfill.pages.dev' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:') ||
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('moz-extension://') ||
    origin.endsWith('.rapidfill.pages.dev');

  return {
    'Access-Control-Allow-Origin': allowed ? origin : 'https://rapidfill.pages.dev',
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Code',
    Vary: 'Origin',
  };
}

async function hashSyncCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const bytes = new TextEncoder().encode(`rapidfill-sync-v1::${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function validateSyncCode(raw: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  // Require at least 8 alphanumeric characters to prevent casual guessing
  const alnum = clean.replace(/-/g, '');
  if (alnum.length < 8 || alnum.length > 40) return null;
  return clean;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request }) => {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const headers = { ...corsHeaders(request), 'Content-Type': 'application/json; charset=utf-8' };
  if (!env.VAULT_SYNC_KV) {
    return new Response(JSON.stringify({ error: 'Cloud Sync storage not bound yet.' }), {
      status: 503,
      headers,
    });
  }
  const code = validateSyncCode(request.headers.get('X-Sync-Code'));
  if (!code) {
    return new Response(JSON.stringify({ error: 'Invalid or missing Sync Code.' }), {
      status: 400,
      headers,
    });
  }

  const key = `sync:${await hashSyncCode(code)}`;
  const stored = await env.VAULT_SYNC_KV.get(key);
  if (!stored) {
    return new Response(JSON.stringify({ error: 'No encrypted backup found for this Sync Code.' }), {
      status: 404,
      headers,
    });
  }

  return new Response(stored, { status: 200, headers: { ...headers, 'Cache-Control': 'no-store' } });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const headers = { ...corsHeaders(request), 'Content-Type': 'application/json; charset=utf-8' };
  if (!env.VAULT_SYNC_KV) {
    return new Response(JSON.stringify({ error: 'Cloud Sync storage not bound yet.' }), {
      status: 503,
      headers,
    });
  }
  const code = validateSyncCode(request.headers.get('X-Sync-Code'));
  if (!code) {
    return new Response(JSON.stringify({ error: 'Sync Code must be at least 8 characters.' }), {
      status: 400,
      headers,
    });
  }

  const body = await request.text();
  if (!body || body.length > MAX_BLOB_BYTES) {
    return new Response(JSON.stringify({ error: 'Encrypted backup payload is empty or too large.' }), {
      status: 413,
      headers,
    });
  }

  // Sanity-check opaque envelope shape (never inspects or decrypts ciphertext)
  try {
    const parsed = JSON.parse(body) as { salt?: string; iv?: string; ciphertext?: string };
    if (!parsed.salt || !parsed.iv || !parsed.ciphertext) {
      return new Response(JSON.stringify({ error: 'Malformed encrypted vault envelope.' }), {
        status: 400,
        headers,
      });
    }
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload.' }), { status: 400, headers });
  }

  const key = `sync:${await hashSyncCode(code)}`;
  // Keep encrypted backups for 365 days (auto-refreshed on every save)
  await env.VAULT_SYNC_KV.put(key, body, { expirationTtl: 365 * 86_400 });

  return new Response(JSON.stringify({ ok: true, updatedAt: Date.now() }), {
    status: 200,
    headers,
  });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const headers = { ...corsHeaders(request), 'Content-Type': 'application/json; charset=utf-8' };
  if (!env.VAULT_SYNC_KV) {
    return new Response(JSON.stringify({ error: 'Cloud Sync storage not bound yet.' }), {
      status: 503,
      headers,
    });
  }
  const code = validateSyncCode(request.headers.get('X-Sync-Code'));
  if (!code) {
    return new Response(JSON.stringify({ error: 'Invalid or missing Sync Code.' }), {
      status: 400,
      headers,
    });
  }

  const key = `sync:${await hashSyncCode(code)}`;
  await env.VAULT_SYNC_KV.delete(key);
  return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200, headers });
};
