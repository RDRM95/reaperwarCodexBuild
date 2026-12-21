import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS } from '@/data/weapons';
import type { WeaponDef, WeaponSignature } from '@/data/types';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation, SIM_DT } from '@/simulation/battle';
import {
  CHARGE_LEAD, MAC_HEAVY, MASS_EFFECT_WEAPON_COLOURS, PROJECTOR_CORE, SIGNATURE_LOOKS, TRACER_SLUG, chargeShare, colourDistance, macRound, missileAge, plasmaBoltSize,
  plasmaTorpedoSize, projectorProfile, projectorWeight, pulseLit, shieldStyle, tracerSize,
} from '@/rendering/visualWeight';
import { energyShieldLight } from '@/rendering/barriers';
import type { BeamDraw, EffectsSystem as Effects, FlightDraw } from '@/rendering/effects';
import { AudioEngine, SIGNATURE_SOUNDS, measureSound, signatureCues, spaceOf, type SoundId } from '@/audio/engine';

/**
 * Owner's request, 18 Dec 2026: "Halo Ships, shape, references, weapons, unique sounds, and weapons effect as its
 * totally different universe to mass effect".
 *
 * A UNSC MAC round was drawn and heard as a Mass Effect mass accelerator's, a Covenant energy projector as a blue
 * Thanix stream, a plasma torpedo as a disruptor torpedo. A weapon may now carry a signature (data/types.ts), and
 * one that does is drawn and heard as its own family's. These tests hold each signature to what it is said to be,
 * and to being measurably unlike the Mass Effect weapon it used to pass for. Nothing here listens to a sound or
 * looks at a picture: the browser test (e2e/weapon-signatures.spec.ts) renders both and measures them.
 */
const ALL: WeaponSignature[] = ['mac', 'archer', 'plasma_torpedo', 'energy_projector', 'pulse_laser', 'plasma_cannon', 'javelin', 'overload'];
const KM = 10;

