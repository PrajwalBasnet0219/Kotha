// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloseAccountDialog } from './CloseAccountDialog';
import { setTheme } from '../../lib/theme';

vi.mock('../reactbits/GhostFibers', () => ({
  default: ({ className, glowColor, lineColor, secondaryColor, lightMode }: { className?: string; glowColor?: string; lineColor?: string; secondaryColor?: string; lightMode?: boolean }) => (
    <span className={className} aria-hidden="true" data-fiber-color={glowColor} data-line-color={lineColor} data-secondary-color={secondaryColor} data-light-mode={String(lightMode)} />
  ),
}));

function renderDialog(onConfirm = vi.fn()) {
  const result = render(
    <CloseAccountDialog open email="person@example.com" onCancel={vi.fn()} onConfirm={onConfirm} />,
  );
  const button = screen.getByRole('button', { name: 'Hold for five seconds to permanently delete' });
  Object.defineProperty(button, 'setPointerCapture', { value: vi.fn(), configurable: true });
  return { ...result, button, onConfirm };
}

function setupClock() {
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  return {
    advance(ms: number) {
      now = ms;
      const pending = frames;
      frames = [];
      act(() => {
        for (const callback of pending) callback(ms);
      });
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CloseAccountDialog GhostFibers dialog background', () => {
  it('renders GhostFibers + progressive color and restores it after early release', () => {
    const clock = setupClock();
    const { button } = renderDialog();
    expect(button).toHaveClass('close-dialog__neon');
    expect(screen.getByRole('dialog').querySelector('.close-dialog__neon-glyphs')).not.toBeNull();
    expect(button.style.getPropertyValue('--hold')).toBe('0');

    fireEvent.pointerDown(button, { pointerId: 1 });
    clock.advance(2500);
    const mid = Number(button.style.getPropertyValue('--hold'));
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
    expect(button).toHaveClass('is-holding');

    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(button.style.getPropertyValue('--hold')).toBe('0');
    expect(button).not.toHaveClass('is-holding');
  });

  it('requires the full five seconds and smoothly reaches the complete state', () => {
    const clock = setupClock();
    const { button, onConfirm } = renderDialog();
    fireEvent.pointerDown(button, { pointerId: 1 });
    clock.advance(4990);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(Number(button.style.getPropertyValue('--hold'))).toBeGreaterThan(0.98);
    clock.advance(5000);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(button.style.getPropertyValue('--hold')).toBe('1');
  });

  it('uses pure black fibers in light mode + pure white in dark mode', () => {
    setTheme('light');
    const light = renderDialog();
    let fibers = screen.getByRole('dialog').querySelector('.close-dialog__neon-glyphs')!;
    expect(fibers.getAttribute('data-fiber-color')).toBe('#000000');
    expect(fibers.getAttribute('data-line-color')).toBe('#000000');
    expect(fibers.getAttribute('data-secondary-color')).toBe('#000000');
    expect(fibers.getAttribute('data-light-mode')).toBe('true');
    light.unmount();

    setTheme('dark');
    renderDialog();
    fibers = screen.getByRole('dialog').querySelector('.close-dialog__neon-glyphs')!;
    expect(fibers.getAttribute('data-fiber-color')).toBe('#ffffff');
    expect(fibers.getAttribute('data-line-color')).toBe('#ffffff');
    expect(fibers.getAttribute('data-secondary-color')).toBe('#ffffff');
    expect(fibers.getAttribute('data-light-mode')).toBe('false');
  });
});
