import { TERRAIN_DEFS, UNIT_DEFS } from './constants';
import { hexKey, hexNeighbors, hexRange } from './hex';
import type { ActiveFaction, EconomySummary, GameState, HexKey, HexTile } from './types';

/**
 * Recomputes connected supply network for both factions using BFS from
 * owned Capitals (and supply hubs). Tiles cut off from their Capital lose supply.
 */
export function recomputeSupply(state: GameState): void {
  for (const tile of state.tiles.values()) {
    tile.supplied = false;
  }

  for (const faction of [1, 2] as const) {
    const roots: HexTile[] = [];
    for (const tile of state.tiles.values()) {
      if (tile.owner === faction && tile.terrain === 'capital') {
        roots.push(tile);
      }
    }

    const queue: HexTile[] = [];
    for (const root of roots) {
      root.supplied = true;
      queue.push(root);
    }

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const nCoord of hexNeighbors(current)) {
        const nTile = state.tiles.get(hexKey(nCoord.q, nCoord.r));
        if (!nTile) continue;
        if (nTile.owner !== faction || nTile.supplied) continue;
        if (!TERRAIN_DEFS[nTile.terrain].passable) continue;
        nTile.supplied = true;
        queue.push(nTile);
      }
    }
  }
}

/**
 * Calculates full economy breakdown for a faction.
 * Unsupplied tiles generate 0 gold, rewarding flanking & supply-line encirclement!
 */
export function computeEconomy(state: GameState, faction: ActiveFaction): EconomySummary {
  let tileIncome = 0;
  let mineIncome = 0;
  let capitalIncome = 0;
  let upkeep = 0;
  let ownedTiles = 0;
  let suppliedTiles = 0;
  let unsuppliedTiles = 0;
  let minesHeld = 0;
  let unitCount = 0;

  for (const tile of state.tiles.values()) {
    if (tile.owner === faction) {
      ownedTiles++;
      if (tile.supplied) {
        suppliedTiles++;
        const income = TERRAIN_DEFS[tile.terrain].income;
        if (tile.terrain === 'capital') {
          capitalIncome += income;
        } else if (tile.terrain === 'goldmine') {
          mineIncome += income;
          minesHeld++;
        } else {
          tileIncome += income;
        }
      } else {
        unsuppliedTiles++;
        if (tile.terrain === 'goldmine') minesHeld++;
      }
    }

    if (tile.unit && tile.unit.owner === faction) {
      unitCount++;
      upkeep += UNIT_DEFS[tile.unit.type].upkeep;
    }
  }

  const grossIncome = tileIncome + mineIncome + capitalIncome;
  const netIncome = grossIncome - upkeep;

  return {
    grossIncome,
    tileIncome,
    mineIncome,
    capitalIncome,
    upkeep,
    netIncome,
    ownedTiles,
    suppliedTiles,
    unsuppliedTiles,
    minesHeld,
    unitCount,
  };
}

/**
 * Recomputes Fog-of-War visibility for the player (Faction 1).
 * Owned tiles reveal a 1-hex border around them; units and Bastion towers
 * reveal according to their visionRange.
 */
export function recomputeVisibility(state: GameState): void {
  const visible = new Set<HexKey>();

  for (const tile of state.tiles.values()) {
    if (tile.owner === 1) {
      visible.add(tile.key);
      for (const n of hexNeighbors(tile)) {
        const nk = hexKey(n.q, n.r);
        if (state.tiles.has(nk)) visible.add(nk);
      }
    }

    if (tile.unit && tile.unit.owner === 1) {
      const range = UNIT_DEFS[tile.unit.type].visionRange;
      for (const c of hexRange(tile, range)) {
        const ck = hexKey(c.q, c.r);
        if (state.tiles.has(ck)) visible.add(ck);
      }
    }
  }

  state.visibleToPlayer = visible;
  for (const k of visible) {
    state.exploredByPlayer.add(k);
  }
}

/**
 * Helper to check how many tiles of `targetFaction` would lose supply if `cutKey`
 * were captured by the opposing faction (used by AI for smart flanking!).
 */
export function simulateSupplyCutCount(
  state: GameState,
  cutKey: HexKey,
  targetFaction: ActiveFaction,
): number {
  const targetTile = state.tiles.get(cutKey);
  if (!targetTile || targetTile.owner !== targetFaction || targetTile.terrain === 'capital') {
    return 0;
  }

  let currentSupplied = 0;
  const roots: HexTile[] = [];
  for (const t of state.tiles.values()) {
    if (t.owner === targetFaction) {
      if (t.supplied) currentSupplied++;
      if (t.terrain === 'capital') roots.push(t);
    }
  }

  const visited = new Set<HexKey>();
  const queue: HexTile[] = [];
  for (const r of roots) {
    visited.add(r.key);
    queue.push(r);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nc of hexNeighbors(curr)) {
      const nk = hexKey(nc.q, nc.r);
      if (nk === cutKey || visited.has(nk)) continue;
      const nt = state.tiles.get(nk);
      if (!nt || nt.owner !== targetFaction || !TERRAIN_DEFS[nt.terrain].passable) continue;
      visited.add(nk);
      queue.push(nt);
    }
  }

  // Subtract 1 for the captured tile itself to measure *additional* isolated tiles
  const remainingSupplied = visited.size;
  return Math.max(0, currentSupplied - 1 - remainingSupplied);
}
