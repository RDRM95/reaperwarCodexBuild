import { describe, expect, it } from 'vitest';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import { WING_LOOSE, WING_SPACING } from '@/simulation/ai';
import {
  DEFAULT_FIGHTING_WAY, FIGHTING_WAYS, WAY_BY_ROLE, WAY_LIFT, WAY_OWN_LIMIT, WAY_SLIDE_LIMIT, WAY_SURGE_LIMIT, WAY_SWING_LIMIT,
  fightingWayOf, fightingWayOffset, phaseOf,
} from '@/simulation/fightingWay';
import type { ShipState } from '@/simulation/types';

/** The owner, 21 Dec 2026: "dont like the hover and sit and shoot effect im seeing ... only the geth should be so
 *  uniform ... each faction should have a unique fighting doctrine, they can overlap and be similar in some". */
const hull = (faction: string, role: string, id: string, fleetId = 'f', maxSpeed = 0.5, side = 'A') => ({ faction, role, id, fleetId, maxSpeed, side }) as unknown as ShipState;
const RIGHT = { x: 1, y: 0, z: 0 }, TOWARD = { x: 0, y: 0, z: 1 };
const at = (ship: ShipState, t: number, range = 30, room = 10) => fightingWayOffset(t, ship, RIGHT, TOWARD, range, room);

