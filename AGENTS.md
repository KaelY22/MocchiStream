# MocchiStream

Streaming personal de películas, series y anime (anime de Monoschinos y TioAnime). Catálogo TMDB, cuentas propias, sync de biblioteca, playlists editoriales y reproducción con scrapers + proxy propios.

## STATUS (2026-12-26)

- **V2 rework completo y desplegado**: reescritura total de frontend y backend. v1 quedó en el tag `v1-legacy` (referencia temporal en `/tmp/opencode/ms/v1-ref/`; memoria vieja con `git show v1-legacy:AGENTS.md`).
- **Kael probó la V2 y le dio 8/10 (12-26)**. **Scraping saneado 12-26** (ver `ESTADO DEL SCRAPING`): solo quedan extractores/hosts vivos y funcionales desde el Worker; lo muerto/hard-gated se podó. Pendiente: fuente limpia de películas/series (hoy PelisPedia iframe; PelisPlusHD embed69 hard).
- D1 remota limpiada 12-26: se conservaron `playlists` (8) y `playlist_items` (44); se borraron cuentas/sesiones/listas/historial/cachés viejas. Migraciones aplicadas: `0001_init.sql` (users, sessions, user_lists, user_history, rate_limits, cache_keys, download_links) y `0002_playlists.sql` (playlists, playlist_items con `IF NOT EXISTS`).
- **Admin registrado**: usuario `Kael` (id 2, `is_admin=1`, creado 12-26 16:15 UTC) con la clave `ADMIN_PASSWORD` del Worker. Se puede entrar en `/admin`.
- **Deploy actual (12-28)**: Worker version `ce1bab9e-e4e0-43c2-bb83-f85c7ee18683` (películas propias en Neon: `/api/neon/video/:name`, `neon://` en `download_links`, `/api/admin/neon/files`); Pages deployment `47cd37d9` (assets `index-D9bV4IQD.js` / `index-BuFdx6ex.css`, SW `mocchi-v2-3`; frontend sin cambios desde el scraping pass). Live: `https://mocchi-stream.pages.dev` · API `https://mocchistream.kael-iv22.workers.dev/api`.
- **Películas propias en Neon (12-28)**: Kael puede hospedar sus MP4 en `~/movies` del Daewoo Neon y verlos/descargarlos desde el player por el flujo `download_links` (`neon://<archivo>`), con URL firmada `GET /api/neon/video/:name?k=<hmac>` y streaming Range directo desde el teléfono. Ver sección `NEON SCRAPER`.
- **Neon scraper (12-27)**: workspace `neon/` (Node 24 + esbuild bundle) corre en el Daewoo Neon (Termux, IP de casa) y el Worker le delega la resolución residencial por Cloudflare quick tunnel. Ver sección `NEON SCRAPER`. Pendiente/quirk: fastream empezó a devolver 403 en el m3u8 desde la IP de casa tras las pruebas (~18:25 UTC 12-27) — sospecha de rate-limit temporal; la plomería (heartbeat, resolve, llamada desde Worker con fallback) ya está verificada de punta a punta.
- Verificado en vivo: `/api/health` 2.0.0; catálogo/búsqueda/detalles/temporada; playlists (8); registro/login/logout/me; sync; admin/stats/cache/playlists; rutas SPA + redirects `.html`; headers (sin `X-Frame-Options`); `/api/play` Shrek → iframe PelisPedia; Black Clover s1e1 → YourUpload mp4 y s1e182 → Mixdrop/mp4upload mp4; Cyberpunk Edgerunners s1e1 (TioAnime) → mp4upload mp4; `/api/miraculous` HLS reproducido vía proxy.
- **Fix auth 12-26**: PBKDF2 310k daba HTTP 500 en producción (excede el límite de CPU de Workers free); bajado a **100000** (`PBKDF2_ITERATIONS = 100000`, igual que v1) y `DUMMY_HASH` regenerado a 100k. Registro/login probados en vivo (201/401) y usuario de prueba borrado.
- **Fixes del revisor aplicados**: migración 0002; tombstones + cola serializada en `library.ts` (sync propaga borrados, sin resurrecciones); `auth.tsx` sincroniza al montar con token guardado; `WatchPage` ignora respuestas viejas de `api.stream`; `removeHistory` limpia pendientes por temporada; descarga HLS escribe el segmento completo antes de `writer.write`; auth con hash dummy (sin timing enumeration) y rate-limit en `/auth/password`; `fetchSafe` con allowlist en redirects de extractores/engine; `IFRAME_HOSTS` valida iframes; proxy limita manifiestos a 2 MiB y valida `ref`.
- **Límite de scraping conocido**: **fastream bloquea el egress de Cloudflare Workers** (403) y uqload/savefiles sirven basura a IPs datacenter; por eso PelisPedia/películas caen a iframe sandbox. Animes resuelven directo en Mixdrop/YourUpload/mp4upload (Monoschinos) y TioAnime (YourUpload/mp4upload).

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

