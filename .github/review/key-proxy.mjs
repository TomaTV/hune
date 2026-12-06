// Holds the Anthropic API key for the reviewer, so that the reviewer's own processes never have it.
// Started in the background by .github/workflows/pr-review.yml with the key on STDIN and no key in its environment:
//   printf '%s' "$KEY" | env -u KEY node key-proxy.mjs <port file>
// Listens on 127.0.0.1 (random port, written to <port file>) and forwards /v1/ requests to api.anthropic.com,
// replacing whatever credential the client sent with the real key. The reviewer gets ANTHROPIC_BASE_URL pointing
// here and a placeholder key; it has no shell and no network tool, so nothing else can call this port.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';

export const UPSTREAM = 'api.anthropic.com';
export const PLACEHOLDER_KEY = 'placeholder-key-held-by-key-proxy';
const DROP = new Set(['host', 'x-api-key', 'authorization', 'connection', 'proxy-authorization', 'proxy-connection', 'keep-alive', 'transfer-encoding', 'upgrade']);

// Headers sent upstream: the client's, without any credential or hop-by-hop header, plus the real key.
export function upstreamHeaders(headers, key, host = UPSTREAM) {
  const out = {};
  for (const [name, value] of Object.entries(headers)) if (!DROP.has(name.toLowerCase())) out[name] = value;
  out.host = host;
  out['x-api-key'] = key;
  return out;
}

// `request` and `upstream` are injectable for the tests (plain http to a local fake API).
export async function startProxy({ key, upstream = UPSTREAM, upstreamPort = 443, request = https.request, port = 0 } = {}) {
  if (!key) throw new Error('no key on stdin');
  const server = http.createServer((req, res) => {
    if (!req.url || !req.url.startsWith('/v1/')) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      res.end('only /v1/ is forwarded');
      return;
    }
    const out = request({ host: upstream, port: upstreamPort, method: req.method, path: req.url, headers: upstreamHeaders(req.headers, key, upstream) }, (up) => {
      const headers = { ...up.headers };
      delete headers['transfer-encoding'];
      delete headers.connection;
      res.writeHead(up.statusCode || 502, headers);
      up.pipe(res);
    });
    out.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('upstream error');
    });
    req.pipe(out);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const portFile = process.argv[2];
  const key = fs.readFileSync(0, 'utf8').trim();
  startProxy({ key }).then((server) => {
    fs.writeFileSync(portFile, String(server.address().port));
    console.log(`key proxy listening on 127.0.0.1:${server.address().port}`);
  }, (error) => {
    console.error(`key proxy: ${error.message}`);
    process.exitCode = 1;
  });
}
