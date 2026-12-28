import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { curlFetch } from './fetch-curl';

globalThis.fetch = curlFetch as unknown as typeof fetch;

import { resolveViaNeon } from './resolve';

const PORT = parseInt(process.env.NEON_PORT || '8790', 10);
const TOKEN = process.env.NEON_TOKEN || '';
const MOVIES_DIR = process.env.NEON_MOVIES_DIR || path.join(os.homedir(), 'movies');
const MAX_REQUEST_BYTES = 64 * 1024;

const VIDEO_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
};

try {
  fs.mkdirSync(MOVIES_DIR, { recursive: true });
} catch {}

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

function safeVideoName(raw: string): string | null {
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!name || name.length > 200) return null;
  if (name.startsWith('.')) return null;
  if (/[/\\\0]/.test(name) || name.includes('..')) return null;
  const ext = path.extname(name).toLowerCase();
  if (!VIDEO_TYPES[ext]) return null;
  return name;
}

function parseRange(header: string, size: number): { start: number; end: number } | 'invalid' | null {
  const value = header.trim();
  if (!value) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!m) return 'invalid';
  const a = m[1];
  const b = m[2];
  if (a === '' && b === '') return 'invalid';
  if (size <= 0) return 'invalid';
  if (a === '') {
    const suffix = parseInt(b, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = parseInt(a, 10);
  if (!Number.isFinite(start) || start < 0 || start >= size) return 'invalid';
  const end = b === '' ? size - 1 : Math.min(parseInt(b, 10), size - 1);
  if (!Number.isFinite(end) || end < start) return 'invalid';
  return { start, end };
}

function listMovies(): { name: string; size: number }[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(MOVIES_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: { name: string; size: number }[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    if (!VIDEO_TYPES[path.extname(entry.name).toLowerCase()]) continue;
    try {
      out.push({ name: entry.name, size: fs.statSync(path.join(MOVIES_DIR, entry.name)).size });
    } catch {}
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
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
    const pathname = (req.url || '').split('?')[0];
    if (req.method === 'GET' && pathname === '/health') {
      return send(200, { ok: true, uptime: Math.floor(process.uptime()) });
    }
    if (!TOKEN || req.headers['x-neon-token'] !== TOKEN) return send(401, { error: 'No autorizado' });
    if (req.method === 'GET' && pathname === '/files') {
      return send(200, { files: listMovies() });
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/video/')) {
      const name = safeVideoName(pathname.slice('/video/'.length));
      if (!name) return send(400, { error: 'Nombre inválido' });
      const file = path.join(MOVIES_DIR, name);
      if (path.dirname(path.resolve(file)) !== path.resolve(MOVIES_DIR)) return send(400, { error: 'Nombre inválido' });
      let stat: fs.Stats;
      try {
        stat = fs.statSync(file);
      } catch {
        return send(404, { error: 'No encontrado' });
      }
      if (!stat.isFile()) return send(404, { error: 'No encontrado' });
      const size = stat.size;
      const headers: Record<string, string | number> = {
        'Content-Type': VIDEO_TYPES[path.extname(name).toLowerCase()],
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=0, must-revalidate',
      };
      let status = 200;
      let start = 0;
      let end = size - 1;
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const parsed = parseRange(String(rangeHeader), size);
        if (parsed === 'invalid') {
          res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
          return res.end();
        }
        if (parsed) {
          status = 206;
          start = parsed.start;
          end = parsed.end;
        }
      }
      const length = size <= 0 ? 0 : end - start + 1;
      headers['Content-Length'] = length;
      if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      res.writeHead(status, headers);
      if (req.method === 'HEAD' || length === 0) return res.end();
      const stream = fs.createReadStream(file, { start, end });
      stream.on('error', () => {
        try {
          res.destroy();
        } catch {}
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
    if (req.method === 'POST' && pathname === '/resolve') {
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
