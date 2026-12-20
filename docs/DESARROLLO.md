# MocchiStream — Technical documentation

> Personal streaming system — Cloudflare Pages + Worker with D1.
> Internal usage README (for Kael).

---

## What it is

Streaming web app (TMDB catalog) that plays in its **own ad-free player**. Source priority: **Telegram** (links uploaded by the bot to the channel) and, if there is none, scrapers (Pelispedia, PelisPlusHD, Monoschinos). Falls back to iframe when the source cannot be resolved. Includes private admin, playlists, accounts with sessions and list synchronization.

**URL**: `https://mocchi-stream.pages.dev`
**Worker**: `mocchistream` (`mocchistream.kael-iv22.workers.dev`)
**D1**: `mocchistream-db` (`8b081a16-555c-4818-80d7-fbd767bec4c5`)

---

## Stack

- Frontend: vanilla HTML + CSS + JS, **ES modules without build** (no TypeScript, no frameworks)
- Deploy: Cloudflare Pages (`mocchi-stream`) + Worker (`mocchistream`) with D1
- Player: local `hls.min.js` 1.7.0 — own HLS via worker `/api/stream` + `/api/proxy`
- Font and icon sources LOCAL (`css/fonts/`) — no CDNs
- PWA: manifest + service worker + generated icons

---

## Structure

```
MocchiStream/
├── index.html            → MPA: Explore (sections + infinite scroll)
├── buscar.html           → Search results (?q=)
├── categorias.html       → Categories (?cat=peliculas|series|anime|kdrama)
├── favoritos.html        → Favorites
├── ver-despues.html      → Watch later
├── historial.html        → History
├── playlist.html         → Playlists (coming soon)
├── detalle.html          → Full-screen detail (?id=&type=)
├── ver.html              → Player (?id=&season=&episode=)
├── admin.html            → Private panel (/admin, 308 redirect)
├── manifest.webmanifest  → PWA (standalone)
├── sw.js                 → Service worker (CACHE=mocchi-v35)
├── css/
│   ├── style.css         → Dark design + light theme (tokens, glass only in the functional layer)
│   ├── fonts-material.css
│   └── fonts/            → inter-var.woff2 + material-symbols (subset)
├── icons/                → icon-192.png, icon-512.png, profile.png (logo)
├── js/
│   ├── utils.js          → API_BASE, STORAGE_VERSION (v6), esc, showToast, loadLS/saveLS
│   ├── catalog.js        → favs/history/watchLater, cardHtml, itemKey
│   ├── header.js         → light/dark theme, sidebar (menu), Enter search, install, SW
│   ├── home.js           → Explore, sections, infinite scroll, continue watching
│   ├── library.js        → render by type (favs/wl/hist)
│   ├── detail.js         → full-screen detail, seasons, episodes, share
│   ├── player.js         → own player/iframe + sources + settings
│   ├── app.js            → Explore boot, PTR, deep link ?t=
│   ├── app-search.js     → search boot (?q=)
│   ├── app-cat.js        → categories boot (?cat=) + infinite scroll
│   ├── app-lib.js        → library boot (data-kind)
│   ├── app-playlist.js   → playlist boot
│   ├── app-detail.js     → detail boot
│   ├── app-ver.js        → player boot
│   └── admin.js          → admin panel
└── worker/
    └── worker.js         → Worker (V4, single provider Pelispedia)
```

---

## Features

### Frontend
- **Selections** = home (titles curated by Kael) + **Explore** = all content (sections: Movies, Series, Releases + genres, with anime kept separate)
- **Pelispedia** sections with provider badge (`.sb-pelispedia`) and infinite horizontal scroll
- **Universal search** with normalized accents, filters by type (All/Movies/Series)
- **Full-screen detail**: poster, synopsis, seasons with tabs, clickable episodes, share (`navigator.share` + deep link `?t=`)
- Bottom **sources sheet** with tags: `⚡ No ads` (own player), `External` (goes to iframe), `Trailer`, `recommended`
- **Saved items**: Favorites / History (max 40) / Watch later (`ms_watchlater`)
- **Installable PWA** + "Install app" button + **pull-to-refresh** on the front page
- Download per episode when the admin defines it; "download only" episodes without streaming
- Cards with type badge (Movie/Series/Anime) and source badge

