export interface Env {
  DB: D1Database;
  TMDB_KEY: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  TG_BOT_SECRET?: string;
  NEON_TOKEN?: string;
}

export interface SessionUser {
  id: number;
  username: string;
  is_admin: number;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: SessionUser;
  };
};
