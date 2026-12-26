import { assertSafeUrl, fetchSafe, USER_AGENT } from '../lib/security';
import { STREAM_ALLOWED_HOSTS } from './hosts';
import {
  b64UrlDecode,
  fetchFollowPage,
  findStreamUrl,
  getSetCookies,
  sha256Bytes,
  sha256Hex,
  unpackPacker,
  type StreamResult,
} from './util';

const FETCH_TIMEOUT = 12000;

function cookieHeader(headers: Headers): string {
  return getSetCookies(headers)
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
}

function urlType(u: string): 'hls' | 'mp4' {
  return /\.m3u8(?:[?#]|$)/i.test(u) ? 'hls' : 'mp4';
}

export async function extractDoodstream(url: string): Promise<StreamResult | null> {
  const embedUrl = url.replace('/d/', '/e/');
  const page = await fetchFollowPage(embedUrl, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const host = new URL(page.url).origin;
  const md5Match = page.text.match(/\/pass_md5\/([0-9a-zA-Z]+)/);
  if (!md5Match) return null;
  const md5Url = host + '/pass_md5/' + md5Match[1];
  const reqHeaders: Record<string, string> = { 'User-Agent': USER_AGENT, Referer: page.url };
  const cookie = cookieHeader(page.headers);
  if (cookie) reqHeaders.Cookie = cookie;
  const res = await fetchSafe(md5Url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT, headers: reqHeaders });
  if (!res.ok) return null;
  const videoUrl = (await res.text()).trim();
  if (!videoUrl.startsWith('http')) return null;
  if (!assertSafeUrl(videoUrl, STREAM_ALLOWED_HOSTS)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let random = '';
  for (let i = 0; i < 10; i++) random += alphabet[Math.floor(Math.random() * alphabet.length)];
  return { type: 'mp4', url: `${videoUrl}${random}?token=${md5Match[1]}`, referer: page.url };
}

export async function extractByse(url: string): Promise<StreamResult | null> {
  const base = new URL(url).origin;
  const code = new URL(url).pathname.replace(/\/+$/, '').split('/').pop();
  if (!code) return null;
  const detailsRes = await fetchSafe(`${base}/api/videos/${code}/embed/details`, {
    allowed: STREAM_ALLOWED_HOSTS,
    timeout: FETCH_TIMEOUT,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', Referer: url },
  });
  if (!detailsRes.ok) return null;
  const details = (await detailsRes.json()) as { embed_frame_url?: string };
  const embedFrameUrl = details.embed_frame_url;
  if (!embedFrameUrl || !assertSafeUrl(embedFrameUrl, STREAM_ALLOWED_HOSTS)) return null;
  const embedBase = new URL(embedFrameUrl).origin;
  const ecode = new URL(embedFrameUrl).pathname.replace(/\/+$/, '').split('/').pop();
  const playbackRes = await fetchSafe(`${embedBase}/api/videos/${ecode}/embed/playback`, {
    allowed: STREAM_ALLOWED_HOSTS,
    timeout: FETCH_TIMEOUT,
    headers: {
      'User-Agent': USER_AGENT,
      accept: '*/*',
      'accept-language': 'en-US,en;q=0.5',
      referer: embedFrameUrl,
      'x-embed-parent': url,
    },
  });
  if (!playbackRes.ok) return null;
  const playbackBody = (await playbackRes.json()) as { playback?: { key_parts?: string[]; iv?: string; payload?: string } };
  const playback = playbackBody.playback;
  if (!playback || !playback.key_parts || playback.key_parts.length < 2 || !playback.iv || !playback.payload) return null;
  const keyBytes = new Uint8Array([...b64UrlDecode(playback.key_parts[0]), ...b64UrlDecode(playback.key_parts[1])]);
  const iv = b64UrlDecode(playback.iv);
  const payload = b64UrlDecode(playback.payload);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, payload);
  let jsonStr = new TextDecoder().decode(decrypted);
  if (jsonStr.startsWith('\uFEFF')) jsonStr = jsonStr.slice(1);
  const root = JSON.parse(jsonStr) as { sources?: { url?: string }[] };
  const streamUrl = root.sources?.[0]?.url;
  if (!streamUrl) return null;
  return { type: urlType(streamUrl), url: streamUrl, referer: base };
}

export async function extractStreamTape(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const m = text.match(/getElementById\(['"]botlink['"]\)\.innerHTML\s*=\s*'([^']+)'/);
  if (!m) return null;
  const final = 'https:' + m[1] + '&stream=1';
  return { type: urlType(final), url: final, referer: url };
}

export async function extractStreamWish(url: string): Promise<StreamResult | null> {
  let target = url;
  const m = url.match(/\/([fe])\/([^/]+)/);
  if (m) target = new URL(m[2], new URL(url).origin).href;
  const { text } = await fetchFollowPage(target, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const unpacked = unpackPacker(text);
  const found = findStreamUrl(unpacked) || findStreamUrl(text);
  if (found) return { ...found, referer: new URL(target).origin };
  return null;
}

export async function extractFilemoon(url: string): Promise<StreamResult | null> {
  const codeMatch = url.match(/\/[ed]\/([^/\s]+)\/?$/i);
  if (!codeMatch) return null;
  const origin = new URL(url).origin;
  const res = await fetchSafe(`${origin}/api/videos/${codeMatch[1]}`, {
    allowed: STREAM_ALLOWED_HOSTS,
    timeout: FETCH_TIMEOUT,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', Referer: url },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    error?: unknown;
    playback?: { key_parts?: string[]; iv?: string; payload?: string };
  };
  if (!data || data.error !== undefined || !data.playback) return null;
  const playback = data.playback;
  if (!playback.key_parts || playback.key_parts.length !== 2 || !playback.payload || !playback.iv) return null;
  const keyBytes = new Uint8Array([...b64UrlDecode(playback.key_parts[0]), ...b64UrlDecode(playback.key_parts[1])]);
  if (keyBytes.length !== 32) return null;
  const iv = b64UrlDecode(playback.iv);
  const payload = b64UrlDecode(playback.payload);
  let decrypted: ArrayBuffer;
  try {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
    decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, payload);
  } catch {
    return null;
  }
  let jsonStr = new TextDecoder().decode(decrypted);
  if (jsonStr.startsWith('\uFEFF')) jsonStr = jsonStr.slice(1);
  const root = JSON.parse(jsonStr) as { sources?: { mime_type?: string; url?: string }[] };
  const hls = (root.sources || []).find((s) => s.mime_type === 'application/vnd.apple.mpegurl');
  if (!hls || !hls.url) return null;
  return { type: 'hls', url: hls.url, referer: url };
}

export async function extractVidhide(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const unpacked = unpackPacker(text);
  const sources: { url: string; priority: number }[] = [];
  for (const m of unpacked.matchAll(/["'](hls4|hls3|hls2)["']\s*:\s*["']([^"']+)["']/g)) {
    const u = new URL(m[2], url).href;
    if (u.includes('.m3u8')) sources.push({ url: u, priority: parseInt(m[1].slice(-1), 10) });
  }
  if (!sources.length) return null;
  sources.sort((a, b) => b.priority - a.priority);
  return { type: 'hls', url: sources[0].url, referer: url };
}

export async function extractMixdrop(url: string): Promise<StreamResult | null> {
  let target = url;
  if (target.includes('club')) target = target.replace('club', 'ps').split('/2')[0];
  const { text } = await fetchFollowPage(target, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const unpacked = unpackPacker(text);
  const m3u8 = unpacked.match(/https:\/\/[^"']+?\.m3u8[^"']*/i);
  if (m3u8) return { type: 'hls', url: m3u8[0], referer: target };
  const wurl = unpacked.match(/MDCore\.wurl\s*=\s*["']([^"']+)["']/);
  if (wurl) {
    let u = wurl[1];
    if (u.startsWith('//')) u = 'https:' + u;
    if (!/^https?:/.test(u)) u = new URL(u, target).href;
    return { type: urlType(u), url: u, referer: target };
  }
  return null;
}

export async function extractVoe(url: string): Promise<StreamResult | null> {
  const page = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const redirect = page.text.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
  let target = page.url;
  let finalHtml = page.text;
  if (redirect) {
    target = redirect[1];
    if (!assertSafeUrl(target, STREAM_ALLOWED_HOSTS)) return null;
    try {
      const inner = await fetchFollowPage(target, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
      finalHtml = inner.text;
      target = inner.url;
    } catch {
      return null;
    }
  }
  if (/altcha-widget|Confirm you're human/i.test(finalHtml)) return null;
  const patterns = [
    /sources?\s*:\s*\[\s*\{[^}]*src\s*:\s*["']([^"']+)["']/i,
    /"file"\s*:\s*"([^"]+)"/i,
    /(https?:\/\/[^\s"'<>]+\.(?:mp4|m3u8)[^\s"'<>]*)/i,
  ];
  for (const p of patterns) {
    const m = finalHtml.match(p);
    if (!m || !m[1]) continue;
    const u = m[1]
      .replace(/\\u0026/g, '&')
      .replace(/\\\//g, '/')
      .replace(/&amp;/g, '&')
      .trim();
    if (/\.(?:mp4|m3u8)/i.test(u)) return { type: urlType(u), url: u, referer: target };
  }
  return null;
}

export async function extractHqq(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const patterns = [
    /sources?\s*:\s*\[\s*\{[^}]*file\s*:\s*["'](https?:\/\/[^"']+)["']/i,
    /file\s*:\s*["']([^"']+\.mp4[^"']*)["']/i,
    /video(?:\d+)?\s*=\s*["']([^"']+\.mp4[^"']+)["']/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m && m[1]) return { type: urlType(m[1]), url: m[1], referer: url };
  }
  return null;
}

export async function extractMp4upload(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const unpacked = unpackPacker(text);
  for (const body of [unpacked, text]) {
    const m = body.match(/<script(?:.|\n)+?src:\s*["']([^"']+?\.mp4[^"']*)["']/);
    if (m && assertSafeUrl(m[1], STREAM_ALLOWED_HOSTS)) {
      const host = new URL(m[1]).hostname.toLowerCase();
      if (host === 'mp4upload.com' || host.endsWith('.mp4upload.com')) continue;
      return { type: 'mp4', url: m[1], referer: url };
    }
    const found = findStreamUrl(body);
    if (found && found.type === 'mp4') return { ...found, referer: url };
  }
  return null;
}

export async function extractYourUpload(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const meta = text.match(/property\s*=\s*"og:video"[\s\S]*?content\s*=\s*"(\S+)"/i);
  if (!meta || meta[1] === '/embed/novideo.mp4') return null;
  return { type: 'mp4', url: meta[1], referer: 'https://yourupload.com' };
}

async function decryptAesCbc(encryptedBase64: string, aesKey: Uint8Array): Promise<string | null> {
  const raw = b64UrlDecode(encryptedBase64);
  if (raw.length <= 16) return null;
  const iv = raw.slice(0, 16);
  const ciphertext = raw.slice(16);
  const key = await crypto.subtle.importKey('raw', aesKey.slice(0, 32), { name: 'AES-CBC' }, false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, ciphertext);
  return new TextDecoder().decode(decrypted);
}

interface Embed69Entry {
  video_language?: string;
  sortedEmbeds?: { link?: string; servername?: string; type?: string }[];
  downloadEmbeds?: { link?: string }[];
}

async function collectDecrypted(entries: Embed69Entry[], key: Uint8Array): Promise<string[]> {
  const out: string[] = [];
  const ordered = entries.slice().sort((a, b) => {
    const rank = (l?: string) => (l === 'LAT' ? 0 : l === 'ESP' ? 1 : 2);
    return rank(a.video_language) - rank(b.video_language);
  });
  for (const file of ordered) {
    for (const list of [file.sortedEmbeds, file.downloadEmbeds]) {
      if (!Array.isArray(list)) continue;
      for (const embed of list) {
        if (!embed || !embed.link) continue;
        try {
          const decrypted = await decryptAesCbc(embed.link, key);
          if (!decrypted) continue;
          const clean = decrypted.replace(/`/g, '').trim();
          if (/^https?:\/\//.test(clean) && !out.includes(clean)) out.push(clean);
        } catch {}
      }
    }
  }
  return out;
}

export async function decryptEmbed69Links(url: string): Promise<string[]> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const data = text.match(/let\s+dataLink\s*=\s*(\[[\s\S]*?\]);/);
  if (!data) return [];
  let dataLink: Embed69Entry[];
  try {
    dataLink = JSON.parse(data[1]) as Embed69Entry[];
  } catch {
    return [];
  }
  const newChallenge = text.match(/LINK_CHALLENGE\s*=\s*['"]([^'"]+)['"]/);
  const newSalt = text.match(/LINK_SALT\s*=\s*['"]([^'"]+)['"]/);
  if (newChallenge && newSalt) {
    const key = await sha256Bytes(newChallenge[1] + newSalt[1]);
    return collectDecrypted(dataLink, key);
  }
  const challenge = text.match(/const\s+POW_CHALLENGE\s*=\s*['"]([^'"]+)['"]/);
  const difficulty = text.match(/const\s+POW_DIFFICULTY\s*=\s*(\d+)/);
  const salt = text.match(/const\s+POW_SALT\s*=\s*['"]([^'"]+)['"]/);
  if (!challenge || !difficulty || !salt) return [];
  const target = '0'.repeat(parseInt(difficulty[1], 10));
  let aesKey: Uint8Array | null = null;
  for (let nonce = 0; nonce < 10000; nonce++) {
    const hash = await sha256Hex(challenge[1] + nonce);
    if (hash.startsWith(target)) {
      aesKey = await sha256Bytes(challenge[1] + nonce + salt[1]);
      break;
    }
  }
  if (!aesKey) return [];
  return collectDecrypted(dataLink, aesKey);
}

export const STREAM_HOSTS: { re: RegExp; fn: (url: string) => Promise<StreamResult | null> }[] = [
  {
    re: /(?:doodstream\.com|dooood\.com|doods\.pro|dood\.(?:la|to|so|ws|yt|li|wf|cx|sh|pm|watch|video)|d0000d\.com|d000d\.com|ds2play\.com|ds2video\.com|myvidplay\.com|playmogo\.com)/i,
    fn: extractDoodstream,
  },
  { re: /byse\w*\.(?:com|sx)/i, fn: extractByse },
  { re: /(?:streamtape\.(?:com|net|xyz)|watchadsontape\.com|shavetape\.cash)/i, fn: extractStreamTape },
  {
    re: /(?:hglink\.to|savefiles\.com|mwish\.pro|dwish\.pro|embedwish\.com|wishembed\.pro|kswplayer\.info|wishfast\.top|streamwish\.site|sfastwish\.com|strwish\w*\.\w+|streamwish\.to|obeywish\.com|asnwish\.com|hlswish\.com)/i,
    fn: extractStreamWish,
  },
  { re: /filemoon\.(?:sx|top|xyz|fun)/i, fn: extractFilemoon },
  { re: /vidhide\w*\.\w+|morencius\.com/i, fn: extractVidhide },
  { re: /mixdrop\w*\.\w+|miixdrop\.top|mixdroop\.net|mxdrop\.(?:to|top)|mdy48tn97\.com/i, fn: extractMixdrop },
  { re: /voe\.sx/i, fn: extractVoe },
  { re: /hqq\.(?:tv|to)/i, fn: extractHqq },
  { re: /mp4upload\.com/i, fn: extractMp4upload },
  { re: /yourupload\.com/i, fn: extractYourUpload },
];
