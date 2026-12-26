import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { IconChevronLeft } from '../components/Icons';
import { MediaCard } from '../components/MediaCard';
import { ApiError, api } from '../lib/api';
import type { Item, Playlist } from '../lib/types';

export function PlaylistPage() {
  const { id } = useParams();
  const playlistId = Number(id);
  const valid = Number.isInteger(playlistId) && playlistId > 0;
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [coverBroken, setCoverBroken] = useState(false);

  useEffect(() => {
    if (!valid) {
      setLoading(false);
      setError('Playlist inválida.');
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setCoverBroken(false);
    api
      .playlist(playlistId, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setPlaylist(res.playlist);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof ApiError && err.status === 404 ? 'Playlist no encontrada.' : 'No se pudo cargar la playlist.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [valid, playlistId]);

  if (loading) {
    return (
      <div className="page playlist-page">
        <div className="skeleton skeleton-line short" />
        <div className="skeleton skeleton-title" />
        <div className="media-grid">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="card-wrap">
              <div className="card">
                <div className="card-poster skeleton" />
                <div className="card-body">
                  <div className="skeleton skeleton-line" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !playlist) {
    return (
      <div className="page">
        <div className="empty-state">
          <h1>{error || 'Playlist no encontrada'}</h1>
          <Link to="/playlists" className="btn btn-primary">
            Ver playlists
          </Link>
        </div>
      </div>
    );
  }

  const items = (playlist.items ?? []) as Item[];

  return (
    <div className="page playlist-page">
      <Link to="/playlists" className="back-link">
        <IconChevronLeft size={16} /> Todas las playlists
      </Link>

      <header className="playlist-header">
        <div className="playlist-hero-cover">
          {playlist.cover && !coverBroken ? (
            <img src={playlist.cover} alt="" onError={() => setCoverBroken(true)} />
          ) : (
            <div className="card-fallback">{playlist.name.slice(0, 1)}</div>
          )}
        </div>
        <div>
          <span className="eyebrow">Playlist</span>
          <h1>{playlist.name}</h1>
          <p className="muted">{items.length} título{items.length === 1 ? '' : 's'}</p>
        </div>
      </header>

      {items.length === 0 ? (
        <div className="empty-state">
          <p>Esta playlist todavía no tiene títulos.</p>
        </div>
      ) : (
        <div className="media-grid">
          {items.map((item) => (
            <MediaCard key={`${item.type}-${item.id}`} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
