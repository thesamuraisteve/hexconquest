import {
  FLANKING_BONUS_PER_ALLY,
  MAX_FLANKING_BONUS,
  TERRAIN_DEFS,
  UNIT_DEFS,
  UNSUPPLIED_COMBAT_PENALTY,
} from './constants';
import { hexDistance, hexKey, hexNeighbors, hexRange } from './hex';
import { simulateSupplyCutCount } from './supply';
import type {
  ActiveFaction,
  CombatModifier,
  CombatPreview,
  GameState,
  HexKey,
  HexTile,
  Unit,
} from './types';

export interface ValidTargets {
  moveKeys: Set<HexKey>;
  captureKeys: Set<HexKey>;
  attackKeys: Set<HexKey>;
  bombardKeys: Set<HexKey>;
  mergeKeys: Set<HexKey>;
}

/** Can unit A merge onto unit B? (Militia + Militia -> Knight) */
export function canMergeUnits(a: Unit, b: Unit): boolean {
  if (a.owner !== b.owner) return false;
  if (a.id === b.id) return false;
  const defA = UNIT_DEFS[a.type];
  return Boolean(defA.mergeInto && a.type === b.type);
}

/**
 * Computes all valid movement, capture, merge, melee attack, and ranged bombardment targets
 * for the unit standing on `fromKey`.
 */