describe('a signature is the view\'s and the sound\'s affair, never the simulation\'s', () => {
  it('the catalogue\'s weapons from other navies carry their signatures, and no Mass Effect gun carries a foreign one', () => {
    expect(WEAPONS.unsc_mac.signature).toBe('mac');
    expect(WEAPONS.unsc_super_mac.signature).toBe('mac');
    expect(WEAPONS.unsc_archer.signature).toBe('archer');
    expect(WEAPONS.covenant_plasma_lance.signature).toBe('energy_projector');
    expect(WEAPONS.covenant_heavy_lance.signature).toBe('energy_projector');
    expect(WEAPONS.covenant_plasma_torpedo.signature).toBe('plasma_torpedo');
    for (const id of ['alliance_dn_main', 'alliance_cruiser_main', 'thanix_frigate', 'reaper_capital_beam', 'disruptor_torpedo', 'gardian_laser'])
      if (WEAPONS[id]) expect(WEAPONS[id].signature, id).toBeUndefined();
    for (const w of Object.values(WEAPONS)) if (w.signature) expect(ALL, w.id).toContain(w.signature);
  });

  it('a battle is fought the same whether its weapons carry signatures or not', () => {
    const fight = (strip: boolean) => {
      const sim = new BattleSimulation(buildCustomBattle({ seed: 5, rulesId: 'multiverse_crossover', environment: 'deep_space', startingDistanceKm: 40, maxDuration: 120,
        sideA: { faction: 'unsc', name: 'A', formation: 'line_abreast', counts: { unsc_marathon: 3 } }, sideB: { faction: 'covenant', name: 'B', formation: 'line_abreast', counts: { covenant_ccs: 2 } } }));
      let signed = 0;
      for (const s of sim.ships) for (const w of s.weapons) { if (w.def.signature) signed++; if (strip) w.def = { ...w.def, signature: undefined }; }
      while (sim.time < 40 && !sim.finished) sim.step();
      return { signed, state: sim.ships.map((s) => [s.hull, s.barriers, s.pos.x, s.pos.z, s.stats.shotsFired]) };
    };
    const kept = fight(false), stripped = fight(true);
    expect(kept.signed).toBeGreaterThan(10);
    expect(stripped.state).toEqual(kept.state);
    for (const row of kept.state) for (const v of row) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('each signature has its own colours, measurably not Mass Effect\'s', () => {
  it('every signature has a look, and the looks are plainly different colours from one another', () => {
    expect(Object.keys(SIGNATURE_LOOKS).sort()).toEqual([...ALL].sort());
    // ΔE*ab of 20 is two plainly different colours (about 2 is the least the eye can tell). The nearest pair is a
    // projector's edge and a plasma cannon's bolt, the same navy's two kinds of fire, at 22; no other pair is under 30.
    for (const a of ALL) for (const b of ALL) if (a < b) expect(colourDistance(SIGNATURE_LOOKS[a].colour, SIGNATURE_LOOKS[b].colour), `${a} and ${b}`).toBeGreaterThan(20);
    const near = ALL.flatMap((a) => ALL.filter((b) => a < b).map((b) => [a, b, colourDistance(SIGNATURE_LOOKS[a].colour, SIGNATURE_LOOKS[b].colour)] as const)).filter(([, , d]) => d < 29);
    expect(near.map(([a, b]) => `${a}/${b}`)).toEqual(['energy_projector/plasma_cannon']);
    expect(colourDistance(0x000000, 0xffffff)).toBeCloseTo(100, 0);
    expect(colourDistance(0x123456, 0x123456)).toBe(0);
  });

  it('each is far from the Mass Effect weapon it used to be drawn as', () => {
    const me = MASS_EFFECT_WEAPON_COLOURS, look = SIGNATURE_LOOKS;
    // Measured (ΔE*ab): a MAC's sheath from a slug's amber 41; a plasma torpedo from a disruptor torpedo 95; a
    // projector's edge from a Thanix stream 58 and from a Reaper's beam 114; a pulse laser from a GARDIAN trace 58;
    // a plasma cannon from a slug 145, from a Thanix stream 61 and from the two lance colours 74 and 52; an overload
    // torpedo's glow from a disruptor torpedo 30; an Archer's motor from a slug 35 and from a torpedo 44.
    expect(colourDistance(look.mac.colour, me.slug)).toBeGreaterThan(35);
    expect(colourDistance(look.plasma_torpedo.colour, me.torpedo)).toBeGreaterThan(85);
    expect(colourDistance(look.energy_projector.colour, me.thanix)).toBeGreaterThan(50);
    expect(colourDistance(look.energy_projector.colour, me.reaperBeam)).toBeGreaterThan(100);
    expect(colourDistance(look.pulse_laser.colour, me.gardian)).toBeGreaterThan(50);
    expect(colourDistance(look.plasma_cannon.colour, me.slug)).toBeGreaterThan(100);
    expect(colourDistance(look.plasma_cannon.colour, me.thanix)).toBeGreaterThan(50);
    expect(colourDistance(look.plasma_cannon.colour, me.lance)).toBeGreaterThan(60);
    expect(colourDistance(look.plasma_cannon.colour, me.heavyLance)).toBeGreaterThan(45);
    expect(colourDistance(look.overload.colour, me.torpedo)).toBeGreaterThan(25);
    // The slug went from amber to a pale blue-white on 21 Dec 2026 (the owner asked for the games' own look), which
    // brought an Archer's white-hot motor nearer to it: 27 measured, still plainly a different colour.
    expect(colourDistance(look.archer.colour, me.slug)).toBeGreaterThan(22);
    expect(colourDistance(look.archer.colour, me.torpedo)).toBeGreaterThan(38);
    expect(me.slug).toBe(TRACER_SLUG);
    // The Javelin is Mass Effect's own disruptor torpedo and is drawn as one: its launch is what is its own.
    expect(look.javelin.colour).toBe(me.torpedo);
  });
});

describe('the shapes', () => {
  it('a MAC round is a short thick bar where a Mass Effect slug is a long thin streak, and grows with the gun', () => {
    const cruiser = macRound(WEAPONS.unsc_mac.damage), slug = tracerSize(WEAPONS.unsc_mac.damage);
    // A slug of the same weight is drawn a tenth of its width figure across, and its length is its speed's.
    const slugAcross = slug.width * 0.1, slugLong = Math.max(1.5, WEAPONS.unsc_mac.projectileSpeed * KM * 0.06) * slug.length;
    expect(cruiser.core.width / slugAcross).toBeGreaterThan(3);
    expect(slugLong / cruiser.core.length).toBeGreaterThan(5);
    expect(cruiser.core.length / cruiser.core.width).toBeLessThan(12);
    expect(cruiser.wake.length).toBeGreaterThan(cruiser.core.length * 5);
    const ladder = [800, 2600, 11000, 12000].map((d) => macRound(d).core.width);
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeGreaterThan(ladder[i - 1]);
    expect(macRound(800).core.width).toBeCloseTo(0.3, 6);
    expect(macRound(1e9).core.width).toBeCloseTo(0.6, 6);
    expect(macRound(0).core.width).toBeCloseTo(0.3, 6);
    expect(MAC_HEAVY).toBeGreaterThan(WEAPONS.unsc_mac.damage);
    expect(MAC_HEAVY).toBeLessThanOrEqual(WEAPONS.unsc_super_mac.damage);
  });

  it('a plasma torpedo swells over its first seconds and pulses; a turret\'s bolt is smaller', () => {
    const at = (age: number, clock = 0) => plasmaTorpedoSize(1500, age, clock, 0);
    expect(at(0)).toBeCloseTo(1.4 * 0.55, 6);
    expect(at(2.5)).toBeCloseTo(1.4, 6);
    expect(at(60)).toBeCloseTo(1.4, 6);
    expect(at(1.2)).toBeGreaterThan(at(0.3));
    const sizes = Array.from({ length: 200 }, (_, i) => plasmaTorpedoSize(1500, 5, i * 0.01, 3));
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(1.3);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1.4 * 1.16 + 1e-9);
    // No two pulse together.
    expect(plasmaTorpedoSize(1500, 5, 1, 1)).not.toBeCloseTo(plasmaTorpedoSize(1500, 5, 1, 2), 3);
    expect(plasmaBoltSize(300)).toBeLessThan(at(2.5));
    expect(plasmaBoltSize(0)).toBeCloseTo(0.5, 6);
    expect(plasmaBoltSize(1e9)).toBeCloseTo(1.4, 6);
    // A missile's age is read from what is left of the life it was launched with.
    const torpedo = WEAPONS.covenant_plasma_torpedo, life = torpedo.range * 2.5 / torpedo.projectileSpeed + 4;
    expect(missileAge(life, torpedo)).toBe(0);
    expect(missileAge(life - 3, torpedo)).toBeCloseTo(3, 9);
    expect(missileAge(undefined, torpedo)).toBe(10);
  });

  it('an energy projector opens from a thin line, holds far heavier than a Thanix stream, and is cut off', () => {
    // The pilot line: a seventh of a second at about a fifth of its width.
    for (const age of [0, 0.05, 0.13]) { expect(projectorProfile(age, 2, 0)).toBeGreaterThan(0.1); expect(projectorProfile(age, 2, 0)).toBeLessThan(0.25); }
    // Open past full width by a quarter of a second, then settled and never far from full while it holds.
    expect(projectorProfile(0.27, 2, 0)).toBeGreaterThan(1.05);
    for (let i = 0; i < 400; i++) { const w = projectorProfile(0.5 + i * 0.004, 1, i * 0.013); expect(w).toBeGreaterThan(0.88); expect(w).toBeLessThan(1.12); }
    // Cut off: gone in its last fifteenth of a second, and nothing once it is over or before it has begun.
    expect(projectorProfile(1.9, 0.033, 0)).toBeLessThan(0.6);
    expect(projectorProfile(1.9, 0.01, 0)).toBeLessThan(0.2);
    expect(projectorProfile(2, 0, 0)).toBe(0);
    expect(projectorProfile(2, -1, 0)).toBe(0);
    expect(projectorProfile(-1, 1, 0)).toBe(0);
    expect(projectorProfile(Number.NaN, 1, 0)).toBe(0);
    expect(projectorProfile(1, Number.NaN, 0)).toBe(0);
    // A Thanix stream's core is 0.05 times its intensity (0.9) in radius.
    expect(PROJECTOR_CORE * projectorWeight(WEAPONS.covenant_plasma_lance.damage) / (0.05 * 0.9)).toBeGreaterThan(3);
    expect(projectorWeight(WEAPONS.covenant_heavy_lance.damage)).toBeGreaterThan(projectorWeight(WEAPONS.covenant_plasma_lance.damage) * 1.2);
    expect(projectorWeight(0)).toBeCloseTo(0.75, 6);
    expect(projectorWeight(1e12)).toBeCloseTo(1.35, 6);
  });

  it('a MAC and a projector charge in the last second of their reload, and let the charge go if they do not fire', () => {
    expect(CHARGE_LEAD.mac).toBeGreaterThan(0.5);
    expect(CHARGE_LEAD.energy_projector).toBeGreaterThan(CHARGE_LEAD.mac!);
    for (const s of ['archer', 'plasma_torpedo', 'javelin', 'overload', 'pulse_laser', 'plasma_cannon'] as const) expect(CHARGE_LEAD[s]).toBeUndefined();
    expect(chargeShare(5, 0.8)).toBe(0);
    expect(chargeShare(0.8, 0.8)).toBeCloseTo(0, 9);
    expect(chargeShare(0.4, 0.8)).toBeCloseTo(0.5, 9);
    expect(chargeShare(0.0001, 0.8)).toBeGreaterThan(0.99);
    expect(chargeShare(0, 0.8)).toBe(1);
    expect(chargeShare(-0.75, 0.8)).toBeCloseTo(0.5, 9);
    expect(chargeShare(-1.5, 0.8)).toBe(0);
    expect(chargeShare(-60, 0.8)).toBe(0);
    expect(chargeShare(Number.NaN, 0.8)).toBe(0);
    expect(chargeShare(0.1, 0)).toBe(0);
  });

  it('a pulse laser held as a beam is lit in pulses: fourteen a second, four tenths of the time', () => {
    let lit = 0, starts = 0, was = false;
    for (let i = 0; i < 10000; i++) { const on = pulseLit(i / 10000, 0); if (on) lit++; if (on && !was) starts++; was = on; }
    expect(lit / 10000).toBeCloseTo(0.4, 1);
    expect(starts).toBeGreaterThanOrEqual(14);
    expect(starts).toBeLessThanOrEqual(15);
    // Two emitters do not pulse together.
    let apart = 0;
    for (let i = 0; i < 1000; i++) if (pulseLit(i / 1000, 0) !== pulseLit(i / 1000, 1)) apart++;
    expect(apart).toBeGreaterThan(200);
  });

  it('an energy shield lights where it was hit and spreads; a kinetic barrier is Mass Effect\'s alone', () => {
    expect(shieldStyle('covenant')).toBe('energy');
    expect(shieldStyle('unsc')).toBe('energy');
    for (const f of ['alliance', 'turian', 'asari', 'cerberus', 'reaper', 'geth', 'imperium', 'chaos']) expect(shieldStyle(f), f).toBe('kinetic');
    // At the hit: lit at once. A third of the hull away: dark at first, lit as the patch reaches it, dark again far off.
    expect(energyShieldLight(0, 0)).toBeGreaterThan(0.95);
    expect(energyShieldLight(0.3, 0)).toBeLessThan(0.01);
    expect(energyShieldLight(0.3, 0.4)).toBeGreaterThan(energyShieldLight(0.3, 0) + 0.3);
    expect(energyShieldLight(0.9, 0.4)).toBeLessThan(0.01);
    // The front runs ahead of the patch: at its edge there is more light than the patch alone gives.
    const reach = 0.1 + 0.2 * 0.55;
    expect(energyShieldLight(reach, 0.2)).toBeGreaterThan(Math.exp(-2.2) + 0.3);
    // A shield failing is lit all over, a little.
    expect(energyShieldLight(0.9, 0.4, 1)).toBeCloseTo(0.3, 2);
    for (const d of [0, 1e-9, 5, 1e9]) for (const age of [0, 0.5, 100, -1]) expect(Number.isFinite(energyShieldLight(d, age))).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ the drawing

/** The effects system makes its textures on a canvas: there is no browser here, so it is given one that draws nothing. */
let EffectsSystem: typeof Effects;
beforeAll(async () => {
  (globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() { /* nothing */ } }), fillRect() { /* nothing */ }, fillStyle: '' }) }) };
  EffectsSystem = (await import('@/rendering/effects')).EffectsSystem;
});

interface Inside {
  tracerMesh: THREE.InstancedMesh; missileMesh: THREE.InstancedMesh; barMesh: THREE.InstancedMesh;
  sigBatch: { count: number; tints: Float32Array; centres: Float32Array; capacity: number };
  beamPool: { core: THREE.Mesh; glow: THREE.Mesh; impact: THREE.Sprite }[];
  sparks: { batch: number; life: number; vel: THREE.Vector3 }[]; puffNext: number; sparkTextures: unknown[]; softTex: unknown; fireTex: unknown; smokeTex: unknown;
  beamCoreMatProjector: THREE.MeshBasicMaterial; beamCoreMatThanix: THREE.MeshBasicMaterial; sigBoost: number;
}
const inside = (fx: Effects): Inside => fx as unknown as Inside;
const round = (signature: WeaponSignature | undefined, over: Partial<FlightDraw> = {}, damage = 2600): FlightDraw =>
  ({ id: 7, pos: { x: 1, y: 2, z: 3 }, vel: { x: 0, y: 0, z: 40 }, ttl: 2.5, weapon: { damage, projectileSpeed: 40, range: 72, signature }, ...over });
const missile = (signature: WeaponSignature | undefined, over: Partial<FlightDraw> = {}, damage = 520): FlightDraw =>
  ({ id: 9, pos: { x: 4, y: 0, z: 1 }, vel: { x: 5, y: 0, z: 1 }, ttl: 20, alive: true, weapon: { damage, projectileSpeed: 5.5, range: 65, signature }, ...over });
/** Scale of a bar: its width and its length (the matrix's columns' lengths). */
const barSize = (fx: Effects, i: number): { width: number; length: number; colour: THREE.Color } => {
  const m = new THREE.Matrix4(), s = new THREE.Vector3(), c = new THREE.Color();
  inside(fx).barMesh.getMatrixAt(i, m); s.setFromMatrixScale(m); inside(fx).barMesh.getColorAt(i, c);
  return { width: s.x, length: s.z, colour: c };
};
/** Every number the signature batches would hand the graphics card this frame. */
const drawn = (fx: Effects): number[] => {
  const x = inside(fx), out: number[] = [];
  for (let i = 0; i < x.sigBatch.count * 4; i++) out.push(x.sigBatch.tints[i], x.sigBatch.centres[i]);
  for (let i = 0; i < x.barMesh.count * 16; i++) out.push(x.barMesh.instanceMatrix.array[i]);
  for (let i = 0; i < x.barMesh.count * 3; i++) out.push(x.barMesh.instanceColor!.array[i]);
  return out;
};
/** The mean colour of the frame's signature sprites, weighted by their size and opacity. */
const spriteColour = (fx: Effects): [number, number, number] => {
  const x = inside(fx); let r = 0, g = 0, b = 0;
  for (let i = 0; i < x.sigBatch.count; i++) { const w = x.sigBatch.centres[i * 4 + 3] * x.sigBatch.tints[i * 4 + 3]; r += x.sigBatch.tints[i * 4] * w; g += x.sigBatch.tints[i * 4 + 1] * w; b += x.sigBatch.tints[i * 4 + 2] * w; }
  return [r, g, b];
};

describe('rounds in flight', () => {
  it('a Mass Effect slug is drawn as it always was: one tracer, amber, and nothing of a signature\'s', () => {
    const fx = new EffectsSystem();
    fx.setTracers([round(undefined)], 0, SIM_DT);
    fx.update(1 / 60);
    const x = inside(fx);
    expect(x.tracerMesh.count).toBe(1);
    expect(fx.signatureBars).toBe(0);
    expect(fx.signatureSprites).toBe(0);
    const c = new THREE.Color(); x.tracerMesh.getColorAt(0, c);
    expect(c.getHex()).toBe(TRACER_SLUG);
  });

  it('a MAC round is no tracer: a white-hot bar of its own size, glows for a sheath, and a wake that fades behind it', () => {
    const fx = new EffectsSystem();
    fx.setTracers([round('mac')], 0, SIM_DT);
    fx.update(1 / 60);
    expect(inside(fx).tracerMesh.count).toBe(0);
    expect(fx.signatureBars).toBe(4);
    expect(fx.signatureSprites).toBeGreaterThanOrEqual(8);
    const want = macRound(2600), core = barSize(fx, 0);
    expect(core.width).toBeCloseTo(want.core.width, 5);
    expect(core.length).toBeCloseTo(want.core.length, 5);
    // White-hot: every channel near full, and the wake's three lengths each fainter and narrower than the one ahead.
    expect(Math.min(core.colour.r, core.colour.g, core.colour.b)).toBeGreaterThan(0.7);
    const wake = [1, 2, 3].map((i) => barSize(fx, i));
    for (const part of wake) { expect(part.colour.r).toBeGreaterThan(part.colour.b * 3); expect(part.colour.r).toBeLessThan(0.2); }
    expect(wake[1].colour.r).toBeLessThan(wake[0].colour.r);
    expect(wake[2].colour.r).toBeLessThan(wake[1].colour.r);
    expect(wake[2].width).toBeLessThan(wake[0].width);
    expect(wake[0].length + wake[1].length + wake[2].length).toBeCloseTo(want.wake.length, 4);
    // The sheath is orange: the sprites are redder than they are blue.
    const [r, , b] = spriteColour(fx);
    expect(r).toBeGreaterThan(b * 2);
    // A heavier gun's round is a bigger bar.
    fx.setTracers([round('mac', {}, 11000)], 0, SIM_DT); fx.update(1 / 60);
    expect(barSize(fx, 0).width).toBeGreaterThan(core.width * 1.3);
  });

  it('its wake is never longer than the way the round has come: it does not reach back through the ship that fired it', () => {
    const fx = new EffectsSystem(), life = (72 * 1.6) / 40 + 0.5;
    fx.setTracers([round('mac', { ttl: life - 0.01 })], 0, SIM_DT);
    fx.update(1 / 60);
    // A hundredth of a second out of the muzzle: four kilometres flown, drawn forty units of wake at most. Here: 4.
    const flown = 0.01 * 40 * KM;
    expect(barSize(fx, 1).length + barSize(fx, 2).length + barSize(fx, 3).length).toBeCloseTo(flown, 4);
  });

  it('a plasma cannon\'s bolt is soft lights, blue-violet, with a tail; a pulse laser\'s is one hard dash', () => {
    const fx = new EffectsSystem();
    fx.setTracers([round('plasma_cannon', {}, 300)], 0, SIM_DT);
    fx.update(1 / 60);
    expect(inside(fx).tracerMesh.count).toBe(0);
    expect(fx.signatureBars).toBe(0);
    expect(fx.signatureSprites).toBe(6);
    const [r, g, b] = spriteColour(fx);
    expect(b).toBeGreaterThan(r * 1.5);
    expect(r).toBeGreaterThan(g);
    // The tail lies behind it: the last sprite is astern of the first (the bolt flies up the z axis).
    const centres = inside(fx).sigBatch.centres;
    expect(centres[5 * 4 + 2]).toBeLessThan(centres[2]);
    fx.setTracers([round('pulse_laser', {}, 40)], 0, SIM_DT);
    fx.update(1 / 60);
    expect(fx.signatureBars).toBe(1);
    expect(fx.signatureSprites).toBe(1);
    expect(barSize(fx, 0).width).toBeLessThan(0.1);
  });

  it('a light plasma bolt is not thinned as a fighter\'s tracer is: every one is drawn', () => {
    const fx = new EffectsSystem();
    fx.setTracers(Array.from({ length: 8 }, (_, i) => round('plasma_cannon', { id: i }, 6)), 0, SIM_DT);
    fx.update(1 / 60);
    expect(fx.signatureSprites).toBe(8 * 6);
  });
});

describe('missiles in flight', () => {
  it('a Mass Effect torpedo, and the Alliance\'s javelin, are the point of light they always were', () => {
    const fx = new EffectsSystem();
    fx.setMissiles([missile(undefined), missile('javelin', { id: 10 })], 0, SIM_DT);
    fx.update(1 / 60);
    expect(inside(fx).missileMesh.count).toBe(2);
    expect(fx.signatureSprites).toBe(0);
    expect(fx.signatureBars).toBe(0);
  });

  it('an Archer is a small bright motor and a thin trail laid length by length behind it, which stays where it was laid', () => {
    const fx = new EffectsSystem(), m = missile('archer');
    fx.setMissiles([m], 0, SIM_DT);
    fx.update(1 / 60);
    expect(inside(fx).missileMesh.count).toBe(0);
    expect(fx.signatureSprites).toBe(2);
    // Its first length has no beginning yet. Fly it on a curve for a second: lengths are laid and join.
    for (let i = 0; i < 20; i++) {
      m.ttl! -= SIM_DT; m.pos.x += m.vel.x * SIM_DT; m.pos.z += Math.sin(i / 3) * 0.2;
      fx.setMissiles([m], 0, SIM_DT);
      fx.update(SIM_DT);
    }
    const bars = fx.signatureBars;
    expect(bars).toBeGreaterThanOrEqual(8);
    expect(bars).toBeLessThanOrEqual(17);
    // Thin: ten metres. And the older a length, the fainter.
    const lengths = Array.from({ length: bars }, (_, i) => barSize(fx, i));
    for (const l of lengths) expect(l.width).toBeLessThan(0.12);
    expect(Math.max(...lengths.map((l) => l.colour.g))).toBeGreaterThan(Math.min(...lengths.map((l) => l.colour.g)) * 3);
    // It is a trail and not a streak: with the battle paused nothing more is laid, and what was laid fades out.
    const laid = inside(fx).puffNext;
    for (let i = 0; i < 30; i++) { fx.setMissiles([m], 0, SIM_DT); fx.update(SIM_DT); }
    expect(inside(fx).puffNext).toBe(laid);
    expect(fx.signatureBars).toBe(0);
  });

  it('a nuclear missile under the Archer\'s signature has a bigger motor', () => {
    const fx = new EffectsSystem();
    fx.setMissiles([missile('archer')], 0, SIM_DT); fx.update(1 / 60);
    const light = inside(fx).sigBatch.centres[3];
    fx.setMissiles([missile('archer', {}, 3200)], 0, SIM_DT); fx.update(1 / 60);
    expect(inside(fx).sigBatch.centres[3]).toBeGreaterThan(light * 1.5);
  });

  it('a plasma torpedo is a teardrop of red and magenta lights that swells as it flies and leaves a glow along its path', () => {
    const fx = new EffectsSystem(), weapon = { damage: 1500, projectileSpeed: 4.8, range: 74, signature: 'plasma_torpedo' as const };
    const life = weapon.range * 2.5 / weapon.projectileSpeed + 4;
    const fresh = missile('plasma_torpedo', { ttl: life, weapon });
    fx.setMissiles([fresh], 0, SIM_DT); fx.update(0);
    expect(inside(fx).missileMesh.count).toBe(0);
    expect(fx.signatureSprites).toBe(7);
    const [r, g, b] = spriteColour(fx);
    expect(r).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(g);
    const young = inside(fx).sigBatch.centres[3];
    const old = missile('plasma_torpedo', { ttl: life - 6, weapon });
    const fx2 = new EffectsSystem();
    fx2.setMissiles([old], 0, SIM_DT); fx2.update(0);
    expect(inside(fx2).sigBatch.centres[3]).toBeGreaterThan(young * 1.5);
    // The teardrop: each light of its tail smaller than the one before, and behind it.
    const c = inside(fx2).sigBatch.centres;
    for (let k = 4; k < 7; k++) { expect(c[k * 4 + 3]).toBeLessThan(c[(k - 1) * 4 + 3]); expect(c[k * 4]).toBeLessThan(c[(k - 1) * 4]); }
    for (let i = 0; i < 12; i++) { old.ttl! -= SIM_DT; old.pos.x += old.vel.x * SIM_DT; fx2.setMissiles([old], 0, SIM_DT); fx2.update(SIM_DT); }
    // Each length of its glow is two lines, a wide faint one about a narrow bright one.
    expect(fx2.signatureBars).toBeGreaterThanOrEqual(12);
    expect(fx2.signatureBars % 2).toBe(0);
    expect(barSize(fx2, 1).width).toBeGreaterThan(barSize(fx2, 0).width * 2);
    expect(barSize(fx2, 1).colour.r).toBeLessThan(barSize(fx2, 0).colour.r);
  });

  it('an overload torpedo is a blue-white core with three arcs that are never where they were', () => {
    const fx = new EffectsSystem(), m = missile('overload');
    fx.setMissiles([m], 0, SIM_DT); fx.update(0);
    expect(inside(fx).missileMesh.count).toBe(0);
    expect(fx.signatureBars).toBe(3);
    expect(fx.signatureSprites).toBe(5);
    const [r, , b] = spriteColour(fx);
    expect(b).toBeGreaterThan(r * 1.2);
    const before = Array.from(inside(fx).barMesh.instanceMatrix.array.slice(0, 48));
    fx.update(1 / 24);
    fx.setMissiles([m], 0, SIM_DT); fx.update(0);
    const after = Array.from(inside(fx).barMesh.instanceMatrix.array.slice(0, 48));
    expect(after).not.toEqual(before);
    // An arc is a thin thing, a hundred metres long at most.
    for (let i = 0; i < 3; i++) { expect(barSize(fx, i).width).toBeLessThan(0.06); expect(barSize(fx, i).length).toBeLessThan(1.2); }
  });

  it('close to the camera a signature missile is drawn small, as every missile is', () => {
    const far = new EffectsSystem(), near = new EffectsSystem(), m = missile('plasma_torpedo', { ttl: 5 });
    far.setMissiles([m], 0, SIM_DT, new THREE.Vector3(4000, 0, 0)); far.update(0);
    near.setMissiles([m], 0, SIM_DT, new THREE.Vector3(m.pos.x * KM + 3, 0, m.pos.z * KM)); near.update(0);
    expect(inside(near).sigBatch.centres[3]).toBeLessThan(inside(far).sigBatch.centres[3] * 0.2);
  });
});

describe('beams', () => {
  const beam = (kind: BeamDraw['kind'], over: Partial<BeamDraw> = {}): BeamDraw => ({ start: new THREE.Vector3(0, 0, 0), end: new THREE.Vector3(0, 0, 500), kind, intensity: 1, age: 1, left: 1, ...over });
  const lit = (fx: Effects) => inside(fx).beamPool.filter((s) => s.core.visible);

  it('a Thanix stream is as it was', () => {
    const fx = new EffectsSystem();
    fx.setBeams([beam('thanix', { intensity: 0.9 })]); fx.update(0);
    expect(lit(fx)).toHaveLength(1);
    expect(lit(fx)[0].core.scale.x).toBeCloseTo(0.045, 6);
    expect(lit(fx)[0].core.material).toBe(inside(fx).beamCoreMatThanix);
    expect(fx.signatureSprites).toBe(0);
  });

  it('an energy projector is two layers, a white core in a violet edge, more than three times a Thanix stream\'s width', () => {
    const fx = new EffectsSystem();
    fx.setBeams([beam('energy_projector')]); fx.update(0);
    const slots = lit(fx);
    expect(slots).toHaveLength(2);
    expect(slots[0].core.material).toBe(inside(fx).beamCoreMatProjector);
    expect(slots[0].core.scale.x / 0.045).toBeGreaterThan(3);
    expect(slots[1].core.scale.x).toBeGreaterThan(slots[0].core.scale.x * 3);
    expect(slots[0].core.scale.z).toBeCloseTo(500, 6);
    const edge = (slots[1].core.material as THREE.MeshBasicMaterial).color;
    expect(edge.b).toBeGreaterThan(edge.r);
    expect(edge.r).toBeGreaterThan(edge.g);
    // A glow at the emitter and a bloom where it lands: four sprites.
    expect(fx.signatureSprites).toBe(4);
  });

  it('it opens from a pilot line under a gathered glow, and when it is cut off nothing of the beam is left', () => {
    const fx = new EffectsSystem();
    fx.setBeams([beam('energy_projector', { age: 0.05, left: 1.95 })]); fx.update(0);
    const pilot = lit(fx)[0].core.scale.x, gathered = inside(fx).sigBatch.centres[3];
    fx.setBeams([beam('energy_projector', { age: 1, left: 1 })]); fx.update(0);
    expect(lit(fx)[0].core.scale.x).toBeGreaterThan(pilot * 4);
    expect(inside(fx).sigBatch.centres[3]).toBeLessThan(gathered);
    fx.setBeams([beam('energy_projector', { age: 2, left: 0 })]); fx.update(0);
    expect(lit(fx)).toHaveLength(0);
    // Another beam after it takes the pool's first slot again, and the pool has not grown.
    fx.setBeams([beam('reaper_beam'), beam('energy_projector'), beam('thanix')]); fx.update(0);
    expect(lit(fx)).toHaveLength(4);
    expect(inside(fx).beamPool).toHaveLength(4);
  });

  it('a pulse laser held as a beam strobes: lit in some frames and dark in others, and thin', () => {
    const fx = new EffectsSystem();
    let on = 0, off = 0;
    for (let i = 0; i < 60; i++) {
      fx.setBeams([beam('pulse_laser')]); fx.update(1 / 120);
      if (lit(fx).length) { on++; expect(lit(fx)[0].core.scale.x).toBeLessThan(0.045); } else off++;
    }
    expect(on).toBeGreaterThan(12);
    expect(off).toBeGreaterThan(24);
  });

  it('into the HDR target the cores are given real brightness in their own hue; straight to the canvas they are not', () => {
    const fx = new EffectsSystem();
    expect(inside(fx).beamCoreMatProjector.color.r).toBeLessThanOrEqual(1);
    expect(inside(fx).sigBoost).toBe(1);
    fx.setHdrScene(2.6);
    const core = inside(fx).beamCoreMatProjector.color;
    expect(core.b).toBeCloseTo(2.6, 6);
    expect(core.r).toBeGreaterThan(1.5);
    // Coloured enough for the bloom to take it (it leaves white alone): its weakest channel under 0.55 of its strongest.
    expect(Math.min(core.r, core.g) / core.b).toBeLessThan(0.58);
    expect(inside(fx).sigBoost).toBeGreaterThan(1.5);
    fx.setTracers([round('mac')], 0, SIM_DT); fx.update(0);
    expect(barSize(fx, 0).colour.r).toBeGreaterThan(1.5);
    for (const v of drawn(fx)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('what is seen at the hull', () => {
  const sparks = (fx: Effects) => inside(fx).sparks;
  const textureOf = (fx: Effects, s: { batch: number }) => inside(fx).sparkTextures[s.batch];

  it('a MAC\'s discharge throws a flash and a ring; the heavy gun throws two rings', () => {
    const fx = new EffectsSystem();
    fx.macDischarge(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0, 0, 1), 4);
    expect(fx.nuclearRingCount).toBe(1);
    expect(sparks(fx).length).toBeGreaterThanOrEqual(10);
    expect(fx.flashLight.intensity).toBeGreaterThan(0);
    const heavy = new EffectsSystem();
    heavy.macDischarge(new THREE.Vector3(), new THREE.Vector3(0, 0, 1), 4, true);
    expect(heavy.nuclearRingCount).toBe(2);
    // What is blown out of the coils goes forward.
    expect(sparks(heavy).filter((s) => s.vel.z > 0).length).toBeGreaterThan(sparks(heavy).length * 0.8);
  });

  it('a charging weapon is lit only while it charges, and more the further it has charged', () => {
    const fx = new EffectsSystem(), at = new THREE.Vector3(5, 5, 5);
    fx.chargeGlow(at, 0, 'mac', 2600, 1); fx.update(0);
    expect(fx.signatureSprites).toBe(0);
    fx.chargeGlow(at, 0.2, 'mac', 2600, 1); fx.update(0);
    expect(fx.signatureSprites).toBe(2);
    const early = inside(fx).sigBatch.centres[3] * inside(fx).sigBatch.tints[3];
    fx.chargeGlow(at, 1, 'mac', 2600, 1); fx.update(0);
    expect(inside(fx).sigBatch.centres[3] * inside(fx).sigBatch.tints[3]).toBeGreaterThan(early * 4);
    // A projector's glow is violet, with motes falling in to it.
    fx.chargeGlow(at, 0.8, 'energy_projector', 1400, 1); fx.update(0);
    expect(fx.signatureSprites).toBe(8);
    const [r, g, b] = spriteColour(fx);
    expect(b).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(g);
    // Not drawn the frame after it stops being asked for.
    fx.update(1 / 60);
    expect(fx.signatureSprites).toBe(0);
  });

  it('a MAC round on plating is a kinetic blow: a flash, a ring, molten metal and plate, and no fire and no smoke', () => {
    const fx = new EffectsSystem(), at = new THREE.Vector3(10, 0, 0), centre = new THREE.Vector3(0, 0, 0);
    expect(fx.signatureImpact('mac', at, 0, 2200, centre)).toBe(true);
    const thrown = sparks(fx);
    expect(thrown.length).toBeGreaterThanOrEqual(15);
    for (const s of thrown) { expect(textureOf(fx, s)).not.toBe(inside(fx).fireTex); expect(textureOf(fx, s)).not.toBe(inside(fx).smokeTex); }
    expect(fx.nuclearRingCount).toBe(1);
    // Out of the wound: most of it leaves the hull, away from its centre.
    expect(thrown.filter((s) => s.vel.x > 0).length).toBeGreaterThan(thrown.length * 0.6);
    // Stopped by a barrier, it is only the flash: the barrier's own flare is the rest.
    const stopped = new EffectsSystem();
    expect(stopped.signatureImpact('mac', at, 2200, 0, centre)).toBe(true);
    expect(sparks(stopped)).toHaveLength(1);
    expect(stopped.nuclearRingCount).toBe(0);
  });

  it('plasma splashes and boils across what it hits: many slow lights that crawl along the surface for a second or two', () => {
    const fx = new EffectsSystem(), at = new THREE.Vector3(10, 0, 0), centre = new THREE.Vector3(0, 0, 0);
    expect(fx.signatureImpact('plasma_torpedo', at, 0, 1500, centre)).toBe(true);
    const all = sparks(fx), boiling = all.filter((s) => s.life > 0.92);
    expect(boiling.length).toBeGreaterThanOrEqual(14);
    for (const s of all) expect(textureOf(fx, s)).toBe(inside(fx).softTex);
    // Along the surface: across the line out of the hull (x here), far more than along it.
    for (const s of boiling) expect(Math.abs(s.vel.x)).toBeLessThan(Math.hypot(s.vel.y, s.vel.z) * 0.5 + 1e-6);
    expect(Math.max(...boiling.map((s) => s.life))).toBeGreaterThan(1.5);
    const bolt = new EffectsSystem();
    expect(bolt.signatureImpact('plasma_cannon', at, 0, 300, centre)).toBe(true);
    expect(sparks(bolt).length).toBeLessThan(all.length);
    expect(sparks(bolt).length).toBeGreaterThanOrEqual(6);
  });

  it('an overload warhead is a discharge and arcs that run out over the hull; a warhead or a javelin strikes as any does', () => {
    const fx = new EffectsSystem(), at = new THREE.Vector3(10, 0, 0), centre = new THREE.Vector3(0, 0, 0);
    expect(fx.signatureImpact('overload', at, 900, 0, centre)).toBe(true);
    const arcs = sparks(fx).filter((s) => Math.hypot(s.vel.y, s.vel.z) > Math.abs(s.vel.x) * 3);
    expect(arcs.length).toBeGreaterThanOrEqual(12);
    for (const s of arcs) expect(s.life).toBeLessThan(0.75);
    const other = new EffectsSystem();
    for (const s of ['archer', 'javelin', 'energy_projector'] as const) expect(other.signatureImpact(s, at, 0, 500, centre)).toBe(false);
    expect(sparks(other)).toHaveLength(0);
    // Nothing done, nothing drawn; and a hit on a hull that is not drawn (no centre) is still a hit.
    expect(other.signatureImpact('mac', at, 0, 0, centre)).toBe(true);
    expect(sparks(other)).toHaveLength(0);
    expect(other.signatureImpact('plasma_torpedo', at, 0, 900)).toBe(true);
    for (const s of sparks(other)) for (const v of [s.vel.x, s.vel.y, s.vel.z, s.life]) expect(Number.isFinite(v)).toBe(true);
  });

  it('an energy shield\'s flare is its own pale light running out across it, not a barrier\'s blue burst', () => {
    const fx = new EffectsSystem(), at = new THREE.Vector3(10, 0, 0);
    fx.shieldFlare(at, 2600, new THREE.Vector3());
    expect(sparks(fx).length).toBeGreaterThanOrEqual(8);
    for (const s of sparks(fx)) expect(textureOf(fx, s)).toBe(inside(fx).softTex);
    const motes = sparks(fx).filter((s) => s.vel.lengthSq() > 0);
    for (const s of motes) expect(Math.abs(s.vel.x)).toBeLessThan(1e-6);
  });

  it('every signature leaves the hull with something to see', () => {
    for (const s of ['archer', 'javelin', 'overload', 'plasma_torpedo', 'plasma_cannon', 'pulse_laser'] as const) {
      const fx = new EffectsSystem();
      fx.launchFlash(s, new THREE.Vector3(1, 1, 1), new THREE.Vector3(0, 1, 0));
      expect(sparks(fx).length, s).toBeGreaterThanOrEqual(1);
    }
  });

  it('a shot from a weapon that strikes at once is seen to cross, for a seventh of a second, and is then gone', () => {
    const fx = new EffectsSystem();
    fx.pulse(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 60), 'pulse_laser');
    fx.update(0.03);
    expect(fx.signatureBars).toBe(2);
    // The dash is on its way: a fifth of the way there.
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    inside(fx).barMesh.getMatrixAt(0, m); p.setFromMatrixPosition(m);
    expect(p.z).toBeGreaterThan(8); expect(p.z).toBeLessThan(18);
    fx.update(0.08);
    expect(fx.signatureBars).toBe(1);
    inside(fx).barMesh.getMatrixAt(0, m); p.setFromMatrixPosition(m);
    expect(p.z).toBeGreaterThan(40);
    fx.update(0.05);
    expect(fx.signatureBars).toBe(0);
    expect(fx.signatureSprites).toBe(0);
    // A plasma turret's is a bolt, and slower.
    fx.pulse(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 60), 'plasma_cannon');
    fx.update(0.2);
    expect(fx.signatureSprites).toBe(6);
    fx.update(0.1);
    expect(fx.signatureSprites).toBe(0);
  });
});

describe('held to the standards of the rest of the picture', () => {
  it('nothing is made per frame: the same battle drawn a thousand times adds no object', () => {
    const fx = new EffectsSystem();
    const rounds = [round('mac'), round('plasma_cannon', { id: 2 }), round('pulse_laser', { id: 3 }), round(undefined, { id: 4 })];
    const missiles = [missile('archer'), missile('plasma_torpedo', { id: 2 }), missile('overload', { id: 3 }), missile('javelin', { id: 4 }), missile(undefined, { id: 5 })];
    const beams: BeamDraw[] = [{ start: new THREE.Vector3(), end: new THREE.Vector3(0, 0, 300), kind: 'energy_projector', intensity: 1, age: 1, left: 1 },
      { start: new THREE.Vector3(), end: new THREE.Vector3(300, 0, 0), kind: 'pulse_laser', intensity: 1, age: 1, left: 1 }, { start: new THREE.Vector3(), end: new THREE.Vector3(0, 300, 0), kind: 'thanix', intensity: 0.9 }];
    const frame = (i: number) => {
      for (const m of missiles) { m.ttl = 20 - i * 0.01; m.pos.x += 0.05; }
      fx.setTracers(rounds, 0.5, SIM_DT); fx.setMissiles(missiles, 0.5, SIM_DT, new THREE.Vector3(900, 0, 0)); fx.setBeams(beams);
      fx.chargeGlow(new THREE.Vector3(), 0.5, 'mac', 2600, 1); fx.pulse(new THREE.Vector3(), new THREE.Vector3(0, 0, 50), 'pulse_laser');
      fx.update(1 / 60);
    };
    for (let i = 0; i < 30; i++) frame(i);
    let objects = 0, geometries = new Set<unknown>();
    fx.group.traverse((o) => { objects++; const g = (o as THREE.Mesh).geometry; if (g) geometries.add(g); });
    const before = { objects, geometries: geometries.size, pool: inside(fx).beamPool.length };
    for (let i = 30; i < 1030; i++) frame(i);
    objects = 0; geometries = new Set();
    fx.group.traverse((o) => { objects++; const g = (o as THREE.Mesh).geometry; if (g) geometries.add(g); });
    expect({ objects, geometries: geometries.size, pool: inside(fx).beamPool.length }).toEqual(before);
    for (const v of drawn(fx)) expect(Number.isFinite(v)).toBe(true);
  });

  it('a thousand of everything is drawn within what the batches hold, and none of it is not a number', () => {
    const fx = new EffectsSystem();
    const { SIGNATURE_BARS, SIGNATURE_SPRITES } = { SIGNATURE_BARS: inside(fx).barMesh.instanceMatrix.count, SIGNATURE_SPRITES: inside(fx).sigBatch.capacity };
    const rounds = Array.from({ length: 1000 }, (_, i) => round(i % 2 ? 'mac' : 'plasma_cannon', { id: i, pos: { x: i, y: 0, z: 0 } }));
    const missiles = Array.from({ length: 1000 }, (_, i) => missile(i % 3 === 0 ? 'archer' : i % 3 === 1 ? 'plasma_torpedo' : 'overload', { id: i, pos: { x: i, y: 5, z: 0 } }));
    for (let f = 0; f < 40; f++) {
      for (const m of missiles) { m.ttl! -= SIM_DT; m.pos.z += 0.3; }
      fx.setTracers(rounds, 0, SIM_DT); fx.setMissiles(missiles, 0, SIM_DT); fx.update(SIM_DT);
      expect(fx.signatureBars).toBeLessThanOrEqual(SIGNATURE_BARS);
      expect(fx.signatureSprites).toBeLessThanOrEqual(SIGNATURE_SPRITES);
    }
    expect(fx.signatureBars).toBe(SIGNATURE_BARS);
    for (const v of drawn(fx)) expect(Number.isFinite(v)).toBe(true);
  });

  it('a round that is not moving, a missile with no life given and a beam of no length are drawn without a number that is not one', () => {
    const fx = new EffectsSystem(), zero = { x: 0, y: 0, z: 0 };
    fx.setTracers([round('mac', { vel: zero }), round('plasma_cannon', { vel: zero }), round('pulse_laser', { vel: zero }), round('mac', { ttl: undefined, weapon: { damage: 0, signature: 'mac' } })], 0, SIM_DT);
    fx.setMissiles([missile('archer', { vel: zero, ttl: undefined }), missile('plasma_torpedo', { vel: zero, weapon: { damage: 0, signature: 'plasma_torpedo' } }), missile('overload', { vel: zero, id: undefined })], 0, SIM_DT, new THREE.Vector3(40, 0, 10));
    const at = new THREE.Vector3(3, 3, 3);
    fx.setBeams([{ start: at, end: at.clone(), kind: 'energy_projector', intensity: 1 }, { start: at, end: at.clone(), kind: 'pulse_laser', intensity: 1 }]);
    fx.pulse(at, at.clone(), 'pulse_laser');
    fx.chargeGlow(at, 0.5, 'energy_projector', 0, 0);
    fx.update(1 / 60);
    expect(fx.signatureSprites).toBeGreaterThan(10);
    for (const v of drawn(fx)) expect(Number.isFinite(v)).toBe(true);
    for (const slot of inside(fx).beamPool) for (const v of [...slot.core.scale.toArray(), ...slot.core.position.toArray()]) expect(Number.isFinite(v)).toBe(true);
  });

  it('clearing the effects clears every signature\'s', () => {
    const fx = new EffectsSystem(), m = missile('archer');
    for (let i = 0; i < 10; i++) { m.ttl! -= SIM_DT; m.pos.x += 0.3; fx.setTracers([round('mac')], 0, SIM_DT); fx.setMissiles([m], 0, SIM_DT); fx.pulse(new THREE.Vector3(), new THREE.Vector3(9, 9, 9), 'pulse_laser'); fx.update(SIM_DT); }
    expect(fx.signatureBars).toBeGreaterThan(5);
    fx.clear();
    expect(inside(fx).barMesh.count).toBe(0);
    expect(inside(fx).sigBatch.count).toBe(0);
    fx.update(SIM_DT);
    expect(fx.signatureBars).toBe(0);
    expect(fx.signatureSprites).toBe(0);
  });

  it('a crossover battle, drawn as the view draws it, shows every catalogue signature and never a number that is not one', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 11, rulesId: 'multiverse_crossover', environment: 'deep_space', startingDistanceKm: 40, maxDuration: 300,
      sideA: { faction: 'unsc', name: 'A', formation: 'line_abreast', counts: { unsc_marathon: 4 } }, sideB: { faction: 'covenant', name: 'B', formation: 'line_abreast', counts: { covenant_ccs: 3 } } }));
    const fx = new EffectsSystem(), seen = new Set<string>(), eye = new THREE.Vector3(0, 300, 0);
    let ordinaryTracers = 0, peakSprites = 0, peakBars = 0;
    while (sim.time < 30 && !sim.finished) {
      sim.step();
      fx.setTracers(sim.projectiles, 1, SIM_DT);
      fx.setMissiles(sim.missiles, 1, SIM_DT, eye);
      const beams: BeamDraw[] = [];
      for (const s of sim.ships) for (const w of s.weapons) {
        if (w.beamRemaining > 0 && w.beamStart && w.beamEnd) {
          beams.push({ start: new THREE.Vector3(w.beamStart.x, w.beamStart.y, w.beamStart.z).multiplyScalar(KM), end: new THREE.Vector3(w.beamEnd.x, w.beamEnd.y, w.beamEnd.z).multiplyScalar(KM),
            kind: w.def.signature === 'energy_projector' ? 'energy_projector' : 'thanix', intensity: projectorWeight(w.def.damage), age: (w.def.beamDuration ?? 1.5) - w.beamRemaining, left: w.beamRemaining });
          if (w.def.signature) seen.add(w.def.signature);
        }
      }
      fx.setBeams(beams);
      fx.update(SIM_DT);
      for (const p of sim.projectiles) { if (p.weapon.signature) seen.add(p.weapon.signature); else ordinaryTracers++; }
      for (const m of sim.missiles) if (m.alive && m.weapon.signature) seen.add(m.weapon.signature);
      // Every round in the air belongs to a MAC: none is drawn as a tracer.
      expect(inside(fx).tracerMesh.count).toBe(sim.projectiles.filter((p) => !p.weapon.signature).length);
      expect(inside(fx).missileMesh.count).toBe(sim.missiles.filter((m) => m.alive && !m.weapon.signature).length);
      peakSprites = Math.max(peakSprites, fx.signatureSprites); peakBars = Math.max(peakBars, fx.signatureBars);
      for (const v of drawn(fx)) if (!Number.isFinite(v)) throw new Error(`not a number at ${sim.time.toFixed(2)} s`);
    }
    expect([...seen].sort()).toEqual(['archer', 'energy_projector', 'mac', 'plasma_torpedo']);
    expect(ordinaryTracers).toBe(0);
    expect(peakSprites).toBeGreaterThan(40);
    expect(peakBars).toBeGreaterThan(40);
  });
});

