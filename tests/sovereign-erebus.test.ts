import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES } from '@/data/ships';
import { WEAPONS } from '@/data/weapons';
import { getShipTemplate } from '@/rendering/ships';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import { isShipAllowedInRules } from '@/timelines/lore';
import { getPreset } from '@/timelines/presets';

/**
 * The owner, 20 Dec 2026: "Sovereign as a Unique Unit, a new cerberus unit that is a destroy aligned TiMs obsession,
 * replicating the weapon that caused the rift of klendagon and one shotted a capital reaper".
 */
describe('Sovereign', () => {
  it('is one named Reaper: its class\'s hull, heavier barriers, no small craft, and canon', () => {
    const s = SHIP_CLASSES.sovereign, c = SHIP_CLASSES.reaper_capital;
    expect(s.name).toBe('Sovereign');
    expect(s.designProvenance.provenance).toBe('CANON_CONFIRMED');
    expect(isShipAllowedInRules(s, getPreset('strict_lore'))).toBe(true);
    expect(s.lengthM.value).toBe(c.lengthM.value);
    expect(s.barriers.value).toBeGreaterThan(c.barriers.value * 1.25);
    expect(s.barrierRegen.value).toBeGreaterThan(c.barrierRegen.value);
    expect(s.fighterComplement).toBeUndefined();
    expect(s.pointValue).toBeGreaterThan(c.pointValue);
    expect(s.pointValue).toBeLessThan(SHIP_CLASSES.harbinger.pointValue);
    // The class is named for it: the same hull.
    const a = getShipTemplate('sovereign'), b = getShipTemplate('reaper_capital');
    expect(a.lengthUnits).toBeCloseTo(b.lengthUnits, 3);
  });

  it('in a battle it is called Sovereign', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 2, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 60,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_cruiser: 2 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { sovereign: 1 } } }));
    const ship = sim.ships.find((x) => x.classId === 'sovereign')!;
    expect(ship.name).toBe('Sovereign');
    expect(ship.role).toBe('reaper_capital');
    expect(ship.maxBarriers).toBeGreaterThan(50_000);
    expect(sim.ships.some((x) => x.side === 'B' && x.role === 'fighter')).toBe(false);
  });
});

describe('the Erebus rift gun (AU)', () => {
  const duel = (target: string, seed = 4): { sim: BattleSimulation; fired: number[]; killedAt?: number } => {
    const sim = new BattleSimulation(buildCustomBattle({ seed, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 55, maxDuration: 400,
      sideA: { faction: 'cerberus', name: 'A', formation: 'line_abreast', counts: { cerberus_erebus: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { [target]: 1 } } }));
    const gun = sim.ships.find((x) => x.classId === 'cerberus_erebus')!, prey = sim.ships.find((x) => x.classId === target)!;
    // The gun ship is not to be killed first, and the prey does it no harm: the question is what one round does.
    gun.maxHull = gun.hull = 1e12;
    for (const w of prey.weapons) w.def = { ...w.def, damage: 0 };
    const fired: number[] = [];
    let seen = 0, killedAt: number | undefined;
    while (!sim.finished && sim.time < 260 && killedAt === undefined) {
      sim.step();
      for (; seen < sim.events.length; seen++) { const e = sim.events[seen]; if (e.type === 'weapon_fired' && e.weaponId === 'klendagon_lance') fired.push(e.t); }
      if (!prey.alive) killedAt = sim.time;
    }
    return { sim, fired, killedAt };
  };

  it('is Cerberus\'s, invented, and kept out of Strict Lore; its gun is one round at a time with a long charge', () => {
    const s = SHIP_CLASSES.cerberus_erebus, w = WEAPONS.klendagon_lance;
    expect(s.faction).toBe('cerberus');
    expect(s.designProvenance.provenance).toBe('AU_MODIFIED');
    expect(isShipAllowedInRules(s, getPreset('strict_lore'))).toBe(false);
    expect(isShipAllowedInRules(s, getPreset('prime_apex'))).toBe(true);
    expect(w.spinUp).toBeGreaterThanOrEqual(40);
    expect(w.cooldown).toBeGreaterThanOrEqual(90);
    expect(w.magazine).toBe(6);
    expect(w.antiSmall).toBe(false);
    // Of the guns that throw a round, out-ranged by the Alliance's long rail alone, and less protection than its navy's heavy cruiser for nearly three times the length.
    for (const other of Object.values(WEAPONS)) if (other.id !== w.id && other.id !== 'artemis_rail' && other.kind === 'mass_accelerator') expect(w.range, other.id).toBeGreaterThanOrEqual(other.range);
    expect(w.range).toBeLessThan(WEAPONS.artemis_rail.range);
    expect(s.hull.value + s.barriers.value).toBeLessThan(SHIP_CLASSES.cerberus_atlas.hull.value + SHIP_CLASSES.cerberus_atlas.barriers.value);
    expect(s.lengthM.value).toBeGreaterThan(SHIP_CLASSES.cerberus_atlas.lengthM.value * 2.5);
    const built = getShipTemplate('cerberus_erebus');
    expect(built.group.name).toContain('Erebus');
  });

  it('does not fire before it has charged, and its first round destroys a Reaper capital ship', () => {
    for (const seed of [4, 9]) {
      const { fired, killedAt } = duel('reaper_capital', seed);
      expect(fired.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(fired[0]).toBeGreaterThanOrEqual(40);
      expect(killedAt, `seed ${seed}`).toBeDefined();
      // Dead to the first round: nothing else on the ship can hurt it, and no second round had been fired.
      expect(fired.filter((t) => t <= killedAt!).length).toBe(1);
      expect(killedAt! - fired[0]).toBeLessThan(3);
    }
  });

  it('destroys Sovereign and Harbinger too, one round each', () => {
    for (const target of ['sovereign', 'harbinger']) {
      const { fired, killedAt } = duel(target);
      expect(killedAt, target).toBeDefined();
      expect(fired.filter((t) => t <= killedAt!).length, target).toBe(1);
    }
  });

  it('left alone against a Reaper capital ship it is killed before it has charged', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 4, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 40, maxDuration: 400,
      sideA: { faction: 'cerberus', name: 'A', formation: 'line_abreast', counts: { cerberus_erebus: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_capital: 1 } } }));
    while (!sim.finished && sim.time < 200) sim.step();
    expect(sim.ships.find((x) => x.classId === 'cerberus_erebus')!.alive).toBe(false);
    expect(sim.ships.find((x) => x.classId === 'reaper_capital')!.alive).toBe(true);
    expect(sim.events.some((e) => e.type === 'weapon_fired' && e.weaponId === 'klendagon_lance')).toBe(false);
  });
});
