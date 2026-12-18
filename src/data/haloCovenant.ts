import type { Sourced } from '@/core/provenance';
import type { HardpointDef, ShipClassDef, ShipRole, WeaponDef } from './types';

/**
 * The Covenant crossover fleet, filled out: seven classes and seven weapons beside the two classes it had.
 *
 * WHAT THESE ARE. Every class here is an original design made for this simulator. Each fills a place in a fleet
 * (a heavy corvette, a heavy destroyer, a light and a heavy cruiser, a light carrier, a supercarrier and the
 * fighter the carriers carry), but none is a ship of the Halo setting: the names, the hull shapes
 * (rendering/ships/haloCovenant.ts) and the colours are this project's own, and nothing was modelled from another
 * work's pictures. Where a class or a weapon answers to a general idea of that setting (energy shields over a
 * lighter hull, plasma weapons, a heavy forward beam), it is that general idea and no more.
 *
 * WHAT THE FIGURES REST ON. Nothing here is a measurement of anything. Every figure is the simulator's own, sized
 * against the two classes the faction already had (crossover.ts: the CCS-class battlecruiser and the CAS-class
 * assault carrier) and against the UNSC's, and then fought (docs/apex/expansion-20261218/COVENANT.md gives the
 * battles and their results). The relationship the faction has is kept: barriers greater than the hull under
 * them, regenerating strongly, over armour thinner than a UNSC ship's of the same size.
 *
 * All of it is AU_MODIFIED: crossover rules only, never strict lore (timelines/lore.ts).
 */
export const COVENANT_EXPANSION_NOTE = 'Crossover AU simulation estimate for an original design. Uses a common game-system scale; not a canonical cross-universe yield or equivalence, and not a specification of any ship or weapon of another setting.';
const au = <T>(value: T, note = COVENANT_EXPANSION_NOTE): Sourced<T> => ({ value, provenance: 'AU_MODIFIED', note });

/** The same defaults as crossover.ts gives its weapons, so that a weapon declared here reads beside one declared there. */
function weapon(id: string, name: string, values: Partial<WeaponDef>, note = COVENANT_EXPANSION_NOTE): WeaponDef {
  return {
    id, name, kind: 'mass_accelerator', damageType: 'kinetic', damage: 1000, cooldown: 8,
    range: 70, projectileSpeed: 35, accuracy: 0.74, penetration: 0.85, heat: 18,
    antiSmall: false, antiCapital: true, arc: 12,
    ...values,
    provenance: au(name, note),
  };
}

