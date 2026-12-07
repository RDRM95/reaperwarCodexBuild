import { describe, expect, it } from 'vitest';
import { buildCustomBattle } from '@/scenarios';
import { movementGoal } from '@/simulation/ai';
import { BattleSimulation } from '@/simulation/battle';
import { bayInBattle, bayOfFighter, baysOf } from '@/simulation/carrierBays';
import type { BattleEvent, ShipState } from '@/simulation/types';

/**
 * Owner, 7 Dec 2026 ("yeah do it", of the plan's "fighters visibly launching from and returning to carrier bays").
 *
 * Fighters appeared four abreast in the space ahead of their carrier's bow, and to rearm flew to its centre. They
 * now leave by a bay of the hull and come back to one.
 */
const battle = (carrier: string, faction: string) => new BattleSimulation(buildCustomBattle({ seed: 4, rulesId: 'multiverse_crossover', environment: 'deep_space', startingDistanceKm: 120, maxDuration: 300,
  sideA: { faction, name: 'A', formation: 'line_abreast', counts: { [carrier]: 1 } },
  sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_destroyer: 2 } } } as never));
const dist = (a: ShipState['pos'], b: ShipState['pos']): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('a carrier’s bays', () => {
  it('each carrier has a bay either side, where its model has them; any other ship that carries fighters has one low on either flank', () => {
    for (const id of ['alliance_carrier', 'turian_praetor', 'destiny_ascension', 'quarian_liveship']) {
      const bays = baysOf(id);
      expect(bays, id).toHaveLength(2);
      expect(bays[0].at.x).toBeCloseTo(-bays[1].at.x, 12);
      expect(bays[0].at.x).toBeGreaterThan(0);
      for (const bay of bays) {
        expect(Math.hypot(bay.out.x, bay.out.y, bay.out.z)).toBeCloseTo(1, 9);
        // On the hull, not out in space: within half a length of its middle. And thrown ahead.
        expect(Math.hypot(bay.at.x, bay.at.y, bay.at.z)).toBeLessThan(0.5);
        expect(bay.out.z).toBeGreaterThan(0.8);
      }
    }
    // The Alliance carrier launches down its prongs, well forward; the Praetor from the mouths of its flight decks.
    expect(baysOf('alliance_carrier')[0].at.z).toBeGreaterThan(0.3);
    expect(baysOf('turian_praetor')[0].at.z).toBeLessThan(baysOf('alliance_carrier')[0].at.z);
    expect(baysOf('destiny_ascension')[0].at.y).toBeLessThan(0);
  });

  it.each([['alliance_carrier', 'alliance'], ['turian_praetor', 'turian']])('%s: every fighter leaves by a bay, the two sides in turn, thrown ahead with the carrier’s way on it', (id, faction) => {
    const sim = battle(id, faction), carrier = sim.ships.find((s) => s.classId === id)!;
    const left: { bay: number; off: number; ahead: number; side: number }[] = [];
    sim.onEvent = (e: BattleEvent) => {
      if (e.type !== 'ship_deployed') return;
      const f = sim.getShip(e.shipId)!;
      if (f.carrierId !== carrier.id) return;
      const bays = [0, 1].map((i) => bayInBattle(carrier, i)), nearest = dist(f.pos, bays[0].at) <= dist(f.pos, bays[1].at) ? 0 : 1;
      const rel = { x: f.pos.x - carrier.pos.x, z: f.pos.z - carrier.pos.z };
      left.push({ bay: nearest, off: dist(f.pos, bays[nearest].at), ahead: rel.x * carrier.heading.x + rel.z * carrier.heading.z,
        side: Math.sign(rel.x * carrier.heading.z - rel.z * carrier.heading.x) });
      // Thrown the way the bay faces, with the carrier's own way on it.
      const out = bays[nearest].out, own = { x: f.vel.x - carrier.vel.x, y: f.vel.y - carrier.vel.y, z: f.vel.z - carrier.vel.z };
      expect((own.x * out.x + own.y * out.y + own.z * out.z) / Math.hypot(own.x, own.y, own.z)).toBeCloseTo(1, 6);
    };
    for (let i = 0; i < 400; i++) sim.step();
    expect(left.length).toBeGreaterThanOrEqual(20);
    for (const f of left) {
      // At a bay's mouth exactly, and on the hull: not in the space ahead of the bow, where they used to appear.
      expect(f.off).toBeLessThan(1e-9);
      expect(f.ahead).toBeLessThan(carrier.lengthKm * 0.5);
    }
    // Both bays are used, about equally.
    const starboard = left.filter((f) => f.bay === 0).length;
    expect(starboard).toBeGreaterThan(left.length * 0.3);
    expect(starboard).toBeLessThan(left.length * 0.7);
    expect(new Set(left.map((f) => f.side)).size).toBe(2);
  });

  it('a fighter coming back to rearm steers for the bay on its own side of the wing, not for the carrier’s middle', () => {
    const sim = battle('alliance_carrier', 'alliance'), carrier = sim.ships.find((s) => s.classId === 'alliance_carrier')!;
    for (let i = 0; i < 300; i++) sim.step();
    const fighters = sim.ships.filter((s) => s.carrierId === carrier.id && s.alive);
    const fleet = sim.fleets.get(carrier.fleetId)!;
    for (const side of [1, -1]) {
      const f = fighters.find((s) => Math.sign(s.slot.x || 1) === side)!;
      f.rearming = true;
      const goal = movementGoal(sim, f, fleet), bay = bayInBattle(carrier, bayOfFighter(f));
      expect(dist(goal.position, bay.at)).toBeLessThan(1e-9);
      expect(dist(goal.position, carrier.pos)).toBeGreaterThan(carrier.lengthKm * 0.2);
      // The bay on its side: to starboard of the carrier for a place to starboard in the wing.
      const rel = { x: bay.at.x - carrier.pos.x, z: bay.at.z - carrier.pos.z };
      expect(Math.sign(rel.x * carrier.heading.z - rel.z * carrier.heading.x)).toBe(side);
    }
  });

  it('fighters still rearm: one that has spent its torpedoes comes back, reloads at the bay and flies again', () => {
    const sim = battle('alliance_carrier', 'alliance');
    let rearmed = 0;
    sim.onEvent = (e: BattleEvent) => { if (e.type === 'fighter_rearmed') rearmed++; };
    for (let i = 0; i < 200; i++) sim.step();
    const carrier = sim.ships.find((s) => s.classId === 'alliance_carrier')!, f = sim.ships.find((s) => s.carrierId === carrier.id && s.alive)!;
    for (const w of f.weapons) if (w.def.magazine !== undefined) w.ammo = 0;
    f.rearming = true;
    for (let i = 0; i < 1200 && rearmed === 0; i++) sim.step();
    expect(rearmed).toBeGreaterThanOrEqual(1);
  });
});
