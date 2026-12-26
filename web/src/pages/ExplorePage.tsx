import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { MediaCard } from '../components/MediaCard';
import { IconSearch } from '../components/Icons';
import { api } from '../lib/api';
import { ApiError } from '../lib/api';
import type { Item, Section } from '../lib/types';

function prettyGenre(slug: string): string {
  const s = slug.replace(/^genero-/, '').replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const genero = (params.get('genero') || '').trim();
  const [input, setInput] = useState(q);
  const [sections, setSections] = useState<Section[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .sections(ctrl.signal)
      .then((s) => {
        if (!ctrl.signal.aborted) setSections(s);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    setInput(q);
  }, [q]);

  useEffect(() => {
    const next = input.trim();
    if (next === q) return;
    const timer = setTimeout(() => {
      const sp = new URLSearchParams();
      if (next) sp.set('q', next);
      setParams(sp, { replace: true });
    }, 380);
    return () => clearTimeout(timer);
  }, [input, q, setParams]);

  useEffect(() => {
    if (!q && !genero) {
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    const task = q ? api.search(q, ctrl.signal) : api.section(`genero-${genero}`, 1, ctrl.signal);
    task
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setItems(res);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setItems([]);
        setError(err instanceof ApiError ? err.message : 'No se pudo completar la búsqueda.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [q, genero]);

  const genres = useMemo(() => sections.filter((s) => s.slug.startsWith('genero-')), [sections]);

  const genreTitle = useMemo(() => {
    if (!genero) return '';
    const slug = `genero-${genero}`;
    return sections.find((s) => s.slug === slug)?.title || prettyGenre(genero);
  }, [genero, sections]);

  const clearSearch = () => {
    setInput('');
    setParams(new URLSearchParams(), { replace: true });
  };

  const hasQuery = !!q || !!genero;

  return (
    <div className="page explore-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Catálogo</span>
          <h1>Explorar</h1>
        </div>
        <div className="search-box">
          <IconSearch size={18} />
          <input
            type="search"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (genero && e.target.value.trim()) {
                const sp = new URLSearchParams();
                if (e.target.value.trim()) sp.set('q', e.target.value.trim());
                setParams(sp, { replace: true });
              }
            }}
            placeholder="Buscar una película, serie o anime…"
            aria-label="Buscar en el catálogo"
          />
        </div>
      </div>

      {!hasQuery && (
        <section className="genres-section">
          <h2>Géneros</h2>
          <div className="genre-grid">
            {genres.map((g) => (
              <Link
                key={g.slug}
                to={`/explorar?genero=${encodeURIComponent(g.slug.replace(/^genero-/, ''))}`}
                className="genre-card"
              >
                <span>{g.title}</span>
              </Link>
            ))}
            {!genres.length && Array.from({ length: 10 }).map((_, i) => <div key={i} className="genre-card skeleton" />)}
          </div>
        </section>
      )}

      {hasQuery && (
        <section className="results-section">
          <div className="results-head">
            <h2>{q ? `Resultados para “${q}”` : genreTitle}</h2>
            {!loading && !error && <span className="results-count">{items.length} títulos</span>}
            {hasQuery && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearSearch}>
                Limpiar
              </button>
            )}
          </div>

          {loading && (
            <div className="media-grid">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="card-wrap">
                  <div className="card">
                    <div className="card-poster skeleton" />
                    <div className="card-body">
                      <div className="skeleton skeleton-line" />
                      <div className="skeleton skeleton-line short" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="empty-state">
              <p>{error}</p>
            </div>
          )}

          {!loading && !error && items.length === 0 && (
            <div className="empty-state">
              <p>No encontramos títulos para esa búsqueda.</p>
              <p className="muted">Prueba con otro nombre o explora por género.</p>
            </div>
          )}

          {!loading && !error && items.length > 0 && (
            <div className="media-grid">
              {items.map((item) => (
                <MediaCard key={`${item.type}-${item.id}`} item={item} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
