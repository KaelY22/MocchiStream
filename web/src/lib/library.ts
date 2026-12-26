import { useSyncExternalStore } from 'react';
import { api, getToken } from './api';
import { normalizeDate, toSnapshot } from './format';
import type { HistoryEntry, ItemSnapshot } from './types';

const FAV_KEY = 'mocchi:lib:favs:v1';
const WL_KEY = 'mocchi:lib:watch:v1';
const HIST_KEY = 'mocchi:lib:history:v1';

export interface LibraryState {
  favorites: ItemSnapshot[];
  watchLater: ItemSnapshot[];
  history: HistoryEntry[];
}

function readArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function load(): LibraryState {
  const favorites = readArray<ItemSnapshot>(FAV_KEY).filter((i) => i && typeof i.id === 'number');
  const watchLater = readArray<ItemSnapshot>(WL_KEY).filter((i) => i && typeof i.id === 'number');
  const history = readArray<HistoryEntry>(HIST_KEY)
    .filter((h) => h && typeof h.id === 'number')
    .map((h) => ({ ...h, updated_at: normalizeDate(h.updated_at) }))
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  return { favorites, watchLater, history };
}

let state: LibraryState = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(state.favorites));
    localStorage.setItem(WL_KEY, JSON.stringify(state.watchLater));
    localStorage.setItem(HIST_KEY, JSON.stringify(state.history));
  } catch {
    /* storage full or unavailable */
  }
}

const TOMB_KEY = 'mocchi:lib:tombs:v1';
interface Tombs {
  favs: Record<string, number>;
  watch: Record<string, number>;
  history: Record<string, number>;
}

function readTombs(): Tombs {
  try {
    const raw = localStorage.getItem(TOMB_KEY);
    if (!raw) return { favs: {}, watch: {}, history: {} };
    const parsed = JSON.parse(raw) as Partial<Tombs>;
    return {
      favs: parsed && parsed.favs && typeof parsed.favs === 'object' ? parsed.favs : {},
      watch: parsed && parsed.watch && typeof parsed.watch === 'object' ? parsed.watch : {},
      history: parsed && parsed.history && typeof parsed.history === 'object' ? parsed.history : {},
    };
  } catch {
    return { favs: {}, watch: {}, history: {} };
  }
}

let tombs = readTombs();

function persistTombs() {
  try {
    localStorage.setItem(TOMB_KEY, JSON.stringify(tombs));
  } catch {
    /* storage full or unavailable */
  }
}

function clearHistoryTombs(h: { id: number | string; type: string; season: number; episode: number }) {
  const id = Number(h.id);
  let changed = false;
  for (const k of [`${h.type}:${id}:*`, `${h.type}:${id}:${h.season}:*`, `${h.type}:${id}:${h.season}:${h.episode}`]) {
    if (k in tombs.history) {
      delete tombs.history[k];
      changed = true;
    }
  }
  if (changed) persistTombs();
}

function historyTombed(h: { id: number | string; type: string; season: number; episode: number }): boolean {
  const id = Number(h.id);
  const base = `${h.type}:${id}`;
  return !!(tombs.history[`${base}:*`] || tombs.history[`${base}:${h.season}:*`] || tombs.history[`${base}:${h.season}:${h.episode}`]);
}

