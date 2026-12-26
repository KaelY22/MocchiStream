import { Hono } from 'hono';
import type { AppEnv } from '../env';
import {
  createSession,
  deleteSession,
  getBearerToken,
  getUserFromRequest,
  hashPassword,
  requireAuth,
  sha256Hex,
  timingSafeEqual,
  verifyPassword,
} from '../lib/auth';
import { rateLimit } from '../lib/rate-limit';

export const authRoutes = new Hono<AppEnv>();

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const DUMMY_HASH = 'pbkdf2$310000$3fee15d912722a99a2d00905d9fa90c1$039293762b8994f1f778b97045790a87c3ad2a819f0299536fd1e8e9190e44bd';

function publicUser(user: { id?: number; username: string; is_admin?: number; isAdmin?: boolean }) {
  return {
    ...(user.id !== undefined ? { id: user.id } : {}),
    username: user.username,
    isAdmin: user.isAdmin === true || user.is_admin === 1,
  };
}

authRoutes.post('/register', async (c) => {
  if (!(await rateLimit(c.env, c.req.raw, 'register', 5, 3600))) {
    return c.json({ error: 'Demasiados registros. Intenta más tarde.' }, 429);
  }
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');
  if (!USERNAME_RE.test(username)) return c.json({ error: 'Usuario: 3-20 caracteres alfanuméricos o _' }, 400);
  if (password.length < 8 || password.length > 128) {
    return c.json({ error: 'La contraseña debe tener entre 8 y 128 caracteres' }, 400);
  }
  const adminName = String(c.env.ADMIN_USERNAME || 'kael').toLowerCase();
  let isAdmin = 0;
  if (username.toLowerCase() === adminName) {
    const supplied = String(body.adminPassword ?? '');
    if (!c.env.ADMIN_PASSWORD || !timingSafeEqual(supplied, c.env.ADMIN_PASSWORD)) {
      return c.json({ error: 'Usuario reservado' }, 403);
    }
    isAdmin = 1;
  }
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?)').bind(username).first();
  if (exists) return c.json({ error: 'Ese nombre de usuario ya está en uso' }, 409);
  const passwordHash = await hashPassword(password);
  try {
    const res = await c.env.DB.prepare('INSERT INTO users (username, password_hash, is_admin) VALUES (?, ?, ?)')
      .bind(username, passwordHash, isAdmin)
      .run();
    const token = await createSession(Number(res.meta.last_row_id), c.env);
    return c.json({ token, user: publicUser({ id: Number(res.meta.last_row_id), username, is_admin: isAdmin }) }, 201);
  } catch {
    return c.json({ error: 'No se pudo crear la cuenta' }, 409);
  }
});

authRoutes.post('/login', async (c) => {
  if (!(await rateLimit(c.env, c.req.raw, 'login', 10, 900))) {
    return c.json({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
  }
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');
  const user = await c.env.DB.prepare('SELECT id, username, password_hash, is_admin FROM users WHERE lower(username) = lower(?)')
    .bind(username)
    .first<{ id: number; username: string; password_hash: string; is_admin: number }>();
  const storedHash = user ? user.password_hash : DUMMY_HASH;
  const passwordOk = await verifyPassword(password, storedHash);
  if (!user || !passwordOk) {
    return c.json({ error: 'Usuario o contraseña incorrectos' }, 401);
  }
  const token = await createSession(user.id, c.env);
  return c.json({ token, user: publicUser(user) });
});

authRoutes.post('/logout', async (c) => {
  await deleteSession(c.req.raw, c.env);
  return c.json({ success: true });
});

authRoutes.get('/me', async (c) => {
  const user = await getUserFromRequest(c.req.raw, c.env);
  if (!user) return c.json({ error: 'No autorizado' }, 401);
  return c.json({ user: publicUser(user) });
});

authRoutes.post('/password', requireAuth, async (c) => {
  if (!(await rateLimit(c.env, c.req.raw, 'password', 5, 3600))) {
    return c.json({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
  }
  const user = c.get('user');
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'JSON inválido' }, 400);
  const currentPassword = String(body.currentPassword ?? '');
  const newPassword = String(body.newPassword ?? '');
  if (newPassword.length < 8 || newPassword.length > 128) {
    return c.json({ error: 'La contraseña debe tener entre 8 y 128 caracteres' }, 400);
  }
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
    return c.json({ error: 'Contraseña actual incorrecta' }, 401);
  }
  const passwordHash = await hashPassword(newPassword);
  await c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, user.id).run();
  const token = getBearerToken(c.req.raw);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, tokenHash).run();
  }
  return c.json({ success: true });
});