export const COVENANT_EXPANSION_WEAPONS: Record<string, WeaponDef> = {
  /**
   * Point defence, and a light sting against a hull that comes close. It is the faction's own laser, fired in short
   * pulses: fewer shots to a burst than the shared crossover defensive battery (6 against 8), each of the same
   * weight, with a shorter rest, so that it is seen and heard as pulses and comes to the same over a minute. A pulse
   * heats the ship half as much as the shared battery's shot. As a laser it is not stopped by a barrier, and
   * against anything armoured it does next to nothing (armour takes all but the floor of so small a hit): it kills
   * missiles and small craft. How many a class carries decides how many torpedoes reach it, and was set by fighting.
   */
  covenant_pulse_laser: weapon('covenant_pulse_laser', 'Pulse laser cluster (crossover estimate)', {
    signature: 'pulse_laser', kind: 'gardian', damageType: 'laser', damage: 45, cooldown: 0.4, range: 10,
    projectileSpeed: Infinity, accuracy: 0.86, penetration: 0.2, heat: 1,
    burst: { shots: 6, recovery: 2.2 }, antiSmall: true, antiCapital: false, arc: 360,
  }, `${COVENANT_EXPANSION_NOTE} Sized against the shared crossover defensive battery: the same per mount over a minute to within a few parts in a hundred, in bursts of six where it fires eight.`),
  /**
   * A turret that throws unguided bolts of plasma: the fleet's secondary battery, medium range, a wide arc. A bolt
   * is not a slug: a barrier stops under half of it (the simulator's rule for a molten stream), so the turrets are
   * what wears a shielded hull down between the projector's shots. Slow in flight, so it misses what manoeuvres.
   * It puts little heat into the ship: the simulator allows every hull, whatever its size, the same heat a second,
   * and a turret that cost what a projector costs would silence the projector (measured: with a heat of 6 a shot the
   * heavy cruiser fired its eight turrets a quarter of the time and its projectors less than half).
   */
  covenant_plasma_cannon: weapon('covenant_plasma_cannon', 'Plasma cannon turret (crossover estimate)', {
    signature: 'plasma_cannon', kind: 'mass_accelerator', damageType: 'thanix_stream', damage: 400, cooldown: 3.2, range: 58,
    projectileSpeed: 16, accuracy: 0.66, penetration: 0.9, heat: 1, antiCapital: false, arc: 220,
  }, `${COVENANT_EXPANSION_NOTE} 125 a second from one turret: under two fifths of what a battlecruiser's projector averages, at four fifths of its range.`),
  /**
   * The projector in a size a corvette or a destroyer can carry: a third of what the battlecruiser's averages, at
   * four fifths of its range.
   */
  covenant_light_lance: weapon('covenant_light_lance', 'Light energy projector (crossover estimate)', {
    signature: 'energy_projector', kind: 'thanix', damageType: 'thanix_stream', damage: 560, cooldown: 7.5, beamDuration: 1.6,
    range: 58, projectileSpeed: Infinity, penetration: 1, heat: 8, arc: 20,
  }, `${COVENANT_EXPANSION_NOTE} Sized down from the battlecruiser's projector (1,400 a second for 2 s every 8.5 s): 560 a second for 1.6 s every 7.5 s.`),
  /**
   * The projector in a size between the battlecruiser's and the assault carrier's, for the heavy cruiser: a little
   * over half as much again as the battlecruiser's in a second, for a little longer.
   */
  covenant_cruiser_lance: weapon('covenant_cruiser_lance', 'Heavy cruiser energy projector (crossover estimate)', {
    signature: 'energy_projector', kind: 'thanix', damageType: 'thanix_stream', damage: 2200, cooldown: 9, beamDuration: 2.2,
    range: 80, projectileSpeed: Infinity, penetration: 1.2, heat: 26, arc: 18,
  }, `${COVENANT_EXPANSION_NOTE} Sized between the battlecruiser's projector (1,400 a second for 2 s every 8.5 s) and the assault carrier's (3,600 a second for 2.6 s every 10 s): 2,200 a second for 2.2 s every 9 s.`),
  /**
   * The projector in the size only the supercarrier carries: two thirds as much again as the assault carrier's in
   * a second, for longer, at a little more range.
   */
  covenant_super_lance: weapon('covenant_super_lance', 'Supercarrier energy projector (crossover estimate)', {
    signature: 'energy_projector', kind: 'thanix', damageType: 'thanix_stream', damage: 6000, cooldown: 12, beamDuration: 3,
    range: 104, projectileSpeed: Infinity, penetration: 1.5, heat: 26, arc: 16,
  }, `${COVENANT_EXPANSION_NOTE} Sized up from the assault carrier's projector (3,600 a second for 2.6 s every 10 s): 6,000 a second for 3 s every 12 s.`),
  /**
   * The fighter's guns: light plasma bolts, good against other small craft and of little account against a hull.
   * One and a half times an Alliance fighter's cannon a shot, a little slower firing.
   */
  covenant_fighter_plasma: weapon('covenant_fighter_plasma', 'Fighter plasma cannon (crossover estimate)', {
    signature: 'plasma_cannon', kind: 'mass_accelerator', damageType: 'thanix_stream', damage: 9, cooldown: 0.3, range: 5.5,
    projectileSpeed: 13, accuracy: 0.5, penetration: 0.3, heat: 1, antiSmall: true, antiCapital: false, arc: 24,
  }),
  /**
   * The fighter's heavy weapon: a slow, guided charge of plasma, two to a sortie, which is what makes a wing a
   * threat to a warship. Twice an Alliance fighter's torpedo, against hulls twenty times the size.
   */
  covenant_fighter_charge: weapon('covenant_fighter_charge', 'Fighter plasma charge (crossover estimate)', {
    signature: 'plasma_torpedo', kind: 'missile', damageType: 'warhead', damage: 260, cooldown: 12, range: 12,
    projectileSpeed: 2.4, missileHp: 14, magazine: 2, penetration: 0.95, accuracy: 0.85, heat: 3, arc: 60,
  }),
};

