import { Link } from 'react-router';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <Link to="/" className="brand">
            <img src="/icons/icon-192.png" alt="" width={26} height={26} />
            <span>
              Mocchi<strong>Stream</strong>
            </span>
          </Link>
          <p>Tu catálogo de películas, series y anime en un solo lugar.</p>
        </div>
        <nav className="footer-links" aria-label="Enlaces del pie">
          <div>
            <h3>Explorar</h3>
            <Link to="/">Inicio</Link>
            <Link to="/explorar">Buscar</Link>
            <Link to="/playlists">Playlists</Link>
          </div>
          <div>
            <h3>Mi cuenta</h3>
            <Link to="/biblioteca/favoritos">Favoritos</Link>
            <Link to="/biblioteca/ver-despues">Ver después</Link>
            <Link to="/biblioteca/historial">Historial</Link>
          </div>
        </nav>
      </div>
      <div className="footer-legal">
        <p>
          MocchiStream no aloja ni distribuye contenido audiovisual: solo organiza y reproduce enlaces de terceros. Si eres
          titular de derechos y detectas un enlace indebido, contáctanos para retirarlo.
        </p>
        <span>© {new Date().getFullYear()} MocchiStream</span>
      </div>
    </footer>
  );
}
