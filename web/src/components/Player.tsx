import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type Hls from 'hls.js';
import { API_BASE } from '../lib/api';
import { downloadStream, proxyUrl } from '../lib/download';
import { formatTime } from '../lib/format';
import { toast } from '../lib/toast';
import type { PlayResult } from '../lib/types';
import { IconChevronLeft, IconDownload, IconPip, IconRefresh, IconSettings } from './Icons';

interface PlayerProps {
  stream: PlayResult | null;
  title: string;
  subtitle?: string;
  poster?: string | null;
  loading?: boolean;
  error?: string | null;
  resumeAt?: number;
  downloadName?: string;
  onBack: () => void;
  onRetry?: () => void;
  onError: (reason: string) => void;
  onTime?: (current: number, duration: number) => void;
  onPause?: () => void;
  onEnded?: () => void;
  children?: ReactNode;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function readSpeed(): number {
  try {
    const n = Number(localStorage.getItem('mocchi:speed'));
    if (SPEEDS.includes(n)) return n;
  } catch {
    /* ignore */
  }
  return 1;
}

export function Player({
  stream,
  title,
  subtitle,
  poster,
  loading,
  error,
  resumeAt = 0,
  downloadName,
  onBack,
  onRetry,
  onError,
  onTime,
  onPause,
  onEnded,
  children,
}: PlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastReportRef = useRef(0);
  const [speed, setSpeed] = useState(readSpeed);
  const speedRef = useRef(speed);
  const [levels, setLevels] = useState<{ index: number; label: string }[]>([]);
  const [autoQuality, setAutoQuality] = useState(true);
  const [level, setLevel] = useState(-1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const onErrorRef = useRef(onError);
  const onTimeRef = useRef(onTime);
  const onPauseRef = useRef(onPause);
  const onEndedRef = useRef(onEnded);
  const resumeRef = useRef(resumeAt);

  useEffect(() => {
    onErrorRef.current = onError;
    onTimeRef.current = onTime;
    onPauseRef.current = onPause;
    onEndedRef.current = onEnded;
    resumeRef.current = resumeAt;
    speedRef.current = speed;
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream || !stream.url || stream.iframe) return;

    let cancelled = false;
    let hls: Hls | null = null;
    let didResume = false;
    setSettingsOpen(false);
    setLevels([]);
    setAutoQuality(true);
    setLevel(-1);
    lastReportRef.current = 0;
    video.playbackRate = speedRef.current;
    const streamUrl = stream.url;
    const isDirect = !!stream.direct;

    const seekResume = () => {
      if (didResume) return;
      didResume = true;
      const at = resumeRef.current;
      if (at > 3 && Number.isFinite(video.duration) && at < video.duration * 0.93) {
        try {
          video.currentTime = at;
          toast(`Continuando en ${formatTime(at)}`);
        } catch {
          /* ignore */
        }
      }
    };

    const fail = (reason: string) => {
      if (cancelled) return;
      cancelled = true;
      if (hls) {
        hls.destroy();
        hls = null;
        hlsRef.current = null;
      }
      video.pause();
      onErrorRef.current(reason);
    };

    const onVideoError = () => {
      const code = video.error?.code;
      fail(`Error de reproducción${code ? ` (${code})` : ''}`);
    };

    const directUrl = isDirect ? streamUrl : proxyUrl(streamUrl, stream.referer);

    if (stream.type === 'hls') {
      video.addEventListener('error', onVideoError);
      import('hls.js')
        .then((mod) => {
          if (cancelled) return;
          const HlsLib = mod.default;
          if (HlsLib.isSupported()) {
            const rewrite = (url: string): string => {
              if (url.startsWith(API_BASE) || url.startsWith('/api/')) return url;
              if (isDirect) {
                try {
                  return new URL(url, streamUrl).href;
                } catch {
                  return url;
                }
              }
              return proxyUrl(url, stream.referer);
            };
            hls = new HlsLib({
              xhrSetup: (xhr, url) => {
                xhr.open('GET', rewrite(url), true);
              },
              fetchSetup: (ctx, init) => new Request(rewrite(ctx.url), init),
              manifestLoadingTimeOut: 10000,
              levelLoadingTimeOut: 10000,
              fragLoadingTimeOut: 8000,
              manifestLoadingMaxRetry: 3,
              levelLoadingMaxRetry: 3,
              fragLoadingMaxRetry: 2,
              progressive: false,
              maxBufferLength: 10,
              maxBufferSize: 20 * 1000 * 1000,
            });
            hlsRef.current = hls;
            hls.on(HlsLib.Events.MANIFEST_PARSED, (_evt, data) => {
              if (cancelled) return;
              const opts = (data.levels || [])
                .map((l, index) => ({ index, label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)}k` }))
                .reverse();
              setLevels(opts);
              seekResume();
              video.play().catch(() => {});
            });
            hls.on(HlsLib.Events.ERROR, (_evt, data) => {
              if (data.fatal) {
                const msg = data.err?.message ? data.err.message.slice(0, 90) : data.details || 'error';
                fail(msg);
              }
            });
            hls.loadSource(isDirect ? streamUrl : rewrite(streamUrl));
            hls.attachMedia(video);
          } else {
            video.src = directUrl;
            video.addEventListener('loadedmetadata', seekResume, { once: true });
            video.play().catch(() => {});
          }
        })
        .catch(() => {
          if (cancelled) return;
          video.src = directUrl;
          video.addEventListener('loadedmetadata', seekResume, { once: true });
          video.play().catch(() => {});
        });
    } else {
      video.src = directUrl;
      video.addEventListener('loadedmetadata', seekResume, { once: true });
      video.addEventListener('error', onVideoError, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      if (hls) {
        hls.destroy();
        hls = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeEventListener('loadedmetadata', seekResume);
      video.removeEventListener('error', onVideoError);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [stream]);

  const reportTime = useCallback(() => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    onTimeRef.current?.(v.currentTime, v.duration);
  }, []);

  const handleTimeUpdate = () => {
    const now = Date.now();
    if (now - lastReportRef.current < 3000) return;
    lastReportRef.current = now;
    reportTime();
  };

  const handlePause = () => {
    reportTime();
    onPauseRef.current?.();
  };

  const handleEnded = () => {
    reportTime();
    onEndedRef.current?.();
  };

  const changeSpeed = (value: number) => {
    setSpeed(value);
    speedRef.current = value;
    try {
      localStorage.setItem('mocchi:speed', String(value));
    } catch {
      /* ignore */
    }
    if (videoRef.current) videoRef.current.playbackRate = value;
  };

  const changeQuality = (value: number) => {
    if (value === -1) {
      setAutoQuality(true);
      setLevel(-1);
      if (hlsRef.current) hlsRef.current.currentLevel = -1;
    } else {
      setAutoQuality(false);
      setLevel(value);
      if (hlsRef.current) hlsRef.current.currentLevel = value;
    }
  };

  const handleDownload = async () => {
    if (!stream || downloading) return;
    setDownloading(true);
    toast('Preparando descarga…');
    try {
      await downloadStream(stream, downloadName || title, (msg) => toast(msg, 'info'));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo descargar el video.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handlePip = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      /* ignore */
    }
  };

  const canDownload = !!stream?.url && !stream.iframe && (stream.type === 'mp4' || stream.type === 'hls');
  const pipAvailable = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;

  return (
    <div className="player">
      <div className="player-stage">
        <video
          ref={videoRef}
          className="player-video"
          controls
          playsInline
          poster={poster || undefined}
          onTimeUpdate={handleTimeUpdate}
          onPause={handlePause}
          onEnded={handleEnded}
        />

        <div className="player-top">
          <div className="player-top-left">
            <button type="button" className="player-btn" onClick={onBack} aria-label="Volver">
              <IconChevronLeft size={22} />
            </button>
            <div className="player-top-info">
              <strong>{title}</strong>
              {subtitle && <span>{subtitle}</span>}
            </div>
          </div>
          <div className="player-top-right">
            {canDownload && (
              <button
                type="button"
                className="player-btn"
                onClick={handleDownload}
                disabled={downloading}
                aria-label="Descargar"
                title="Descargar"
              >
                <IconDownload size={20} />
              </button>
            )}
            {pipAvailable && stream?.url && (
              <button type="button" className="player-btn" onClick={handlePip} aria-label="Mini reproductor" title="Mini reproductor">
                <IconPip size={20} />
              </button>
            )}
            <button
              type="button"
              className="player-btn"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Ajustes de reproducción"
              title="Ajustes"
              aria-expanded={settingsOpen}
            >
              <IconSettings size={20} />
            </button>
          </div>
        </div>

        {settingsOpen && (
          <>
            <button
              type="button"
              className="player-settings-backdrop"
              aria-label="Cerrar ajustes"
              onClick={() => setSettingsOpen(false)}
            />
            <div className="player-settings" role="dialog" aria-label="Ajustes de reproducción">
              <div className="player-settings-group">
                <span className="player-settings-label">Velocidad</span>
                <div className="player-chips">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`player-chip${speed === s ? ' active' : ''}`}
                      onClick={() => changeSpeed(s)}
                    >
                      {s === 1 ? 'Normal' : `${s}×`}
                    </button>
                  ))}
                </div>
              </div>
              {levels.length > 1 && (
                <div className="player-settings-group">
                  <span className="player-settings-label">Calidad</span>
                  <div className="player-chips">
                    <button
                      type="button"
                      className={`player-chip${autoQuality ? ' active' : ''}`}
                      onClick={() => changeQuality(-1)}
                    >
                      Auto
                    </button>
                    {levels.map((l) => (
                      <button
                        key={l.index}
                        type="button"
                        className={`player-chip${!autoQuality && level === l.index ? ' active' : ''}`}
                        onClick={() => changeQuality(l.index)}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {loading && !error && (
          <div className="player-overlay">
            <span className="spinner" aria-hidden="true" />
            <p>Buscando la mejor fuente…</p>
          </div>
        )}

        {error && !loading && (
          <div className="player-overlay player-error">
            <p>{error}</p>
            <div className="player-overlay-actions">
              {onRetry && (
                <button type="button" className="btn btn-primary" onClick={onRetry}>
                  <IconRefresh size={16} /> Reintentar
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onBack}>
                Volver
              </button>
            </div>
          </div>
        )}

        {!loading && !error && !stream && (
          <div className="player-overlay">
            <p>No hay una fuente disponible para este título.</p>
          </div>
        )}

        {children}
      </div>
    </div>
  );
}
