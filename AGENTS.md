# MocchiStream

Streaming personal de películas, series y anime (solo anime de Monoschinos para series anime). Catálogo TMDB, cuentas propias, sync de biblioteca, playlists editoriales y reproducción con scrapers + proxy propios.

## STATUS (2026-12-26)

- **V2 rework en curso**: reescritura completa de frontend y backend. v1 quedó en el tag `v1-legacy` y copia de referencia en `/tmp/opencode/ms/v1-ref/` (temporal).
- D1 remota limpiada 12-26: se conservaron `playlists` (8) y `playlist_items` (44); se borraron cuentas, sesiones, listas, historial, cachés viejas; `worker/migrations/0001_init.sql` aplicada (users, sessions, user_lists, user_history, rate_limits, cache_keys, download_links).
- **V2 desplegado y verificado en vivo (12-26)**: Worker version `ade447cb-658d-4859-9129-2234019f9cd7`; Pages deployment `47cd37d9` (assets `index-D9bV4IQD.js` / `index-BuFdx6ex.css`, SW `mocchi-v2-3`). `/api/health` 2.0.0, catálogo/búsqueda/detalles/temporada, playlists (8), auth/sync/admin probados; `/api/play` Shrek cae a iframe PelisPedia, Black Clover s1e182 resuelve mp4 directo de Mixdrop. Commit `ce5dc50` + deploy final. **Fix auth 12-26**: PBKDF2 310k daba 500 en producción (excede límite del Worker); bajado a 100k (`PBKDF2_ITERATIONS = 100000`, igual que v1) + `DUMMY_HASH` regenerado; registro/login probados en vivo (201/401) y usuario de prueba borrado.
- Fixes del revisor aplicados (12-26): migración `0002_playlists.sql` (tablas playlists/playlist_items con `IF NOT EXISTS`, aplicada remota), tombstones y cola serializada en `library.ts` (sync propaga borrados, sin resurrecciones), `auth.tsx` sincroniza al montar con token guardado, `WatchPage` ignora respuestas viejas de `api.stream`, `removeHistory` limpia pendientes por temporada, descarga HLS escribe el segmento completo antes de `writer.write`, auth con hash dummy (sin timing enumeration) y rate-limit en `/auth/password`, `fetchSafe` con allowlist en redirects de extractores/engine, allowlist de iframes (`IFRAME_HOSTS`), proxy limita manifiestos a 2 MiB y valida `ref`.
- Límite conocido: **fastream bloquea egress de Cloudflare Workers** (los tokens generados por el Worker dan 403); por eso `/api/play` de PelisPedia/películas cae a iframe. Animes con mixdrop/yourupload sí resuelven directo.
- Repositorio: `KaelY22/MocchiStream`. Producción: https://mocchi-stream.pages.dev · API https://mocchistream.kael-iv22.workers.dev/api.

## STACK V2

- Monorepo npm workspaces: `web/` (Vite 8 + React 19 + TypeScript + react-router 7 `BrowserRouter` SPA + hls.js + streamsaver; oxlint en raíz) y `worker/` (TypeScript + Hono 5 + wrangler 4, D1).
- `web/` rutas: `/`, `/explorar`, `/detalle/:type/:id`, `/ver/:type/:id?season=&episode=`, `/biblioteca/{favoritos,ver-despues,historial}`, `/playlists`, `/playlist/:id`, `/entrar`, `/cuenta`, `/admin`; 404 propio. Las rutas viejas `.html` redirigen en `web/src/App.tsx` (`LegacyRedirect`).
- `web/public/_redirects`: `/* /index.html 200`. `_headers`: sin `X-Frame-Options` (StreamSaver usa iframe oculto hacia `/saver/mitm.html`).
- `web/public/sw.js`: cache shell `mocchi-v2-3`; **subir la versión del cache en cada deploy de frontend**.
- API base en frontend: `VITE_API_BASE` o `https://mocchistream.kael-iv22.workers.dev/api`.
- Paleta: base oscura púrpura (`--bg #0b0812` en el rediseño), `--accent #bd92ff`; tipografía editorial local Instrument Sans (UI) + Instrument Serif (display) en `web/public/fonts/`. Diseño «Editorial nocturne cinema» de `diseniador`: hero full-bleed alineado a la grid, botones lilac sólidos, bordes hairline, cards 11px, settings del player como bottom sheet en móvil (12-26).

## WORKER

