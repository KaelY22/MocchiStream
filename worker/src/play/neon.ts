import type { Env } from '../env';
import { assertSafeUrl } from '../lib/security';
import { STREAM_ALLOWED_HOSTS } from './hosts';
import type { StreamResult } from './util';

const HEARTBEAT_TTL_MS = 180000;
const CALL_TIMEOUT_MS = 9000;

export function neonUrlValid(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== '443') return null;
  if (!/^[a-z0-9-]+\.trycloudflare\.com$/i.test(u.hostname)) return null;
  return u.origin;
}

export async function saveNeonState(url: string, env: Env): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO neon_state (id, url, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET url = excluded.url, updated_at = excluded.updated_at',
  )
    .bind(url, Date.now())
    .run();
}

export async function neonState(env: Env): Promise<{ url: string; updatedAt: number } | null> {
  const row = await env.DB.prepare('SELECT url, updated_at FROM neon_state WHERE id = 1').first<{
    url: string;
    updated_at: number;
  }>();
  if (!row) return null;
  return { url: row.url, updatedAt: row.updated_at };
}

export async function neonResolve(env: Env, embeds: string[], deadline: number): Promise<StreamResult | null> {
  if (!env.NEON_TOKEN || !embeds.length) return null;
  const state = await neonState(env).catch(() => null);
  if (!state) return null;
  if (Date.now() - state.updatedAt > HEARTBEAT_TTL_MS) return null;
  const origin = neonUrlValid(state.url);
  if (!origin) return null;
  const timeout = Math.min(CALL_TIMEOUT_MS, Math.max(1500, deadline - Date.now()));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(origin + '/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Neon-Token': env.NEON_TOKEN },
      body: JSON.stringify({ embeds: embeds.slice(0, 6), timeoutMs: timeout }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      type?: string;
      url?: string;
      referer?: string;
      sourceUrl?: string;
    };
    if (!data || data.ok !== true || !data.url) return null;
    if (data.type !== 'hls' && data.type !== 'mp4') return null;
    const safe = assertSafeUrl(data.url, STREAM_ALLOWED_HOSTS);
    if (!safe) return null;
    const out: StreamResult = { type: data.type, url: safe.href, direct: true };
    if (data.referer) out.referer = data.referer;
    if (data.sourceUrl) out.sourceUrl = data.sourceUrl;
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