## ESTADO DEL SCRAPING (12-26) — SANEADO

Probado en vivo contra el Worker. Solo quedan extractores/hosts verificados o vivos; lo muerto o hard-gated se podó y cae a iframe.

### Sitios (`SITES` en `sites.ts`)

- **Miraculous — FUNCIONA (HLS vía proxy)**: `/api/miraculous?season=&episode=` (PHPSESSID handshake, master sin `CODECS` y `URI` absolutos). Devuelve `{ok:true,type:'hls'}` **sin `direct:true`** → el Player manda manifiesto/variantes/segmentos por `/api/proxy` porque `ep-distribution.miraculous.to` no manda CORS (con `direct:true` hls.js fallaba). Cubre item 65334 o tv con título `/miraculous/i`.
- **PelisPlusHD — embed69, inner hosts hard**: embeds `embed69.org/f/<tt...>` y `/uqlink.php?id=`. `decryptEmbed69Links` (AES-CBC con `LINK_CHALLENGE`+`LINK_SALT` sha256; fallback POW) funciona, pero sus links internos son vidhigh / voe / hglink (hard: vidhigh cifra tracking, voe altcha, hglink SPA js-obfuscator). `resolveEmbed` (depth 0) sigue el iframe de `/uqlink.php` hacia `uqload.vc/e/<id>`. Series por `data-endpoint` JSON con `X-Requested-With: XMLHttpRequest`. Hoy casi siempre `{ok:false}`/iframe.
- **PelisPedia — solo iframe (fastream CF-bloqueado)**: embeds `?trembed=N&trid=&trtype=` → `fastream.to/embed-<code>.html` (packer → `s40.fastream.to/hls2/.../master.m3u8`). Desde laptop 200 y HLS verifica; todo fetch del Worker da **403**. El wrapper queda como iframe sandbox (sin anuncios). Películas hoy = fallback iframe PelisPedia.
- **Monoschinos (anime) — mixdrop, yourupload, mp4upload directos**: episodios `data-player` base64. Cubre `mixdrop.top/e/` (mxcontent mp4), `yourupload.com/embed/` (vidcache `:8161` mp4), `mp4upload.com/embed-`. Resto (bysekoze, voe, savefiles, dsvplay, luluvdo, mega) podado o iframe.
- **TioAnime (anime, añadido 12-26)**: `https://tioanime.com/directorio?q=<q>` (`<article class="anime"><a href="/anime/<slug>">...<h3 class="title">`), episodios `/ver/<slug>-NN` (2 dígitos, `buildTioanimeEpisodeUrl`), embeds en `var videos = [[name,url],...]`; YourUpload y mp4upload resuelven directo; voe/mega quedan iframe.
- **SeriesMetro eliminado**: sin `SITES`, fuera de todas las allowlists.

### Extractores (`extractors.ts`/`engine.ts`)

