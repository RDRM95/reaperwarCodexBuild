import * as THREE from 'three';
import { at, zCylinder } from '../geometry';
import { assemble, newParts, type Parts } from './alliance';
import { loft, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * The Reapers' other canon vessels: the Collector cruiser, the troop transport and the processor ship.
 *
 * The owner asked (11 Dec 2026) for "canon reaper ships beyond destroyer and capital", which "must fit in canon
 * design and function". The owner's atlas (its Reaper fleet taxonomy and catalogue entries ME-056, ME-057, ME-059)
 * gives what canon establishes:
 *
 * - **Collector cruiser**: a shipped hull of Mass Effect 2. The atlas holds five pictures of it (its legacy
 *   Prothean and Collectors folder, items 018 to 022; unsourced illustrations of the games' model): a long bundle
 *   of rough plates, like slabs of rock, round a central axis and open at the bow, with a mechanical ring of
 *   spokes and spines round the stern, and green light in the seams. Built from those.
 * - **Troop transport** and **processor ship**: canon types by the codex's text, whose exteriors the atlas says
 *   are not established and "must remain labelled adaptations". These two hulls are therefore the simulator's
 *   own, in the Reapers' graphite and red, and are labelled as adaptations wherever they are described.
 *
 * Original procedural geometry; nothing is taken from any picture but what it shows.
 */
type Add = (layer: keyof Parts, ...gs: THREE.BufferGeometry[]) => void;
const adder = (parts: Parts, L: number): Add => (layer, ...gs) => { for (const g of gs) parts[layer].push(g.scale(L, L, L)); };
const slab = (stations: LoftStation[], chamfer = 0.35): THREE.BufferGeometry => loft(stations, { section: 'chamfer', chamfer });
const round = (stations: LoftStation[], sides = 14, power = 2.3): THREE.BufferGeometry => loft(stations, { section: 'round', sides, power });
/** A shape built along z about the axis, moved out to a radius and turned round the axis to an angle. */
const about = (g: THREE.BufferGeometry, radius: number, angle: number): THREE.BufferGeometry => g.translate(0, radius, 0).rotateZ(angle);

/**
 * Collector cruiser. Six long plates of rough rock round the axis, no two the same length, each drawn to a point:
 * the bow is their points with the mouth open between them, and the particle beam is fired from the mouth. Dark
 * structure under the plates with green light in the seams between them; eye-shaped weapons on the flanks. Aft, bare machinery: a ring on spokes,
 * spines standing out from it, a hub, and one drive.
 */
export function buildCollectorCruiser(): BuiltShip {
  const L = 11, parts = newParts(), add = adder(parts, L);
  const reach = [1, 0.84, 0.93, 0.78, 0.97, 0.88];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26, k = reach[i], tip = -0.24 + 0.74 * k;
    add('hull', about(slab([
      { z: -0.3, w: 0.026, top: 0.012, bottom: 0.016 }, { z: -0.22, w: 0.04, top: 0.022, bottom: 0.026 }, { z: 0.02, w: 0.042, top: 0.024, bottom: 0.028 },
      { z: tip - 0.2, w: 0.034, top: 0.018, bottom: 0.024 }, { z: tip - 0.05, w: 0.018, top: 0.008, bottom: 0.012 }, { z: tip, w: 0.003, top: 0.002, bottom: 0.003 },
    ]), 0.066, a));
    // A second, smaller slab lapped over each plate's after half: the rock is in layers.
    add('hull', about(slab([{ z: -0.26, w: 0.03, top: 0.012, bottom: 0.008 }, { z: -0.1, w: 0.034, top: 0.014, bottom: 0.008 }, { z: 0.08 * k, w: 0.012, top: 0.004, bottom: 0.004 }]), 0.094, a + 0.12));
    // The seam between this plate and the next: dark, with a line of green light in it.
    const seam = a + Math.PI / 6;
    add('hullDark', about(slab([{ z: -0.28, w: 0.012, top: 0.008, bottom: 0.02 }, { z: 0.24 * k, w: 0.008, top: 0.004, bottom: 0.014 }], 0.25), 0.05, seam));
    for (let j = 0; j < 5; j++) add('windows', about(new THREE.BoxGeometry(0.007, 0.008, 0.036).translate(0, 0, -0.21 + j * 0.085 * k), 0.09 - j * 0.006, seam));
  }
  // The core the plates stand round, and the mouth: lit from within.
  add('hullDark', at(zCylinder(0.03, 0.05, 0.6, 12), 0, 0, -0.02));
  add('windows', at(zCylinder(0.02, 0.026, 0.006, 12), 0, 0, 0.284));
  // The eye-shaped weapons on its flanks, its point defence (Mass Effect Wiki, Collector Cruiser: "leaf-shaped pods
  // with a green central lens ringed by petal-like plates", as the owner's reference of 18 Dec 2026 reads the
  // picture). Two a side, standing proud of the plates.
  for (const side of [-1, 1]) for (const z of [0.1, -0.08]) {
    const eye = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateY(side * Math.PI / 2).translate(side * 0.094, 0.004, z);
    add('hullDark', eye(zCylinder(0.026, 0.03, 0.012, 10)));
    add('windows', eye(zCylinder(0.011, 0.011, 0.004, 10).translate(0, 0, 0.008)));
    for (let k = 0; k < 6; k++) add('accent', eye(new THREE.BoxGeometry(0.012, 0.02, 0.004).translate(0, 0.022, 0.007).rotateZ((k / 6) * Math.PI * 2)));
  }
  // The stern: a ring on eight spokes, a spine standing out from the ring over each, a hub, and the drive.
  const ringZ = -0.36, R = 0.125;
  add('accent', new THREE.TorusGeometry(R, 0.011, 6, 28).translate(0, 0, ringZ));
  add('accent', new THREE.TorusGeometry(R * 0.6, 0.006, 5, 24).translate(0, 0, ringZ - 0.03));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add('accent', about(new THREE.BoxGeometry(0.008, R, 0.012).translate(0, 0, ringZ), R / 2, a));
    add('accent', about(new THREE.CylinderGeometry(0.0012, 0.006, i % 2 ? 0.07 : 0.12, 5).translate(0, 0, ringZ), R + (i % 2 ? 0.035 : 0.06), a));
  }
  // Three long spines raked aft from the hub.
  for (let i = 0; i < 3; i++) add('accent', about(new THREE.CylinderGeometry(0.001, 0.005, 0.16, 5).rotateX(-1.05).translate(0, 0, -0.43), 0.07, (i / 3) * Math.PI * 2 + 0.5));
  add('accent', at(zCylinder(0.05, 0.062, 0.14, 12), 0, 0, -0.38));
  add('hullDark', at(zCylinder(0.046, 0.04, 0.06, 12, true), 0, 0, -0.47));
  add('engine', at(zCylinder(0.036, 0.03, 0.008, 12), 0, 0, -0.496));
  const built = assemble(parts, 'collector', [new THREE.Vector3(0, 0, -0.5 * L)], L, new THREE.Vector3(0, 0, 0.3 * L), 0x8dffb0);
  built.group.name = 'Collector cruiser';
  return built;
}

