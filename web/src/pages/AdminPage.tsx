import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { IconRefresh, IconTrash } from '../components/Icons';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { typeLabel, yearOf } from '../lib/format';
import { toast } from '../lib/toast';
import type { AdminStats, Item, Playlist, PlaylistSummary } from '../lib/types';

type AdminTab = 'playlists' | 'stats' | 'cache';

const PURGE_SCOPES: { scope: string; label: string; hint: string }[] = [
  { scope: 'all', label: 'Todo', hint: 'Borra todas las claves de caché de la API.' },
  { scope: 'search', label: 'Búsquedas', hint: 'Resultados de /api/search.' },
  { scope: 'home', label: 'Inicio', hint: 'Secciones y portadas de la página principal.' },
  { scope: 'tmdb', label: 'TMDB', hint: 'Respuestas cacheadas de TMDB (detalles, temporadas).' },
  { scope: 'details', label: 'Detalles', hint: 'Fichas de títulos.' },
  { scope: 'play', label: 'Reproducción', hint: 'Resultados de /api/play.' },
  { scope: 'stream', label: 'Streams', hint: 'Resolución de enlaces y mirrors.' },
  { scope: 'miraculous', label: 'Miraculous', hint: 'Listados y manifiestos de Miraculous.' },
];

export function AdminPage() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<AdminTab>('playlists');

  if (loading) {
    return (
      <div className="page">
        <div className="empty-state">
          <span className="spinner" aria-hidden="true" />
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/entrar?next=/admin" replace />;
  if (!user.isAdmin) {
    return (
      <div className="page">
        <div className="empty-state">
          <h1>Acceso restringido</h1>
          <p className="muted">Esta sección es solo para administradores.</p>
          <Link to="/" className="btn btn-primary">
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page admin-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Administración</span>
          <h1>Panel admin</h1>
        </div>
      </div>

      <nav className="tab-nav" aria-label="Secciones de administración">
        {(
          [
            ['playlists', 'Playlists'],
            ['stats', 'Estadísticas'],
            ['cache', 'Caché'],
          ] as [AdminTab, string][]
        ).map(([key, label]) => (
          <button key={key} type="button" className={`tab-pill${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === 'playlists' && <PlaylistsTab />}
      {tab === 'stats' && <StatsTab />}
      {tab === 'cache' && <CacheTab />}
    </div>
  );
}

function PlaylistsTab() {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Playlist | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCover, setNewCover] = useState('');
  const [creating, setCreating] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCover, setEditCover] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Item[]>([]);
  const [searching, setSearching] = useState(false);
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const loadList = useCallback(async () => {
    try {
      const res = await api.admin.playlists();
      setPlaylists(res.playlists || []);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudieron cargar las playlists.', 'error');
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    try {
      const res = await api.admin.playlist(id);
      setDetail(res.playlist);
      setEditName(res.playlist.name);
      setEditCover(res.playlist.cover || '');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo cargar la playlist.', 'error');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      return;
    }
    setAdded({});
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      api
        .search(q, ctrl.signal)
        .then((items) => {
          if (!ctrl.signal.aborted) setResults(items.slice(0, 8));
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setSearching(false);
        });
    }, 380);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [search]);

  const create = async () => {
    const name = newName.trim();
    if (!name) {
      toast('Escribe un nombre para la playlist.', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await api.admin.createPlaylist({ name, cover: newCover.trim() || undefined });
      setNewName('');
      setNewCover('');
      await loadList();
      setSelectedId(res.id);
      toast('Playlist creada', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo crear la playlist.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const save = async () => {
    if (selectedId === null) return;
    const name = editName.trim();
    if (!name) {
      toast('El nombre no puede estar vacío.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.admin.updatePlaylist(selectedId, { name, cover: editCover.trim() });
      await Promise.all([loadList(), loadDetail(selectedId)]);
      toast('Cambios guardados', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo guardar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removePlaylist = async () => {
    if (selectedId === null || !detail) return;
    if (!window.confirm(`¿Eliminar la playlist “${detail.name}” y todos sus títulos?`)) return;
    try {
      await api.admin.deletePlaylist(selectedId);
      setSelectedId(null);
      await loadList();
      toast('Playlist eliminada', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo eliminar.', 'error');
    }
  };

  const removeItem = async (rowId: number) => {
    if (selectedId === null) return;
    try {
      await api.admin.removeItem(selectedId, rowId);
      setDetail((d) => (d ? { ...d, items: (d.items || []).filter((i) => i.rowId !== rowId) } : d));
      void loadList();
      toast('Título quitado de la playlist', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo quitar el título.', 'error');
    }
  };

  const addItem = async (item: Item) => {
    if (selectedId === null) return;
    const key = `${item.type}:${item.id}`;
    try {
      await api.admin.addItem(selectedId, String(item.id), item.type);
      setAdded((prev) => ({ ...prev, [key]: true }));
      await loadDetail(selectedId);
      void loadList();
      toast('Título añadido', 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo añadir el título.', 'error');
    }
  };

  return (
    <div className="admin-playlists">
      <aside className="panel admin-side">
        <h2>Playlists</h2>
        {listLoading ? (
          <div className="stack-skeleton">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-line" />
            ))}
          </div>
        ) : (
          <ul className="admin-pl-list">
            {playlists.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={selectedId === p.id ? 'active' : ''}
                  onClick={() => setSelectedId(p.id)}
                >
                  <span>{p.name}</span>
                  <span className="muted">{p.count}</span>
                </button>
              </li>
            ))}
            {!playlists.length && <li className="muted">No hay playlists.</li>}
          </ul>
        )}

        <div className="admin-create">
          <h3>Nueva playlist</h3>
          <label className="field">
            <span>Nombre</span>
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="Ej. Studio Ghibli" />
          </label>
          <label className="field">
            <span>Portada (URL opcional)</span>
            <input type="url" value={newCover} onChange={(e) => setNewCover(e.target.value)} placeholder="https://…" />
          </label>
          <button type="button" className="btn btn-primary" onClick={create} disabled={creating}>
            {creating ? 'Creando…' : 'Crear playlist'}
          </button>
        </div>
      </aside>

      <section className="panel admin-editor">
        {selectedId === null ? (
          <div className="empty-state compact">
            <p className="muted">Selecciona una playlist de la izquierda para editarla o añadir títulos.</p>
          </div>
        ) : detailLoading || !detail ? (
          <div className="stack-skeleton">
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line" />
          </div>
        ) : (
          <>
            <div className="admin-editor-head">
              <h2>{detail.name}</h2>
              <span className="muted">{(detail.items || []).length}/50 títulos</span>
            </div>

            <div className="admin-edit-form">
              <label className="field">
                <span>Nombre</span>
                <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={60} />
              </label>
              <label className="field">
                <span>Portada (URL)</span>
                <input type="url" value={editCover} onChange={(e) => setEditCover(e.target.value)} placeholder="Vacío para quitar portada" />
              </label>
              <div className="admin-edit-actions">
                <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
                  {saving ? 'Guardando…' : 'Guardar cambios'}
                </button>
                <button type="button" className="btn btn-danger-ghost" onClick={removePlaylist}>
                  <IconTrash size={16} /> Eliminar playlist
                </button>
              </div>
            </div>

            <div className="admin-add-item">
              <h3>Añadir título</h3>
              <label className="field">
                <span>Buscar en TMDB</span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Escribe al menos 2 letras…"
                />
              </label>
              {searching && <p className="muted">Buscando…</p>}
              {!searching && results.length > 0 && (
                <ul className="admin-results">
                  {results.map((item) => {
                    const key = `${item.type}:${item.id}`;
                    return (
                      <li key={key}>
                        <span className="admin-result-title">
                          {item.title} <span className="muted">({yearOf(item) || '—'} · {typeLabel(item.type)})</span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => addItem(item)}
                          disabled={!!added[key]}
                        >
                          {added[key] ? 'Añadido' : 'Añadir'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="admin-items">
              <h3>Títulos en la playlist</h3>
              {(detail.items || []).length === 0 ? (
                <p className="muted">Todavía no hay títulos. Busca arriba para añadir el primero.</p>
              ) : (
                <ul>
                  {(detail.items || []).map((item) => (
                    <li key={item.rowId} className="admin-item">
                      <div className="admin-item-thumb">
                        {item.poster ? <img src={item.poster} alt="" loading="lazy" /> : <span>{item.title.slice(0, 1)}</span>}
                      </div>
                      <div className="admin-item-info">
                        <strong>{item.title}</strong>
                        <span className="muted">
                          {typeLabel(item.type)}
                          {item.year ? ` · ${item.year}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Quitar ${item.title}`}
                        title="Quitar de la playlist"
                        onClick={() => removeItem(item.rowId)}
                      >
                        <IconTrash size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function StatsTab() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api.admin
      .stats()
      .then(setStats)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'No se pudieron cargar las estadísticas.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="stat-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="panel skeleton skeleton-block" />
        ))}
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="empty-state">
        <p>{error || 'Sin datos'}</p>
        <button type="button" className="btn btn-ghost" onClick={load}>
          <IconRefresh size={16} /> Reintentar
        </button>
      </div>
    );
  }

  const cacheTotal = Object.values(stats.cache || {}).reduce((a, b) => a + b, 0);
  const cards: [string, number][] = [
    ['Usuarios', stats.users],
    ['Sesiones activas', stats.sessions],
    ['Playlists', stats.playlists],
    ['Títulos en playlists', stats.playlist_items],
    ['Enlaces de descarga', stats.download_links],
    ['Claves en caché', cacheTotal],
  ];

  return (
    <div className="stats-wrap">
      <div className="stat-grid">
        {cards.map(([label, value]) => (
          <div key={label} className="panel stat-card">
            <span className="muted">{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="admin-editor-head">
          <h2>Caché por tipo</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            <IconRefresh size={14} /> Actualizar
          </button>
        </div>
        <ul className="cache-breakdown">
          {Object.entries(stats.cache || {}).map(([k, v]) => (
            <li key={k}>
              <span>{k}</span>
              <strong>{v}</strong>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function CacheTab() {
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<{ scope: string; deleted: number; missing: number; failed: number; remaining: number } | null>(null);

  const purge = async (scope: string) => {
    if (scope === 'all' && !window.confirm('¿Vaciar toda la caché de la API? Las siguientes peticiones serán más lentas hasta que se regenere.')) {
      return;
    }
    setBusy(scope);
    try {
      const res = await api.admin.purge(scope);
      setLast(res);
      toast(`Caché purgada (${res.deleted} claves)`, 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'No se pudo purgar la caché.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="cache-wrap">
      <div className="panel">
        <h2>Purga de caché</h2>
        <p className="muted">
          Cada acción elimina hasta 500 claves; si quedan restantes, vuelve a pulsar el botón para continuar.
        </p>
        <div className="cache-grid">
          {PURGE_SCOPES.map((s) => (
            <button
              key={s.scope}
              type="button"
              className={`cache-card${s.scope === 'all' ? ' danger' : ''}`}
              onClick={() => purge(s.scope)}
              disabled={busy !== null}
            >
              <strong>{s.label}</strong>
              <span className="muted">{s.hint}</span>
              <em>{busy === s.scope ? 'Purgando…' : 'Purgar'}</em>
            </button>
          ))}
        </div>
      </div>
      {last && (
        <div className="panel">
          <h3>Último resultado · {last.scope}</h3>
          <p>
            Eliminadas: <strong>{last.deleted}</strong> · Ausentes: <strong>{last.missing}</strong> · Fallidas:{' '}
            <strong>{last.failed}</strong> · Restantes: <strong>{last.remaining}</strong>
          </p>
        </div>
      )}
    </div>
  );
}
