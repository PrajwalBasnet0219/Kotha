// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloseAccountDialog } from './CloseAccountDialog';

vi.mock('../reactbits/NeonGlyphs', () => ({
  default: ({ className }: { className?: string }) => <span className={className} aria-hidden="true" />,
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

describe('CloseAccountDialog Neon Glyphs dialog background', () => {
  it('renders Neon Glyphs + progressive color and restores it after early release', () => {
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
});