### Own player (V4.3)
- The worker resolves embed→m3u8/mp4 (`/api/stream`) and the frontend plays it in `<video>` with hls.js (no provider ads)
- **FAST hosts** (own player): vimeos.net, vimeos.zip, goodstream.one, hlswish.com, uqload.*, vidcache.net, mp4upload.com, doodstream, filemoon, mixdrop, voe… — list in `STREAM_ALLOWED_HOSTS`
- **Fallback**: if no FAST source works → iframe with a toast. The embed match uses rank (the `-1` go to iframe)
- `/api/proxy`: passthrough with Range/UA/Referer/retries/CORS, allowlist `STREAM_ALLOWED_HOSTS` (403 outside the list, blocks private ranges)
- ⚠️ Current pelispedia embeds are morencius/hglink/voe (not FAST) → today everything falls back to iframe with ads. Pending: morencius extractor with a fresh token or a provider with FAST hosts.

### Admin (`/admin`, private access — double tap on the avatar)
- **Catalog**: search and add/remove items from custom categories (table `movie_metadata`)
- **My categories**: expandable rows with count, mini-poster, delete
- **Profile**: avatar + admin password
- **Download links per episode** (series): upsert by season/episode, custom episodes, delete (table `episode_metadata`)
- **Stats + cache purge**: real via the `cache_keys` table (NOTE: `caches.default.keys()` does NOT exist in Workers)

---

## Worker API (`worker.js`)

| Endpoint | Method | What it does |
|---|---|---|
| `/api/search?q=` | GET | Search on TMDB (cache `search/v5`, TTL 300s) |
| `/api/sections` | GET | List of front-page sections |
| `/api/mainpage?section=&page=` | GET | Front page/sections (cache `home/v10`) |
| `/api/details` | GET | Movie/series detail + episodes + download_links (D1 merge) |
| `/api/play?title=&type=&year=&season=&episode=&anime=&id=` | GET | Playback source. **Telegram first** (if the item has an uploaded link) → direct mp4 without ads; otherwise scrapers. Returns `{ok,type,url}` or `{ok:false,iframe}` |
| `/api/tg-download?item_id=` | GET | Resolves the Telegram link to a direct CDN URL |
| `/api/stream?url=` | GET | Resolves embed→m3u8/mp4 for the own player (IFRAME_ONLY fast-fail, re-extracts up to 4x) |
| `/api/proxy?url=&ref=` | GET | Stream passthrough (Range/UA/Referer/retries/CORS, allowlist) |
| `/api/playlists` · `/api/playlists/{id}` | GET | Public playlists |
| `/api/auth/register` · `login` · `logout` · `me` | POST/GET | Sessions with token (expires in 30 days). Rate-limit: login 10/15 min, registration 5/h per IP |
| `/api/sync/{all,favorites,history,watch-later}` | GET/POST/DELETE | User list synchronization |
| `/api/admin/*` | GET/POST/DELETE | avatar, download-links, stats, cache/purge, playlists (auth `X-Admin-Password` or `X-Bot-Secret`) |

The whole admin block requires `X-Admin-Password` (variable `ADMIN_PASSWORD`). 401 verified.
Cache with `caches.default` — **ALWAYS with CORS** in cachePut, and **also delete the `cache_keys` row** when invalidating (otherwise the purge reports failures). `/api/details` and `/api/links` TTL 10 min; `/api/stream` TTL 5 min with re-verification on serve (self-healing). `/api/play` failures are cached for 120 s to avoid re-scraping in a loop.

### Providers
Playback priority: **Telegram first**, then scrapers.

