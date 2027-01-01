import type {
  ActiveFaction,
  Difficulty,
  MapSize,
  TerrainDefinition,
  TerrainType,
  UnitDefinition,
  UnitType,
} from './types';

export const STARTING_GOLD = 24;
export const BASE_CAPITAL_INCOME = 6;
export const UNSUPPLIED_ATTRITION = 2;
export const UNSUPPLIED_COMBAT_PENALTY = 2;
export const FLANKING_BONUS_PER_ALLY = 1;
export const MAX_FLANKING_BONUS = 3;

export const UNIT_DEFS: Record<UnitType, UnitDefinition> = {
  militia: {
    type: 'militia',
    name: 'Militia',
    shortName: 'MIL',
    cost: 10,
    upkeep: 1,
    maxHp: 10,
    attack: 5,
    defense: 3,
    movement: 1,
    range: 1,
    canCapture: true,
    isStatic: false,
    bastionAura: 0,
    visionRange: 2,
    mergeInto: 'knight',
    description: 'Affordable frontline infantry. Merge 2 Militia into a Knight.',
  },
  knight: {
    type: 'knight',
    name: 'Knight',
    shortName: 'KNT',
    cost: 22,
    upkeep: 3,
    maxHp: 14,
    attack: 9,
    defense: 5,
    movement: 2,
    range: 1,
    canCapture: true,
    isStatic: false,
    bastionAura: 0,
    visionRange: 2,
    description: 'Fast heavy cavalry with 2-hex movement and devastating strikes.',
  },
  shieldwall: {
    type: 'shieldwall',
    name: 'Shield Wall',
    shortName: 'SHD',
    cost: 18,
    upkeep: 2,
    maxHp: 18,
    attack: 5,
    defense: 8,
    movement: 1,
    range: 1,
    canCapture: true,
    isStatic: false,
    bastionAura: 0,
    visionRange: 2,
    description: 'Fortified heavy infantry built to lock down choke points and mines.',
  },
  artillery: {
    type: 'artillery',
    name: 'Artillery',
    shortName: 'ART',
    cost: 26,
    upkeep: 4,
    maxHp: 9,
    attack: 8,
    defense: 2,
    movement: 1,
    range: 2,
    canCapture: false,
    isStatic: false,
    bastionAura: 0,
    visionRange: 2,
    description: '2-hex ranged bombardment with zero counter-attack damage. Fragile in melee.',
  },
  bastion: {
    type: 'bastion',
    name: 'Bastion Tower',
    shortName: 'BST',
    cost: 20,
    upkeep: 2,
    maxHp: 20,
    attack: 6,
    defense: 9,
    movement: 0,
    range: 1,
    canCapture: false,
    isStatic: true,
    bastionAura: 2,
    visionRange: 3,
    description: 'Immobile watchtower. Grants +2 Defense to adjacent allies & wide vision.',
  },
};

export const UNIT_ROSTER_ORDER: readonly UnitType[] = [
  'militia',
  'shieldwall',
  'knight',
  'artillery',
  'bastion',
] as const;

export const TERRAIN_DEFS: Record<TerrainType, TerrainDefinition> = {
  plains: {
    type: 'plains',
    name: 'Plains',
    passable: true,
    moveCost: 1,
    defenseBonus: 0,
    income: 1,
    elevation: 0,
  },
  forest: {
    type: 'forest',
    name: 'Forest',
    passable: true,
    moveCost: 2,
    defenseBonus: 2,
    income: 1,
    elevation: 1,
  },
  mountain: {
    type: 'mountain',
    name: 'Mountain',
    passable: false,
    moveCost: 99,
    defenseBonus: 4,
    income: 0,
    elevation: 3,
  },
  goldmine: {
    type: 'goldmine',
    name: 'Gold Mine',
    passable: true,
    moveCost: 1,
    defenseBonus: 1,
    income: 5,
    elevation: 1,
  },
  capital: {
    type: 'capital',
    name: 'Fortress Capital',
    passable: true,
    moveCost: 1,
    defenseBonus: 3,
    income: BASE_CAPITAL_INCOME,
    elevation: 2,
  },
  water: {
    type: 'water',
    name: 'Deep Water',
    passable: false,
    moveCost: 99,
    defenseBonus: 0,
    income: 0,
    elevation: -2,
  },
};

export const MAP_SIZE_PRESETS: Record<
  MapSize,
  { radius: number; label: string; mines: number; targetMountains: number; targetForests: number }
> = {
  skirmish: {
    radius: 4,
    label: 'Skirmish (Small)',
    mines: 4,
    targetMountains: 6,
    targetForests: 10,
  },
  standard: {
    radius: 5,
    label: 'Standard (Medium)',
    mines: 6,
    targetMountains: 10,
    targetForests: 18,
  },
  continental: {
    radius: 6,
    label: 'Continental (Large)',
    mines: 9,
    targetMountains: 16,
    targetForests: 28,
  },
};

export const DIFFICULTY_CONFIG: Record<
  Difficulty,
  {
    label: string;
    startingGoldBonus: number;
    noise: number;
    flankWeight: number;
    capitalDefenseWeight: number;
    upgradeAwareness: number;
  }
> = {
  easy: {
    label: 'Easy',
    startingGoldBonus: -4,
    noise: 8,
    flankWeight: 0.4,
    capitalDefenseWeight: 0.6,
    upgradeAwareness: 0.3,
  },
  tactical: {
    label: 'Tactical',
    startingGoldBonus: 0,
    noise: 2,
    flankWeight: 1.0,
    capitalDefenseWeight: 1.15,
    upgradeAwareness: 0.8,
  },
  commander: {
    label: 'Commander',
    startingGoldBonus: 6,
    noise: 0,
    flankWeight: 1.5,
    capitalDefenseWeight: 1.6,
    upgradeAwareness: 1.2,
  },
};

export const FACTION_META: Record<
  ActiveFaction,
  {
    name: string;
    primary: string;
    fill: string;
    border: string;
    glow: string;
    badgeBg: string;
  }
> = {
  1: {
    name: 'Azure Vanguard',
    primary: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.24)',
    border: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.55)',
    badgeBg: '#0c4a6e',
  },
  2: {
    name: 'Crimson Dominion',
    primary: '#fb7185',
    fill: 'rgba(251, 113, 133, 0.24)',
    border: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.55)',
    badgeBg: '#881337',
  },
};
