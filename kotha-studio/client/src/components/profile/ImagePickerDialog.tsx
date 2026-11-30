import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  open: boolean;
  kind: 'avatar' | 'banner';
  value: string;
  onClose: () => void;
  onApply: (value: string) => void;
};

/** Two ways to set a picture: a URL or a local file (stored as a data URL). */
export function ImagePickerDialog({ open, kind, value, onClose, onApply }: Props) {
  const [tab, setTab] = useState<'url' | 'upload'>('url');
  const [url, setUrl] = useState(value.startsWith('data:') ? '' : value);
  const [data, setData] = useState(value.startsWith('data:') ? value : '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab('url');
    setUrl(value.startsWith('data:') ? '' : value);
    setData(value.startsWith('data:') ? value : '');
    setError('');
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, value, onClose]);

  if (!open) return null;

  const preview = tab === 'upload' ? data : url.trim();
  const limit = kind === 'avatar' ? 1_500_000 : 2_000_000;

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose a PNG, JPG, WebP or SVG file.');
      return;
    }
    if (file.size > limit) {
      setError(`That image is over ${Math.round(limit / 1_000_000)} MB. Pick a smaller one.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setData(String(reader.result));
      setError('');
    };
    reader.onerror = () => setError('That file could not be read.');
    reader.readAsDataURL(file);
  };

  return createPortal(
    <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="image-picker-title">
      <button type="button" className="dialog__scrim" aria-label="Close" onClick={onClose} />
      <div className="dialog__card dialog__card--google image-picker">
        <div className="google__top">
          <span className="mono">
            {kind === 'avatar' ? 'Profile photo' : 'Cover banner'}
          </span>
          <button type="button" className="dialog__close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <h2 id="image-picker-title" className="dialog__title dialog__title--small">
          Set the {kind === 'avatar' ? 'photo' : 'cover'}.
        </h2>

        <div className="image-picker__tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'url'}
            className={tab === 'url' ? 'is-active' : ''}
            onClick={() => { setTab('url'); setError(''); }}
          >
            From a URL
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upload'}
            className={tab === 'upload' ? 'is-active' : ''}
            onClick={() => { setTab('upload'); setError(''); }}
          >
            Upload a file
          </button>
        </div>

        {tab === 'url' ? (
          <label className="field">
            <span className="mono">Image URL</span>
            <input
              type="url"
              value={url}
              placeholder="https://…"
              onChange={(event) => { setUrl(event.target.value); setError(''); }}
            />
          </label>
        ) : (
          <label className="field">
            <span className="mono">Image from this device</span>
            <input type="file" accept="image/*" onChange={pick} />
            <span className="field__hint mono">Stored locally as a data URL. Nothing is uploaded.</span>
          </label>
        )}

        <div className={`image-picker__preview image-picker__preview--${kind}`}>
          {preview ? (
            <img src={preview} alt={`${kind} preview`} />
          ) : (
            <span className="mono">No image selected</span>
          )}
        </div>

        {error ? <p className="form__error">{error}</p> : null}

        <div className="image-picker__actions">
          {value ? (
            <button type="button" className="btn btn--sm" onClick={() => onApply('')}>Remove</button>
          ) : null}
          <button
            type="button"
            className="btn btn--solid btn--sm"
            onClick={() => {
              if (tab === 'url' && !url.trim()) {
                setError('Add an image URL first.');
                return;
              }
              if (tab === 'upload' && !data) {
                setError('Choose a file first.');
                return;
              }
              onApply(tab === 'url' ? url.trim() : data);
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
