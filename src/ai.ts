import { DIFFICULTY_CONFIG, TERRAIN_DEFS, UNIT_DEFS } from './constants';
import { calculateCombatPreview, getValidTargets } from './combat';
import { canRecruitAt, executeUnitAction, recruitUnit } from './engine';
import { hexDistance, hexKey, hexNeighbors } from './hex';
import { createRng } from './rng';
import { computeEconomy, simulateSupplyCutCount } from './supply';
import type { AIPlannedAction, GameState, HexKey, HexTile, UnitType } from './types';

function findCapital(state: GameState, faction: 1 | 2): HexTile | null {
  for (const tile of state.tiles.values()) {
    if (tile.owner === faction && tile.terrain === 'capital') return tile;
  }
  return null;
}

function getNearestEnemyDistance(state: GameState, tile: HexTile): number {
  let best = 99;
  for (const other of state.tiles.values()) {
    if (other.unit && other.unit.owner === 1) {
      const d = hexDistance(tile, other);
      if (d < best) best = d;
    }
  }
  return best;
}

function getNearestUnownedMineDistance(state: GameState, tile: HexTile): number {
  let best = 99;
  for (const other of state.tiles.values()) {
    if (other.terrain === 'goldmine' && other.owner !== 2) {
      const d = hexDistance(tile, other);
      if (d < best) best = d;
    }
  }
  return best;
}

function countEnemiesNear(state: GameState, center: HexTile, radius: number): number {
  let count = 0;
  for (const tile of state.tiles.values()) {
    if (tile.unit && tile.unit.owner === 1 && hexDistance(center, tile) <= radius) {
      count++;
    }
  }
  return count;
}

/**
 * Computes a tactical threat gradient across the map indicating how much
 * immediate player attack power can strike each hex next turn.
 */
export function computeThreatMap(state: GameState): Map<HexKey, number> {
  const threat = new Map<HexKey, number>();
  const playerUnits: HexTile[] = [];
  for (const t of state.tiles.values()) {
    if (t.unit && t.unit.owner === 1) playerUnits.push(t);
  }

  for (const tile of state.tiles.values()) {
    if (!TERRAIN_DEFS[tile.terrain].passable) continue;
    let total = 0;
    for (const puTile of playerUnits) {
      const pu = puTile.unit!;
      const def = UNIT_DEFS[pu.type];
      const reach = Math.max(def.range, def.movement + (def.range === 1 ? 1 : 0));
      const d = hexDistance(tile, puTile);
      if (d <= reach) {
        const proximityFactor = d <= 1 ? 1.0 : d === 2 ? 0.65 : 0.35;
        total += def.attack * (pu.hp / pu.maxHp) * proximityFactor;
      }
    }
    if (total > 0) threat.set(tile.key, total);
  }
  return threat;
}

/**
 * Evaluates and plans the single highest-value next action for the AI (Faction 2).
 * Balances Capital defense, Gold Mine expansion, flanking supply cuts,
 * focus-fire combat trades, and smart unit upgrades.
 */
