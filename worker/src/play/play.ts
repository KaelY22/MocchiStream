import { cacheGet, cachePutJson } from '../lib/cache';
import type { Env } from '../env';
import { assertSafeUrl, firstSuccess, normTitle } from '../lib/security';
import { tmdbGet } from '../lib/tmdb';
import { resolveEmbed } from './engine';
import { fastRank, IFRAME_HOSTS, sortEmbeds, STREAM_ALLOWED_HOSTS } from './hosts';
import { miraculousAvailable } from './miraculous';
import { neonResolve } from './neon';
import { SITES, trySite } from './sites';
import { findTelegramDownload } from './telegram';
import { wait, type StreamResult } from './util';

export interface PlayResult {
  ok?: boolean;
  type?: 'hls' | 'mp4';
  url?: string;
  referer?: string;
  sourceUrl?: string;
  direct?: boolean;
  iframe?: string;
  error?: string;
}

export interface PlayOutcome {
  status: 200 | 400;
  body: PlayResult | { error: string };
}

interface AltTitles {
  results?: { title?: string; iso_3166_1?: string }[];
}

export async function handlePlay(url: URL, env: Env): Promise<PlayOutcome> {
  const title = (url.searchParams.get('title') || '').trim();
  const year = url.searchParams.get('year');
  const type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
  const season = parseInt(url.searchParams.get('season') || '', 10) || null;
  const episode = parseInt(url.searchParams.get('episode') || '', 10) || null;
  const anime = url.searchParams.get('anime') === '1';
  const nodirect = url.searchParams.get('nodirect') === '1';
  const bypass = url.searchParams.get('nocache') === '1' || url.searchParams.get('trace') === '1';
  if (!title) return { status: 400, body: { error: 'Falta el título' } };
  const itemId = url.searchParams.get('id');

  if (!nodirect && !bypass && itemId && /^\d+$/.test(itemId)) {
    const tg = await findTelegramDownload(env, itemId, type, season, episode, url.origin);
    if (tg) return { status: 200, body: { ok: true, type: 'mp4', url: tg, direct: true } };
  }

  if (!nodirect && type === 'tv' && season && episode && (itemId === '65334' || /miraculous/i.test(title))) {
    if (await miraculousAvailable(env, season, episode, bypass)) {
      return {
        status: 200,
        body: {
          ok: true,
          type: 'hls',
          url: url.origin + '/api/miraculous?season=' + season + '&episode=' + episode,
        },
      };
    }
  }

  const cacheKey =
    'play/v2/' +
    (anime ? 'anime' : type) +
    '/' +
    encodeURIComponent(normTitle(title)) +
    '/' +
    (year || 0) +
    '/' +
    (season || 0) +
    '/' +
    (episode || 0);
  if (!bypass) {
    const hit = await cacheGet(cacheKey);
    if (hit) {
      try {
        const cached = (await hit.json()) as PlayResult;
        if (cached && cached.ok && cached.url) return { status: 200, body: cached };
        if (cached && cached.ok === false && !cached.iframe) return { status: 200, body: cached };
      } catch {}
    }
  }

  const sites = anime ? SITES.anime : SITES.movies;
  const deadline = Date.now() + (season ? 22000 : 18000);
  const queries = [year ? `${title} ${year}` : title, title];
  if (anime && itemId && /^\d+$/.test(itemId)) {
    try {
      const alts = await tmdbGet<AltTitles>('/tv/' + itemId + '/alternative_titles', {}, env, 604800);
      const seen = new Set(queries.map(normTitle));
      const PRIO = ['JP', 'MX', 'ES', 'US', 'AR', 'CO', 'CL', 'PE'];
      const extra: { t: string; p: number; len: number }[] = [];
      for (const a of alts?.results || []) {
        const t = String(a.title || '').trim();
        if (!t || t.length > 70 || t.length < 6 || !/[A-Za-z]/.test(t)) continue;
        const n = normTitle(t);
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const p = PRIO.indexOf(String(a.iso_3166_1 || ''));
        extra.push({ t, p: p < 0 ? 99 : p, len: t.length });
      }
      extra.sort((x, y) => x.p - y.p || x.len - y.len);
      for (const e of extra.slice(0, 3)) queries.push(e.t);
    } catch {}
  }

  const targetType: 'movie' | 'tv' = anime ? 'tv' : type;
  const siteFns = sites.map((site) => trySite(site, queries, season, episode, deadline, targetType));
  const settled = await Promise.allSettled(siteFns);
  const embeds = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const sorted = sortEmbeds(embeds);
  const firstIframe = sorted.find((u) => fastRank(u) === -1 && assertSafeUrl(u, IFRAME_HOSTS)) || null;
  const fasts = sorted.filter((u) => fastRank(u) !== -1).slice(0, 4);

  const winner = await firstSuccess(
    fasts.map((u) =>
      Promise.race<StreamResult | null>([resolveEmbed(u, deadline), wait(8000).then(() => null)]),
    ),
  );
  if (winner) {
    const body: PlayResult = { ok: true, ...winner };
    if (!bypass) await cachePutJson(cacheKey, body, 600, env);
    return { status: 200, body };
  }
  const neonCandidates = [
    ...sorted.filter((u) => fastRank(u) === -1 && assertSafeUrl(u, STREAM_ALLOWED_HOSTS)),
    ...fasts,
  ];
  if (neonCandidates.length) {
    const viaNeon = await neonResolve(env, neonCandidates, deadline);
    if (viaNeon) {
      const body: PlayResult = { ok: true, ...viaNeon };
      if (!bypass) await cachePutJson(cacheKey, body, 1800, env);
      return { status: 200, body };
    }
  }
  if (firstIframe) return { status: 200, body: { ok: false, iframe: firstIframe } };
  if (!bypass) await cachePutJson(cacheKey, { ok: false }, 120, env);
  return { status: 200, body: { ok: false } };
}
