import type { Env } from '../env';
import type { EpisodeInfo, Item, MediaType, SeasonInfo } from '../types';
import { cacheGet, cachePutJson } from './cache';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';
const NETFLIX_PROVIDER = '8';
const NETFLIX_NETWORK = '213';
const WATCH_REGION = 'MX';
const MIN_VOTES = 50;

export const GENRE_SECTIONS: [string, string, number][] = [
  ['accion', 'Acción', 28],
  ['drama', 'Drama', 18],
  ['comedia', 'Comedia', 35],
  ['thriller', 'Thriller', 53],
  ['misterio', 'Misterio', 9648],
  ['scifi', 'Ciencia ficción', 878],
  ['fantasia', 'Fantasía', 14],
  ['horror', 'Horror', 27],
  ['documental', 'Documentales', 99],
  ['animacion', 'Animación', 16],
  ['aventura', 'Aventura', 12],
  ['romance', 'Romance', 10749],
];

export const HOME_SECTIONS: [string, string][] = [
  ['top10global', 'Top 10 Mejores'],
  ['popular', 'Netflix Popular'],
  ['top', 'Mejor Calificadas'],
  ['nuevos', 'Estrenos'],
  ['originales', 'Netflix Originales'],
  ['kdrama', 'K-Drama'],
  ['anime', 'Anime'],
];

export const SECTION_LIST = [
  ...HOME_SECTIONS.map(([slug, title]) => ({ slug, title })),
  ...GENRE_SECTIONS.map(([slug, title]) => ({ slug: `genero-${slug}`, title })),
];

export const VALID_SECTION_SLUGS = new Set(SECTION_LIST.map((s) => s.slug));

interface TmdbMedia {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  original_language?: string;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  overview?: string;
  runtime?: number | null;
  external_ids?: { imdb_id?: string | null };
  seasons?: {
    season_number: number;
    name?: string;
    episode_count?: number;
    air_date?: string | null;
    poster_path?: string | null;
  }[];
}

interface TmdbListResponse {
  results?: TmdbMedia[];
}

interface TmdbSeasonResponse {
  episodes?: {
    season_number?: number;
    episode_number?: number;
    name?: string;
    overview?: string;
    still_path?: string | null;
    air_date?: string | null;
    runtime?: number | null;
  }[];
}

export function imgUrl(path: string | null | undefined, size: string): string | null {
  return path ? `${TMDB_IMG}/${size}${path}` : null;
}

export function toItem(r: TmdbMedia, netflix = true): Item | null {
  const isTv = r.media_type === 'tv' || r.name != null || r.first_air_date != null;
  const title = r.title || r.name || r.original_title || r.original_name || '';
  if (!title || !r.id) return null;
  const genres = r.genre_ids || [];
  const date = r.release_date || r.first_air_date || null;
  return {
    id: r.id,
    type: isTv ? 'tv' : 'movie',
    title,
    year: date ? parseInt(date.slice(0, 4), 10) || null : null,
    release_date: date,
    anime: r.original_language === 'ja' && genres.includes(16),
    poster: imgUrl(r.poster_path, 'w342'),
    backdrop: imgUrl(r.backdrop_path, 'w780'),
    score: r.vote_average ? Math.round(r.vote_average * 10) / 10 : null,
    vote_count: r.vote_count || 0,
    popularity: r.popularity || 0,
    netflix,
  };
}

