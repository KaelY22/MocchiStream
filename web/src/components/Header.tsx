import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../lib/auth';
import { toast } from '../lib/toast';
import { IconCompass, IconHeart, IconHome, IconLibrary, IconList, IconLogout, IconSearch, IconUser } from './Icons';

export function Header() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (location.pathname === '/explorar') {
      const q = new URLSearchParams(location.search).get('q') || '';
      setQuery(q);
    }
  }, [location.pathname, location.search]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/explorar?q=${encodeURIComponent(q)}` : '/explorar');
  };

  const handleLogout = async () => {
    await logout();
    toast('Sesión cerrada');
    navigate('/');
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link to="/" className="brand" aria-label="MocchiStream, inicio">
          <img src="/icons/icon-192.png" alt="" width={30} height={30} />
          <span>
            Mocchi<strong>Stream</strong>
          </span>
        </Link>

        <nav className="main-nav" aria-label="Navegación principal">
          <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            <IconHome size={18} />
            <span>Inicio</span>
          </NavLink>
          <NavLink to="/explorar" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            <IconCompass size={18} />
            <span>Explorar</span>
          </NavLink>
          <NavLink to="/playlists" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            <IconList size={18} />
            <span>Playlists</span>
          </NavLink>
          <NavLink
            to="/biblioteca/favoritos"
            className={({ isActive }) => `nav-link${isActive || location.pathname.startsWith('/biblioteca') ? ' active' : ''}`}
          >
            <IconLibrary size={18} />
            <span>Mi biblioteca</span>
          </NavLink>
        </nav>

        <form className="header-search" onSubmit={submit} role="search">
          <IconSearch size={18} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar películas, series, anime…"
            aria-label="Buscar"
          />
        </form>

        <div className="header-actions">
          {user ? (
            <details className="user-menu">
              <summary aria-label={`Cuenta de ${user.username}`}>
                <span className="user-avatar">
                  <IconUser size={18} />
                </span>
                <span className="user-name">{user.username}</span>
              </summary>
              <div className="user-dropdown">
                <Link to="/cuenta">
                  <IconUser size={16} /> Mi cuenta
                </Link>
                <Link to="/biblioteca/favoritos">
                  <IconHeart size={16} /> Favoritos
                </Link>
                {user.isAdmin && (
                  <Link to="/admin">
                    <IconList size={16} /> Panel admin
                  </Link>
                )}
                <button type="button" onClick={handleLogout}>
                  <IconLogout size={16} /> Cerrar sesión
                </button>
              </div>
            </details>
          ) : (
            <Link to="/entrar" className="btn btn-ghost btn-sm">
              Entrar
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
