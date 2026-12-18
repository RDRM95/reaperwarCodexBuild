import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COVENANT_EXPANSION_SHIPS, COVENANT_EXPANSION_WEAPONS } from '@/data/haloCovenant';
import { SHIP_CLASSES } from '@/data/ships';
import { WEAPONS } from '@/data/weapons';
import { getShipTemplate, hasModel } from '@/rendering/ships';
import { COVENANT_EXPANSION_MOUNTS } from '@/rendering/ships/haloCovenant';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import type { BattleEvent, ShipState } from '@/simulation/types';
import { isShipAllowedInRules } from '@/timelines/lore';
import { MULTIVERSE_CROSSOVER, STRICT_LORE } from '@/timelines/presets';

/**
 * The Covenant crossover fleet, filled out (18 Dec 2026): a heavy corvette, a heavy destroyer, a light and a heavy
 * cruiser, a light carrier, a supercarrier and the fighter the carriers carry, with the weapons they need.
 *
 * They are original designs, not likenesses of another setting's ships: their names, outlines and colours are
 * this project's own. What is held here is that they exist with sane and honestly labelled figures, that they are
 * kept to crossover rules, that each is drawn at its length with its weapons where its hardpoints are, that each
 * weapon does what its entry says, and that fleets of them fight.
 */
const HULLS = ['covenant_thurifer', 'covenant_lector', 'covenant_cantor', 'covenant_exarch', 'covenant_ostiary', 'covenant_cathedra'] as const;
const FIGHTER = 'covenant_votary';
const ALL = [FIGHTER, ...HULLS] as const;
const NEW_WEAPONS = ['covenant_pulse_laser', 'covenant_plasma_cannon', 'covenant_light_lance', 'covenant_cruiser_lance', 'covenant_super_lance', 'covenant_fighter_plasma', 'covenant_fighter_charge'] as const;

type Counts = Record<string, number>;
const battle = (a: Counts, fb: string, b: Counts, seed = 3, distance = 60, max = 900): BattleSimulation =>
  new BattleSimulation(buildCustomBattle({ seed, rulesId: 'multiverse_crossover', environment: 'deep_space', startingDistanceKm: distance, maxDuration: max,
    sideA: { faction: 'covenant', name: 'A', formation: 'line_abreast', counts: a }, sideB: { faction: fb, name: 'B', formation: 'line_abreast', counts: b } } as never));
const fought = (sim: BattleSimulation, max = 900): BattleSimulation => { while (!sim.finished && sim.time < max) sim.step(); return sim; };
const winner = (sim: BattleSimulation): string => { const end = [...sim.events].reverse().find((e) => e.type === 'battle_end'); return end && end.type === 'battle_end' ? end.winner : 'none'; };
const sound = (s: ShipState): boolean => [s.pos.x, s.pos.y, s.pos.z, s.vel.x, s.vel.y, s.vel.z, s.heading.x, s.heading.z, s.hull, s.barriers, s.heat].every(Number.isFinite);

