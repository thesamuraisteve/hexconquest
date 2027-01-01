import type { AxialCoord, HexKey } from './types';

export const HEX_DIRECTIONS: readonly AxialCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
] as const;

const SQRT3 = Math.sqrt(3);

export function hexKey(q: number, r: number): HexKey {
  return `${q},${r}`;
}

export function parseHexKey(key: HexKey): AxialCoord {
  const idx = key.indexOf(',');
  return {
    q: Number(key.slice(0, idx)),
    r: Number(key.slice(idx + 1)),
  };
}

export function hexEquals(a: AxialCoord, b: AxialCoord): boolean {
  return a.q === b.q && a.r === b.r;
}

export function hexDistance(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

export function hexNeighbors(coord: AxialCoord): AxialCoord[] {
  return HEX_DIRECTIONS.map((d) => ({ q: coord.q + d.q, r: coord.r + d.r }));
}

export function hexRange(center: AxialCoord, radius: number): AxialCoord[] {
  const results: AxialCoord[] = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr++) {
      results.push({ q: center.q + dq, r: center.r + dr });
    }
  }
  return results;
}

export function cubeRound(qf: number, rf: number): AxialCoord {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);

  const qDiff = Math.abs(q - qf);
  const rDiff = Math.abs(r - rf);
  const sDiff = Math.abs(s - sf);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  }
  return { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r };
}

/** Pointy-top hex center in world coordinates */
export function axialToPixel(coord: AxialCoord, size: number): { x: number; y: number } {
  const x = size * (SQRT3 * coord.q + (SQRT3 / 2) * coord.r);
  const y = size * ((3 / 2) * coord.r);
  return { x, y };
}

/** Convert world pixel coordinate to nearest pointy-top axial hex */
export function pixelToAxial(x: number, y: number, size: number): AxialCoord {
  const qf = ((SQRT3 / 3) * x - (1 / 3) * y) / size;
  const rf = ((2 / 3) * y) / size;
  return cubeRound(qf, rf);
}

/** Return the 6 corner vertices of a pointy-top hex in world space */
export function hexCorners(cx: number, cy: number, size: number): Array<{ x: number; y: number }> {
  const corners: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    corners.push({
      x: cx + size * Math.cos(angle),
      y: cy + size * Math.sin(angle),
    });
  }
  return corners;
}

/**
 * Return the two corner indices (0..5) of a pointy-top hex edge
 * facing HEX_DIRECTIONS[dirIndex].
 */
export const DIRECTION_EDGE_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], // dir (1, 0)  -> East (angles -30 to +30)
  [5, 0], // dir (1, -1) -> North-East (angles -90 to -30)
  [4, 5], // dir (0, -1) -> North-West (angles -150 to -90)
  [3, 4], // dir (-1, 0) -> West (angles +150 to -150)
  [2, 3], // dir (-1, 1) -> South-West (angles +90 to +150)
  [1, 2], // dir (0, 1)  -> South-East (angles +30 to +90)
];

/** Point-in-convex-polygon test using ray casting */
export function pointInPolygon(
  px: number,
  py: number,
  polygon: ReadonlyArray<{ x: number; y: number }>,
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i]!.x;
    const yi = polygon[i]!.y;
    const xj = polygon[j]!.x;
    const yj = polygon[j]!.y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface CameraTransform {
  cssWidth: number;
  cssHeight: number;
  panX: number;
  panY: number;
  zoom: number;
}

/** Pure screen-to-world conversion independent of devicePixelRatio */
export function screenToWorldPoint(
  sx: number,
  sy: number,
  camera: CameraTransform,
): { x: number; y: number } {
  return {
    x: (sx - camera.cssWidth / 2 - camera.panX) / camera.zoom,
    y: (sy - camera.cssHeight / 2 - camera.panY) / camera.zoom,
  };
}

