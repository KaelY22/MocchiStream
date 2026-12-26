import { cacheGet, cachePutJson } from '../lib/cache';
import type { Env } from '../env';
import { fetchSafe, USER_AGENT } from '../lib/security';
import { SITE_ALLOWED_HOSTS } from './hosts';
import { getSetCookies } from './util';

const MIRA_BASE = 'https://miraculous.to';
const LIST_KEY = 'miraculous/list/v2';
const MASTER_KEY = (s: number, e: number) => `miraculous/master/v2/${s}x${e}`;
const DOWN_KEY = (s: number, e: number) => `miraculous/down/v2/${s}x${e}`;

export interface MiraEpisodeLink {
  url: string;
  season: number;
  episode: number;
}

interface MiraMaster {
  body: string;
  base: string;
}

export function miraculousEpisodeLinks(html: string): MiraEpisodeLink[] {
  const links: MiraEpisodeLink[] = [];
  const re = /href="(\/la\/temporada-(\d+)\/episodio-(\d+)-[^"]+\.html)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    links.push({ url: MIRA_BASE + m[1], season: parseInt(m[2], 10), episode: parseInt(m[3], 10) });
  }
  return links;
}

export function miraculousMasterParams(html: string): Record<string, string> | null {
  const m = html.match(/m3u8\.php\?([^"'\s<]+)/);
  if (!m) return null;
  const q = m[1]
    .replace(/&amp;/g, '&')
    .replace(/&#0*38;/g, '&')
    .replace(/\\u0026/g, '&')
    .replace(/&quot;/g, '');
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(q)) params[k] = v;
  if (!params.ep || !params.token || !params.tab_id) return null;
  return params;
}

export async function miraculousList(env: Env, bypass = false): Promise<MiraEpisodeLink[] | null> {
  if (!bypass) {
    const hit = await cacheGet(LIST_KEY);
    if (hit) {
      try {
        const cached = (await hit.json()) as { links?: MiraEpisodeLink[] };
        if (cached && Array.isArray(cached.links)) return cached.links;
      } catch {}
    }
  }
  let html: string;
  try {
    const res = await fetchSafe(MIRA_BASE + '/la/episodes', {
      allowed: SITE_ALLOWED_HOSTS,
      timeout: 10000,
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'es-MX,es;q=0.9' },
    });
    if (!res.ok) return null;
    html = await res.text();
  } catch {
    return null;
  }
  const links = miraculousEpisodeLinks(html);
  if (!links.length) return null;
  if (!bypass) await cachePutJson(LIST_KEY, { links }, 21600, env);
  return links;
}

async function fetchMiraculousMaster(env: Env, season: number, episode: number, bypass: boolean): Promise<MiraMaster | null> {
  if (!bypass) {
    const hit = await cacheGet(MASTER_KEY(season, episode));
    if (hit) {
      try {
        const cached = (await hit.json()) as Partial<MiraMaster>;
        if (cached && cached.body && cached.base) return { body: cached.body, base: cached.base };
      } catch {}
    }
    const downHit = await cacheGet(DOWN_KEY(season, episode));
    if (downHit) return null;
  }
  const links = await miraculousList(env, bypass);
  if (!links) return null;
  const ep = links.find((l) => l.season === season && l.episode === episode);
  if (!ep) return null;
  const markDown = async () => {
    if (!bypass) await cachePutJson(DOWN_KEY(season, episode), { down: true }, 600, env);
  };
  let pageRes: Response;
  let pageHtml: string;
  try {
    pageRes = await fetchSafe(ep.url, {
      allowed: SITE_ALLOWED_HOSTS,
      timeout: 10000,
      headers: {
        'User-Agent': USER_AGENT,
        Referer: MIRA_BASE + '/la/episodes',
        'Accept-Language': 'es-MX,es;q=0.9',
      },
    });
    if (!pageRes.ok) {
      await markDown();
      return null;
    }
    pageHtml = await pageRes.text();
  } catch {
    await markDown();
    return null;
  }
  const params = miraculousMasterParams(pageHtml);
  if (!params) {
    await markDown();
    return null;
  }
  const cookies = getSetCookies(pageRes.headers);
  const sess = cookies.find((c) => /^PHPSESSID=/i.test(c)) || cookies[0] || '';
  const cookie = sess.split(';')[0];
  if (!cookie) {
    await markDown();
    return null;
  }
  const qs = new URLSearchParams(params).toString();
  let masterBody: string;
  let masterBase: string;
  try {
    const masterRes = await fetchSafe(MIRA_BASE + '/secret/m3u8.php?' + qs, {
      allowed: SITE_ALLOWED_HOSTS,
      timeout: 10000,
      headers: {
        'User-Agent': USER_AGENT,
        Cookie: cookie,
        Referer: ep.url,
        Accept: '*/*',
      },
    });
    if (!masterRes.ok) {
      await markDown();
      return null;
    }
    masterBody = await masterRes.text();
    masterBase = masterRes.url || ep.url;
  } catch {
    await markDown();
    return null;
  }
  if (masterBody.includes('WAF DEFENCE') || !masterBody.trimStart().startsWith('#EXTM3U')) {
    await markDown();
    return null;
  }
  const result: MiraMaster = { body: masterBody, base: masterBase };
  if (!bypass) await cachePutJson(MASTER_KEY(season, episode), result, 7200, env);
  return result;
}

export function absolutizeMiraculousMaster(body: string, base: string): string {
  return body
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        return t.replace(/URI="([^"]+)"/g, (_, u: string) => {
          if (/^https?:/i.test(u)) return `URI="${u}"`;
          try {
            return `URI="${new URL(u, base).href}"`;
          } catch {
            return `URI="${u}"`;
          }
        });
      }
      try {
        return new URL(t, base).href;
      } catch {
        return line;
      }
    })
    .join('\n');
}

export async function fetchMiraculousManifest(
  env: Env,
  season: number,
  episode: number,
  bypass = false,
): Promise<string | null> {
  const master = await fetchMiraculousMaster(env, season, episode, bypass);
  if (!master) return null;
  return absolutizeMiraculousMaster(master.body, master.base)
    .replace(/CODECS="[^"]*",?/gi, '')
    .replace(/,\s*,/g, ',')
    .replace(/,[ \t]*(\r?\n)/g, '$1');
}

export async function miraculousAvailable(
  env: Env,
  season: number,
  episode: number,
  bypass = false,
): Promise<boolean> {
  const links = await miraculousList(env, bypass);
  if (!links || !links.some((l) => l.season === season && l.episode === episode)) return false;
  if (!bypass) {
    const downHit = await cacheGet(DOWN_KEY(season, episode));
    if (downHit) return false;
  }
  return true;
}