| Provider | Use | Detail |
|---|---|---|
| Telegram (channel) | **Priority** | If the item has a link uploaded via bot → direct mp4 without ads |
| Pelispedia | Movies/series | Embeds via `/vidurl/` (POW + AES-CBC) |
| PelisPlusHD | Movies/series | Search scraper + embeds |
| Monoschinos | Anime | Embeds `data-player` (base64). Seasons as separate slugs |

Anime match: besides the Spanish title, TMDB `original_name` is queried (fix for cases like "Attack on Titan" vs "Shingeki no Kyojin").
~~Cinecalidad~~ removed (all its domains ended up without a working search).

---

## D1 (mocchistream-db)

- `movie_metadata` — custom metadata (external_url, title, custom_category, poster…)
- `episode_metadata` — PK `(series_url, season, episode)`: name, download_link, is_custom, updated_at
- `download_links` — PK `(item_id, type, season, episode)`: Telegram links uploaded by the bot
- `config` — key/value (avatar)
- `cache_keys` — cached keys for stats/purge
- `users` · `sessions` (+`expires_at`, 30 days) — accounts and sessions
- `user_favorites` · `user_history` (+`anime`) · `user_watch_later` — synchronized lists
- `playlists` · `playlist_items` — public playlists
- `rate_limits` — attempt counter per IP/window (login/registration)
- `tg_state` — conversational state of the Telegram bot

---

## Deploy

```bash
# Worker
CLOUDFLARE_ACCOUNT_ID=b7ccd04fa7c5cd02effd43406b25e4a7 CLOUDFLARE_API_TOKEN=<token> wrangler deploy

# Pages — ALWAYS from a clean copy WITHOUT worker/ or wrangler.toml (source code must not be served as an asset)
rsync -a --exclude worker --exclude wrangler.toml --exclude .git --exclude .wrangler --exclude docs --exclude README.md --exclude LICENSE . /tmp/opencode/mocchi-pages/
CLOUDFLARE_ACCOUNT_ID=b7ccd04fa7c5cd02effd43406b25e4a7 CLOUDFLARE_API_TOKEN=<token> wrangler pages deploy /tmp/opencode/mocchi-pages --project-name=mocchi-stream
```

After repeated deploys, verify with cache-bust (`?v=$(date +%s)`) — the CDN serves old HTML for minutes.

---

## Current status (09-13 close)

- **In production**: worker V4 (single provider Pelispedia, 09-13 deploys `3427de44`/`3a03654f`) + Pages `c2ab2462` (Pelispedia migration)
- **Own player works for**: vimeos.net, vimeos.zip, goodstream.one, hlswish.com, uqload.* (badge `⚡ No ads`)
- **iframe-only**: morencius, hglink/streamwish, voe, minochinos, vidhidepro, doodstream (+mirrors), filelions
- **Git**: HEAD = `fd956c8` (09-11 audit). Post-`fd956c8` changes UNCOMMITTED (Pelispedia migration + 09-13 cleanup) — **ask Kael before pushing**

## Saved lessons

- hls.js 1.5+: `xhrSetup(xhr, url)` — the URL is the 2nd string argument; `fetchSetup` must **return a `Request`**
- CDN tokens (acek/dramiyos) **tied to the ASN** that generates the embed → the worker (datacenter ASN) CANNOT play minochinos/vidhidepro
- Dean Edwards packer: the dict uses `\"` (escaped double quotes) — restore a plain backslash when unpacking
- morencius (vidhide rebrand): the `t=` token of the m3u8 expires in ~1.5h and the embed caches it → own player only viable with fresh token re-extraction
- hglink/streamwish: custom obfuscator that requires a full browser (fingerprint/cookies) → impossible in Workers
- voe.sx: Altcha anti-bot (PBKDF2 cost 10000) → requires a dedicated extractor, expensive and unstable
- Verify cached endpoints with `curl -H "Origin: https://<site>.pages.dev"`
