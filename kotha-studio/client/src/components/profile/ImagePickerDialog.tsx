import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { safeImageSrc } from '../../lib/safe';

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

type Props = {
  open: boolean;
  kind: 'avatar' | 'banner';
  value: string;
  onClose: () => void;
  onApply: (value: string) => void;
};

type Frame = { x: number; y: number; zoom: number };

const frameFor = (kind: 'avatar' | 'banner') => (kind === 'avatar' ? { w: 512, h: 512 } : { w: 1200, h: 420 });

/** Load an image element from a src. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be loaded.'));
    img.src = src;
  });
}

/** Draw the crop into a canvas and return a raster data URL. */
function renderCrop(img: HTMLImageElement, frame: Frame, kind: 'avatar' | 'banner'): string {
  const out = frameFor(kind);
  const canvas = document.createElement('canvas');
  canvas.width = out.w;
  canvas.height = out.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#f6f2ea';
  ctx.fillRect(0, 0, out.w, out.h);

  const base = Math.max(out.w / img.naturalWidth, out.h / img.naturalHeight);
  const scale = base * frame.zoom;
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const cx = out.w / 2 + frame.x;
  const cy = out.h / 2 + frame.y;
  ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Photo editor for profile avatar/banner. Supports URL or local file, then
 * lets the user pan and zoom the crop before applying a raster data URL.
 */
export function ImagePickerDialog({ open, kind, value, onClose, onApply }: Props) {
  const [tab, setTab] = useState<'url' | 'upload'>('url');
  const [url, setUrl] = useState(value.startsWith('data:') ? '' : value);
  const [source, setSource] = useState<string>(value || '');
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState<Frame>({ x: 0, y: 0, zoom: 1 });
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<{ x: number; y: number; start: Frame } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(value.startsWith('data:') ? 'upload' : 'url');
    setUrl(value.startsWith('data:') ? '' : value);
    setSource(value || '');
    setFrame({ x: 0, y: 0, zoom: 1 });
    setError('');
    setImage(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, value, onClose, kind]);

  useEffect(() => {
    if (!open || !source) {
      setImage(null);
      return;
    }
    let alive = true;
    loadImage(source)
      .then((img) => {
        if (alive) {
          setImage(img);
          setError('');
        }
      })
      .catch(() => {
        if (alive) {
          setImage(null);
          setError('That image could not be loaded. Try a different file or URL.');
        }
      });
    return () => {
      alive = false;
    };
  }, [open, source]);

  if (!open) return null;

  const limit = kind === 'avatar' ? 1_500_000 : 2_500_000;
  const out = frameFor(kind);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ALLOWED.includes(file.type)) {
      setError('Choose a PNG, JPG, WebP or GIF file.');
      return;
    }
    if (file.size > limit) {
      setError(`That image is over ${Math.round(limit / 1_000_000)} MB. Pick a smaller one.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result);
      setSource(data);
      setFrame({ x: 0, y: 0, zoom: 1 });
      setError('');
    };
    reader.onerror = () => setError('That file could not be read.');
    reader.readAsDataURL(file);
  };

  const applyUrl = () => {
    const next = safeImageSrc(url);
    if (!next || !next.startsWith('http')) {
      setError('Use a full http(s) image link.');
      return;
    }
    setSource(next);
    setFrame({ x: 0, y: 0, zoom: 1 });
    setError('');
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!image) return;
    setDrag({ x: event.clientX, y: event.clientY, start: frame });
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || !viewportRef.current) return;
    const box = viewportRef.current.getBoundingClientRect();
    const scaleX = out.w / box.width;
    const scaleY = out.h / box.height;
    setFrame({
      ...drag.start,
      x: drag.start.x + (event.clientX - drag.x) * scaleX,
      y: drag.start.y + (event.clientY - drag.y) * scaleY,
    });
  };
  const onPointerUp = () => setDrag(null);

  const previewStyle = (() => {
    if (!image) return undefined;
    const base = Math.max(out.w / image.naturalWidth, out.h / image.naturalHeight);
    const scale = base * frame.zoom;
    const drawW = image.naturalWidth * scale;
    const drawH = image.naturalHeight * scale;
    return {
      width: `${drawW}px`,
      height: `${drawH}px`,
      left: `calc(50% + ${frame.x}px - ${drawW / 2}px)`,
      top: `calc(50% + ${frame.y}px - ${drawH / 2}px)`,
    } as const;
  })();

  return createPortal(
    <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="image-picker-title">
      <button type="button" className="dialog__scrim" aria-label="Close" onClick={onClose} />
      <div className="dialog__card dialog__card--google image-picker image-picker--editor">
        <div className="google__top">
          <span className="mono">{kind === 'avatar' ? 'Profile photo' : 'Cover banner'}</span>
          <button type="button" className="dialog__close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <h2 id="image-picker-title" className="dialog__title dialog__title--small">
          Edit the {kind === 'avatar' ? 'photo' : 'cover'}.
        </h2>
        <p className="mono" style={{ marginBottom: 12, opacity: 0.6 }}>
          Drag to position, zoom to crop, then apply.
        </p>

        <div className="image-picker__tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'url'} className={tab === 'url' ? 'is-active' : ''} onClick={() => { setTab('url'); setError(''); }}>
            From a URL
          </button>
          <button type="button" role="tab" aria-selected={tab === 'upload'} className={tab === 'upload' ? 'is-active' : ''} onClick={() => { setTab('upload'); setError(''); }}>
            Upload a file
          </button>
        </div>

        {tab === 'url' ? (
          <div className="image-picker__url-row">
            <label className="field" style={{ flex: 1 }}>
              <span className="mono">Image URL</span>
              <input type="url" value={url} placeholder="https://…" onChange={(event) => { setUrl(event.target.value); setError(''); }} />
            </label>
            <button type="button" className="btn btn--sm" onClick={applyUrl}>Load</button>
          </div>
        ) : (
          <label className="field">
            <span className="mono">Image from this device</span>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pick} />
            <span className="field__hint mono">Stored locally after crop. Nothing is uploaded.</span>
          </label>
        )}

        <div
          ref={viewportRef}
          className={`image-picker__viewport image-picker__viewport--${kind}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {image ? (
            <img src={image.src} alt="Crop preview" style={previewStyle} draggable={false} />
          ) : (
            <span className="mono">Load an image to edit</span>
          )}
          <div className="image-picker__viewport-mask" aria-hidden="true" />
        </div>

        <label className="field image-picker__zoom">
          <span className="mono">Zoom</span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={frame.zoom}
            onChange={(event) => setFrame((current) => ({ ...current, zoom: Number(event.target.value) }))}
            disabled={!image}
          />
        </label>

        {error ? <p className="form__error">{error}</p> : null}

        <div className="image-picker__actions">
          {value ? <button type="button" className="btn btn--sm" onClick={() => onApply('')}>Remove</button> : null}
          <button type="button" className="btn btn--sm" onClick={() => setFrame({ x: 0, y: 0, zoom: 1 })} disabled={!image}>Reset</button>
          <button
            type="button"
            className="btn btn--solid btn--sm"
            disabled={!image}
            onClick={() => {
              if (!image) return;
              const data = renderCrop(image, frame, kind);
              if (!data) {
                setError('Could not export this image.');
                return;
              }
              onApply(data);
            }}
          >
            Apply crop
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
