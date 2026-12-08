// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../../lib/motion', () => ({ gsap: {}, reducedMotion: () => true }));

import { wallLength } from '../../blueprint/geometry';
import type { Floor, Wall } from '../../blueprint/types';
import { PlanCanvas } from './PlanCanvas';

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
});

const curved: Wall = {
  id: 'wall_curved',
  a: { x: 0, y: 0 },
  b: { x: 3000, y: 0 },
  thickness: 120,
  curve: { x: 1500, y: 900 },
};
const floor: Floor = {
  id: 'floor_test',
  name: 'Curved',
  walls: [curved],
  rooms: [],
  furniture: [],
  openings: [{ id: 'opening_door', wallId: curved.id, kind: 'door', offset: wallLength(curved) / 2, width: 800, height: 2100, sill: 0, swing: 1 }],
};

describe('curved wall canvas', () => {
  it('renders a smooth Bend wall + Bend handle + opening + selected curved wall', () => {
    const { container } = render(
      <PlanCanvas
        floor={floor}
        tool="select"
        selected={{ kind: 'wall', id: curved.id }}
        layers={{ grid: false, walls: true, openings: true, furniture: false, rooms: false, dimensions: false, clearances: false }}
        activeProduct={null}
        onSelect={() => undefined}
        onHighlight={() => undefined}
        onChange={() => undefined}
        onStatus={() => undefined}
      />,
    );
    const svg = container.querySelector('svg')!;
    const bendHandle = [...svg.querySelectorAll('circle')].find((node) => node.getAttribute('stroke') === 'var(--select-blue)');
    expect(bendHandle).toBeTruthy();
    expect(svg.querySelectorAll('line').length).toBeGreaterThan(15);
  });
});