export function getValidTargets(state: GameState, fromKey: HexKey): ValidTargets {
  const result: ValidTargets = {
    moveKeys: new Set(),
    captureKeys: new Set(),
    attackKeys: new Set(),
    bombardKeys: new Set(),
    mergeKeys: new Set(),
  };

  const origin = state.tiles.get(fromKey);
  if (!origin || !origin.unit) return result;
  const unit = origin.unit;
  if (unit.owner !== state.activeFaction || unit.hasActed) return result;

  const def = UNIT_DEFS[unit.type];

  // 1. Movement / Capture / Merge via Dijkstra respecting terrain moveCost
  if (def.movement > 0 && !unit.hasMoved) {
    const bestCost = new Map<HexKey, number>([[fromKey, 0]]);
    const queue: Array<{ tile: HexTile; cost: number }> = [{ tile: origin, cost: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const current = queue.shift()!;
      if (current.cost > (bestCost.get(current.tile.key) ?? Infinity)) continue;

      for (const nCoord of hexNeighbors(current.tile)) {
        const nKey = hexKey(nCoord.q, nCoord.r);
        const nTile = state.tiles.get(nKey);
        if (!nTile) continue;
        const terrainDef = TERRAIN_DEFS[nTile.terrain];
        if (!terrainDef.passable) continue;

        // Entering forest or enemy territory costs full remaining step if >= moveCost
        const stepCost = Math.min(def.movement, terrainDef.moveCost);
        const nextCost = current.cost + stepCost;
        if (nextCost > def.movement) continue;

        // Enemy unit blocks movement into hex (handled as melee attack)
        if (nTile.unit && nTile.unit.owner !== unit.owner) {
          if (def.range === 1) {
            result.attackKeys.add(nKey);
          }
          continue;
        }

        // Friendly unit: can merge if compatible, cannot stop on occupied tile otherwise
        if (nTile.unit && nTile.unit.owner === unit.owner) {
          if (canMergeUnits(unit, nTile.unit)) {
            result.mergeKeys.add(nKey);
          }
          continue;
        }

        // Unoccupied passable tile
        if (nTile.owner !== unit.owner) {
          if (def.canCapture) {
            result.captureKeys.add(nKey);
          }
          // Capturing enemy/neutral hex stops further movement through it
          continue;
        }

        result.moveKeys.add(nKey);
        if (nextCost < (bestCost.get(nKey) ?? Infinity)) {
          bestCost.set(nKey, nextCost);
          queue.push({ tile: nTile, cost: nextCost });
        }
      }
    }
  }

  // 2. Adjacent melee attacks (for units that haven't acted, even if immobile like Bastion)
  if (def.range === 1) {
    for (const nCoord of hexNeighbors(origin)) {
      const nKey = hexKey(nCoord.q, nCoord.r);
      const nTile = state.tiles.get(nKey);
      if (nTile?.unit && nTile.unit.owner !== unit.owner) {
        result.attackKeys.add(nKey);
      }
    }
  }

  // 3. Ranged bombardment (e.g. Artillery range 2)
  if (def.range > 1) {
    for (const coord of hexRange(origin, def.range)) {
      const dist = hexDistance(origin, coord);
      if (dist < 1 || dist > def.range) continue;
      const tKey = hexKey(coord.q, coord.r);
      const tTile = state.tiles.get(tKey);
      if (tTile?.unit && tTile.unit.owner !== unit.owner) {
        result.bombardKeys.add(tKey);
      }
    }
  }

  return result;
}

function getAdjacentBastionAura(state: GameState, tile: HexTile, faction: ActiveFaction): number {
  let aura = 0;
  for (const nCoord of hexNeighbors(tile)) {
    const nt = state.tiles.get(hexKey(nCoord.q, nCoord.r));
    if (nt?.unit && nt.unit.owner === faction) {
      aura = Math.max(aura, UNIT_DEFS[nt.unit.type].bastionAura);
    }
  }
  return aura;
}

function countAdjacentFriendlySupport(
  state: GameState,
  target: HexTile,
  attackerFaction: ActiveFaction,
  excludeKey: HexKey,
): number {
  let count = 0;
  for (const nCoord of hexNeighbors(target)) {
    const nk = hexKey(nCoord.q, nCoord.r);
    if (nk === excludeKey) continue;
    const nt = state.tiles.get(nk);
    if (nt?.unit && nt.unit.owner === attackerFaction) {
      count++;
    }
  }
  return count;
}

/**
 * Deterministic tactical combat & action preview shown on hover BEFORE clicking!
 */
export function calculateCombatPreview(
  state: GameState,
  attackerKey: HexKey,
  targetKey: HexKey,
): CombatPreview | null {
  const attackerTile = state.tiles.get(attackerKey);
  const targetTile = state.tiles.get(targetKey);
  if (!attackerTile?.unit || !targetTile) return null;

  const attacker = attackerTile.unit;
  const attDef = UNIT_DEFS[attacker.type];
  const dist = hexDistance(attackerTile, targetTile);

  // Merge preview
  if (targetTile.unit && targetTile.unit.owner === attacker.owner) {
    if (!canMergeUnits(attacker, targetTile.unit) || !attDef.mergeInto) return null;
    const upgraded = UNIT_DEFS[attDef.mergeInto];
    return {
      actionType: 'merge',
      attackerKey,
      targetKey,
      attackerDamage: 0,
      defenderDamage: 0,
      attackerRemainingHp: upgraded.maxHp,
      defenderRemainingHp: upgraded.maxHp,
      attackerKilled: false,
      defenderKilled: false,
      willCapture: false,
      supplyCutCount: 0,
      outcomeTag: 'UPGRADE',
      mergedType: attDef.mergeInto,
      modifiers: [],
      summary: `Merge into ${upgraded.name} (${upgraded.maxHp} HP, ${upgraded.attack} ATK)`,
    };
  }

  // Empty tile move / capture
  if (!targetTile.unit) {
    const isCapture = targetTile.owner !== attacker.owner;
    const enemyFaction: ActiveFaction = attacker.owner === 1 ? 2 : 1;
    const supplyCutCount =
      isCapture && targetTile.owner === enemyFaction
        ? simulateSupplyCutCount(state, targetKey, enemyFaction)
        : 0;
    return {
      actionType: isCapture ? 'capture' : 'move',
      attackerKey,
      targetKey,
      attackerDamage: 0,
      defenderDamage: 0,
      attackerRemainingHp: attacker.hp,
      defenderRemainingHp: 0,
      attackerKilled: false,
      defenderKilled: false,
      willCapture: isCapture,
      supplyCutCount,
      outcomeTag: isCapture ? 'CAPTURE' : 'MOVE',
      modifiers: [],
      summary: isCapture
        ? supplyCutCount > 0
          ? `Capture ${TERRAIN_DEFS[targetTile.terrain].name} & sever ${supplyCutCount} hexes!`
          : `Capture ${TERRAIN_DEFS[targetTile.terrain].name}`
        : `Move to ${TERRAIN_DEFS[targetTile.terrain].name}`,
    };
  }

  // Combat against enemy unit
  const defender = targetTile.unit;
  const defDef = UNIT_DEFS[defender.type];
  const isBombard = attDef.range > 1 && dist <= attDef.range;
  const modifiers: CombatModifier[] = [];

  // Effective Attack
  let attackPower = attDef.attack;
  if (attacker.veterancy > 0) {
    attackPower += attacker.veterancy;
    modifiers.push({ label: 'Veteran', value: attacker.veterancy, side: 'attacker' });
  }

  // Flanking bonus for extra friendly units adjacent to target
  const flankAllies = countAdjacentFriendlySupport(state, targetTile, attacker.owner, attackerKey);
  if (flankAllies > 0) {
    const flankBonus = Math.min(MAX_FLANKING_BONUS, flankAllies * FLANKING_BONUS_PER_ALLY);
    attackPower += flankBonus;
    modifiers.push({ label: `Flanking (×${flankAllies})`, value: flankBonus, side: 'attacker' });
  }

  // Unsupplied attacker penalty
  if (attackerTile.owner === attacker.owner && !attackerTile.supplied) {
    attackPower = Math.max(1, attackPower - UNSUPPLIED_COMBAT_PENALTY);
    modifiers.push({ label: 'Unsupplied', value: -UNSUPPLIED_COMBAT_PENALTY, side: 'attacker' });
  }

  // Effective Defense
  let defensePower = defDef.defense;
  const terrainBonus = TERRAIN_DEFS[targetTile.terrain].defenseBonus;
  if (terrainBonus > 0) {
    defensePower += terrainBonus;
    modifiers.push({
      label: TERRAIN_DEFS[targetTile.terrain].name,
      value: terrainBonus,
      side: 'defender',
    });
  }

  const bastionAura = getAdjacentBastionAura(state, targetTile, defender.owner);
  if (bastionAura > 0 && defender.type !== 'bastion') {
    defensePower += bastionAura;
    modifiers.push({ label: 'Bastion Aura', value: bastionAura, side: 'defender' });
  }

  if (defender.veterancy > 0) {
    defensePower += defender.veterancy;
    modifiers.push({ label: 'Veteran', value: defender.veterancy, side: 'defender' });
  }

  if (targetTile.owner === defender.owner && !targetTile.supplied) {
    defensePower = Math.max(0, defensePower - UNSUPPLIED_COMBAT_PENALTY);
    modifiers.push({ label: 'Unsupplied', value: -UNSUPPLIED_COMBAT_PENALTY, side: 'defender' });
  }

  // HP scaling factor (wounded units hit slightly softer, minimum 55% strength)
  const attackerHpScale = 0.55 + 0.45 * (attacker.hp / attacker.maxHp);
  const rawAttackDmg = attackPower * attackerHpScale * 1.45 - defensePower * 0.45;
  const defenderDamage = Math.max(2, Math.round(rawAttackDmg));
  const defenderRemainingHp = Math.max(0, defender.hp - defenderDamage);
  const defenderKilled = defenderRemainingHp === 0;

  // Counter-attack only if melee AND defender survives
  let attackerDamage = 0;
  if (!isBombard && !defenderKilled && dist <= defDef.range) {
    const defenderHpScale = 0.5 + 0.5 * (defenderRemainingHp / defender.maxHp);
    const attTerrainDef = TERRAIN_DEFS[attackerTile.terrain].defenseBonus;
    const attBastionAura = getAdjacentBastionAura(state, attackerTile, attacker.owner);
    const counterRaw =
      (defDef.attack + Math.floor(defensePower * 0.25)) * defenderHpScale * 1.05 -
      (attDef.defense + attTerrainDef + attBastionAura) * 0.45;
    attackerDamage = Math.max(1, Math.round(counterRaw));
  }

  const attackerRemainingHp = Math.max(0, attacker.hp - attackerDamage);
  const attackerKilled = attackerRemainingHp === 0;
  const willCapture = !isBombard && defenderKilled && !attackerKilled && attDef.canCapture;
  const enemyFaction: ActiveFaction = attacker.owner === 1 ? 2 : 1;
  const supplyCutCount =
    willCapture && targetTile.owner === enemyFaction
      ? simulateSupplyCutCount(state, targetKey, enemyFaction)
      : 0;

  let outcomeTag: CombatPreview['outcomeTag'] = 'EVEN';
  if (defenderKilled && !attackerKilled) {
    outcomeTag = 'LETHAL';
  } else if (isBombard) {
    outcomeTag = 'SAFE';
  } else if (attackerKilled) {
    outcomeTag = 'DANGER';
  } else if (defenderDamage > attackerDamage + 1) {
    outcomeTag = 'FAVORABLE';
  } else if (attackerDamage > defenderDamage + 1) {
    outcomeTag = 'DANGER';
  }

  let summary = '';
  if (isBombard) {
    summary = defenderKilled
      ? `Bombardment destroys ${defDef.name}!`
      : `Bombard ${defDef.name} for -${defenderDamage} HP (safe)`;
  } else if (willCapture) {
    summary =
      supplyCutCount > 0
        ? `Destroy ${defDef.name} & sever ${supplyCutCount} hexes!`
        : `Destroy ${defDef.name} & capture hex!`;
  } else if (defenderKilled) {
    summary = `Destroy ${defDef.name} (-${defenderDamage} HP)`;
  } else if (attackerKilled) {
    summary = `DANGER: Lethal counter-attack (-${attackerDamage} HP)`;
  } else {
    summary = `Trade: Deal ${defenderDamage} / Take ${attackerDamage}`;
  }

  return {
    actionType: isBombard ? 'bombard' : 'attack',
    attackerKey,
    targetKey,
    attackerDamage,
    defenderDamage,
    attackerRemainingHp,
    defenderRemainingHp,
    attackerKilled,
    defenderKilled,
    willCapture,
    supplyCutCount,
    outcomeTag,
    modifiers,
    summary,
  };
}
