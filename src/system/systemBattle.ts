import { SHIP_CLASSES } from '@/data/ships';
import type { FactionId } from '@/data/types';
import { BattleSimulation, SIM_DT } from '@/simulation/battle';
import { ShipNameGenerator } from '@/simulation/shipNames';
import type { CarriedShip, FleetSpec, FormationType, ShipSpec, ShipState, Side } from '@/simulation/types';
import type { RuleSet, TechModifiers } from '@/timelines/rules';
import { SPOOL_SECONDS, getSite, hopSeconds, siteDistanceKm, sitePosition } from './sol';

/**
 * A battle fought across a star system: several places, a battle at each (the ordinary simulation, left open-ended),
 * and fleets that cross between them.
 *
 * A fleet is at a place, or crossing to one, or not yet in the system. At a place it is a fleet of that place's
 * battle and fights there as in any battle. Ordered to another place it spins its drives up for SPOOL_SECONDS,
 * still fighting, then is gone from that battle with its ships as they stand, and after the crossing arrives in
 * the other place's battle with the same ships in the same state (their barriers recovered on the way).
 *
 * The side the player does not command moves by a plain rule (`strategy`): a fleet with nothing left to fight where
 * it is goes to the nearest place that has an enemy, and failing that to the place the battle is for.
 *
 * Everything here is deterministic: the same configuration gives the same battle.
 */
export interface SystemFleetSpec {
  id: string;
  name: string;
  faction: FactionId;
  side: Side;
  formation: FormationType;
  ships: ShipSpec[];
  /** The place it starts at, or (with `arrivalTime`) the place it comes into the system at. */
  site: string;
  /** Seconds after the start at which it arrives from outside the system. Unset: it is there from the start. */
  arrivalTime?: number;
  playerControlled?: boolean;
  oculus?: number;
  techOverride?: Partial<TechModifiers>;
}

export interface SystemConfig {
  id: string;
  name: string;
  description: string;
  seed: number;
  rules: RuleSet;
  /** The year the system is shown in (where each body stands on its orbit), CE with a fraction. */
  year: number;
  fleets: SystemFleetSpec[];
  /** The place the battle is for. */
  objectiveSite: string;
  /** The side whose battle this is, for the result. */
  perspectiveSide: Side;
}

export type FleetWhere =
  | { state: 'awaited'; site: string; at: number }
  | { state: 'present'; site: string; simFleetId: string; leaveAt?: number; to?: string }
  | { state: 'crossing'; from: string; to: string; departedAt: number; arriveAt: number; carried: CarriedShip[] }
  | { state: 'lost'; site?: string };

export interface SystemFleet {
  spec: SystemFleetSpec;
  where: FleetWhere;
  /** How many times it has arrived somewhere: each arrival is a new fleet of that place's battle. */
  arrivals: number;
}

export interface SystemResult { winner: Side | 'draw'; reason: string; time: number }
export interface SystemLogEntry { t: number; side: Side; text: string }

/** Catalogue kilometres from a place's centre at which a fleet arrives, and at which those there at the start stand. */
const ARRIVAL_RANGE = 95, STATION_RANGE = 22;
/** Seconds between looks at where the unled side's fleets should go, and how long one waits with nothing to fight. */
const STRATEGY_SECONDS = 1, IDLE_SECONDS = 6;

const fresh = (ships: readonly ShipSpec[]): CarriedShip[] =>
  ships.flatMap((g) => Array.from({ length: g.count }, (_, i) => ({ classId: g.classId, name: g.names?.[i], hull: 1, barriers: 1, ammo: [] })));

export class SystemBattle {
  readonly config: SystemConfig;
  time = 0;
  tick = 0;
  result?: SystemResult;
  readonly fleets = new Map<string, SystemFleet>();
  readonly log: SystemLogEntry[] = [];
  private readonly sims = new Map<string, BattleSimulation>();
  /** One name generator for every place: no two ships in the system share a name. */
  private readonly names = new ShipNameGenerator();
  /** When each fleet of the unled side last had an enemy where it is. */
  private readonly lastContact = new Map<string, number>();
  /** How many fleets have arrived at each place, to stand them apart. */
  private readonly arrivalsAt = new Map<string, number>();

