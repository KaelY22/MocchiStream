import { assertSafeUrl, firstSuccess } from '../../worker/src/lib/security';
import { resolveEmbed } from '../../worker/src/play/engine';
import { STREAM_ALLOWED_HOSTS } from '../../worker/src/play/hosts';
import { wait, type StreamResult } from '../../worker/src/play/util';
import { curlFetch } from './fetch-curl';

const MIN_SEGMENT_BYTES_PER_SEC = 50 * 1024;

function pickFirstVariant(master: string): string | null {
  const lines = master.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith('#EXT-X-STREAM-INF')) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith('#')) continue;
      return next;
    }
  }
  return null;
}

function pickFirstSegment(media: string): string | null {
  const lines = media.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith('#EXTINF')) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith('#')) continue;
      return next;
    }
  }
  return null;
}

export async function verifyStreamCurl(result: StreamResult): Promise<boolean> {
  if (!assertSafeUrl(result.url, STREAM_ALLOWED_HOSTS)) return false;
  const headers: Record<string, string> = { Accept: '*/*' };
  if (result.referer) headers.Referer = result.referer;
  try {
    if (result.type === 'mp4') {
      const res = await curlFetch(result.url, {
        headers: { ...headers, Range: 'bytes=0-1023' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.status !== 200 && res.status !== 206) return false;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const chunk = new Uint8Array(await res.arrayBuffer()).slice(0, 1024);
      if (!chunk.length) return false;
      const magic = new TextDecoder('latin1').decode(chunk);
      const videoCt = ct.startsWith('video/') || ct.includes('mp4') || ct.includes('webm');
      const validMagic =
        magic.includes('ftyp') ||
        (chunk[0] === 0x47 && chunk.length > 188) ||
        (chunk[0] === 0x1a && chunk[1] === 0x45 && chunk[2] === 0xdf && chunk[3] === 0xa3);
      return videoCt || validMagic;
    }
    if (result.type !== 'hls') return false;
    const masterRes = await curlFetch(result.url, { headers, signal: AbortSignal.timeout(7000) });
    if (!masterRes.ok) return false;
    const master = await masterRes.text();
    if (!master.trimStart().startsWith('#EXTM3U')) return false;
    let mediaUrl = result.url;
    let media = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const variant = pickFirstVariant(master);
      if (!variant) return false;
      mediaUrl = new URL(variant, result.url).href;
      if (!assertSafeUrl(mediaUrl, STREAM_ALLOWED_HOSTS)) return false;
      const vRes = await curlFetch(mediaUrl, { headers, signal: AbortSignal.timeout(7000) });
      if (!vRes.ok) return false;
      media = await vRes.text();
      if (!media.trimStart().startsWith('#EXTM3U')) return false;
    }
    const seg = pickFirstSegment(media);
    if (!seg) return false;
    const segUrl = new URL(seg, mediaUrl).href;
    if (!assertSafeUrl(segUrl, STREAM_ALLOWED_HOSTS)) return false;
    const t0 = performance.now();
    const segRes = await curlFetch(segUrl, { headers, signal: AbortSignal.timeout(6000) });
    if (!segRes.ok) return false;
    const buf = new Uint8Array(await segRes.arrayBuffer());
    const seconds = Math.max((performance.now() - t0) / 1000, 0.2);
    return buf.length > 0 && buf.length / seconds >= MIN_SEGMENT_BYTES_PER_SEC;
  } catch {
    return false;
  }
}

export async function resolveViaNeon(embeds: string[], deadline: number): Promise<StreamResult | null> {
  const candidates = embeds.filter((u) => assertSafeUrl(u, STREAM_ALLOWED_HOSTS));
  if (!candidates.length) return null;
  const budget = Math.max(2000, Math.min(8000, deadline - Date.now()));
  return firstSuccess(
    candidates.map((u) =>
      Promise.race<StreamResult | null>([
        resolveEmbed(u, Math.min(deadline, Date.now() + budget)).then(async (r) =>
          r && (await verifyStreamCurl(r)) ? r : null,
        ),
        wait(budget).then(() => null),
      ]),
    ),
  );
}
