import { DIFFICULTY_CONFIG, MAP_SIZE_PRESETS } from './constants';
import { generateSeedCode } from './rng';
import type { Difficulty, GameConfig, MapSize } from './types';

/** Sanitizes a user-provided map seed into a clean shareable token */
export function sanitizeSeed(raw: string | null | undefined): string {
  if (!raw) return generateSeedCode();
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned.length > 0 ? cleaned : generateSeedCode();
}

/** Parses URL query parameters into a valid GameConfig */
export function parseConfigFromSearch(search: string): GameConfig {
  const params = new URLSearchParams(search);
  const seedParam = params.get('seed');
  const sizeParam = params.get('size') as MapSize | null;
  const diffParam = params.get('diff') as Difficulty | null;
  const fogParam = params.get('fog');

  const mapSize: MapSize =
    sizeParam && sizeParam in MAP_SIZE_PRESETS ? sizeParam : 'standard';
  const difficulty: Difficulty =
    diffParam && diffParam in DIFFICULTY_CONFIG ? diffParam : 'tactical';

  return {
    seed: sanitizeSeed(seedParam),
    mapSize,
    difficulty,
    fogOfWar: fogParam === '1' || fogParam === 'true',
  };
}

/** Serializes a GameConfig into a clean query string for sharing */
export function serializeConfigToSearch(config: GameConfig): string {
  const params = new URLSearchParams();
  params.set('seed', sanitizeSeed(config.seed));
  params.set('size', config.mapSize);
  params.set('diff', config.difficulty);
  if (config.fogOfWar) {
    params.set('fog', '1');
  }
  return `?${params.toString()}`;
}
