import { assertSafeUrl, decodeEntities, fetchSafe, normTitle } from '../lib/security';
import { SITE_ALLOWED_HOSTS } from './hosts';
import { fetchFollowPage } from './util';

export interface SiteItem {
  title: string;
  url: string;
  type: 'movie' | 'tv';
  year: number | null;
}

export interface EpisodeLink {
  url: string;
  season: number;
  episode: number;
}

export interface Site {
  name: string;
  domains: string[];
  searchPath: (q: string) => string;
  parse: (html: string) => SiteItem[];
  embeds: (html: string, pageUrl: string) => string[] | Promise<string[]>;
  episodeLinks?: (html: string, baseUrl: string) => EpisodeLink[];
  flatSeasons?: boolean;
  buildEpisodeUrl?: (base: string, season: number, episode: number) => string | null;
  hasEpisodes?: boolean;
  episodeEmbeds?: (match: SiteItem, season: number, episode: number) => Promise<string[]>;
}

function resolveUrl(raw: string, base: string): string | null {
  const v = decodeEntities(raw).trim();
  if (!v) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

export function extractPelispediaItems(html: string): SiteItem[] {
  const items: SiteItem[] = [];
  const re = /<article[^>]*class="post dfx fcl[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const block = m[1];
    const link = block.match(/<a[^>]*href="([^"]*)"[^>]*class="[^"]*lnk-blk[^"]*"/i);
    if (!link) continue;
    const titleMatch = block.match(/<h2[^>]*class="entry-title"[^>]*>([\s\S]*?)<\/h2>/i);
    if (!titleMatch) continue;
    const title = decodeEntities(titleMatch[1].replace(/<[^>]*>/g, '')).trim();
    if (!title) continue;
    const yearMatch = block.match(/<span class="year">(\d{4})<\/span>/);
    const type: 'movie' | 'tv' = /\/anime\//.test(link[1]) ? 'tv' : /\/pelicula\//.test(link[1]) ? 'movie' : 'tv';
    items.push({ title, url: link[1], type, year: yearMatch ? parseInt(yearMatch[1], 10) : null });
  }
  return items;
}

export function pelispediaEmbeds(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  const re = /<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (!/trembed=|trtype=/.test(m[1])) continue;
    const u = resolveUrl(m[1], pageUrl);
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

export function pelispediaEpisodeLinks(html: string, baseUrl: string): EpisodeLink[] {
  const links: EpisodeLink[] = [];
  const re = /href="([^"]*\/capitulo\/[^"]*?temporada-(\d+)-capitulo-(\d+)[^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const u = resolveUrl(m[1], baseUrl);
    if (u) links.push({ url: u, season: parseInt(m[2], 10), episode: parseInt(m[3], 10) });
  }
  return links;
}

export function extractMonoschinosItems(html: string): SiteItem[] {
  const items: SiteItem[] = [];
  const re = /<article>([\s\S]*?)<\/article>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const block = m[1];
    const link = block.match(/<a[^>]*href="([^"]*\/anime\/[^"]*)"[^>]*class="[^"]*card-wrap[^"]*"/i);
    if (!link) continue;
    const titleMatch = block.match(/<h3[^>]*class="card-title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    if (!titleMatch) continue;
    const title = decodeEntities(titleMatch[1].replace(/<[^>]*>/g, '')).trim();
    if (!title) continue;
    items.push({ title, url: link[1], type: 'tv', year: null });
  }
  return items;
}

