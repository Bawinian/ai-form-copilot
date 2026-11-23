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

          const upstream = await fetch(targetUrl, {
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
          });

          const finalUrl = upstream.url || targetUrl;
          let html = await upstream.text();

          // Strip meta CSP tags that could interfere with same-origin dev testing
          html = html.replace(
            /<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi,
            ''
          );

          // Inject <base> so relative stylesheets, scripts, and images resolve to the real host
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
