import { assertSafeUrl, USER_AGENT } from '../lib/security';

export interface StreamResult {
  type: 'hls' | 'mp4';
  url: string;
  referer?: string;
  sourceUrl?: string;
  direct?: boolean;
}

export interface PageResult {
  url: string;
  text: string;
  headers: Headers;
  status: number;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function b64UrlDecode(str: string): Uint8Array {
  const fixed = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (fixed.length % 4)) % 4;
  const raw = atob(fixed + '='.repeat(pad));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Bytes(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export function getSetCookies(headers: Headers): string[] {
  const h = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === 'function') {
    try {
      return h.getSetCookie();
    } catch {}
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

export interface FetchPageOptions {
  allowed?: string[] | null;
  timeout?: number;
  headers?: Record<string, string>;
  maxHops?: number;
}

export async function fetchFollowPage(url: string, opts: FetchPageOptions = {}): Promise<PageResult> {
  const { allowed = null, timeout = 8000, headers = {}, maxHops = 4 } = opts;
  let current = url;
  for (let i = 0; i <= maxHops; i++) {
    if (!assertSafeUrl(current, allowed)) throw new Error('URL no permitida');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          ...headers,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Redirect sin location');
      current = new URL(loc, current).href;
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return { url: current, text, headers: res.headers, status: res.status };
  }
  throw new Error('Demasiados redirects');
}

function tokenFor(n: number, base: number): string {
  const digits = '0123456789abcdefghijklmnopqrstuvwxyz';
  if (n === 0) return '0';
  let s = '';
  let v = n;
  while (v > 0) {
    s = digits[v % base] + s;
    v = Math.floor(v / base);
  }
  return s;
}

function unescapeJs(s: string): string {
  return s
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '')
    .replace(/\\t/g, ' ');
}

export function unpackPacker(input: string): string {
  const idx = input.indexOf('function(p,a,c,k,e,d');
  if (idx === -1) return input;
  const asIdx = input.indexOf("return p}('", idx);
  if (asIdx === -1) return input;
  let j = asIdx + "return p}('".length;
  let payload = '';
  let esc = false;
  while (j < input.length) {
    const ch = input[j];
    if (esc) {
      payload += '\\' + ch;
      esc = false;
      j++;
      continue;
    }
    if (ch === '\\') {
      esc = true;
      j++;
      continue;
    }
    if (ch === "'") break;
    payload += ch;
    j++;
  }
  const rest = input.slice(j + 1);
  const m = rest.match(/^\s*,?\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\'|[^'])*)'\.split\(\s*['"]\|['"]\s*\)/);
  if (!m) return input;
  const base = parseInt(m[1], 10);
  const count = parseInt(m[2], 10);
  const dict = m[3].replace(/\\(.)/g, (_, c: string) => c).split('|');
  let out = unescapeJs(payload);
  for (let i = count - 1; i >= 0; i--) {
    const word = dict[i];
    if (!word) continue;
    const token = tokenFor(i, base);
    out = out.replace(new RegExp('\\b' + token + '\\b', 'g'), () => word);
  }
  return out;
}

export function findStreamUrl(html: string): { type: 'hls' | 'mp4'; url: string } | null {
  const m3u8s: string[] = [];
  const m3u8Re = /(https?:\/\/[^\s"'<>\\]+?\.m3u8(?![a-z0-9_-])(?:[?#][^\s"'<>\\]*)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = m3u8Re.exec(html)) !== null) {
    const u = m[1].replace(/[;,)\]}'"]+$/, '');
    if (
      !u.includes('test-videos') &&
      !u.includes('bigbuckbunny') &&
      !u.includes('/taunt/promo/') &&
      !m3u8s.includes(u)
    )
      m3u8s.push(u);
  }
  if (m3u8s.length) {
    const master = m3u8s.find((u) => /master[^/]*\.m3u8|index\.m3u8|playlist\.m3u8/i.test(u)) || m3u8s[0];
    return { type: 'hls', url: master };
  }
  const vidRe = /(https?:\/\/[^\s"'<>\\]+?\.(?:mp4|webm)(?![a-z0-9_-])(?:[?#][^\s"'<>\\]*)?)/gi;
  while ((m = vidRe.exec(html)) !== null) {
    const u = m[1].replace(/[;,)\]}'"]+$/, '');
    try {
      const host = new URL(u).hostname.toLowerCase();
      if (host === 'mp4upload.com' || host.endsWith('.mp4upload.com')) continue;
    } catch {
      continue;
    }
    if (
      !u.includes('test-videos') &&
      !u.includes('bigbuckbunny') &&
      !u.includes('trailer') &&
      !u.includes('/taunt/promo/')
    ) {
      return { type: 'mp4', url: u };
    }
  }
  return null;
}
