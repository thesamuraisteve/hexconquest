import { describe, expect, it } from 'vitest';
import {
  axialToPixel,
  hexCorners,
  hexDistance,
  hexKey,
  hexNeighbors,
  hexRange,
  parseHexKey,
  pixelToAxial,
  pointInPolygon,
  screenToWorldPoint,
} from '../src/hex';

describe('Axial Hex Grid Math', () => {
  it('round-trips hex keys accurately for positive and negative coordinates', () => {
    const coords = [
      { q: 0, r: 0 },
      { q: -4, r: 3 },
      { q: 5, r: -2 },
    ];
    for (const c of coords) {
      expect(parseHexKey(hexKey(c.q, c.r))).toEqual(c);
    }
  });

  it('computes exact cube/axial distances and 6 unit-distance neighbors', () => {
    const origin = { q: 0, r: 0 };
    const neighbors = hexNeighbors(origin);
    expect(neighbors).toHaveLength(6);
    for (const n of neighbors) {
      expect(hexDistance(origin, n)).toBe(1);
    }
    expect(hexDistance({ q: -2, r: 1 }, { q: 2, r: -1 })).toBe(4);
    expect(hexDistance({ q: 0, r: 0 }, { q: 3, r: -3 })).toBe(3);
  });

  it('generates exact hexRange tile count 1 + 3*R*(R+1)', () => {
    expect(hexRange({ q: 0, r: 0 }, 0)).toHaveLength(1);
    expect(hexRange({ q: 0, r: 0 }, 1)).toHaveLength(7);
    expect(hexRange({ q: 0, r: 0 }, 2)).toHaveLength(19);
    expect(hexRange({ q: 0, r: 0 }, 4)).toHaveLength(61);
  });

  it('round-trips axialToPixel and pixelToAxial across the full grid', () => {
    const size = 38;
    for (const coord of hexRange({ q: 0, r: 0 }, 5)) {
      const p = axialToPixel(coord, size);
      const back = pixelToAxial(p.x, p.y, size);
      expect(back).toEqual(coord);
    }
  });

  it('performs accurate polygon and zoomed/panned screen-to-world hit-testing', () => {
    const size = 38;
    const coord = { q: 2, r: -1 };
    const center = axialToPixel(coord, size);
    const poly = hexCorners(center.x, center.y, size);

    expect(pointInPolygon(center.x, center.y, poly)).toBe(true);
    expect(pointInPolygon(center.x + size * 1.4, center.y, poly)).toBe(false);

    const camera = { cssWidth: 1000, cssHeight: 800, panX: 45, panY: -30, zoom: 1.5 };
    const screenX = camera.cssWidth / 2 + camera.panX + center.x * camera.zoom;
    const screenY = camera.cssHeight / 2 + camera.panY + center.y * camera.zoom;
    const world = screenToWorldPoint(screenX, screenY, camera);
    expect(pixelToAxial(world.x, world.y, size)).toEqual(coord);
  });
});
