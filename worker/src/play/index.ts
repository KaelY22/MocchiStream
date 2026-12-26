import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { parseIntStrict } from '../lib/validate';
import { fetchMiraculousManifest } from './miraculous';
import { handlePlay } from './play';
import { handleProxy } from './proxy';
import { handleStreamResolve } from './stream';
import { resolveTelegram } from './telegram';

export const playRoutes = new Hono<AppEnv>();

function isBypass(url: URL): boolean {
  return url.searchParams.get('nocache') === '1' || url.searchParams.get('trace') === '1';
}

playRoutes.get('/play', async (c) => {
  const url = new URL(c.req.url);
  try {
    const outcome = await handlePlay(url, c.env);
    if (outcome.status === 400) return c.json(outcome.body, 400);
    return c.json(outcome.body, 200);
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Error' }, 200);
  }
});

playRoutes.get('/miraculous', async (c) => {
  const url = new URL(c.req.url);
  const season = parseIntStrict(url.searchParams.get('season') ?? '');
  const episode = parseIntStrict(url.searchParams.get('episode') ?? '');
  if (!season || !episode) return c.json({ error: 'Faltan season/episode' }, 400);
  try {
    const manifest = await fetchMiraculousManifest(c.env, season, episode, isBypass(url));
    if (!manifest) return c.json({ error: 'No disponible' }, 502);
    return new Response(manifest, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return c.json({ error: 'No disponible' }, 502);
  }
});

playRoutes.get('/stream', async (c) => {
  const url = new URL(c.req.url);
  const target = url.searchParams.get('url');
  if (!target) return c.json({ error: 'Falta url' }, 400);
  try {
    return c.json(await handleStreamResolve(target, c.env, isBypass(url)));
  } catch {
    return c.json({ ok: false }, 200);
  }
});

playRoutes.get('/proxy', async (c) => {
  const url = new URL(c.req.url);
  const target = url.searchParams.get('url');
  if (!target) return c.json({ error: 'Falta url' }, 400);
  try {
    return await handleProxy(target, url.searchParams.get('ref') || '', c.req.header('Range') || '');
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Error' }, 502);
  }
});

playRoutes.get('/tg-download', async (c) => {
  const url = new URL(c.req.url);
  const tg = url.searchParams.get('url');
  if (!tg || !/^https?:\/\/t\.me\//i.test(tg)) return c.json({ error: 'URL inválida' }, 400);
  try {
    const cdn = await resolveTelegram(tg, c.env);
    if (!cdn) return c.json({ ok: false });
    return c.json({ ok: true, url: cdn });
  } catch {
    return c.json({ ok: false });
  }
});