/**
 * Reaper troop transport (the simulator's adaptation of a canon type). A barge: a small Reaper's head and two
 * short arms forward, as the thing that steers it would have, and behind it a long hold in five cells, ribbed
 * between, with doors along its belly lit red from within, and two drives. Nothing on it is a weapon to see.
 */
export function buildReaperTransport(): BuiltShip {
  const L = 6, parts = newParts(), add = adder(parts, L);
  // The head: a pointed carapace, peaked along its back, with a dark underside.
  add('hull', round([{ z: 0.16, w: 0.045, top: 0.03, bottom: 0.014 }, { z: 0.27, w: 0.08, top: 0.046, bottom: 0.02 }, { z: 0.4, w: 0.05, top: 0.028, bottom: 0.014 }, { z: 0.5, w: 0.004, top: 0.003, bottom: 0.003 }]));
  add('hullDark', round([{ z: 0.18, w: 0.04, top: 0.004, bottom: 0.03 }, { z: 0.3, w: 0.06, top: 0.004, bottom: 0.034 }, { z: 0.42, w: 0.02, top: 0.004, bottom: 0.014 }], 10));
  add('windows', at(new THREE.BoxGeometry(0.03, 0.004, 0.006), 0, -0.012, 0.455));
  for (const side of [-1, 1]) {
    // A short arm folded forward under either side of the head.
    add('hullDark', slab([{ z: 0.2, w: 0.012, top: 0.01, bottom: 0.012, x: side * 0.06, y: -0.03 }, { z: 0.36, w: 0.008, top: 0.006, bottom: 0.01, x: side * 0.07, y: -0.04 }, { z: 0.46, w: 0.002, top: 0.002, bottom: 0.004, x: side * 0.05, y: -0.034 }], 0.3));
  }
  // The neck, and the hold in five cells with a rib between each.
  add('hullDark', at(zCylinder(0.03, 0.04, 0.1, 10), 0, 0, 0.13));
  for (let i = 0; i < 5; i++) {
    const z0 = -0.44 + i * 0.105;
    add('hull', round([{ z: z0, w: 0.062, top: 0.04, bottom: 0.046 }, { z: z0 + 0.02, w: 0.074, top: 0.05, bottom: 0.054 }, { z: z0 + 0.075, w: 0.074, top: 0.05, bottom: 0.054 }, { z: z0 + 0.095, w: 0.062, top: 0.04, bottom: 0.046 }], 12, 3));
    add('hullDark', round([{ z: z0 + 0.094, w: 0.056, top: 0.036, bottom: 0.042 }, { z: z0 + 0.106, w: 0.056, top: 0.036, bottom: 0.042 }], 12, 3));
    // The door under each cell, lit from within, and a light on either flank.
    add('windows', at(new THREE.BoxGeometry(0.05, 0.003, 0.05), 0, -0.0535, z0 + 0.0475));
    for (const side of [-1, 1]) add('windows', at(new THREE.BoxGeometry(0.003, 0.006, 0.012), side * 0.0745, 0.004, z0 + 0.0475));
  }
  // A spine along the hold's back, and the drives.
  add('accent', slab([{ z: -0.44, w: 0.012, top: 0.012, bottom: 0.004, y: 0.05 }, { z: 0.08, w: 0.012, top: 0.012, bottom: 0.004, y: 0.05 }], 0.3));
  const nodes: THREE.Vector3[] = [];
  add('hullDark', round([{ z: -0.5, w: 0.05, top: 0.034, bottom: 0.04 }, { z: -0.44, w: 0.062, top: 0.04, bottom: 0.046 }], 12, 3));
  for (const side of [-1, 1]) {
    add('engine', at(zCylinder(0.02, 0.016, 0.006, 10), side * 0.026, -0.004, -0.502));
    nodes.push(new THREE.Vector3(side * 0.026 * L, -0.004 * L, -0.505 * L));
  }
  const built = assemble(parts, 'reaper', nodes, L, new THREE.Vector3(0, 0, 0.5 * L), 0xff5a1f);
  built.group.name = 'Reaper troop transport (adaptation)';
  return built;
}

