# MocchiStream

Reproductor y catálogo de streaming personal, **sin anuncios**, con portada curada, búsqueda universal y panel de administración privado.

MocchiStream agrega contenido de varias fuentes (Pelispedia, PelisPlusHD, Monoschinos) con catálogo TMDB, y prioriza los videos subidos a **Telegram** para reproducir sin anuncios en su **reproductor propio** (HLS/mp4 directo). Cuando una fuente no se puede resolver, cae a un iframe limpio.

- **Producción**: https://mocchi-stream.pages.dev
- **API**: `mocchistream.kael-iv22.workers.dev`
- **Base de datos**: Cloudflare D1 (`mocchistream-db`)
- **Plataforma**: Cloudflare Pages + Worker + D1

---

## Características

- **Portada (Selecciones)** con títulos curados y **Explorar** con 9 secciones (Películas, Series, Estrenos y 6 géneros, con animes separados).
- **Secciones de Pelispedia** con deduplicación por título y badge de proveedor.
- **Búsqueda universal** con acentos normalizados y filtros por tipo.
- **Reproductor propio sin anuncios** para las fuentes compatibles (HLS vía worker) con fallback a iframe.
- **Detalle full-screen**: póster, sinopsis, temporadas con pestañas, episodios clicables y compartir.
- **Guardados**: Favoritos, Historial (máx. 40) y Ver después, sincronizados entre dispositivos con cuenta.
- **Playlists** públicas con portada, orden por fecha de estreno y editor en el panel admin.
- **PWA instalable** + pull-to-refresh en la portada.
- **Descargas**: mp4 y HLS directo a disco sin pasar por RAM (StreamSaver.js local); por capítulo en series.
- **Panel de administración privado**: categorías personalizadas, catálogo, perfil, playlists y enlaces de descarga por capítulo.
- **Telegram como CDN**: los videos subidos al canal se reproducen sin anuncios antes que cualquier scraper.

---

## Stack

| Herramienta | Uso |
|---|---|
| HTML + CSS + JS vanilla | Frontend, ES modules sin build (sin frameworks) |
| hls.js 1.7.0 (local) | Reproductor HLS propio |
| Cloudflare Pages | Deploy del frontend |
| Cloudflare Worker | API de catálogo, búsqueda, stream y proxy |
| Cloudflare D1 | Metadatos, categorías personalizadas, perfil y caché |

Sin CDNs para tipografías ni iconos: todo vive local (`css/fonts/`), pensado para rendimiento y disponibilidad.

## Puesta en marcha

El frontend no requiere build: abre `index.html` o sírvelo estático.

Para la API:

```bash
# Deploy del Worker
wrangler deploy

# Deploy del frontend a Pages
wrangler pages deploy . --project-name=mocchi-stream
```

La configuración del worker (binding D1, secretos) vive en `wrangler.toml`. El panel de admin se autentica con `ADMIN_PASSWORD` (secreto) y solo el usuario `ADMIN_USERNAME` (default `kael`) obtiene rol de admin; el bot de Telegram usa `TG_BOT_SECRET` para escribir enlaces de descarga.

> Los detalles de extracción de streams, hosts soportados, caché y el historial técnico están en `docs/DESARROLLO.md`.

---

## Estructura

```
├── index.html            MPA: Explorar (secciones + scroll infinito)
├── buscar.html           Resultados de búsqueda (?q=)
├── categorias.html       Categorías (?cat=peliculas|series|anime|kdrama)
├── favoritos.html        Favoritos
├── ver-despues.html      Ver después
├── historial.html        Historial
├── playlist.html         Playlists públicas
├── detalle.html          Detalle (?id=&type=)
├── ver.html              Reproductor (?id=&season=&episode=)
├── admin.html            Panel privado
├── manifest.webmanifest  PWA (standalone)
├── sw.js                 Service worker
├── css/
│   ├── style.css         Diseño dark + tema claro con tokens
│   ├── fonts-material.css
│   └── fonts/            Inter y Material Symbols (locales)
├── js/
│   ├── utils.js          API base, helpers, toasts, persistencia
│   ├── catalog.js        Favoritos/historial, cards, tipos
│   ├── header.js         Tema, sidebar (menú), búsqueda, install, SW
│   ├── home.js           Portada, secciones, scroll infinito
│   ├── library.js        Listas por tipo (favs/wl/hist)
│   ├── detail.js         Detalle, temporadas, episodios, compartir
│   ├── player.js         Reproductor propio / iframe + fuentes
│   ├── app*.js           Boots por página (app, app-search, app-cat, app-lib, app-playlist, app-detail, app-ver)
│   └── admin.js          Panel admin
└── worker/
    ├── worker.js         API del Worker
    └── wrangler.toml     Configuración del deploy
```

## API del Worker

| Endpoint | Qué hace |
|---|---|
| `/api/search?q=` | Búsqueda en TMDB |
| `/api/sections` · `/api/mainpage?section=&page=` | Portada y secciones |
| `/api/details` | Detalle + episodios + enlaces de descarga |
| `/api/play?title=&type=&year=&season=&episode=&anime=&id=` | Fuente: Telegram primero, luego scrapers |
| `/api/tg-download?item_id=` | Resuelve el link de Telegram a CDN directo |
| `/api/stream?url=` | Resuelve embed → m3u8/mp4 para el reproductor propio |
| `/api/proxy?url=&ref=` | Passthrough del stream con retries y CORS |
| `/api/miraculous?season=&episode=` | Episodios de Miraculous (HLS con audio latino, sin anuncios) |
| `/api/playlists` · `/api/playlists/{id}` | Playlists públicas |
| `/api/auth/*` | Registro, login, logout y sesión |
| `/api/sync/*` | Sincronización de favoritos, historial y Ver después |
| `/api/admin/*` | Gestión privada (protegido con `X-Admin-Password`) |

---

## Documentación

- **`docs/DESARROLLO.md`** — arquitectura interna: proveedores, extracción de streams, caché, D1 y lecciones técnicas.

## Licencia

MIT — ver [LICENSE](LICENSE).

> Hecho con la ayuda de un compañero de código IA. ✨