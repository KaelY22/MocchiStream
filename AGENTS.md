# MocchiStream

Streaming personal de películas, series y anime (solo anime de Monoschinos para series anime). Catálogo TMDB, cuentas propias, sync de biblioteca, playlists editoriales y reproducción con scrapers + proxy propios.

## STATUS (2026-12-26)

- **V2 rework completo y desplegado**: reescritura total de frontend y backend. v1 quedó en el tag `v1-legacy` (referencia temporal en `/tmp/opencode/ms/v1-ref/`; memoria vieja con `git show v1-legacy:AGENTS.md`).
- **Kael probó la V2 y le dio 8/10 (12-26)**. Único pendiente real: **reparar el scraping de fuentes**; el resto queda cerrado salvo features futuras.
- D1 remota limpiada 12-26: se conservaron `playlists` (8) y `playlist_items` (44); se borraron cuentas/sesiones/listas/historial/cachés viejas. Migraciones aplicadas: `0001_init.sql` (users, sessions, user_lists, user_history, rate_limits, cache_keys, download_links) y `0002_playlists.sql` (playlists, playlist_items con `IF NOT EXISTS`).
- **Admin registrado**: usuario `Kael` (id 2, `is_admin=1`, creado 12-26 16:15 UTC) con la clave `ADMIN_PASSWORD` del Worker. Se puede entrar en `/admin`.
- **Deploy actual (12-26)**: Worker version `ade447cb-658d-4859-9129-2234019f9cd7`; Pages deployment `47cd37d9` (assets `index-D9bV4IQD.js` / `index-BuFdx6ex.css`, SW `mocchi-v2-3`). Live: `https://mocchi-stream.pages.dev` · API `https://mocchistream.kael-iv22.workers.dev/api`.
- Verificado en vivo: `/api/health` 2.0.0; catálogo/búsqueda/detalles/temporada; playlists (8); registro/login/logout/me; sync; admin/stats/cache/playlists; rutas SPA + redirects `.html`; headers (sin `X-Frame-Options`); `/api/play` Shrek → iframe PelisPedia; Black Clover s1e182 → mp4 directo Mixdrop; `/api/miraculous` HLS directo.
- **Fix auth 12-26**: PBKDF2 310k daba HTTP 500 en producción (excede el límite de CPU de Workers free); bajado a **100000** (`PBKDF2_ITERATIONS = 100000`, igual que v1) y `DUMMY_HASH` regenerado a 100k. Registro/login probados en vivo (201/401) y usuario de prueba borrado.
- **Fixes del revisor aplicados**: migración 0002; tombstones + cola serializada en `library.ts` (sync propaga borrados, sin resurrecciones); `auth.tsx` sincroniza al montar con token guardado; `WatchPage` ignora respuestas viejas de `api.stream`; `removeHistory` limpia pendientes por temporada; descarga HLS escribe el segmento completo antes de `writer.write`; auth con hash dummy (sin timing enumeration) y rate-limit en `/auth/password`; `fetchSafe` con allowlist en redirects de extractores/engine; `IFRAME_HOSTS` valida iframes; proxy limita manifiestos a 2 MiB y valida `ref`.
- **Límite de scraping conocido**: **fastream bloquea el egress de Cloudflare Workers** (tokens generados o usados por el Worker dan 403). Por eso PelisPedia/películas caen a iframe sandbox; animes con Mixdrop/YourUpload sí resuelven directo.

## STACK V2

