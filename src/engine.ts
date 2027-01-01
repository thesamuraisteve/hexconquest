import {
  DIFFICULTY_CONFIG,
  FACTION_META,
  STARTING_GOLD,
  TERRAIN_DEFS,
  UNIT_DEFS,
  UNSUPPLIED_ATTRITION,
} from './constants';
import { calculateCombatPreview, getValidTargets } from './combat';
import { generateMap } from './mapgen';
import { computeEconomy, recomputeSupply, recomputeVisibility } from './supply';
import type {
  ActiveFaction,
  CombatPreview,
  FactionStats,
  GameConfig,
  GameSnapshot,
  GameState,
  HexKey,
  HexTile,
  TurnLogEntry,
  Unit,
  UnitType,
} from './types';

function emptyStats(): FactionStats {
  return {
    tilesCaptured: 0,
    unitsRecruited: 0,
    unitsLost: 0,
    enemyUnitsDestroyed: 0,
    goldEarned: 0,
    goldSpent: 0,
    mergesPerformed: 0,
  };
}

function cloneTile(tile: HexTile): HexTile {
  return {
    ...tile,
    unit: tile.unit ? { ...tile.unit } : null,
  };
}

export function createGame(config: GameConfig): GameState {
  const generated = generateMap(config.seed, config.mapSize);
  const diffCfg = DIFFICULTY_CONFIG[config.difficulty];

  const state: GameState = {
    config: { ...config },
    radius: generated.radius,
    turn: 1,
    activeFaction: 1,
    winner: null,
    victoryReason: null,
    tiles: generated.tiles,
    gold: {
      1: STARTING_GOLD,
      2: Math.max(10, STARTING_GOLD + diffCfg.startingGoldBonus),
    },
    stats: {
      1: emptyStats(),
      2: emptyStats(),
    },
    visibleToPlayer: new Set(),
    exploredByPlayer: new Set(),
    log: [],
    nextUnitId: 1,
    nextLogId: 1,
    undoStack: [],
  };

  // Spawn 1 starting Militia on each capital
  const spawnStartingUnit = (capKey: HexKey, owner: ActiveFaction): void => {
    const cap = state.tiles.get(capKey);
    if (!cap) return;
    const def = UNIT_DEFS.militia;
    cap.unit = {
      id: `u${state.nextUnitId++}`,
      type: 'militia',
      owner,
      hp: def.maxHp,
      maxHp: def.maxHp,
      hasMoved: false,
      hasActed: false,
      veterancy: 0,
    };
  };

  spawnStartingUnit(generated.playerCapitalKey, 1);
  spawnStartingUnit(generated.aiCapitalKey, 2);

  recomputeSupply(state);
  recomputeVisibility(state);
  addLog(state, 1, `Campaign started on seed ${config.seed} (${config.difficulty}).`, 'system');

  return state;
}

export function addLog(
  state: GameState,
  faction: ActiveFaction,
  text: string,
  kind: TurnLogEntry['kind'],
): void {
  state.log.unshift({
    id: state.nextLogId++,
    turn: state.turn,
    faction,
    text,
    kind,
  });
  if (state.log.length > 80) {
    state.log.length = 80;
  }
}

export function pushUndoSnapshot(state: GameState): void {
  const snapshot: GameSnapshot = {
    tiles: Array.from(state.tiles.entries()).map(([k, t]) => [k, cloneTile(t)]),
    gold: { 1: state.gold[1], 2: state.gold[2] },
    stats: {
      1: { ...state.stats[1] },
      2: { ...state.stats[2] },
    },
    exploredByPlayer: Array.from(state.exploredByPlayer),
    nextUnitId: state.nextUnitId,
    logLength: state.log.length,
  };
  state.undoStack.push(snapshot);
  if (state.undoStack.length > 30) {
    state.undoStack.shift();
  }
}

export function undoLastMove(state: GameState): boolean {
  if (state.activeFaction !== 1 || state.winner !== null) return false;
  const snapshot = state.undoStack.pop();
  if (!snapshot) return false;

  state.tiles = new Map(snapshot.tiles.map(([k, t]) => [k, cloneTile(t)]));
  state.gold = { ...snapshot.gold };
  state.stats = {
    1: { ...snapshot.stats[1] },
    2: { ...snapshot.stats[2] },
  };
  state.exploredByPlayer = new Set(snapshot.exploredByPlayer);
  state.nextUnitId = snapshot.nextUnitId;

  // Trim log entries added after snapshot
  while (state.log.length > snapshot.logLength) {
    state.log.shift();
  }

  recomputeSupply(state);
  recomputeVisibility(state);
  return true;
}

