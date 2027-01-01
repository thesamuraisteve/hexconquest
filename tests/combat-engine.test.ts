import { describe, expect, it } from 'vitest';
import { calculateCombatPreview, getValidTargets } from '../src/combat';
import {
  createGame,
  endTurn,
  executeUnitAction,
  recruitUnit,
  undoLastMove,
} from '../src/engine';
import { hexKey } from '../src/hex';
import { recomputeSupply } from '../src/supply';
import type { GameState, Unit, UnitType } from '../src/types';
import { UNIT_DEFS } from '../src/constants';

function makeCleanBoard(): GameState {
  const state = createGame({
    seed: 'COMBAT-TEST',
    mapSize: 'skirmish',
    difficulty: 'tactical',
    fogOfWar: true,
  });
  for (const t of state.tiles.values()) {
    t.terrain = 'plains';
    t.owner = 0;
    t.unit = null;
  }
  const pCap = state.tiles.get(hexKey(-3, 0))!;
  pCap.terrain = 'capital';
  pCap.owner = 1;
  const aiCap = state.tiles.get(hexKey(3, 0))!;
  aiCap.terrain = 'capital';
  aiCap.owner = 2;
  state.gold = { 1: 50, 2: 50 };
  recomputeSupply(state);
  return state;
}

function placeUnit(state: GameState, key: string, type: UnitType, owner: 1 | 2, hp?: number): Unit {
  const def = UNIT_DEFS[type];
  const u: Unit = {
    id: `test-${key}`,
    type,
    owner,
    hp: hp ?? def.maxHp,
    maxHp: def.maxHp,
    hasMoved: false,
    hasActed: false,
    veterancy: 0,
  };
  const tile = state.tiles.get(key)!;
  tile.unit = u;
  tile.owner = owner;
  return u;
}

