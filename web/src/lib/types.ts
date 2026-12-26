export type MediaType = 'movie' | 'tv';

export interface Item {
  id: number;
  type: MediaType;
  title: string;
  year: number | null;
  release_date?: string | null;
  anime?: boolean;
  poster: string | null;
  backdrop?: string | null;
  score?: number | null;
  vote_count?: number;
  popularity?: number;
  netflix?: boolean;
}

export interface ItemSnapshot {
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: number | null;
  release_date: string | null;
  anime: boolean;
}

export interface SeasonInfo {
  season: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  poster: string | null;
}

export interface EpisodeInfo {
  season: number;
  episode: number;
  name: string;
  overview?: string;
  still: string | null;
  air_date: string | null;
  runtime: number | null;
}

export interface Details {
  id: number;
  type: MediaType;
  title: string;
  year: number | null;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  score: number | null;
  genres: string[];
  runtime: number | null;
  imdb: string | null;
  anime: boolean;
  seasons?: SeasonInfo[];
}

export interface HistoryEntry extends ItemSnapshot {
  season: number;
  episode: number;
  position: number;
  duration: number;
  updated_at: string;
}

export interface User {
  id: number;
  username: string;
  isAdmin: boolean;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Section {
  slug: string;
  title: string;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  cover: string | null;
  count: number;
}

export interface PlaylistItem {
  rowId: number;
  id: number;
  type: MediaType;
  title: string;
  poster: string | null;
  year: number | null;
  release_date: string | null;
  anime: boolean;
}

export interface Playlist {
  id: number;
  name: string;
  cover: string | null;
  items?: PlaylistItem[];
}

export interface PlayResult {
  ok?: boolean;
  type?: 'hls' | 'mp4';
  url?: string;
  referer?: string;
  sourceUrl?: string;
  direct?: boolean;
  iframe?: string;
  error?: string;
}

export interface AdminStats {
  users: number;
  sessions: number;
  playlists: number;
  playlist_items: number;
  download_links: number;
  cache: Record<string, number>;
}

export interface SyncAll {
  favorites: (ItemSnapshot & { created_at?: string })[];
  watch_later: (ItemSnapshot & { created_at?: string })[];
  history: HistoryEntry[];
}