export function canRecruitAt(
  state: GameState,
  hexKey: HexKey,
  unitType: UnitType,
  faction: ActiveFaction = state.activeFaction,
): { ok: boolean; reason?: string } {
  if (state.winner !== null) return { ok: false, reason: 'Game over' };
  const tile = state.tiles.get(hexKey);
  if (!tile) return { ok: false, reason: 'Invalid hex' };
  if (tile.owner !== faction) return { ok: false, reason: 'Must own hex to recruit' };
  if (!tile.supplied) return { ok: false, reason: 'Hex is cut off from supply' };
  if (!TERRAIN_DEFS[tile.terrain].passable) return { ok: false, reason: 'Impassable terrain' };
  if (tile.unit !== null) return { ok: false, reason: 'Hex already occupied' };

  const def = UNIT_DEFS[unitType];
  if (state.gold[faction] < def.cost) {
    return { ok: false, reason: `Need ${def.cost} gold` };
  }

  return { ok: true };
}

export function recruitUnit(
  state: GameState,
  hexKey: HexKey,
  unitType: UnitType,
  recordUndo = true,
): { ok: boolean; unit?: Unit; reason?: string } {
  const faction = state.activeFaction;
  const check = canRecruitAt(state, hexKey, unitType, faction);
  if (!check.ok) return check;

  if (recordUndo && faction === 1) {
    pushUndoSnapshot(state);
  }

  const def = UNIT_DEFS[unitType];
  const tile = state.tiles.get(hexKey)!;
  state.gold[faction] -= def.cost;
  state.stats[faction].goldSpent += def.cost;
  state.stats[faction].unitsRecruited += 1;

  const unit: Unit = {
    id: `u${state.nextUnitId++}`,
    type: unitType,
    owner: faction,
    hp: def.maxHp,
    maxHp: def.maxHp,
    hasMoved: false,
    hasActed: false,
    veterancy: 0,
  };

  // Freshly recruited units can act immediately on owned frontline, except Artillery
  // which has summoning readiness delay so it can't delete units out of thin air
  if (unitType === 'artillery') {
    unit.hasMoved = true;
    unit.hasActed = true;
  }

  tile.unit = unit;
  recomputeVisibility(state);
  addLog(
    state,
    faction,
    `${FACTION_META[faction].name} recruited ${def.name} (-${def.cost}g).`,
    'recruit',
  );

  return { ok: true, unit };
}

export interface ActionResult {
  ok: boolean;
  preview?: CombatPreview;
  reason?: string;
}

export function executeUnitAction(
  state: GameState,
  fromKey: HexKey,
  targetKey: HexKey,
  recordUndo = true,
): ActionResult {
  if (state.winner !== null) return { ok: false, reason: 'Game already finished' };
  const fromTile = state.tiles.get(fromKey);
  const targetTile = state.tiles.get(targetKey);
  if (!fromTile?.unit || !targetTile) return { ok: false, reason: 'Invalid selection' };

  const unit = fromTile.unit;
  if (unit.owner !== state.activeFaction) return { ok: false, reason: 'Not your unit' };

  const valid = getValidTargets(state, fromKey);
  const isAllowed =
    valid.moveKeys.has(targetKey) ||
    valid.captureKeys.has(targetKey) ||
    valid.attackKeys.has(targetKey) ||
    valid.bombardKeys.has(targetKey) ||
    valid.mergeKeys.has(targetKey);

  if (!isAllowed) return { ok: false, reason: 'Target out of range or invalid' };

  const preview = calculateCombatPreview(state, fromKey, targetKey);
  if (!preview) return { ok: false, reason: 'Cannot compute action' };

  if (recordUndo && state.activeFaction === 1) {
    pushUndoSnapshot(state);
  }

  const faction = unit.owner;
  const enemyFaction: ActiveFaction = faction === 1 ? 2 : 1;

  if (preview.actionType === 'merge' && preview.mergedType) {
    const newDef = UNIT_DEFS[preview.mergedType];
    targetTile.unit = {
      id: `u${state.nextUnitId++}`,
      type: preview.mergedType,
      owner: faction,
      hp: newDef.maxHp,
      maxHp: newDef.maxHp,
      hasMoved: true,
      hasActed: true,
      veterancy: Math.min(2, Math.max(unit.veterancy, targetTile.unit?.veterancy ?? 0)),
    };
    fromTile.unit = null;
    state.stats[faction].mergesPerformed += 1;
    addLog(state, faction, `Merged 2 Militia into a fresh ${newDef.name}!`, 'merge');
  } else if (preview.actionType === 'move' || preview.actionType === 'capture') {
    fromTile.unit = null;
    targetTile.unit = unit;
    unit.hasMoved = true;
    // Moving onto empty friendly tile still allows attacking adjacent enemy if any;
    // capturing a new tile finishes the unit's action for the turn
    if (preview.actionType === 'capture') {
      unit.hasActed = true;
      targetTile.owner = faction;
      state.stats[faction].tilesCaptured += 1;
      const tName = TERRAIN_DEFS[targetTile.terrain].name;
      addLog(state, faction, `${UNIT_DEFS[unit.type].name} captured ${tName}.`, 'capture');
    }
  } else if (preview.actionType === 'bombard') {
    const defender = targetTile.unit!;
    defender.hp = preview.defenderRemainingHp;
    unit.hasMoved = true;
    unit.hasActed = true;

    if (preview.defenderKilled) {
      targetTile.unit = null;
      unit.veterancy = Math.min(2, unit.veterancy + 1);
      state.stats[faction].enemyUnitsDestroyed += 1;
      state.stats[enemyFaction].unitsLost += 1;
      addLog(
        state,
        faction,
        `Artillery obliterated enemy ${UNIT_DEFS[defender.type].name}!`,
        'combat',
      );
    } else {
      addLog(
        state,
        faction,
        `Artillery bombarded ${UNIT_DEFS[defender.type].name} for ${preview.defenderDamage} dmg.`,
        'combat',
      );
    }
  } else if (preview.actionType === 'attack') {
    const defender = targetTile.unit!;
    defender.hp = preview.defenderRemainingHp;
    unit.hp = preview.attackerRemainingHp;
    unit.hasMoved = true;
    unit.hasActed = true;

    if (preview.defenderKilled) {
      targetTile.unit = null;
      state.stats[faction].enemyUnitsDestroyed += 1;
      state.stats[enemyFaction].unitsLost += 1;

      if (!preview.attackerKilled) {
        unit.veterancy = Math.min(2, unit.veterancy + 1);
        if (preview.willCapture) {
          fromTile.unit = null;
          targetTile.unit = unit;
          targetTile.owner = faction;
          state.stats[faction].tilesCaptured += 1;
        }
        addLog(
          state,
          faction,
          `${UNIT_DEFS[unit.type].name} defeated ${UNIT_DEFS[defender.type].name}${
            preview.willCapture ? ' & seized hex' : ''
          }!`,
          'combat',
        );
      }
    } else {
      addLog(
        state,
        faction,
        `${UNIT_DEFS[unit.type].name} struck ${UNIT_DEFS[defender.type].name} (-${preview.defenderDamage} / -${preview.attackerDamage}).`,
        'combat',
      );
    }

    if (preview.attackerKilled) {
      fromTile.unit = null;
      state.stats[faction].unitsLost += 1;
      state.stats[enemyFaction].enemyUnitsDestroyed += 1;
    }
  }

  recomputeSupply(state);
  recomputeVisibility(state);
  checkVictory(state);

  return { ok: true, preview };
}

