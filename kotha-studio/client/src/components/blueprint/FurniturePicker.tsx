import { useMemo, useState } from 'react';
import type { Product } from '../../lib/store';

type Props = {
  products: Product[];
  activeId: string | null;
  onPick: (product: Product) => void;
  onClose: () => void;
};

const CATEGORY_ORDER = [
  'Structural',
  'Seating',
  'Tables',
  'Storage',
  'Bedroom',
  'Kitchen',
  'Bath',
  'Lighting',
  'Textile',
  'Plant',
  'Decor',
];

/** A plan-view footprint sketch so the catalogue reads like a drawing, not a shop. */
function Footprint({ product }: { product: Product }) {
  const { w, d, category } = product;
  const maxW = 100;
  const maxH = 46;
  const scale = Math.min(maxW / Math.max(w, 1), maxH / Math.max(d, 1));
  const rw = Math.max(14, w * scale);
  const rh = Math.max(10, d * scale);
  const x = (120 - rw) / 2;
  const y = (32 - rh / 2);

  const detail = () => {
    switch (category) {
      case 'Seating':
        return (
          <>
            <line x1={x} y1={y + rh * 0.24} x2={x + rw} y2={y + rh * 0.24} />
            <line x1={x + rw * 0.14} y1={y} x2={x + rw * 0.14} y2={y + rh} />
            <line x1={x + rw * 0.86} y1={y} x2={x + rw * 0.86} y2={y + rh} />
          </>
        );
      case 'Tables':
        return <rect x={x + rw * 0.09} y={y + rh * 0.14} width={rw * 0.82} height={rh * 0.72} />;
      case 'Storage':
        return (
          <>
            <line x1={x + rw / 2} y1={y} x2={x + rw / 2} y2={y + rh} />
            <line x1={x} y1={y + rh * 0.5} x2={x + rw} y2={y + rh * 0.5} />
          </>
        );
      case 'Lighting': {
        const r = Math.min(rw, rh) / 2;
        return (
          <>
            <circle cx={x + rw / 2} cy={y + rh / 2} r={Math.max(5, r * 0.82)} />
            <line x1={x + rw / 2 - r} y1={y + rh / 2} x2={x + rw / 2 + r} y2={y + rh / 2} />
            <line x1={x + rw / 2} y1={y + rh / 2 - r} x2={x + rw / 2} y2={y + rh / 2 + r} />
          </>
        );
      }
      case 'Plant': {
        const r = Math.min(rw, rh) / 2;
        return (
          <>
            <circle cx={x + rw / 2} cy={y + rh / 2} r={Math.max(5, r * 0.78)} />
            <path d={`M${x + rw / 2} ${y + rh / 2 - r * 0.7} q ${r * 0.5} ${r * 0.5} 0 ${r * 1.4}`} />
          </>
        );
      }
      case 'Textile':
        return <rect x={x + 3} y={y + 3} width={rw - 6} height={rh - 6} strokeDasharray="3 2" />;
      case 'Bedroom':
        return (
          <>
            <line x1={x} y1={y + rh * 0.3} x2={x + rw} y2={y + rh * 0.3} />
            <rect x={x + rw * 0.12} y={y + rh * 0.08} width={rw * 0.28} height={rh * 0.18} />
            <rect x={x + rw * 0.6} y={y + rh * 0.08} width={rw * 0.28} height={rh * 0.18} />
          </>
        );
      case 'Kitchen':
        return (
          <>
            <line x1={x} y1={y + rh * 0.32} x2={x + rw} y2={y + rh * 0.32} />
            <circle cx={x + rw * 0.3} cy={y + rh * 0.64} r={Math.max(3, rh * 0.16)} />
            <circle cx={x + rw * 0.7} cy={y + rh * 0.64} r={Math.max(3, rh * 0.16)} />
          </>
        );
      case 'Bath':
        return (
          <>
            <rect x={x + rw * 0.08} y={y + rh * 0.12} width={rw * 0.84} height={rh * 0.76} rx={rh * 0.34} />
            <circle cx={x + rw * 0.5} cy={y + rh * 0.5} r={Math.max(3, rh * 0.16)} />
          </>
        );
      case 'Decor': {
        const r = Math.min(rw, rh) / 2;
        return (
          <>
            <circle cx={x + rw / 2} cy={y + rh / 2} r={Math.max(4, r * 0.8)} />
            <circle cx={x + rw / 2} cy={y + rh / 2} r={Math.max(2, r * 0.42)} />
          </>
        );
      }
      default:
        return <line x1={x} y1={y} x2={x + rw} y2={y + rh} />;
    }
  };

  return (
    <svg className="bp-furn__sketch" viewBox="0 0 120 64" fill="none" aria-hidden="true">
      <rect x={x} y={y} width={rw} height={rh} rx={2} />
      <g opacity={0.55}>{detail()}</g>
    </svg>
  );
}

