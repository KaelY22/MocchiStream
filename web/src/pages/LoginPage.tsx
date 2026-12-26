import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../lib/auth';
import { toast } from '../lib/toast';

type Mode = 'login' | 'register';

export function LoginPage() {
  const { user, loading, login, register } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawNext = searchParams.get('next') || '/';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true });
  }, [user, loading, navigate, next]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setConfirm('');
    setPassword('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const name = username.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
      setError('El usuario debe tener entre 3 y 20 caracteres (letras, números o _).');
      return;
    }
    if (!password) {
      setError('Escribe tu contraseña.');
      return;
    }
    if (mode === 'register') {
      if (password.length < 8) {
        setError('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (password !== confirm) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'login') await login(name, password);
      else await register(name, password, adminKey.trim() || undefined);
      toast(mode === 'login' ? 'Bienvenido de nuevo' : 'Cuenta creada', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Link to="/" className="auth-brand">
          <img src="/icons/icon-192.png" alt="" width={44} height={44} />
          <span>
            Mocchi<strong>Stream</strong>
          </span>
        </Link>

        <div className="auth-tabs" role="tablist" aria-label="Iniciar sesión o registrarse">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={mode === 'register' ? 'active' : ''}
            onClick={() => switchMode('register')}
          >
            Crear cuenta
          </button>
        </div>

        <form className="auth-form" onSubmit={submit} noValidate>
          <label className="field">
            <span>Usuario</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              maxLength={20}
              placeholder="tu_usuario"
              disabled={busy}
              required
            />
          </label>
          <label className="field">
            <span>Contraseña</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              maxLength={128}
              placeholder="••••••••"
              disabled={busy}
              required
            />
          </label>
          {mode === 'register' && (
            <>
              <label className="field">
                <span>Confirmar contraseña</span>
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  maxLength={128}
                  placeholder="••••••••"
                  disabled={busy}
                  required
                />
              </label>
              <details className="auth-admin">
                <summary>¿Eres administrador? Clave de administrador</summary>
                <label className="field">
                  <span>Clave de administrador (opcional)</span>
                  <input
                    type="password"
                    value={adminKey}
                    onChange={(e) => setAdminKey(e.target.value)}
                    autoComplete="off"
                    maxLength={128}
                    placeholder="Solo para registrar la cuenta admin"
                    disabled={busy}
                  />
                </label>
              </details>
            </>
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={busy}>
            {busy ? <span className="spinner spinner-sm" aria-hidden="true" /> : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
          </button>
        </form>

        <p className="auth-hint muted">
          {mode === 'login' ? '¿No tienes cuenta? ' : '¿Ya tienes cuenta? '}
          <button type="button" className="link-btn" onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'Regístrate' : 'Inicia sesión'}
          </button>
        </p>
        <p className="auth-legal muted">
          Tus favoritos, historial y lista de Ver después se sincronizan entre dispositivos al iniciar sesión.
        </p>
      </div>
    </div>
  );
}