describe('the classes and their figures', () => {
  it('seven classes: one of each kind of ship the fleet lacked, in the faction it had', () => {
    expect(Object.keys(COVENANT_EXPANSION_SHIPS).sort()).toEqual([...ALL].sort());
    for (const id of ALL) {
      const c = SHIP_CLASSES[id];
      expect(c, id).toBe(COVENANT_EXPANSION_SHIPS[id]);
      expect(c.id).toBe(id);
      expect(c.faction).toBe('covenant');
      expect(c.description.length, id).toBeGreaterThan(80);
      expect(c.shortName, id).toBeTruthy();
    }
    const role = (id: string): string => SHIP_CLASSES[id].role;
    expect([role('covenant_votary'), role('covenant_thurifer'), role('covenant_lector'), role('covenant_cantor'), role('covenant_exarch'), role('covenant_ostiary'), role('covenant_cathedra')])
      .toEqual(['fighter', 'frigate', 'frigate', 'cruiser', 'cruiser', 'carrier', 'carrier']);
    // The two classes the faction had are as they were.
    expect(SHIP_CLASSES.covenant_ccs.pointValue).toBe(1600);
    expect(SHIP_CLASSES.covenant_cas.hull.value).toBe(84000);
  });

  it('every figure is finite, labelled as an AU estimate, and says what it was sized against', () => {
    for (const id of ALL) {
      const c = SHIP_CLASSES[id];
      expect(c.designProvenance.provenance, id).toBe('AU_MODIFIED');
      // Honest about what it is: this project's own design, not a ship of the other setting.
      expect(c.designProvenance.value, id).toContain('original design');
      expect(c.designProvenance.value, id).toContain('does not reproduce');
      expect(c.description, id).toContain('original design');
      for (const figure of [c.lengthM, c.hull, c.armour, c.barriers, c.barrierRegen, c.maxSpeed, c.acceleration, c.turnRate, c.sensorRange]) {
        expect(Number.isFinite(figure.value), id).toBe(true);
        expect(figure.value, id).toBeGreaterThan(0);
        expect(figure.provenance, id).toBe('AU_MODIFIED');
        expect(figure.note, id).toContain('not a canonical cross-universe');
        expect(figure.note, id).toContain('Sized');
      }
      expect(c.pointValue, id).toBeGreaterThan(0);
      expect(c.signature, id).toBeGreaterThan(0);
      expect(c.ecm, id).toBeLessThan(0.5);
      expect(c.hardpoints.length, id).toBeGreaterThan(0);
      for (const mount of c.hardpoints) {
        expect(WEAPONS[mount.weaponId], `${id} ${mount.weaponId}`).toBeDefined();
        expect(mount.count, id).toBeGreaterThan(0);
        // On the hull: within half a length of its middle.
        expect(Math.hypot(...mount.offset), `${id} ${mount.weaponId}`).toBeLessThan(c.lengthM.value / 2);
      }
    }
  });

  it('the fleet keeps its relationship: shields greater than the hull under them, regenerating, over thin armour', () => {
    const marathon = SHIP_CLASSES.unsc_marathon, infinity = SHIP_CLASSES.unsc_infinity, ccs = SHIP_CLASSES.covenant_ccs;
    for (const id of ALL) {
      const c = SHIP_CLASSES[id];
      expect(c.barriers.value, id).toBeGreaterThan(c.hull.value * 1.3);
      // A full shield comes back in ten minutes or less, as the battlecruiser's does in three.
      expect(c.barriers.value / c.barrierRegen.value, id).toBeLessThan(600);
      // Thinner armour than the UNSC ship it is nearest to in size: the Marathon, or for the supercarrier the Infinity.
      expect(c.armour.value, id).toBeLessThan(id === 'covenant_cathedra' ? infinity.armour.value : marathon.armour.value);
    }
    expect(ccs.barriers.value).toBeGreaterThan(ccs.hull.value);
  });

  it('they are sized in order: longer, tougher, slower and dearer from the corvette to the supercarrier', () => {
    const order = ['covenant_thurifer', 'covenant_lector', 'covenant_cantor', 'covenant_ccs', 'covenant_exarch', 'covenant_cas', 'covenant_cathedra'].map((id) => SHIP_CLASSES[id]);
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1], b = order[i];
      expect(b.pointValue, b.id).toBeGreaterThan(a.pointValue);
      expect(b.hull.value + b.barriers.value, b.id).toBeGreaterThan(a.hull.value + a.barriers.value);
      expect(b.maxSpeed.value, b.id).toBeLessThan(a.maxSpeed.value);
      expect(b.turnRate.value, b.id).toBeLessThan(a.turnRate.value);
    }
    // The light cruiser is the one hull shorter than the class below it: it is squat, and says so.
    expect(SHIP_CLASSES.covenant_cantor.lengthM.value).toBeLessThan(SHIP_CLASSES.covenant_lector.lengthM.value);
    // No ship of either Halo crossover fleet is longer than the supercarrier: two and a half times the next longest.
    for (const c of Object.values(SHIP_CLASSES)) if (c.id !== 'covenant_cathedra' && (c.faction === 'covenant' || c.faction === 'unsc')) expect(c.lengthM.value * 2.5, c.id).toBeLessThan(SHIP_CLASSES.covenant_cathedra.lengthM.value);
    // The fighter: shielded, which no Mass Effect fighter of its size is to that degree, and no faster than one.
    const votary = SHIP_CLASSES.covenant_votary, trident = SHIP_CLASSES.alliance_fighter;
    expect(votary.barriers.value).toBeGreaterThan(trident.barriers.value * 3);
    expect(votary.maxSpeed.value).toBeLessThan(trident.maxSpeed.value);
    expect(SHIP_CLASSES.covenant_cathedra.fighterComplement).toEqual({ classId: 'covenant_votary', count: 60 });
    // The light carrier: a battlecruiser's size and price, an Alliance carrier's wing, and nobody else carries fighters.
    const ostiary = SHIP_CLASSES.covenant_ostiary;
    expect(ostiary.fighterComplement).toEqual({ classId: 'covenant_votary', count: SHIP_CLASSES.alliance_carrier.fighterComplement!.count });
    expect(ostiary.pointValue).toBeGreaterThan(SHIP_CLASSES.covenant_ccs.pointValue);
    expect(ostiary.pointValue).toBeLessThan(SHIP_CLASSES.covenant_exarch.pointValue);
    expect(ostiary.hull.value + ostiary.barriers.value).toBeLessThan(SHIP_CLASSES.covenant_ccs.hull.value + SHIP_CLASSES.covenant_ccs.barriers.value);
    for (const id of ALL) if (id !== 'covenant_ostiary' && id !== 'covenant_cathedra') expect(SHIP_CLASSES[id].fighterComplement, id).toBeUndefined();
  });

  it('crossover rules only: strict lore refuses every one of them, at the roster and at the battle', () => {
    for (const id of ALL) {
      expect(isShipAllowedInRules(SHIP_CLASSES[id], STRICT_LORE), id).toBe(false);
      expect(isShipAllowedInRules(SHIP_CLASSES[id], MULTIVERSE_CROSSOVER), id).toBe(true);
      const input = { seed: 1, environment: 'deep_space', startingDistanceKm: 60, sideA: { faction: 'covenant', name: 'A', formation: 'line_abreast', counts: { [id]: 1 } },
        sideB: { faction: 'alliance', name: 'B', formation: 'line_abreast', counts: { alliance_cruiser: 1 } } };
      expect(() => buildCustomBattle({ ...input, rulesId: 'strict_lore' } as never), id).toThrow(/Crossover fleets require an AU timeline/);
      expect(() => buildCustomBattle({ ...input, rulesId: 'canon_me3' } as never), id).toThrow(/Crossover fleets require an AU timeline/);
      expect(() => buildCustomBattle({ ...input, rulesId: 'multiverse_crossover' } as never), id).not.toThrow();
    }
  });
});