- **Verificados en vivo (Worker)**: `extractMixdrop` (`*.mxcontent.net/v2/...` mp4, URLs protocol-relative), `extractYourUpload` (`og:video` → `vidcache.net:8161` mp4), `extractMp4upload` (`<video src="https://aN.mp4upload.com:183/...">`), `decryptEmbed69Links` (inner sigue hard).
- **Portados, sin embed vivo hoy**: `extractStreamTape`, `extractVidhide` (hosts vivos), `verifyWithVimeosRewrite` (p3/p2.vimeos.zip).
- **Eliminados 12-26**: Doodstream (Turnstile), Byse/filemoon (SPA nueva + attestation ECDSA/fingerprint → 403), Voe (altcha), Hqq (migró a 56.com), uqload (Worker datacenter solo recibe playlist promo `strm1.uqload.vc/taunt/promo/master.m3u8`; IP residencial sí trae el real), StreamWish/savefiles family (POST `/dl` devuelve master URL pero el master da 404 desde Worker y laptop), luluvid/luluvdo/dsvplay, goodstream, SeriesMetro.
- **Allowlists** (`hosts.ts`): `STREAM_ALLOWED_HOSTS` solo hosts vivos (vimeos, streamtape*, embed69, vidhide*, mixdrop*, mxcontent, mp4upload, yourupload, vidcache, sitios, miraculous, telegram). `SITE_ALLOWED_HOSTS`: pelispedia.*, monoschinos.st, pelisplushd.bz, miraculous.to, tioanime.com. `IFRAME_HOSTS`: mega.nz, voe.sx, hglink.to, ok.ru, pelispedia.*, monoschinos.st, fastream.to, mp4upload, streamtape*, yourupload, vidcache, vimeos, filemoon.*, pelisplushd.bz. `FAST_PRIORITY`: mixdrop, yourupload, mp4upload, embed69, vimeos, streamtape, vidhide. `firstIframe` valida con `assertSafeUrl(u, IFRAME_HOSTS)`.
- **`findStreamUrl`**: ignora `/taunt/promo/` y hosts `mp4upload.com` (su extractor dedicado usa `<video src>`).

### Límites y siguientes pasos

- Películas: sin fuente scrapeable limpia; PelisPedia cae a iframe fastream (funciona en browser). Buscar catálogo de pelis con mixdrop/mp4upload/yourupload si aparece.
- PelisPlusHD: embed69 con hosts hard (vidhigh/voe/hglink); reintentar solo si alguno cambia.
- Voe/Vidhigh/Hglink/Byse/Doodstream: requieren browser real/attestation; no insistir sin estrategia nueva.
- Mega.nz solo iframe (`IFRAME_HOSTS`).
- Tras cada cambio: probar `/api/play?nocache=1`, `/api/stream?nocache=1` y `/api/proxy` (no confiar en status 200; `verifyStream` exige manifiesto/velocidad).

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
- `ep-distribution.miraculous.to` no manda CORS: el resultado de `/api/miraculous` nunca debe ir con `direct:true`; el Player lo proxya.
- Verificar extractores desde el egress del Worker: uqload/savefiles se comportan distinto en IP residencial (laptop) que en datacenter (Worker). Promo ad playlist = no hay stream real.
- Al añadir extractor, validar URLs con `assertSafeUrl(url, STREAM_ALLOWED_HOSTS)` y añadir el host a `STREAM_ALLOWED_HOSTS`, `FAST_PRIORITY` y (si aplica) `IFRAME_HOSTS`.
- `decodeURIComponent`/base64: `data-player` de Monoschinos es base64; TioAnime expone `var videos` JSON en el HTML.
- `AGENTS.md` de este repo se actualiza junto con el deploy (worker version + scraping).

## NEON SCRAPER (12-27)

Daewoo Neon (KYVEM, Android 13 Go, Termux, IP residencial 192.168.0.173) resuelve embeds que fallan desde el Worker (fastream 403 por egress de CF) y el Worker lo usa como fallback con degradación segura.

- **Servicio Neon** (`neon/` workspace): `npm run build:neon` → `neon/dist/neon.mjs` (bundle esbuild, ~33 KB, Node 24, reutiliza `worker/src/play/{engine,extractors,hosts,util}` + `lib/security.ts`).
  - `GET /health`; `POST /resolve` con header `X-Neon-Token` y body `{embeds:[...], timeoutMs}` → `{ok:true,type,url,referer?,sourceUrl?,direct:true}` | `{ok:false}`. Solo escucha en `127.0.0.1:8790`; sale por **cloudflared quick tunnel** (trycloudflare.com, URL cambia al reiniciar).
  - `fetch-curl.ts` reemplaza `globalThis.fetch` por `curl` (spawn): el CDN de fastream filtra por TLS fingerprint (Node fetch da 403, curl 200). Con `NEON_DEBUG=1` loguea `[curl] METHOD url -> status bytes (ms)` en `server.log`.
  - `resolve.ts`: `verifyStreamCurl` (mp4 magic/Range; hls manifiesto + variante + primer segmento ≥50 KB/s medido con fetchCurl); `resolveViaNeon` prueba los embeds en paralelo con presupuesto 2–8 s.
