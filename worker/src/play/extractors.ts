import { extractPaulinito } from "./extractors/paulinito";
import { assertSafeUrl } from '../lib/security';
import { STREAM_ALLOWED_HOSTS } from './hosts';
import {
  b64UrlDecode,
  fetchFollowPage,
  sha256Bytes,
  sha256Hex,
  unpackPacker,
  type StreamResult,
} from './util';

const FETCH_TIMEOUT = 12000;

function urlType(u: string): 'hls' | 'mp4' {
  return /\.m3u8(?:[?#]|$)/i.test(u) ? 'hls' : 'mp4';
}

export async function extractStreamTape(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const m = text.match(/getElementById\(['"]botlink['"]\)\.innerHTML\s*=\s*'([^']+)'/);
  if (!m) return null;
  const final = 'https:' + m[1] + '&stream=1';
  return { type: urlType(final), url: final, referer: url };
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

export async function extractMp4upload(url: string): Promise<StreamResult | null> {
  const { text } = await fetchFollowPage(url, { allowed: STREAM_ALLOWED_HOSTS, timeout: FETCH_TIMEOUT });
  const unpacked = unpackPacker(text);
  for (const body of [unpacked, text]) {
    const m = body.match(/<video[^>]+src=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
    if (m && assertSafeUrl(m[1], STREAM_ALLOWED_HOSTS)) return { type: 'mp4', url: m[1], referer: url };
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
  { re: /(?:streamtape\.(?:com|net|xyz)|watchadsontape\.com|shavetape\.cash)/i, fn: extractStreamTape },
  { re: /vidhide\w*\.\w+|morencius\.com/i, fn: extractVidhide },
  { re: /mixdrop\w*\.\w+|miixdrop\.top|mixdroop\.net|mxdrop\.(?:to|top)|mdy48tn97\.com/i, fn: extractMixdrop },
  { re: /mp4upload\.com/i, fn: extractMp4upload },
  { re: /yourupload\.com/i, fn: extractYourUpload },
  { re: /paulinito\.com|9bg\.net/i, fn: extractPaulinito },
];