describe('the weapons, on paper', () => {
  it('seven weapons, each an AU estimate with the family of look and sound it belongs to', () => {
    expect(Object.keys(COVENANT_EXPANSION_WEAPONS).sort()).toEqual([...NEW_WEAPONS].sort());
    const family: Record<string, string> = { covenant_pulse_laser: 'pulse_laser', covenant_plasma_cannon: 'plasma_cannon', covenant_light_lance: 'energy_projector', covenant_cruiser_lance: 'energy_projector',
      covenant_super_lance: 'energy_projector', covenant_fighter_plasma: 'plasma_cannon', covenant_fighter_charge: 'plasma_torpedo' };
    for (const id of NEW_WEAPONS) {
      const w = WEAPONS[id];
      expect(w, id).toBe(COVENANT_EXPANSION_WEAPONS[id]);
      expect(w.id).toBe(id);
      expect(w.signature, id).toBe(family[id]);
      expect(w.provenance.provenance, id).toBe('AU_MODIFIED');
      expect(w.provenance.note, id).toContain('not a canonical cross-universe');
      for (const n of [w.damage, w.cooldown, w.range, w.accuracy, w.penetration, w.heat]) { expect(Number.isFinite(n), id).toBe(true); expect(n, id).toBeGreaterThan(0); }
    }
    // The existing weapons are as they were.
    expect(WEAPONS.covenant_plasma_lance.damage).toBe(1400);
    expect(WEAPONS.covenant_heavy_lance.damage).toBe(3600);
    expect(WEAPONS.covenant_plasma_torpedo.damage).toBe(1500);
    expect(WEAPONS.crossover_point_defence.damage).toBe(45);
  });

  it('the projector comes in five sizes, each heavier and longer-reaching than the one below', () => {
    const sizes = ['covenant_light_lance', 'covenant_plasma_lance', 'covenant_cruiser_lance', 'covenant_heavy_lance', 'covenant_super_lance'].map((id) => WEAPONS[id]);
    const perMinute = (w: typeof sizes[number]): number => w.damage * (w.beamDuration ?? 0) / w.cooldown * 60;
    for (let i = 1; i < sizes.length; i++) {
      expect(perMinute(sizes[i]), sizes[i].id).toBeGreaterThan(perMinute(sizes[i - 1]) * 1.4);
      expect(sizes[i].range, sizes[i].id).toBeGreaterThan(sizes[i - 1].range);
    }
    for (const w of sizes) { expect(w.kind).toBe('thanix'); expect(w.projectileSpeed).toBe(Infinity); expect(w.beamDuration).toBeGreaterThan(1); expect(w.arc).toBeLessThanOrEqual(20); }
    // Who carries which.
    const carries = (cls: string, weapon: string): number => SHIP_CLASSES[cls].hardpoints.filter((h) => h.weaponId === weapon).reduce((n, h) => n + h.count, 0);
    expect(carries('covenant_thurifer', 'covenant_light_lance')).toBe(1);
    expect(carries('covenant_lector', 'covenant_light_lance')).toBe(1);
    expect(carries('covenant_ostiary', 'covenant_light_lance')).toBe(1);
    expect(carries('covenant_cantor', 'covenant_plasma_lance')).toBe(1);
    expect(carries('covenant_exarch', 'covenant_cruiser_lance')).toBe(2);
    expect(carries('covenant_cathedra', 'covenant_super_lance')).toBe(2);
    expect(carries('covenant_cathedra', 'covenant_heavy_lance')).toBe(2);
    for (const id of ['covenant_light_lance', 'covenant_plasma_lance', 'covenant_cruiser_lance', 'covenant_heavy_lance']) expect(carries('covenant_cathedra', 'covenant_super_lance') > 0 && WEAPONS.covenant_super_lance.damage > WEAPONS[id].damage, id).toBe(true);
  });

  it('the pulse laser is point defence, the turret a medium-range gun, the fighter armed for both kinds of target', () => {
    const pulse = WEAPONS.covenant_pulse_laser, shared = WEAPONS.crossover_point_defence, turret = WEAPONS.covenant_plasma_cannon;
    expect(pulse.kind).toBe('gardian');
    expect(pulse.antiSmall).toBe(true);
    expect(pulse.arc).toBe(360);
    expect(pulse.burst).toEqual({ shots: 6, recovery: 2.2 });
    // Shorter bursts than the shared battery, and about the same over a minute: within a tenth of it.
    const overAMinute = (w: typeof pulse): number => w.damage * w.burst!.shots / (w.burst!.shots * w.cooldown + w.burst!.recovery) * 60;
    expect(pulse.burst!.shots).toBeLessThan(shared.burst!.shots);
    expect(Math.abs(overAMinute(pulse) / overAMinute(shared) - 1)).toBeLessThan(0.1);
    // The turret: an unguided bolt with a wide arc, shorter-ranged than any ship's projector but the corvette's.
    expect(turret.kind).toBe('mass_accelerator');
    expect(Number.isFinite(turret.projectileSpeed)).toBe(true);
    expect(turret.antiSmall).toBe(false);
    expect(turret.arc).toBeGreaterThan(180);
    expect(turret.range).toBeLessThan(WEAPONS.covenant_plasma_lance.range);
    expect(turret.range).toBeGreaterThan(WEAPONS.covenant_plasma_lance.range * 0.6);
    // Every hull carries turrets and pulse lasers; the destroyer and the two largest carry the existing plasma torpedo.
    const count = (cls: string, weapon: string): number => SHIP_CLASSES[cls].hardpoints.filter((h) => h.weaponId === weapon).reduce((n, h) => n + h.count, 0);
    for (const id of HULLS) { expect(count(id, 'covenant_plasma_cannon'), id).toBeGreaterThanOrEqual(2); expect(count(id, 'covenant_pulse_laser'), id).toBeGreaterThanOrEqual(2); }
    expect([count('covenant_lector', 'covenant_plasma_torpedo'), count('covenant_exarch', 'covenant_plasma_torpedo'), count('covenant_cathedra', 'covenant_plasma_torpedo')]).toEqual([2, 4, 6]);
    // The fighter: guns for small craft, two guided charges for hulls.
    const guns = WEAPONS.covenant_fighter_plasma, charge = WEAPONS.covenant_fighter_charge;
    expect(guns.antiSmall).toBe(true);
    expect(charge.kind).toBe('missile');
    expect(charge.magazine).toBe(2);
    expect(charge.antiCapital).toBe(true);
    expect(SHIP_CLASSES.covenant_votary.hardpoints.map((h) => h.weaponId)).toEqual(['covenant_fighter_plasma', 'covenant_fighter_charge']);
  });
});

