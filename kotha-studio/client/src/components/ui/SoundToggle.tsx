import { useEffect, useState } from 'react';
import { MUSIC_MUTE_EVENT, readMusicMuted, writeMusicMuted } from '../../lib/music';

/**
 * The speaker beside the theme toggle is the same music mute as the small
 * panel on public pages. One preference, one icon, one silent result.
 */
export function SoundToggle({
  className = '',
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const [on, setOn] = useState(() => !readMusicMuted());

  useEffect(() => {
    const sync = () => setOn(!readMusicMuted());
    window.addEventListener(MUSIC_MUTE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(MUSIC_MUTE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <button
      type="button"
      className={`theme-toggle sound-toggle ${className}`.trim()}
      aria-label={on ? 'Mute background music' : 'Turn background music on'}
      aria-pressed={on}
      title={on ? 'Music on' : 'Music muted'}
      onClick={() => {
        const next = !on;
        setOn(next);
        writeMusicMuted(!next);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="theme-toggle__icon">
        <path
          d="M4 9.5h3.2L12 5.8v12.4l-4.8-3.7H4Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {on ? (
          <>
            <path d="M15.2 9.2a4 4 0 0 1 0 5.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M17.8 6.6a7.6 7.6 0 0 1 0 10.8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </>
        ) : (
          <path d="M15.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        )}
      </svg>
      {showLabel ? <span className="theme-toggle__label mono">{on ? 'Music' : 'Muted'}</span> : null}
    </button>
  );
}
