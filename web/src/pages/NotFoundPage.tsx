import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="page">
      <div className="empty-state not-found">
        <span className="eyebrow">Error 404</span>
        <h1>Esta página no existe</h1>
        <p className="muted">Puede que el enlace haya cambiado de sitio o el título ya no esté disponible.</p>
        <div className="not-found-actions">
          <Link to="/" className="btn btn-primary">
            Ir al inicio
          </Link>
          <Link to="/explorar" className="btn btn-ghost">
            Explorar catálogo
          </Link>
        </div>
      </div>
    </div>
  );
}