// ------------------------------------------------------------------------------------------------ the sounds

interface Part { kind: 'tone' | 'noise' | 'lfo'; type: string; f0: number; f1: number; q: number; start: number; stop: number; level: number; modulated: boolean }

/** A Web Audio context that makes no sound and writes down every part asked of it: there is no browser here. */
function recorder() {
  const parts: Part[] = [], bad: string[] = [];
  let now = 0, starts = 0;
  const param = (name: string, initial = 0) => {
    const p = { value: initial, first: undefined as number | undefined, last: undefined as number | undefined, peak: 0, modulated: false,
      note(v: number) { p.first ??= v; p.last = v; p.peak = Math.max(p.peak, v); },
      setValueAtTime(v: number, t: number) { if (!Number.isFinite(v + t)) bad.push(`${name}.set(${v}, ${t})`); p.note(v); },
      exponentialRampToValueAtTime(v: number, t: number) { if (!Number.isFinite(v + t) || !(v > 0)) bad.push(`${name}.ramp(${v}, ${t})`); p.note(v); },
      setTargetAtTime(v: number, t: number, c: number) { if (!Number.isFinite(v + t) || !(c > 0)) bad.push(`${name}.target(${v}, ${t}, ${c})`); } };
    return p;
  };
  type Node = Record<string, unknown> & { feeds?: Node; connect(to: unknown): unknown };
  const node = (extra: Record<string, unknown> = {}): Node => {
    const n: Node = { ...extra, connect(to: unknown) { if (to && typeof (to as { note?: unknown }).note === 'function') (to as { modulated: boolean }).modulated = true; else n.feeds = to as Node; return to; }, disconnect() { /* nothing */ } };
    return n;
  };
  const source = (kind: 'tone' | 'noise', extra: Record<string, unknown>) => {
    const n = node(extra) as Node & { frequency?: ReturnType<typeof param>; type?: string };
    n.start = (t = now) => {
      starts++;
      if (!Number.isFinite(t)) bad.push(`start(${t})`);
      // Follow the chain to its filter and its gain: source, filter (noise only), gain.
      let filter: Node | undefined, gain: Node | undefined, next = n.feeds;
      for (let hop = 0; next && hop < 4; hop++, next = next.feeds) { if (next.Q && !filter) filter = next; if (next.gain && !gain) gain = next; }
      const fp = (kind === 'tone' ? n.frequency : filter?.frequency) as ReturnType<typeof param> | undefined, gp = gain?.gain as ReturnType<typeof param> | undefined;
      const part: Part = { kind: gp && gp.peak > 0 && gp.first !== undefined ? kind : 'lfo', type: String(kind === 'tone' ? n.type : filter?.type), f0: fp?.first ?? fp?.value ?? 0, f1: fp?.last ?? fp?.value ?? 0,
        q: (filter?.Q as { value: number } | undefined)?.value ?? 0, start: t, stop: t, level: gp?.peak ?? 0, modulated: !!fp?.modulated };
      parts.push(part);
      n.part = part;
    };
    n.stop = (t: number) => { if (!Number.isFinite(t)) bad.push(`stop(${t})`); if (n.part) (n.part as Part).stop = t - 0.05; };
    return n;
  };
  const ctx = {
    sampleRate: 8000, state: 'running', destination: node(),
    get currentTime() { return now; },
    createGain: () => node({ gain: param('gain', 1) }),
    createDynamicsCompressor: () => node({ threshold: param('threshold'), ratio: param('ratio') }),
    createBuffer: (channels: number, length: number) => ({ getChannelData: () => new Float32Array(length), numberOfChannels: channels, length }),
    createBufferSource: () => source('noise', { buffer: null, loop: false }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param('frequency'), Q: param('Q') }),
    createOscillator: () => source('tone', { type: 'sine', frequency: param('frequency'), detune: param('detune') }),
    createConvolver: () => node({ buffer: null }),
    createStereoPanner: () => node({ pan: param('pan') }),
  };
  return { ctx, parts, bad, starts: () => starts, advance: (s: number) => { now += s; } };
}

