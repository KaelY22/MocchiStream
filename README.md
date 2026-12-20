# MocchiStream

Personal streaming player and catalog, **ad-free**, with a curated front page, universal search, and a private admin panel.

MocchiStream pulls content from several sources (Pelispedia, PelisPlusHD, Monoschinos) with a TMDB catalog, and prioritizes videos uploaded to **Telegram** so they play without ads in its **own player** (direct HLS/mp4). When a source cannot be resolved, it falls back to a clean iframe.

- **Production**: https://mocchi-stream.pages.dev
- **API**: `mocchistream.kael-iv22.workers.dev`
- **Database**: Cloudflare D1 (`mocchistream-db`)
- **Platform**: Cloudflare Pages + Worker + D1

---

## Features

- **Front page (Selections)** with curated titles and **Explore** with 9 sections (Movies, Series, Releases and 6 genres, with anime kept separate).
- **Pelispedia sections** with title deduplication and provider badge.
- **Universal search** with normalized accents and type filters.
- **Own ad-free player** for compatible sources (HLS via worker) with iframe fallback.
- **Full-screen detail view**: poster, synopsis, seasons with tabs, clickable episodes and share.
- **Saved items**: Favorites, History (max 40) and Watch later, synced across devices with an account.
- **Playlists** public with cover, ordered by release date, and an editor in the admin panel.
- **Installable PWA** + pull-to-refresh on the front page.
- **Downloads**: mp4 and HLS directly to disk without going through RAM (local StreamSaver.js); per episode in series.
- **Private admin panel**: custom categories, catalog, profile, playlists and download links per episode.
- **Telegram as CDN**: videos uploaded to the channel play without ads before any scraper.

---

## Stack

| Tool | Use |
|---|---|
| Vanilla HTML + CSS + JS | Frontend, ES modules without build (no frameworks) |
| hls.js 1.7.0 (local) | Own HLS player |
| Cloudflare Pages | Frontend deploy |
| Cloudflare Worker | Catalog, search, stream and proxy API |
| Cloudflare D1 | Metadata, custom categories, profile and cache |

No CDNs for fonts or icons: everything lives locally (`css/fonts/`), designed for performance and availability.

## Getting started

The frontend needs no build: open `index.html` or serve it statically.

For the API:

```bash
# Deploy the Worker
wrangler deploy

# Deploy the frontend to Pages
wrangler pages deploy . --project-name=mocchi-stream
```

The worker configuration (D1 binding, secrets) lives in `wrangler.toml`. The admin panel authenticates with `ADMIN_PASSWORD` (secret) and only the user `ADMIN_USERNAME` (default `kael`) gets the admin role; the Telegram bot uses `TG_BOT_SECRET` to write download links.

> Details on stream extraction, supported hosts, caching and technical history are in `docs/DESARROLLO.md`.

---

## Structure

```
├── index.html            MPA: Explore (sections + infinite scroll)
├── buscar.html           Search results (?q=)
├── categorias.html       Categories (?cat=peliculas|series|anime|kdrama)
├── favoritos.html        Favorites
├── ver-despues.html      Watch later
├── historial.html        History
├── playlist.html         Public playlists
├── detalle.html          Detail (?id=&type=)
├── ver.html              Player (?id=&season=&episode=)
├── admin.html            Private panel
├── manifest.webmanifest  PWA (standalone)
├── sw.js                 Service worker
├── css/
│   ├── style.css         Dark design + light theme with tokens
│   ├── fonts-material.css
│   └── fonts/            Inter and Material Symbols (local)
├── js/
│   ├── utils.js          API base, helpers, toasts, persistence
│   ├── catalog.js        Favorites/history, cards, types
│   ├── header.js         Theme, sidebar (menu), search, install, SW
│   ├── home.js           Front page, sections, infinite scroll
│   ├── library.js        Lists by type (favs/wl/hist)
│   ├── detail.js         Detail, seasons, episodes, share
│   ├── player.js         Own player / iframe + sources
│   ├── app*.js           Boots per page (app, app-search, app-cat, app-lib, app-playlist, app-detail, app-ver)
│   └── admin.js          Admin panel
└── worker/
    ├── worker.js         Worker API
    └── wrangler.toml     Deploy configuration
```

## Worker API

| Endpoint | What it does |
|---|---|
| `/api/search?q=` | Search on TMDB |
| `/api/sections` · `/api/mainpage?section=&page=` | Front page and sections |
| `/api/details` | Detail + episodes + download links |
| `/api/play?title=&type=&year=&season=&episode=&anime=&id=` | Source: Telegram first, then scrapers |
| `/api/tg-download?item_id=` | Resolves the Telegram link to a direct CDN URL |
| `/api/stream?url=` | Resolves embed → m3u8/mp4 for the own player |
| `/api/proxy?url=&ref=` | Stream passthrough with retries and CORS |
| `/api/miraculous?season=&episode=` | Miraculous episodes (HLS with Latin audio, no ads) |
| `/api/playlists` · `/api/playlists/{id}` | Public playlists |
| `/api/auth/*` | Register, login, logout and session |
| `/api/sync/*` | Sync of favorites, history and Watch later |
| `/api/admin/*` | Private management (protected by `X-Admin-Password`) |

---

## Documentation

- **`docs/DESARROLLO.md`** — internal architecture: providers, stream extraction, caching, D1 and technical lessons.

## License

MIT — see [LICENSE](LICENSE).

> Made with the help of an AI coding companion. ✨
