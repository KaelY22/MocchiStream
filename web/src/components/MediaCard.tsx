import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { detailPath, scoreText, typeLabel, yearOf } from '../lib/format';
import type { Item } from '../lib/types';

interface MediaCardProps {
  item: Item;
  rank?: number;
  subtitle?: string;
  progress?: number;
  action?: ReactNode;
  to?: string;
}

export function MediaCard({ item, rank, subtitle, progress, action, to }: MediaCardProps) {
  const [broken, setBroken] = useState(false);
  const score = scoreText(item.score);
  const year = yearOf(item);
  const meta = subtitle ?? [typeLabel(item.type), year].filter(Boolean).join(' · ');
  const poster = item.poster && !broken ? item.poster : null;

  return (
    <div className="card-wrap">
      <Link to={to ?? detailPath(item)} className="card" aria-label={`${item.title}${year ? ` (${year})` : ''}`}>
        <div className="card-poster">
          {poster ? (
            <img
              src={poster}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setBroken(true)}
            />
          ) : (
            <div className="card-fallback" aria-hidden="true">
              {item.title.slice(0, 1).toUpperCase()}
            </div>
          )}
          {rank !== undefined && <span className="card-rank">{rank}</span>}
          {score && rank === undefined && <span className="card-score">★ {score}</span>}
          {progress !== undefined && progress > 0 && (
            <span className="card-progress">
              <span style={{ width: `${Math.max(2, Math.min(100, progress))}%` }} />
            </span>
          )}
        </div>
        <div className="card-body">
          <p className="card-title">{item.title}</p>
          {meta && <p className="card-meta">{meta}</p>}
        </div>
      </Link>
      {action && <div className="card-action">{action}</div>}
    </div>
  );
}
