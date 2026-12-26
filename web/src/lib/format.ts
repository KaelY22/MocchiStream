import type { HistoryEntry, ItemSnapshot } from './types';

export function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function typeLabel(type: string): string {
  return type === 'tv' ? 'Serie' : 'Película';
}

export function episodeLabel(season: number, episode: number): string {
  if (season <= 0 && episode <= 0) return '';
  if (season <= 0) return `T${episode}`;
  return `T${season} E${episode}`;
}

export function yearOf(item: { year?: number | null; release_date?: string | null }): number | null {
  if (item.year) return item.year;
  if (item.release_date && /^\d{4}/.test(item.release_date)) return Number(item.release_date.slice(0, 4));
  return null;
}

export function scoreText(score: number | null | undefined): string | null {
  if (score === null || score === undefined || !Number.isFinite(score) || score <= 0) return null;
  return score.toFixed(1);
}

export function detailPath(item: { id: number | string; type: string }): string {
  return `/detalle/${item.type === 'tv' ? 'tv' : 'movie'}/${item.id}`;
}

export function watchPath(item: { id: number | string; type: string; anime?: boolean }, season?: number, episode?: number): string {
  const base = `/ver/${item.type === 'tv' ? 'tv' : 'movie'}/${item.id}`;
  if (item.type === 'tv' && season !== undefined && episode !== undefined) {
    return `${base}?season=${season}&episode=${episode}`;
  }
  return base;
}

export function progressPercent(position: number, duration: number): number {
  if (!duration || duration <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((position / duration) * 100)));
}

export function isCompleted(entry: Pick<HistoryEntry, 'position' | 'duration'>): boolean {
  return entry.duration > 0 && entry.position / entry.duration >= 0.92;
}

export function relativeDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'hace un momento';
  if (mins < 60) return rtf.format(-mins, 'minute');
  const hours = Math.round(mins / 60);
  if (hours < 24) return rtf.format(-hours, 'hour');
  const days = Math.round(hours / 24);
  if (days < 30) return rtf.format(-days, 'day');
  const months = Math.round(days / 30);
  if (months < 12) return rtf.format(-months, 'month');
  return rtf.format(-Math.round(months / 12), 'year');
}

export function normalizeDate(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString();
  if (raw.includes('T')) return raw;
  return `${raw.replace(' ', 'T')}Z`;
}

export function toSnapshot(item: {
  id: number | string;
  type: string;
  title: string;
  poster?: string | null;
  year?: number | null;
  release_date?: string | null;
  anime?: boolean;
}): ItemSnapshot {
  return {
    id: Number(item.id),
    type: item.type === 'tv' ? 'tv' : 'movie',
    title: item.title,
    poster: item.poster ?? null,
    year: yearOf(item),
    release_date: item.release_date ?? null,
    anime: !!item.anime,
  };
}