  constructor(config: SystemConfig) {
    this.config = config;
    for (const spec of config.fleets) {
      getSite(spec.site);
      if (this.fleets.has(spec.id)) throw new Error(`Two fleets are called ${spec.id}`);
      const fleet: SystemFleet = { spec, where: { state: 'awaited', site: spec.site, at: spec.arrivalTime ?? 0 }, arrivals: 0 };
      this.fleets.set(spec.id, fleet);
      if (!(spec.arrivalTime && spec.arrivalTime > 0)) this.arrive(fleet, spec.site, fresh(spec.ships), undefined);
    }
  }

  // ------------------------------------------------------------------ what is where

  /** The battle at a place, if any fleet has been there. */
  simAt(site: string): BattleSimulation | undefined { return this.sims.get(site); }
  get sites(): string[] { return [...this.sims.keys()]; }

  /** The living warships (not small craft) of a fleet, wherever it is: in a place's battle, or as carried. */
  shipsOf(fleet: SystemFleet): { classId: string; hull: number }[] {
    const w = fleet.where;
    if (w.state === 'present') return this.simShips(w.site, w.simFleetId).map((s) => ({ classId: s.classId, hull: s.hull / s.maxHull }));
    if (w.state === 'crossing') return w.carried.map((c) => ({ classId: c.classId, hull: c.hull }));
    if (w.state === 'awaited') return fresh(fleet.spec.ships).map((c) => ({ classId: c.classId, hull: 1 }));
    return [];
  }

  /** A fleet's worth in catalogue points, each ship counted by the hull it has left. */
  strength(fleet: SystemFleet): number {
    return this.shipsOf(fleet).reduce((sum, s) => sum + (SHIP_CLASSES[s.classId]?.pointValue ?? 0) * s.hull, 0);
  }

  /** The fleets at a place now. */
  fleetsAt(site: string): SystemFleet[] {
    return [...this.fleets.values()].filter((f) => f.where.state === 'present' && f.where.site === site);
  }

  /** Whether a side has a living warship at a place. */
  holds(side: Side, site: string): boolean {
    const sim = this.sims.get(site);
    return !!sim && sim.ships.some((s) => s.side === side && s.alive && !s.escaped && s.role !== 'fighter');
  }

  private simShips(site: string, simFleetId: string): ShipState[] {
    const sim = this.sims.get(site);
    return sim ? sim.ships.filter((s) => s.fleetId === simFleetId && s.alive && !s.escaped && s.role !== 'fighter') : [];
  }

  // ------------------------------------------------------------------ orders

  /** Order a fleet to another place. It spins up, still fighting, and then goes. False if it cannot be ordered there. */
  orderJump(fleetId: string, to: string): boolean {
    const fleet = this.fleets.get(fleetId);
    if (!fleet || this.result || fleet.where.state !== 'present' || fleet.where.site === to || !this.canMove(fleet)) return false;
    getSite(to);
    fleet.where.leaveAt = this.time + SPOOL_SECONDS;
    fleet.where.to = to;
    this.note(fleet.spec.side, `${fleet.spec.name} is spinning up for ${getSite(to).name}.`);
    return true;
  }

  /** Call a fleet's departure off while it is still spinning up. */
  cancelJump(fleetId: string): boolean {
    const fleet = this.fleets.get(fleetId);
    if (!fleet || fleet.where.state !== 'present' || fleet.where.leaveAt === undefined) return false;
    fleet.where.leaveAt = undefined;
    fleet.where.to = undefined;
    this.note(fleet.spec.side, `${fleet.spec.name} holds at ${getSite(fleet.where.site).name}.`);
    return true;
  }

