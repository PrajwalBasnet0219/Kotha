// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useBlueprint } from './useBlueprint';

const projectId = 'floor-sync-test';

let stored = new Map<string, string>();

beforeEach(() => {
  stored = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
});

function remoteChange(): void {
  window.dispatchEvent(new CustomEvent('kotha:remote-blueprint-changed', { detail: { projectId } }));
}

afterEach(() => window.localStorage.removeItem(`kotha:blueprint:${projectId}`));

describe('remote blueprint sync', () => {
  it('keeps the selected floor when periodic remote sync reloads', () => {
    const { result } = renderHook(() => useBlueprint(projectId, 'Floor sync'));
    act(() => result.current.addFloor());
    const selectedFloorId = result.current.activeFloorId;
    expect(selectedFloorId).not.toBe(result.current.doc.floors[0].id);

    act(() => remoteChange());

    expect(result.current.activeFloorId).toBe(selectedFloorId);
  });

  it('only falls back when the selected floor no longer exists', () => {
    const { result } = renderHook(() => useBlueprint(projectId, 'Floor sync'));
    act(() => result.current.addFloor());
    const selectedFloorId = result.current.activeFloorId;
    const raw = JSON.parse(window.localStorage.getItem(`kotha:blueprint:${projectId}`)!);
    raw.floors = raw.floors.filter((floor: { id: string }) => floor.id !== selectedFloorId);
    window.localStorage.setItem(`kotha:blueprint:${projectId}`, JSON.stringify(raw));

    act(() => remoteChange());

    expect(result.current.activeFloorId).toBe(result.current.doc.floors[0].id);
  });
});
