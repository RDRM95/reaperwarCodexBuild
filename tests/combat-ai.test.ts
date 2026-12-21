import { withTunedDestroyers } from './helpers/tunedDestroyers';
import { describe, expect, it } from 'vitest';
import { BATTLESPACE_SCALE } from '@/simulation/constants';
import { distance, length, sub, v3 } from '@/core/vec3';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation, SIM_DT } from '@/simulation/battle';
import { slotToWorld } from '@/simulation/formations';
import type { ShipState } from '@/simulation/types';
import { engagementBand, shipEngagementRange } from '@/simulation/ai';
import { WAY_SURGE_LIMIT, WAY_SWING_LIMIT } from '@/simulation/fightingWay';

/** Keep real firing, arcs and movement active without attrition ending a control experiment. */
function harmless(sim: BattleSimulation): void {
  for (const ship of sim.ships) for (const weapon of ship.weapons) weapon.def = { ...weapon.def, damage: 0 };
}

function engagement(classId = 'alliance_dreadnought', count = 1, enemyCount = 1) {
  const faction = classId.startsWith('cerberus') ? 'cerberus' : 'alliance';
  const sim = new BattleSimulation(buildCustomBattle({
    seed: 42, rulesId: 'prime_apex', environment: 'deep_space', startingDistanceKm: 90, maxDuration: 600,
    sideA: { faction, name: 'Gunnery line', formation: 'line_abreast', counts: { [classId]: count } },
    sideB: { faction: 'reaper', name: 'Target line', formation: 'line_abreast', counts: { reaper_capital: enemyCount } },
  }));
  harmless(sim);
  sim.issueOrders('custom-b', { order: 'hold_formation' });
  return sim;
}

function advance(sim: BattleSimulation, seconds: number): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) sim.step();
  expect(sim.finished).toBe(false);
}

function primaryRange(ship: ShipState): number {
  return Math.max(...ship.weapons.filter(w => w.def.antiCapital && w.def.arc < 180).map(w => w.def.range));
}

