import { assertSafeUrl, decodeEntities, fetchSafe, USER_AGENT } from '../lib/security';
import { decryptEmbed69Links, STREAM_HOSTS } from './extractors';
import { STREAM_ALLOWED_HOSTS } from './hosts';
import { fetchFollowPage, findStreamUrl, unpackPacker, wait, type StreamResult } from './util';

function isEmbed69(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'embed69.org' || h.endsWith('.embed69.org');
  } catch {
    return false;
  }
}

async function readSpeedCheck(segUrl: string, headers: Record<string, string>): Promise<boolean> {
  try {
    const res = await fetchSafe(segUrl, { allowed: STREAM_ALLOWED_HOSTS, timeout: 4500, headers });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const start = Date.now();
    let bytes = 0;
    let lastElapsed = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      lastElapsed = (Date.now() - start) / 1000;
      if (lastElapsed >= 2.5) break;
    }
    try {
      await reader.cancel();
    } catch {}
    const elapsed = Math.max(lastElapsed, 0.1);
    return bytes > 0 && bytes / elapsed >= 50 * 1024;
  } catch {
    return false;
  }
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

async function fetchManifestText(url: string, headers: Record<string, string>, timeout: number): Promise<string | null> {
  try {
    const res = await fetchSafe(url, { allowed: STREAM_ALLOWED_HOSTS, timeout, headers });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.trimStart().startsWith('#EXTM3U')) return null;
    return text;
  } catch {
    return null;
  }
}