- **Worker**: migración `0003_neon.sql` (`neon_state`: una fila con url + updated_at); secreto `NEON_TOKEN` (guardado en `~/Proyectos/config/auth.md`, sección `### Neon scraper (12-27)`); rutas `/api/neon/state` (`POST {url}` valida `https://*.trycloudflare.com` y guarda; `GET` → `online` si updated_at < 180 s) autenticadas con `X-Neon-Token` (timingSafeEqual); `play/neon.ts` `neonResolve(env, embeds, deadline)` (timeout ≤9 s) y en `play.ts` se llama solo si el scraping normal no encontró ganador: candidatos = embeds sin fastRank + fasts, caché 1800 s, y si Neon falla/está offline → sigue el flujo de siempre (iframe / ok:false). `fastream.to` se agregó a `STREAM_ALLOWED_HOSTS`.
- **Neon runtime** (en el teléfono, `~/neon/`): `neon.mjs` (bundle), `config` (600: `NEON_PORT`, `NEON_TOKEN`, `WORKER_URL`, `NEON_DEBUG`), `run.sh` (supervisor: reinicia node, cloudflared quick tunnel hacia 8790, y cada 30 s hace heartbeat `POST /api/neon/state` con la URL de `tunnel.log`). Arranque: Magisk `service.d/termux-sshd.sh` espera `sys.boot_completed`, lanza TermuxService vía `am start-foreground-service` con `~/.termux/boot/start-sshd` (contexto app → DNS ok; guard una vez por boot); start-sshd levanta `sshd` (puerto 8022, key-only, host `u0_a89@192.168.0.173`) y `nohup sh ~/neon/run.sh &`. El teléfono se usa también por SSH para administrar (ver `config/AGENTS.md` STATE).

### Películas propias en Neon (12-28)

Kael hospeda películas en el Daewoo Neon (IP de casa, ~10 GB libres) en vez de Telegram; el Worker las sirve al player/descarga con URL firmada y Range.