export function endTurn(state: GameState): void {
  if (state.winner !== null) return;

  // Clear player undo stack at end of turn
  state.undoStack = [];

  const nextFaction: ActiveFaction = state.activeFaction === 1 ? 2 : 1;
  if (nextFaction === 1) {
    state.turn += 1;
  }
  state.activeFaction = nextFaction;

  // Recompute supply before income & attrition
  recomputeSupply(state);

  // Apply supply attrition to unsupplied units of the incoming faction & heal supplied units slightly on capitals
  let starvedUnits = 0;
  for (const tile of state.tiles.values()) {
    const u = tile.unit;
    if (!u || u.owner !== nextFaction) continue;
    u.hasMoved = false;
    u.hasActed = false;

    if (tile.owner === nextFaction && !tile.supplied) {
      u.hp = Math.max(1, u.hp - UNSUPPLIED_ATTRITION);
      starvedUnits++;
    } else if (tile.owner === nextFaction && tile.terrain === 'capital' && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + 2);
    }
  }

  if (starvedUnits > 0) {
    addLog(
      state,
      nextFaction,
      `${starvedUnits} cut-off unit${starvedUnits > 1 ? 's' : ''} suffered -${UNSUPPLIED_ATTRITION} supply attrition!`,
      'supply',
    );
  }

  // Collect income
  const econ = computeEconomy(state, nextFaction);
  const delta = econ.netIncome;
  state.gold[nextFaction] = Math.max(0, state.gold[nextFaction] + delta);
  if (econ.grossIncome > 0) {
    state.stats[nextFaction].goldEarned += econ.grossIncome;
  }

  recomputeVisibility(state);
  checkVictory(state);
}

export function checkVictory(state: GameState): void {
  if (state.winner !== null) return;

  let p1Capitals = 0;
  let p2Capitals = 0;
  let p1Tiles = 0;
  let p2Tiles = 0;

  for (const tile of state.tiles.values()) {
    if (tile.owner === 1) {
      p1Tiles++;
      if (tile.terrain === 'capital') p1Capitals++;
    } else if (tile.owner === 2) {
      p2Tiles++;
      if (tile.terrain === 'capital') p2Capitals++;
    }
  }

  if (p2Capitals === 0 || p2Tiles === 0) {
    state.winner = 1;
    state.victoryReason = 'Captured the Crimson Dominion Fortress Capital!';
    addLog(state, 1, 'VICTORY! Enemy Fortress Capital has fallen!', 'system');
  } else if (p1Capitals === 0 || p1Tiles === 0) {
    state.winner = 2;
    state.victoryReason = 'Your Fortress Capital was captured by the Crimson Dominion.';
    addLog(state, 2, 'DEFEAT! Your Fortress Capital has fallen.', 'system');
  }
}
