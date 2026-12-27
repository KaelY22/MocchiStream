import http from 'node:http';
import { curlFetch } from './fetch-curl';

globalThis.fetch = curlFetch as unknown as typeof fetch;

import { resolveViaNeon } from './resolve';

const PORT = parseInt(process.env.NEON_PORT || '8790', 10);
const TOKEN = process.env.NEON_TOKEN || '';
const MAX_REQUEST_BYTES = 64 * 1024;

function log(msg: string): void {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error('Cuerpo demasiado grande'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', (err) => reject(err));
  });
}

const server = http.createServer(async (req, res) => {
  const send = (code: number, payload: unknown) => {
    const text = JSON.stringify(payload);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(text),
    });
    res.end(text);
  };
  try {
    const path = (req.url || '').split('?')[0];
    if (req.method === 'GET' && path === '/health') {
      return send(200, { ok: true, uptime: Math.floor(process.uptime()) });
    }
    if (!TOKEN || req.headers['x-neon-token'] !== TOKEN) return send(401, { error: 'No autorizado' });
    if (req.method === 'POST' && path === '/resolve') {
      let body: { embeds?: unknown; timeoutMs?: unknown };
      try {
        body = JSON.parse(await readBody(req)) as { embeds?: unknown; timeoutMs?: unknown };
      } catch {
        return send(400, { error: 'JSON inválido' });
      }
      const embeds = Array.isArray(body.embeds)
        ? body.embeds.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [];
      if (!embeds.length) return send(400, { error: 'Faltan embeds' });
      const timeoutMs = Math.max(2000, Math.min(12000, Number(body.timeoutMs) || 8000));
      const t0 = Date.now();
      const result = await resolveViaNeon(embeds, Date.now() + timeoutMs);
      log(`resolve ${embeds.length} embeds -> ${result ? result.type + ' ' + new URL(result.url).host : 'none'} (${Date.now() - t0}ms)`);
      if (result) return send(200, { ok: true, ...result });
      return send(200, { ok: false });
    }
    return send(404, { error: 'Not Found' });
  } catch (err) {
    log(`error ${err instanceof Error ? err.message : 'desconocido'}`);
    try {
      send(500, { ok: false, error: 'Error interno' });
    } catch {}
  }
});

server.requestTimeout = 20000;
server.listen(PORT, '127.0.0.1', () => log(`neon server 127.0.0.1:${PORT}`));
