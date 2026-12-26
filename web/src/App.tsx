import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Toaster } from './components/Toaster';
import { AuthProvider } from './lib/auth';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { DetailPage } from './pages/DetailPage';
import { ExplorePage } from './pages/ExplorePage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PlaylistPage } from './pages/PlaylistPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { WatchPage } from './pages/WatchPage';

function LegacyRedirect({ to }: { to: (sp: URLSearchParams) => string }) {
  const { search } = useLocation();
  return <Navigate to={to(new URLSearchParams(search))} replace />;
}

function Shell() {
  const location = useLocation();
  const isWatch = location.pathname.startsWith('/ver/');

  useEffect(() => {
    if (!isWatch) window.scrollTo(0, 0);
  }, [location.pathname, isWatch]);

  return (
    <div className="app">
      {!isWatch && <Header />}
      <main className={isWatch ? 'main main-watch' : 'main'}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explorar" element={<ExplorePage />} />
          <Route path="/detalle/:type/:id" element={<DetailPage />} />
          <Route path="/ver/:type/:id" element={<WatchPage />} />
          <Route path="/biblioteca" element={<Navigate to="/biblioteca/favoritos" replace />} />
          <Route path="/biblioteca/:kind" element={<LibraryPage />} />
          <Route path="/playlists" element={<PlaylistsPage />} />
          <Route path="/playlist/:id" element={<PlaylistPage />} />
          <Route path="/entrar" element={<LoginPage />} />
          <Route path="/cuenta" element={<AccountPage />} />
          <Route path="/admin" element={<AdminPage />} />

          <Route path="/index.html" element={<Navigate to="/" replace />} />
          <Route
            path="/buscar.html"
            element={
              <LegacyRedirect
                to={(sp) => {
                  const q = sp.get('q');
                  return q ? `/explorar?q=${encodeURIComponent(q)}` : '/explorar';
                }}
              />
            }
          />
          <Route path="/categorias.html" element={<Navigate to="/explorar" replace />} />
          <Route
            path="/detalle.html"
            element={
              <LegacyRedirect
                to={(sp) => {
                  const id = sp.get('id');
                  const type = sp.get('type') === 'tv' ? 'tv' : 'movie';
                  return id ? `/detalle/${type}/${encodeURIComponent(id)}` : '/';
                }}
              />
            }
          />
          <Route
            path="/ver.html"
            element={
              <LegacyRedirect
                to={(sp) => {
                  const id = sp.get('id');
                  const type = sp.get('type') === 'tv' ? 'tv' : 'movie';
                  if (!id) return '/';
                  const season = sp.get('season');
                  const episode = sp.get('episode');
                  const qs = type === 'tv' && season && episode ? `?season=${encodeURIComponent(season)}&episode=${encodeURIComponent(episode)}` : '';
                  return `/ver/${type}/${encodeURIComponent(id)}${qs}`;
                }}
              />
            }
          />
          <Route path="/favoritos.html" element={<Navigate to="/biblioteca/favoritos" replace />} />
          <Route path="/ver-despues.html" element={<Navigate to="/biblioteca/ver-despues" replace />} />
          <Route path="/historial.html" element={<Navigate to="/biblioteca/historial" replace />} />
          <Route
            path="/playlist.html"
            element={
              <LegacyRedirect
                to={(sp) => {
                  const id = sp.get('id');
                  return id ? `/playlist/${encodeURIComponent(id)}` : '/playlists';
                }}
              />
            }
          />
          <Route path="/login.html" element={<Navigate to="/entrar" replace />} />
          <Route path="/admin.html" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      {!isWatch && <Footer />}
      <Toaster />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </BrowserRouter>
  );
}
