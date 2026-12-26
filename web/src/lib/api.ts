import type {
  AdminStats,
  AuthResponse,
  Details,
  EpisodeInfo,
  Item,
  ItemSnapshot,
  MediaType,
  Playlist,
  PlaylistSummary,
  PlayResult,
  Section,
  SyncAll,
  User,
} from './types';

export const API_BASE = (
  (import.meta.env.VITE_API_BASE as string | undefined) || 'https://mocchistream.kael-iv22.workers.dev/api'
).replace(/\/+$/, '');

export const API_ORIGIN = new URL(API_BASE).origin;

const TOKEN_KEY = 'mocchi:token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeout?: number;
  signal?: AbortSignal;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeout ?? 20000);
  const signal = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body,
      signal,
    });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg =
        data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
          ? (data as { error: string }).error
          : `Error ${res.status}`;
      throw new ApiError(msg, res.status);
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') throw new ApiError('Tiempo de espera agotado', 0);
    throw new ApiError('Sin conexión con el servidor', 0);
  } finally {
    clearTimeout(timer);
  }
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  health: () => request<{ ok: boolean; version: string }>('/health'),

  sections: (signal?: AbortSignal) => request<Section[]>('/sections', { signal }),
  section: (slug: string, page = 1, signal?: AbortSignal) =>
    request<Item[]>(`/sections/${encodeURIComponent(slug)}${qs({ page })}`, { signal }),
  search: (q: string, signal?: AbortSignal) => request<Item[]>(`/search${qs({ q })}`, { signal }),
  details: (type: MediaType, id: number | string, signal?: AbortSignal) =>
    request<Details>(`/details${qs({ id, type })}`, { signal }),
  season: (id: number | string, season: number, signal?: AbortSignal) =>
    request<{ season: number; episodes: EpisodeInfo[] }>(`/season${qs({ id, season })}`, { signal }),

  play: (params: {
    title: string;
    type: MediaType;
    year?: number | null;
    id?: number | string;
    season?: number;
    episode?: number;
    anime?: boolean;
    nodirect?: boolean;
  }) =>
    request<PlayResult>(
      `/play${qs({
        title: params.title,
        type: params.type,
        year: params.year ?? undefined,
        id: params.id,
        season: params.type === 'tv' ? params.season : undefined,
        episode: params.type === 'tv' ? params.episode : undefined,
        anime: params.anime ? 1 : undefined,
        nodirect: params.nodirect ? 1 : undefined,
      })}`,
      { timeout: 45000 },
    ),
  stream: (url: string) => request<PlayResult>(`/stream${qs({ url })}`, { timeout: 35000 }),

  playlists: (signal?: AbortSignal) => request<{ playlists: PlaylistSummary[] }>('/playlists', { signal }),
  playlist: (id: number | string, signal?: AbortSignal) =>
    request<{ playlist: Playlist }>(`/playlists/${encodeURIComponent(String(id))}`, { signal }),

  register: (username: string, password: string, adminPassword?: string) =>
    request<AuthResponse>('/auth/register', { body: { username, password, adminPassword } }),
  login: (username: string, password: string) =>
    request<AuthResponse>('/auth/login', { body: { username, password } }),
  logout: () => request<{ success: boolean }>('/auth/logout', { method: 'POST', body: {} }),
  me: () => request<{ user: User }>('/auth/me', { timeout: 10000 }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ success: boolean }>('/auth/password', { body: { currentPassword, newPassword } }),

  syncAll: () => request<SyncAll>('/sync/all', { timeout: 15000 }),
  addFavorite: (snap: ItemSnapshot) => request<{ success: boolean }>('/sync/favorites', { body: snap }),
  removeFavorite: (id: number, type: MediaType) =>
    request<{ success: boolean }>('/sync/favorites', { method: 'DELETE', body: { id, type } }),
  addWatchLater: (snap: ItemSnapshot) => request<{ success: boolean }>('/sync/watch-later', { body: snap }),
  removeWatchLater: (id: number, type: MediaType) =>
    request<{ success: boolean }>('/sync/watch-later', { method: 'DELETE', body: { id, type } }),
  pushHistory: (entry: {
    id: number;
    type: MediaType;
    title: string;
    poster: string | null;
    year: number | null;
    release_date: string | null;
    anime: boolean;
    season: number;
    episode: number;
    position: number;
    duration: number;
  }) => request<{ success: boolean }>('/sync/history', { body: entry, timeout: 15000 }),
  deleteHistory: (id: number, type: MediaType, season?: number, episode?: number) =>
    request<{ success: boolean }>('/sync/history', {
      method: 'DELETE',
      body: season !== undefined && episode !== undefined ? { id, type, season, episode } : { id, type },
    }),

  admin: {
    stats: () => request<AdminStats>('/admin/stats'),
    purge: (scope: string) =>
      request<{ success: boolean; scope: string; deleted: number; missing: number; failed: number; remaining: number }>(
        '/admin/cache/purge',
        { body: { scope }, timeout: 60000 },
      ),
    playlists: () => request<{ playlists: PlaylistSummary[] }>('/admin/playlists'),
    playlist: (id: number) => request<{ playlist: Playlist }>(`/admin/playlists/${id}`),
    createPlaylist: (data: { name: string; cover?: string | null }) =>
      request<{ success: boolean; id: number }>('/admin/playlists', { body: data }),
    updatePlaylist: (id: number, data: { name?: string; cover?: string | null }) =>
      request<{ success: boolean }>(`/admin/playlists/${id}`, { method: 'PATCH', body: data }),
    deletePlaylist: (id: number) => request<{ success: boolean }>(`/admin/playlists/${id}`, { method: 'DELETE' }),
    addItem: (id: number, item_id: string, type: MediaType) =>
      request<{ success: boolean; id: number }>(`/admin/playlists/${id}/items`, { body: { item_id, type } }),
    removeItem: (id: number, rowId: number) =>
      request<{ success: boolean }>(`/admin/playlists/${id}/items/${rowId}`, { method: 'DELETE' }),
  },
};
