import type { BuiltShip } from './types';

/** Models for the classes in data/allianceExpansion.ts, by class id. Merged into the model registry (ships/index.ts). */
export const ALLIANCE_EXPANSION_BUILDERS: Record<string, () => BuiltShip> = {};
