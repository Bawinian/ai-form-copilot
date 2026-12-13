import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function formProxyPlugin(): Plugin {
  return {
    name: 'form-buddy-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/client-error', (req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          console.error('[CLIENT_ERROR]', body);
          res.statusCode = 204;
          res.end();
        });
      });

      // DEV-ONLY IN-MEMORY ZERO-KNOWLEDGE SYNC LOCKER (mirrors functions/api/sync.ts locally)
      const devSyncStore = new Map<string, string>();
      server.middlewares.use('/api/sync', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        const code = String(req.headers['x-sync-code'] || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, '');
        if (code.replace(/-/g, '').length < 8) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Sync Code must be at least 8 characters.' }));
          return;
        }
        const method = (req.method || 'GET').toUpperCase();
        if (method === 'GET') {
          const hit = devSyncStore.get(code);
          if (!hit) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'No encrypted backup found for this Sync Code.' }));
            return;
          }
          res.statusCode = 200;
          res.end(hit);
          return;
        }
        if (method === 'PUT') {
          const body = await new Promise<string>((resolve) => {
            let d = '';
            req.on('data', (c) => (d += c));
            req.on('end', () => resolve(d));
          });
          devSyncStore.set(code, body);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, updatedAt: Date.now() }));
          return;
        }
        if (method === 'DELETE') {
          devSyncStore.delete(code);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, deleted: true }));
          return;
        }
        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      });

      server.middlewares.use('/api/deepseek', (req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', async () => {
          try {
            const authHeader = req.headers.authorization || '';
            const upstream = await fetch('https://api.deepseek.com/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: authHeader,
              },
              body,
            });
            const text = await upstream.text();
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(text);
          } catch (err) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'DeepSeek proxy error',
              })
            );
          }
        });
      });

      // DEV-ONLY ASSET PROXY (CSS/fonts): remove when porting to native Android WebView (Phase 2)
      server.middlewares.use('/api/asset-proxy', async (req, res) => {
        try {
          const parsedReq = new URL(req.url || '', 'http://localhost');
          const targetUrl = parsedReq.searchParams.get('url');
          if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
            res.statusCode = 400;
            res.end('Invalid asset url');
            return;
          }

          const upstream = await fetch(targetUrl, {
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
              Accept: 'text/css,*/*;q=0.1',
            },
          });

          const finalAssetUrl = upstream.url || targetUrl;
          const contentType = upstream.headers.get('content-type') || 'text/css; charset=utf-8';
          let cssText = await upstream.text();

          // Resolve relative url(...) references inside CSS to absolute URLs so fonts/icons load
          if (contentType.includes('css')) {
            cssText = cssText.replace(
              /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
              (full, quote, rawHref: string) => {
                const trimmed = rawHref.trim();
                if (!trimmed || /^(data:|blob:|https?:|#)/i.test(trimmed)) return full;
                try {
                  const abs = new URL(trimmed, finalAssetUrl).href;
                  return `url(${quote}${abs}${quote})`;
                } catch {
                  return full;
                }
              }
            );
          }

          res.statusCode = upstream.status;
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.end(cssText);
        } catch {
          res.statusCode = 502;
          res.end('');
        }
      });

      // DEV-ONLY FORM PROXY (GET + POST + session cookies): remove when porting to native Android WebView (Phase 2)
      const devCookieJar = new Map<string, Map<string, string>>();
      const getCookieHeader = (host: string): string => {
        const jar = devCookieJar.get(host);
        if (!jar || jar.size === 0) return '';
        return Array.from(jar.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');
      };
      const storeSetCookies = (host: string, upstreamRes: Response) => {
        const rawList =
          typeof upstreamRes.headers.getSetCookie === 'function'
            ? upstreamRes.headers.getSetCookie()
            : upstreamRes.headers.get('set-cookie')
              ? [upstreamRes.headers.get('set-cookie')!]
              : [];
        if (rawList.length === 0) return;
        const jar = devCookieJar.get(host) ?? new Map<string, string>();
        for (const raw of rawList) {
          const pair = raw.split(';')[0]?.trim();
          const eq = pair?.indexOf('=') ?? -1;
          if (pair && eq > 0) {
            jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
          }
        }
        devCookieJar.set(host, jar);
      };

      server.middlewares.use('/api/form-proxy', async (req, res) => {
        try {
          const parsedReq = new URL(req.url || '', 'http://localhost');
          const targetUrl = parsedReq.searchParams.get('url');

          if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('Missing or invalid url parameter.');
            return;
          }

          const method = (req.method || 'GET').toUpperCase();
          let reqBody: string | undefined;
          if (method === 'POST' || method === 'PUT') {
            reqBody = await new Promise<string>((resolve) => {
              let data = '';
              req.on('data', (chunk) => {
                data += chunk;
              });
              req.on('end', () => resolve(data));
            });
          }

          const targetHost = new URL(targetUrl).hostname;
          const headers: Record<string, string> = {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            Referer: targetUrl,
          };
          const cookieStr = getCookieHeader(targetHost);
          if (cookieStr) headers.Cookie = cookieStr;
          if (reqBody !== undefined && req.headers['content-type']) {
            headers['Content-Type'] = String(req.headers['content-type']);
          }

          const upstream = await fetch(targetUrl, {
            method,
            redirect: 'follow',
            headers,
            body: reqBody,
          });
          storeSetCookies(targetHost, upstream);
          const finalUrl = upstream.url || targetUrl;
          storeSetCookies(new URL(finalUrl).hostname, upstream);
          let html = await upstream.text();

          // Strip meta CSP tags and SRI integrity attributes that interfere with same-origin dev preview
          html = html
            .replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, '')
            .replace(/\sintegrity=["'][^"']*["']/gi, '');

          // DEV-ONLY: Inline external <link rel="stylesheet"> CSS server-side so <base href> / srcDoc CSP cannot block styles in preview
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
                  const cssRes = await fetch(absUrl, {
                    redirect: 'follow',
                    headers: {
                      'User-Agent':
                        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
                      Accept: 'text/css,*/*;q=0.1',
                    },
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

          // Inject <base> so remaining relative images/links resolve to the real host
          const escapedBase = finalUrl.replace(/"/g, '&quot;');
          const baseTag = `<base href="${escapedBase}" target="_self">`;
          if (/<head[^>]*>/i.test(html)) {
            html = html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
          } else {
            html = `${baseTag}${html}`;
          }

          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(html);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          const message = err instanceof Error ? err.message : 'Unable to reach form URL.';
          res.end(
            `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:24px;color:#334155;"><h3>Couldn't load this page</h3><p>${message}</p></body></html>`
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), formProxyPlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