export function chooseNextAIAction(state: GameState): AIPlannedAction | null {
  if (state.winner !== null || state.activeFaction !== 2) return null;

  const diff = DIFFICULTY_CONFIG[state.config.difficulty];
  const rng = createRng(`${state.config.seed}-ai-${state.turn}-${state.nextLogId}`);
  const jitter = (): number => (diff.noise > 0 ? (rng.next() - 0.5) * diff.noise : 0);

  const aiCapital = findCapital(state, 2);
  const playerCapital = findCapital(state, 1);
  const capitalThreat = aiCapital ? countEnemiesNear(state, aiCapital, 2) : 0;
  const capitalUrgent = aiCapital ? countEnemiesNear(state, aiCapital, 1) > 0 : false;
  const threatMap = computeThreatMap(state);

  const candidates: AIPlannedAction[] = [];

  // 1. Evaluate all possible unit actions
  for (const tile of state.tiles.values()) {
    if (!tile.unit || tile.unit.owner !== 2 || tile.unit.hasActed) continue;
    const unit = tile.unit;
    const uDef = UNIT_DEFS[unit.type];
    const valid = getValidTargets(state, tile.key);

    const allTargets = new Set<HexKey>([
      ...valid.attackKeys,
      ...valid.bombardKeys,
      ...valid.captureKeys,
      ...valid.mergeKeys,
      ...valid.moveKeys,
    ]);

    for (const targetKey of allTargets) {
      const targetTile = state.tiles.get(targetKey);
      if (!targetTile) continue;
      const preview = calculateCombatPreview(state, tile.key, targetKey);
      if (!preview) continue;

      let score = 0;
      let reason = preview.summary;
      const targetThreat = threatMap.get(targetKey) ?? 0;

      if (preview.actionType === 'attack' || preview.actionType === 'bombard') {
        const enemy = targetTile.unit!;
        const enemyDef = UNIT_DEFS[enemy.type];

        // Core combat exchange valuation
        score += preview.defenderDamage * 4.8;
        if (preview.defenderKilled) {
          score += 36 + enemyDef.cost * 1.05;
        } else if (enemy.hp < enemy.maxHp) {
          // Focus fire on wounded enemy units
          score += 9 * diff.flankWeight;
        }

        // Extra reward for hunting isolated / unsupplied player pockets
        if (targetTile.owner === 1 && !targetTile.supplied) {
          score += 12 * diff.flankWeight;
          reason = 'Eliminate isolated enemy pocket';
        }

        if (preview.willCapture) {
          score += 14;
          if (targetTile.terrain === 'capital') score += 600;
          if (targetTile.terrain === 'goldmine') score += 40;
          if (preview.supplyCutCount > 0) {
            score += preview.supplyCutCount * 22 * diff.flankWeight;
            reason = `Break enemy line & sever ${preview.supplyCutCount} hexes`;
          }
        }

        // Counter-attack risk penalty
        score -= preview.attackerDamage * 2.9;
        if (preview.attackerKilled) {
          score -= 32 + uDef.cost * 0.9;
        }

        // Capital defense urgency
        if (aiCapital && hexDistance(targetTile, aiCapital) <= 2) {
          score += (capitalUrgent ? 42 : 26) * diff.capitalDefenseWeight;
          reason = 'Defend Fortress Capital';
        }

        // Safe artillery bombardment bonus
        if (preview.actionType === 'bombard') {
          score += 16;
          if (enemy.type === 'shieldwall' || enemy.type === 'bastion') {
            score += 10; // Artillery counters fortified targets
          }
        }
      } else if (preview.actionType === 'capture') {
        score += 17;
        if (targetTile.terrain === 'capital') score += 700;
        if (targetTile.terrain === 'goldmine') score += 48;
        if (targetTile.terrain === 'forest') score += 8;

        if (targetTile.owner === 1) {
          score += 14;
          const cutTiles = simulateSupplyCutCount(state, targetKey, 1);
          if (cutTiles > 0) {
            score += cutTiles * 22 * diff.flankWeight;
            reason = `Flank & sever ${cutTiles} enemy hexes`;
          }
        }

        // Move closer to unowned mines or enemy capital
        const curMineDist = getNearestUnownedMineDistance(state, tile);
        const nextMineDist = getNearestUnownedMineDistance(state, targetTile);
        if (nextMineDist < curMineDist) {
          score += 9;
        }

        if (playerCapital) {
          const curDist = hexDistance(tile, playerCapital);
          const nextDist = hexDistance(targetTile, playerCapital);
          score += (curDist - nextDist) * 5;
        }

        // Slight caution if walking a low-HP unit into extreme threat
        if (unit.hp <= 4 && targetThreat > 12) {
          score -= 10;
        }
      } else if (preview.actionType === 'merge') {
        const nearEnemies = countEnemiesNear(state, targetTile, 3);
        score += (nearEnemies > 0 ? 24 : 12) * diff.upgradeAwareness;
        if (
          unit.hp < unit.maxHp * 0.7 ||
          (targetTile.unit && targetTile.unit.hp < targetTile.unit.maxHp * 0.7)
        ) {
          score += 18 * diff.upgradeAwareness;
        }
        reason = 'Upgrade Militia pair into Knight';
      } else if (preview.actionType === 'move') {
        // Emergency: step onto empty threatened Capital to guard it!
        if (aiCapital && targetKey === aiCapital.key && capitalThreat > 0 && !aiCapital.unit) {
          score += 48 * diff.capitalDefenseWeight;
          reason = 'Garrison threatened Capital';
        }

        const curEnemyDist = getNearestEnemyDistance(state, tile);
        const nextEnemyDist = getNearestEnemyDistance(state, targetTile);
        if (unit.type === 'artillery') {
          // Artillery prefers staying at range 2 (not adjacent to melee enemies!)
          if (nextEnemyDist === 2) score += 16;
          else if (nextEnemyDist <= 1) score -= 28;
          else if (nextEnemyDist < curEnemyDist) score += 7;
        } else {
          score += (curEnemyDist - nextEnemyDist) * 7.5;
        }

        // Rush toward nearest unowned Gold Mine
        const curMineDist = getNearestUnownedMineDistance(state, tile);
        const nextMineDist = getNearestUnownedMineDistance(state, targetTile);
        if (nextMineDist < curMineDist && unit.type !== 'artillery') {
          score += 11;
          reason = 'Advance toward Gold Mine';
        }

        if (aiCapital && capitalThreat > 0) {
          const curCapDist = hexDistance(tile, aiCapital);
          const nextCapDist = hexDistance(targetTile, aiCapital);
          if (nextCapDist < curCapDist && curCapDist <= 4) {
            score += 22 * diff.capitalDefenseWeight;
            reason = 'Reinforce Capital perimeter';
          }
        }

        if (playerCapital) {
          const curDist = hexDistance(tile, playerCapital);
          const nextDist = hexDistance(targetTile, playerCapital);
          score += (curDist - nextDist) * 4;
        }

        // Escape unsupplied hexes or take defensive cover
        if (!tile.supplied && targetTile.supplied) score += 14;
        if (targetTile.terrain === 'forest') score += 4;
        if (unit.type === 'artillery' && targetThreat > 8) score -= 16;
      }

      score += jitter();
      if (score > 4) {
        candidates.push({
          kind: 'unitAction',
          hexKey: tile.key,
          targetKey,
          score,
          reason,
        });
      }
    }
  }

  // 2. Evaluate recruitment options
  const econ = computeEconomy(state, 2);
  const gold = state.gold[2];
  const allowEmergencyRecruit = capitalThreat > 0;

  if (gold >= UNIT_DEFS.militia.cost && (econ.netIncome > 0 || allowEmergencyRecruit)) {
    const spawnTiles: HexTile[] = [];
    for (const tile of state.tiles.values()) {
      if (tile.owner === 2 && tile.supplied && !tile.unit && TERRAIN_DEFS[tile.terrain].passable) {
        spawnTiles.push(tile);
      }
    }

    const desiredTypes: UnitType[] = [];
    if (capitalThreat > 0) {
      if (gold >= UNIT_DEFS.shieldwall.cost) desiredTypes.push('shieldwall');
      if (gold >= UNIT_DEFS.bastion.cost) desiredTypes.push('bastion');
      if (gold >= UNIT_DEFS.knight.cost) desiredTypes.push('knight');
    } else {
      if (gold >= UNIT_DEFS.knight.cost) desiredTypes.push('knight');
      if (gold >= UNIT_DEFS.artillery.cost && econ.unitCount >= 2) desiredTypes.push('artillery');
      if (gold >= UNIT_DEFS.shieldwall.cost) desiredTypes.push('shieldwall');
      if (gold >= UNIT_DEFS.bastion.cost && econ.minesHeld >= 1) desiredTypes.push('bastion');
    }
    desiredTypes.push('militia');

    for (const spawnTile of spawnTiles) {
      const distToEnemy = getNearestEnemyDistance(state, spawnTile);
      const distToPlayerCap = playerCapital ? hexDistance(spawnTile, playerCapital) : 5;
      const distToAiCap = aiCapital ? hexDistance(spawnTile, aiCapital) : 5;
      const distToMine = getNearestUnownedMineDistance(state, spawnTile);
      const tileThreat = threatMap.get(spawnTile.key) ?? 0;

      const bordersFront = hexNeighbors(spawnTile).some((n) => {
        const nt = state.tiles.get(hexKey(n.q, n.r));
        return nt && TERRAIN_DEFS[nt.terrain].passable && nt.owner !== 2;
      });

      for (const uType of desiredTypes) {
        const check = canRecruitAt(state, spawnTile.key, uType, 2);
        if (!check.ok) continue;

        let score = 12;
        if (bordersFront) score += 10;
        if (distToMine <= 2) score += 8;
        score += Math.max(0, 6 - distToPlayerCap) * 2;

        // Strong priority to garrison an empty threatened Capital immediately!
        if (aiCapital && spawnTile.key === aiCapital.key && capitalThreat > 0) {
          score += 38 * diff.capitalDefenseWeight;
        }

        if (uType === 'bastion') {
          if (capitalThreat > 0 && distToAiCap <= 2) {
            score += 28 * diff.capitalDefenseWeight;
          } else if (spawnTile.terrain === 'goldmine' && distToEnemy <= 3) {
            score += 22;
          } else {
            score -= 14;
          }
        } else if (uType === 'shieldwall') {
          if (capitalThreat > 0 && distToAiCap <= 2) {
            score += 34 * diff.capitalDefenseWeight;
          } else if (spawnTile.terrain === 'goldmine' || spawnTile.terrain === 'forest') {
            score += 15;
          }
        } else if (uType === 'knight') {
          score += 18 * diff.upgradeAwareness;
          if (distToEnemy <= 3 || distToMine <= 2) score += 10;
        } else if (uType === 'artillery') {
          if (distToEnemy >= 2 && distToEnemy <= 3 && tileThreat < 10) {
            score += 20 * diff.upgradeAwareness;
          } else {
            score -= 14;
          }
        } else if (uType === 'militia') {
          if (econ.unitCount < 3) score += 16;
          if (bordersFront && distToMine <= 2) score += 8;
        }

        const nextNet = econ.netIncome - UNIT_DEFS[uType].upkeep;
        if (nextNet < 0 && !allowEmergencyRecruit) {
          score -= 26;
        }

        score += jitter();
        if (score > 14) {
          candidates.push({
            kind: 'recruit',
            hexKey: spawnTile.key,
            unitType: uType,
            score,
            reason: `Recruit ${UNIT_DEFS[uType].name}`,
          });
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] ?? null;
}

/** Execute a single AI action directly on state */
export function applyAIAction(state: GameState, action: AIPlannedAction): boolean {
  if (action.kind === 'recruit' && action.unitType) {
    return recruitUnit(state, action.hexKey, action.unitType, false).ok;
  }
  if (action.kind === 'unitAction' && action.targetKey) {
    return executeUnitAction(state, action.hexKey, action.targetKey, false).ok;
  }
  return false;
}

/** Runs an entire AI turn synchronously (useful for tests & fast simulation) */
export function runFullAITurn(state: GameState, maxSteps = 24): AIPlannedAction[] {
  const executed: AIPlannedAction[] = [];
  for (let i = 0; i < maxSteps; i++) {
    if (state.winner !== null || state.activeFaction !== 2) break;
    const action = chooseNextAIAction(state);
    if (!action) break;
    const ok = applyAIAction(state, action);
    if (!ok) break;
    executed.push(action);
  }
  return executed;
}
