import type { BuiltShip } from './types';

/** Models for the classes in data/haloCovenant.ts, by class id. Merged into the model registry (ships/index.ts). */
export const COVENANT_EXPANSION_BUILDERS: Record<string, () => BuiltShip> = {};