/**
 * Reaper processor ship (the simulator's adaptation of a canon type). The ship a harvest is for, which lands
 * among a population: a great ribbed body, broad and deep, with a long maw open along its belly and lit red, four
 * legs folded against its flanks for when it stands, a row of spines along its back, and three drives.
 */
export function buildReaperProcessor(): BuiltShip {
  const L = 9, parts = newParts(), add = adder(parts, L);
  const body: LoftStation[] = [
    { z: -0.46, w: 0.09, top: 0.07, bottom: 0.08 }, { z: -0.34, w: 0.17, top: 0.13, bottom: 0.14 }, { z: 0.14, w: 0.18, top: 0.13, bottom: 0.15 },
    { z: 0.36, w: 0.11, top: 0.07, bottom: 0.1 }, { z: 0.5, w: 0.02, top: 0.014, bottom: 0.03 },
  ];
  add('hull', round(body, 16, 2.6));
  // Ribs round the body.
  for (const z of [-0.3, -0.2, -0.1, 0, 0.1, 0.2]) {
    const k = z > 0.14 ? 1 - (z - 0.14) * 1.6 : 1;
    add('hullDark', round([{ z: z - 0.012, w: 0.183 * k, top: 0.134 * k, bottom: 0.154 * k }, { z: z + 0.012, w: 0.183 * k, top: 0.134 * k, bottom: 0.154 * k }], 16, 2.6));
  }
  // The maw along the belly: a dark frame, red within.
  add('hullDark', at(new THREE.BoxGeometry(0.13, 0.02, 0.46), 0, -0.146, -0.08));
  add('windows', at(new THREE.BoxGeometry(0.09, 0.006, 0.4), 0, -0.158, -0.08));
  for (const side of [-1, 1]) {
    // Two legs a side, folded against the flank: an upper part raked aft and a lower part drawn to a point.
    for (const z of [0.12, -0.22]) {
      add('hullDark', slab([{ z: z + 0.1, w: 0.02, top: 0.03, bottom: 0.03, x: side * 0.19, y: -0.02 }, { z: z - 0.04, w: 0.016, top: 0.024, bottom: 0.024, x: side * 0.215, y: -0.06 }], 0.3));
      add('hullDark', slab([{ z: z - 0.03, w: 0.014, top: 0.02, bottom: 0.02, x: side * 0.215, y: -0.07 }, { z: z + 0.08, w: 0.004, top: 0.006, bottom: 0.006, x: side * 0.2, y: -0.15 }], 0.3));
    }
    for (let i = 0; i < 7; i++) add('windows', at(new THREE.BoxGeometry(0.003, 0.008, 0.016), side * 0.181, 0.03, -0.28 + i * 0.07));
  }
  // Spines along the back, tallest amidships.
  for (let i = 0; i < 6; i++) {
    const z = -0.3 + i * 0.1, h = 0.03 + 0.03 * Math.sin((i / 5) * Math.PI);
    add('accent', slab([{ z: z - 0.03, w: 0.006, top: h, bottom: 0, y: 0.125 }, { z: z + 0.01, w: 0.004, top: h * 0.5, bottom: 0, y: 0.125 }, { z: z + 0.035, w: 0.002, top: 0.002, bottom: 0, y: 0.125 }], 0.2));
  }
  const nodes: THREE.Vector3[] = [];
  for (const [x, y] of [[0, 0.03], [-0.045, -0.035], [0.045, -0.035]] as const) {
    add('hullDark', at(zCylinder(0.034, 0.03, 0.05, 12, true), x, y, -0.475));
    add('engine', at(zCylinder(0.026, 0.022, 0.008, 12), x, y, -0.498));
    nodes.push(new THREE.Vector3(x * L, y * L, -0.5 * L));
  }
  const built = assemble(parts, 'reaper', nodes, L, new THREE.Vector3(0, 0, 0.5 * L), 0xff5a1f);
  built.group.name = 'Reaper processor ship (adaptation)';
  return built;
}