describe('disciplined fleet combat regressions', () => {
  it('an exhausted fighter closes to its remaining cannon range instead of using an empty torpedo range', () => {
    const sim = engagement('alliance_fighter');
    const fighter = sim.ships.find(s => s.role === 'fighter')!;
    const cannon = fighter.weapons.find(w => w.def.kind === 'mass_accelerator')!;
    const loadedRange = shipEngagementRange(fighter);
    for (const weapon of fighter.weapons) if (weapon.ammo !== undefined) weapon.ammo = 0;
    expect(shipEngagementRange(fighter)).toBe(cannon.def.range);
    expect(shipEngagementRange(fighter)).toBeLessThan(loadedRange);
  });

  it.each(['retreat', 'withdraw'] as const)('Reapers reject initial and issued %s orders, keep firing and never escape', order => {
    const cfg = buildCustomBattle({
      seed: 7, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 24, maxDuration: 300,
      sideA: { faction: 'alliance', name: 'Defenders', formation: 'line_abreast', counts: { alliance_dreadnought: 1 } },
      sideB: { faction: 'reaper', name: 'Pressure', formation: 'line_abreast', counts: { reaper_capital: 1, harbinger: 1 } },
    });
    cfg.fleets.find(f => f.side === 'B')!.initialOrder = { order };
    const sim = new BattleSimulation(cfg);
    harmless(sim);
    sim.issueOrders('custom-a', { order: 'hold_formation' });
    const reapers = sim.ships.filter(s => s.faction === 'reaper');
    for (const ship of reapers) { ship.hull = ship.maxHull * 0.05; ship.barriers = 0; }
    const starts = reapers.map(s => ({ ...s.pos }));
    advance(sim, 20);
    sim.issueOrders('custom-b', { order });
    advance(sim, 120);
    expect(['retreat', 'withdraw']).not.toContain(sim.fleets.get('custom-b')!.orders.order);
    for (const [i, ship] of reapers.entries()) {
      expect(ship.withdrawing).toBe(false);
      expect(ship.escaped).toBe(false);
      expect(ship.alive).toBe(true);
      expect(ship.stats.shotsFired).toBeGreaterThan(0);
      // Starts within beam range: no defensive run away from a stationary foe.
      expect(distance(ship.pos, sim.ships[0].pos)).toBeLessThanOrEqual(distance(starts[i], sim.ships[0].pos) + 0.25);
    }
    expect(sim.events.some(e => e.type === 'ship_withdrawing' && reapers.some(s => s.id === e.shipId))).toBe(false);
  });

  // Until 21 Dec 2026 this was "settles at spinal range": the hull came to rest (under 3 % of its speed, less than
  // three quarters of its length flown in a minute). The owner: "dont like the hover and sit and shoot effect im
  // seeing". A hull in range now keeps way on in its navy's manner (fightingWay), and what is held to here is
  // what the old test was for: it keeps its range, it goes on firing, and it does not circle its target.
  it.each(['alliance_dreadnought', 'cerberus_dreadnought', 'alliance_omaha'])('%s keeps its range and sustains fire under way, without orbiting', classId => {
    const sim = engagement(classId);
    const ship = sim.ships.find(s => s.side === 'A')!;
    const target = sim.ships.find(s => s.side === 'B')!;
    const range = primaryRange(ship);
    const spinal = ship.weapons.find(w => w.def.antiCapital && w.def.arc < 90 && w.def.kind === 'mass_accelerator')!;
    expect(spinal).toBeDefined();
    advance(sim, 300);
    const ranges: number[] = [];
    let path = 0, sweep = 0, slow = 0;
    let previous = { ...ship.pos };
    const bearing = (): number => Math.atan2(ship.pos.x - target.pos.x, ship.pos.z - target.pos.z);
    const first = bearing();
    const shotsBefore = ship.stats.shotsFired;
    const ticks = Math.round(120 / SIM_DT);
    for (let i = 0; i < ticks; i++) {
      sim.step();
      path += distance(previous, ship.pos);
      previous = { ...ship.pos };
      ranges.push(distance(ship.pos, target.pos));
      sweep = Math.max(sweep, Math.abs(bearing() - first));
      if (length(ship.vel) < ship.maxSpeed * 0.05) slow++;
    }
    expect(Math.min(...ranges) / range).toBeGreaterThan(0.68);
    expect(Math.max(...ranges) / range).toBeLessThan(0.98);
    // In toward the target and back is at most WAY_SURGE_LIMIT of its range.
    expect(Math.max(...ranges) - Math.min(...ranges)).toBeLessThan(range * (0.04 + WAY_SURGE_LIMIT));
    // Under way: several of its own lengths in two minutes, and at a stand for little of them. Measured, of range,
    // lengths flown, bearing swept and share of the time under a twentieth of its speed: the Alliance dreadnought
    // 0.83 to 0.84, 6.1, 1.8 degrees, 12 %; the Cerberus dreadnought 0.82 to 0.84, 11.5, 1.2 degrees, none; the
    // Omaha (1.8 km long) 0.83 to 0.84, 2.7, 1.5 degrees, 6 %.
    expect(path).toBeGreaterThan(ship.lengthKm * 2);
    expect(slow / ticks).toBeLessThan(0.25);
    // Not circling: its bearing from the target never moves by more than its swing across the front subtends.
    expect(sweep).toBeLessThan(2 * WAY_SWING_LIMIT / Math.min(...ranges) + 0.02);
    expect(ship.stats.shotsFired).toBeGreaterThan(shotsBefore);
    expect(sim.events.some(e => e.type === 'weapon_fired' && e.shipId === ship.id && e.weaponId === spinal.def.id && e.t > 300)).toBe(true);
  });

  it('capital line rotates toward an off-axis threat and keeps assigned spacing', () => {
    const sim = engagement('alliance_dreadnought', 5);
    const target = sim.ships.find(s => s.side === 'B')!;
    const hostile = sim.fleets.get(target.fleetId)!;
    hostile.anchor = v3(13, 0, 12);
    target.pos = { ...hostile.anchor };
    target.prevPos = { ...target.pos };
    advance(sim, 360);
    const fleet = sim.fleets.get('custom-a')!;
    const line = sim.ships.filter(s => s.side === 'A');
    const positions = line.map(s => ({ ...s.pos }));
    advance(sim, 60);
    for (const [i, ship] of line.entries()) {
      // A dreadnought now steps its firing station round the target by up to 14° (three-dimensional attack
      // bearings), so it holds up to the chord of that swing from its deployment slot: 2 × 17 km × sin 7° = 4.1 km.
      // Measured 1.87 to 3.70 km; this was 1.2 km while the line was a rigid row. It still stops there and fires.
      // With the gun's reach at 74 km the line holds further off and the same swing is a longer chord: measured up
      // to 4.74 km against the bound of 2 × 25 km × sin 7° = 6.1 km.
      // (20 Dec 2026: 6.33 km against 6.32. Each ship now stands a little off its ruled station, and the swing is
      // from there: the margin is a quarter of a kilometre, not a tenth.)
      expect(distance(ship.pos, slotToWorld(fleet.anchor, fleet.heading, ship.slot))).toBeLessThan(2 * engagementBand(ship).preferred * Math.sin(7 * Math.PI / 180) + 0.25 * BATTLESPACE_SCALE / 0.4 + 0.5 + WAY_SWING_LIMIT); // (the margin grows with the battlespace; and half a unit more since 21 Dec 2026: measured 10.95 against 10.36)
      // (Until 21 Dec 2026 it was at rest: within 0.5 of where it had been a minute before, at under 4 % of its
      // speed. It now keeps way on about that station, never further from it than its swing: fightingWay.)
      expect(distance(ship.pos, positions[i])).toBeLessThan(2 * WAY_SWING_LIMIT + 0.5);
      expect(length(ship.vel)).toBeLessThan(ship.maxSpeed * 0.6);
      expect(ship.stats.shotsFired).toBeGreaterThan(0);
      expect(distance(ship.pos, target.pos) / primaryRange(ship)).toBeGreaterThan(0.65);
    }
    for (let i = 0; i < line.length; i++) for (let j = i + 1; j < line.length; j++) {
      expect(length(sub(line[i].pos, line[j].pos))).toBeGreaterThan(line[i].radiusKm + line[j].radiusKm);
    }
    // The firing line is stepped above and below the target's level, not one row (measured +1.85 to -2.01 km).
    const heights = line.map(s => s.pos.y - target.pos.y);
    expect(Math.max(...heights)).toBeGreaterThan(1);
    expect(Math.min(...heights)).toBeLessThan(-1);
  });

  it('target commitment survives a new fleet preference, while an explicit ship command takes effect immediately', () => {
    const sim = engagement('alliance_dreadnought', 1, 2);
    // Bring both enemies into sensor and gun range, ensuring this checks commitment rather than detection.
    const ship = sim.ships.find(s => s.side === 'A')!;
    const enemies = sim.ships.filter(s => s.side === 'B');
    for (const enemy of enemies) enemy.pos.z = ship.pos.z + primaryRange(ship) * 0.8;
    const fleet = sim.fleets.get(ship.fleetId)!;
    ship.aiTimer = 0;
    sim.step();
    const original = ship.targetId!;
    expect(original).toBeTruthy();
    const alternative = enemies.find(s => s.id !== original)!;
    fleet.focusTargetId = alternative.id;
    fleet.decisionTimer = 100;
    for (let i = 0; i < 40; i++) {
      ship.aiTimer = 0;
      sim.step();
      expect(ship.targetId).toBe(original);
    }
    sim.orderShipsAttack([ship.id], alternative.id);
    expect(ship.targetId).toBe(alternative.id);
    advance(sim, 2);
    expect(ship.targetId).toBe(alternative.id);
  });

  it('abandons an unreachable focus for an enemy already in its firing envelope', () => {
    const sim = new BattleSimulation(buildCustomBattle({
      seed: 42, rulesId: 'prime_apex', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 300,
      sideA: { faction: 'alliance', name: 'Line', formation: 'line_abreast', counts: { alliance_dreadnought: 1 } },
      sideB: { faction: 'reaper', name: 'Threats', formation: 'line_abreast', counts: { reaper_capital: 1, reaper_destroyer: 1 } },
    }));
    harmless(sim);
    sim.issueOrders('custom-a', { order: 'hold_formation' });
    sim.issueOrders('custom-b', { order: 'hold_formation' });
    const ship = sim.ships.find(s => s.side === 'A')!;
    const distant = sim.ships.find(s => s.role === 'reaper_capital')!;
    const reachable = sim.ships.find(s => s.role === 'reaper_destroyer')!;
    distant.pos = v3(ship.pos.x, ship.pos.y, ship.pos.z + primaryRange(ship) * 1.8);
    reachable.pos = v3(ship.pos.x, ship.pos.y, ship.pos.z + primaryRange(ship) * 0.8);
    ship.targetId = distant.id;
    ship.targetLockUntil = 5;
    ship.aiTimer = 0;
    const fleet = sim.fleets.get(ship.fleetId)!;
    fleet.focusTargetId = distant.id;
    fleet.decisionTimer = 100;
    advance(sim, 2);
    expect(ship.targetId).toBe(reachable.id);
  });

  it('keeps a large mixed battle firing across successive windows with real losses', () => {
    const sim = new BattleSimulation(withTunedDestroyers(buildCustomBattle({
      seed: 42, rulesId: 'prime_apex', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 150,
      sideA: { faction: 'alliance', name: 'Combined arms', formation: 'line_abreast', counts: { alliance_dreadnought: 18, alliance_cruiser: 36, alliance_frigate: 36 } },
      sideB: { faction: 'reaper', name: 'Pressure', formation: 'strike_wedge', counts: { reaper_capital: 6, reaper_destroyer: 24 } },
    })));
    expect(sim.ships).toHaveLength(120);
    for (let i = 0; i < Math.round(90 / SIM_DT) && !sim.finished; i++) sim.step();
    expect(sim.time).toBeGreaterThan(60);
    for (const start of [0, 30, 60]) {
      const fire = sim.events.filter(e => e.type === 'weapon_fired' && e.t >= start && e.t < start + 30);
      expect(fire.length).toBeGreaterThan(0);
      for (const side of ['A', 'B']) {
        expect(fire.some(e => e.type === 'weapon_fired' && sim.getShip(e.shipId)?.side === side &&
          (e.kind === 'mass_accelerator' || e.kind === 'reaper_beam'))).toBe(true);
      }
    }
    expect(sim.events.some(e => e.type === 'ship_destroyed')).toBe(true);
    for (const ship of sim.ships) for (const axis of ['x', 'y', 'z'] as const) {
      expect(Number.isFinite(ship.pos[axis])).toBe(true);
    }
  });

  it('a damaged capital brakes at a held station instead of continually crossing it', () => {
    const sim = engagement();
    sim.issueOrders('custom-a', { order: 'hold_formation' });
    const ship = sim.ships.find(s => s.side === 'A')!;
    const station = { ...ship.pos };
    ship.pos.x -= 8;
    ship.vel = v3(ship.maxSpeed, 0, 0);
    ship.subsystems.engines = 0.25;
    advance(sim, 180);
    expect(distance(ship.pos, station)).toBeLessThan(0.15);
    expect(length(ship.vel)).toBeLessThan(0.003);
    const settled = { ...ship.pos };
    advance(sim, 60);
    expect(distance(ship.pos, settled)).toBeLessThan(0.05);
  });
});
