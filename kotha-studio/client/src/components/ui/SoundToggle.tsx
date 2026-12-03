import { useEffect, useState } from 'react';
import { setSoundEnabled, soundEnabled } from '../../lib/sound';

/**
 * A small speaker control beside the theme toggle. Sound is on by default but
 * never plays before the first gesture; the choice is remembered per device.
 */
export function SoundToggle({
  className = '',
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const [on, setOn] = useState(soundEnabled);

  useEffect(() => {
    const sync = () => setOn(soundEnabled());
    window.addEventListener('kotha:sound', sync);
    return () => window.removeEventListener('kotha:sound', sync);
  }, []);

  return (
    <button
      type="button"
      className={`theme-toggle sound-toggle ${className}`.trim()}
      aria-label={on ? 'Turn interface sound off' : 'Turn interface sound on'}
      aria-pressed={on}
      title={on ? 'Interface sound on' : 'Interface sound off'}
      onClick={() => {
        setSoundEnabled(!on);
        setOn(!on);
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
      {showLabel ? <span className="theme-toggle__label mono">{on ? 'Sound' : 'Muted'}</span> : null}
    </button>
  );
}
