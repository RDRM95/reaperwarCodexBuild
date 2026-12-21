import { describe, expect, it } from 'vitest';
import { buildScenario } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import * as THREE from 'three';
import { REAPER_ROLL, WARSHIP_TRIM, attitudeOffset, heldRoll, heldTrim, hullRoll } from '@/rendering/attitude';

/**
 * Owner's report, 15 Nov 2026: "reapers all tilt or angle at the same, makes them look copy pasty".
 *
 * A hull was drawn at the shortest turn from "ahead" to its heading, so every hull on one heading had exactly the
 * same roll. Each Reaper now holds a roll of its own. Drawing only.
 */
describe('the roll a Reaper holds', () => {
  const sim = new BattleSimulation(buildScenario('final_battle_of_earth', 'canon_me3', 1));
  const reapers = sim.ships.filter(s => s.role === 'reaper_capital' || s.role === 'reaper_destroyer');
  const degrees = (radians: number) => radians * 180 / Math.PI;

  it('differs from hull to hull, within its limit, both ways', () => {
    const capitals = reapers.filter(s => s.role === 'reaper_capital'), destroyers = reapers.filter(s => s.role === 'reaper_destroyer');
    expect(capitals.length).toBeGreaterThanOrEqual(6);
    expect(destroyers.length).toBeGreaterThanOrEqual(12);
    for (const [group, limit] of [[capitals, REAPER_ROLL.capital], [destroyers, REAPER_ROLL.destroyer]] as const) {
      const rolls = group.map(heldRoll);
      for (const roll of rolls) { expect(Math.abs(roll)).toBeLessThanOrEqual(limit); expect(Math.abs(roll)).toBeGreaterThanOrEqual(limit * 0.3); }
      // No two alike, some each way, a spread of more than half the range, and neighbours in the list (which
      // deploy side by side) a few degrees apart on average.
      expect(new Set(rolls).size).toBe(rolls.length);
      const steps = rolls.slice(1).map((r, i) => Math.abs(degrees(r - rolls[i])));
      expect(steps.reduce((a, b) => a + b, 0) / steps.length).toBeGreaterThan(8);
      expect(rolls.some(r => r > 0) && rolls.some(r => r < 0)).toBe(true);
      expect(Math.max(...rolls) - Math.min(...rolls)).toBeGreaterThan(limit);
    }
  });

  it('is the same hull by hull in another run of the same battle, and sways slowly about its value', () => {
    const again = new BattleSimulation(buildScenario('final_battle_of_earth', 'canon_me3', 1));
    for (const ship of reapers) expect(heldRoll(again.shipById.get(ship.id)!)).toBe(heldRoll(ship));
    const ship = reapers[0];
    let most = 0, fastest = 0;
    for (let t = 0; t < 60; t += 0.05) {
      most = Math.max(most, Math.abs(hullRoll(ship, t) - heldRoll(ship)));
      fastest = Math.max(fastest, Math.abs(hullRoll(ship, t + 0.05) - hullRoll(ship, t)) / 0.05);
    }
    // Under two degrees either way, and never faster than half a degree a second.
    expect(degrees(most)).toBeGreaterThan(1);
    expect(degrees(most)).toBeLessThan(2);
    expect(degrees(fastest)).toBeLessThan(0.5);
  });

  it('each also holds its bow a few degrees off its heading, its own way', () => {
    const trims = reapers.map(heldTrim);
    for (const [i, trim] of trims.entries()) {
      const limit = reapers[i].role === 'reaper_capital' ? REAPER_ROLL.capitalTrim : REAPER_ROLL.destroyerTrim;
      expect(Math.abs(trim.yaw)).toBeLessThanOrEqual(limit);
      expect(Math.abs(trim.pitch)).toBeLessThanOrEqual(limit);
    }
    expect(new Set(trims.map(t => `${t.yaw},${t.pitch}`)).size).toBe(trims.length);
    // Never more than six degrees: the beam still leaves a hull that is looking at what it shoots.
    expect(degrees(Math.max(...trims.map(t => Math.max(Math.abs(t.yaw), Math.abs(t.pitch)))))).toBeLessThanOrEqual(6);
  });

  it('the turn applied to a hull is the same whichever way the hull is drawn, and a banking escort is only banked', () => {
    const reaper = reapers[0];
    const once = attitudeOffset(reaper, 7)!.clone(), twice = attitudeOffset(reaper, 7)!.clone();
    expect(once.equals(twice)).toBe(true);
    expect(once.angleTo(attitudeOffset(reaper, 7.05)!)).toBeLessThan(0.001);
    const frigate = sim.ships.find(s => s.role === 'frigate')!;
    // Since 20 Dec 2026 any warship holds a degree or two of its own (WARSHIP_TRIM): a banking escort is banked
    // by the bank, about its own long axis, on top of that.
    const level = attitudeOffset(frigate, 7)!.clone(), banked = attitudeOffset(frigate, 7, 0.1)!.clone();
    expect(level.angleTo(new THREE.Quaternion())).toBeLessThan(WARSHIP_TRIM.roll + WARSHIP_TRIM.sway + 2 * WARSHIP_TRIM.trim + 1e-6);
    expect(level.angleTo(banked)).toBeCloseTo(0.1, 6);
    // A fighter holds nothing: it is only banked.
    const fighter = sim.ships.find(s => s.role === 'fighter');
    if (fighter) {
      expect(attitudeOffset(fighter, 7)).toBeNull();
      const only = attitudeOffset(fighter, 7, 0.1)!;
      expect(only.x).toBeCloseTo(0, 9); expect(only.y).toBeCloseTo(0, 9);
      expect(2 * Math.atan2(only.z, only.w)).toBeCloseTo(0.1, 9);
    }
  });

  it('any other warship holds a degree or two of its own, far less than a Reaper, and no two alike; a fighter holds none', () => {
    const rolls: number[] = [];
    for (const ship of sim.ships) {
      if (ship.faction === 'reaper') continue;
      if (ship.role === 'fighter') { expect(heldRoll(ship)).toBe(0); expect(hullRoll(ship, 12)).toBe(0); continue; }
      expect(Math.abs(heldRoll(ship))).toBeLessThanOrEqual(WARSHIP_TRIM.roll);
      expect(Math.abs(hullRoll(ship, 12) - heldRoll(ship))).toBeLessThanOrEqual(WARSHIP_TRIM.sway + 1e-9);
      // It sways: not the same a few seconds on.
      expect(hullRoll(ship, 12)).not.toBe(hullRoll(ship, 16));
      rolls.push(heldRoll(ship));
    }
    expect(rolls.length).toBeGreaterThan(3);
    // (To a ten-thousandth of a radian a few of a hundred coincide.)
    expect(new Set(rolls.map((r) => r.toFixed(4))).size).toBeGreaterThan(rolls.length * 0.8);
    expect(WARSHIP_TRIM.roll).toBeLessThan(REAPER_ROLL.capital / 5);
    // Oculus fighters bank as fighters do; they hold no roll.
    for (const ship of sim.ships) if (ship.faction === 'reaper' && ship.role === 'fighter') expect(hullRoll(ship, 12)).toBe(0);
  });
});