function setState(next: LibraryState) {
  state = next;
  persist();
  for (const l of listeners) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useLibrary(): LibraryState {
  return useSyncExternalStore(subscribe, () => state);
}

export function getLibrary(): LibraryState {
  return state;
}

export function itemKey(i: { id: number | string; type: string }): string {
  return `${i.type}:${i.id}`;
}

export function historyKey(i: { id: number | string; type: string; season: number; episode: number }): string {
  return `${i.type}:${i.id}:${i.season}:${i.episode}`;
}

export function isFavorite(i: { id: number | string; type: string }): boolean {
  const k = itemKey(i);
  return state.favorites.some((f) => itemKey(f) === k);
}

export function isWatchLater(i: { id: number | string; type: string }): boolean {
  const k = itemKey(i);
  return state.watchLater.some((w) => itemKey(w) === k);
}

function sortHistory(list: HistoryEntry[]): HistoryEntry[] {
  return [...list].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

let mutationChain: Promise<void> = Promise.resolve();

function pushServer(task: () => Promise<unknown>): void {
  if (!getToken()) return;
  mutationChain = mutationChain
    .catch(() => {})
    .then(async () => {
      try {
        await task();
      } catch {
        /* sync errors stay silent; local state is the source of truth offline */
      }
    });
}

export function toggleFavorite(item: Parameters<typeof toSnapshot>[0]): boolean {
  const snap = toSnapshot(item);
  const k = itemKey(snap);
  const exists = state.favorites.some((f) => itemKey(f) === k);
  const favorites = exists ? state.favorites.filter((f) => itemKey(f) !== k) : [snap, ...state.favorites];
  setState({ ...state, favorites });
  if (exists) {
    tombs.favs[k] = Date.now();
    persistTombs();
    pushServer(() => api.removeFavorite(snap.id, snap.type));
  } else {
    delete tombs.favs[k];
    persistTombs();
    pushServer(() => api.addFavorite(snap));
  }
  return !exists;
}

export function toggleWatchLater(item: Parameters<typeof toSnapshot>[0]): boolean {
  const snap = toSnapshot(item);
  const k = itemKey(snap);
  const exists = state.watchLater.some((w) => itemKey(w) === k);
  const watchLater = exists ? state.watchLater.filter((w) => itemKey(w) !== k) : [snap, ...state.watchLater];
  setState({ ...state, watchLater });
  if (exists) {
    tombs.watch[k] = Date.now();
    persistTombs();
    pushServer(() => api.removeWatchLater(snap.id, snap.type));
  } else {
    delete tombs.watch[k];
    persistTombs();
    pushServer(() => api.addWatchLater(snap));
  }
  return !exists;
}

export function findHistory(id: number | string, type: string, season?: number, episode?: number): HistoryEntry | undefined {
  return state.history.find(
    (h) =>
      h.id === Number(id) &&
      h.type === type &&
      (season === undefined || h.season === season) &&
      (episode === undefined || h.episode === episode),
  );
}

export function latestHistoryFor(id: number | string, type: string): HistoryEntry | undefined {
  return state.history.find((h) => h.id === Number(id) && h.type === type);
}

const pendingHistory = new Map<string, HistoryEntry>();
let historyTimer: ReturnType<typeof setTimeout> | null = null;

function queueHistoryPush(entry: HistoryEntry) {
  if (!getToken()) return;
  pendingHistory.set(historyKey(entry), entry);
  if (historyTimer) return;
  historyTimer = setTimeout(() => {
    flushHistoryPush();
  }, 12000);
}

export function flushHistoryPush(): void {
  if (historyTimer) {
    clearTimeout(historyTimer);
    historyTimer = null;
  }
  if (!pendingHistory.size) return;
  const entries = [...pendingHistory.values()];
  pendingHistory.clear();
  if (!getToken()) return;
  for (const e of entries) {
    pushServer(() =>
      api.pushHistory({
        id: e.id,
        type: e.type,
        title: e.title,
        poster: e.poster,
        year: e.year,
        release_date: e.release_date,
        anime: e.anime,
        season: e.season,
        episode: e.episode,
        position: e.position,
        duration: e.duration,
      }),
    );
  }
}

export function touchHistory(
  item: Parameters<typeof toSnapshot>[0],
  season: number,
  episode: number,
): HistoryEntry {
  const snap = toSnapshot(item);
  const k = historyKey({ ...snap, season, episode });
  const existing = state.history.find((h) => historyKey(h) === k);
  const entry: HistoryEntry = existing
    ? { ...existing, ...snap, updated_at: new Date().toISOString() }
    : { ...snap, season, episode, position: 0, duration: 0, updated_at: new Date().toISOString() };
  const history = sortHistory([entry, ...state.history.filter((h) => historyKey(h) !== k)]);
  setState({ ...state, history });
  clearHistoryTombs(entry);
  queueHistoryPush(entry);
  return entry;
}

export function saveProgress(
  item: Parameters<typeof toSnapshot>[0],
  season: number,
  episode: number,
  position: number,
  duration: number,
): void {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
  const snap = toSnapshot(item);
  const k = historyKey({ ...snap, season, episode });
  const entry: HistoryEntry = {
    ...snap,
    season,
    episode,
    position: Math.round(position * 100) / 100,
    duration: Math.round(duration * 100) / 100,
    updated_at: new Date().toISOString(),
  };
  const history = sortHistory([entry, ...state.history.filter((h) => historyKey(h) !== k)]);
  setState({ ...state, history });
  clearHistoryTombs(entry);
  queueHistoryPush(entry);
}

export function removeHistory(id: number | string, type: string, season?: number, episode?: number): void {
  const normalizedType = type === 'tv' ? 'tv' : 'movie';
  const matches = (h: HistoryEntry) =>
    h.id === Number(id) &&
    h.type === type &&
    (season === undefined || h.season === season) &&
    (episode === undefined || h.episode === episode);
  for (const key of pendingHistory.keys()) {
    const [t, i, s, e] = key.split(':');
    if (
      Number(i) === Number(id) &&
      t === type &&
      (season === undefined || (Number(s) === season && (episode === undefined || Number(e) === episode)))
    ) {
      pendingHistory.delete(key);
    }
  }
  const now = Date.now();
  const base = `${normalizedType}:${Number(id)}`;
  if (season !== undefined && episode !== undefined) tombs.history[`${base}:${season}:${episode}`] = now;
  else if (season !== undefined) tombs.history[`${base}:${season}:*`] = now;
  else tombs.history[`${base}:*`] = now;
  persistTombs();
  setState({ ...state, history: state.history.filter((h) => !matches(h)) });
  pushServer(() => api.deleteHistory(Number(id), normalizedType, season, episode));
}

export function clearLocalLibrary(): void {
  pendingHistory.clear();
  if (historyTimer) {
    clearTimeout(historyTimer);
    historyTimer = null;
  }
  tombs = { favs: {}, watch: {}, history: {} };
  persistTombs();
  setState({ favorites: [], watchLater: [], history: [] });
}

function normalizeSnapshot(s: Partial<ItemSnapshot> & { id: number | string; type: string; title: string }): ItemSnapshot {
  const snap = toSnapshot(s);
  return snap;
}

export async function syncLibrary(): Promise<void> {
  if (!getToken()) return;
  await mutationChain.catch(() => {});
  const data = await api.syncAll();
  const serverFavItems = (data.favorites || []).map((raw) => ({
    raw: raw as ItemSnapshot & { created_at?: string },
    snap: normalizeSnapshot(raw),
  }));
  const serverWlItems = (data.watch_later || []).map((raw) => ({
    raw: raw as ItemSnapshot & { created_at?: string },
    snap: normalizeSnapshot(raw),
  }));
  const serverHistItems = (data.history || []).map((raw) => {
    const h = raw as HistoryEntry & { created_at?: string };
    return {
      entry: {
        ...normalizeSnapshot(h),
        season: h.season,
        episode: h.episode,
        position: h.position,
        duration: h.duration,
        updated_at: normalizeDate(h.updated_at),
      } as HistoryEntry,
    };
  });

  const localFavs = state.favorites;
  const localWl = state.watchLater;
  const localHist = state.history;
  const localFavKeys = new Set(localFavs.map(itemKey));
  const localWlKeys = new Set(localWl.map(itemKey));
  const serverFavKeys = new Set(serverFavItems.map((f) => itemKey(f.snap)));
  const serverWlKeys = new Set(serverWlItems.map((w) => itemKey(w.snap)));

  const mergedFavs = [...localFavs];
  const favDeletes: ItemSnapshot[] = [];
  for (const item of serverFavItems) {
    const k = itemKey(item.snap);
    if (localFavKeys.has(k)) continue;
    const ts = tombs.favs[k];
    if (ts) {
      const createdMs = Date.parse(normalizeDate(item.raw.created_at || ''));
      if (Number.isFinite(createdMs) && createdMs > ts) {
        delete tombs.favs[k];
        persistTombs();
        mergedFavs.push(item.snap);
      } else {
        favDeletes.push(item.snap);
      }
    } else {
      mergedFavs.push(item.snap);
    }
  }

  const mergedWl = [...localWl];
  const wlDeletes: ItemSnapshot[] = [];
  for (const item of serverWlItems) {
    const k = itemKey(item.snap);
    if (localWlKeys.has(k)) continue;
    const ts = tombs.watch[k];
    if (ts) {
      const createdMs = Date.parse(normalizeDate(item.raw.created_at || ''));
      if (Number.isFinite(createdMs) && createdMs > ts) {
        delete tombs.watch[k];
        persistTombs();
        mergedWl.push(item.snap);
      } else {
        wlDeletes.push(item.snap);
      }
    } else {
      mergedWl.push(item.snap);
    }
  }

  const serverHistByKey = new Map<string, HistoryEntry>();
  const histDeletes: HistoryEntry[] = [];
  for (const item of serverHistItems) {
    if (historyTombed(item.entry)) {
      histDeletes.push(item.entry);
      continue;
    }
    serverHistByKey.set(historyKey(item.entry), item.entry);
  }

  const localHistByKey = new Map(localHist.map((h) => [historyKey(h), h]));
  const mergedHistMap = new Map<string, HistoryEntry>();
  const toPush: HistoryEntry[] = [];

  for (const [k, local] of localHistByKey) {
    if (historyTombed(local)) continue;
    const remote = serverHistByKey.get(k);
    if (!remote) {
      mergedHistMap.set(k, local);
      toPush.push(local);
    } else if (Date.parse(local.updated_at) > Date.parse(remote.updated_at)) {
      mergedHistMap.set(k, local);
      toPush.push(local);
    } else {
      mergedHistMap.set(k, remote);
    }
  }
  for (const [k, remote] of serverHistByKey) {
    if (!mergedHistMap.has(k)) mergedHistMap.set(k, remote);
  }

  setState({
    favorites: mergedFavs,
    watchLater: mergedWl,
    history: sortHistory([...mergedHistMap.values()]),
  });

  for (const f of localFavs) {
    const k = itemKey(f);
    if (!serverFavKeys.has(k)) {
      delete tombs.favs[k];
      pushServer(() => api.addFavorite(f));
    }
  }
  for (const w of localWl) {
    const k = itemKey(w);
    if (!serverWlKeys.has(k)) {
      delete tombs.watch[k];
      pushServer(() => api.addWatchLater(w));
    }
  }
  if (localFavKeys.size || localWlKeys.size) persistTombs();
  for (const d of favDeletes) pushServer(() => api.removeFavorite(d.id, d.type));
  for (const d of wlDeletes) pushServer(() => api.removeWatchLater(d.id, d.type));
  for (const d of histDeletes) pushServer(() => api.deleteHistory(Number(d.id), d.type, d.season, d.episode));
  for (const h of toPush) {
    pushServer(() =>
      api.pushHistory({
        id: h.id,
        type: h.type,
        title: h.title,
        poster: h.poster,
        year: h.year,
        release_date: h.release_date,
        anime: h.anime,
        season: h.season,
        episode: h.episode,
        position: h.position,
        duration: h.duration,
      }),
    );
  }
}
