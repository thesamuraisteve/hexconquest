import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine';
import { hexKey } from '../src/hex';
import { generateMap, hasPassablePath } from '../src/mapgen';
import { createRng } from '../src/rng';
import {
  computeEconomy,
  recomputeSupply,
  recomputeVisibility,
  simulateSupplyCutCount,
} from '../src/supply';
import { parseConfigFromSearch, sanitizeSeed, serializeConfigToSearch } from '../src/url';

describe('Seeded Map Generation & URL Sharing', () => {
  it('produces identical deterministic maps for the same seed and size', () => {
    const a = generateMap('IRON-4821', 'standard');
    const b = generateMap('IRON-4821', 'standard');
    expect(a.tiles.size).toBe(b.tiles.size);
    for (const [k, tileA] of a.tiles.entries()) {
      const tileB = b.tiles.get(k);
      expect(tileB?.terrain).toBe(tileA.terrain);
      expect(tileB?.owner).toBe(tileA.owner);
    }
  });

  it('produces distinct maps for different seeds and respects size presets', () => {
    const m1 = generateMap('ALPHA-1111', 'skirmish');
    const m2 = generateMap('OMEGA-9999', 'skirmish');
    const large = generateMap('ALPHA-1111', 'continental');

    expect(large.tiles.size).toBeGreaterThan(m1.tiles.size);
    let diffs = 0;
    for (const [k, t] of m1.tiles.entries()) {
      if (m2.tiles.get(k)?.terrain !== t.terrain) diffs++;
    }
    expect(diffs).toBeGreaterThan(3);
  });

  it('always guarantees a passable land path between both Capitals across many seeds', () => {
    const rng = createRng('PATH-CHECK');
    for (let i = 0; i < 12; i++) {
      const seed = `TEST-${rng.int(1000, 9999)}`;
      const map = generateMap(seed, i % 2 === 0 ? 'skirmish' : 'standard');
      expect(hasPassablePath(map.tiles, map.playerCapitalKey, map.aiCapitalKey)).toBe(true);
    }
  });

  it('sanitizes, serializes, and parses shareable map seed query strings', () => {
    expect(sanitizeSeed('  iron 42!! ')).toBe('IRON42');
    const search = serializeConfigToSearch({
      seed: 'CITADEL-7777',
      mapSize: 'continental',
      difficulty: 'commander',
      fogOfWar: true,
    });
    const parsed = parseConfigFromSearch(search);
    expect(parsed).toEqual({
      seed: 'CITADEL-7777',
      mapSize: 'continental',
      difficulty: 'commander',
      fogOfWar: true,
    });
  });
});

describe('Territory Supply BFS & Fog of War', () => {
  it('cuts supply and zeroes gold income for isolated pockets disconnected from Capital', () => {
    const state = createGame({
      seed: 'SUPPLY-101',
      mapSize: 'skirmish',
      difficulty: 'tactical',
      fogOfWar: false,
    });

    // Clear all tiles to plains for a clean controlled supply-chain graph
    for (const t of state.tiles.values()) {
      t.terrain = 'plains';
      t.owner = 0;
      t.unit = null;
    }

    // Chain: Capital (-2,0) -> (-1,0) -> (0,0) -> GoldMine (1,0)
    const cap = state.tiles.get(hexKey(-2, 0))!;
    const bridge = state.tiles.get(hexKey(-1, 0))!;
    const mid = state.tiles.get(hexKey(0, 0))!;
    const mine = state.tiles.get(hexKey(1, 0))!;

    cap.terrain = 'capital';
    cap.owner = 1;
    bridge.owner = 1;
    mid.owner = 1;
    mine.terrain = 'goldmine';
    mine.owner = 1;

    recomputeSupply(state);
    expect(mine.supplied).toBe(true);
    expect(computeEconomy(state, 1).mineIncome).toBe(5);

    // Predict how many tiles losing bridge (-1,0) will sever: mid + mine = 2 tiles!
    expect(simulateSupplyCutCount(state, bridge.key, 1)).toBe(2);

    // Enemy captures bridge -> mid and mine lose supply and produce 0 gold
    bridge.owner = 2;
    recomputeSupply(state);
    expect(cap.supplied).toBe(true);
    expect(mid.supplied).toBe(false);
    expect(mine.supplied).toBe(false);

    const econ = computeEconomy(state, 1);
    expect(econ.unsuppliedTiles).toBe(2);
    expect(econ.mineIncome).toBe(0);
  });

  it('reveals extended 3-hex Fog of War vision around a Bastion Tower', () => {
    const state = createGame({
      seed: 'FOG-555',
      mapSize: 'standard',
      difficulty: 'tactical',
      fogOfWar: true,
    });

    const center = state.tiles.get(hexKey(0, 0))!;
    center.terrain = 'plains';
    center.owner = 1;
    center.unit = {
      id: 'b1',
      type: 'bastion',
      owner: 1,
      hp: 20,
      maxHp: 20,
      hasMoved: false,
      hasActed: false,
      veterancy: 0,
    };

    recomputeVisibility(state);
    expect(state.visibleToPlayer.has(hexKey(3, 0))).toBe(true);
    expect(state.visibleToPlayer.has(hexKey(0, -3))).toBe(true);
    expect(state.exploredByPlayer.has(hexKey(3, 0))).toBe(true);
  });
});
