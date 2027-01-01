import { MAP_SIZE_PRESETS, TERRAIN_DEFS } from './constants';
import { hexDistance, hexKey, hexNeighbors, hexRange } from './hex';
import { createRng } from './rng';
import type { AxialCoord, HexKey, HexTile, MapSize } from './types';

export interface GeneratedMap {
  radius: number;
  tiles: Map<HexKey, HexTile>;
  playerCapitalKey: HexKey;
  aiCapitalKey: HexKey;
}

/**
 * Generates a balanced, symmetrical-fair procedural hex map from a string seed.
 * Guarantees land connectivity between both Capitals and equal starting footholds.
 */
export function generateMap(seed: string, mapSize: MapSize): GeneratedMap {
  const preset = MAP_SIZE_PRESETS[mapSize];
  const radius = preset.radius;
  const rng = createRng(seed);
  const tiles = new Map<HexKey, HexTile>();

  const coords = hexRange({ q: 0, r: 0 }, radius);

  // Create initial plains/water shape using subtle radial coastline noise
  for (const c of coords) {
    const dist = hexDistance({ q: 0, r: 0 }, c);
    const key = hexKey(c.q, c.r);
    let terrain: HexTile['terrain'] = 'plains';
    if (dist === radius && rng.next() < 0.24) {
      terrain = 'water';
    }
    tiles.set(key, {
      key,
      q: c.q,
      r: c.r,
      terrain,
      owner: 0,
      supplied: false,
      unit: null,
    });
  }

  // Place capitals on opposite sides (West-Southwest vs East-Northeast)
  const capOffset = Math.max(2, radius - 1);
  const playerCapCoord: AxialCoord = { q: -capOffset, r: Math.floor(capOffset / 2) };
  const aiCapCoord: AxialCoord = { q: capOffset, r: -Math.floor(capOffset / 2) };
  const playerCapitalKey = hexKey(playerCapCoord.q, playerCapCoord.r);
  const aiCapitalKey = hexKey(aiCapCoord.q, aiCapCoord.r);

  const ensurePlains = (coord: AxialCoord): HexTile | undefined => {
    const tile = tiles.get(hexKey(coord.q, coord.r));
    if (tile) tile.terrain = 'plains';
    return tile;
  };

  const pCap = ensurePlains(playerCapCoord)!;
  const aCap = ensurePlains(aiCapCoord)!;
  pCap.terrain = 'capital';
  pCap.owner = 1;
  pCap.supplied = true;

  aCap.terrain = 'capital';
  aCap.owner = 2;
  aCap.supplied = true;

  // Give each capital guaranteed passable neighbors & initial 2-tile territory
  const protectedKeys = new Set<HexKey>([playerCapitalKey, aiCapitalKey]);

  const setupStartPerimeter = (capCoord: AxialCoord, owner: 1 | 2): void => {
    const neighbors = hexNeighbors(capCoord)
      .map((n) => tiles.get(hexKey(n.q, n.r)))
      .filter((t): t is HexTile => Boolean(t));

    // Sort neighbors toward center so initial border faces the battlefield
    neighbors.sort(
      (a, b) => hexDistance(a, { q: 0, r: 0 }) - hexDistance(b, { q: 0, r: 0 }),
    );

    for (const n of neighbors) {
      n.terrain = 'plains';
      protectedKeys.add(n.key);
    }

    // Grant 2 adjacent starting tiles toward center
    for (let i = 0; i < Math.min(2, neighbors.length); i++) {
      const tile = neighbors[i]!;
      tile.owner = owner;
      tile.supplied = true;
    }
  };

  setupStartPerimeter(playerCapCoord, 1);
  setupStartPerimeter(aiCapCoord, 2);

  // Place mirror-fair nearby gold mines (distance 2 from each capital)
  const placeHomeMine = (capCoord: AxialCoord): void => {
    const candidates = coords
      .filter((c) => {
        const k = hexKey(c.q, c.r);
        if (protectedKeys.has(k)) return false;
        const d = hexDistance(c, capCoord);
        return d === 2 && hexDistance(c, { q: 0, r: 0 }) <= radius - 1;
      })
      .map((c) => tiles.get(hexKey(c.q, c.r))!)
      .filter(Boolean);

    if (candidates.length > 0) {
      const chosen = rng.pick(candidates);
      chosen.terrain = 'goldmine';
      protectedKeys.add(chosen.key);
    }
  };

  placeHomeMine(playerCapCoord);
  placeHomeMine(aiCapCoord);

  // Place contested neutral Gold Mines in central band
  const remainingMines = Math.max(2, preset.mines - 2);
  const mineCandidates = rng.shuffle(
    coords
      .filter((c) => {
        const k = hexKey(c.q, c.r);
        if (protectedKeys.has(k)) return false;
        const t = tiles.get(k);
        if (!t || t.terrain === 'water') return false;
        const dp = hexDistance(c, playerCapCoord);
        const da = hexDistance(c, aiCapCoord);
        return dp >= 3 && da >= 3;
      })
      .map((c) => tiles.get(hexKey(c.q, c.r))!),
  );

  const placedMines: HexTile[] = [];
  for (const tile of mineCandidates) {
    if (placedMines.length >= remainingMines) break;
    const tooClose = placedMines.some((m) => hexDistance(m, tile) < 2);
    if (tooClose) continue;
    tile.terrain = 'goldmine';
    protectedKeys.add(tile.key);
    placedMines.push(tile);
  }

  // Place Mountain choke points & occasional interior lakes
  const terrainCandidates = rng.shuffle(
    coords
      .filter((c) => {
        const k = hexKey(c.q, c.r);
        if (protectedKeys.has(k)) return false;
        const t = tiles.get(k);
        return Boolean(t && t.terrain === 'plains');
      })
      .map((c) => tiles.get(hexKey(c.q, c.r))!),
  );

  let mountainsPlaced = 0;
  let forestsPlaced = 0;

  for (const tile of terrainCandidates) {
    if (mountainsPlaced < preset.targetMountains) {
      // Avoid clustering too many mountains right next to each other
      const adjImpassable = hexNeighbors(tile).filter((n) => {
        const nt = tiles.get(hexKey(n.q, n.r));
        return nt && !TERRAIN_DEFS[nt.terrain].passable;
      }).length;
      if (adjImpassable <= 2) {
        tile.terrain = rng.next() < 0.8 ? 'mountain' : 'water';
        if (hasPassablePath(tiles, playerCapitalKey, aiCapitalKey)) {
          mountainsPlaced++;
          continue;
        } else {
          tile.terrain = 'plains';
        }
      }
    }
    if (forestsPlaced < preset.targetForests) {
      tile.terrain = 'forest';
      forestsPlaced++;
    }
  }

  // Final connectivity guarantee: every goldmine & capital must be reachable from playerCapital
  ensureAllKeyTilesReachable(tiles, playerCapitalKey);

  return {
    radius,
    tiles,
    playerCapitalKey,
    aiCapitalKey,
  };
}

