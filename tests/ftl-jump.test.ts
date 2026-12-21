import { describe, expect, it } from 'vitest';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import { FTL_LEAST, FTL_PATIENCE, FTL_RECHARGE, FTL_SPIN_UP, FTL_STANDOFF, jumpOffer } from '@/simulation/ftl';
import type { BattleEvent, ShipState } from '@/simulation/types';

/** A line battle begun a long way apart: 260 km by the catalogue, several times any gun's reach. */
const battle = (seed: number, ftl: boolean, far = 260) => {
  const config = buildCustomBattle({ seed, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: far, maxDuration: 900,
    sideA: { faction: 'alliance', name: 'Fifth Fleet', formation: 'line_abreast', counts: { alliance_dreadnought: 2, alliance_cruiser: 6, alliance_frigate: 6 } },
    sideB: { faction: 'turian', name: 'Hierarchy', formation: 'line_abreast', counts: { turian_dreadnought: 2, turian_cruiser: 6, turian_frigate: 6 } } });
  if (ftl) config.ftl = true;
  return new BattleSimulation(config);
};
const warships = (sim: BattleSimulation, side: string): ShipState[] => sim.ships.filter((s) => s.side === side && s.alive && s.role !== 'fighter');
const gap = (a: ShipState, b: ShipState): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
const nearest = (sim: BattleSimulation): number => Math.min(...warships(sim, 'A').flatMap((a) => warships(sim, 'B').map((b) => gap(a, b))));
const firstShot = (sim: BattleSimulation, limit: number): number => {
  let at = -1;
  sim.onEvent = (e) => { if (at < 0 && e.type === 'weapon_fired' && sim.getShip(e.shipId)?.role !== 'fighter') at = e.t; };
  while (!sim.finished && sim.time < limit && at < 0) sim.step();
  return at;
};

describe('a fleet\'s jump inside a battle', () => {
  it('carries the whole fleet, in the formation it left in, to just outside the enemy\'s reach', () => {
    const sim = battle(3, false);
    for (let i = 0; i < 40; i++) sim.step();
    const fleet = [...sim.fleets.values()].find((f) => f.spec.side === 'A')!;
    const before = warships(sim, 'A').map((s) => ({ id: s.id, x: s.pos.x, y: s.pos.y, z: s.pos.z }));
    const far = nearest(sim);
    const events: BattleEvent[] = [];
    sim.onEvent = (e) => { if (e.type === 'ftl_spin_up' || e.type === 'ftl_jump') events.push(e); };
    expect(sim.orderFleetJump(fleet.spec.id)).toBe(true);
    expect(sim.orderFleetJump(fleet.spec.id)).toBe(false); // spinning up already
    const ordered = sim.time;
    while (!events.some((e) => e.type === 'ftl_jump') && sim.time < ordered + FTL_SPIN_UP + 1) sim.step();
    const jump = events.find((e) => e.type === 'ftl_jump');
    expect(events[0].type).toBe('ftl_spin_up');
    if (jump?.type !== 'ftl_jump') throw new Error('no jump');
    expect(jump.t - ordered).toBeGreaterThanOrEqual(FTL_SPIN_UP - 0.051);
    expect(jump.t - ordered).toBeLessThan(FTL_SPIN_UP + 0.11);
    expect(jump.shipIds.length).toBeGreaterThanOrEqual(before.length);
    // Every hull moved by the one jump (and by the step it has flown since), so the formation is as it was.
    const moved = Math.hypot(jump.delta.x, jump.delta.y, jump.delta.z);
    expect(moved).toBeGreaterThan(far * 0.4);
    for (const was of before) {
      const s = sim.getShip(was.id)!;
      const d = Math.hypot(s.pos.x - was.x - jump.delta.x, s.pos.y - was.y - jump.delta.y, s.pos.z - was.z - jump.delta.z);
      expect(d, was.id).toBeLessThan(s.maxSpeed * (FTL_SPIN_UP + 0.2) * 2 + 0.01);
    }
    // It arrives outside every gun: by the standoff, less what both fleets flew in the step since.
    const reach = Math.max(...[...sim.fleets.values()].filter((f) => f.spec.side === 'B').map((f) => f.engagementRange ?? 0));
    expect(reach).toBeGreaterThan(5);
    expect(nearest(sim)).toBeGreaterThan(reach * 1.02);
    expect(nearest(sim)).toBeLessThan(reach * (FTL_STANDOFF + 0.35));
    // Its drive is spent, and there is nothing further to gain.
    expect(sim.orderFleetJump(fleet.spec.id)).toBe(false);
    expect(fleet.jumpReadyAt).toBeCloseTo(jump.t + FTL_RECHARGE, 5);
  });

  it('is not offered to a fleet that is already close, or with no enemy', () => {
    const sim = battle(3, false, 30);
    for (let i = 0; i < 40; i++) sim.step();
    for (const fleet of sim.fleets.values()) expect(sim.orderFleetJump(fleet.spec.id)).toBe(false);
    const a = warships(sim, 'A');
    expect(jumpOffer({ x: 0, y: 0, z: 0 }, a, [], 20)).toBeUndefined();
    expect(jumpOffer({ x: 0, y: 0, z: 0 }, [], a, 20)).toBeUndefined();
    expect(FTL_LEAST).toBeGreaterThan(0);
  });

  it('changes nothing in a battle that does not turn it on', () => {
    const run = () => { const sim = battle(7, false, 60); const seen: string[] = []; sim.onEvent = (e) => { if (e.type.startsWith('ftl')) seen.push(e.type); };
      while (sim.time < 60) sim.step(); return { seen, offers: [...sim.fleets.values()].map((f) => f.jumpDistance), at: sim.ships.map((s) => [s.pos.x, s.pos.z, s.hull]) }; };
    const one = run(), two = run();
    expect(one.seen).toEqual([]);
    expect(one.offers.every((o) => o === undefined)).toBe(true);
    expect(two.at).toEqual(one.at);
  });

  it('with it on, the game\'s own fleet closes by its drive once the other side has had time to choose, and the guns open far sooner', () => {
    const slow = firstShot(battle(5, false), 900), quick = firstShot(battle(5, true), 900);
    expect(slow).toBeGreaterThan(0);
    expect(quick).toBeGreaterThan(FTL_PATIENCE + FTL_SPIN_UP - 1);
    expect(quick).toBeLessThan(slow * 0.6);
    // The player's fleet is told what a jump would gain it, and is left to choose.
    const sim = battle(5, true);
    while (sim.time < 3) sim.step();
    const mine = [...sim.fleets.values()].find((f) => f.spec.playerControlled)!, theirs = [...sim.fleets.values()].find((f) => !f.spec.playerControlled)!;
    expect(mine.jumpDistance).toBeGreaterThan(10);
    expect(theirs.jumpAt).toBeUndefined();
    while (sim.time < FTL_PATIENCE + FTL_SPIN_UP + 2) sim.step();
    expect(mine.jumpAt).toBeUndefined();
    expect(theirs.jumpReadyAt).toBeGreaterThan(sim.time);
    // The same battle twice is the same battle.
    const again = battle(5, true);
    while (again.time < sim.time) again.step();
    expect(again.ships.map((s) => [s.pos.x, s.pos.z])).toEqual(sim.ships.map((s) => [s.pos.x, s.pos.z]));
  });
});