/**
 * The furniture catalogue, opened the moment the furniture tool is picked.
 * Pieces are drawn as plan footprints and filtered by room use, so choosing a
 * sofa is a visual decision instead of a hidden list at the bottom of the rail.
 */
export function FurniturePicker({ products, activeId, onPick, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');

  const categories = useMemo(() => {
    const seen = new Set(products.map((product) => product.category));
    const ordered = CATEGORY_ORDER.filter((entry) => seen.has(entry));
    const rest = [...seen].filter((entry) => !CATEGORY_ORDER.includes(entry));
    return ['All', ...ordered, ...rest];
  }, [products]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      if (category !== 'All' && product.category !== category) return false;
      if (!needle) return true;
      return (
        product.name.toLowerCase().includes(needle) ||
        product.category.toLowerCase().includes(needle) ||
        product.material.toLowerCase().includes(needle)
      );
    });
  }, [products, query, category]);

  return (
    <aside className="bp-furn" aria-label="Furniture catalogue">
      <header className="bp-furn__head">
        <div>
          <p className="mono bp-furn__eyebrow">Catalogue · {products.length} pieces</p>
          <h2 className="bp-furn__title">Furniture</h2>
        </div>
        <button type="button" className="bp-furn__close" onClick={onClose} aria-label="Close furniture catalogue">
          ×
        </button>
      </header>

      <div className="bp-furn__filters">
        <input
          className="bp-furn__search"
          type="search"
          placeholder="Search a piece, material…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search furniture"
        />
        <div className="bp-furn__chips" role="group" aria-label="Furniture category">
          {categories.map((entry) => (
            <button
              key={entry}
              type="button"
              className={`bp-furn__chip ${category === entry ? 'is-active' : ''}`}
              onClick={() => setCategory(entry)}
            >
              {entry}
            </button>
          ))}
        </div>
      </div>

      <div className="bp-furn__grid" data-lenis-prevent>
        {shown.map((product) => {
          const active = product.id === activeId;
          return (
            <button
              key={product.id}
              type="button"
              className={`bp-furn__card ${active ? 'is-active' : ''}`}
              onClick={() => onPick(product)}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('application/x-kotha-product', product.id);
                event.dataTransfer.effectAllowed = 'copy';
                onPick(product);
              }}
              title={`${product.name} · ${product.w} × ${product.d} × ${product.h} mm · drag onto the plan`}
            >
              <span className="bp-furn__preview">
                <Footprint product={product} />
                {active ? <span className="bp-furn__check" aria-hidden="true">✓</span> : null}
              </span>
              <span className="bp-furn__name">{product.name}</span>
              <span className="mono bp-furn__meta">
                {product.w} × {product.d} mm
              </span>
            </button>
          );
        })}
        {shown.length === 0 ? (
          <p className="bp-furn__empty mono">No piece matches that. Try another word or category.</p>
        ) : null}
      </div>

      <footer className="bp-furn__foot mono">
        {activeId ? 'Click inside a room to place · pick another to swap' : 'Pick a piece, then click inside a room'}
      </footer>
    </aside>
  );
}
