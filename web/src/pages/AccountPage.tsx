import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { IconHeart, IconList, IconLogout, IconUser } from '../components/Icons';
import { useAuth } from '../lib/auth';
import { toast } from '../lib/toast';

export function AccountPage() {
  const { user, loading, logout, changePassword } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="page">
        <div className="empty-state">
          <span className="spinner" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/entrar?next=/cuenta" replace />;

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirm) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      toast('Contraseña actualizada', 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    toast('Sesión cerrada');
    navigate('/');
  };

  return (
    <div className="page account-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Mi cuenta</span>
          <h1>{user.username}</h1>
        </div>
        <button type="button" className="btn btn-ghost" onClick={handleLogout}>
          <IconLogout size={16} /> Cerrar sesión
        </button>
      </div>

      <div className="account-grid">
        <section className="panel">
          <h2>Perfil</h2>
          <div className="account-identity">
            <span className="account-avatar">
              <IconUser size={28} />
            </span>
            <div>
              <strong>{user.username}</strong>
              <p className="muted">{user.isAdmin ? 'Administrador' : 'Miembro'} · sincronización activa</p>
            </div>
          </div>
          <div className="account-links">
            <Link to="/biblioteca/favoritos" className="btn btn-ghost">
              <IconHeart size={16} /> Favoritos
            </Link>
            <Link to="/biblioteca/historial" className="btn btn-ghost">
              <IconList size={16} /> Historial
            </Link>
            {user.isAdmin && (
              <Link to="/admin" className="btn btn-ghost">
                Panel admin
              </Link>
            )}
          </div>
        </section>

        <section className="panel">
          <h2>Cambiar contraseña</h2>
          <form className="stack-form" onSubmit={submitPassword}>
            <label className="field">
              <span>Contraseña actual</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                maxLength={128}
                disabled={busy}
                required
              />
            </label>
            <label className="field">
              <span>Nueva contraseña</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                maxLength={128}
                disabled={busy}
                required
              />
            </label>
            <label className="field">
              <span>Confirmar nueva contraseña</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                maxLength={128}
                disabled={busy}
                required
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Guardando…' : 'Actualizar contraseña'}
            </button>
          </form>
          <p className="muted panel-note">Al cambiarla se cierran las demás sesiones abiertas en otros dispositivos.</p>
        </section>
      </div>
    </div>
  );
}