- Monorepo npm workspaces: `web/` (Vite 8 + React 19 + TypeScript + react-router 7 `BrowserRouter` SPA + hls.js + streamsaver; oxlint en raíz) y `worker/` (TypeScript + Hono 5 + wrangler 4, D1).
- Rutas `web/`: `/`, `/explorar`, `/detalle/:type/:id`, `/ver/:type/:id?season=&episode=`, `/biblioteca/{favoritos,ver-despues,historial}`, `/playlists`, `/playlist/:id`, `/entrar`, `/cuenta`, `/admin`, 404 propio. Las rutas viejas `.html` redirigen en `web/src/App.tsx` (`LegacyRedirect`).
- `web/public/_redirects`: `/* /index.html 200`. `_headers`: sin `X-Frame-Options` (StreamSaver usa iframe oculto hacia `/saver/mitm.html`).
- `web/public/sw.js`: cache shell `mocchi-v2-3`; **subir la versión del cache en cada deploy de frontend**.
- API base frontend: `VITE_API_BASE` o `https://mocchistream.kael-iv22.workers.dev/api`.
- Diseño «Editorial nocturne cinema» de `diseniador`: base `#0b0812`, acento `#bd92ff`, Instrument Sans (UI) + Instrument Serif (display, regular/italic) locales en `web/public/fonts/`; hero full-bleed alineado a la grid 1400px, botones lilac sólidos, bordes hairline, cards 11px, tabs segmentados, bottom sheet de ajustes del player en móvil; `prefers-reduced-motion` respetado.

## WORKER

- Rutas montadas en `/api`: `catalog`, `auth`, `sync`, `playlists`, `admin`, `play` (`/play`, `/stream`, `/proxy`, `/miraculous`, `/tg-download`).
- **Auth**: PBKDF2-SHA256 100000 (`pbkdf2$100000$salt$hash`), sesión token aleatorio guardado como SHA-256 en `sessions.token_hash`, 30 días. Registro del usuario reservado `ADMIN_USERNAME` (default `kael`, case-insensitive) requiere `adminPassword` igual a `ADMIN_PASSWORD`; si no, 403. Login compara contra hash real o `DUMMY_HASH` (sin enumeración por tiempo). `/auth/password` requiere Bearer, rate-limit y cierra otras sesiones.
- **Admin API**: Bearer de sesión admin (sin `X-Admin-Password`), salvo `PUT /api/admin/download-links` que acepta `X-Bot-Secret` (compat bot Telegram). `GET /admin/stats`, `POST /admin/cache/purge`, CRUD `/admin/playlists`, `POST /admin/playlists/:id/items`, `DELETE /admin/playlists/:id/items/:rowId`.
- **Sync**: `GET /api/sync/all` → `{favorites, watch_later, history}`; `POST|DELETE /api/sync/{favorites,watch-later,history}`. Historial por ítem/temporada/episodio; progress/position/duration.
- **Caché D1** `cache_keys` prefijos/versiones: `home/v11/`, `search/v10/`, `details/v3/`, `tmdb/`, `play/v2/`, `stream/v2/`, `miraculous/*/v2`, `tg/v1/`. Cron `0 */6 * * *`: calienta las 3 primeras secciones de home, limpia sesiones expiradas y rate_limits viejos.
- **Reproducción (`worker/src/play/`)**:
  - `GET /api/play?title=&year=&type=&season=&episode=&anime=&id=&nodirect=`: enlace Telegram en `download_links` (solo `id` numérico y sin `nodirect`) → Miraculous directo (item 65334 o título `/miraculous/i` + tv + season/episode, sin `nodirect`) → scrape en paralelo de sitios ordenado por `FAST_PRIORITY`, top 4 embeds resueltos con deadline (22s tv / 18s movie, 8s por embed). `nocache=1`/`trace=1` saltan caché y escrituras. Éxito `{ok:true,type:'hls'|'mp4',url,referer,sourceUrl,direct}`; fallback `{ok:false,iframe}`; si no `{ok:false}`.
  - `GET /api/stream?url=`: resuelve un embed (caché `stream/v2/`, 15s, 4 intentos; verifica HLS cacheado).
  - `GET /api/proxy?url=&ref=`: allowlist estricta (`STREAM_ALLOWED_HOSTS`), `fetchSafe` con validación por hop; si es `.m3u8/.m3u` absolutiza `URI="..."` y variantes/segmentos, devuelve `#EXTM3U` con CORS; medios con Range; HTML-200 → 502; manifiestos cap 2 MiB; `ref` validado contra allowlists.
  - `GET /api/miraculous?season=&episode=`: PHPSESSID handshake, master HLS absolutizado **sin `CODECS`**; `GET /api/tg-download?url=https://t.me/...`: vía `telesco.pe`, `tg/v1/`.
  - **Sitios** (`sites.ts`): PelisPedia (`pelispedia.is/mov/ink`, embeds `fastream.to`), SeriesMetro, Monoschinos (`monoschinos.st`, anime), PelisPlusHD (`pelisplushd.bz`, embeds embed69; episodios por `data-endpoint` JSON), Miraculous. TMDB `alternative_titles` para anime (prioridad JP, MX, ES, US, AR, CO, CL, PE).
  - **Extractores** (`extractors.ts`): Doodstream, Byse, StreamTape, StreamWish/hglink, Filemoon, Vidhide, Mixdrop, Voe, Hqq, Mp4upload, YourUpload, Embed69 (nuevo AES-CBC: `LINK_CHALLENGE`+`LINK_SALT` → SHA-256 → AES-256-CBC, IV prefijo; fallback POW viejo). Fastream no tiene extractor dedicado: cae en `extractOnce` + `unpackPacker` + `findStreamUrl`.
  - `verifyStream`: MP4 por magic bytes/Content-Type con Range 0-1023; HLS por manifiesto y velocidad del primer segmento (≥50 KB/s en ~2.5s); reintento de host vimeos `p3`/`p2`.
