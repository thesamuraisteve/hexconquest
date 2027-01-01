import { describe, expect, it } from 'vitest';
import { chooseNextAIAction, computeThreatMap, runFullAITurn } from '../src/ai';
import { UNIT_DEFS } from '../src/constants';
import { createGame, endTurn } from '../src/engine';
import { hexKey } from '../src/hex';
import { recomputeSupply } from '../src/supply';
import type { Difficulty } from '../src/types';

describe('Tactical AI Opponent', () => {
  it('immediately captures an exposed adjacent player Fortress Capital to win', () => {
    const state = createGame({
      seed: 'AI-WIN-TEST',
      mapSize: 'skirmish',
      difficulty: 'commander',
      fogOfWar: false,
    });
    for (const t of state.tiles.values()) {
      t.terrain = 'plains';
      t.owner = 0;
      t.unit = null;
    }

    const pCap = state.tiles.get(hexKey(-2, 0))!;
    pCap.terrain = 'capital';
    pCap.owner = 1;

    const aiCap = state.tiles.get(hexKey(2, 0))!;
    aiCap.terrain = 'capital';
    aiCap.owner = 2;

    const adj = state.tiles.get(hexKey(-1, 0))!;
    adj.owner = 2;
    adj.unit = {
      id: 'ai-k1',
      type: 'knight',
      owner: 2,
      hp: UNIT_DEFS.knight.maxHp,
      maxHp: UNIT_DEFS.knight.maxHp,
      hasMoved: false,
      hasActed: false,
      veterancy: 0,
    };

    state.activeFaction = 2;
    recomputeSupply(state);

    const action = chooseNextAIAction(state);
    expect(action).not.toBeNull();
    expect(action?.kind).toBe('unitAction');
    expect(action?.targetKey).toBe(pCap.key);

    runFullAITurn(state);
    expect(state.winner).toBe(2);
  });

  it('prioritizes defending its Fortress Capital when a player unit threatens it', () => {
    const state = createGame({
      seed: 'AI-DEFENSE-TEST',
      mapSize: 'skirmish',
      difficulty: 'commander',
      fogOfWar: false,
    });
    for (const t of state.tiles.values()) {
      t.terrain = 'plains';
      t.owner = 0;
      t.unit = null;
    }

    const pCap = state.tiles.get(hexKey(-3, 0))!;
    pCap.terrain = 'capital';
    pCap.owner = 1;

    const aiCap = state.tiles.get(hexKey(2, 0))!;
    aiCap.terrain = 'capital';
    aiCap.owner = 2;

    // Player Knight threatening right beside AI Capital
    const threatTile = state.tiles.get(hexKey(1, 0))!;
    threatTile.owner = 1;
    threatTile.unit = {
      id: 'p-k1',
      type: 'knight',
      owner: 1,
      hp: 14,
      maxHp: 14,
      hasMoved: false,
      hasActed: false,
      veterancy: 0,
    };

    state.gold[2] = 24;
    state.activeFaction = 2;
    recomputeSupply(state);

    const threatMap = computeThreatMap(state);
    expect(threatMap.get(aiCap.key)).toBeGreaterThan(0);

    const action = chooseNextAIAction(state);
    expect(action).not.toBeNull();
    expect(action?.kind).toBe('recruit');
    expect(action?.hexKey).toBe(aiCap.key);
  });

  it('prioritizes severing an enemy supply bottleneck over grabbing a plain neutral tile', () => {
    const state = createGame({
      seed: 'AI-FLANK-TEST',
      mapSize: 'skirmish',
      difficulty: 'commander',
      fogOfWar: false,
    });
    for (const t of state.tiles.values()) {
      t.terrain = 'plains';
      t.owner = 0;
      t.unit = null;
    }

    // Player chain: Capital (-3,0) -> (-2,0) -> (-1,0) -> (0,0) -> (1,0)
    const pCap = state.tiles.get(hexKey(-3, 0))!;
    pCap.terrain = 'capital';
    pCap.owner = 1;
    state.tiles.get(hexKey(-2, 0))!.owner = 1;
    state.tiles.get(hexKey(-1, 0))!.owner = 1;
    state.tiles.get(hexKey(0, 0))!.owner = 1;
    state.tiles.get(hexKey(1, 0))!.owner = 1;

    // AI Capital + AI Militia adjacent to the bottleneck (-2,0)
    const aiCap = state.tiles.get(hexKey(0, 3))!;
    aiCap.terrain = 'capital';
    aiCap.owner = 2;
    const flanker = state.tiles.get(hexKey(-2, 1))!;
    flanker.owner = 2;
    flanker.unit = {
      id: 'ai-m1',
      type: 'militia',
      owner: 2,
      hp: 10,
      maxHp: 10,
      hasMoved: false,
      hasActed: false,
      veterancy: 0,
    };
    state.gold[2] = 0;
    state.activeFaction = 2;
    recomputeSupply(state);

    const action = chooseNextAIAction(state);
    expect(action?.kind).toBe('unitAction');
    expect(action?.targetKey).toBe(hexKey(-2, 0));
  });

  it('executes valid multi-action turns cleanly across Easy, Tactical, and Commander difficulties', () => {
    const difficulties: Difficulty[] = ['easy', 'tactical', 'commander'];
    for (const difficulty of difficulties) {
      const state = createGame({
        seed: `DIFF-${difficulty.toUpperCase()}`,
        mapSize: 'skirmish',
        difficulty,
        fogOfWar: false,
      });
      endTurn(state); // Hand turn to AI (Faction 2)
      const actions = runFullAITurn(state);
      expect(actions.length).toBeGreaterThan(0);
      expect(state.gold[2]).toBeGreaterThanOrEqual(0);
    }
  });
});
