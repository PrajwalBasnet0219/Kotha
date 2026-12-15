import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import WakeSlider from '../reactbits/WakeSlider';
import {
  MUSIC_MUTE_EVENT,
  MUSIC_VOLUME_KEY,
  readMusicMuted,
  writeMusicMuted,
} from '../../lib/music';

const MUSIC_ROUTES = /^\/(market|designers(\/[^/]+)?)?$/;
// v2: the old key defaulted to 72%; the studio now starts at 10%.
const VOLUME_KEY = MUSIC_VOLUME_KEY;
const TARGET_VOLUME = 1;
const FADE_MS = 2200;
const DEFAULT_LEVEL = 0.1;

function readNumber(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    // A missing key must keep the fallback. Number(null) is 0, which used to
    // leave the track playing at zero volume on a first visit.
    if (raw === null || raw === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Background music for the public pages only (landing, market and designer
 * profiles). The track fades in after the first gesture allowed by the browser
 * and fades out the moment the visitor opens the studio, admin or auth pages.
 * The little speaker control stays out of the way in the bottom-left corner.
 */
export function BackgroundMusic() {
  const location = useLocation();
  const enabled = MUSIC_ROUTES.test(location.pathname);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fadeRef = useRef<number | null>(null);
  const targetRef = useRef(0);
  const [muted, setMuted] = useState(readMusicMuted);
  const [level, setLevel] = useState(() => readNumber(VOLUME_KEY, DEFAULT_LEVEL));
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  const mutedRef = useRef(muted);

  // The nav speaker and this panel share the same preference.
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    const sync = () => setMuted(readMusicMuted());
    window.addEventListener(MUSIC_MUTE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(MUSIC_MUTE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const stopFade = () => {
    if (fadeRef.current !== null) {
      cancelAnimationFrame(fadeRef.current);
      fadeRef.current = null;
    }
  };

  const fadeTo = useCallback((audio: HTMLAudioElement, target: number, done?: () => void) => {
    stopFade();
    const from = audio.volume;
    const start = performance.now();
    targetRef.current = target;
    const step = (now: number) => {
      // A newer fade replaced this one.
      if (targetRef.current !== target) return;
      const t = Math.min(1, (now - start) / FADE_MS);
      audio.volume = Math.max(0, Math.min(1, from + (target - from) * t));
      if (t < 1) {
        fadeRef.current = requestAnimationFrame(step);
      } else {
        fadeRef.current = null;
        done?.();
      }
    };
    fadeRef.current = requestAnimationFrame(step);
  }, []);

  const start = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !enabled || mutedRef.current) return;
    // Already running (route return, second gesture): keep the current fade.
    if (!audio.paused && !audio.ended && audio.volume > 0) {
      setPlaying(true);
      return;
    }
    audio.muted = false;
    audio.volume = 0;
    const attempt = audio.play();
    if (!attempt) {
      setPlaying(true);
      fadeTo(audio, TARGET_VOLUME * level);
      return;
    }
    attempt
      .then(() => {
        // A mute pressed while play() was pending still has to win.
        if (mutedRef.current) {
          audio.pause();
          audio.volume = 0;
          setPlaying(false);
          return;
        }
        setPlaying(true);
        fadeTo(audio, TARGET_VOLUME * level);
      })
      .catch(() => setPlaying(false));
  }, [enabled, level, fadeTo]);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      setPlaying(false);
      return;
    }
    fadeTo(audio, 0, () => {
      audio.pause();
      setPlaying(false);
    });
  }, [fadeTo]);

  // One audio element for the whole session, so moving between public pages
  // does not restart the track. The 4 MB file is not fetched until a start is
  // actually attempted, so it no longer competes with the landing page.
  useEffect(() => {
    const audio = new Audio();
    audio.src = '/kotha-theme.m4a';
    audio.loop = true;
    audio.preload = 'none';
    audio.volume = 0;
    audioRef.current = audio;
    return () => {
      stopFade();
      audio.pause();
      audio.src = '';
      audioRef.current = null;
    };
  }, []);

  // React to route changes and to the mute switch. The first attempt waits for
  // the window load so the music never delays the first screen.
  useEffect(() => {
    if (!enabled || muted) {
      stop();
      return;
    }

    let cancelled = false;
    const begin = () => {
      if (!cancelled) start();
    };
    if (document.readyState === 'complete') {
      const timer = window.setTimeout(begin, 500);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    window.addEventListener('load', begin, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', begin);
    };
  }, [enabled, muted, start, stop]);

  // Browsers block autoplay until the visitor touches the page. Stay armed for
  // every gesture until the track is actually running (not just the first one,
  // which may land while the previous play() is still pending).
  useEffect(() => {
    if (!enabled || muted || playing) return;
    const audio = audioRef.current;
    if (!audio) return;

    const retry = () => start();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown', 'click'];
    events.forEach((name) => window.addEventListener(name, retry, { passive: true }));
    return () => {
      events.forEach((name) => window.removeEventListener(name, retry));
    };
  }, [enabled, muted, playing, start]);

  useEffect(() => {
    writeMusicMuted(muted);
  }, [muted]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VOLUME_KEY, String(level));
    } catch {
      /* private mode: the session still works */
    }
    window.dispatchEvent(new CustomEvent('kotha:ui-preference'));
  }, [level]);

  // Mute is a hard stop. A 2.2 s fade is right when the route changes, but a
  // person pressing mute expects silence now, even if play() is still pending.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    if (muted) {
      stopFade();
      audio.volume = 0;
      audio.pause();
      setPlaying(false);
    }
  }, [muted]);

  if (!enabled) return null;

  return (
    <div className={`sound ${open ? 'is-open' : ''}`} data-playing={playing}>
      <button
        type="button"
        className="sound__button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={muted ? 'Background music is muted' : 'Background music controls'}
        title={muted ? 'Music muted' : 'Background music'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          {muted ? (
            <path d="m16 9 5 6m0-6-5 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          ) : (
            <>
              <path d="M15.5 9.2a4 4 0 0 1 0 5.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <path d="M18 7a7.2 7.2 0 0 1 0 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </>
          )}
        </svg>
      </button>

      <div className="sound__panel" role="group" aria-label="Music settings">
        <p className="sound__label mono">
          <span>Room tone</span>
          <span>{muted ? 'Muted' : playing ? 'Playing' : 'Waiting for a tap'}</span>
        </p>
        <div className="sound__range">
          <span className="mono">Volume</span>
          <WakeSlider
            className="sound__wake"
            value={Math.round(level * 100)}
            min={0}
            max={100}
            step={1}
            bars={22}
            height={34}
            restHeight={7}
            gap={3}
            fillColor="var(--ink)"
            trackColor="var(--hair)"
            crestColor="var(--ink-55)"
            showValue
            formatValue={(next) => `${Math.round(next)}%`}
            ariaLabel="Music volume"
            onChange={(next) => {
              const value = next / 100;
              setLevel(value);
              if (!muted && audioRef.current && !audioRef.current.paused) {
                fadeTo(audioRef.current, TARGET_VOLUME * value);
              }
            }}
          />
        </div>
        <button
          type="button"
          className="sound__toggle mono"
          onClick={() => setMuted((value) => !value)}
        >
          {muted ? 'Turn music on' : 'Mute music'}
        </button>
      </div>
    </div>
  );
}
