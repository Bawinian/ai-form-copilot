interface Env {
  DEEPSEEK_API_KEY?: string;
  VAULT_SYNC_KV?: KVNamespace;
}

const DAILY_IP_LIMIT = 80;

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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

export const onRequestOptions: PagesFunction<Env> = async ({ request }) => {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const headers = corsHeaders(request);

  // Allow user BYOK Authorization header, otherwise use hidden server secret
  const clientAuth = request.headers.get('Authorization')?.trim() || '';
  const hasUserKey = /^Bearer\s+sk-/i.test(clientAuth);
  const effectiveAuth = hasUserKey
    ? clientAuth
    : env.DEEPSEEK_API_KEY
      ? `Bearer ${env.DEEPSEEK_API_KEY.trim()}`
      : '';

  if (!effectiveAuth) {
    return new Response(
      JSON.stringify({
        error: 'RapidFill AI service is not configured yet. Add your own DeepSeek key in AI & Privacy settings.',
      }),
      { status: 503, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  // Soft daily rate limit per IP when using RapidFill's shared key (BYOK users bypass limit)
  if (!hasUserKey && env.VAULT_SYNC_KV) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const day = new Date().toISOString().slice(0, 10);
    const rateKey = `rl:${day}:${ip}`;
    const countRaw = await env.VAULT_SYNC_KV.get(rateKey);
    const count = countRaw ? parseInt(countRaw, 10) || 0 : 0;
    if (count >= DAILY_IP_LIMIT) {
      return new Response(
        JSON.stringify({
          error:
            'Daily free AI limit reached for this network. Try again tomorrow or add your own DeepSeek key in AI & Privacy.',
        }),
        { status: 429, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }
    await env.VAULT_SYNC_KV.put(rateKey, String(count + 1), { expirationTtl: 86_400 });
  }

  const rawBody = await request.text();
  if (rawBody.length > 64_000) {
    return new Response(JSON.stringify({ error: 'Request payload too large.' }), {
      status: 413,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: effectiveAuth,
      },
      body: rawBody,
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Upstream AI proxy error',
      }),
      { status: 502, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
};
