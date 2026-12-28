import type { Env } from '../env';
import { assertSafeUrl } from '../lib/security';
import { STREAM_ALLOWED_HOSTS } from './hosts';
import type { StreamResult } from './util';

const HEARTBEAT_TTL_MS = 180000;
const CALL_TIMEOUT_MS = 9000;
const VIDEO_EXTS = ['.mp4', '.m4v', '.webm', '.mkv', '.mov'];
const encoder = new TextEncoder();

export function neonVideoNameValid(raw: unknown): string | null {
  const name = String(raw ?? '');
  if (!name || name.length > 200) return null;
  if (name.startsWith('.') || name.endsWith('.')) return null;
  if (/[/\\\0]/.test(name) || name.includes('..')) return null;
  const lower = name.toLowerCase();
  if (!VIDEO_EXTS.some((ext) => lower.endsWith(ext))) return null;
  return name;
}

export async function signNeonVideo(env: Env, name: string): Promise<string | null> {
  if (!env.NEON_TOKEN) return null;
  if (!neonVideoNameValid(name)) return null;
  try {
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.NEON_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, encoder.encode('neon-video:' + name));
    return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  } catch {
    return null;
  }
}

export async function verifyNeonVideo(env: Env, name: string, sig: string): Promise<boolean> {
  if (!/^[0-9a-f]{32}$/.test(sig)) return false;
  const expected = await signNeonVideo(env, name);
  if (!expected) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export async function neonVideoUrl(env: Env, origin: string, name: string): Promise<string | null> {
  const sig = await signNeonVideo(env, name);
  if (!sig) return null;
  return `${origin}/api/neon/video/${encodeURIComponent(name)}?k=${sig}`;
}

export async function neonOrigin(env: Env): Promise<string | null> {
  const state = await neonState(env).catch(() => null);
  if (!state) return null;
  if (Date.now() - state.updatedAt > HEARTBEAT_TTL_MS) return null;
  return neonUrlValid(state.url);
}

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
  const origin = await neonOrigin(env);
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
