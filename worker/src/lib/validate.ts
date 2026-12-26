import type { ItemSnapshot, MediaType } from '../types';

export function parseIntStrict(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isInteger(raw) ? raw : null;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) ? n : null;
}

export function cleanUrl(raw: unknown, max = 500): string | null {
  const v = String(raw ?? '').trim();
  if (!v || v.length > max) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return v;
  } catch {
    return null;
  }
}

export interface SanitizedSnapshot {
  idStr: string;
  snapshot: ItemSnapshot;
}

export function sanitizeSnapshot(body: Record<string, unknown>): SanitizedSnapshot | null {
  const id = parseIntStrict(body.id ?? body.item_id);
  if (!id || id <= 0) return null;
  const type: MediaType = body.type === 'tv' ? 'tv' : 'movie';
  const title = String(body.title ?? '').trim().slice(0, 200);
  if (!title) return null;
  const poster = cleanUrl(body.poster, 500);
  const yearRaw = Number(body.year);
  const year = Number.isInteger(yearRaw) && yearRaw > 1800 && yearRaw < 2200 ? yearRaw : null;
  const releaseRaw = typeof body.release_date === 'string' ? body.release_date : '';
  const release_date = /^\d{4}-\d{2}-\d{2}$/.test(releaseRaw) ? releaseRaw : null;
  return {
    idStr: String(id),
    snapshot: {
      id,
      type,
      title,
      poster,
      year,
      release_date,
      anime: body.anime === true || body.anime === 1,
    },
  };
}
