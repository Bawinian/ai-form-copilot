import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface FetchExternalFormOptions {
  url: string;
  method?: 'GET' | 'POST';
  formBody?: string;
}

export interface FetchExternalFormResult {
  html: string;
  finalUrl: string;
}

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const cssCache = new Map<string, string>();

/**
 * Fetches external form HTML for both:
 * - Native Android Capacitor APK: directly via CapacitorHttp (no proxy server, native cookies, zero CORS)
 * - Web Dev Preview: via Vite's local /api/form-proxy middleware
 */
export async function fetchExternalFormHtml(
  options: FetchExternalFormOptions
): Promise<FetchExternalFormResult> {
  const { url, method = 'GET', formBody } = options;

  // Web Dev Preview path (uses Vite middleware)
  if (!Capacitor.isNativePlatform()) {
    const proxyUrl = `/api/form-proxy?url=${encodeURIComponent(url)}`;
    const res = await fetch(proxyUrl, {
      method,
      headers:
        method === 'POST'
          ? { 'Content-Type': 'application/x-www-form-urlencoded' }
          : undefined,
      body: method === 'POST' ? formBody : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Could not load page (HTTP ${res.status})`);
    }
    return { html: text, finalUrl: url };
  }

  // Native Android APK path via CapacitorHttp (direct device fetch, zero CORS)
  const headers: Record<string, string> = {
    'User-Agent': MOBILE_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    Referer: url,
  };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }

  const response = await CapacitorHttp.request({
    url,
    method,
    headers,
    data: method === 'POST' ? formBody : undefined,
    responseType: 'text',
  });

  if (response.status >= 400) {
    throw new Error(`Could not load page (HTTP ${response.status})`);
  }

  const finalUrl = response.url || url;
  let html = typeof response.data === 'string' ? response.data : String(response.data ?? '');

  // Strip meta CSP tags that could block srcDoc inline styles/scripts
  html = html.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, '');

  // Inline external stylesheets natively via CapacitorHttp (with in-memory cache for multi-step speed!)
  const stylesheetMatches = Array.from(html.matchAll(/<link\b[^>]*>/gi)).filter((m) =>
    /rel=["']?[^"']*stylesheet/i.test(m[0])
  );

  if (stylesheetMatches.length > 0) {
    const replacements = await Promise.all(
      stylesheetMatches.map(async (m) => {
        const tag = m[0];
        const hrefMatch = tag.match(/href=(["'])([^"']+)\1|href=([^\s>]+)/i);
        const rawHref = (hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
        if (!rawHref || rawHref.startsWith('data:')) return { tag, replacement: tag };
        try {
          const absUrl = new URL(rawHref, finalUrl).href;
          const cached = cssCache.get(absUrl);
          if (cached !== undefined) {
            return { tag, replacement: cached };
          }
          const cssRes = await CapacitorHttp.get({
            url: absUrl,
            headers: { 'User-Agent': MOBILE_UA, Accept: 'text/css,*/*;q=0.1' },
            responseType: 'text',
          });
          if (cssRes.status >= 400) return { tag, replacement: tag };
          const finalCssUrl = cssRes.url || absUrl;
          let cssText = typeof cssRes.data === 'string' ? cssRes.data : '';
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
          const styleTag = `<style data-proxied-css="${absUrl.replace(/"/g, '&quot;')}">${cssText.replace(/<\/style/gi, '<\\/style')}</style>`;
          if (cssCache.size > 40) cssCache.clear();
          cssCache.set(absUrl, styleTag);
          return { tag, replacement: styleTag };
        } catch {
          return { tag, replacement: tag };
        }
      })
    );
    for (const { tag, replacement } of replacements) {
      html = html.replace(tag, replacement);
    }
  }

  // Inject <base> so remaining relative images/links resolve to the real host
  const escapedBase = finalUrl.replace(/"/g, '&quot;');
  const baseTag = `<base href="${escapedBase}" target="_self">`;
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
  } else {
    html = `${baseTag}${html}`;
  }

  return { html, finalUrl };
}
