import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { IconChevronLeft, IconChevronRight } from './Icons';
import { MediaCard } from './MediaCard';
import type { Item } from '../lib/types';

interface MediaRowProps {
  title: string;
  items: Item[];
  loading?: boolean;
  ranked?: boolean;
  viewAllTo?: string;
  renderSubtitle?: (item: Item) => string | undefined;
  renderProgress?: (item: Item) => number | undefined;
  renderAction?: (item: Item, index: number) => ReactNode;
  hideWhenEmpty?: boolean;
}

export function MediaRow({
  title,
  items,
  loading,
  ranked,
  viewAllTo,
  renderSubtitle,
  renderProgress,
  renderAction,
  hideWhenEmpty,
}: MediaRowProps) {
  const scroller = useRef<HTMLDivElement>(null);

  const scroll = (dir: number) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(el.clientWidth * 0.75, 300), behavior: 'smooth' });
  };

  if (!loading && !items.length && hideWhenEmpty !== false) return null;

  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {viewAllTo && (
          <Link to={viewAllTo} className="row-more">
            Ver todo
          </Link>
        )}
      </div>
      {loading ? (
        <div className="row-scroll">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="card-wrap">
              <div className="card">
                <div className="card-poster skeleton" />
                <div className="card-body">
                  <div className="skeleton skeleton-line" />
                  <div className="skeleton skeleton-line short" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="row-track">
          <button type="button" className="row-arrow left" onClick={() => scroll(-1)} aria-label="Desplazar a la izquierda">
            <IconChevronLeft size={22} />
          </button>
          <div className="row-scroll" ref={scroller}>
            {items.map((item, i) => (
              <MediaCard
                key={`${item.type}-${item.id}`}
                item={item}
                rank={ranked ? i + 1 : undefined}
                subtitle={renderSubtitle?.(item)}
                progress={renderProgress?.(item)}
                action={renderAction?.(item, i)}
              />
            ))}
          </div>
          <button type="button" className="row-arrow right" onClick={() => scroll(1)} aria-label="Desplazar a la derecha">
            <IconChevronRight size={22} />
          </button>
        </div>
      )}
    </section>
  );
}