/** The parts of one playing of a sound: tones and noises with their frequencies, times and levels. */
function partsOf(id: SoundId, hold?: number): { parts: Part[]; bad: string[]; length: number } {
  const r = recorder();
  const audio = new AudioEngine();
  audio.init(r.ctx as unknown as BaseAudioContext);
  r.advance(1);
  r.parts.length = 0;
  audio.play(id, 0, 1, 0, hold);
  const heard = r.parts.filter((p) => p.kind !== 'lfo');
  return { parts: heard, bad: r.bad, length: Math.max(0, ...heard.map((p) => p.stop)) - 1 };
}
const onsets = (parts: Part[]): number[] => [...new Set(parts.map((p) => +p.start.toFixed(3)))].sort((a, b) => a - b);

describe('each signature has its own sound', () => {
  it('every signature sound can be played, three times over, with no value that is not a number and no ramp to nothing', () => {
    expect(SIGNATURE_SOUNDS).toHaveLength(16);
    expect(new Set(SIGNATURE_SOUNDS).size).toBe(16);
    for (const id of SIGNATURE_SOUNDS) {
      const r = recorder(), audio = new AudioEngine();
      audio.init(r.ctx as unknown as BaseAudioContext);
      const before = r.starts();
      for (let i = 0; i < 3; i++) { audio.play(id, 5, 1, 0.4, 2.6); r.advance(0.5); }
      expect(r.starts(), id).toBeGreaterThan(before + 5);
      expect(r.bad, id).toEqual([]);
      expect(spaceOf(id), id).toBeGreaterThanOrEqual(0);
      expect(spaceOf(id), id).toBeLessThanOrEqual(0.5);
    }
  });

  it('they are of the battle outside the ship: silent vacuum takes every one away', () => {
    for (const id of SIGNATURE_SOUNDS) {
      const r = recorder(), audio = new AudioEngine();
      audio.init(r.ctx as unknown as BaseAudioContext);
      audio.settings.vacuum = true;
      const before = r.starts();
      audio.play(id);
      expect(r.starts(), id).toBe(before);
    }
  });

  it('a MAC is thunder, not a crack: lower, longer and without the top a Mass Effect gun begins with, and it rings', () => {
    const mac = partsOf('mac_fire'), heavy = partsOf('mac_fire_heavy'), gun = partsOf('ma_large');
    expect(mac.bad).toEqual([]);
    // A Mass Effect main gun opens with a crack above 3 kHz; nothing in a MAC's discharge is let through from above 1 kHz but its ring.
    expect(gun.parts.some((p) => p.kind === 'noise' && p.type === 'highpass' && p.f0 >= 3000)).toBe(true);
    expect(mac.parts.some((p) => p.kind === 'noise' && p.type === 'highpass')).toBe(false);
    // The last of the charge, then the discharge a tenth of a second on: everything but the whine starts then or later.
    const whine = mac.parts.filter((p) => p.start < 1.05);
    expect(whine).toHaveLength(1);
    expect(whine[0].f1).toBeGreaterThan(whine[0].f0 * 1.5);
    expect(Math.min(...mac.parts.filter((p) => p !== whine[0]).map((p) => p.start))).toBeCloseTo(1.1, 6);
    // The sub: begins under 50 Hz and falls out of hearing; given more than three times as long as a gun's to do it.
    const sub = mac.parts.filter((p) => p.kind === 'tone' && p.type === 'sine' && p.f1 < 20)[0], gunSub = gun.parts.filter((p) => p.kind === 'tone' && p.type === 'sine' && p.f1 < 30)[0];
    expect(sub.f0).toBeLessThan(52);
    expect(sub.f0).toBeLessThan(gunSub.f0);
    expect(sub.stop - sub.start).toBeGreaterThan((gunSub.stop - gunSub.start) * 3);
    expect(mac.length).toBeGreaterThan(gun.length * 2.5);
    // The ring: three narrow bands and three pure tones above 1 kHz, not a chord (no two an octave or a fifth apart).
    const bands = mac.parts.filter((p) => p.kind === 'noise' && p.type === 'bandpass' && p.q >= 25 && p.f0 >= 1000);
    const tones = mac.parts.filter((p) => p.kind === 'tone' && p.type === 'sine' && p.f0 >= 1000 && Math.abs(p.f1 / p.f0 - 1) < 0.02);
    expect(bands).toHaveLength(3);
    expect(tones).toHaveLength(3);
    for (const t of tones) expect(t.stop - t.start).toBeGreaterThan(1.4);
    const notes = tones.map((t) => t.f0).sort((a, b) => a - b);
    for (let i = 1; i < notes.length; i++) { const ratio = notes[i] / notes[i - 1]; expect(Math.abs(ratio - 2)).toBeGreaterThan(0.1); expect(Math.abs(ratio - 1.5)).toBeGreaterThan(0.06); }
    // The heavy gun: the same a fourth lower and half as long again, struck twice.
    const heavySub = heavy.parts.filter((p) => p.kind === 'tone' && p.type === 'sine' && p.f1 < 20)[0];
    expect(heavySub.f0 / sub.f0).toBeCloseTo(0.75, 1);
    expect(heavy.length / mac.length).toBeCloseTo(1.5, 1);
    expect(heavy.parts.length).toBe(mac.parts.length + 1);
    expect(spaceOf('mac_fire')).toBeGreaterThan(spaceOf('ma_large'));
  });

  it('a charge rises and is loudest at its end; a projector\'s is higher and longer than a MAC\'s', () => {
    const mac = partsOf('mac_charge'), projector = partsOf('projector_charge');
    for (const charge of [mac, projector]) {
      expect(charge.bad).toEqual([]);
      for (const p of charge.parts) expect(p.f1, 'every part rises').toBeGreaterThan(p.f0 * 2);
      expect(onsets(charge.parts)).toHaveLength(1);
    }
    expect(mac.length).toBeCloseTo(CHARGE_LEAD.mac!, 1);
    expect(projector.length).toBeCloseTo(CHARGE_LEAD.energy_projector!, 1);
    const top = (c: { parts: Part[] }) => Math.max(...c.parts.filter((p) => p.kind === 'tone' && p.type === 'sine').map((p) => p.f1));
    expect(top(projector)).toBeGreaterThan(top(mac) * 1.5);
    // Two of a projector's whines are a fifth apart.
    const whines = projector.parts.filter((p) => p.kind === 'tone' && p.type === 'sine').map((p) => p.f0).sort((a, b) => a - b);
    expect(whines[1] / whines[0]).toBeCloseTo(1.5, 2);
  });

  it('Archers leave in a run of three hollow thumps, each with its rush; a Mass Effect torpedo leaves once', () => {
    const archer = partsOf('archer_launch'), torpedo = partsOf('torpedo');
    expect(archer.bad).toEqual([]);
    const thumps = archer.parts.filter((p) => p.kind === 'tone');
    expect(thumps).toHaveLength(3);
    expect(new Set(thumps.map((p) => p.start.toFixed(3))).size).toBe(3);
    expect(Math.max(...thumps.map((p) => p.start)) - 1).toBeLessThan(0.25);
    for (const t of thumps) { expect(t.f0).toBeLessThan(200); expect(t.stop - t.start).toBeLessThan(0.1); }
    // Hollow: a resonant band low down with each thump. The rush: a band that climbs.
    expect(archer.parts.filter((p) => p.kind === 'noise' && p.q >= 4 && p.f0 < 450)).toHaveLength(3);
    expect(archer.parts.filter((p) => p.kind === 'noise' && p.f1 > p.f0 * 2)).toHaveLength(3);
    expect(onsets(torpedo.parts)).toHaveLength(1);
  });

  it('a plasma torpedo leaves on a rising tone that wavers; its strike is a roar that boils and falls', () => {
    const launch = partsOf('plasma_torpedo_launch'), strike = partsOf('plasma_impact');
    expect(launch.bad).toEqual([]);
    const warble = launch.parts.filter((p) => p.kind === 'tone' && p.modulated);
    expect(warble.length).toBeGreaterThanOrEqual(2);
    for (const w of warble) expect(w.f1).toBeGreaterThan(w.f0 * 2.5);
    expect(partsOf('torpedo').parts.some((p) => p.modulated)).toBe(false);
    expect(strike.bad).toEqual([]);
    const roar = strike.parts.filter((p) => p.kind === 'noise' && p.type === 'lowpass')[0];
    expect(roar.f1).toBeLessThan(roar.f0 / 3);
    expect(roar.stop - roar.start).toBeGreaterThan(1.2);
    // The boil is a flutter: the roar goes to the listener through a part that an oscillator shakes (an LFO was started for it).
    const r = recorder(), audio = new AudioEngine();
    audio.init(r.ctx as unknown as BaseAudioContext);
    r.parts.length = 0;
    audio.play('plasma_impact');
    expect(r.parts.filter((p) => p.kind === 'lfo' && p.f0 > 10 && p.f0 < 40).length).toBeGreaterThanOrEqual(2);
  });

  it('a projector holds a chord for as long as its beam holds, a note and its fifth and their octaves, and is cut off', () => {
    const short = partsOf('projector_fire', 2), long = partsOf('projector_fire', 2.6);
    expect(short.bad).toEqual([]);
    expect(long.length - short.length).toBeCloseTo(0.6, 6);
    // Ten sawtooth voices held at one pitch each: five notes, each with a twin a little out of tune.
    const pipes = short.parts.filter((p) => p.kind === 'tone' && p.type === 'sawtooth' && p.f0 === p.f1);
    expect(pipes).toHaveLength(10);
    for (const p of pipes) expect(p.stop - p.start).toBeCloseTo(2, 6);
    const notes = [...new Set(pipes.map((p) => Math.round(p.f0 / 1.007 / 2) * 2))].sort((a, b) => a - b);
    const base = Math.min(...pipes.map((p) => p.f0));
    for (const ratio of [1, 1.5, 2, 3, 4]) expect(pipes.some((p) => Math.abs(p.f0 / base - ratio) < 0.01), `the ${ratio}`).toBe(true);
    expect(notes.length).toBeGreaterThanOrEqual(5);
    // Nothing of it is left a fifth of a second after the beam stops (a Thanix stream dies away over a second and a half).
    expect(short.length).toBeLessThan(0.1 + 2 + 0.2);
    // It opens a tenth of a second in, after the last of the charge.
    expect(Math.min(...pipes.map((p) => p.start))).toBeCloseTo(1.1, 6);
    expect(partsOf('thanix').parts.some((p) => p.type === 'sawtooth' && p.f0 === p.f1)).toBe(false);
    // The length asked for is held within reason.
    expect(partsOf('projector_fire', 1000).length).toBeLessThan(6.5);
    expect(partsOf('projector_fire', 0).length).toBeGreaterThan(0.6);
  });

  it('a pulse laser is three dry cracks at the top of hearing; a plasma cannon a hollow thump with a hiss', () => {
    const pulse = partsOf('pulse_laser'), gardian = partsOf('gardian'), cannon = partsOf('plasma_cannon');
    expect(onsets(pulse.parts)).toHaveLength(3);
    expect(onsets(gardian.parts)).toHaveLength(1);
    for (const p of pulse.parts) { expect(Math.min(p.f0, p.f1)).toBeGreaterThanOrEqual(2900); expect(p.stop - p.start).toBeLessThan(0.04); }
    expect(pulse.length).toBeLessThan(0.2);
    expect(Math.max(...pulse.parts.map((p) => p.f0))).toBeGreaterThan(Math.max(...gardian.parts.filter((p) => p.kind === 'tone').map((p) => p.f0)) * 1.8);
    expect(spaceOf('pulse_laser')).toBeLessThan(spaceOf('gardian'));
    expect(cannon.bad).toEqual([]);
    expect(cannon.parts.some((p) => p.kind === 'tone' && p.f0 < 250 && p.f1 < 100)).toBe(true);
    expect(cannon.parts.some((p) => p.kind === 'noise' && p.type === 'bandpass' && p.q >= 5 && p.f0 < 500)).toBe(true);
    expect(cannon.parts.some((p) => p.kind === 'noise' && p.type === 'highpass' && p.f0 > 3000)).toBe(true);
  });

  it('a javelin is a thud and then its motor; an overload torpedo snaps, and its strike crackles ever more slowly', () => {
    const javelin = partsOf('javelin_launch'), snap = partsOf('overload_launch'), strike = partsOf('overload_impact');
    const starts = onsets(javelin.parts);
    expect(starts).toHaveLength(2);
    expect(starts[1] - starts[0]).toBeCloseTo(0.11, 6);
    expect(javelin.parts.filter((p) => p.start < 1.05).every((p) => Math.max(p.f0, p.f1) < 300)).toBe(true);
    expect(snap.length).toBeLessThan(0.3);
    expect(snap.parts.some((p) => p.type === 'square' && p.f0 > 1500 && p.f1 < 300 && p.stop - p.start < 0.06)).toBe(true);
    expect(snap.parts.some((p) => p.type === 'highpass' && p.stop - p.start < 0.02)).toBe(true);
    const crackles = strike.parts.filter((p) => p.kind === 'noise' && p.stop - p.start < 0.03).map((p) => p.start).sort((a, b) => a - b);
    expect(crackles).toHaveLength(12);
    const gaps = crackles.slice(1).map((t, i) => t - crackles[i]);
    expect(gaps[gaps.length - 1]).toBeGreaterThan(gaps[0] * 2.5);
    expect(crackles[11] - crackles[0]).toBeGreaterThan(0.7);
  });

  it('an energy shield is not heard as a kinetic barrier: it rises and shakes where a barrier\'s tones fall', () => {
    const shield = partsOf('shield_hit'), barrier = partsOf('impact_barrier'), down = partsOf('shield_down'), barrierDown = partsOf('barrier_down');
    const tones = (x: { parts: Part[] }) => x.parts.filter((p) => p.kind === 'tone');
    for (const t of tones(shield)) expect(t.f1).toBeGreaterThan(t.f0);
    for (const t of tones(barrier)) expect(t.f1).toBeLessThan(t.f0);
    expect(Math.max(...tones(shield).map((t) => t.f0))).toBeLessThan(Math.min(...tones(barrier).map((t) => t.f1)));
    expect(tones(down)[0].f0).toBeLessThan(tones(barrierDown)[0].f0 / 2);
    expect(down.parts.filter((p) => p.kind === 'noise' && p.stop - p.start < 0.03).length).toBeGreaterThanOrEqual(6);
  });

  it('a weapon is heard as its signature, and one without a signature is heard as its kind', () => {
    expect(signatureCues(WEAPONS.alliance_dn_main)).toBeUndefined();
    expect(signatureCues(undefined)).toBeUndefined();
    expect(signatureCues(WEAPONS.unsc_mac)).toMatchObject({ fire: 'mac_fire', charge: 'mac_charge', impact: 'mac_impact' });
    expect(signatureCues(WEAPONS.unsc_super_mac)).toMatchObject({ fire: 'mac_fire_heavy', charge: 'mac_charge' });
    expect(signatureCues(WEAPONS.unsc_super_mac)!.level).toBeGreaterThan(signatureCues(WEAPONS.unsc_mac)!.level);
    expect(signatureCues({ signature: 'mac', damage: 800 })!.level).toBeCloseTo(0.6, 6);
    expect(signatureCues(WEAPONS.unsc_archer)).toMatchObject({ fire: 'archer_launch' });
    expect(signatureCues(WEAPONS.unsc_archer)!.impact).toBeUndefined();
    expect(signatureCues(WEAPONS.covenant_plasma_torpedo)).toMatchObject({ fire: 'plasma_torpedo_launch', impact: 'plasma_impact' });
    expect(signatureCues(WEAPONS.covenant_plasma_lance)).toMatchObject({ fire: 'projector_fire', charge: 'projector_charge', hold: WEAPONS.covenant_plasma_lance.beamDuration });
    expect(signatureCues(WEAPONS.covenant_heavy_lance)!.hold).toBe(2.6);
    // The four signatures the catalogue's Halo weapons did not carry when this was written: weapons made here.
    const made = (signature: WeaponSignature, over: Partial<WeaponDef> = {}) => ({ signature, damage: 200, ...over });
    expect(signatureCues(made('pulse_laser'))).toMatchObject({ fire: 'pulse_laser' });
    expect(signatureCues(made('plasma_cannon'))).toMatchObject({ fire: 'plasma_cannon', impact: 'plasma_impact' });
    expect(signatureCues(made('javelin'))).toMatchObject({ fire: 'javelin_launch' });
    expect(signatureCues(made('overload'))).toMatchObject({ fire: 'overload_launch', impact: 'overload_impact' });
    for (const s of ALL) { const cues = signatureCues(made(s))!; expect(SIGNATURE_SOUNDS, s).toContain(cues.fire); expect(cues.level).toBeGreaterThan(0); expect(cues.level).toBeLessThanOrEqual(1); }
    // Every catalogue weapon that carries a signature has its sounds.
    for (const w of Object.values(WEAPONS)) if (w.signature) expect(signatureCues(w), w.id).toBeDefined();
  });
});

