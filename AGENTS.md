# MOCCHISTREAM

PWA de streaming (anime/pelis/series) en producción. Memoria del proyecto: vive aquí, en el repo.

- Frontend: Pages `mocchi-stream` → https://mocchi-stream.pages.dev
- API: Worker `mocchistream` → https://mocchistream.kael-iv22.workers.dev (D1 `mocchistream-db`)
- ⚠️ Deploy Pages **sin `--branch`**. Worker y Pages son dos deploys distintos. Bumpear `CACHE` del SW en cada deploy de frontend.
- El dominio `pages.dev` **no enruta `/api/*`**: el frontend usa `API_BASE = https://mocchistream.kael-iv22.workers.dev/api`.

## ARQUITECTURA

- **Catálogo**: TMDB (Netflix: `with_watch_providers=8`/`with_networks=213`; Top 10 = `trending`). Home = `/api/sections` (slugs) + el frontend pide cada fila con `?section=` (4 en paralelo) — una home monolítica rebasa el límite de 50 subrequests (error 1101).
- **Reproducción**: scrapers → **PelisPedia + PelisPlusHD** (pelis/series) y **Monoschinos** (anime). Cinecalidad y SeriesMetro eliminados. `/api/play` consulta todo en paralelo, prioriza FAST (`FAST_PRIORITY`), cae a iframe (`firstIframe`, rank -1) y si no hay nada devuelve `{ok:false}`.
- **Búsqueda**: `/api/search` (TMDB, 2 páginas por tipo, dedup `type|id`, caché `search/v8`). Filtra sin poster y `vote_count < 5`; ordena por `popularity`.
- **Player propio V4**: `/api/stream` (embed → m3u8: packers Dean Edwards, redirects JS, extractores CloudStream) + `/api/proxy` (Range/UA/Referer/retries/CORS). hls.js 1.7.0 local. Valida `#EXTM3U`, re-extrae hasta 4x (500 ms, deadline 15 s), proxy responde 502 JSON si el body no es manifiesto.
- **Descargas V4.2**: botón en el player propio (oculto en iframe). mp4 → StreamSaver.js self-hosted (`js/StreamSaver.js` + `saver/{mitm.html,sw.js}`); HLS → mejor variante → `.ts` vía proxy. Nada en RAM. En series, solo por capítulo.
- **Extras**: progreso (`ms_history`, barra si <93%, resume si pos>10 s), siguiente capítulo al `ended`, atajos + Esc + `S`, spinner de buffering, PWA update SKIP_WAITING→reload, tag "Con Anuncios" para no-FAST, `formatTime` con horas.
- **Settings**: bottom-sheet. Calidad (hls.levels), velocidad 0.25x-2x, audio (oculto si ≤1 pista), subtítulos (oculto si 0). Persisten `ms_quality` y `ms_speed`; se resetea al cerrar el player.
- **Cuentas + sync (D1)**: `js/auth.js`, token en `ms_token`/`ms_is_admin`. Favoritos/historial/ver-después se sincronizan por usuario (playlists NO, son universales): push fire-and-forget al mutar, pull al cargar con sesión. **Admin solo con username `kael`** (`ADMIN_USERNAME` es secret).
- **Warm-up**: cron cada 6 h pre-genera las 3 primeras secciones.
- **Frontend MPA (decisión firme de Kael)**: 6+ páginas HTML con su entry JS + `js/header.js` compartido; detalle/ver por query string; estado en localStorage. Sin `_redirects` ni router. **No volver a SPA.**
- **Playlists**: `playlists` (+`cover`) + `playlist_items` (+`release_date`, `anime`). Editor admin con buscador debounce 350 ms, máx 50 items, dedup `item_id+type`. Items por `release_date` ASC (NULLs al final). **Descargas por título**: tabla `download_links` (UNIQUE `item_id+type+season+episode`; 0/0 = completo), botones `.btn-dl`/`.ep-dl`; el upsert invalida `details/v2/...`.
- **Bibliotecas**: grupos Películas/Series/Anime; tag Anime por `original_language=ja` + género 16. `#detailView` vive dentro de `<main>` (no overlay).
- **PWA**: bumpear `CACHE` del SW en **cada** deploy de frontend (mismo nombre de caché = caché contaminado = app "muerta sin lógica"). `404.html` existe para evitar el SPA fallback.

## TELEGRAM CDN + BOT

- Flujo: Kael sube el mp4 al canal `esternoclemastoideotamaulipeno` → bot `mocchi-uploader` (webhook `/tg`, repo aparte) pregunta título → busca en TMDB → opciones → temporada/episodio → registra en `download_links` (url `https://t.me/{canal}/{id}`) → el player reproduce el CDN de Telegram sin anuncios, con prioridad sobre caché/scrapers/iframe.
- `/api/play` con `id` → `findTelegramDownload` → `resolveTelegram` (fetch `?embed=1`, regex `<video src>`, valida `telesco.pe`, caché 2 h `tg/v1/`). Auth: `X-Bot-Secret === TG_BOT_SECRET` solo en `PUT /api/admin/download-links`.
- **`nodirect=1`** en el retry del player: salta Telegram y el bloque Miraculous para caer a scrapers/iframe reales (sin eso, loop de fallos).
- ⚠️ Para pelis de 2 h+ el directo de Telegram no es viable (límite ~300 MB-1.3 GB y recompresión); brilla en cortos.

