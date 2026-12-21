import { add, scale, v3, type Vec3 } from '@/core/vec3';
import type { FactionId } from '@/data/types';
import { SLOT_SCALE } from './formations';
import type { ShipState } from './types';

/**
 * How a navy's warships keep moving once they are in range (the owner, 21 Dec 2026: "dont like the hover and sit
 * and shoot effect im seeing ... only the geth should be so uniform, and with the geth its very much part of their
 * style and used tactically, each faction should have a unique fighting doctrine, they can overlap and be similar
 * in some").
 *
 * A warship used to steer for a fixed station at its range and stop there. Its station now moves: across the
 * enemy's front (`slide`), in toward the enemy and out again (`surge`), and a little above and below. Each is a
 * share of the hull's own top speed, so a frigate works its station hard and a dreadnought shifts its weight; a
 * hull that cannot move (an emplacement) does not. `together` is how far the hulls of one fleet keep one time: at
 * 1 the whole fleet moves as one body, at 0 each hull keeps its own.
 *
 * It is a pure function of the battle's clock and of names, with no random numbers and no state.
 */
export interface FightingWay { slide: number; surge: number; period: number; together: number; note: string }

export const FIGHTING_WAYS: Partial<Record<FactionId, FightingWay>> = {
  alliance: { slide: 0.3, surge: 0.08, period: 46, together: 0.35, note: 'The line is worked by divisions: each class slides across the enemy\'s front in loose step, the screen ranging wider than the line.' },
  turian: { slide: 0.14, surge: 0.18, period: 60, together: 0.65, note: 'Ranks are kept. The line presses in and eases off by the beat, and gives little to either side.' },
  asari: { slide: 0.42, surge: 0.14, period: 34, together: 0.1, note: 'Never still: each hull sweeps wide across the front in its own time.' },
  salarian: { slide: 0.2, surge: 0.36, period: 30, together: 0.15, note: 'Strike and fade: in to short range, out again, each hull on its own count.' },
  quarian: { slide: 0.3, surge: 0.1, period: 40, together: 0, note: 'A swarm of captains: every hull keeps its own time and none keeps another\'s.' },
  geth: { slide: 0.26, surge: 0.1, period: 40, together: 1, note: 'One mind: every platform in the fleet moves on the same instant, as a single body.' },
  cerberus: { slide: 0.22, surge: 0.3, period: 28, together: 0.2, note: 'Aggressive: quick drives in at the enemy, with little thought for the hull alongside.' },
  unsc: { slide: 0.2, surge: 0.1, period: 50, together: 0.5, note: 'A battle group under way: the line holds its bearing and keeps steerage way on.' },
  covenant: { slide: 0.16, surge: 0.06, period: 64, together: 0.75, note: 'Stately: the fleet drifts as one, slowly.' },
  skynet: { slide: 0.24, surge: 0.1, period: 36, together: 1, note: 'Machines on one clock.' },
  // A Reaper does not manoeuvre for anyone, and does not stop either: it drifts across its prey, slowly, each in
  // its own time. (It never gives ground, so it has no surge: see movementGoal.) The Warhammer hulls lie to.
  reaper: { slide: 0.16, surge: 0, period: 72, together: 0.15, note: 'It comes on, and is never quite still: a slow drift across its prey.' },
  imperium: { slide: 0, surge: 0, period: 60, together: 1, note: 'It lies to and fires its broadside.' },
  chaos: { slide: 0, surge: 0, period: 60, together: 1, note: 'It lies to and fires its broadside.' },
};

/** Every other navy. */
export const DEFAULT_FIGHTING_WAY: FightingWay = { slide: 0.2, surge: 0.08, period: 45, together: 0.3, note: 'Steerage way is kept on.' };

export const fightingWayOf = (faction: FactionId): FightingWay => FIGHTING_WAYS[faction] ?? DEFAULT_FIGHTING_WAY;

/** How hard each kind of hull works its station: a share of the navy's figures. */
/**
 * Measured on 21 Dec 2026, before this: frigates and cruisers in range of their target were already under way (70
 * to 100 % of their top speed, nearly still 1 to 15 % of the time). It was the heavy hulls that sat: dreadnoughts
 * nearly still for half the time they were in range, Reaper capital ships and destroyers for a quarter to a third.
 * So the heavy hulls are given the larger share of their own (lower) top speed.
 */