- Secretos del Worker: `TMDB_KEY`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`, `TG_BOT_SECRET` (existentes en `mocchistream`, no están en auth.md).
- **Deploy Worker**: `npm run deploy:worker` (desde raíz, usa wrangler del workspace). Env: `CLOUDFLARE_EMAIL=kael.iv22@gmail.com` y `CLOUDFLARE_API_KEY=$(grep -m1 '^cfk_' ~/Proyectos/config/auth.md | tr -d '\r\n')` (el número de línea de la key en auth.md cambia; **no usar `sed -n '60p'`**; nunca imprimir la key). `wrangler tail` falla con Global API Key (9106), usar dashboard/observability si hace falta.
- **Deploy Pages**: `npm run deploy:web` (build + `wrangler pages deploy web/dist --project-name mocchi-stream`, **sin `--branch`**). D1: `npm run db:migrate`.

## FRONTEND

- `web/src/lib/api.ts`: cliente con `API_BASE`; token en `localStorage` (`mocchi:token`). `library.ts`: listas locales `mocchi:lib:favs|watch|history:v1`, tombstones `mocchi:lib:tombs:v1`, cola `mutationChain`, merge/adopción al iniciar sesión (`syncLibrary`), push de historial debounce 12s + flush, limpieza de borrados. `auth.tsx`: `AuthProvider` con `me()` + `syncLibrary()` al montar, login/register/logout, cambio de contraseña.
- `Player.tsx`: `<video controls>` nativo + barra propia (back, título, descarga, PiP, ajustes velocidad/calidad HLS; bottom sheet móvil). hls.js por dynamic import. `stream.direct` va sin proxy; si no, `rewrite` manda manifiestos/segmentos por `/api/proxy`; APIs `/api/...` siempre directo. Manifest `/api/miraculous` se marca directo y el Player no reescribe sus URLs. Fallback iframe sandbox `allow-scripts allow-forms allow-popups allow-presentation allow-downloads` (sin `allow-same-origin`) + aviso «Estamos migrando a fuentes limpias».
- `WatchPage.tsx`: ruta `/ver/...` oculta header/footer; retry directo → `nodirect=1` → `/api/stream` → error; historial al reproducir; guarda progreso cada ~3s; overlay siguiente episodio al terminar; secuencia `playSeqRef` evita respuestas viejas.
- `download.ts`: StreamSaver con `streamSaver.mitm='/saver/mitm.html'`; MP4 por stream directo o proxy; HLS elige variante mayor BANDWIDTH, rechaza `#EXT-X-KEY`/`MAP`/`BYTERANGE`; manifiestos `/api/...` directo y resto por proxy; bufferea segmento completo antes de escribir y aborta en error.
- `AdminPage.tsx` (`/admin`): guard admin; pestañas Playlists (CRUD + añadir títulos vía `/api/search`), Estadísticas y Caché (purga por scope).

