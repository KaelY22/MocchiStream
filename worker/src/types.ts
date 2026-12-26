export type MediaType = 'movie' | 'tv';

export interface Item {
  id: number;
  type: MediaType;
  title: string;
  year: number | null;
  release_date: string | null;
  anime: boolean;
  poster: string | null;
  backdrop: string | null;
  score: number | null;
  vote_count: number;
  popularity: number;
  netflix: boolean;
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
  overview: string;
  still: string | null;
  air_date: string | null;
  runtime: number | null;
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

export interface HistoryEntry extends ItemSnapshot {
  season: number;
  episode: number;
  position: number;
  duration: number;
  updated_at: string;
}
