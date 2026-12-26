import { cacheDelete, cacheGet, cachePutJson } from '../lib/cache';
import type { Env } from '../env';
import { assertSafeUrl } from '../lib/security';
import { resolveStreamTarget, verifyStream } from './engine';
import { STREAM_ALLOWED_HOSTS } from './hosts';

export interface StreamResolveResponse {
  ok: boolean;
  type?: 'hls' | 'mp4';
  url?: string;
  referer?: string;
  sourceUrl?: string;
  direct?: boolean;
  error?: string;
}

export async function handleStreamResolve(targetUrl: string, env: Env, bypass = false): Promise<StreamResolveResponse> {
  try {
    if (!assertSafeUrl(targetUrl, STREAM_ALLOWED_HOSTS)) return { ok: false };
    const cacheKey = 'stream/v2/' + encodeURIComponent(targetUrl);
    if (!bypass) {
      const hit = await cacheGet(cacheKey);
      if (hit) {
        let cached: StreamResolveResponse | null = null;
        try {
          cached = (await hit.json()) as StreamResolveResponse;
        } catch {}
        if (cached && cached.ok && cached.url) {
          if (cached.type !== 'hls') return cached;
          const ok = await verifyStream({ type: 'hls', url: cached.url, referer: cached.referer });
          if (ok) return cached;
        }
        await cacheDelete(cacheKey, env);
      }
    }
    const deadline = Date.now() + 15000;
    const found = await resolveStreamTarget(targetUrl, deadline);
    if (found) {
      const result: StreamResolveResponse = { ok: true, ...found };
      if (!bypass) await cachePutJson(cacheKey, result, 300, env);
      return result;
    }
    return { ok: false };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error' };
  }
}
