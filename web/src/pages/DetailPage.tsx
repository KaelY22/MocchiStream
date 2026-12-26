import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { IconBookmark, IconCheck, IconHeart, IconPlay } from '../components/Icons';
import { ApiError, api } from '../lib/api';
import {
  episodeLabel,
  formatRuntime,
  isCompleted,
  progressPercent,
  scoreText,
  typeLabel,
  watchPath,
  yearOf,
} from '../lib/format';
import { isFavorite, isWatchLater, latestHistoryFor, toggleFavorite, toggleWatchLater, useLibrary } from '../lib/library';
import { toast } from '../lib/toast';
import type { Details, EpisodeInfo, MediaType } from '../lib/types';

export function DetailPage() {
  const { type, id } = useParams();
  const mediaType: MediaType | null = type === 'movie' || type === 'tv' ? type : null;
  const itemId = Number(id);
  const valid = mediaType !== null && Number.isInteger(itemId) && itemId > 0;

  const library = useLibrary();
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSeason, setActiveSeason] = useState<number | null>(null);
  const [episodesBySeason, setEpisodesBySeason] = useState<Record<number, EpisodeInfo[]>>({});
  const [seasonLoading, setSeasonLoading] = useState(false);
  const [seasonError, setSeasonError] = useState<string | null>(null);
  const [backdropBroken, setBackdropBroken] = useState(false);
  const [posterBroken, setPosterBroken] = useState(false);

  useEffect(() => {
    if (!valid || !mediaType) {
      setLoading(false);
      setError('Título inválido.');
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setDetails(null);
    setEpisodesBySeason({});
    setActiveSeason(null);
    setBackdropBroken(false);
    setPosterBroken(false);
    api
      .details(mediaType, itemId, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setDetails(d);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof ApiError && err.status === 404 ? 'No encontramos este título.' : 'No se pudo cargar la información.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [valid, mediaType, itemId]);

  useEffect(() => {
    if (!details || details.type !== 'tv') return;
    const list = details.seasons ?? [];
    if (!list.length) return;
    setActiveSeason((prev) => {
      if (prev !== null && list.some((s) => s.season === prev)) return prev;
      const latest = latestHistoryFor(details.id, 'tv');
      if (latest && list.some((s) => s.season === latest.season)) return latest.season;
      return list[0].season;
    });
  }, [details]);

  useEffect(() => {
    if (!details || details.type !== 'tv' || activeSeason === null) return;
    if (episodesBySeason[activeSeason]) return;
    const ctrl = new AbortController();
    setSeasonLoading(true);
    setSeasonError(null);
    api
      .season(details.id, activeSeason, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setEpisodesBySeason((prev) => ({ ...prev, [activeSeason]: res.episodes }));
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSeasonError('No se pudieron cargar los episodios.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setSeasonLoading(false);
      });
    return () => ctrl.abort();
  }, [details, activeSeason, episodesBySeason]);

  const historyForItem = useMemo(() => {
    if (!details) return [];
    return library.history.filter((h) => h.id === details.id && h.type === details.type);
  }, [library.history, details]);

  if (loading) {
    return (
      <div className="page detail-page">
        <div className="detail-hero">
          <div className="detail-poster skeleton" />
          <div className="detail-info">
            <div className="skeleton skeleton-line short" />
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line short" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="page">
        <div className="empty-state">
          <h1>{error || 'Título no encontrado'}</h1>
          <Link to="/" className="btn btn-primary">
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  const fav = isFavorite(details);
  const wl = isWatchLater(details);
  const score = scoreText(details.score);
  const year = yearOf(details);
  const latest = latestHistoryFor(details.id, details.type);
  const seasons = details.seasons ?? [];

  let playLabel = 'Reproducir';
  let playTo = watchPath(details);
  if (details.type === 'tv') {
    if (latest && seasons.some((s) => s.season === latest.season) && !isCompleted(latest)) {
      playLabel = `Continuar ${episodeLabel(latest.season, latest.episode)}`;
      playTo = watchPath(details, latest.season, latest.episode);
    } else {
      const first = seasons[0]?.season ?? 1;
      playTo = watchPath(details, first, 1);
      playLabel = first === 1 ? 'Ver desde el inicio' : `Ver T${first} E1`;
    }
  } else if (latest && latest.position > 10 && !isCompleted(latest)) {
    playLabel = 'Continuar viendo';
  }

  const onFav = () => toast(toggleFavorite(details) ? 'Añadido a favoritos' : 'Quitado de favoritos', 'success');
  const onWl = () => toast(toggleWatchLater(details) ? 'Añadido a Ver después' : 'Quitado de Ver después', 'success');

  const backdropSrc = details.backdrop && !backdropBroken ? details.backdrop : null;
  const posterSrc = details.poster && !posterBroken ? details.poster : null;
  const activeEpisodes = activeSeason !== null ? episodesBySeason[activeSeason] : undefined;

  return (
    <div className="detail-page">
      <div className="detail-backdrop" aria-hidden="true">
        {backdropSrc && <img src={backdropSrc} alt="" onError={() => setBackdropBroken(true)} />}
        <div className="detail-backdrop-shade" />
      </div>

      <div className="detail-hero">
        <div className="detail-poster">
          {posterSrc ? (
            <img src={posterSrc} alt={details.title} onError={() => setPosterBroken(true)} />
          ) : (
            <div className="card-fallback">{details.title.slice(0, 1)}</div>
          )}
        </div>

        <div className="detail-info">
          <span className="eyebrow">
            {details.anime ? 'Anime' : typeLabel(details.type)}
            {year ? ` · ${year}` : ''}
          </span>
          <h1>{details.title}</h1>

          <div className="detail-meta">
            {score && <span className="chip chip-score">★ {score}</span>}
            {details.type === 'movie' && details.runtime ? <span>{formatRuntime(details.runtime)}</span> : null}
            {details.type === 'tv' && seasons.length ? <span>{seasons.length} temporada{seasons.length === 1 ? '' : 's'}</span> : null}
            {details.genres.map((g) => (
              <span key={g} className="chip">
                {g}
              </span>
            ))}
            {details.imdb && (
              <a className="chip chip-link" href={`https://www.imdb.com/title/${details.imdb}/`} target="_blank" rel="noreferrer noopener">
                IMDb
              </a>
            )}
          </div>

          <p className="detail-overview">{details.overview || 'Sin sinopsis disponible por ahora.'}</p>

          <div className="detail-actions">
            <Link className="btn btn-primary btn-lg" to={playTo}>
              <IconPlay size={18} /> {playLabel}
            </Link>
            <button type="button" className={`btn btn-ghost btn-lg${fav ? ' active' : ''}`} onClick={onFav} aria-pressed={fav}>
              <IconHeart size={18} filled={fav} /> {fav ? 'En favoritos' : 'Favoritos'}
            </button>
            <button type="button" className={`btn btn-ghost btn-lg${wl ? ' active' : ''}`} onClick={onWl} aria-pressed={wl}>
              <IconBookmark size={18} filled={wl} /> {wl ? 'En Ver después' : 'Ver después'}
            </button>
          </div>
        </div>
      </div>

      <div className="detail-body">
        {details.type === 'tv' && (
          <section className="episodes-section">
            <div className="row-head">
              <h2>Episodios</h2>
            </div>
            {seasons.length > 0 && (
              <div className="season-pills" role="tablist" aria-label="Temporadas">
                {seasons.map((s) => (
                  <button
                    key={s.season}
                    type="button"
                    role="tab"
                    aria-selected={activeSeason === s.season}
                    className={`season-pill${activeSeason === s.season ? ' active' : ''}`}
                    onClick={() => setActiveSeason(s.season)}
                  >
                    {s.name || `Temporada ${s.season}`}
                    <span className="season-count">{s.episode_count}</span>
                  </button>
                ))}
              </div>
            )}

            {seasonLoading && !activeEpisodes && (
              <div className="episode-list">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="episode-row">
                    <div className="episode-thumb skeleton" />
                    <div className="episode-info">
                      <div className="skeleton skeleton-line" />
                      <div className="skeleton skeleton-line short" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {seasonError && !seasonLoading && <p className="muted">{seasonError}</p>}

            {activeEpisodes && activeEpisodes.length === 0 && !seasonLoading && (
              <p className="muted">No hay episodios listados para esta temporada.</p>
            )}

            {activeEpisodes && activeEpisodes.length > 0 && (
              <div className="episode-list">
                {activeEpisodes.map((ep) => {
                  const entry = activeSeason !== null
                    ? historyForItem.find((h) => h.season === activeSeason && h.episode === ep.episode)
                    : undefined;
                  const pct = entry ? progressPercent(entry.position, entry.duration) : 0;
                  const watched = !!entry && isCompleted(entry);
                  return (
                    <article key={`${ep.season}-${ep.episode}`} className="episode-row">
                      <Link
                        to={watchPath(details, ep.season, ep.episode)}
                        className="episode-thumb"
                        aria-label={`Ver ${ep.name}`}
                      >
                        {ep.still ? (
                          <img src={ep.still} alt="" loading="lazy" />
                        ) : (
                          <div className="episode-thumb-fallback">{ep.episode}</div>
                        )}
                        <span className="episode-play">
                          <IconPlay size={16} />
                        </span>
                        {pct > 0 && !watched && (
                          <span className="episode-progress">
                            <span style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </Link>
                      <div className="episode-info">
                        <div className="episode-title-line">
                          <strong>
                            {ep.episode}. {ep.name}
                          </strong>
                          {watched && (
                            <span className="episode-watched" title="Visto">
                              <IconCheck size={14} />
                            </span>
                          )}
                        </div>
                        <span className="episode-meta">
                          {[ep.air_date?.slice(0, 4), formatRuntime(ep.runtime)].filter(Boolean).join(' · ') || `Episodio ${ep.episode}`}
                        </span>
                        {ep.overview && <p className="episode-overview">{ep.overview}</p>}
                      </div>
                      <Link to={watchPath(details, ep.season, ep.episode)} className="btn btn-ghost btn-sm episode-cta">
                        <IconPlay size={14} /> Ver
                      </Link>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