- Rutas montadas en `/api`: `catalog`, `auth`, `sync`, `playlists`, `admin` y `play` (`/play`, `/stream`, `/proxy`, `/miraculous`, `/tg-download`).
- Auth: PBKDF2-SHA256 100000 (`pbkdf2$100000$salt$hash`; 310k daba 500 en prod), sesión token aleatorio guardado como SHA-256 en `sessions.token_hash`, 30 días. Registro del usuario reservado `ADMIN_USERNAME` (default `kael`) requiere `adminPassword` igual a `ADMIN_PASSWORD`; si no, 403. `/auth/password` invalida otras sesiones.
- Admin API: Bearer de sesión admin (sin `X-Admin-Password`), salvo `PUT /api/admin/download-links` que acepta `X-Bot-Secret` (compat bot Telegram).
- Sync: `GET /api/sync/all` devuelve `{favorites, watch_later, history}`; `POST|DELETE /api/sync/{favorites,watch-later,history}`. Historial por ítem/temporada/episodio.
- Caché D1 `cache_keys` prefijos/versiones: `home/v11/`, `search/v10/`, `details/v3/`, `tmdb/`, `play/v2/`, `stream/v2/`, `miraculous/*/v2`, `tg/v1/`. Cron `0 */6 * * *`: calienta las 3 primeras secciones de inicio, limpia sesiones expiradas y rate_limits viejos.
- Reproducción (`worker/src/play/`):
  - `GET /play?title=&year=&type=&season=&episode=&anime=&id=&nodirect=`: primero enlace Telegram en `download_links` (solo `itemId` numérico y sin `nodirect`), luego Miraculous directo (item 65334 o título /miraculous/i + tv + season/episode), luego scrape en paralelo de sitios, orden por prioridad de hosts, resuelve top 4 embeds con deadline (22s tv / 18s movie, 8s por embed). Guards `nocache=1`/`trace=1` saltan caché/escrituras.
  - `GET /stream?url=` resuelve un embed; `GET /proxy?url=&ref=` proxy seguro con allowlist (`STREAM_ALLOWED_HOSTS`), absolutiza HLS (incluye atributos `URI="..."`) y soporta Range; `GET /miraculous?season=&episode=` devuelve master HLS absolutizado **sin atributos CODECS**; `GET /tg-download?url=` resuelve video de t.me vía `telesco.pe`.
  - Sitios: `SITES.movies` y `SITES.anime` en `sites.ts` (pelispedia, seriesmetro, monoschinos, pelisplushd, miraculous). Extractores de hosts en `extractors.ts` (doodstream, byse, streamtape, streamwish, filemoon, vidhide, mixdrop, voe, hqq, mp4upload, yourupload, embed69 con decrypt).
  - `verifyStream`: mp4 por magic bytes/Content-Type con Range 0-1023; HLS por manifiesto y velocidad del primer segmento (>=50 KB/s en ~2.5s); reintento de host vimeos `p3`/`p2`.
- Secretos del Worker: `TMDB_KEY`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `TG_BOT_SECRET` (existentes en `mocchistream`, no están en auth.md).
- Deploy Worker: `npm run deploy:worker` (desde raíz, usa wrangler del workspace). Necesita `CLOUDFLARE_EMAIL=kael.iv22@gmail.com` y `CLOUDFLARE_API_KEY` (Global API Key en `~/Proyectos/config/auth.md`).
- Deploy Pages: `npm run deploy:web` (build + `wrangler pages deploy web/dist --project-name mocchi-stream`, **sin `--branch`**). D1: `npm run db:migrate`.

## FRONTEND

- `web/src/lib/api.ts`: cliente con `API_BASE`; `setToken/getToken` en `localStorage` (`mocchi:token`). `library.ts`: listas locales `mocchi:lib:favs:v1`, `mocchi:lib:watch:v1`, `mocchi:lib:history:v1`, merge y adopción al iniciar sesión (`syncLibrary`), push de historial con debounce 12s + flush. `auth.tsx`: `AuthProvider` con `me()` al montar, login/register/logout.
- `Player.tsx`: `<video controls>` nativo + barra propia (back, título, descarga, PiP, ajustes velocidad/calidad HLS). hls.js por dynamic import. URLs directas (`stream.direct`) van sin proxy; si no, se proxean por `/api/proxy` incluyendo manifiestos y segmentos (`rewrite` en xhrSetup/fetchSetup). El manifest `/api/miraculous` se marca directo y el Player no toca sus URLs. Fallback iframe con sandbox `allow-scripts allow-forms allow-popups allow-presentation allow-downloads` (sin `allow-same-origin`) y aviso de fuentes limpias.
- `WatchPage.tsx`: ruta `/ver/...` oculta header/footer; retry directo → `nodirect=1` → `/api/stream` → error; historial al reproducir; guarda progreso cada ~3s; overlay de siguiente episodio al terminar.
- `download.ts`: StreamSaver con `streamSaver.mitm='/saver/mitm.html'`; mp4 por stream directo o proxy; HLS elige variante de mayor BANDWIDTH, rechaza `#EXT-X-KEY`/`MAP`/`BYTERANGE`; manifiestos `/api/...` se piden directo y el resto por proxy.
- `AdminPage.tsx` (`/admin`): solo admin; pestañas Playlists (CRUD + añadir títulos vía `/api/search`), Estadísticas y Caché (purga por scope).

## LECCIONES / PITFALLS

- StreamSaver 2.0.6 crea un iframe oculto; **no poner `X-Frame-Options: DENY`** en `_headers`.
- HLS de Miraculous: quitar `CODECS="..."` del master y absolutizar `URI="..."`; sin eso falla el playback.
- El proxy debe absolutizar todas las URIs del m3u8 (incluidas claves/init) y permitir solo hosts de la allowlist; `/proxy` sin allowlist es SSRF.
- `verifyStream` en HLS requiere velocidad real del primer segmento; no confiar solo en status 200 (los hosts devuelven HTML de error/ads).
- El botón de descarga del player usa el mismo stream resuelto; si el manifest es `/api/miraculous?...` hay que pedirlo directo (no pasarlo por `/api/proxy`).
- En D1 remota las tablas `playlists`/`playlist_items` sobrevivieron a la limpieza de V2 con su esquema v1; no recrearlas.
- Reproducción v1 tenía override de Telegram (`findTelegramDownload`) y limpieza CODECS en Miraculous; portados en V2 (Telegram parkeado para features nuevas, pero compat de links del bot se mantiene).

## PENDIENTES

- Registrar admin `kael` en `/entrar` (Crear cuenta) con `adminPassword` = secreto `ADMIN_PASSWORD` del Worker.
- Features futuras: mejoras del bot Telegram (aparte), reparar sitios/extraer fastream sin egress de CF (PelisPedia hoy iframe).
