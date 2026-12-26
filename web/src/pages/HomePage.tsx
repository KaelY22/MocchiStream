import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { MediaCard } from '../components/MediaCard';
import { MediaRow } from '../components/MediaRow';
import { IconPlay } from '../components/Icons';
import { api } from '../lib/api';
import { detailPath, episodeLabel, progressPercent, scoreText, typeLabel, watchPath, yearOf } from '../lib/format';
import { useLibrary } from '../lib/library';
import type { Details, Item, Section } from '../lib/types';

const ROWS: { slug: string; title: string; ranked?: boolean }[] = [
  { slug: 'top10global', title: 'Top 10 de la semana', ranked: true },
  { slug: 'popular', title: 'Tendencias' },
  { slug: 'top', title: 'Mejor valoradas' },
  { slug: 'nuevos', title: 'Estrenos recientes' },
  { slug: 'originales', title: 'Originales de streaming' },
  { slug: 'kdrama', title: 'K-Dramas' },
  { slug: 'anime', title: 'Anime' },
];

export function HomePage() {
  const library = useLibrary();
  const [rows, setRows] = useState<Record<string, Item[]>>({});
  const [sections, setSections] = useState<Section[]>([]);
  const [hero, setHero] = useState<Item | null>(null);
  const [heroDetails, setHeroDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .sections(ctrl.signal)
      .then((secs) => {
        if (!ctrl.signal.aborted) setSections(secs);
      })
      .catch(() => {});
    Promise.allSettled(ROWS.map((r) => api.section(r.slug, 1, ctrl.signal))).then((results) => {
      if (ctrl.signal.aborted) return;
      const next: Record<string, Item[]> = {};
      results.forEach((res, i) => {
        if (res.status === 'fulfilled') next[ROWS[i].slug] = res.value;
      });
      setRows(next);
      setLoading(false);
      const pick = next.popular?.[0] ?? next.top10global?.[0] ?? next.top?.[0] ?? null;
      setHero(pick);
      if (pick) {
        api
          .details(pick.type, pick.id, ctrl.signal)
          .then((d) => {
            if (!ctrl.signal.aborted) setHeroDetails(d);
          })
          .catch(() => {});
      }
    });
    return () => ctrl.abort();
  }, []);

  const sectionTitles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of sections) map[s.slug] = s.title;
    return map;
  }, [sections]);

  const genres = useMemo(() => sections.filter((s) => s.slug.startsWith('genero-')), [sections]);

  const continueWatching = useMemo(() => {
    return library.history
      .filter((h) => h.duration > 0 && h.position > 0 && h.position / h.duration < 0.97)
      .slice(0, 10)
      .map((h) => ({
        entry: h,
        item: {
          id: h.id,
          type: h.type,
          title: h.title,
          poster: h.poster,
          year: h.year,
          release_date: h.release_date,
          anime: h.anime,
          score: null,
        } as Item,
      }));
  }, [library.history]);

  const heroTitle = heroDetails?.title ?? hero?.title ?? '';
  const heroScore = scoreText(heroDetails?.score ?? hero?.score);
  const heroYear = yearOf(heroDetails ?? hero ?? { year: null });

  return (
    <div className="page home-page">
      {hero ? (
        <section className="hero">
          {(heroDetails?.backdrop || hero.backdrop || hero.poster) && (
            <img className="hero-bg" src={heroDetails?.backdrop || hero.backdrop || hero.poster || ''} alt="" fetchPriority="high" />
          )}
          <div className="hero-shade" />
          <div className="hero-content">
            <span className="eyebrow">Destacado</span>
            <h1>{heroTitle}</h1>
            <div className="hero-meta">
              {heroScore && <span className="chip chip-score">★ {heroScore}</span>}
              {heroYear && <span>{heroYear}</span>}
              <span>{hero.anime ? 'Anime' : typeLabel(hero.type)}</span>
              {heroDetails?.genres?.slice(0, 2).map((g) => (
                <span key={g} className="chip">
                  {g}
                </span>
              ))}
            </div>
            {heroDetails?.overview && <p className="hero-desc">{heroDetails.overview}</p>}
            <div className="hero-actions">
              <Link className="btn btn-primary btn-lg" to={hero.type === 'tv' ? watchPath(hero, 1, 1) : watchPath(hero)}>
                <IconPlay size={18} /> Ver ahora
              </Link>
              <Link className="btn btn-ghost btn-lg" to={detailPath(hero)}>
                Más información
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <section className="hero hero-skeleton">
          <div className="hero-shade" />
          <div className="hero-content">
            <div className="skeleton skeleton-line short" />
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line" />
          </div>
        </section>
      )}

      <div className="home-body">
        {continueWatching.length > 0 && (
          <section className="row continue-row">
            <div className="row-head">
              <h2>Continuar viendo</h2>
              <Link to="/biblioteca/historial" className="row-more">
                Ver historial
              </Link>
            </div>
            <div className="row-scroll">
              {continueWatching.map(({ entry, item }) => (
                <MediaCard
                  key={`${entry.type}-${entry.id}-${entry.season}-${entry.episode}`}
                  item={item}
                  to={watchPath(entry, entry.season, entry.episode)}
                  subtitle={
                    entry.type === 'tv'
                      ? `${episodeLabel(entry.season, entry.episode)} · ${progressPercent(entry.position, entry.duration)}%`
                      : `${progressPercent(entry.position, entry.duration)}% visto`
                  }
                  progress={progressPercent(entry.position, entry.duration)}
                />
              ))}
            </div>
          </section>
        )}

        {ROWS.map((row) => (
          <MediaRow
            key={row.slug}
            title={sectionTitles[row.slug] || row.title}
            items={rows[row.slug] || []}
            loading={loading && !rows[row.slug]}
            ranked={row.ranked}
          />
        ))}

        {genres.length > 0 && (
          <section className="genre-block">
            <div className="row-head">
              <h2>Explora por género</h2>
            </div>
            <div className="genre-chips">
              {genres.map((g) => (
                <Link key={g.slug} to={`/explorar?genero=${encodeURIComponent(g.slug.replace(/^genero-/, ''))}`} className="genre-chip">
                  {g.title}
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