describe('each navy\'s fighting way', () => {
  it('is its own: no two of the eight navies of the war move alike, and only the machines move as one', () => {
    const war = ['alliance', 'turian', 'asari', 'salarian', 'quarian', 'geth', 'cerberus', 'reaper'] as const;
    const seen = new Set(war.map((f) => { const w = fightingWayOf(f); return `${w.slide}/${w.surge}/${w.period}/${w.together}`; }));
    expect(seen.size).toBe(war.length);
    for (const f of war) expect(FIGHTING_WAYS[f]!.note.length, f).toBeGreaterThan(10);
    expect(war.filter((f) => fightingWayOf(f).together === 1)).toEqual(['geth']);
    expect(fightingWayOf('skynet').together).toBe(1);
    expect(fightingWayOf('prothean')).toBe(DEFAULT_FIGHTING_WAY);
    // The asari sweep widest, the salarians and Cerberus drive in hardest, the turians give least to either side.
    expect(Math.max(...war.map((f) => fightingWayOf(f).slide))).toBe(fightingWayOf('asari').slide);
    expect(fightingWayOf('salarian').surge).toBeGreaterThan(fightingWayOf('cerberus').surge);
    expect(fightingWayOf('cerberus').surge).toBeGreaterThan(fightingWayOf('alliance').surge * 3);
    expect(Math.min(...war.filter((f) => f !== 'reaper').map((f) => fightingWayOf(f).slide))).toBe(fightingWayOf('turian').slide);
    // A Reaper never gives ground: all its movement is across its front.
    expect(fightingWayOf('reaper').surge).toBe(0);
  });

  it('every geth platform of a fleet is at the same place in the swing at the same instant; no two quarian captains are', () => {
    const spread = (faction: string): number => {
      let worst = 0;
      for (let t = 0; t < 200; t += 3.7) {
        const xs = ['a-1', 'a-2', 'a-3', 'a-4', 'a-5', 'a-6'].map((id) => at(hull(faction, 'cruiser', id), t).x);
        worst = Math.max(worst, Math.max(...xs) - Math.min(...xs));
      }
      return worst;
    };
    expect(spread('geth')).toBe(0);
    expect(spread('quarian')).toBeGreaterThan(0.5);
    expect(spread('turian')).toBeLessThan(spread('quarian'));
  });

  it('keeps a hull under way and inside bounds: never beyond its swing, never out beyond its station, never still', () => {
    for (const faction of ['alliance', 'turian', 'asari', 'salarian', 'quarian', 'geth', 'cerberus', 'unsc', 'covenant']) {
      for (const role of ['frigate', 'cruiser', 'dreadnought', 'carrier']) {
        const ship = hull(faction, role, `${faction}-7`, 'fleet', role === 'frigate' ? 0.9 : role === 'cruiser' ? 0.58 : 0.42);
        let slow = 0, n = 0, prev = at(ship, 0);
        for (let t = 0.5; t < 400; t += 0.5) {
          const o = at(ship, t);
          expect(Math.abs(o.x), `${faction} ${role}`).toBeLessThanOrEqual(WAY_SWING_LIMIT * 1.0001 + WAY_OWN_LIMIT);
          expect(Math.abs(o.x)).toBeLessThanOrEqual(30 * WAY_SLIDE_LIMIT * 2);
          expect(o.z).toBeGreaterThanOrEqual(0);
          expect(o.z).toBeLessThanOrEqual(30 * WAY_SURGE_LIMIT + 1e-9);
          expect(Math.abs(o.y)).toBeLessThanOrEqual(WAY_LIFT * (WAY_SWING_LIMIT + WAY_OWN_LIMIT) + 1e-9);
          n++; if (Math.hypot(o.x - prev.x, o.y - prev.y, o.z - prev.z) / 0.5 < ship.maxSpeed * 0.03) slow++;
          prev = o;
        }
        // The station is nearly always moving: what the fleet does and what the hull does of its own can cancel
        // for a moment, and it is under a thirtieth of the hull's speed for less than a seventh of the time.
        expect(slow / n, `${faction} ${role}`).toBeLessThan(0.15);
      }
    }
    // It never goes in past the hull's least range, and a hull that cannot move has no way.
    expect(at(hull('salarian', 'cruiser', 's-1'), 13, 30, 0).z).toBe(0);
    expect(at(hull('salarian', 'cruiser', 's-1'), 13, 30, -4).z).toBe(0);
    expect(at(hull('alliance', 'cruiser', 'p-1', 'f', 0), 13)).toEqual({ x: 0, y: 0, z: 0 });
    expect(at(hull('alliance', 'fighter', 'p-1'), 13)).toEqual({ x: 0, y: 0, z: 0 });
    expect(at(hull('imperium', 'cruiser', 'p-1'), 13)).toEqual({ x: 0, y: 0, z: 0 });
    expect(WAY_BY_ROLE.dreadnought!).toBeGreaterThan(WAY_BY_ROLE.cruiser!);
  });

  it('is the same in every battle: a name gives the same phase, and nothing is drawn from the battle\'s dice', () => {
    expect(phaseOf('alliance-cruiser-3', 12)).toBe(phaseOf('alliance-cruiser-3', 12));
    expect(phaseOf('alliance-cruiser-3', 12)).not.toBe(phaseOf('alliance-cruiser-4', 12));
    const phases = Array.from({ length: 200 }, (_, i) => phaseOf(`ship-${i}`, 12));
    expect(Math.min(...phases)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...phases)).toBeLessThan(1);
    expect(phases.filter((p) => p < 0.5).length).toBeGreaterThan(70);
    expect(phases.filter((p) => p < 0.5).length).toBeLessThan(130);
  });

  it('in a battle, dreadnoughts in range are under way and no two hulls of a side touch', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 2, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 600,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_dreadnought: 2, alliance_cruiser: 6, alliance_frigate: 8 } },
      sideB: { faction: 'turian', name: 'B', formation: 'line_abreast', counts: { turian_dreadnought: 2, turian_cruiser: 6, turian_frigate: 8 } } }));
    let samples = 0, still = 0, nearest = Infinity, step = 0;
    while (!sim.finished && sim.time < 300) {
      sim.step();
      if (++step % 10) continue;
      const ships = sim.ships.filter((s) => s.alive && !s.escaped && s.role !== 'fighter');
      for (const s of ships) {
        if (s.role !== 'dreadnought') continue;
        const t = s.targetId ? sim.getShip(s.targetId) : undefined;
        if (!t?.alive || s.engagementMode !== 'hold') continue;
        samples++;
        if (Math.hypot(s.vel.x, s.vel.y, s.vel.z) < s.maxSpeed * 0.05) still++;
      }
      for (let i = 0; i < ships.length; i++) for (let j = i + 1; j < ships.length; j++) {
        const a = ships[i], b = ships[j];
        if (a.side === b.side) nearest = Math.min(nearest, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) / (a.radiusKm + b.radiusKm));
      }
    }
    // Measured: of 547 samples of a dreadnought holding its range, in none is it at a stand (under a twentieth of
    // its speed); before, it was nearly still for half the time it was in range. The nearest two hulls of one side
    // come is 2.59 of their combined radii, as it was.
    expect(samples).toBeGreaterThan(100);
    expect(still / samples).toBeLessThan(0.15);
    expect(nearest).toBeGreaterThan(1.2);
  });

  it('only a navy of one mind flies ruled wings', () => {
    expect(WING_LOOSE * WING_SPACING).toBeLessThan(WING_SPACING * 0.4);
    expect((1 - fightingWayOf('geth').together) * WING_LOOSE).toBe(0);
    expect((1 - fightingWayOf('alliance').together) * WING_LOOSE).toBeGreaterThan(0.15);
  });
});