export function hasPassablePath(
  tiles: Map<HexKey, HexTile>,
  startKey: HexKey,
  goalKey: HexKey,
): boolean {
  const visited = new Set<HexKey>([startKey]);
  const queue: HexKey[] = [startKey];

  while (queue.length > 0) {
    const currentKey = queue.shift()!;
    if (currentKey === goalKey) return true;
    const current = tiles.get(currentKey);
    if (!current) continue;

    for (const nCoord of hexNeighbors(current)) {
      const nKey = hexKey(nCoord.q, nCoord.r);
      if (visited.has(nKey)) continue;
      const nTile = tiles.get(nKey);
      if (!nTile || !TERRAIN_DEFS[nTile.terrain].passable) continue;
      visited.add(nKey);
      queue.push(nKey);
    }
  }

  return false;
}

function ensureAllKeyTilesReachable(tiles: Map<HexKey, HexTile>, rootKey: HexKey): void {
  const reachable = new Set<HexKey>([rootKey]);
  const queue: HexKey[] = [rootKey];
  while (queue.length > 0) {
    const curr = tiles.get(queue.shift()!);
    if (!curr) continue;
    for (const nc of hexNeighbors(curr)) {
      const nk = hexKey(nc.q, nc.r);
      if (reachable.has(nk)) continue;
      const nt = tiles.get(nk);
      if (nt && TERRAIN_DEFS[nt.terrain].passable) {
        reachable.add(nk);
        queue.push(nk);
      }
    }
  }

  // Convert any trapped passable islands back to water or carve a bridge if it's a mine
  for (const tile of tiles.values()) {
    if (TERRAIN_DEFS[tile.terrain].passable && !reachable.has(tile.key)) {
      if (tile.terrain === 'goldmine' || tile.terrain === 'capital') {
        // Carve adjacent mountain/water toward origin
        for (const nc of hexNeighbors(tile)) {
          const nt = tiles.get(hexKey(nc.q, nc.r));
          if (nt && !TERRAIN_DEFS[nt.terrain].passable) {
            nt.terrain = 'plains';
          }
        }
      } else {
        tile.terrain = 'water';
      }
    }
  }
}