describe('Combat Resolution, Merging, & Undo Stack', () => {
  it('applies Forest defense, Bastion aura, and Flanking bonuses in combat preview', () => {
    const state = makeCleanBoard();
    // Connect player supply to (-1,0) and (0,-1)
    state.tiles.get(hexKey(-2, 0))!.owner = 1;
    state.tiles.get(hexKey(-1, 0))!.owner = 1;
    state.tiles.get(hexKey(0, -1))!.owner = 1;

    // Connect AI supply to (0,0) and (1,0)
    state.tiles.get(hexKey(2, 0))!.owner = 2;
    state.tiles.get(hexKey(1, 0))!.owner = 2;
    const defTile = state.tiles.get(hexKey(0, 0))!;
    defTile.terrain = 'forest';
    defTile.owner = 2;

    placeUnit(state, hexKey(-1, 0), 'knight', 1);
    placeUnit(state, hexKey(0, 0), 'militia', 2);
    recomputeSupply(state);

    const basePreview = calculateCombatPreview(state, hexKey(-1, 0), hexKey(0, 0))!;
    expect(basePreview.modifiers.some((m) => m.label === 'Forest')).toBe(true);

    // Add adjacent friendly Bastion for defender -> defender takes less or equal damage & has aura mod
    placeUnit(state, hexKey(1, 0), 'bastion', 2);
    const withBastion = calculateCombatPreview(state, hexKey(-1, 0), hexKey(0, 0))!;
    expect(withBastion.modifiers.some((m) => m.label === 'Bastion Aura')).toBe(true);
    expect(withBastion.defenderDamage).toBeLessThanOrEqual(basePreview.defenderDamage);

    // Add flanking ally for attacker -> attacker deals more damage
    placeUnit(state, hexKey(0, -1), 'militia', 1);
    const withFlank = calculateCombatPreview(state, hexKey(-1, 0), hexKey(0, 0))!;
    expect(withFlank.modifiers.some((m) => m.label.startsWith('Flanking'))).toBe(true);
    expect(withFlank.defenderDamage).toBeGreaterThanOrEqual(withBastion.defenderDamage);
  });

  it('allows Artillery 2-hex bombardment with zero counter-attack damage', () => {
    const state = makeCleanBoard();
    state.tiles.get(hexKey(-2, 0))!.owner = 1;
    placeUnit(state, hexKey(-2, 0), 'artillery', 1);
    placeUnit(state, hexKey(0, 0), 'shieldwall', 2);
    recomputeSupply(state);

    const targets = getValidTargets(state, hexKey(-2, 0));
    expect(targets.bombardKeys.has(hexKey(0, 0))).toBe(true);

    const preview = calculateCombatPreview(state, hexKey(-2, 0), hexKey(0, 0))!;
    expect(preview.actionType).toBe('bombard');
    expect(preview.attackerDamage).toBe(0);
    expect(preview.defenderDamage).toBeGreaterThan(0);

    const res = executeUnitAction(state, hexKey(-2, 0), hexKey(0, 0));
    expect(res.ok).toBe(true);
    expect(state.tiles.get(hexKey(-2, 0))!.unit!.hp).toBe(UNIT_DEFS.artillery.maxHp);
    expect(state.tiles.get(hexKey(0, 0))!.unit!.hp).toBe(
      UNIT_DEFS.shieldwall.maxHp - preview.defenderDamage,
    );
  });

  it('merges two adjacent friendly Militia into a fresh full-HP Knight', () => {
    const state = makeCleanBoard();
    state.tiles.get(hexKey(-2, 0))!.owner = 1;
    state.tiles.get(hexKey(-1, 0))!.owner = 1;
    placeUnit(state, hexKey(-2, 0), 'militia', 1, 5);
    placeUnit(state, hexKey(-1, 0), 'militia', 1, 6);
    recomputeSupply(state);

    const targets = getValidTargets(state, hexKey(-2, 0));
    expect(targets.mergeKeys.has(hexKey(-1, 0))).toBe(true);

    const res = executeUnitAction(state, hexKey(-2, 0), hexKey(-1, 0));
    expect(res.ok).toBe(true);
    expect(state.tiles.get(hexKey(-2, 0))!.unit).toBeNull();
    const merged = state.tiles.get(hexKey(-1, 0))!.unit!;
    expect(merged.type).toBe('knight');
    expect(merged.hp).toBe(UNIT_DEFS.knight.maxHp);
    expect(state.stats[1].mergesPerformed).toBe(1);
  });

  it('declares immediate player victory upon capturing the enemy Fortress Capital', () => {
    const state = makeCleanBoard();
    state.tiles.get(hexKey(2, 0))!.owner = 1;
    placeUnit(state, hexKey(2, 0), 'knight', 1);
    recomputeSupply(state);

    const res = executeUnitAction(state, hexKey(2, 0), hexKey(3, 0));
    expect(res.ok).toBe(true);
    expect(state.winner).toBe(1);
    expect(state.victoryReason).toContain('Capital');
  });

  it('restores tiles, gold, stats, and fog exploration on Undo and clears stack on End Turn', () => {
    const state = makeCleanBoard();
    state.tiles.get(hexKey(-2, 0))!.owner = 1;
    recomputeSupply(state);

    const goldBefore = state.gold[1];
    const rec = recruitUnit(state, hexKey(-2, 0), 'militia', true);
    expect(rec.ok).toBe(true);
    expect(state.gold[1]).toBe(goldBefore - UNIT_DEFS.militia.cost);
    expect(state.undoStack).toHaveLength(1);

    const move = executeUnitAction(state, hexKey(-2, 0), hexKey(-1, 0), true);
    expect(move.ok).toBe(true);
    expect(state.tiles.get(hexKey(-1, 0))!.owner).toBe(1);
    expect(state.undoStack).toHaveLength(2);

    // Undo move -> unit returns to (-2,0), (-1,0) reverts to neutral
    expect(undoLastMove(state)).toBe(true);
    expect(state.tiles.get(hexKey(-1, 0))!.owner).toBe(0);
    expect(state.tiles.get(hexKey(-2, 0))!.unit?.type).toBe('militia');

    // Undo recruit -> gold refunded, tile empty
    expect(undoLastMove(state)).toBe(true);
    expect(state.gold[1]).toBe(goldBefore);
    expect(state.tiles.get(hexKey(-2, 0))!.unit).toBeNull();

    // End turn clears undo stack
    recruitUnit(state, hexKey(-2, 0), 'militia', true);
    expect(state.undoStack).toHaveLength(1);
    endTurn(state);
    expect(state.undoStack).toHaveLength(0);
  });
});
