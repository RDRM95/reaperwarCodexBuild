import type { BuiltShip } from './types';

/** Models for the classes in data/haloUnsc.ts, by class id. Merged into the model registry (ships/index.ts). */
export const UNSC_EXPANSION_BUILDERS: Record<string, () => BuiltShip> = {};