  /** A fleet can cross only if some ship of it can move: an emplacement stays where it was built. */
  canMove(fleet: SystemFleet): boolean {
    return this.shipsOf(fleet).some((s) => (SHIP_CLASSES[s.classId]?.maxSpeed.value ?? 0) > 0);
  }

  // ------------------------------------------------------------------ time

  /** Advance every place by one step of the simulation, and move the fleets that are due to move. */
  step(): void {
    if (this.result) return;
    this.time += SIM_DT;
    this.tick++;
    for (const sim of this.sims.values()) sim.step();
    for (const fleet of this.fleets.values()) {
      const w = fleet.where;
      if (w.state === 'awaited' && w.at <= this.time) {
        this.arrive(fleet, w.site, fresh(fleet.spec.ships), undefined);
      } else if (w.state === 'crossing' && w.arriveAt <= this.time) {
        this.arrive(fleet, w.to, w.carried.map((c) => ({ ...c, barriers: 1 })), w.from);
      } else if (w.state === 'present') {
        if (!this.simShips(w.site, w.simFleetId).length) {
          fleet.where = { state: 'lost', site: w.site };
          this.note(fleet.spec.side, `${fleet.spec.name} is lost at ${getSite(w.site).name}.`);
        } else if (w.leaveAt !== undefined && w.leaveAt <= this.time) this.depart(fleet, w.site, w.simFleetId, w.to!);
      }
    }
    if (this.tick % Math.round(STRATEGY_SECONDS / SIM_DT) === 0) this.strategy();
    this.checkEnd();
  }

  private depart(fleet: SystemFleet, site: string, simFleetId: string, to: string): void {
    const sim = this.sims.get(site)!;
    // What cannot move stays, as a fleet of its own that keeps this one's name; what can goes.
    const carried = sim.removeFleet(simFleetId);
    const going = carried.filter((c) => (SHIP_CLASSES[c.classId]?.maxSpeed.value ?? 0) > 0);
    const staying = carried.filter((c) => !going.includes(c));
    if (staying.length) {
      const left: SystemFleet = { spec: { ...fleet.spec, id: `${fleet.spec.id}+${fleet.arrivals}`, name: `${fleet.spec.name} (emplacements)`, ships: [] }, where: { state: 'lost' }, arrivals: 0 };
      this.fleets.set(left.spec.id, left);
      this.arrive(left, site, staying, undefined, true);
    }
    if (!going.length) { fleet.where = { state: 'lost', site }; return; }
    const reaper = fleet.spec.faction === 'reaper';
    const seconds = hopSeconds(siteDistanceKm(site, to, this.config.year), reaper);
    fleet.where = { state: 'crossing', from: site, to, departedAt: this.time, arriveAt: this.time + seconds, carried: going };
    this.note(fleet.spec.side, `${fleet.spec.name} has left ${getSite(site).name} for ${getSite(to).name}.`);
  }

