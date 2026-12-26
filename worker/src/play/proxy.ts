import { assertSafeUrl, fetchSafe, USER_AGENT } from '../lib/security';
import { SITE_ALLOWED_HOSTS, STREAM_ALLOWED_HOSTS } from './hosts';
import { wait } from './util';

function corsHeaders(extra?: Record<string, string>): Headers {
  const h = new Headers();
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Cache-Control', 'no-store');
  if (extra) {
    for (const [k, v] of Object.entries(extra)) h.set(k, v);
  }
  return h;
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
  });
}

async function readTextCapped(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const chunk of chunks) {
    out.set(chunk, off);
    off += chunk.length;
  }
  return new TextDecoder().decode(out);
}

function resolveUri(uri: string, base: string): string {
  if (/^https?:/i.test(uri)) return uri;
  try {
    return new URL(uri, base).href;
  } catch {
    return uri;
  }
}

export function absolutizeHls(text: string, baseUrl: string): string {
  return text
    .split('\n')
    .map((raw) => {
      const t = raw.trim();
      if (!t) return raw;
      if (t.startsWith('#')) {
        return raw.replace(/URI="([^"]*)"/g, (_, u: string) => `URI="${resolveUri(u, baseUrl)}"`);
      }
      return resolveUri(t, baseUrl);
    })
    .join('\n');
}

function normalizeStatus(status: number): number {
  if (status === 403) return 403;
  if (status === 404) return 404;
  if (status === 429) return 429;
  if (status >= 500) return 502;
  if (status >= 400) return status;
  return 502;
}

async function fetchM3U8WithRetry(targetUrl: string, ref: string): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: '*/*' };
  if (ref) headers.Referer = ref;
  let lastStatus = 502;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetchSafe(targetUrl, { allowed: STREAM_ALLOWED_HOSTS, timeout: 8000, headers });
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Error de red';
      lastStatus = 502;
      if (attempt < 1) await wait(400);
      continue;
    }
    if (!res.ok) {
      lastStatus = normalizeStatus(res.status);
      lastError = `Upstream ${res.status}`;
      try {
        await res.body?.cancel();
      } catch {}
      if (attempt < 1) await wait(400);
      continue;
    }
    const text = await readTextCapped(res, 2097152);
    if (text === null || !text.trimStart().startsWith('#EXTM3U')) {
      lastStatus = 502;
      lastError = 'Upstream no devolvió un manifiesto válido';
      if (attempt < 1) await wait(400);
      continue;
    }
    const base = res.url || targetUrl;
    const body = absolutizeHls(text, base);
    const out = corsHeaders({ 'Content-Type': 'application/vnd.apple.mpegurl' });
    return new Response(body, { status: 200, headers: out });
  }
  return jsonError(lastError || 'Upstream no devolvió un manifiesto válido', lastStatus);
}

export async function handleProxy(targetUrl: string, refRaw: string, rangeHeader: string): Promise<Response> {
  if (!assertSafeUrl(targetUrl, STREAM_ALLOWED_HOSTS)) {
    return jsonError('URL no permitida', 403);
  }
  let ref = '';
  if (refRaw) {
    if (assertSafeUrl(refRaw, [...STREAM_ALLOWED_HOSTS, ...SITE_ALLOWED_HOSTS])) ref = refRaw;
  }
  const pathname = (() => {
    try {
      return new URL(targetUrl).pathname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (pathname.endsWith('.m3u8') || pathname.endsWith('.m3u')) {
    return fetchM3U8WithRetry(targetUrl, ref);
  }
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: '*/*' };
  if (ref) headers.Referer = ref;
  if (rangeHeader) headers.Range = rangeHeader;
  let lastStatus = 502;
  let lastError = 'Error upstream';
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetchSafe(targetUrl, { allowed: STREAM_ALLOWED_HOSTS, timeout: 8000, headers });
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Error de red';
      lastStatus = 502;
      if (attempt < 1) {
        await wait(400 * (attempt + 1));
        continue;
      }
      return jsonError(lastError, 502);
    }
    if ((res.status === 403 || res.status === 429 || res.status >= 500) && attempt < 1) {
      try {
        await res.body?.cancel();
      } catch {}
      await wait(400 * (attempt + 1));
      continue;
    }
    if (!res.ok) {
      const st = normalizeStatus(res.status);
      try {
        await res.body?.cancel();
      } catch {}
      return jsonError(`Upstream ${res.status}`, st);
    }
    const ct = (res.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/xhtml')) {
      try {
        await res.body?.cancel();
      } catch {}
      return jsonError('Upstream devolvió HTML en lugar de medio', 502);
    }
    if (ct.includes('mpegurl') || ct.includes('m3u8')) {
      const text = await readTextCapped(res, 2097152);
      if (text !== null && text.trimStart().startsWith('#EXTM3U')) {
        const base = res.url || targetUrl;
        return new Response(absolutizeHls(text, base), {
          status: 200,
          headers: corsHeaders({ 'Content-Type': 'application/vnd.apple.mpegurl' }),
        });
      }
      return jsonError('Upstream no devolvió un manifiesto válido', 502);
    }
    const outHeaders = corsHeaders();
    for (const h of ['Content-Type', 'Content-Range', 'Accept-Ranges', 'Content-Length']) {
      const v = res.headers.get(h);
      if (v) outHeaders.set(h, v);
    }
    return new Response(res.body, { status: res.status, headers: outHeaders });
  }
  return jsonError(lastError, lastStatus);
}