## MIRACULOUS (scraper dedicado, sin anuncios)

- `GET /api/miraculous?season=&episode=` → master HLS absolutizado con audio latino. Cachés: listado 6 h, master 2 h, fallos 10 min.
- Flujo: `miraculousList` (`/la/episodes`) → página del episodio (PHPSESSID + token de `m3u8.php`) → `fetchSafe` con cookie + Referer → valida `#EXTM3U`. WAF si el token no es de la misma sesión.
- `handlePlay` intercepta `itemId 65334` (o título con `/miraculous/i` + tv+season+episode) **antes** de caché/scrapers.
- CDN `ep-distribution.miraculous.to` abierta (sin auth) → en `STREAM_ALLOWED_HOSTS`; el proxy absolutiza los `#EXT-X-MAP` relativos.

## LECCIONES

- **Throttling por ASN ≠ bloqueo**: 403 duro ≠ 20-70 KB/s intermitente. El throttling **no** se detecta con `#EXTM3U`: medir la velocidad del primer segmento.
- **vimeos rota host según el requester**: a CF le tocan nodos que dan 403/502; solo `p3.vimeos.zip` coopera y el token no está atado al nodo → reescribir host (`verifyWithVimeosRewrite`).
- Minoschinos/hls3 exige Referer (cualquier valor) y CORS fijo; tokens dramiyos atados al ASN; vimeos/uqload no atan IP.
- **Nunca 403 HTML con HTTP 200** (provoca `manifestParsingError` engañoso). Verificar siempre `#EXTM3U`.
- Hosts nuevos o desconocidos → 403 del proxy → playback muerto: agregarlos a `STREAM_ALLOWED_HOSTS` (worker) y `IFRAME_HOSTS` (player).
- **El año en el query mata buscadores** WordPress/Laravel ("Naruto 2007" → 0 items): reintentar sin año; el match usa el título sin año.
- **Match por tipo ESTRICTO**: nunca servir una película cuando se pidió la serie. Si el sitio no tiene el tipo, aporta 0.
- **URLs de episodio construidas = sospechosas**: parsear los links reales de la página de la serie (`/capitulo/{slug}-temporada-N-capitulo-M/`); el slug del capítulo ≠ slug de la serie.
- **`trySite` prueba query por query** (búsqueda → match → episodio → embeds). `matchPool` por temporada/tipo; `exact` gana, si no top-2 por cercanía de longitud.
- **Anime**: `original_name` de TMDB es japonés → usar `alternative_titles` (romaji/ES/MX), filtrar sin letras latinas; `buildAnimeEpisodeUrl` (`/anime/{slug}` → `/ver/{slug}-episodio-N`).
- **Packer Dean Edwards**: replace con `() => word` (un dict con `$&`/`$'` lo corrompe); dict/p con comillas dobles; `decodeEntities` en todas las URLs de poster; regex no-greedy `[^>]*?`.
- doodstream `pass_md5` exige cookies del `/e/`: capturar `set-cookie` y reenviar. fastream bloquea CF y rota por IP (200→403 en 15 min).
- `sandbox="allow-scripts allow-same-origin"` **mata todos los players de iframe** (usan popups): no usar. Defensa real = AdGuard DNS + player propio.
- SW no puede leer bodies opaque → reescribir respuestas cross-origin desde el SW es inviable.
- **Params posicionales**: al quitar un argumento quedó `trySite(site, queries, season, episode, tipo)` con `type` cayendo en `deadline` → **todo devolvía `{ok:false}` sin error de sintaxis**. Tocar firmas = revisar todas las llamadas.
- **El caché de fallos (120 s) enmascara el debug**: `nocache`/`trace` deben bypassar `cacheGet` antes de diagnosticar.
- **LaTAnime bloquea el ASN de CF Workers** en todo (probado con headers completos) → inútil desde el worker. **Monoschinos es la única fuente anime viva.**
- **Seguridad del proxy**: un `/api/proxy` sin lista es open proxy → `assertSafeUrl` + `STREAM_ALLOWED_HOSTS` (sufijos/wildcards) + bloqueo de rangos privados. SSRF fail-closed → `{ok:false}` → iframe. XSS de posters → `safeImg()` (URL http(s) + escape). `TMDB_KEY` vive como secret.
- Torrentio/WebTorrent y `lolapp` (Flutter): explorados y **descartados por Kael**. No reintentar.
