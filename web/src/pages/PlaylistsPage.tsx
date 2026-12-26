import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../lib/api';
import type { PlaylistSummary } from '../lib/types';

export function PlaylistsPage() {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .playlists(ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setPlaylists(res.playlists || []);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err instanceof ApiError ? err.message : 'No se pudieron cargar las playlists.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, []);

  return (
    <div className="page playlists-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Colecciones curadas</span>
          <h1>Playlists</h1>
        </div>
      </div>

      {loading && (
        <div className="playlist-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="playlist-card skeleton-card">
              <div className="playlist-cover skeleton" />
              <div className="skeleton skeleton-line" />
            </div>
          ))}
        </div>
      )}

      {!loading && error && <div className="empty-state"><p>{error}</p></div>}

      {!loading && !error && playlists.length === 0 && (
        <div className="empty-state">
          <h2>Aún no hay playlists</h2>
          <p className="muted">Pronto encontrarás colecciones de películas, sagas y géneros.</p>
        </div>
      )}

      {!loading && !error && playlists.length > 0 && (
        <div className="playlist-grid">
          {playlists.map((p) => (
            <Link key={p.id} to={`/playlist/${p.id}`} className="playlist-card">
              <div className="playlist-cover">
                {p.cover ? <img src={p.cover} alt="" loading="lazy" /> : <div className="card-fallback">{p.name.slice(0, 1)}</div>}
              </div>
              <div className="playlist-card-info">
                <strong>{p.name}</strong>
                <span>{p.count} título{p.count === 1 ? '' : 's'}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