  private arrive(fleet: SystemFleet, site: string, carried: CarriedShip[], from: string | undefined, inPlace = false): void {
    let sim = this.sims.get(site);
    if (!sim) {
      const s = getSite(site), index = [...this.sims.keys()].length;
      sim = new BattleSimulation({
        id: `${this.config.id}:${site}`, name: `${this.config.name} — ${s.name}`, scenarioId: this.config.id,
        seed: (this.config.seed * 7919 + index * 104_729 + site.length) | 0, rules: this.config.rules, fleets: [],
        environment: s.environment, maxDuration: Number.MAX_SAFE_INTEGER, perspectiveSide: this.config.perspectiveSide,
        objective: this.config.description, openEnded: true, worldState: { system_site: site },
      }, this.names);
      this.sims.set(site, sim);
    }
    const n = this.arrivalsAt.get(site) ?? 0;
    this.arrivalsAt.set(site, n + 1);
    // Those there at the start stand about the place's centre, the two sides either side of it. A fleet that
    // arrives comes in on the bearing it came from, well out, and heads for the centre.
    const starting = this.time === 0 || inPlace;
    let x: number, z: number;
    if (starting) {
      const row = this.fleetsAt(site).filter((f) => f.spec.side === fleet.spec.side).length;
      x = (row % 2 ? 1 : -1) * Math.ceil(row / 2) * 16;
      z = (fleet.spec.side === this.config.perspectiveSide ? -1 : 1) * (STATION_RANGE + Math.floor(row / 2) * 6);
    } else {
      const here = sitePosition(site, this.config.year), there = from ? sitePosition(from, this.config.year) : { x: here.x, z: here.z + 1 };
      const bearing = Math.atan2(there.x - here.x, there.z - here.z) + (n % 5 - 2) * 0.16;
      x = Math.sin(bearing) * ARRIVAL_RANGE;
      z = Math.cos(bearing) * ARRIVAL_RANGE;
    }
    const length = Math.hypot(x, z) || 1;
    const simFleetId = `${fleet.spec.id}@${fleet.arrivals}`;
    const spec: FleetSpec = {
      id: simFleetId, name: fleet.spec.name, faction: fleet.spec.faction, side: fleet.spec.side, ships: [], formation: fleet.spec.formation,
      position: { x, y: 0, z }, heading: starting ? { x: 0, y: 0, z: z < 0 ? 1 : -1 } : { x: -x / length, y: 0, z: -z / length },
      playerControlled: fleet.spec.playerControlled, techOverride: fleet.spec.techOverride,
      ...(fleet.spec.oculus !== undefined ? { oculus: fleet.spec.oculus } : {}),
    };
    sim.addFleet(spec, carried);
    fleet.arrivals++;
    fleet.where = { state: 'present', site, simFleetId };
    this.lastContact.set(fleet.spec.id, this.time);
    if (this.time > 0 && !inPlace) this.note(fleet.spec.side, `${fleet.spec.name} has arrived at ${getSite(site).name}.`);
  }

  /** Where the fleets nobody commands go: to the nearest place with an enemy in it, else to the place the battle is for. */
  private strategy(): void {
    for (const fleet of this.fleets.values()) {
      const w = fleet.where;
      if (w.state !== 'present' || fleet.spec.playerControlled || w.leaveAt !== undefined) continue;
      const enemy: Side = fleet.spec.side === 'A' ? 'B' : 'A';
      if (this.holds(enemy, w.site)) { this.lastContact.set(fleet.spec.id, this.time); continue; }
      if (this.time - (this.lastContact.get(fleet.spec.id) ?? 0) < IDLE_SECONDS || !this.canMove(fleet)) continue;
      // Only the side that is attacking goes looking: the defenders' unled fleets hold what they have.
      if (fleet.spec.side === this.config.perspectiveSide) continue;
      let best: string | undefined, bestDistance = Infinity;
      for (const site of this.sims.keys()) {
        if (site === w.site || !this.holds(enemy, site)) continue;
        const d = siteDistanceKm(w.site, site, this.config.year);
        if (d < bestDistance) { best = site; bestDistance = d; }
      }
      const to = best ?? (w.site !== this.config.objectiveSite ? this.config.objectiveSite : undefined);
      if (to) this.orderJump(fleet.spec.id, to);
    }
  }

  private checkEnd(): void {
    const alive = (side: Side): boolean => [...this.fleets.values()].some((f) => f.spec.side === side && f.where.state !== 'lost' && this.shipsOf(f).length > 0);
    const a = alive('A'), b = alive('B');
    if (a && b) return;
    const winner: Side | 'draw' = a ? 'A' : b ? 'B' : 'draw';
    this.result = { winner, time: this.time, reason: winner === 'draw' ? 'Neither side has a ship left in the system.' : winner === this.config.perspectiveSide ? 'The enemy has no ship left in the system.' : 'You have no ship left in the system.' };
  }

  private note(side: Side, text: string): void {
    this.log.push({ t: this.time, side, text });
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
  }
}
