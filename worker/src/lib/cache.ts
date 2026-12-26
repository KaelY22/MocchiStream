import type { Env } from '../env';

const CACHE_HOST = 'https://mocchi-cache.internal';

function cacheRequest(key: string): Request {
  return new Request(`${CACHE_HOST}/${key}`);
}

export function fromCache(res: Response): Response {
  return new Response(res.body, { status: res.status, headers: new Headers(res.headers) });
}

export async function cacheGet(key: string): Promise<Response | null> {
  const hit = await caches.default.match(cacheRequest(key));
  return hit ?? null;
}

async function trackKey(key: string, env: Env): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare('INSERT OR REPLACE INTO cache_keys (key, updated_at) VALUES (?, CURRENT_TIMESTAMP)')
    .bind(key)
    .run()
    .catch(() => {});
}

export async function cachePutResponse(key: string, res: Response, ttl: number, env: Env): Promise<void> {
  const copy = res.clone();
  copy.headers.set('Cache-Control', `s-maxage=${ttl}`);
  await caches.default.put(cacheRequest(key), copy);
  await trackKey(key, env);
}

export async function cachePutRaw(key: string, res: Response, ttl: number, env: Env): Promise<void> {
  const copy = res.clone();
  copy.headers.set('Cache-Control', `s-maxage=${ttl}`);
  await caches.default.put(cacheRequest(key), copy);
  await trackKey(key, env);
}

export async function cachePutJson(key: string, data: unknown, ttl: number, env: Env): Promise<void> {
  const res = new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  await cachePutResponse(key, res, ttl, env);
}

export async function cachePutText(
  key: string,
  text: string,
  ttl: number,
  env: Env,
  contentType = 'text/plain; charset=utf-8',
): Promise<void> {
  const res = new Response(text, { headers: { 'Content-Type': contentType } });
  await cachePutResponse(key, res, ttl, env);
}

export async function cacheDelete(key: string, env: Env): Promise<boolean> {
  let deleted = false;
  try {
    deleted = await caches.default.delete(cacheRequest(key));
  } catch {
    deleted = false;
  }
  if (env.DB) {
    await env.DB.prepare('DELETE FROM cache_keys WHERE key = ?').bind(key).run().catch(() => {});
  }
  return deleted;
}

const PURGE_PREFIXES = {
  search: 'search/',
  home: 'home/',
  tmdb: 'tmdb/',
  details: 'details/',
  play: 'play/',
  stream: 'stream/',
  miraculous: 'miraculous/',
} as const;

export const PURGE_SCOPES = ['all', ...Object.keys(PURGE_PREFIXES)] as readonly string[];

export interface PurgeResult {
  deleted: number;
  missing: number;
  failed: number;
  remaining: number;
}

export async function purgeCache(scope: string, env: Env): Promise<PurgeResult | null> {
  if (!PURGE_SCOPES.includes(scope)) return null;
  const prefix = scope === 'all' ? null : PURGE_PREFIXES[scope as keyof typeof PURGE_PREFIXES];
  const rows = prefix
    ? (
        await env.DB.prepare('SELECT key FROM cache_keys WHERE key LIKE ? ORDER BY key LIMIT 500')
          .bind(prefix + '%')
          .all<{ key: string }>()
      ).results
    : (await env.DB.prepare('SELECT key FROM cache_keys ORDER BY key LIMIT 500').all<{ key: string }>()).results;

  let deleted = 0;
  let missing = 0;
  let failed = 0;
  const processed: string[] = [];
  for (const row of rows) {
    try {
      const ok = await caches.default.delete(cacheRequest(row.key));
      if (ok) deleted++;
      else missing++;
      processed.push(row.key);
    } catch {
      failed++;
    }
  }
  for (let i = 0; i < processed.length; i += 90) {
    const chunk = processed.slice(i, i + 90);
    const marks = chunk.map(() => '?').join(',');
    await env.DB.prepare(`DELETE FROM cache_keys WHERE key IN (${marks})`).bind(...chunk).run();
  }
  const remainingRow = prefix
    ? await env.DB.prepare('SELECT COUNT(*) c FROM cache_keys WHERE key LIKE ?').bind(prefix + '%').first<{ c: number }>()
    : await env.DB.prepare('SELECT COUNT(*) c FROM cache_keys').first<{ c: number }>();
  return { deleted, missing, failed, remaining: remainingRow?.c ?? 0 };
}