export function dataPlayerEmbeds(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/data-player="([^"]+)"/gi)) {
    try {
      const fixed = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const decoded = atob(fixed + '='.repeat((4 - (fixed.length % 4)) % 4));
      if (/^https?:/.test(decoded) && !out.includes(decoded)) out.push(decoded);
    } catch {}
  }
  for (const m of html.matchAll(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

export function monoschinosEpisodeLinks(html: string, baseUrl: string): EpisodeLink[] {
  const links: EpisodeLink[] = [];
  const re = /href="([^"]*\/ver\/[^"]*?episodio-(\d+)[^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const u = resolveUrl(m[1], baseUrl);
    if (u) links.push({ url: u, season: 1, episode: parseInt(m[2], 10) });
  }
  return links;
}

export function extractPelisplushdItems(html: string): SiteItem[] {
  const items: SiteItem[] = [];
  const re = /<a[^>]*href="([^"]*)"[^>]*class="Posters-link[^"]*"[^>]*data-title="([^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const dt = decodeEntities(m[2]).trim();
    const title = dt.replace(/^VER\s+/i, '').replace(/\s+Online\s+Gratis\s+HD$/i, '').trim();
    if (!title) continue;
    const yearMatch = title.match(/\((\d{4})\)\s*$/);
    const cleanTitle = yearMatch ? title.replace(/\s*\(\d{4}\)\s*$/, '').trim() : title;
    const type: 'movie' | 'tv' = /\/serie\//.test(m[1]) || /\/anime\//.test(m[1]) ? 'tv' : 'movie';
    items.push({ title: cleanTitle, url: m[1], type, year: yearMatch ? parseInt(yearMatch[1], 10) : null });
  }
  return items;
}