export const WAY_BY_ROLE: Partial<Record<ShipState['role'], number>> = { frigate: 1.2, cruiser: 1, dreadnought: 1.3, carrier: 0.7, reaper_capital: 1.2, reaper_destroyer: 1.2 };
/** The most a station moves across the front and toward the enemy, as shares of the hull's range. */
export const WAY_SLIDE_LIMIT = 0.12, WAY_SURGE_LIMIT = 0.06;
/** How far a station moves above and below the line, as a share of how far it moves across the front. */
export const WAY_LIFT = 0.3;
/**
 * The most a hull's own time moves it against its neighbours, in battle units: a quarter of the distance between
 * two places in a line. Two neighbours a whole beat apart then close by half that distance and no more; what a
 * fleet does beyond this it does together.
 */
export const WAY_OWN_LIMIT = 0.7 * SLOT_SCALE;
/**
 * The most any station moves across the front, in battle units: half the distance between two places in a line.
 * Fleets lie side by side and above one another, each keeping its own time, and a swing as wide as a slow hull's
 * speed would allow carried the Alliance's fleets at Earth into one another (measured: two hulls of different
 * fleets came within half their combined radii). What matters to the eye is that a hull is under way, not how far
 * it goes.
 */
export const WAY_SWING_LIMIT = 1.4 * SLOT_SCALE;

/** A number in [0, 1) from a name: the same for the same name in every battle. */
export function phaseOf(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

const TAU = Math.PI * 2;

/**
 * Where a hull's station is, off the place worked out for it, at this moment of the battle.
 *
 * @param right the unit vector across the enemy's front (level).
 * @param toward the unit vector from the station to the enemy.
 * @param range the hull's range against this enemy.
 * @param room how far the station may go in toward the enemy before it is inside the hull's least range.
 */
export function fightingWayOffset(time: number, ship: ShipState, right: Vec3, toward: Vec3, range: number, room: number): Vec3 {
  const way = fightingWayOf(ship.faction), share = WAY_BY_ROLE[ship.role] ?? 0;
  if (!share || !(way.slide || way.surge) || ship.maxSpeed <= 0) return v3(0, 0, 0);
  const speed = ship.maxSpeed * share;
  // A swing of amplitude A and period T is flown at up to 2πA / T.
  const slide = Math.min(way.slide * speed * way.period / TAU, range * WAY_SLIDE_LIMIT, WAY_SWING_LIMIT);
  const surgePeriod = way.period * 1.6;
  const surge = Math.max(0, Math.min(way.surge * speed * surgePeriod / TAU, range * WAY_SURGE_LIMIT, room));
  // Fleets of one navy on one side keep one time: two of them side by side do not swing into each other.
  const fleet = phaseOf(ship.faction + ship.side, 11), own = phaseOf(ship.id, 12);
  const beat = time / way.period;
  // What the fleet does together, and what this hull does in its own time on top of it. Each is a loop, across the
  // front and above and below the line at once, so that a hull is never at the dead end of a swing: a plain
  // swing from side to side stands still twice in every beat, and a heavy hull was at a stand a quarter of the time.
  const sharedSwing = slide * (0.4 + 0.6 * way.together), ownSwing = Math.min(slide, WAY_OWN_LIMIT) * (1 - way.together);
  const a = TAU * (beat + fleet), b = TAU * (beat * (0.8 + 0.4 * own) + own);
  const shared = sharedSwing * Math.sin(a), mine = ownSwing * Math.sin(b);
  const lift = WAY_LIFT * (sharedSwing * Math.cos(a) + ownSwing * Math.cos(b));
  const phase = fleet + (1 - way.together) * own;
  // In toward the enemy and back to the station: never out beyond it, where the guns would not reach.
  const inward = surge * (0.5 - 0.5 * Math.cos(TAU * (time / surgePeriod + phase)));
  return add(add(scale(right, shared + mine), scale(toward, inward)), v3(0, lift, 0));
}
