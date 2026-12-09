import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface FetchExternalFormOptions {
  url: string;
  method?: 'GET' | 'POST';
  formBody?: string;
}

export interface FetchExternalFormResult {
  html: string;
  finalUrl: string;
  isPdf?: boolean;
  isSpaWarning?: boolean;
}

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const cssCache = new Map<string, string>();

/**
 * SECURITY SANITIZER for srcDoc preview:
 * Strips all <script> tags, inline on*= handlers, and javascript: URIs so untrusted
 * third-party webpage code can NEVER execute inside FormBuddy's origin or read localStorage.
 */
export function sanitizePreviewHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
}

function buildPdfFriendlyHtml(url: string): string {
  const safeUrl = url.replace(/[<>"']/g, '');
  return `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#1e293b;background:#faf9f6;line-height:1.5;">
    <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:20px;max-width:460px;margin:0 auto;">
      <div style="font-size:28px;margin-bottom:8px;">📄</div>
      <h3 style="margin:0 0 8px;color:#0f172a;">This link is a PDF document</h3>
      <p style="margin:0 0 12px;color:#475569;font-size:14px;">
        Web previews can't inject directly into downloadable PDF files yet. Open the PDF in Chrome or a PDF viewer, and use FormBuddy's <strong>My Info</strong> 1-tap Copy pills (or Guided Copy-Pack) to fill it fast!
      </p>
      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:10px 16px;border-radius:999px;background:#4f46e5;color:#fff;font-weight:700;font-size:13px;text-decoration:none;">
        Open PDF in New Tab ↗
      </a>
    </div>
  </body></html>`;
}

export function looksLikeModernSpaUrl(url: string): boolean {
  return /docs\.google\.com\/forms|myworkdayjobs\.com|workday\.com|boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|apply\.commonapp\.org|typeform\.com|submittable\.com|tally\.so/i.test(
    url
  );
}

/**
 * Fetches external form HTML for static-HTML preview (always script-sanitized so third-party JS
 * can never access FormBuddy's localStorage vault). Complex SPAs and authenticated portals are
 * best handled by the FormBuddy Chrome Side Panel Extension (direct real-tab injection).
 */
export async function fetchExternalFormHtml(
  options: FetchExternalFormOptions
): Promise<FetchExternalFormResult> {
  const { url, method = 'GET', formBody } = options;

  if (/\.pdf(?:[?#]|$)/i.test(url)) {
    return {
      html: buildPdfFriendlyHtml(url),
      finalUrl: url,
      isPdf: true,
    };
  }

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
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/pdf')) {
      return {
        html: buildPdfFriendlyHtml(url),
        finalUrl: url,
        isPdf: true,
      };
    }
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Could not load page (HTTP ${res.status})`);
    }
    return {
      html: sanitizePreviewHtml(text),
      finalUrl: url,
      isSpaWarning: looksLikeModernSpaUrl(url),
    };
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

  const resContentType = String(
    response.headers?.['content-type'] || response.headers?.['Content-Type'] || ''
  ).toLowerCase();
  if (resContentType.includes('application/pdf')) {
    return {
      html: buildPdfFriendlyHtml(url),
      finalUrl: response.url || url,
      isPdf: true,
    };
  }

  const finalUrl = response.url || url;
  let html = typeof response.data === 'string' ? response.data : String(response.data ?? '');
  html = sanitizePreviewHtml(html);

  // Inline external stylesheets natively via CapacitorHttp (with in-memory cache)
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

  const escapedBase = finalUrl.replace(/"/g, '&quot;');
  const baseTag = `<base href="${escapedBase}" target="_self">`;
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
  } else {
    html = `${baseTag}${html}`;
  }

  return { html, finalUrl, isSpaWarning: looksLikeModernSpaUrl(finalUrl) };
}
