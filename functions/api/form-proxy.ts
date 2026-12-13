const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '[::1]'
  ) {
    return true;
  }
  // Block RFC1918 / link-local / loopback IPv4 ranges (SSRF protection)
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(h)) {
    return true;
  }
  return false;
}

export const onRequest: PagesFunction = async ({ request }) => {
  const parsedReq = new URL(request.url);
  const targetUrl = parsedReq.searchParams.get('url');

  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return new Response('Missing or invalid url parameter.', { status: 400 });
  }

  let targetParsed: URL;
  try {
    targetParsed = new URL(targetUrl);
  } catch {
    return new Response('Invalid target URL.', { status: 400 });
  }

  if (isBlockedHost(targetParsed.hostname)) {
    return new Response('Blocked host.', { status: 403 });
  }

  const method = request.method.toUpperCase();
  let reqBody: string | undefined;
  if (method === 'POST' || method === 'PUT') {
    reqBody = await request.text();
  }

  try {
    const reqHeaders: Record<string, string> = {
      'User-Agent': MOBILE_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: targetUrl,
    };
    const ct = request.headers.get('Content-Type');
    if (reqBody !== undefined && ct) reqHeaders['Content-Type'] = ct;

    const upstream = await fetch(targetUrl, {
      method,
      redirect: 'follow',
      headers: reqHeaders,
      body: reqBody,
    });

    const finalUrl = upstream.url || targetUrl;
    let html = await upstream.text();

    // Strip meta CSP tags and SRI integrity attributes for preview compatibility
    html = html
      .replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, '')
      .replace(/\sintegrity=["'][^"']*["']/gi, '');

    // Inline external stylesheets (capped at 6 stylesheets for fast edge execution)
    const stylesheetMatches = Array.from(html.matchAll(/<link\b[^>]*>/gi))
      .filter((m) => /rel=["']?[^"']*stylesheet/i.test(m[0]))
      .slice(0, 6);

    if (stylesheetMatches.length > 0) {
      const replacements = await Promise.all(
        stylesheetMatches.map(async (m) => {
          const tag = m[0];
          const hrefMatch = tag.match(/href=(["'])([^"']+)\1|href=([^\s>]+)/i);
          const rawHref = (hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
          if (!rawHref || rawHref.startsWith('data:')) return { tag, replacement: tag };
          try {
            const absUrl = new URL(rawHref, finalUrl).href;
            const cssRes = await fetch(absUrl, {
              redirect: 'follow',
              headers: { 'User-Agent': MOBILE_UA, Accept: 'text/css,*/*;q=0.1' },
            });
            if (!cssRes.ok) return { tag, replacement: tag };
            const finalCssUrl = cssRes.url || absUrl;
            let cssText = await cssRes.text();
            cssText = cssText.replace(
              /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
              (full, quote, ref: string) => {
                const trimmed = ref.trim();
                if (!trimmed || /^(data:|blob:|https?:|#)/i.test(trimmed)) return full;
                try {
                  return `url(${quote}${new URL(trimmed, finalCssUrl).href}${quote})`;
                } catch {
                  return full;
                }
              }
            );
            return {
              tag,
              replacement: `<style data-proxied-css="${absUrl.replace(/"/g, '&quot;')}">${cssText.replace(/<\/style/gi, '<\\/style')}</style>`,
            };
          } catch {
            return { tag, replacement: tag };
          }
        })
      );
      for (const { tag, replacement } of replacements) {
        html = html.replace(tag, replacement);
      }
    }

    const escapedBase = finalUrl.replace(/"/g, '&quot;');
    const baseTag = `<base href="${escapedBase}" target="_self">`;
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
    } else {
      html = `${baseTag}${html}`;
    }

    return new Response(html, {
      status: upstream.status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach form URL.';
    return new Response(
      `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:24px;color:#334155;"><h3>Couldn't load this page</h3><p>${message}</p></body></html>`,
      { status: 502, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
};
