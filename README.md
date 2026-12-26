# MocchiStream

Streaming personal de películas, series y anime. Catálogo desde TMDB, cuentas propias con sincronización de biblioteca, playlists editoriales y reproducción desde fuentes scrapeadas.

## Stack

- **web/** — Vite 8 + React 19 + TypeScript, SPA con React Router 7 (`BrowserRouter`), hls.js y StreamSaver.
- **worker/** — Cloudflare Worker con Hono 5 + D1 (catálogo, auth, sync, playlists, admin y reproducción).
- Raíz — npm workspaces + oxlint.

## Comandos

```bash
npm install
npm run dev:web       # Vite en local
npm run dev:worker    # wrangler dev en local
npm run typecheck
npm run lint
npm run build         # build de web a web/dist
npm run deploy:web    # build + wrangler pages deploy mocchi-stream
npm run deploy:worker # wrangler deploy del Worker
npm run db:migrate    # migraciones D1 remotas
```

Deploys: Pages necesita `CLOUDFLARE_EMAIL` y `CLOUDFLARE_API_KEY` (Global API Key) en el entorno; ver `~/Proyectos/config/auth.md` (no versionado). Wrangler invocado por los scripts de workspace (`node_modules/.bin/wrangler`).

## Estructura

```
web/       frontend SPA (Vite)
  src/lib/       api, auth, library, download, format, types
  src/pages/     Home, Explore, Detail, Watch, Library, Playlists, Login, Account, Admin
  src/components/ Header, Footer, MediaCard, MediaRow, Player, Icons, Toaster
  public/        _redirects, _headers, manifest, sw.js, iconos, fuentes, saver/
worker/    Cloudflare Worker
  src/routes/    catalog, auth, sync, playlists, admin
  src/play/      motor de reproducción (scrapers, extractores, proxy)
  src/lib/       tmdb, cache, auth, security, validate, rate-limit
  migrations/    D1 (0001_init.sql)
```

## Rutas del frontend

`/` · `/explorar` · `/detalle/:type/:id` · `/ver/:type/:id?season=&episode=` · `/biblioteca/favoritos|ver-despues|historial` · `/playlists` · `/playlist/:id` · `/entrar` · `/cuenta` · `/admin`

Las rutas antiguas `.html` redirigen a las nuevas (ver `web/src/App.tsx`).

## API

Base: `https://mocchistream.kael-iv22.workers.dev/api` (configurable con `VITE_API_BASE`).

- Catálogo: `GET /health`, `/sections`, `/sections/:slug?page=`, `/search?q=`, `/details?id=&type=`, `/season?id=&season=`
- Auth: `POST /register`, `/login`, `/logout`, `/password`; `GET /me` (Bearer)
- Sync: `GET /all`; `POST|DELETE /favorites`, `/watch-later`, `/history` (Bearer)
- Playlists públicas: `GET /playlists`, `/playlists/:id`
- Admin (Bearer admin): `GET /stats`, `POST /cache/purge`; CRUD `/playlists`, `/playlists/:id`, `/playlists/:id/items`; `PUT /download-links` (admin o `X-Bot-Secret`)
- Reproducción: ver sección de reproducción en el Worker (`/play`, `/stream`, `/proxy`, ...)

## Cuentas

El primer admin se registra con usuario reservado (`ADMIN_USERNAME`, por defecto `kael`) y `adminPassword` igual al secreto `ADMIN_PASSWORD` del Worker. Sesiones de 30 días; contraseñas PBKDF2-SHA256 (100000 iteraciones). La cuenta admin `Kael` ya está registrada.

Las listas (favoritos, ver después, historial) viven en localStorage y se sincronizan al iniciar sesión.

## Estado (12-26)

V2 desplegada y evaluada por Kael (8/10). Reproducción directa verificada para Miraculous (HLS) y anime vía Mixdrop/YourUpload (MP4); películas vía PelisPedia caen a iframe porque fastream bloquea el egress de Cloudflare Workers. Detalle completo de scraping, hosts y pendientes en `AGENTS.md`.

## Secretos del Worker

`TMDB_KEY`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `TG_BOT_SECRET`. Se configuran con `wrangler secret put` (nunca en el repo).
