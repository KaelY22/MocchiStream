import type { ReactNode } from 'react';
import { Link, NavLink, Navigate, useParams } from 'react-router';
import { IconClose, IconPlay, IconTrash } from '../components/Icons';
import { MediaCard } from '../components/MediaCard';
import { episodeLabel, isCompleted, progressPercent, relativeDate, watchPath } from '../lib/format';
import { removeHistory, toggleFavorite, toggleWatchLater, useLibrary } from '../lib/library';
import { toast } from '../lib/toast';
import type { Item } from '../lib/types';

const KINDS = [
  { key: 'favoritos', label: 'Favoritos' },
  { key: 'ver-despues', label: 'Ver después' },
  { key: 'historial', label: 'Historial' },
];

export function LibraryPage() {
  const { kind } = useParams();
  const library = useLibrary();
  const active = kind === 'ver-despues' || kind === 'historial' ? kind : kind === 'favoritos' ? 'favoritos' : null;

  if (!active) return <Navigate to="/biblioteca/favoritos" replace />;

  return (
    <div className="page library-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Tu colección</span>
          <h1>Mi biblioteca</h1>
        </div>
      </div>

      <nav className="tab-nav" aria-label="Secciones de la biblioteca">
        {KINDS.map((k) => (
          <NavLink key={k.key} to={`/biblioteca/${k.key}`} className={({ isActive }) => `tab-pill${isActive ? ' active' : ''}`}>
            {k.label}
          </NavLink>
        ))}
      </nav>

      {active === 'favoritos' && (
        <section>
          {library.favorites.length === 0 ? (
            <EmptyState
              title="Aún no tienes favoritos"
              text="Toca el corazón en cualquier título para guardarlo aquí y tenerlo a mano."
              cta={<Link className="btn btn-primary" to="/explorar">Explorar catálogo</Link>}
            />
          ) : (
            <div className="media-grid">
              {library.favorites.map((item) => (
                <MediaCard
                  key={`${item.type}-${item.id}`}
                  item={item as Item}
                  action={
                    <button
                      type="button"
                      className="icon-fab"
                      aria-label={`Quitar ${item.title} de favoritos`}
                      title="Quitar de favoritos"
                      onClick={() => {
                        toggleFavorite(item);
                        toast('Quitado de favoritos');
                      }}
                    >
                      <IconClose size={16} />
                    </button>
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}

      {active === 'ver-despues' && (
        <section>
          {library.watchLater.length === 0 ? (
            <EmptyState
              title="Nada en Ver después"
              text="Usa el marcador en un título para guardarlo y verlo más tarde en cualquier dispositivo."
              cta={<Link className="btn btn-primary" to="/explorar">Explorar catálogo</Link>}
            />
          ) : (
            <div className="media-grid">
              {library.watchLater.map((item) => (
                <MediaCard
                  key={`${item.type}-${item.id}`}
                  item={item as Item}
                  action={
                    <button
                      type="button"
                      className="icon-fab"
                      aria-label={`Quitar ${item.title} de Ver después`}
                      title="Quitar de Ver después"
                      onClick={() => {
                        toggleWatchLater(item);
                        toast('Quitado de Ver después');
                      }}
                    >
                      <IconClose size={16} />
                    </button>
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}

      {active === 'historial' && (
        <section>
          {library.history.length === 0 ? (
            <EmptyState
              title="Todavía no has reproducido nada"
              text="Cuando empieces a ver algo, lo encontrarás aquí para continuar donde lo dejaste."
              cta={<Link className="btn btn-primary" to="/">Ver inicio</Link>}
            />
          ) : (
            <div className="history-list">
              {library.history.map((entry) => {
                const pct = progressPercent(entry.position, entry.duration);
                const watched = isCompleted(entry);
                const hasProgress = entry.duration > 0;
                const to = entry.type === 'tv' ? watchPath(entry, entry.season, entry.episode) : watchPath(entry);
                return (
                  <article key={`${entry.type}-${entry.id}-${entry.season}-${entry.episode}`} className="history-row">
                    <Link to={to} className="history-thumb" aria-label={`Continuar ${entry.title}`}>
                      {entry.poster ? <img src={entry.poster} alt="" loading="lazy" /> : <div className="card-fallback">{entry.title.slice(0, 1)}</div>}
                      <span className="history-thumb-play">
                        <IconPlay size={16} />
                      </span>
                    </Link>
                    <div className="history-info">
                      <Link to={to} className="history-title">
                        {entry.title}
                      </Link>
                      <span className="history-meta">
                        {[entry.type === 'tv' ? episodeLabel(entry.season, entry.episode) : 'Película', watched ? 'Visto' : hasProgress ? `${pct}%` : null, relativeDate(entry.updated_at)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {hasProgress && (
                        <span className="history-progress" aria-hidden="true">
                          <span style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
                        </span>
                      )}
                    </div>
                    <div className="history-actions">
                      <Link to={to} className="btn btn-ghost btn-sm">
                        <IconPlay size={14} /> {watched ? 'Ver de nuevo' : hasProgress ? 'Continuar' : 'Ver'}
                      </Link>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Quitar ${entry.title} del historial`}
                        title="Quitar del historial"
                        onClick={() => {
                          if (entry.type === 'tv') removeHistory(entry.id, entry.type, entry.season, entry.episode);
                          else removeHistory(entry.id, entry.type);
                          toast('Quitado del historial');
                        }}
                      >
                        <IconTrash size={16} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function EmptyState({ title, text, cta }: { title: string; text: string; cta?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      <p className="muted">{text}</p>
      {cta}
    </div>
  );
}