const hp = (weaponId: string, offset: [number, number, number], facing = 0, count = 1): HardpointDef => ({ weaponId, offset, facing, count });
interface HullInput {
  id: string; name: string; shortName: string; role: ShipRole;
  lengthM: number; hull: number; armour: number; barriers: number; barrierRegen: number;
  maxSpeed: number; acceleration: number; turnRate: number; sensorRange: number;
  signature: number; ecm: number; crewQuality: number; hardpoints: HardpointDef[]; pointValue: number; description: string;
  fighterComplement?: { classId: string; count: number };
  /** What the figures were sized against, for the record every figure of the class carries. */
  basis: string;
}
function hull(p: HullInput): ShipClassDef {
  const { basis, ...cls } = p, note = `${COVENANT_EXPANSION_NOTE} ${basis}`;
  return {
    ...cls, faction: 'covenant',
    designProvenance: au(`${p.name}: an original design made for this simulator's Covenant crossover fleet. It does not reproduce a ship of the Halo setting; its name, shape and colours are this project's own.`, note),
    lengthM: au(p.lengthM, `${note} The length is this design's own.`), hull: au(p.hull, note), armour: au(p.armour, note), barriers: au(p.barriers, note),
    barrierRegen: au(p.barrierRegen, note), maxSpeed: au(p.maxSpeed, note), acceleration: au(p.acceleration, note),
    turnRate: au(p.turnRate, note), sensorRange: au(p.sensorRange, note),
  };
}

/*
 * Hardpoints are where the model has the weapon (rendering/ships/haloCovenant.ts records each feature it draws,
 * and tests/halo-covenant.test.ts holds the two to each other). Offsets are in metres from the middle of the hull
 * as drawn: x to starboard, y up, z toward the bow.
 */
