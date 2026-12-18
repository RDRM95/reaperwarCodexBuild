import type { BuiltShip } from './types';

/** Models for the classes in data/cerberusExpansion.ts, by class id. Merged into the model registry (ships/index.ts). */
export const CERBERUS_EXPANSION_BUILDERS: Record<string, () => BuiltShip> = {};
