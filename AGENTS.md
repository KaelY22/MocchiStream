# MOCCHISTREAM

Streaming PWA (anime/movies/series) in production. Project memory: lives here, in the repo.

- Frontend: Pages `mocchi-stream` → https://mocchi-stream.pages.dev
- API: Worker `mocchistream` → https://mocchistream.kael-iv22.workers.dev (D1 `mocchistream-db`)
- ⚠️ Pages deploy **without `--branch`**. Worker and Pages are two separate deploys. Bump the SW `CACHE` on every frontend deploy.
- The `pages.dev` domain **does not route `/api/*`**: the frontend uses `API_BASE = https://mocchistream.kael-iv22.workers.dev/api`.

## ARCHITECTURE

- **Catalog**: TMDB (Netflix: `with_watch_providers=8`/`with_networks=213`; Top 10 = `trending`). Home = `/api/sections` (slugs) + the frontend requests each row with `?section=` (4 in parallel) — a monolithic home exceeds the 50 subrequests limit (error 1101).
- **Playback**: scrapers → **PelisPedia + PelisPlusHD** (movies/series) and **Monoschinos** (anime). Cinecalidad and SeriesMetro removed. `/api/play` queries everything in parallel, prioritizes FAST (`FAST_PRIORITY`), falls back to iframe (`firstIframe`, rank -1) and if there is nothing returns `{ok:false}`.
- **Search**: `/api/search` (TMDB, 2 pages per type, dedup `type|id`, cache `search/v8`). Filters out items without poster and `vote_count < 5`; sorts by `popularity`.
- **Own player V4**: `/api/stream` (embed → m3u8: Dean Edwards packers, JS redirects, CloudStream extractors) + `/api/proxy` (Range/UA/Referer/retries/CORS). hls.js 1.7.0 local. Validates `#EXTM3U`, re-extracts up to 4x (500 ms, 15 s deadline), proxy responds 502 JSON if the body is not a manifest.
- **Downloads V4.2**: button in the own player (hidden in iframe). mp4 → self-hosted StreamSaver.js (`js/StreamSaver.js` + `saver/{mitm.html,sw.js}`); HLS → best variant → `.ts` via proxy. Nothing in RAM. In series, per episode only.
- **Extras**: progress (`ms_history`, bar if <93%, resume if pos>10 s), next episode on `ended`, shortcuts + Esc + `S`, buffering spinner, PWA update SKIP_WAITING→reload, "With Ads" tag for non-FAST, `formatTime` with hours.
- **Settings**: bottom-sheet. Quality (hls.levels), speed 0.25x-2x, audio (hidden if ≤1 track), subtitles (hidden if 0). They persist `ms_quality` and `ms_speed`; reset when closing the player.
- **Accounts + sync (D1)**: `js/auth.js`, token in `ms_token`/`ms_is_admin`. Favorites/history/watch-later sync per user (playlists do NOT, they are universal): fire-and-forget push on mutation, pull on load with a session. **Admin only with username `kael`** (`ADMIN_USERNAME` is a secret).
- **Warm-up**: cron every 6 h pre-generates the first 3 sections.
- **MPA frontend (Kael's firm decision)**: 6+ HTML pages with their own JS entry + shared `js/header.js`; detail/ver by query string; state in localStorage. No `_redirects` and no router. **Do not go back to SPA.**
- **Playlists**: `playlists` (+`cover`) + `playlist_items` (+`release_date`, `anime`). Admin editor with 350 ms debounced search, max 50 items, dedup `item_id+type`. Items by `release_date` ASC (NULLs last). **Downloads per title**: table `download_links` (UNIQUE `item_id+type+season+episode`; 0/0 = full), buttons `.btn-dl`/`.ep-dl`; the upsert invalidates `details/v2/...`.
- **Libraries**: groups Movies/Series/Anime; Anime tag by `original_language=ja` + genre 16. `#detailView` lives inside `<main>` (not an overlay).
- **PWA**: bump the SW `CACHE` on **every** frontend deploy (same cache name = polluted cache = "dead app with no logic"). `404.html` exists to avoid the SPA fallback.

## TELEGRAM CDN + BOT

- Flow: Kael uploads the mp4 to the channel `esternoclemastoideotamaulipeno` → bot `mocchi-uploader` (webhook `/tg`, separate repo) asks for the title → searches TMDB → options → season/episode → records it in `download_links` (url `https://t.me/{channel}/{id}`) → the player plays the Telegram CDN without ads, with priority over cache/scrapers/iframe.
- `/api/play` with `id` → `findTelegramDownload` → `resolveTelegram` (fetch `?embed=1`, regex `<video src>`, validates `telesco.pe`, 2 h cache `tg/v1/`). Auth: `X-Bot-Secret === TG_BOT_SECRET` only on `PUT /api/admin/download-links`.
- **`nodirect=1`** in the player retry: skips Telegram and the Miraculous block to fall back to real scrapers/iframe (without it, failure loop).
- ⚠️ For 2 h+ movies the Telegram direct link is not viable (~300 MB-1.3 GB limit and recompression); it shines on shorts.

## MIRACULOUS (dedicated scraper, ad-free)

- `GET /api/miraculous?season=&episode=` → absolutized HLS master with Latin audio. Caches: listing 6 h, master 2 h, failures 10 min.
- Flow: `miraculousList` (`/la/episodes`) → episode page (PHPSESSID + token from `m3u8.php`) → `fetchSafe` with cookie + Referer → validates `#EXTM3U`. WAF if the token is not from the same session.
- `handlePlay` intercepts `itemId 65334` (or title with `/miraculous/i` + tv+season+episode) **before** cache/scrapers.
- CDN `ep-distribution.miraculous.to` open (no auth) → in `STREAM_ALLOWED_HOSTS`; the proxy absolutizes relative `#EXT-X-MAP`s.

## LESSONS

- **ASN throttling ≠ blocking**: hard 403 ≠ intermittent 20-70 KB/s. Throttling is **not** detected with `#EXTM3U`: measure the first segment's speed.
- **vimeos rotates the host based on the requester**: CF gets nodes that return 403/502; only `p3.vimeos.zip` cooperates and the token is not tied to the node → rewrite the host (`verifyWithVimeosRewrite`).
- Minoschinos/hls3 requires a Referer (any value) and fixed CORS; dramiyos tokens tied to the ASN; vimeos/uqload do not bind IP.
- **Never 403 HTML with HTTP 200** (causes a misleading `manifestParsingError`). Always verify `#EXTM3U`.
- New or unknown hosts → proxy 403 → dead playback: add them to `STREAM_ALLOWED_HOSTS` (worker) and `IFRAME_HOSTS` (player).
- **The year in the query kills WordPress/Laravel search engines** ("Naruto 2007" → 0 items): retry without the year; the match uses the title without the year.
- **STRICT type match**: never serve a movie when the series was requested. If the site does not have the type, it contributes 0.
- **Constructed episode URLs = suspicious**: parse the real links from the series page (`/capitulo/{slug}-temporada-N-capitulo-M/`); the episode slug ≠ the series slug.
- **`trySite` tries query by query** (search → match → episode → embeds). `matchPool` by season/type; `exact` wins, otherwise top-2 by length closeness.
- **Anime**: TMDB `original_name` is Japanese → use `alternative_titles` (romaji/ES/MX), filter out ones without Latin letters; `buildAnimeEpisodeUrl` (`/anime/{slug}` → `/ver/{slug}-episodio-N`).
- **Dean Edwards packer**: replace with `() => word` (a dict with `$&`/`$'` corrupts it); dict/p with double quotes; `decodeEntities` on all poster URLs; non-greedy regex `[^>]*?`.
- doodstream `pass_md5` requires cookies from `/e/`: capture `set-cookie` and resend. fastream blocks CF and rotates by IP (200→403 in 15 min).
- `sandbox="allow-scripts allow-same-origin"` **kills all iframe players** (they use popups): do not use it. Real defense = AdGuard DNS + own player.
- SW cannot read opaque bodies → rewriting cross-origin responses from the SW is not viable.
- **Positional params**: when removing an argument, `trySite(site, queries, season, episode, tipo)` was left with `type` landing in `deadline` → **everything returned `{ok:false}` with no syntax error**. Touching signatures = review all calls.
- **The failure cache (120 s) masks debugging**: `nocache`/`trace` must bypass `cacheGet` before diagnosing.
- **LaTAnime removed from the code (12-14)**: 403 by CF Workers ASN on everything, useless from the worker. **Monoschinos is the only anime source.**
- **Proxy security**: an `/api/proxy` without a list is an open proxy → `assertSafeUrl` + `STREAM_ALLOWED_HOSTS` (suffixes/wildcards) + private range blocking. SSRF fail-closed → `{ok:false}` → iframe. Poster XSS → `safeImg()` (http(s) URL + escape). `TMDB_KEY` lives as a secret.
- Torrentio/WebTorrent and `lolapp` (Flutter): explored and **discarded by Kael**. Do not retry.