- **Neon server** (`neon/src/server.ts`): dir `MOVIES_DIR = process.env.NEON_MOVIES_DIR || ~/movies` (se crea al arrancar; en el teléfono `~/movies` ya existe, 700). `GET /files` (token) → `{files:[{name,size}]}` de archivos regulares directos con ext `mp4|m4v|webm|mkv|mov`, sin dotfiles, ordenados por nombre. `GET/HEAD /video/<name>` (token): `<name>` decodificado debe ser un solo segmento (rechaza `.`, `..`, `/`, `\`, `\0` y extensiones no permitidas → 400), soporta un Range (`bytes=a-b`, `a-`, `-n`) → 206 con `Content-Range`/`Accept-Ranges`/`Content-Length`, 200 si no hay Range, 416 si rango inválido, 404 si falta; `Content-Type` por extensión (mp4/m4v→video/mp4, webm→video/webm, mkv→video/x-matroska, mov→video/quicktime); `fs.createReadStream` con `destroy()` al cerrar la respuesta. `requestTimeout=20s` no afecta el streaming de respuestas (verificado con GET completo).
- **Worker**: `GET/HEAD /api/neon/video/:name?k=<sig>` (público, sin Bearer; el `<video>` y la descarga del player no pueden mandar headers) donde `sig` = primeros 32 hex de `HMAC-SHA256(key=NEON_TOKEN, msg='neon-video:'+name)`; 401 si la firma no cuadra, 400 nombre inválido, 503 si Neon offline/stale, 502 si falla upstream, 404/416 pasan; si no, `fetch` al origen con `X-Neon-Token` + `Range` entrante y devuelve `new Response(upstream.body)` sin buffering pasando `content-type`, `content-length`, `content-range`, `accept-ranges`, con `Access-Control-Allow-Origin: *` y `Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges` (el download del player hace `fetch` directo). Sin timeout total (mataría el stream). Helpers en `play/neon.ts`: `neonVideoNameValid`, `signNeonVideo`, `verifyNeonVideo`, `neonVideoUrl`, `neonOrigin` (estado fresco <180 s + `neonUrlValid`).
- **`download_links`**: `PUT /api/admin/download-links` acepta `neon://<name>` (un segmento, ext permitida, ≤200, sin `..`; `cleanUrl` http/https sigue igual). `findTelegramDownload(env, itemId, type, season, episode, origin)` resuelve filas `neon://` a `${origin}/api/neon/video/<enc>?k=<sig>` solo si Neon está online; si no, devuelve null y `handlePlay` sigue con scrapers/iframe. Filas `t.me` intactas. `GET /api/admin/neon/files` (Bearer admin): `{online:true,files}` o `{online:false,files:[]}`.
- **Subir y registrar una película**:
  - Subir: `scp -i ~/.ssh/id_ed25519 -P 8022 pelicula.mp4 u0_a89@192.168.0.173:movies/`
  - Ver archivos: `GET /api/admin/neon/files` (admin) o por SSH `curl -s -H "X-Neon-Token: $NEON_TOKEN" http://127.0.0.1:8790/files` (con `. ~/neon/config`).
  - Registrar: `PUT /api/admin/download-links` con Bearer admin o `X-Bot-Secret: <TG_BOT_SECRET>` y body `{"item_id":"<tmdb id>","type":"movie","season":0,"episode":0,"url":"neon://pelicula.mp4"}` (para series, `type:"tv"` con season/episode). Borrar: mismo PUT con `"url":""`.
  - El player recibe `{ok:true,type:'mp4',url:'https://.../api/neon/video/pelicula.mp4?k=...',direct:true}` y reproduce/descarga directo (ACAO `*` en la respuesta; verificado con `Origin` + Range y GET completo).
- **Notas**: el quick tunnel cambia de URL al reiniciar `cloudflared`; el heartbeat la re-registra en ≤30 s (mientras tanto `neon://` cae a null y sigue el flujo normal). Códecs: el navegador reproduce MP4 H.264/AAC (recomendado, `-movflags +faststart` para seek rápido) y WebM VP9/Opus; MKV normalmente no reproduce nativo y MOV solo con códecs soportados. Range múltiple (`bytes=a-b,c-d`) no se soporta (416).

## TELEGRAM (12-28) — sin bot hospedado

Los videos de Telegram siguen en los servidores de Telegram; el antiguo Worker `mocchi-uploader` (bot `@mocchi_uploader_bot`, webhook `/tg`, tabla `tg_state`) quedó retirado 12-28: webhook borrado, Worker eliminado en CF y repo archivado (`tg_state` además ya no existía en D1 tras la limpieza 12-26, el bot estaba roto). El registro ahora se hace desde el laptop con `mocchi-tg`:

- `mocchi-tg` (`config/utilidades/mocchi-tg.py`, shebang al venv `~/.local/share/mocchi-tg/venv`, Telethon 1.46, symlink `~/.local/bin`): `login` (sesión MTProto de Kael en `~/.config/mocchi-tg/session.session` 600, creds `api_id`/`api_hash` de `auth.md`), `buscar <título>`, `enviar <archivo> <destino>` (sube al canal `esternoclemastoideotamaulipeno` como video `supports_streaming`, progreso, ≤2 GB; luego `PUT /api/admin/download-links` con `X-Bot-Secret: TG_BOT_SECRET` y `url: https://t.me/<canal>/<msg id>`), `registrar <link|id> <destino>` y `quitar <destino>`. Destino: `<tmdb id>` o `tv:<id>:<temp>:<ep>`.
- Worker sin cambios para Telegram: `findTelegramDownload` lee filas `t.me` de `download_links` y `resolveTelegram` resuelve el `<video src>` de `?embed=1` (valida `telesco.pe`, caché `tg/v1/` 2 h); `GET /api/tg-download?url=` sigue. Para 2 h+ el embed de Telegram no sirve (límite/recompresión): películas grandes van a Neon (`neon://`), Telegram queda para episodios/cortos.

## PENDIENTES

- **Scraping**: solo películas/series limpias (PelisPedia fastream iframe, PelisPlusHD embed69 hard). Anime ya resuelve directo en Monoschinos y TioAnime.
- **Neon**: tras el 403 de fastream (rate-limit de IP de casa?), retestar `/api/play?title=Shrek&type=movie&nocache=1` cuando enfríe; si sigue 403, investigar validación del token/otra IP. Quitar `NEON_DEBUG=1` del `~/neon/config` cuando ya no haga falta.
- **Películas en Neon**: todavía no hay UI en `/admin` para listar `/api/admin/neon/files` ni para registrar `neon://` (se hace por API/PUT con `mocchi-pelis` o `mocchi-tg`); el frontend no necesitó cambios. Límite de almacenamiento = espacio libre del teléfono (~10 GB); si `~/movies` crece, vigilar `/data`.
- **Telegram**: `mocchi-tg` probado en `buscar`/validaciones; falta que Kael haga `mocchi-tg login` y suba un video real para cerrar el ciclo (el bot hospedado ya no existe).
