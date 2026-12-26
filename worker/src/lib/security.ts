export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface FetchSafeOptions {
  allowed?: string[] | null;
  timeout?: number;
  headers?: Record<string, string>;
  redirects?: number;
  method?: string;
  body?: BodyInit;
}

function isBlockedIpv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function hostAllowed(host: string, suffixes: string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return suffixes.some((s) => {
    const suffix = s.toLowerCase().replace(/\.$/, '');
    if (suffix.includes('*')) {
      const re = new RegExp('^(?:[a-z0-9-]+\\.)*' + suffix.replace(/\./g, '\\.').replace(/\*/g, '[a-z0-9-]+') + '$');
      return re.test(h);
    }
    return h === suffix || h.endsWith('.' + suffix);
  });
}

export function assertSafeUrl(rawUrl: string, allowed?: string[] | null): URL | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return null;
  if (host.startsWith('[') || host.includes(':')) return null;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa')
  ) {
    return null;
  }
  if (/^[0-9.]+$/.test(host)) {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || isBlockedIpv4(host)) return null;
  }
  if (allowed && !hostAllowed(host, allowed)) return null;
  return u;
}

export async function fetchSafe(url: string, opts: FetchSafeOptions = {}): Promise<Response> {
  const { allowed = null, timeout = 10000, headers = {}, redirects = 3, method = 'GET', body } = opts;
  let current = url;
  for (let i = 0; i <= redirects; i++) {
    if (!assertSafeUrl(current, allowed)) throw new Error('URL no permitida');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(current, { method, body, headers, signal: controller.signal, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return res;
        current = new URL(loc, current).href;
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Demasiados redirects');
}

export async function fetchHTML(url: string, opts: FetchSafeOptions = {}): Promise<{ res: Response; html: string }> {
  const firstHost = new URL(url).hostname;
  const res = await fetchSafe(url, {
    timeout: 8000,
    ...opts,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8',
      ...opts.headers,
    },
    allowed: opts.allowed ?? [firstHost],
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { res, html: await res.text() };
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export function firstSuccess<T>(promises: Promise<T | null>[]): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    let pending = promises.length;
    if (!pending) return resolve(null);
    for (const p of promises) {
      p.then((r) => {
        if (done) return;
        if (r) {
          done = true;
          resolve(r);
        } else if (--pending === 0) resolve(null);
      }).catch(() => {
        if (done) return;
        if (--pending === 0) resolve(null);
      });
    }
  });
}

export function normTitle(t: string): string {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[:;,.!?()\-_]/g, ' ')
    .replace(/\s*\((?:19|20)\d{2}\)\s*/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodeEntities(str: string): string {
  return String(str)
    .replace(/&#0*38;|&amp;/g, '&')
    .replace(/&#0*39;|&apos;|&#x27;/g, "'")
    .replace(/&#0*34;|&quot;/g, '"')
    .replace(/&#0*8217;/g, "'")
    .replace(/&#0*8211;/g, '-')
    .replace(/&#0*8212;/g, '-')
    .replace(/&#0*8230;/g, '...')
    .replace(/&#0*160;|&nbsp;/g, ' ');
}