describe('measuring a sound without hearing it', () => {
  const rate = 8000;
  const make = (seconds: number, at: (t: number) => number) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => at(i / rate));

  it('says where a tone lies, how long a sound lasts and whether it holds or dies', () => {
    const held = measureSound(make(2, (t) => (t > 0.5 && t < 1.5 ? Math.sin(2 * Math.PI * 440 * t) : 0)), rate);
    expect(held.centroid).toBeGreaterThan(425); expect(held.centroid).toBeLessThan(455);
    expect(held.duration).toBeCloseTo(1, 1);
    expect(held.onsets).toBe(1);
    expect(held.sustain).toBeGreaterThan(0.9);
    expect(held.peak).toBeCloseTo(1, 2);
    expect(held.low).toBeLessThan(0.01); expect(held.high).toBeLessThan(0.01);
    const struck = measureSound(make(2, (t) => Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 6)), rate);
    expect(struck.sustain).toBeLessThan(0.35);
    expect(struck.low).toBeGreaterThan(0.95);
    expect(struck.centroid).toBeLessThan(90);
    expect(struck.attack).toBeLessThan(0.02);
    const swelling = measureSound(make(1, (t) => Math.sin(2 * Math.PI * 3000 * t) * t * t), rate);
    expect(swelling.attack).toBeGreaterThan(0.6);
    expect(swelling.high).toBeGreaterThan(0.95);
  });

  it('counts how many times a sound starts, and makes nothing of silence', () => {
    const three = measureSound(make(1, (t) => (t % 0.3 < 0.05 ? Math.sin(2 * Math.PI * 1000 * t) : 0)), rate);
    expect(three.onsets).toBe(4);
    expect(measureSound(new Float32Array(4000), rate)).toEqual({ peak: 0, duration: 0, attack: 0, centroid: 0, low: 0, high: 0, onsets: 0, sustain: 0 });
    expect(measureSound(new Float32Array(0), rate).duration).toBe(0);
  });
});