describe('the models', () => {
  const box = (id: string): THREE.Box3 => new THREE.Box3().setFromObject(getShipTemplate(id).group);
  const size = (id: string): THREE.Vector3 => box(id).getSize(new THREE.Vector3());
  const meshes = (id: string): THREE.Mesh[] => getShipTemplate(id).group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
  const triangles = (id: string): number => meshes(id).reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0);
  /** Every vertex of a model's meshes of the names given (all of them by default), in shares of its length. */
  const points = (id: string, names?: string[]): THREE.Vector3[] => {
    const L = getShipTemplate(id).lengthUnits, out: THREE.Vector3[] = [];
    for (const m of meshes(id)) {
      if (names && !names.includes(m.name)) continue;
      const p = m.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).divideScalar(L));
    }
    return out;
  };
  /** Signed volume of a triangle soup: positive when its faces wind outward. */
  const volume = (geometry: THREE.BufferGeometry): number => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.getAttribute('position');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let v = 0;
    for (let i = 0; i < p.count; i += 3) v += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2))) / 6;
    return v;
  };

  it.each(HULLS)('%s: five meshes at its class length, sound geometry, drives at the stern, a muzzle on the hull', (id) => {
    expect(hasModel(id)).toBe(true);
    const ship = getShipTemplate(id), cls = SHIP_CLASSES[id], L = cls.lengthM.value / 100;
    expect(ship.lengthUnits).toBeCloseTo(L, 9);
    expect(size(id).z).toBeCloseTo(L, 4);
    expect(meshes(id).map((m) => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    for (const m of meshes(id)) {
      for (const key of ['position', 'normal']) expect(Array.from(m.geometry.getAttribute(key).array).every(Number.isFinite), `${id} ${m.name} ${key}`).toBe(true);
      expect(m.geometry.getAttribute('position').count, `${id} ${m.name}`).toBeLessThan(20000);
      // Faces outward on the whole: a mesh turned inside out has a negative volume.
      expect(volume(m.geometry), `${id} ${m.name}`).toBeGreaterThan(0);
    }
    // Measured 3,800 to 14,000 triangles: of the order of the hulls the faction had (7,500 and 9,000).
    expect(triangles(id)).toBeGreaterThan(2500);
    expect(triangles(id)).toBeLessThan(16000);
    expect(ship.engineNodes.length).toBeGreaterThanOrEqual(3);
    const around = box(id).clone().expandByScalar(L * 0.005);
    for (const node of ship.engineNodes) { expect(around.containsPoint(node), id).toBe(true); expect(node.z, id).toBeLessThan(-L * 0.3); }
    expect(around.containsPoint(ship.muzzle!)).toBe(true);
    expect(ship.muzzle!.z).toBeGreaterThan(0);
    expect(ship.glowScales).toHaveLength(ship.engineNodes.length);
  });

  it.each(HULLS)('%s: every weapon it has is drawn, where its hardpoint is', (id) => {
    getShipTemplate(id);
    const drawn = COVENANT_EXPANSION_MOUNTS[id], cls = SHIP_CLASSES[id], L = cls.lengthM.value;
    const key = (m: { weaponId: string; at?: number[]; offset?: number[]; facing: number; count: number }): string => `${m.weaponId} ${(m.at ?? m.offset)!.join(',')} ${m.facing} ${m.count}`;
    // The class's hardpoints are exactly the features the model draws: same weapon, same place to the metre, same bearing, same number.
    expect(cls.hardpoints.map(key).sort()).toEqual(drawn.map(key).sort());
    const all = points(id), lit = points(id, ['engine', 'windows']), around = new THREE.Box3().setFromPoints(all).expandByScalar(0.005);
    for (const mount of cls.hardpoints) {
      const at = new THREE.Vector3(...mount.offset).divideScalar(L);
      expect(around.containsPoint(at), key(mount)).toBe(true);
      // Something is drawn there: geometry within a fiftieth of the length, and something lit (a lens, a breech, a port).
      const nearest = (of: THREE.Vector3[]): number => of.reduce((d, v) => Math.min(d, v.distanceTo(at)), Infinity);
      expect(nearest(all), key(mount)).toBeLessThan(0.02);
      expect(nearest(lit), key(mount)).toBeLessThan(0.03);
      // Side batteries are on the side they fire to; the projectors look forward.
      if (mount.facing !== 0) expect(Math.sign(mount.offset[0]), key(mount)).toBe(Math.sign(mount.facing));
      if (WEAPONS[mount.weaponId].kind === 'thanix') expect(mount.facing).toBe(0);
    }
    // Port and starboard carry the same.
    const side = (sign: number): string[] => cls.hardpoints.filter((h) => Math.sign(h.offset[0]) === sign).map((h) => `${h.weaponId} ${Math.abs(h.offset[0])},${h.offset[1]},${h.offset[2]} ${Math.abs(h.facing)} ${h.count}`).sort();
    expect(side(1)).toEqual(side(-1));
  });

  it('each hull has its own outline', () => {
    const slice = (id: string, from: number, to: number, names = ['hull']) => {
      let half = 0, inner = Infinity, top = -Infinity, bottom = Infinity;
      for (const v of points(id, names)) if (v.z >= from && v.z < to) { half = Math.max(half, Math.abs(v.x)); inner = Math.min(inner, Math.abs(v.x)); top = Math.max(top, v.y); bottom = Math.min(bottom, v.y); }
      return { half, inner, top, bottom };
    };
    const ratio = (id: string): [number, number] => { const s = size(id); return [s.x / s.z, s.y / s.z]; };
    // The corvette: a tuning fork. Forward of the pod there is nothing on the centre line, only the two prongs.
    const fork = slice('covenant_thurifer', 0.26, 0.48);
    expect(fork.inner).toBeGreaterThan(0.05);
    expect(fork.half).toBeLessThan(0.17);
    expect(slice('covenant_thurifer', -0.3, -0.1).inner).toBeLessThan(0.03);
    // The destroyer: taller than it is broad, because of its sail, which stands over the after half.
    expect(ratio('covenant_lector')[1]).toBeGreaterThan(ratio('covenant_lector')[0] * 1.3);
    expect(slice('covenant_lector', -0.3, -0.1).top).toBeGreaterThan(slice('covenant_lector', 0.25, 0.45).top + 0.08);
    // The light cruiser: a horseshoe. Broader than half its length, and open between the horns forward.
    expect(ratio('covenant_cantor')[0]).toBeGreaterThan(0.5);
    expect(slice('covenant_cantor', 0.15, 0.45).inner).toBeGreaterThan(0.1);
    expect(slice('covenant_cantor', -0.4, -0.15).inner).toBeLessThan(0.03);
    // The heavy cruiser: three hulls abreast. Amidships (between its arches) there is hull at the centre and at each side and none between.
    const across = points('covenant_exarch', ['hull']).filter((v) => v.z > -0.05 && v.z < 0.05).map((v) => Math.abs(v.x));
    expect(across.some((x) => x < 0.07)).toBe(true);
    expect(across.some((x) => x > 0.14)).toBe(true);
    expect(across.some((x) => x > 0.075 && x < 0.125)).toBe(false);
    // And the arches join them: fore and aft of that there is hull in the gap.
    expect(points('covenant_exarch', ['hull']).some((v) => v.z > 0.06 && v.z < 0.18 && Math.abs(v.x) > 0.085 && Math.abs(v.x) < 0.12)).toBe(true);
    // The light carrier: a gateway. A narrow neck forward, a broad roof aft that stands above the neck, and room under the roof beside the spine.
    const neck = slice('covenant_ostiary', 0.2, 0.47), hall = slice('covenant_ostiary', -0.32, -0.02);
    expect(neck.half).toBeLessThan(0.06);
    expect(hall.half).toBeGreaterThan(0.15);
    expect(hall.top).toBeGreaterThan(neck.top + 0.03);
    // The dark racks hang between spine and wall, with their lights under them.
    expect(points('covenant_ostiary', ['windows']).filter((v) => Math.abs(v.x) > 0.06 && Math.abs(v.x) < 0.13 && v.z < 0 && v.z > -0.36).length).toBeGreaterThan(100);
    // The supercarrier: a broad leaf, far broader forward of amidships than at the stern, with two tails, a keel below forward and a sail above aft.
    const leaf = slice('covenant_cathedra', -0.05, 0.1), stern = slice('covenant_cathedra', -0.5, -0.44);
    expect(leaf.half).toBeGreaterThan(0.18);
    expect(stern.inner).toBeGreaterThan(0.07);
    expect(stern.half).toBeLessThan(leaf.half * 0.6);
    expect(slice('covenant_cathedra', 0.05, 0.25).bottom).toBeLessThan(slice('covenant_cathedra', -0.4, -0.25).bottom - 0.05);
    expect(slice('covenant_cathedra', -0.35, -0.15).top).toBeGreaterThan(slice('covenant_cathedra', 0.15, 0.35).top + 0.05);
    // A lit canyon between its shells: lights in the core's rim on both sides, amidships.
    const hangars = points('covenant_cathedra', ['windows']).filter((v) => Math.abs(v.y - box('covenant_cathedra').getCenter(new THREE.Vector3()).y / 144) < 0.03 && Math.abs(v.x) > 0.12);
    expect(hangars.some((v) => v.x > 0)).toBe(true);
    expect(hangars.some((v) => v.x < 0)).toBe(true);
    // And no two of them could be taken for each other by their proportions alone.
    for (let i = 0; i < HULLS.length; i++) for (let j = 0; j < i; j++) {
      const a = ratio(HULLS[i]), b = ratio(HULLS[j]);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${HULLS[i]} and ${HULLS[j]}`).toBeGreaterThan(0.02);
    }
  });

  it('they are in the fleet’s own colours, not the indigo of the two hulls it had, and carry no armour plating', () => {
    const colour = (id: string, mesh: string): THREE.Color => ((getShipTemplate(id).group.getObjectByName(mesh) as THREE.Mesh).material as THREE.MeshStandardMaterial).color;
    for (const id of ALL) {
      const hull = colour(id, 'hull'), old = colour('covenant_ccs', 'hull');
      // Green over blue, where the older hulls are blue over green; and one palette for all six.
      expect(hull.g, id).toBeGreaterThan(hull.b);
      expect(old.b).toBeGreaterThan(old.g);
      expect(hull.getHex(), id).toBe(colour('covenant_thurifer', 'hull').getHex());
      expect(colour(id, 'accent').r, id).toBeGreaterThan(colour(id, 'accent').b);
    }
    // The registry lays plates on other navies' hulls as a mesh of their own; this faction's shells stay smooth.
    for (const id of HULLS) expect(getShipTemplate(id).group.children.map((c) => c.name).sort(), id).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
  });

  it('the fighter is held to what every piloted fighter is: a winged craft of its length, faces outward, in few triangles, nothing lit but its drive and guns', () => {
    const ship = getShipTemplate(FIGHTER), s = size(FIGHTER), L = ship.lengthUnits;
    // Drawn, like every fighter, at twice its class's length.
    expect(L * 100).toBeCloseTo(SHIP_CLASSES[FIGHTER].lengthM.value * 2, 6);
    for (const m of meshes(FIGHTER)) {
      expect(volume(m.geometry), m.name).toBeGreaterThan(0);
      expect(['hull', 'hullDark', 'accent', 'engine']).toContain(m.name);
    }
    expect(meshes(FIGHTER).map((m) => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark']);
    expect(triangles(FIGHTER)).toBeGreaterThan(180);
    expect(triangles(FIGHTER)).toBeLessThanOrEqual(520);
    expect(s.z).toBeGreaterThan(L * 0.98);
    expect(s.z).toBeLessThan(L * 1.04);
    expect(s.x / s.z).toBeGreaterThan(0.45);
    expect(s.x / s.z).toBeLessThan(0.85);
    expect(s.y / s.z).toBeLessThan(0.42);
    expect(ship.engineNodes.length).toBeGreaterThanOrEqual(1);
    for (const node of ship.engineNodes) expect(node.z).toBeLessThan(-L * 0.48);
    expect(ship.muzzle?.z).toBeCloseTo(L / 2, 6);
    // Its wings droop: their tips are below the fuselage's underside, with a cannon on each.
    const dark = points(FIGHTER, ['hullDark']);
    expect(dark.some((v) => v.x > 0.26 && v.y < -0.05)).toBe(true);
    expect(dark.some((v) => v.x < -0.26 && v.y < -0.05)).toBe(true);
    // Its own silhouette among the fighters.
    for (const other of ['alliance_fighter', 'turian_fighter', 'salarian_fighter', 'cerberus_fighter', 'geth_fighter', 'quarian_fighter', 'asari_fighter']) {
      const o = size(other);
      expect(Math.hypot(s.x / s.z - o.x / o.z, s.y / s.z - o.y / o.z), other).toBeGreaterThan(0.02);
    }
  });
});

describe('the weapons, fired', () => {
  it('a pulse laser fires in bursts of six and rests between them; it shoots plasma torpedoes down', () => {
    // A battlecruiser's torpedoes come in on two corvettes for as long as the fight lasts.
    const sim = battle({ covenant_thurifer: 2 }, 'covenant', { covenant_ccs: 1 }, 5);
    const shots = new Map<string, number[]>(), mine = new Set(sim.ships.filter((s) => s.side === 'A').map((s) => s.id));
    let shotDown = 0;
    sim.onEvent = (e: BattleEvent) => {
      if (e.type === 'weapon_fired' && e.weaponId === 'covenant_pulse_laser') { const k = `${e.shipId}:${e.weaponIndex}`; shots.set(k, [...(shots.get(k) ?? []), e.t]); }
      if (e.type === 'missile_intercepted' && mine.has(e.interceptorId)) shotDown++;
    };
    fought(sim, 120);
    expect(shotDown).toBeGreaterThan(3);
    const runs: number[] = [], rests: number[] = [];
    for (const times of shots.values()) {
      let run = 1;
      for (let i = 1; i < times.length; i++) {
        const gap = times[i] - times[i - 1];
        // Within a burst the mount fires every 0.4 s or so; anything over 2 s is the rest after six.
        if (gap < 2) run++; else { runs.push(run); rests.push(gap); run = 1; }
        expect(gap).toBeGreaterThan(0.3);
      }
      runs.push(run);
    }
    expect(runs.length).toBeGreaterThan(4);
    expect(Math.max(...runs)).toBe(6);
    for (const rest of rests) expect(rest).toBeGreaterThanOrEqual(2.2 - 1e-6);
  });

  it('a plasma cannon throws unguided bolts, and a bolt that strikes a shielded hull is partly stopped and partly through', () => {
    const sim = battle({ covenant_cantor: 2 }, 'covenant', { covenant_ccs: 1 }, 2);
    let bolts = 0, both = 0, strikes = 0;
    const seen = new Set<number>();
    sim.onEvent = (e: BattleEvent) => {
      if (e.type !== 'projectile_impact' || e.weaponId !== 'covenant_plasma_cannon') return;
      strikes++;
      if (e.barrierDamage > 0 && e.hullDamage > 0) { both++; expect(e.barrierDamage).toBeLessThan(e.damage * 0.5); }
    };
    for (let i = 0; i < 400 && !sim.finished; i++) {
      sim.step();
      for (const p of sim.projectiles) if (p.weapon.id === 'covenant_plasma_cannon' && !seen.has(p.id)) {
        seen.add(p.id); bolts++;
        // Unguided: it flies straight at the speed its entry gives (compressed with the battlespace), and it is not a missile.
        expect(Math.hypot(p.vel.x, p.vel.y, p.vel.z)).toBeCloseTo(p.weapon.projectileSpeed, 6);
      }
    }
    expect(sim.missiles.every((m) => m.weapon.id !== 'covenant_plasma_cannon')).toBe(true);
    expect(bolts).toBeGreaterThan(20);
    expect(strikes).toBeGreaterThan(8);
    expect(both).toBeGreaterThan(4);
  });

  it('each size of projector burns for the time its entry gives, and the supercarrier’s is the heaviest thing the fleet fires', () => {
    const sim = battle({ covenant_cathedra: 1, covenant_exarch: 1, covenant_thurifer: 1 }, 'imperium', { imperium_lunar: 1 }, 4, 70);
    const burning = new Map<string, number>(), longest = new Map<string, number>(), fired = new Set<string>();
    sim.onEvent = (e: BattleEvent) => { if (e.type === 'weapon_fired') fired.add(e.weaponId); };
    const dt = (() => { const t = sim.time; sim.step(); return sim.time - t; })();
    for (let i = 0; i < 1500 && !sim.finished; i++) {
      sim.step();
      for (const s of sim.ships) for (const w of s.weapons) {
        if (w.def.kind !== 'thanix' || s.side !== 'A') continue;
        const k = `${s.id}:${w.index}`;
        if (w.beamRemaining > 0) burning.set(k, (burning.get(k) ?? 0) + dt);
        else if (burning.get(k)) { longest.set(w.def.id, Math.max(longest.get(w.def.id) ?? 0, burning.get(k)!)); burning.set(k, 0); }
      }
    }
    for (const id of ['covenant_light_lance', 'covenant_cruiser_lance', 'covenant_heavy_lance', 'covenant_super_lance']) {
      expect(fired.has(id), id).toBe(true);
      // To within two ticks of the entry's burn (a burn that lost its target is cut short, so the longest is taken).
      expect(Math.abs((longest.get(id) ?? 0) - WEAPONS[id].beamDuration!), id).toBeLessThan(dt * 2 + 1e-6);
    }
    const lunar = sim.ships.find((s) => s.classId === 'imperium_lunar')!;
    expect(lunar.stats.damageTaken).toBeGreaterThan(0);
    for (const w of Object.values(WEAPONS)) if (w.id.startsWith('covenant_') && w.id !== 'covenant_super_lance') expect(WEAPONS.covenant_super_lance.damage * WEAPONS.covenant_super_lance.beamDuration!, w.id).toBeGreaterThan(w.damage * (w.beamDuration ?? 1));
  });

  it('the supercarrier launches its sixty fighters; a fighter has two charges a sortie and its guns', () => {
    // Against a hull that lasts: the supercarrier's projectors finish three cruisers before a fighter has reached them.
    const sim = battle({ covenant_cathedra: 1 }, 'imperium', { imperium_lunar: 1 }, 4, 90);
    const carrier = sim.ships.find((s) => s.classId === 'covenant_cathedra')!;
    let launched = 0, depleted = 0;
    const charges = new Map<string, number>(), rearmed = new Set<string>(), fired = new Set<string>();
    sim.onEvent = (e: BattleEvent) => {
      if (e.type === 'fighters_launched' && e.carrierId === carrier.id) launched++;
      if (e.type === 'weapon_fired' && e.weaponId === 'covenant_fighter_charge' && !rearmed.has(e.shipId)) charges.set(e.shipId, (charges.get(e.shipId) ?? 0) + 1);
      if (e.type === 'weapon_fired' && sim.getShip(e.shipId)?.classId === FIGHTER) fired.add(e.weaponId);
      if (e.type === 'fighter_rearmed') rearmed.add(e.shipId);
      if (e.type === 'ammunition_depleted' && e.weaponId === 'covenant_fighter_charge') depleted++;
    };
    while (!sim.finished && sim.time < 150) sim.step();
    const craft = sim.ships.filter((s) => s.classId === FIGHTER);
    expect(craft).toHaveLength(60);
    expect(launched).toBeGreaterThan(0);
    for (const f of craft) { expect(f.carrierId).toBe(carrier.id); expect(f.side).toBe('A'); expect(f.role).toBe('fighter'); }
    // Before it has been back to rearm, no fighter fires more charges than its magazine holds.
    expect(charges.size).toBeGreaterThan(10);
    for (const n of charges.values()) expect(n).toBeLessThanOrEqual(2);
    expect(depleted).toBeGreaterThan(5);
    expect(fired.has('covenant_fighter_charge')).toBe(true);
    // The charges are missiles on their way, or have struck: the cruiser has been hurt by the wing.
    expect(craft.reduce((n, f) => n + f.stats.damageDealt, 0)).toBeGreaterThan(1000);
    // Its guns are for small craft: against two carriers' wings they fire, and they kill.
    const dogfight = battle({ covenant_cathedra: 1 }, 'turian', { turian_praetor: 2 }, 4, 90);
    let bursts = 0;
    dogfight.onEvent = (e: BattleEvent) => { if (e.type === 'weapon_fired' && e.weaponId === 'covenant_fighter_plasma') bursts++; };
    while (!dogfight.finished && dogfight.time < 120) dogfight.step();
    expect(bursts).toBeGreaterThan(50);
    expect(dogfight.ships.filter((s) => s.classId === FIGHTER).reduce((n, f) => n + f.stats.kills, 0)).toBeGreaterThan(0);
  });
});

describe('fleets of them fight', () => {
  it('a battle with every new class in it runs to an end without a number going bad, the same every time', () => {
    const run = (): { text: string; sim: BattleSimulation } => {
      const sim = battle({ covenant_cathedra: 1, covenant_ostiary: 1, covenant_exarch: 1, covenant_cantor: 2, covenant_lector: 2, covenant_thurifer: 3 }, 'unsc', { unsc_infinity: 3, unsc_marathon: 8 }, 7, 80);
      let bad = 0;
      for (let i = 0; !sim.finished && sim.time < 900; i++) { sim.step(); if (i % 20 === 0) for (const s of sim.ships) if (!sound(s)) bad++; }
      for (const s of sim.ships) if (!sound(s)) bad++;
      expect(bad).toBe(0);
      return { sim, text: sim.ships.map((s) => `${s.classId}:${s.alive ? s.hull.toFixed(2) : 'x'}`).join(' ') + ` ${winner(sim)} ${sim.time.toFixed(2)}` };
    };
    const first = run();
    expect(first.sim.finished).toBe(true);
    expect(['A', 'B']).toContain(winner(first.sim));
    for (const id of ALL) expect(first.sim.ships.some((s) => s.classId === id), id).toBe(true);
    // Both sides took losses: neither fleet was a spectator.
    for (const side of ['A', 'B']) expect(first.sim.ships.some((s) => s.side === side && s.role !== 'fighter' && !s.alive), side).toBe(true);
    expect(run().text).toBe(first.text);
  });

  /*
   * Sizing, as measured (docs/apex/expansion-20261218/COVENANT.md has every battle). These pin the measured
   * relationships loosely, over four seeds each, so that a change which makes a class a walkover or useless shows.
   */
  const seeds = [1, 2, 3, 4];
  const wins = (a: Counts, fb: string, b: Counts): number => seeds.filter((seed) => winner(fought(battle(a, fb, b, seed))) === 'A').length;

  it('the corvette: three do not beat a battlecruiser, four do', () => {
    expect(wins({ covenant_thurifer: 3 }, 'covenant', { covenant_ccs: 1 })).toBeLessThanOrEqual(1);
    expect(wins({ covenant_thurifer: 4 }, 'covenant', { covenant_ccs: 1 })).toBeGreaterThanOrEqual(3);
  });

  it('the destroyer: a pair and a battlecruiser hurt each other badly, and a single one loses to it', () => {
    for (const seed of seeds) {
      const sim = fought(battle({ covenant_lector: 2 }, 'covenant', { covenant_ccs: 1 }, seed));
      const lectors = sim.ships.filter((s) => s.side === 'A'), ccs = sim.ships.find((s) => s.side === 'B')!;
      // Whoever wins, the pair has lost at least a quarter of its hull and the battlecruiser at least half of its own.
      expect(lectors.reduce((n, s) => n + s.hull, 0) / lectors.reduce((n, s) => n + s.maxHull, 0), `seed ${seed}`).toBeLessThan(0.75);
      expect(ccs.hull / ccs.maxHull, `seed ${seed}`).toBeLessThan(0.5);
    }
    expect(wins({ covenant_lector: 1 }, 'covenant', { covenant_ccs: 1 })).toBe(0);
  });

  it('the cruisers: a light cruiser and a battlecruiser are a match; a heavy cruiser beats one and is a match for two', () => {
    for (const seed of seeds) {
      // Whichever of the two is left has less than two thirds of its hull.
      const sim = fought(battle({ covenant_cantor: 1 }, 'covenant', { covenant_ccs: 1 }, seed)), left = sim.ships.filter((s) => s.alive);
      expect(left).toHaveLength(1);
      expect(left[0].hull / left[0].maxHull, `seed ${seed}`).toBeLessThan(0.67);
    }
    expect(wins({ covenant_exarch: 1 }, 'covenant', { covenant_ccs: 1 })).toBe(4);
    const against = wins({ covenant_exarch: 1 }, 'covenant', { covenant_ccs: 2 });
    expect(against).toBeGreaterThanOrEqual(1);
    expect(against).toBeLessThanOrEqual(3);
  });

  it('the light carrier: it launches its twenty-four, beats a battlecruiser with them, and a pair of it loses to a heavy cruiser', () => {
    const sim = battle({ covenant_ostiary: 1 }, 'covenant', { covenant_ccs: 1 }, 2, 70);
    for (let i = 0; i < 400; i++) sim.step();
    const carrier = sim.ships.find((s) => s.classId === 'covenant_ostiary')!, craft = sim.ships.filter((s) => s.classId === FIGHTER);
    expect(craft).toHaveLength(24);
    for (const f of craft) expect(f.carrierId).toBe(carrier.id);
    expect(wins({ covenant_ostiary: 1 }, 'covenant', { covenant_ccs: 1 })).toBeGreaterThanOrEqual(3);
    expect(wins({ covenant_ostiary: 2 }, 'covenant', { covenant_exarch: 1 })).toBeLessThanOrEqual(1);
  });

  it('the supercarrier: it beats an assault carrier every time, and five Infinity-class ships beat it', () => {
    expect(wins({ covenant_cathedra: 1 }, 'covenant', { covenant_cas: 1 })).toBe(4);
    for (const seed of seeds) {
      const sim = fought(battle({ covenant_cathedra: 1 }, 'unsc', { unsc_infinity: 5 }, seed, 80, 1200), 1200);
      expect(winner(sim), `seed ${seed}`).toBe('B');
      // Not for nothing: it takes at least two of the five with it.
      expect(sim.ships.filter((s) => s.classId === 'unsc_infinity' && !s.alive).length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
    }
  });
});