## ESTADO DEL SCRAPING (12-26) — PENDIENTE

Probado en vivo contra el Worker y con requests directas desde el laptop. Lo que funciona se verificó con URL real; lo demás cae a iframe o `{ok:false}`.

### Sitios

- **Miraculous — FUNCIONA DIRECTO (HLS)**: `GET /api/miraculous?season=1&episode=1` devuelve 200, ~2060 B, `#EXTM3U` con 10 `EXT-X-MEDIA` absolutos en `ep-distribution.miraculous.to` y sin `CODECS`; el player reproduce. Cubre item 65334 o cualquier tv con título `/miraculous/i`.
- **PelisPedia — BLOQUEADO por fastream, cae a iframe**: todos los embeds son wrapper `https://pelispedia.is/?trembed=...` que contiene `https://fastream.to/embed-<code>.html`; la página de fastream trae JS empaquetado `eval(function(p,a,c,k,e,d)...)` que al desempacar da un master `https://s40.fastream.to/hls2/.../master.m3u8?t=...&s=...&e=43200`. Desde el laptop (curl/WARP o ISP) el master responde 200 y HLS verifica (~494 KB/s), sin cookie ni referer obligatorio. **Desde Cloudflare Worker**: tokens obtenidos por el Worker y fetches del Worker al master dan **403** (probado `/api/play` y `/api/proxy` con URL fresca, con y sin ref); por eso se desactivó el atajo directo de fastream (el intento anterior daba `manifestLoadError` en el navegador porque el token del Worker no sirve) y se volvió a rankear el wrapper como iframe. Los demás sitios de películas suelen usar fastream → fallback iframe PelisPedia.
- **PelisPlusHD — parcial, usualmente iframe/`{ok:false}`**: embed69 desencripta a embeds internos (vidhigh / voe / hglink / uqload). Vidhigh solo entrega metadata (su `/api/stream` no da sources sin tracking cifrado cliente); Voe tiene gate altcha; Hglink ofusca `main.js`; `uqload.vc` está muerto. Episodios de series se resuelven por `data-endpoint` con `X-Requested-With: XMLHttpRequest` → JSON `servers[].url` + `data.html`.
- **Monoschinos (anime) — parcial**: Mixdrop sí funciona directo (Black Clover s1e182 → `https://usx2f826m.mxcontent.net/v2/<code>.mp4?...`, referer `mixdrop.top`); YourUpload también (Black Clover s1e170 → `vidcache.net:8161/...mp4`). Otros embeds: Voe (altcha), mp4upload (páginas «Video removed»), uqload.vc (muerto), vembed/fviplions (muertos), Doodstream/sfastwish (block/redirect), ok.ru (iframe; Naruto s1e1 cae a `ok.ru/videoembed/...`).
- **Byse — bloqueado**: SPA nueva `ahetxy.org/oe6/{code}`; playback y settings responden 403 (restricción de dominio/captcha/fingerprint). Siempre iframe/`{ok:false}`.
- **PelísPlusHD / SeriesMetro / PelisPedia**: hosts de sitios en `SITE_ALLOWED_HOSTS` (`pelispedia.is/mov/ink`, `seriesmetro.net`, `monoschinos.st`, `pelisplushd.bz`, `miraculous.to`); SeriesMetro no tiene verificación directa documentada más allá del flujo portado.

### Extractores