export async function tmdbGet<T>(
  path: string,
  params: Record<string, string>,
  env: Env,
  ttl = 86400,
): Promise<T> {
  const cleanPath = path.replace(/^\//, '');
  const query = new URLSearchParams(params).toString();
  const cacheKey = `tmdb/${encodeURIComponent(cleanPath)}/${encodeURIComponent(query)}`;
  const hit = await cacheGet(cacheKey);
  if (hit) return (await hit.json()) as T;
  const qs = new URLSearchParams({ api_key: env.TMDB_KEY, language: 'es-MX', ...params }).toString();
  const res = await fetch(`${TMDB_BASE}${path}?${qs}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  const data = (await res.json()) as T;
  await cachePutJson(cacheKey, data, ttl, env);
  return data;
}

async function discover(path: MediaType, page: number, params: Record<string, string>, env: Env): Promise<Item[]> {
  const data = await tmdbGet<TmdbListResponse>(
    `/discover/${path}`,
    {
      page: String(page),
      sort_by: 'popularity.desc',
      with_watch_providers: NETFLIX_PROVIDER,
      watch_region: WATCH_REGION,
      vote_count: path === 'movie' ? String(MIN_VOTES) : '20',
      ...params,
    },
    env,
  );
  return (data.results || []).map((r) => toItem(r, true)).filter((x): x is Item => x !== null);
}

async function fetchTop10(env: Env): Promise<Item[]> {
  const [m, t] = await Promise.all([
    tmdbGet<TmdbListResponse>('/trending/movie/week', {}, env),
    tmdbGet<TmdbListResponse>('/trending/tv/week', {}, env),
  ]);
  return [...(m.results || []), ...(t.results || [])]
    .slice(0, 10)
    .map((r) => toItem(r, true))
    .filter((x): x is Item => x !== null);
}

export async function homeSection(slug: string, page: number, env: Env): Promise<Item[]> {
  const now = new Date().getFullYear();
  const combine = async (mParams: Record<string, string>, tParams: Record<string, string>) => {
    const [m, t] = await Promise.all([discover('movie', page, mParams, env), discover('tv', page, tParams, env)]);
    return m.concat(t);
  };
  switch (slug) {
    case 'top10global':
      return fetchTop10(env);
    case 'popular':
      return combine({}, {});
    case 'top':
      return combine({ sort_by: 'vote_average.desc', vote_count: '200' }, { sort_by: 'vote_average.desc', vote_count: '100' });
    case 'nuevos':
      return combine(
        { sort_by: 'primary_release_date.desc', 'primary_release_date.gte': `${now}-01-01` },
        { sort_by: 'first_air_date.desc', 'first_air_date.gte': `${now}-01-01` },
      );
    case 'originales':
      return discover('tv', page, { with_networks: NETFLIX_NETWORK }, env);
    case 'kdrama':
      return discover('tv', page, { with_original_language: 'ko' }, env);
    case 'anime':
      return discover('tv', page, { with_genres: '16', with_original_language: 'ja' }, env);
    case 'peliculas':
      return discover('movie', page, {}, env);
    case 'series':
      return discover('tv', page, {}, env);
    default: {
      const g = GENRE_SECTIONS.find(([s]) => s === slug.replace('genero-', ''));
      if (!g) return [];
      return combine({ with_genres: String(g[2]) }, { with_genres: String(g[2]) });
    }
  }
}

export async function searchItems(query: string, env: Env): Promise<Item[]> {
  const q = query.trim().toLowerCase();
  const cacheKey = `search/v10/${encodeURIComponent(q)}`;
  const hit = await cacheGet(cacheKey);
  if (hit) return (await hit.json()) as Item[];
  const term = query.trim();
  const responses = await Promise.all(
    [1, 2].flatMap((p) => [
      tmdbGet<TmdbListResponse>('/search/movie', { query: term, page: String(p) }, env, 3600),
      tmdbGet<TmdbListResponse>('/search/tv', { query: term, page: String(p) }, env, 3600),
    ]),
  );
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const r of responses.flatMap((x) => x.results || [])) {
    const it = toItem(r, false);
    if (!it || !it.poster || it.vote_count < 5) continue;
    const k = `${it.type}|${it.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push(it);
  }
  items.sort((a, b) => b.popularity - a.popularity);
  await cachePutJson(cacheKey, items, 3600, env);
  return items;
}

export interface DetailsResult {
  id: number;
  type: MediaType;
  title: string;
  year: number | null;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  score: number | null;
  genres: string[];
  runtime: number | null;
  imdb: string | null;
  anime: boolean;
  seasons?: SeasonInfo[];
}

export async function getDetails(id: string, type: MediaType, env: Env): Promise<DetailsResult> {
  const cacheKey = `details/v3/${type}/${encodeURIComponent(id)}`;
  const hit = await cacheGet(cacheKey);
  if (hit) return (await hit.json()) as DetailsResult;
  const d = await tmdbGet<TmdbMedia>(`/${type}/${id}`, { append_to_response: 'external_ids' }, env, 604800);
  const date = d.release_date || d.first_air_date || null;
  const item: DetailsResult = {
    id: d.id,
    type,
    title: d.title || d.name || '',
    year: date ? parseInt(date.slice(0, 4), 10) || null : null,
    overview: d.overview || '',
    poster: imgUrl(d.poster_path, 'w500'),
    backdrop: imgUrl(d.backdrop_path, 'w1280'),
    score: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    genres: (d.genres || []).map((g) => g.name),
    runtime: d.runtime ?? null,
    imdb: d.external_ids?.imdb_id || null,
    anime: d.original_language === 'ja' && (d.genres || []).some((g) => g.id === 16),
  };
  if (type === 'tv') {
    item.seasons = (d.seasons || [])
      .filter((s) => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number)
      .map((s) => ({
        season: s.season_number,
        name: s.name || `Temporada ${s.season_number}`,
        episode_count: s.episode_count || 0,
        air_date: s.air_date || null,
        poster: imgUrl(s.poster_path, 'w342'),
      }));
  }
  await cachePutJson(cacheKey, item, 604800, env);
  return item;
}

export async function getSeason(id: string, season: number, env: Env): Promise<{ season: number; episodes: EpisodeInfo[] }> {
  const d = await tmdbGet<TmdbSeasonResponse>(`/tv/${id}/season/${season}`, {}, env, 604800);
  const episodes: EpisodeInfo[] = (d.episodes || []).map((e) => ({
    season: e.season_number ?? season,
    episode: e.episode_number ?? 0,
    name: e.name || `Capítulo ${e.episode_number ?? ''}`,
    overview: e.overview || '',
    still: imgUrl(e.still_path, 'w300'),
    air_date: e.air_date || null,
    runtime: e.runtime ?? null,
  }));
  return { season, episodes };
}
