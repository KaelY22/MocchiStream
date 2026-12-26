import type { Env } from '../env';

export async function rateLimit(
  env: Env,
  request: Request,
  bucket: string,
  limit: number,
  windowSec: number,
): Promise<boolean> {
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Math.floor(Date.now() / 1000);
    const windowStart = now - (now % windowSec);
    const key = `${bucket}:${ip}`;
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, attempts) VALUES (?, ?, 1)
       ON CONFLICT(key, window_start) DO UPDATE SET attempts = attempts + 1
       RETURNING attempts`,
    )
      .bind(key, windowStart)
      .first<{ attempts: number }>();
    return (row?.attempts ?? 1) <= limit;
  } catch {
    return true;
  }
}