export const COVENANT_EXPANSION_SHIPS: Record<string, ShipClassDef> = {
  covenant_votary: hull({
    id: 'covenant_votary', name: 'Votary strike fighter', shortName: 'Votary', role: 'fighter',
    lengthM: 26, hull: 70, armour: 3, barriers: 150, barrierRegen: 12,
    maxSpeed: 3.7, acceleration: 1.5, turnRate: 88, sensorRange: 32, signature: 0.07, ecm: 0.12, crewQuality: 1,
    hardpoints: [hp('covenant_fighter_plasma', [0, 0, 12], 0, 2), hp('covenant_fighter_charge', [0, -2, 3], 0, 1)],
    pointValue: 12,
    basis: 'Sized against an Alliance fighter (hull 30, barriers 25) and the scale of the hulls it attacks, which are twenty times a Mass Effect cruiser: a small shield far stronger than the craft under it.',
    description: 'Crossover sandbox, original design. A single-seat strike craft on drooping wings with a plasma cannon at each tip and two guided plasma charges under its belly. It is shielded, which no Mass Effect fighter of its size is, and a little slower than one. Carried by the Ostiary-class light carrier and the Cathedra-class supercarrier. Every figure is an AU estimate.',
  }),
  covenant_thurifer: hull({
    id: 'covenant_thurifer', name: 'Thurifer-class heavy corvette', shortName: 'Thurifer', role: 'frigate',
    lengthM: 640, hull: 3800, armour: 70, barriers: 5600, barrierRegen: 45,
    maxSpeed: 1.05, acceleration: 0.26, turnRate: 12, sensorRange: 150, signature: 1.1, ecm: 0.3, crewQuality: 1,
    hardpoints: [
      hp('covenant_light_lance', [0, -1, 115]), hp('covenant_plasma_cannon', [86, 16, 130], 70), hp('covenant_plasma_cannon', [-86, 16, 130], -70),
      hp('covenant_pulse_laser', [0, -38, -34], 0, 2),
    ],
    pointValue: 470,
    basis: 'Sized against the CCS-class battlecruiser (hull 21,000, barriers 32,000, 1,600 points): under a fifth of its protection and four tenths of its fire, and half as fast again.',
    description: 'Crossover sandbox, original design. The fleet\'s scout and screen: a short pod of a hull with two long prongs reaching forward either side of a light energy projector, a plasma turret on each prong. Fast for its size and lightly built; its shield is more than its hull. Every figure is an AU estimate.',
  }),
  covenant_lector: hull({
    id: 'covenant_lector', name: 'Lector-class heavy destroyer', shortName: 'Lector', role: 'frigate',
    lengthM: 1240, hull: 9000, armour: 100, barriers: 13500, barrierRegen: 90,
    maxSpeed: 0.88, acceleration: 0.2, turnRate: 8, sensorRange: 165, signature: 1.9, ecm: 0.26, crewQuality: 1,
    hardpoints: [
      hp('covenant_light_lance', [0, -150, 272]), hp('covenant_plasma_torpedo', [100, -47, -120], 90),
      hp('covenant_plasma_torpedo', [-100, -47, -120], -90), hp('covenant_plasma_cannon', [31, -8, 312], 70),
      hp('covenant_plasma_cannon', [-31, -8, 312], -70), hp('covenant_pulse_laser', [0, -12, 447], 0, 2), hp('covenant_pulse_laser', [0, -86, -317]),
    ],
    pointValue: 900,
    basis: 'Sized against the CCS-class battlecruiser (hull 21,000, barriers 32,000, 1,600 points): about four tenths of its protection and three quarters of its fire.',
    description: 'Crossover sandbox, original design. An escort that hunts other escorts: a slender hull under a tall swept sail, a light projector in a pod under its forward keel, a plasma torpedo bay in a sponson on each flank and a plasma turret on each shoulder. It keeps station with the cruisers and turns faster than they do. Every figure is an AU estimate.',
  }),
  covenant_cantor: hull({
    id: 'covenant_cantor', name: 'Cantor-class light cruiser', shortName: 'Cantor', role: 'cruiser',
    lengthM: 1060, hull: 10000, armour: 115, barriers: 17000, barrierRegen: 110,
    maxSpeed: 0.78, acceleration: 0.17, turnRate: 6, sensorRange: 175, signature: 2.1, ecm: 0.25, crewQuality: 1,
    hardpoints: [
      hp('covenant_plasma_lance', [0, -13, 64]), hp('covenant_plasma_cannon', [244, 17, 289], 70), hp('covenant_plasma_cannon', [-244, 17, 289], -70),
      hp('covenant_plasma_cannon', [250, 28, 6], 70), hp('covenant_plasma_cannon', [-250, 28, 6], -70),
      hp('covenant_pulse_laser', [0, -58, -204], 0, 2), hp('covenant_pulse_laser', [0, 25, -445]),
    ],
    pointValue: 1350,
    basis: 'Sized against the CCS-class battlecruiser (hull 21,000, barriers 32,000, 1,600 points): half its protection, the same projector, and four turrets where it has torpedoes. Fought one against one the two are a match (two wins each over four seeds), which is why it is priced nearer the battlecruiser than its protection alone would put it.',
    description: 'Crossover sandbox, original design. A squat, broad hull shaped like a horseshoe: a low body aft and two horns reaching forward round an open bay, with a battlecruiser\'s energy projector set in the back of the bay and two plasma turrets along each horn. It is shorter than a destroyer and far broader, and it fights at close quarters. Every figure is an AU estimate.',
  }),
  covenant_exarch: hull({
    id: 'covenant_exarch', name: 'Exarch-class heavy cruiser', shortName: 'Exarch', role: 'cruiser',
    lengthM: 2480, hull: 40000, armour: 145, barriers: 64000, barrierRegen: 280,
    maxSpeed: 0.6, acceleration: 0.11, turnRate: 3.6, sensorRange: 195, signature: 3.4, ecm: 0.26, crewQuality: 1.05,
    hardpoints: [
      hp('covenant_cruiser_lance', [374, -88, 826]), hp('covenant_cruiser_lance', [-374, -88, 826]),
      hp('covenant_plasma_torpedo', [490, -88, -189], 90, 2), hp('covenant_plasma_torpedo', [-490, -88, -189], -90, 2),
      hp('covenant_plasma_cannon', [69, 38, 673], 70), hp('covenant_plasma_cannon', [-69, 38, 673], -70),
      hp('covenant_plasma_cannon', [415, -19, 403], 70), hp('covenant_plasma_cannon', [-415, -19, 403], -70),
      hp('covenant_plasma_cannon', [418, -27, -657], 70), hp('covenant_plasma_cannon', [-418, -27, -657], -70),
      hp('covenant_plasma_cannon', [89, 59, -829], 70), hp('covenant_plasma_cannon', [-89, 59, -829], -70),
      hp('covenant_pulse_laser', [0, 11, 994], 0, 2), hp('covenant_pulse_laser', [0, -157, -238], 0, 4),
      hp('covenant_pulse_laser', [0, -138, -1026], 0, 2),
    ],
    pointValue: 3800,
    basis: 'Sized between the CCS-class battlecruiser (hull 21,000, barriers 32,000, 1,600 points) and the CAS-class assault carrier (hull 84,000, barriers 125,000, 7,400 points): twice the battlecruiser\'s protection and, on paper, three times its fire; less in practice, because the simulator allows one hull only so much heat a second.',
    description: 'Crossover sandbox, original design. Three hulls abreast: a long humped centre hull and an outrigger either side, joined to it by arched pylons. Each outrigger carries a projector half as heavy again as a battlecruiser\'s in its bow and plasma torpedo bays in its flank; eight plasma turrets stand along the three backs. Slow to turn, and the heaviest ship of the line short of a carrier. Every figure is an AU estimate.',
  }),
  covenant_ostiary: hull({
    id: 'covenant_ostiary', name: 'Ostiary-class light carrier', shortName: 'Ostiary', role: 'carrier',
    lengthM: 1900, hull: 19000, armour: 120, barriers: 30000, barrierRegen: 160,
    maxSpeed: 0.62, acceleration: 0.12, turnRate: 4.2, sensorRange: 200, signature: 2.8, ecm: 0.26, crewQuality: 1.05,
    hardpoints: [
      hp('covenant_light_lance', [0, -123, 765]), hp('covenant_plasma_cannon', [220, 99, -2], 70), hp('covenant_plasma_cannon', [-220, 99, -2], -70),
      hp('covenant_plasma_cannon', [226, 104, -574], 70), hp('covenant_plasma_cannon', [-226, 104, -574], -70),
      hp('covenant_pulse_laser', [0, -107, 379], 0, 3), hp('covenant_pulse_laser', [0, 138, -460], 0, 3),
    ],
    fighterComplement: { classId: 'covenant_votary', count: 24 },
    pointValue: 1900,
    basis: 'Sized against the CCS-class battlecruiser (hull 21,000, barriers 32,000, 1,600 points): a little less protection, a third of its guns, and a wing of twenty-four fighters, which is what an Alliance carrier has.',
    description: 'Crossover sandbox, original design. A carrier small enough to go with the cruisers: a slender spine of a hull under a broad arched roof that stands on two side walls, open beneath and open forward. Twenty-four Votary fighters hang in racks under the roof and leave through the arch. It carries a light projector under its bow and a plasma turret on each corner of the roof, and it stands off. Every figure is an AU estimate.',
  }),
  covenant_cathedra: hull({
    id: 'covenant_cathedra', name: 'Cathedra-class supercarrier', shortName: 'Cathedra', role: 'carrier',
    lengthM: 14400, hull: 290000, armour: 290, barriers: 460000, barrierRegen: 1050,
    maxSpeed: 0.3, acceleration: 0.03, turnRate: 1.1, sensorRange: 300, signature: 11, ecm: 0.3, crewQuality: 1.15,
    hardpoints: [
      hp('covenant_super_lance', [0, -262, 6221], 0, 2), hp('covenant_heavy_lance', [0, -1947, 3370], 0, 2),
      hp('covenant_plasma_torpedo', [2486, -679, -288], 90, 3), hp('covenant_plasma_torpedo', [-2486, -679, -288], -90, 3),
      hp('covenant_plasma_cannon', [1223, 267, 4320], 70, 2), hp('covenant_plasma_cannon', [-1223, 267, 4320], -70, 2),
      hp('covenant_plasma_cannon', [1743, 376, 2448], 70, 2), hp('covenant_plasma_cannon', [-1743, 376, 2448], -70, 2),
      hp('covenant_plasma_cannon', [1997, 423, 576], 70, 2), hp('covenant_plasma_cannon', [-1997, 423, 576], -70, 2),
      hp('covenant_plasma_cannon', [1908, 430, -1440], 70, 2), hp('covenant_plasma_cannon', [-1908, 430, -1440], -70, 2),
      hp('covenant_plasma_cannon', [1389, 364, -3168], 70, 2), hp('covenant_plasma_cannon', [-1389, 364, -3168], -70, 2),
      hp('covenant_pulse_laser', [1296, 475, 1440], 0, 6), hp('covenant_pulse_laser', [-1296, 475, 1440], 0, 6),
      hp('covenant_pulse_laser', [1296, -1005, -1152], 0, 6), hp('covenant_pulse_laser', [-1296, -1005, -1152], 0, 6),
    ],
    fighterComplement: { classId: 'covenant_votary', count: 60 },
    pointValue: 27000,
    basis: 'Sized against the CAS-class assault carrier (hull 84,000, barriers 125,000, 7,400 points) at about three and a half times its protection and nearly three times its fire on paper, and against the crossover battleships (the Retribution: hull 460,000, barriers 390,000, 31,000 points), which it does not match gun for gun.',
    description: 'Crossover sandbox, original design. A fleet\'s flagship and its base, fourteen kilometres long. In plan a great leaf, pointed at the bow and broadest forward of amidships, with two long tails trailing from its quarters: a ribbed carapace over a plainer shell, and between the two, round the whole rim, a dark canyon lit by the mouths of its hangars. Two projectors heavier than any other ship\'s look out from between the shells at the bow; a deep keel blade under the fore body carries two more of the assault carrier\'s size at its foot; a tall sail stands over the stern. It carries sixty Votary fighters. No ship of either Halo crossover fleet is longer. Every figure is an AU estimate.',
  }),
};
