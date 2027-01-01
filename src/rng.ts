export interface SeededRng {
  next(): number;
  int(min: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: T[]): T[];
}

/** FNV-1a 32-bit string hash */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  const normalized = seed.trim().toUpperCase() || 'HEXCONQUEST';
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 deterministic PRNG */
export function createRng(seed: string | number): SeededRng {
  let state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  if (state === 0) state = 0x9e3779b9;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    int(min: number, maxInclusive: number): number {
      return min + Math.floor(next() * (maxInclusive - min + 1));
    },
    pick<T>(items: readonly T[]): T {
      const idx = Math.floor(next() * items.length);
      return items[idx] as T;
    },
    shuffle<T>(items: T[]): T[] {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = items[i] as T;
        items[i] = items[j] as T;
        items[j] = tmp;
      }
      return items;
    },
  };
}

const SEED_WORDS = [
  'IRON', 'VALE', 'CROWN', 'SIEGE', 'CITADEL', 'BASTION',
  'RIDGE', 'APEX', 'VANGUARD', 'CREST', 'FORGE', 'FLANK',
] as const;

export function generateSeedCode(): string {
  const word = SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)] ?? 'IRON';
  const num = 1000 + Math.floor(Math.random() * 9000);
  return `${word}-${num}`;
}
