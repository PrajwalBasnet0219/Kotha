import { useEffect } from 'react';
import { playCue, sound, unlockSound } from '../../lib/sound';
import type { CueName } from 'uisfx';

const PRESS_TARGET = 'button, a[href], [role="button"], input[type="checkbox"], input[type="radio"], summary, .bp-tool';
const HOVER_TARGET = 'a[href], button, [role="button"], .plan-card, .market-tile, .bp-tool';

function interactive(event: Event): HTMLElement | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-silent]')) return null;
  return target.closest<HTMLElement>(PRESS_TARGET);
}

/**
 * One global listener rather than a handler on every button. It unlocks the
 * audio engine on the first real gesture and then plays a quiet, consistent
 * cue for presses, hovers and notices.
 */
export function UiSound() {
  useEffect(() => {
    let lastHover: Element | null = null;

    const firstGesture = () => {
      void unlockSound();
    };

    const onPointerDown = (event: PointerEvent) => {
      firstGesture();
      const element = interactive(event);
      if (!element) return;
      const explicit = element.getAttribute('data-sfx') as CueName | null;
      if (explicit) {
        playCue(explicit, { volume: 0.6 });
        return;
      }
      sound.press();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') firstGesture();
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-silent]')) return;
      const element = target.closest(HOVER_TARGET);
      if (!element || element === lastHover) return;
      if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
      lastHover = element;
      playCue('hover', { volume: 0.28, cooldownMs: 90 });
    };

    const onNotice = (event: Event) => {
      const detail = (event as CustomEvent<{ tone?: string }>).detail;
      if (detail?.tone === 'ok') sound.success();
      else if (detail?.tone === 'error') sound.error();
      else sound.info();
    };

    const onCue = (event: Event) => {
      const detail = (event as CustomEvent<{ cue?: CueName; volume?: number }>).detail;
      if (detail?.cue) playCue(detail.cue, { volume: detail.volume ?? 0.55 });
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerover', onPointerOver, true);
    window.addEventListener('kotha:notice', onNotice);
    window.addEventListener('kotha:sfx', onCue);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerover', onPointerOver, true);
      window.removeEventListener('kotha:notice', onNotice);
      window.removeEventListener('kotha:sfx', onCue);
    };
  }, []);

  return null;
}
