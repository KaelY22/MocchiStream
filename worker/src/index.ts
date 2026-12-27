import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv, Env } from './env';
import { cachePutJson } from './lib/cache';
import { HOME_SECTIONS, homeSection } from './lib/tmdb';
import { playRoutes } from './play';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { catalogRoutes } from './routes/catalog';
import { neonRoutes } from './routes/neon';
import { playlistRoutes } from './routes/playlists';
import { syncRoutes } from './routes/sync';

const app = new Hono<AppEnv>();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Bot-Secret'],
    maxAge: 86400,
  }),
);

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Error interno' }, 500);
});

app.notFound((c) => c.json({ error: 'Not Found' }, 404));

app.get('/api/health', (c) => c.json({ ok: true, version: '2.0.0' }));

app.route('/api', catalogRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/sync', syncRoutes);
app.route('/api/playlists', playlistRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/neon', neonRoutes);
app.route('/api', playRoutes);

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext) {
    for (const [slug] of HOME_SECTIONS.slice(0, 3)) {
      try {
        const items = await homeSection(slug, 1, env);
        await cachePutJson(`home/v11/${encodeURIComponent(slug)}/1`, items, 86400, env);
      } catch {}
    }
    try {
      await env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
      await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?')
        .bind(Math.floor(Date.now() / 1000) - 86400)
        .run();
    } catch {}
  },
} satisfies ExportedHandler<Env>;