export async function verifyStream(result: StreamResult | null): Promise<boolean> {
  if (!result || !result.url) return false;
  if (!assertSafeUrl(result.url, STREAM_ALLOWED_HOSTS)) return false;
  const baseHeaders: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: '*/*' };
  if (result.referer) baseHeaders.Referer = result.referer;
  if (result.type === 'mp4') {
    try {
      const res = await fetchSafe(result.url, {
        allowed: STREAM_ALLOWED_HOSTS,
        timeout: 5000,
        headers: { ...baseHeaders, Range: 'bytes=0-1023' },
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
    } catch {
      return false;
    }
  }
  if (result.type !== 'hls') return false;
  let text = await fetchManifestText(result.url, baseHeaders, 7000);
  if (!text) return false;
  if (/#EXT-X-STREAM-INF/i.test(text)) {
    const variant = pickFirstVariant(text);
    if (!variant) return true;
    const variantUrl = new URL(variant, result.url).href;
    if (!assertSafeUrl(variantUrl, STREAM_ALLOWED_HOSTS)) return false;
    const variantText = await fetchManifestText(variantUrl, baseHeaders, 7000);
    if (!variantText) return false;
    text = variantText;
  }
  const seg = pickFirstSegment(text);
  if (!seg) return true;
  const segUrl = new URL(seg, result.url).href;
  if (!assertSafeUrl(segUrl, STREAM_ALLOWED_HOSTS)) return false;
  return readSpeedCheck(segUrl, baseHeaders);
}

export async function verifyWithVimeosRewrite(result: StreamResult): Promise<StreamResult | null> {
  if (await verifyStream(result)) return result;
  try {
    const u = new URL(result.url);
    if (/^(?:[a-z0-9-]+\.)?vimeos\.(?:net|zip)$/i.test(u.hostname)) {
      for (const host of ['p3.vimeos.zip', 'p2.vimeos.zip']) {
        if (u.hostname === host) continue;
        const alt: StreamResult = { ...result, url: u.href.replace(u.hostname, host) };
        if (await verifyStream(alt)) return alt;
      }
    }
  } catch {}
  return null;
}

export async function tryHostExtractors(targetUrl: string): Promise<StreamResult | null> {
  for (const host of STREAM_HOSTS) {
    if (host.re.test(targetUrl)) {
      try {
        const result = await host.fn(targetUrl);
        if (result && result.url) return result;
      } catch {}
    }
  }
  return null;
}

export async function extractOnce(targetUrl: string, deadline: number): Promise<StreamResult | null> {
  let current = targetUrl;
  for (let hop = 0; hop < 5; hop++) {
    if (Date.now() > deadline) return null;
    if (!assertSafeUrl(current, STREAM_ALLOWED_HOSTS)) return null;
    let page: { url: string; text: string };
    try {
      page = await fetchFollowPage(current, { allowed: STREAM_ALLOWED_HOSTS, timeout: 12000 });
    } catch {
      return null;
    }
    const html = page.text;
    current = page.url;
    const redirectMatch =
      html.match(/(?:window\.)?(?:document\.)?location\.(?:href\s*=|replace\(|assign\()\s*['"]([^'"]+)['"]/i) ||
      html.match(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)["']/i);
    if (redirectMatch) {
      const next = decodeEntities(redirectMatch[1]);
      if (next.startsWith('/')) current = new URL(next, current).href;
      else if (/^https?:/.test(next)) current = next;
      else break;
      continue;
    }
    const iframeMatch = html.match(/<iframe[^>]+src=['"]([^'"]+)['"]/i);
    if (iframeMatch) {
      const next = decodeEntities(iframeMatch[1]);
      if (/^https?:/.test(next) && assertSafeUrl(next, STREAM_ALLOWED_HOSTS)) {
        current = next;
        continue;
      }
    }
    const unpacked = unpackPacker(html);
    const found = findStreamUrl(unpacked) || findStreamUrl(html);
    if (found) return { ...found, referer: current };
    break;
  }
  return null;
}

async function resolveEmbed69(url: string, deadline: number, depth: number): Promise<StreamResult | null> {
  let links: string[] = [];
  try {
    links = await decryptEmbed69Links(url);
  } catch {
    return null;
  }
  for (const link of links.slice(0, 6)) {
    if (Date.now() > deadline) break;
    const r = await resolveEmbed(link, deadline, depth + 1);
    if (r) return { ...r, sourceUrl: url };
  }
  if (depth === 0) {
    try {
      const page = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: 8000 });
      const iframe = page.text.match(/<iframe[^>]+src=["']([^"']+)["']/i);
      if (iframe) {
        const inner = new URL(decodeEntities(iframe[1]), page.url).href;
        if (inner !== url && assertSafeUrl(inner, STREAM_ALLOWED_HOSTS)) {
          return await resolveEmbed(inner, deadline, depth + 1);
        }
      }
    } catch {}
  }
  return null;
}

export async function resolveEmbed(embedUrl: string, deadline: number, depth = 0): Promise<StreamResult | null> {
  if (Date.now() > deadline) return null;
  if (!assertSafeUrl(embedUrl, STREAM_ALLOWED_HOSTS)) return null;
  if (isEmbed69(embedUrl) && depth < 2) {
    return resolveEmbed69(embedUrl, deadline, depth);
  }
  const hostResult = await tryHostExtractors(embedUrl);
  if (hostResult) {
    const verified = await verifyWithVimeosRewrite(hostResult);
    if (verified) return { ...verified, sourceUrl: embedUrl };
  }
  if (Date.now() > deadline) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (Date.now() > deadline) return null;
    if (attempt > 0) await wait(500);
    let result: StreamResult | null = null;
    try {
      result = await extractOnce(embedUrl, deadline);
    } catch {}
    if (result) {
      const verified = await verifyWithVimeosRewrite(result);
      if (verified) return { ...verified, sourceUrl: embedUrl };
    }
  }
  return null;
}

export async function resolveStreamTarget(targetUrl: string, deadline: number): Promise<StreamResult | null> {
  if (!assertSafeUrl(targetUrl, STREAM_ALLOWED_HOSTS)) return null;
  if (isEmbed69(targetUrl)) {
    return resolveEmbed69(targetUrl, deadline, 0);
  }
  const hostResult = await tryHostExtractors(targetUrl);
  if (hostResult) {
    const verified = await verifyWithVimeosRewrite(hostResult);
    if (verified) return verified;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    if (Date.now() > deadline) break;
    let result: StreamResult | null = null;
    try {
      result = await extractOnce(targetUrl, deadline);
    } catch {}
    if (result) {
      const verified = await verifyWithVimeosRewrite(result);
      if (verified) return verified;
    }
    if (attempt < 3 && Date.now() < deadline) await wait(500);
  }
  return null;
}
