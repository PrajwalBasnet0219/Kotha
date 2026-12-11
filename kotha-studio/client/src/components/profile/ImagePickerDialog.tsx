import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { safeImageSrc } from '../../lib/safe';

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

type Props = {
  open: boolean;
  kind: 'avatar' | 'banner';
  value: string;
  onClose: () => void;
  onApply: (value: string) => void;
};

type Frame = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };
type Drag = { x: number; y: number; start: Frame };
type Pinch = { distance: number; zoom: number; midX: number; midY: number; start: Frame };

const frameFor = (kind: 'avatar' | 'banner') =>
  kind === 'avatar' ? { w: 512, h: 512 } : { w: 1200, h: 420 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Load an image element from a src. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be loaded.'));
    img.src = src;
  });
}

/** The scale that makes the image cover the output frame at zoom 1. */
function coverScale(img: HTMLImageElement, kind: 'avatar' | 'banner'): number {
  const out = frameFor(kind);
  return Math.max(out.w / img.naturalWidth, out.h / img.naturalHeight);
}

/**
 * Keep the photo covering the frame. Zooming out or dragging too far would
 * otherwise expose the checkerboard, so the centre is bounded to the real
 * overflow of the scaled image.
 */
function clampFrame(img: HTMLImageElement, kind: 'avatar' | 'banner', frame: Frame): Frame {
  const out = frameFor(kind);
  const scale = coverScale(img, kind) * frame.zoom;
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const maxX = Math.max(0, (drawW - out.w) / 2);
  const maxY = Math.max(0, (drawH - out.h) / 2);
  return {
    zoom: frame.zoom,
    x: clamp(frame.x, -maxX, maxX),
    y: clamp(frame.y, -maxY, maxY),
  };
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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale = coverScale(img, kind) * frame.zoom;
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const cx = out.w / 2 + frame.x;
  const cy = out.h / 2 + frame.y;
  ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Photo editor for profile avatar/banner. Supports URL or local file, then
 * pans, zooms and clamps the crop before applying a raster data URL.
 *
 * The stage is drawn in percentages of the output frame, so the preview is
 * exactly what gets exported at every viewport size. Drag with a mouse or one
 * finger, pinch with two, use the wheel or +/- keys, and press 0 to reset.
 */
export function ImagePickerDialog({ open, kind, value, onClose, onApply }: Props) {
  const [tab, setTab] = useState<'url' | 'upload'>('url');
  const [url, setUrl] = useState(value.startsWith('data:') ? '' : value);
  const [source, setSource] = useState<string>(value || '');
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState<Frame>({ x: 0, y: 0, zoom: 1 });
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pinching, setPinching] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinchRef = useRef<Pinch | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(value.startsWith('data:') ? 'upload' : 'url');
    setUrl(value.startsWith('data:') ? '' : value);
    setSource(value || '');
    setFrame({ x: 0, y: 0, zoom: 1 });
    setError('');
    setImage(null);
    pointers.current.clear();
    pinchRef.current = null;
    setDrag(null);
    setPinching(false);
    const onKey = (event: globalThis.KeyboardEvent) => {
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
          setFrame({ x: 0, y: 0, zoom: 1 });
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

  // Wheel zoom needs a non-passive listener so the page behind the dialog does
  // not scroll while the crop is being adjusted.
  useEffect(() => {
    const node = viewportRef.current;
    if (!open || !node || !image) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setFrame((current) =>
        clampFrame(image, kind, {
          ...current,
          zoom: clamp(current.zoom * Math.exp(-event.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM),
        }),
      );
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [open, image, kind]);

  if (!open) return null;

  const limit = kind === 'avatar' ? 1_500_000 : 2_500_000;
  const out = frameFor(kind);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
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

  const zoomTo = (zoom: number) => {
    if (!image) return;
    setFrame((current) => clampFrame(image, kind, { ...current, zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) }));
  };

  const panBy = (dx: number, dy: number) => {
    if (!image) return;
    setFrame((current) => clampFrame(image, kind, { ...current, x: current.x + dx, y: current.y + dy }));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!image) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size === 1) {
      pinchRef.current = null;
      setPinching(false);
      setDrag({ x: event.clientX, y: event.clientY, start: frame });
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: frame.zoom,
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        start: frame,
      };
      setDrag(null);
      setPinching(true);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!image || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const box = viewportRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    // The stage and the export share an aspect ratio, so one factor maps
    // pointer pixels to output pixels in both axes.
    const toOutput = out.w / box.width;

    if (pointers.current.size >= 2 && pinchRef.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const start = pinchRef.current;
      setFrame(
        clampFrame(image, kind, {
          zoom: clamp(start.zoom * (distance / start.distance), MIN_ZOOM, MAX_ZOOM),
          x: start.start.x + (midX - start.midX) * toOutput,
          y: start.start.y + (midY - start.midY) * toOutput,
        }),
      );
      return;
    }

    if (!drag) return;
    setFrame(
      clampFrame(image, kind, {
        ...drag.start,
        x: drag.start.x + (event.clientX - drag.x) * toOutput,
        y: drag.start.y + (event.clientY - drag.y) * toOutput,
      }),
    );
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) {
      pinchRef.current = null;
      setPinching(false);
    }
    if (pointers.current.size === 0) {
      setDrag(null);
    } else if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      setDrag({ x: only.x, y: only.y, start: frame });
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!image) return;
    const step = event.shiftKey ? 24 : 8;
    const key = event.key;
    if (key === 'ArrowLeft') {
      event.preventDefault();
      panBy(-step, 0);
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      panBy(step, 0);
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      panBy(0, -step);
    } else if (key === 'ArrowDown') {
      event.preventDefault();
      panBy(0, step);
    } else if (key === '+' || key === '=') {
      event.preventDefault();
      zoomTo(frame.zoom + 0.1);
    } else if (key === '-' || key === '_') {
      event.preventDefault();
      zoomTo(frame.zoom - 0.1);
    } else if (key === '0') {
      event.preventDefault();
      setFrame({ x: 0, y: 0, zoom: 1 });
    }
  };

  // The stage and the small result share the output aspect ratio, so the same
  // percentages produce the same crop in both.
  const previewStyle = (() => {
    if (!image) return undefined;
    const scale = coverScale(image, kind) * frame.zoom;
    const drawW = image.naturalWidth * scale;
    const drawH = image.naturalHeight * scale;
    return {
      width: `${(drawW / out.w) * 100}%`,
      height: `${(drawH / out.h) * 100}%`,
      left: `${50 + (frame.x / out.w) * 100}%`,
      top: `${50 + (frame.y / out.h) * 100}%`,
      transform: 'translate(-50%, -50%)',
    } as const;
  })();

  return createPortal(
    <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="image-picker-title">
      <button type="button" className="dialog__scrim" aria-label="Close" onClick={onClose} />
      <div className="dialog__card dialog__card--google image-picker image-picker--editor">
        <div className="google__top">
          <span className="mono">{kind === 'avatar' ? 'Profile photo' : 'Cover banner'}</span>
          <button type="button" className="dialog__close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <h2 id="image-picker-title" className="dialog__title dialog__title--small">
          Edit the {kind === 'avatar' ? 'photo' : 'cover'}.
        </h2>
        <p className="mono image-picker__help">
          Drag to position, pinch or scroll to zoom, then apply. The frame is exactly what is saved.
        </p>

        <div className="image-picker__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'url'}
            className={tab === 'url' ? 'is-active' : ''}
            onClick={() => {
              setTab('url');
              setError('');
            }}
          >
            From a URL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upload'}
            className={tab === 'upload' ? 'is-active' : ''}
            onClick={() => {
              setTab('upload');
              setError('');
            }}
          >
            Upload a file
          </button>
        </div>

        {tab === 'url' ? (
          <div className="image-picker__url-row">
            <label className="field" style={{ flex: 1 }}>
              <span className="mono">Image URL</span>
              <input
                type="url"
                value={url}
                placeholder="https://…"
                onChange={(event) => {
                  setUrl(event.target.value);
                  setError('');
                }}
              />
            </label>
            <button type="button" className="btn btn--sm" onClick={applyUrl}>
              Load
            </button>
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
          className={`image-picker__viewport image-picker__viewport--${kind}${pinching ? ' is-pinching' : ''}`}
          tabIndex={0}
          role="application"
          aria-label={`Crop the ${kind === 'avatar' ? 'profile photo' : 'cover banner'}. Drag to move, scroll or use plus and minus to zoom.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onDoubleClick={() => setFrame({ x: 0, y: 0, zoom: 1 })}
        >
          {image ? (
            <img src={image.src} alt="Crop preview" style={previewStyle} draggable={false} />
          ) : (
            <span className="mono">Load an image to edit</span>
          )}
          <div className="image-picker__viewport-mask" aria-hidden="true" />
        </div>

        <div className="image-picker__controls">
          <div className="image-picker__zoom-wrap">
            <label className="field image-picker__zoom">
              <span className="mono">Zoom · {Math.round(frame.zoom * 100)}%</span>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={frame.zoom}
                onChange={(event) => zoomTo(Number(event.target.value))}
                disabled={!image}
              />
            </label>
            <p className="mono image-picker__keys">
              Arrow keys nudge · Shift makes them larger · 0 resets
            </p>
          </div>
          <figure className={`image-picker__result image-picker__result--${kind}`} aria-label="Result preview">
            {image ? (
              <img src={image.src} alt="" style={previewStyle} draggable={false} />
            ) : (
              <span className="mono">Result</span>
            )}
          </figure>
        </div>

        {error ? <p className="form__error">{error}</p> : null}

        <div className="image-picker__actions">
          {value ? (
            <button type="button" className="btn btn--sm" onClick={() => onApply('')}>
              Remove
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setFrame({ x: 0, y: 0, zoom: 1 })}
            disabled={!image}
          >
            Reset
          </button>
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
