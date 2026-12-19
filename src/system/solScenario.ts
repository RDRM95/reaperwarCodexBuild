import { SHIP_CLASSES } from '@/data/ships';
import type { ShipSpec } from '@/simulation/types';
import { isShipAllowedInRules } from '@/timelines/lore';
import type { RuleSet } from '@/timelines/rules';
import type { SystemConfig, SystemFleetSpec } from './systemBattle';

/**
 * "SOL — The Reapers Arrive": the Reapers come through the Charon Relay in three waves and make for Earth; the
 * Alliance is spread across the system as a navy at peace is. An invented staging of the invasion's first hours:
 * that the Reapers came through the relay and that Earth fell is canon, and nothing else here is.
 */
export const SOL_SYSTEM_ID = 'sol_system';

const ships = (list: string): ShipSpec[] => list.split(',').map((part) => { const [classId, n] = part.trim().split('='); return { classId, count: Number(n) }; });

const ALLIANCE: [id: string, name: string, site: string, list: string][] = [
  ['second', 'Second Fleet', 'earth', 'alliance_dreadnought=3,alliance_carrier=1,alliance_cruiser=10,alliance_frigate=16'],
  ['orbital', 'Earth orbital line', 'earth', 'alliance_orbital_station=1,alliance_defence_platform=3'],
  ['luna', 'Luna patrol', 'luna', 'alliance_cruiser=4,alliance_frigate=8'],
  ['mars', 'Mars squadron', 'mars', 'alliance_cruiser=3,alliance_frigate=6'],
  ['fifth', 'Fifth Fleet', 'jupiter', 'alliance_dreadnought=2,alliance_carrier=1,alliance_cruiser=8,alliance_frigate=12'],
  ['picket', 'Saturn picket', 'saturn', 'alliance_frigate=6'],
  ['watch', 'Relay watch', 'charon', 'alliance_cruiser=2,alliance_frigate=4'],
];
const REAPERS: [id: string, name: string, at: number, list: string][] = [
  ['vanguard', 'Reaper vanguard', 12, 'reaper_capital=1,reaper_destroyer=6'],
  ['main', 'Reaper main body', 110, 'reaper_capital=2,reaper_destroyer=8'],
  ['harvest', 'Harvest fleet', 230, 'reaper_capital=2,reaper_destroyer=8,collector_cruiser=2'],
];

export function buildSolSystem(rules: RuleSet, seed: number, oculus?: number): SystemConfig {
  // A rule set that excludes a class (Strict Lore and the invented emplacements) fields the fleet without it.
  const allowed = (list: ShipSpec[]): ShipSpec[] => list.filter((g) => SHIP_CLASSES[g.classId] && isShipAllowedInRules(SHIP_CLASSES[g.classId], rules));
  const fleets: SystemFleetSpec[] = [];
  for (const [id, name, site, list] of ALLIANCE) {
    const present = allowed(ships(list));
    if (present.length) fleets.push({ id, name, faction: 'alliance', side: 'A', formation: 'line_abreast', ships: present, site, playerControlled: true });
  }
  for (const [id, name, at, list] of REAPERS) {
    fleets.push({ id, name, faction: 'reaper', side: 'B', formation: 'strike_wedge', ships: allowed(ships(list)), site: 'charon', arrivalTime: at, ...(oculus !== undefined ? { oculus } : {}) });
  }
  return {
    id: SOL_SYSTEM_ID, name: 'SOL — The Reapers Arrive', seed, rules, year: 2186.7, fleets, objectiveSite: 'earth', perspectiveSide: 'A',
    description: 'The Reapers come through the Charon Relay in three waves and make for Earth. The Alliance is spread across the system: the Second Fleet and the orbital line at Earth, the Fifth Fleet at Jupiter, squadrons at Luna, Mars, Saturn and the relay. Fleets cross between places in seconds; where they meet, they fight. Hold Sol.',
  };
}
