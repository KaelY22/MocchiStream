import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Player } from '../components/Player';
import { IconChevronLeft, IconChevronRight, IconDownload, IconRefresh } from '../components/Icons';
import { ApiError, api } from '../lib/api';
import { detailPath, episodeLabel, typeLabel, watchPath, yearOf } from '../lib/format';
import { findHistory, flushHistoryPush, latestHistoryFor, saveProgress, touchHistory } from '../lib/library';
import { toast } from '../lib/toast';
import type { Details, EpisodeInfo, MediaType, PlayResult } from '../lib/types';

type Phase = 'meta' | 'play' | 'ready' | 'iframe' | 'error';

export function WatchPage() {
  const { type, id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const mediaType: MediaType | null = type === 'movie' || type === 'tv' ? type : null;
  const itemId = Number(id);
  const valid = mediaType !== null && Number.isInteger(itemId) && itemId > 0;

  const [details, setDetails] = useState<Details | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('meta');
  const [stream, setStream] = useState<PlayResult | null>(null);
  const [iframeUrl, setIframeUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeInfo[]>([]);
  const [ended, setEnded] = useState(false);

  const playSeqRef = useRef(0);
  const streamFlagsRef = useRef({ triedNodirect: false, triedStream: false });

  const season = useMemo(() => {
    if (mediaType !== 'tv' || !valid) return 0;
    const raw = Number(searchParams.get('season'));
    if (Number.isInteger(raw) && raw > 0) return raw;
    const latest = latestHistoryFor(itemId, 'tv');
    return latest?.season ?? 1;
  }, [mediaType, valid, itemId, searchParams]);

  const episode = useMemo(() => {
    if (mediaType !== 'tv' || !valid) return 0;
    const raw = Number(searchParams.get('episode'));
    if (Number.isInteger(raw) && raw > 0) return raw;
    const latest = latestHistoryFor(itemId, 'tv');
    return latest && latest.season === season ? latest.episode : 1;
  }, [mediaType, valid, itemId, searchParams, season]);

  useEffect(() => {
    if (!valid || !mediaType) {
      setMetaLoading(false);
      setMetaError('Título inválido.');
      return;
    }
    const ctrl = new AbortController();
    setMetaLoading(true);
    setMetaError(null);
    setDetails(null);
    setEpisodes([]);
    setStream(null);
    setIframeUrl(null);
    setError(null);
    setEnded(false);
    setPhase('meta');
    api
      .details(mediaType, itemId, ctrl.signal)
      .then((d) => {
        if (!ctrl.signal.aborted) setDetails(d);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setMetaError(err instanceof ApiError && err.status === 404 ? 'No encontramos este título.' : 'No se pudo cargar la información.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setMetaLoading(false);
      });
    return () => ctrl.abort();
  }, [valid, mediaType, itemId]);

  useEffect(() => {
    if (!details || details.type !== 'tv') {
      setEpisodes([]);
      return;
    }
    const ctrl = new AbortController();
    api
      .season(details.id, season, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setEpisodes(res.episodes);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [details, season]);

  const runPlay = useCallback(
    async (nodirect: boolean) => {
      if (!details) return;
      const seq = ++playSeqRef.current;
      streamFlagsRef.current = { triedNodirect: nodirect, triedStream: false };
      setPhase('play');
      setError(null);
      setIframeUrl(null);
      setStream(null);
      setEnded(false);
      try {
        const result = await api.play({
          title: details.title,
          type: details.type,
          year: yearOf(details),
          id: details.id,
          season,
          episode,
          anime: details.anime,
          nodirect,
        });
        if (seq !== playSeqRef.current) return;
        if (result.ok && result.url) {
          setStream(result);
          setPhase('ready');
        } else if (result.iframe) {
          setIframeUrl(result.iframe);
          setPhase('iframe');
        } else {
          setPhase('error');
          setError(result.error || 'No se encontró una fuente para este título.');
        }
      } catch (err) {
        if (seq !== playSeqRef.current) return;
        setPhase('error');
        setError(err instanceof ApiError ? err.message : 'Error al buscar la fuente.');
      }
    },
    [details, season, episode],
  );

  useEffect(() => {
    if (!details) return;
    void runPlay(false);
    return () => {
      playSeqRef.current++;
    };
  }, [details, runPlay]);

  useEffect(() => {
    if (!details) return;
    if (phase !== 'ready' && phase !== 'iframe') return;
    touchHistory(details, season, episode);
  }, [phase, details, season, episode]);

  useEffect(() => {
    return () => {
      flushHistoryPush();
    };
  }, [itemId, mediaType, season, episode]);

  const handleStreamError = useCallback(
    (reason: string) => {
      const flags = streamFlagsRef.current;
      if (stream && stream.direct && !flags.triedNodirect && details) {
        flags.triedNodirect = true;
        toast('La fuente directa falló, buscando otra…');
        void runPlay(true);
        return;
      }
      if (stream && stream.sourceUrl && !flags.triedStream && details) {
        flags.triedStream = true;
        const src = stream.sourceUrl;
        const seq = playSeqRef.current;
        toast('Reintentando la fuente…');
        setPhase('play');
        setError(null);
        api
          .stream(src)
          .then((s) => {
            if (seq !== playSeqRef.current) return;
            if (s && s.ok && s.url) {
              setStream({ ...s, sourceUrl: src });
              setPhase('ready');
            } else {
              setPhase('error');
              setError('La fuente falló. Prueba de nuevo o elige otro título.');
            }
          })
          .catch(() => {
            if (seq !== playSeqRef.current) return;
            setPhase('error');
            setError('Error de red al reintentar la fuente.');
          });
        return;
      }
      setPhase('error');
      setError(`La fuente falló${reason ? ` (${reason.slice(0, 90)})` : ''}. Prueba de nuevo.`);
    },
    [stream, details, runPlay],
  );

  const handleTime = useCallback(
    (current: number, duration: number) => {
      if (!details) return;
      saveProgress(details, season, episode, current, duration);
    },
    [details, season, episode],
  );

  const handlePause = useCallback(() => {
    flushHistoryPush();
  }, []);

  const handleEnded = useCallback(() => {
    setEnded(true);
    flushHistoryPush();
  }, []);

  const navInfo = useMemo(() => {
    if (!details || details.type !== 'tv') {
      return { current: undefined as EpisodeInfo | undefined, next: undefined as { season: number; episode: number } | undefined, prev: undefined as { season: number; episode: number } | undefined };
    }
    const list = episodes;
    const seasons = details.seasons ?? [];
    const idx = list.findIndex((e) => e.episode === episode);
    const current = idx >= 0 ? list[idx] : undefined;
    let next: { season: number; episode: number } | undefined;
    let prev: { season: number; episode: number } | undefined;
    if (idx >= 0 && idx < list.length - 1) {
      next = { season, episode: list[idx + 1].episode };
    } else {
      const si = seasons.findIndex((s) => s.season === season);
      if (si >= 0 && si < seasons.length - 1) {
        const ns = seasons[si + 1];
        if (ns.episode_count > 0) next = { season: ns.season, episode: 1 };
      }
    }
    if (idx > 0) {
      prev = { season, episode: list[idx - 1].episode };
    } else {
      const si = seasons.findIndex((s) => s.season === season);
      if (si > 0) {
        const ps = seasons[si - 1];
        if (ps.episode_count > 0) prev = { season: ps.season, episode: ps.episode_count };
      }
    }
    return { current, next, prev };
  }, [details, episodes, season, episode]);

  const resumeAt = useMemo(() => {
    if (!details) return 0;
    const hist = findHistory(details.id, details.type, season, episode);
    if (hist && hist.position > 10 && hist.duration > 0 && hist.position < hist.duration * 0.93) return hist.position;
    return 0;
  }, [details, season, episode]);

  const backToDetail = useCallback(() => {
    flushHistoryPush();
    if (mediaType && valid) navigate(detailPath({ id: itemId, type: mediaType }));
    else navigate('/');
  }, [navigate, mediaType, valid, itemId]);

  if (metaLoading) {
    return (
      <div className="watch-page">
        <div className="watch-loading">
          <span className="spinner" aria-hidden="true" />
          <p>Cargando…</p>
        </div>
      </div>
    );
  }

  if (metaError || !details) {
    return (
      <div className="watch-page">
        <div className="watch-loading">
          <p>{metaError || 'Título no encontrado.'}</p>
          <Link to="/" className="btn btn-primary">
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  const title = details.title;
  const episodeText =
    details.type === 'tv' ? navInfo.current?.name || `Episodio ${episode}` : undefined;
  const subtitle =
    details.type === 'tv'
      ? `${episodeLabel(season, episode)}${episodeText ? ` · ${episodeText}` : ''}`
      : `${typeLabel(details.type)}${yearOf(details) ? ` · ${yearOf(details)}` : ''}`;

  const nextLink =
    details.type === 'tv' && navInfo.next ? watchPath(details, navInfo.next.season, navInfo.next.episode) : null;
  const prevLink =
    details.type === 'tv' && navInfo.prev ? watchPath(details, navInfo.prev.season, navInfo.prev.episode) : null;

  return (
    <div className="watch-page">
      <div className="watch-shell">
        {phase === 'iframe' && iframeUrl ? (
          <div className="player">
            <div className="player-stage">
              <div className="player-top">
                <div className="player-top-left">
                  <button type="button" className="player-btn" onClick={backToDetail} aria-label="Volver">
                    <IconChevronLeft size={22} />
                  </button>
                  <div className="player-top-info">
                    <strong>{title}</strong>
                    {subtitle && <span>{subtitle}</span>}
                  </div>
                </div>
                <div className="player-top-right">
                  <span className="badge-warn">Fuente externa</span>
                </div>
              </div>
              <iframe
                className="player-iframe"
                src={iframeUrl}
                title={`${title} — ${subtitle || ''}`}
                sandbox="allow-scripts allow-forms allow-popups allow-presentation allow-downloads"
                allowFullScreen
                referrerPolicy="no-referrer"
              />
            </div>
          </div>
        ) : (
          <Player
            stream={stream}
            title={title}
            subtitle={subtitle}
            poster={details.backdrop || details.poster}
            loading={phase === 'meta' || phase === 'play'}
            error={phase === 'error' ? error || 'No se pudo reproducir.' : null}
            resumeAt={resumeAt}
            downloadName={details.type === 'tv' ? `${title} ${episodeLabel(season, episode)}` : title}
            onBack={backToDetail}
            onRetry={() => void runPlay(false)}
            onError={handleStreamError}
            onTime={handleTime}
            onPause={handlePause}
            onEnded={handleEnded}
          >
            {ended && (
              <div className="player-ended">
                <p>{details.type === 'tv' ? 'Terminaste este episodio' : 'Terminaste la película'}</p>
                <div className="player-ended-actions">
                  {nextLink && (
                    <Link className="btn btn-primary" to={nextLink}>
                      Siguiente episodio
                    </Link>
                  )}
                  <Link className="btn btn-ghost" to={detailPath(details)}>
                    Ver detalle
                  </Link>
                </div>
              </div>
            )}
          </Player>
        )}

        {phase === 'iframe' && (
          <div className="watch-notice">
            <p>Estás viendo una fuente externa que puede incluir anuncios. Estamos migrando a fuentes limpias.</p>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void runPlay(false)}>
              <IconRefresh size={14} /> Reintentar fuente limpia
            </button>
          </div>
        )}

        <div className="watch-info">
          <div className="watch-info-text">
            <span className="eyebrow">
              {details.anime ? 'Anime' : typeLabel(details.type)}
              {details.type === 'tv' ? ` · ${episodeLabel(season, episode)}` : ''}
            </span>
            <h1>{title}</h1>
            {navInfo.current && (
              <h2>
                {navInfo.current.name}
                {navInfo.current.air_date ? ` · ${navInfo.current.air_date.slice(0, 4)}` : ''}
              </h2>
            )}
            <p className="watch-overview">{navInfo.current?.overview || details.overview}</p>
          </div>

          <div className="watch-nav">
            {prevLink && (
              <Link className="btn btn-ghost borderless" to={prevLink}>
                <IconChevronLeft size={16} /> Anterior
              </Link>
            )}
            <Link className="btn btn-ghost" to={detailPath(details)}>
              Ver detalle
            </Link>
            {nextLink && (
              <Link className="btn btn-primary" to={nextLink}>
                Siguiente <IconChevronRight size={16} />
              </Link>
            )}
          </div>
        </div>

        {stream && phase === 'ready' && (
          <div className="watch-download-line">
            <IconDownload size={16} />
            <span>¿Sin internet? Usa el botón de descarga dentro del reproductor o vuelve cuando quieras: tu progreso queda guardado.</span>
          </div>
        )}
      </div>
    </div>
  );
}