- **Verificados en vivo**: Fastream (desempaquetando el JS; solo sirve fuera del egress del Worker), Mixdrop (`mxcontent.net` / `mixdroop.net`, URLs protocol-relative), Embed69 (nuevo AES-CBC verificado en página real; los links internos dependen del host), YourUpload (mp4 directo).
- **Portados de v1, no resolubles hoy**: Doodstream, Byse (403), StreamTape, StreamWish/hglink (nueva ofuscación), Filemoon, Vidhide, Voe (altcha → null), Hqq, Mp4upload (parser arreglado; embeds removidos → null).
- **Bugs históricos corregidos en el port**: mp4upload URL raíz falsa (`findStreamUrl` matcheaba `.mp4` dentro del dominio; ahora boundary + host excluido); Embed69 clave nueva; PelisPedia iframes `data-src`; Mixdrop `mxcontent.net`/`mixdroop.net` + protocol-relative; VoE altcha detectado.
- **Allowlists** (`hosts.ts`): `STREAM_ALLOWED_HOSTS` incluye `mxcontent.net`, `mixdroop.net`, `ahetxy.org`, `bysekoze.com`, `vidhigh-*`, `doodcdn.*`, `miraculous.to`, `fastream.to`, `ep-distribution.miraculous.to`, etc.; `IFRAME_HOSTS` incluye pelispedia/seriesmetro/monoschinos/fastream/mp4upload/streamtape/streamwish/doodstream/luluvid/yourupload/vidcache/hqq/vimeos/filemoon/dramiyos/cloudatacdn/pelisplushd; `firstIframe` solo se devuelve si `assertSafeUrl(u, IFRAME_HOSTS)` pasa. `FAST_PRIORITY`: mixdrop, embed69, vimeos, mp4upload, doodstream, byse, streamtape, streamwish/hglink, filemoon, vidhide, luluvid, hqq, yourupload, goodstream, voe, uqload (fastream no está en la lista: su wrapper queda como iframe).

### Ideas / siguientes pasos para scraping

- Alternativa para fastream: probar si algún subdominio/edge de fastream no bloquea CF, usar un relay/egress distinto para los fetches de embed/master (no hay en este Worker), o aceptar iframe para películas hasta encontrar sitios con hosts resolubles.
- Añadir sitios nuevos con hosts que ya funcionan (Mixdrop/YourUpload/Embed69 directo): buscar catálogos de películas/series con esos players y agregarlos a `SITES` + allowlists + `FAST_PRIORITY`.
- Revisar Voe altcha, Doodstream y StreamWish/hglink cuando cambien sus esquemas; Vidhigh requiere implementar su cifrado de tracking; Byse necesita resolver su SPA/fingerprint (o descartarlo).
- Repetir pruebas de `/api/play`, `/api/stream`, `/api/proxy` tras cada cambio; no confiar en status 200 (HTML de error/ads): `verifyStream` exige manifiesto/velocidad.
- `ok.ru` sigue como iframe permitido; no hay extractor directo.

## LECCIONES / PITFALLS

- StreamSaver 2.0.6 crea un iframe oculto; **no poner `X-Frame-Options: DENY`** en `_headers`.
- HLS de Miraculous: quitar `CODECS="..."` del master y absolutizar `URI="..."`; sin eso falla el playback.
- El proxy debe absolutizar todas las URIs del m3u8 (incluidas claves/init) y permitir solo hosts de la allowlist; `/proxy` sin allowlist es SSRF.
- `verifyStream` en HLS requiere velocidad real del primer segmento; no confiar solo en status 200.
- El botón de descarga usa el mismo stream resuelto; manifest `/api/miraculous?...` se pide directo (no por `/api/proxy`); HLS con `#EXT-X-KEY`/`MAP`/`BYTERANGE` se rechaza.
- D1 remota conservó `playlists`/`playlist_items` con su esquema v1; no recrearlas con otro esquema (0002 usa `IF NOT EXISTS`).
- PBKDF2 >100k en Workers free da 500; mantener `PBKDF2_ITERATIONS = 100000` y `DUMMY_HASH` a 100k.
- `auth.md` mueve líneas: extraer la Global API Key con regex `^cfk_`, nunca por número de línea.
- Un intento de forzar fastream directo en el Worker se revirtió: el token del Worker da 403 en el navegador (`manifestLoadError`). No reactivar sin resolver el egress.
- `wrangler tail` no funciona con Global API Key (error 9106); usar observability del dashboard si hay que depurar.

## PENDIENTES

- **Scraping**: único pendiente grande (ver sección anterior).
- Features futuras: mejoras del bot Telegram (aparte; compat `tg-download`/`download_links` se mantiene).
