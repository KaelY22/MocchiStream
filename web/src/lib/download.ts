import streamSaver from 'streamsaver';
import { API_BASE } from './api';
import type { PlayResult } from './types';

function safeFileName(name: string): string {
  return String(name || 'video')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .slice(0, 80) || 'video';
}

function resolveUrl(u: string, base: string): string {
  try {
    return new URL(u, base).href;
  } catch {
    return u;
  }
}

export function proxyUrl(url: string, ref?: string): string {
  const u = new URL(`${API_BASE}/proxy`);
  u.searchParams.set('url', url);
  if (ref) u.searchParams.set('ref', ref);
  return u.href;
}

function pickVariant(master: string, base: string): string {
  if (!/#EXT-X-STREAM-INF/i.test(master)) return base;
  let best: { bw: number; url: string } | null = null;
  const lines = master.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith('#EXT-X-STREAM-INF')) {
      const bw = parseInt((lines[i].match(/BANDWIDTH=(\d+)/) || [])[1] || '0', 10);
      const next = (lines[i + 1] || '').trim();
      if (next && !next.startsWith('#')) {
        const u = resolveUrl(next, base);
        if (!best || bw > best.bw) best = { bw, url: u };
      }
    }
  }
  return best ? best.url : base;
}

function parseSegments(media: string, base: string): string[] {
  if (/#EXT-X-KEY/i.test(media)) throw new Error('El stream está cifrado y no se puede descargar directo.');
  if (/#EXT-X-MAP|#EXT-X-BYTERANGE/i.test(media)) throw new Error('Este formato de stream aún no se puede descargar directo.');
  const segs: string[] = [];
  let expectUri = false;
  for (const raw of media.split('\n')) {
    const t = raw.trim();
    if (expectUri) {
      if (t && !t.startsWith('#')) {
        segs.push(resolveUrl(t, base));
        expectUri = false;
      }
    } else if (t.startsWith('#EXTINF')) {
      expectUri = true;
    }
  }
  return segs;
}

async function streamToWriter(res: Response, writer: WritableStreamDefaultWriter<Uint8Array>): Promise<void> {
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await writer.write(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function downloadStream(
  stream: PlayResult,
  fileName: string,
  onStatus: (msg: string) => void,
): Promise<void> {
  if (!stream.url) throw new Error('Esta fuente no es descargable.');
  if (!streamSaver.writableStreamSupported) throw new Error('Tu navegador no soporta descarga en streaming.');
  const name = safeFileName(fileName);
  streamSaver.mitm = '/saver/mitm.html';

  if (stream.type === 'mp4') {
    onStatus('Iniciando descarga…');
    const fileStream = streamSaver.createWriteStream(`${name}.mp4`);
    const writer = fileStream.getWriter();
    let completed = false;
    try {
      const res = await fetch(stream.direct ? stream.url : proxyUrl(stream.url, stream.referer));
      await streamToWriter(res, writer);
      completed = true;
    } finally {
      try {
        if (completed) await writer.close();
        else await writer.abort();
      } catch {
        /* already closed */
      }
    }
    onStatus('Descarga completada');
    return;
  }

  const isApi = (u: string) => u.startsWith('/api/') || u.startsWith(API_BASE + '/');
  const fetchMaster = (u: string) => (isApi(u) ? fetch(u) : fetch(proxyUrl(u, stream.referer)));
  const masterRes = await fetchMaster(stream.url);
  if (!masterRes.ok) throw new Error(`HTTP ${masterRes.status}`);
  const master = await masterRes.text();
  const variant = pickVariant(master, stream.url);
  const mediaRes = await fetchMaster(variant);
  if (!mediaRes.ok) throw new Error(`HTTP ${mediaRes.status}`);
  const media = await mediaRes.text();
  const segments = parseSegments(media, variant);
  if (!segments.length) throw new Error('El stream no tiene segmentos descargables.');
  onStatus(`Descargando ${segments.length} partes…`);
  const fileStream = streamSaver.createWriteStream(`${name}.ts`);
  const writer = fileStream.getWriter();
  let completed = false;
  try {
    for (let i = 0; i < segments.length; i++) {
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          const segRes = await fetch(proxyUrl(segments[i], stream.referer));
          if (!segRes.ok) throw new Error(`HTTP ${segRes.status}`);
          const bytes = new Uint8Array(await segRes.arrayBuffer());
          await writer.write(bytes);
          ok = true;
        } catch (err) {
          if (attempt === 1) throw err;
          await new Promise((r) => setTimeout(r, 800));
        }
      }
      if ((i + 1) % 10 === 0 || i === segments.length - 1) onStatus(`Descargando ${i + 1}/${segments.length} partes…`);
    }
    completed = true;
  } finally {
    try {
      if (completed) await writer.close();
      else await writer.abort();
    } catch {
      /* already closed */
    }
  }
  onStatus('Descarga completada');
}
