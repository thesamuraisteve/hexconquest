export interface AxialCoord {
  q: number;
  r: number;
}

export type HexKey = string;

export type TerrainType =
  | 'plains'
  | 'forest'
  | 'mountain'
  | 'goldmine'
  | 'capital'
  | 'water';

/** 0 = Neutral, 1 = Player (Azure Vanguard), 2 = AI (Crimson Dominion) */
export type FactionId = 0 | 1 | 2;
export type ActiveFaction = 1 | 2;

export type UnitType =
  | 'militia'
  | 'knight'
  | 'artillery'
  | 'shieldwall'
  | 'bastion';

export type Difficulty = 'easy' | 'tactical' | 'commander';
export type MapSize = 'skirmish' | 'standard' | 'continental';

export interface UnitDefinition {
  type: UnitType;
  name: string;
  shortName: string;
  cost: number;
  upkeep: number;
  maxHp: number;
  attack: number;
  defense: number;
  movement: number;
  range: number;
  canCapture: boolean;
  isStatic: boolean;
  bastionAura: number;
  visionRange: number;
  description: string;
  mergeInto?: UnitType;
}

export interface TerrainDefinition {
  type: TerrainType;
  name: string;
  passable: boolean;
  moveCost: number;
  defenseBonus: number;
  income: number;
  elevation: number;
}

export interface Unit {
  id: string;
  type: UnitType;
  owner: ActiveFaction;
  hp: number;
  maxHp: number;
  hasMoved: boolean;
  hasActed: boolean;
  veterancy: number;
}

export interface HexTile {
  key: HexKey;
  q: number;
  r: number;
  terrain: TerrainType;
  owner: FactionId;
  supplied: boolean;
  unit: Unit | null;
}

export interface EconomySummary {
  grossIncome: number;
  tileIncome: number;
  mineIncome: number;
  capitalIncome: number;
  upkeep: number;
  netIncome: number;
  ownedTiles: number;
  suppliedTiles: number;
  unsuppliedTiles: number;
  minesHeld: number;
  unitCount: number;
}

export interface CombatModifier {
  label: string;
  value: number;
  side: 'attacker' | 'defender';
}

export interface CombatPreview {
  actionType: 'move' | 'capture' | 'attack' | 'bombard' | 'merge';
  attackerKey: HexKey;
  targetKey: HexKey;
  attackerDamage: number;
  defenderDamage: number;
  attackerRemainingHp: number;
  defenderRemainingHp: number;
  attackerKilled: boolean;
  defenderKilled: boolean;
  willCapture: boolean;
  supplyCutCount: number;
  outcomeTag: 'LETHAL' | 'SAFE' | 'FAVORABLE' | 'EVEN' | 'DANGER' | 'CAPTURE' | 'UPGRADE' | 'MOVE';
  mergedType?: UnitType;
  modifiers: CombatModifier[];
  summary: string;
}

export interface TurnLogEntry {
  id: number;
  turn: number;
  faction: ActiveFaction;
  text: string;
  kind: 'capture' | 'combat' | 'recruit' | 'supply' | 'system' | 'merge';
}

export interface FactionStats {
  tilesCaptured: number;
  unitsRecruited: number;
  unitsLost: number;
  enemyUnitsDestroyed: number;
  goldEarned: number;
  goldSpent: number;
  mergesPerformed: number;
}

export interface GameConfig {
  seed: string;
  mapSize: MapSize;
  difficulty: Difficulty;
  fogOfWar: boolean;
}

export interface GameSnapshot {
  tiles: Array<[HexKey, HexTile]>;
  gold: Record<ActiveFaction, number>;
  stats: Record<ActiveFaction, FactionStats>;
  exploredByPlayer: HexKey[];
  nextUnitId: number;
  logLength: number;
}

export interface GameState {
  config: GameConfig;
  radius: number;
  turn: number;
  activeFaction: ActiveFaction;
  winner: ActiveFaction | null;
  victoryReason: string | null;
  tiles: Map<HexKey, HexTile>;
  gold: Record<ActiveFaction, number>;
  stats: Record<ActiveFaction, FactionStats>;
  visibleToPlayer: Set<HexKey>;
  exploredByPlayer: Set<HexKey>;
  log: TurnLogEntry[];
  nextUnitId: number;
  nextLogId: number;
  undoStack: GameSnapshot[];
}

export interface AIPlannedAction {
  kind: 'recruit' | 'unitAction';
  hexKey: HexKey;
  unitType?: UnitType;
  targetKey?: HexKey;
  score: number;
  reason: string;
}