export function pelisplushdEmbeds(html: string, pageUrl: string): string[] {
  const embeds: string[] = [];
  const push = (raw: string) => {
    const u = resolveUrl(raw, pageUrl);
    if (u && !embeds.includes(u)) embeds.push(u);
  };
  for (const m of html.matchAll(/video\[\d+\]\s*=\s*['"]([^'"]+)['"]/gi)) push(m[1]);
  for (const m of html.matchAll(/(?:src|data-src)=["']([^"']+)["']/gi)) {
    if (/^https?:\/\//.test(m[1]) || m[1].startsWith('//')) push(m[1]);
  }
  return embeds;
}

export function buildAnimeEpisodeUrl(base: string, _season: number, episode: number): string | null {
  const m = String(base).match(/^(https?:\/\/[^/]+)\/anime\/([^/?#]+)/);
  if (!m) return null;
  const slug = m[2].replace(/-sub-espanol$/, '');
  return `${m[1]}/ver/${slug}-episodio-${episode}`;
}

export function extractTioanimeItems(html: string): SiteItem[] {
  const items: SiteItem[] = [];
  const re = /<article class="anime">([\s\S]*?)<\/article>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const block = m[1];
    const link = block.match(/<a[^>]+href="([^"]+)"/i);
    const titleMatch = block.match(/<h3[^>]*class="title"[^>]*>([\s\S]*?)<\/h3>/i);
    if (!link || !titleMatch) continue;
    const title = decodeEntities(titleMatch[1].replace(/<[^>]*>/g, '')).trim();
    if (!title) continue;
    const type: 'movie' | 'tv' = /\/pelicula\//.test(link[1]) ? 'movie' : 'tv';
    items.push({ title, url: link[1], type, year: null });
  }
  return items;
}

export function tioanimeEmbeds(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  const block = html.match(/var\s+videos\s*=\s*(\[[\s\S]*?\]);/);
  if (!block) return out;
  try {
    const list = JSON.parse(block[1]) as [string, string][];
    for (const entry of list) {
      const raw = entry && typeof entry[1] === 'string' ? entry[1] : '';
      const u = resolveUrl(raw, pageUrl);
      if (u && !out.includes(u)) out.push(u);
    }
  } catch {}
  return out;
}

export function buildTioanimeEpisodeUrl(base: string, _season: number, episode: number): string | null {
  const m = String(base).match(/^(https?:\/\/[^/]+)\/anime\/([^/?#]+)/);
  if (!m) return null;
  return `${m[1]}/ver/${m[2]}-${String(episode).padStart(2, '0')}`;
}

async function fetchSitePage(site: Site, path: string, timeout: number): Promise<{ html: string; base: string }> {
  let lastErr: unknown = null;
  for (const domain of site.domains) {
    try {
      const url = `https://${domain}${path}`;
      if (!assertSafeUrl(url, SITE_ALLOWED_HOSTS)) continue;
      const page = await fetchFollowPage(url, { allowed: SITE_ALLOWED_HOSTS, timeout });
      return { html: page.text, base: `https://${domain}` };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Sitio caído');
}

async function fetchHtml(url: string, timeout: number): Promise<string> {
  if (!assertSafeUrl(url, SITE_ALLOWED_HOSTS)) throw new Error('URL no permitida');
  const page = await fetchFollowPage(url, { allowed: SITE_ALLOWED_HOSTS, timeout });
  return page.text;
}

const pelisplushdEpisodeEmbeds = async (match: SiteItem, season: number, episode: number): Promise<string[]> => {
  const seriesUrl = match.url.startsWith('http') ? match.url : `https://pelisplushd.bz${match.url}`;
  try {
    const seriesHtml = await fetchHtml(seriesUrl, 4000);
    const endpointMatch = seriesHtml.match(/id="episode-area"[^>]*data-endpoint="([^"]+)"/i) ||
      seriesHtml.match(/data-endpoint="(https?:\/\/[^"]+\/episodio)"/i);
    const endpoint = endpointMatch
      ? endpointMatch[1]
      : `${seriesUrl.replace(/\/+$/, '')}/episodio`;
    const epUrl = `${endpoint.replace(/\/+$/, '')}/${season}/${episode}`;
    if (!assertSafeUrl(epUrl, SITE_ALLOWED_HOSTS)) return [];
    let embeds: string[] = [];
    try {
      const res = await fetchSafe(epUrl, {
        allowed: SITE_ALLOWED_HOSTS,
        timeout: 8000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: seriesUrl,
        },
      });
      if (res.ok) {
        const body = (await res.json()) as {
          success?: boolean;
          data?: { html?: string; servers?: { url?: string }[] };
        };
        if (body && body.data) {
          if (Array.isArray(body.data.servers)) {
            for (const s of body.data.servers) {
              if (s && typeof s.url === 'string' && /^https?:\/\//.test(s.url) && !embeds.includes(s.url)) embeds.push(s.url);
            }
          }
          if (typeof body.data.html === 'string') {
            for (const u of pelisplushdEmbeds(body.data.html, epUrl)) {
              if (!embeds.includes(u)) embeds.push(u);
            }
          }
        }
      }
    } catch {}
    if (!embeds.length) {
      try {
        const html = await fetchHtml(epUrl, 4000);
        embeds = pelisplushdEmbeds(html, epUrl);
      } catch {}
    }
    return embeds;
  } catch {
    return [];
  }
};

export const SITES = {
  movies: [
    {
      name: 'Pelispedia',
      domains: ['pelispedia.is', 'pelispedia.mov', 'pelispedia.ink'],
      searchPath: (q: string) => `/?s=${encodeURIComponent(q)}`,
      parse: extractPelispediaItems,
      embeds: pelispediaEmbeds,
      episodeLinks: pelispediaEpisodeLinks,
      hasEpisodes: true,
    },
    {
      name: 'PelisPlusHD',
      domains: ['pelisplushd.bz'],
      searchPath: (q: string) => `/search?s=${encodeURIComponent(q)}`,
      parse: extractPelisplushdItems,
      embeds: pelisplushdEmbeds,
      hasEpisodes: true,
      episodeEmbeds: pelisplushdEpisodeEmbeds,
    },
  ] as Site[],
  anime: [
    {
      name: 'Monoschinos',
      domains: ['monoschinos.st'],
      searchPath: (q: string) => `/buscar?q=${encodeURIComponent(q)}`,
      parse: extractMonoschinosItems,
      embeds: (html: string) => dataPlayerEmbeds(html),
      episodeLinks: monoschinosEpisodeLinks,
      buildEpisodeUrl: buildAnimeEpisodeUrl,
      hasEpisodes: true,
      flatSeasons: true,
    },
    {
      name: 'TioAnime',
      domains: ['tioanime.com'],
      searchPath: (q: string) => `/directorio?q=${encodeURIComponent(q)}`,
      parse: extractTioanimeItems,
      embeds: tioanimeEmbeds,
      buildEpisodeUrl: buildTioanimeEpisodeUrl,
      hasEpisodes: true,
      flatSeasons: true,
    },
  ] as Site[],
};

export function matchPool(sameType: SiteItem[], q: string, season: number | null): SiteItem[] {
  const eps = season || 0;
  const seasonPool =
    eps > 1
      ? sameType.filter((it) => new RegExp(`temporada[-\\s]*${eps}|[-\\s]${eps}(?:[-\\s]|$)`, 'i').test(normTitle(it.title)))
      : [];
  const base = seasonPool.length ? seasonPool : sameType;
  const pool = base
    .filter((it) => {
      const n = normTitle(it.title);
      return n.includes(q) || q.includes(n);
    })
    .sort((a, b) => Math.abs(normTitle(a.title).length - q.length) - Math.abs(normTitle(b.title).length - q.length));
  const exact = base.find((it) => normTitle(it.title) === q);
  return exact ? [exact] : pool.slice(0, 2);
}

async function collectEmbeds(
  site: Site,
  matches: SiteItem[],
  season: number | null,
  episode: number | null,
): Promise<string[]> {
  const results = await Promise.allSettled(
    matches.map(async (match) => {
      try {
        const target = match.url.startsWith('http') ? match.url : `https://${site.domains[0]}${match.url}`;
        if (season && episode && site.episodeEmbeds) {
          return await site.episodeEmbeds(match, season, episode);
        }
        if (!assertSafeUrl(target, SITE_ALLOWED_HOSTS)) return [];
        let html = await fetchHtml(target, 4000);
        let pageUrl = target;
        if (season && episode && site.episodeLinks) {
          const eps = site.episodeLinks(html, pageUrl);
          const ep = site.flatSeasons
            ? eps.find((l) => l.episode === episode)
            : eps.find((l) => l.season === season && l.episode === episode);
          if (ep) {
            if (!assertSafeUrl(ep.url, SITE_ALLOWED_HOSTS)) return [];
            html = await fetchHtml(ep.url, 4000);
            pageUrl = ep.url;
          } else if (site.buildEpisodeUrl) {
            const built = site.buildEpisodeUrl(target, season, episode);
            if (built && assertSafeUrl(built, SITE_ALLOWED_HOSTS)) {
              try {
                html = await fetchHtml(built, 4000);
                pageUrl = built;
              } catch {
                return [];
              }
            }
          }
        } else if (season && episode && site.buildEpisodeUrl) {
          const built = site.buildEpisodeUrl(target, season, episode);
          if (built && assertSafeUrl(built, SITE_ALLOWED_HOSTS)) {
            try {
              html = await fetchHtml(built, 4000);
              pageUrl = built;
            } catch {
              return [];
            }
          }
        }
        return await site.embeds(html, pageUrl);
      } catch {
        return [];
      }
    }),
  );
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

export async function trySite(
  site: Site,
  queries: string[],
  season: number | null,
  episode: number | null,
  deadline: number,
  type: 'movie' | 'tv',
): Promise<string[]> {
  for (const q of queries) {
    if (Date.now() > deadline) break;
    let parsed: SiteItem[] = [];
    try {
      const { html, base } = await fetchSitePage(site, site.searchPath(q), 3000);
      parsed = site.parse(html).map((it) => ({ ...it, url: /^https?:/.test(it.url) ? it.url : base + it.url }));
    } catch {}
    if (!parsed.length) continue;
    const matches = matchPool(parsed.filter((it) => it.type === type), normTitle(q), season);
    if (!matches.length) continue;
    const embeds = await collectEmbeds(site, matches, season, episode);
    if (embeds.length) return embeds;
  }
  return [];
}
