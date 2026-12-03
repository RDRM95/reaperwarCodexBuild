import * as THREE from 'three';
import { at, rot, taperedTube, zCylinder } from '../geometry';
import { curve, finish, parts, sphere, type Parts } from './crossover';
import { armourBlock, loft, loftSurface, loftWidth, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * The four Halo crossover hulls, rebuilt against the owner's reference atlas (3 Dec 2026).
 *
 * They had been two generic shapes: both UNSC ships one stepped wedge, both Covenant ships one lens with ribs.
 * Each is now laid out from the views the atlas holds of that class: procedural geometry written here, no
 * extracted mesh or texture. What the views do not show (undersides, exact sterns) is reconstruction, and is
 * said to be in `docs/apex/REFERENCE_ATLAS_2026-12-03.md`, which lists the image IDs used for each.
 *
 * Proportions are of the class's published length, breadth and height. Everything is in shares of the hull's
 * length, +z the bow; `finish` scales the whole to the catalogue length.
 */

type Layer = keyof Parts;

/** Drive nozzles of different sizes on a stern: a dark bell and a lit disc inside it. */
function nozzles(p: Parts, at_: readonly [number, number, number][], z: number): { nodes: THREE.Vector3[]; scales: number[] } {
  const nodes: THREE.Vector3[] = [], scales: number[] = [], largest = Math.max(...at_.map((n) => n[2]));
  for (const [x, y, r] of at_) {
    p.hullDark.push(at(zCylinder(r * 1.18, r, r * 1.5, 12, true), x, y, z + r * 0.6));
    p.engine.push(at(zCylinder(r * 0.86, r * 0.86, r * 0.12, 12), x, y, z + r * 0.2));
    nodes.push(new THREE.Vector3(x, y, z));
    scales.push(0.45 + 0.55 * r / largest);
  }
  return { nodes, scales };
}

/**
 * UNSC Marathon-class heavy cruiser. A tall, narrow keel carrying four armour blocks with their edges cut off,
 * each larger than the one ahead, parted by necks where the dark structure shows; slabs of armour standing off
 * the flanks; twin MAC bores in the bow block; a ventral fin and forward antennae; primaries over secondaries aft.
 */
export function buildUnscMarathon(): BuiltShip {
  const p = parts();
  const block = (layer: Layer, w: number, top: number, bottom: number, z0: number, z1: number, taper = 1, y = 0): void => { p[layer].push(armourBlock(w, top, bottom, z0, z1, taper, 0.3, y)); };
  // The keel: what shows in the necks between the blocks.
  block('hullDark', 0.052, 0.064, 0.072, -0.46, 0.45);
  // Bow gun block and its prow.
  block('hull', 0.066, 0.078, 0.084, 0.305, 0.455, 0.9);
  block('hull', 0.05, 0.05, 0.064, 0.455, 0.497, 0.82);
  for (const side of [-1, 1]) {
    p.hullDark.push(at(zCylinder(0.011, 0.011, 0.05, 10), side * 0.019, -0.012, 0.478));
    p.engine.push(at(zCylinder(0.006, 0.006, 0.004, 10), side * 0.019, -0.012, 0.5));
    // Antennae from under the bow.
    p.hullDark.push(at(rot(zCylinder(0.0022, 0.003, 0.13, 5), 0.12, side * 0.1, 0), side * 0.04, -0.085, 0.46));
  }
  // Forward, midships and stern blocks.
  block('hull', 0.09, 0.098, 0.102, 0.05, 0.268, 0.9);
  block('hull', 0.106, 0.112, 0.118, -0.235, 0.012, 0.95);
  block('hull', 0.098, 0.124, 0.118, -0.475, -0.272);
  block('hullDark', 0.086, 0.106, 0.1, -0.5, -0.47, 0.94);
  for (const side of [-1, 1]) {
    // Armour standing off the flanks, and the dark gap behind it.
    p.hull.push(at(armourBlock(0.007, 0.07, 0.076, 0.07, 0.25, 0.9), side * 0.106, 0, 0));
    p.hull.push(at(armourBlock(0.008, 0.086, 0.09, -0.215, -0.01, 0.95), side * 0.123, 0, 0));
    p.hull.push(at(armourBlock(0.007, 0.07, 0.06, -0.46, -0.29), side * 0.112, 0.03, 0));
    // Hangar slot in the midships flank, lit from inside.
    p.hullDark.push(at(new THREE.BoxGeometry(0.004, 0.03, 0.12), side * 0.1325, -0.03, -0.11));
    p.windows.push(at(new THREE.BoxGeometry(0.003, 0.008, 0.1), side * 0.1335, -0.03, -0.11));
    // Missile pods in the forward block's shoulders: two rows of dark hatches.
    for (let i = 0; i < 5; i++) for (const y of [0.05, 0.078]) p.accent.push(at(new THREE.BoxGeometry(0.004, 0.016, 0.022), side * 0.0945, y - 0.03, 0.09 + i * 0.034));
    // Running lights along the stern block.
    for (let i = 0; i < 4; i++) p.windows.push(at(new THREE.BoxGeometry(0.003, 0.004, 0.012), side * 0.12, 0.07, -0.44 + i * 0.04));
  }
  // Dorsal plates over each block, a bridge on the stern block, a mast.
  block('hull', 0.05, 0.008, 0.004, 0.08, 0.24, 0.9, 0.104);
  block('hull', 0.062, 0.009, 0.004, -0.21, -0.02, 0.95, 0.119);
  block('hull', 0.034, 0.03, 0, -0.42, -0.31, 0.85, 0.124);
  p.windows.push(at(new THREE.BoxGeometry(0.05, 0.005, 0.004), 0, 0.142, -0.312));
  p.hullDark.push(at(new THREE.BoxGeometry(0.004, 0.05, 0.012), 0, 0.175, -0.39));
  // Keel fin under the stern.
  p.hullDark.push(at(armourBlock(0.006, 0, 0.06, -0.44, -0.27, 0.6), 0, -0.115, 0));
  const { nodes, scales } = nozzles(p, [[0.044, 0.04, 0.036], [-0.044, 0.04, 0.036], [0.05, -0.052, 0.022], [-0.05, -0.052, 0.022]], -0.5);
  return finish(p, 'unsc', 11.92, nodes, new THREE.Vector3(0, -0.012, 0.5), scales);
}

/**
 * UNSC Infinity-class supercarrier. A long shallow blade: a chisel prow, a flat back carrying a stepped
 * superstructure from amidships aft, a keel that deepens toward the stern, bay doors down both flanks, and a
 * stern that is all drive: one great primary, two secondaries and six auxiliaries.
 */
export function buildUnscInfinity(): BuiltShip {
  const p = parts();
  const block = (layer: Layer, w: number, top: number, bottom: number, z0: number, z1: number, taper = 1, y = 0): void => { p[layer].push(armourBlock(w, top, bottom, z0, z1, taper, 0.3, y)); };
  p.hull.push(loft([
    { z: 0.5, w: 0.02, top: 0.006, bottom: 0.012, y: -0.004 }, { z: 0.44, w: 0.04, top: 0.016, bottom: 0.022 },
    { z: 0.3, w: 0.056, top: 0.024, bottom: 0.032 }, { z: 0.05, w: 0.066, top: 0.03, bottom: 0.042 },
    { z: -0.2, w: 0.071, top: 0.032, bottom: 0.048 }, { z: -0.45, w: 0.073, top: 0.034, bottom: 0.05 }, { z: -0.488, w: 0.066, top: 0.03, bottom: 0.046 },
  ], { section: 'chamfer', chamfer: 0.34 }));
  // Superstructure, in three steps, and the bridge.
  block('hull', 0.04, 0.016, 0, -0.44, 0.16, 0.7, 0.03);
  block('hull', 0.026, 0.014, 0, -0.42, -0.06, 0.8, 0.045);
  block('hull', 0.014, 0.018, 0, -0.39, -0.3, 0.85, 0.058);
  p.windows.push(at(new THREE.BoxGeometry(0.02, 0.003, 0.003), 0, 0.07, -0.3));
  p.hullDark.push(at(new THREE.BoxGeometry(0.003, 0.03, 0.008), 0, 0.09, -0.36));
  // The keel, deepening aft, and two fins under the stern.
  block('hullDark', 0.042, 0, 0.03, -0.46, 0.02, 0.6, -0.04);
  block('hullDark', 0.026, 0, 0.026, -0.45, -0.2, 0.8, -0.068);
  for (const side of [-1, 1]) {
    p.hullDark.push(at(rot(armourBlock(0.004, 0, 0.05, -0.47, -0.36, 0.5), 0, 0, side * 0.5), side * 0.05, -0.045, 0));
    // Flank armour in three lengths, following the hull in toward the bow, each with its bay doors lit.
    const slabs: [number, number, number, number][] = [[0.0745, -0.44, -0.2, 2], [0.0705, -0.18, 0.04, 2], [0.062, 0.06, 0.27, 1]];
    for (const [x, z0, z1, bays] of slabs) {
      p.hull.push(at(armourBlock(0.005, 0.02, 0.026, z0, z1, 0.9), side * x, -0.004, 0));
      for (let i = 0; i < bays; i++) {
        const z = z0 + (z1 - z0) * (i + 0.5) / bays;
        p.hullDark.push(at(new THREE.BoxGeometry(0.003, 0.016, 0.07), side * (x + 0.0045), -0.008, z));
        p.windows.push(at(new THREE.BoxGeometry(0.002, 0.004, 0.056), side * (x + 0.0055), -0.008, z));
      }
    }
    // Heavy MAC bores under the prow.
    p.hullDark.push(at(zCylinder(0.006, 0.006, 0.05, 10), side * 0.012, -0.012, 0.462));
    p.engine.push(at(zCylinder(0.0035, 0.0035, 0.003, 10), side * 0.012, -0.012, 0.488));
    // Dark deck panels inboard of the flank armour, and a band across the bow.
    for (const [z0, z1] of [[-0.4, -0.22], [-0.16, 0.02], [0.08, 0.24]]) p.accent.push(at(armourBlock(0.008, 0.002, 0.001, z0, z1, 0.9), side * 0.052, 0.03, 0));
    p.accent.push(at(new THREE.BoxGeometry(0.014, 0.002, 0.05), side * 0.022, 0.0205, 0.36));
    // Deck lights along the superstructure.
    for (let i = 0; i < 7; i++) p.windows.push(at(new THREE.BoxGeometry(0.002, 0.003, 0.012), side * 0.0405, 0.038, -0.4 + i * 0.075));
  }
  const { nodes, scales } = nozzles(p, [
    [0, -0.006, 0.03], [0.047, -0.004, 0.02], [-0.047, -0.004, 0.02],
    [0.022, -0.04, 0.008], [-0.022, -0.04, 0.008], [0.05, -0.036, 0.008], [-0.05, -0.036, 0.008], [0.026, 0.022, 0.007], [-0.026, 0.022, 0.007],
  ], -0.49);
  return finish(p, 'unsc', 56.94, nodes, new THREE.Vector3(0, -0.012, 0.49), scales);
}

/** A flattened, rounded lobe: half-sizes (x, y, z), centre, and a turn about the vertical. */
function lobe(rx: number, ry: number, rz: number, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry {
  return at(rot(sphere(rx, ry, rz), 0, yaw, 0), x, y, z);
}

/** A small light or drive glow: the same lobe in few faces, since it is lit from within and seen as a point. */
function bead(rx: number, ry: number, rz: number, x: number, y: number, z: number, around = 6, up = 4): THREE.BufferGeometry {
  return at(new THREE.SphereGeometry(1, around, up).scale(rx, ry, rz), x, y, z);
}

/** A strip laid on a hull's back from one plan point to another, following its surface. */
function rib(on: readonly LoftStation[], power: number, from: [number, number], to: [number, number], radius: number, lift = 0.001): THREE.BufferGeometry {
  const points: [number, number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const x = from[0] + (to[0] - from[0]) * i / 5, z = from[1] + (to[1] - from[1]) * i / 5;
    points.push([x, loftSurface(on, x, z, power) + lift, z]);
  }
  return taperedTube(curve(points), (t) => radius * (1 - 0.6 * t), 10, 5);
}

/**
 * Covenant CCS-class battlecruiser (Ket-pattern). In plan: a long capsule of a head, a short neck, a broad thin
 * shield of a body with a raised teardrop shell on its back ringed by a dark trench that sends ribs out to the
 * rim, and a squarer stern block set off from the shield by a notch. Two fins hang raked under the head. The hull
 * is smooth and takes no plating.
 */
export function buildCovenantCcs(): BuiltShip {
  const p = parts();
  // Head and neck.
  p.hull.push(loft([
    { z: 0.5, w: 0, top: 0, y: -0.006 }, { z: 0.488, w: 0.036, top: 0.026, bottom: 0.03, y: -0.006 }, { z: 0.45, w: 0.066, top: 0.044, bottom: 0.05, y: -0.005 },
    { z: 0.38, w: 0.08, top: 0.05, bottom: 0.056, y: -0.004 }, { z: 0.29, w: 0.078, top: 0.048, bottom: 0.052, y: -0.002 }, { z: 0.22, w: 0.064, top: 0.04, bottom: 0.04 },
    { z: 0.165, w: 0.046, top: 0.032, bottom: 0.03, y: 0.002 }, { z: 0.11, w: 0.05, top: 0.034, bottom: 0.03, y: 0.004 }, { z: 0.06, w: 0.06, top: 0.034, bottom: 0.03, y: 0.004 },
  ], { sides: 20, power: 2.2 }));
  // A darker brow plate on the head and a band behind it: the head's panelling at the scale it can be seen.
  p.accent.push(loft([
    { z: 0.475, w: 0, top: 0, y: 0.03 }, { z: 0.44, w: 0.04, top: 0.014, bottom: 0.004, y: 0.03 }, { z: 0.36, w: 0.05, top: 0.016, bottom: 0.004, y: 0.036 },
    { z: 0.28, w: 0.044, top: 0.014, bottom: 0.004, y: 0.036 }, { z: 0.23, w: 0, top: 0, y: 0.032 },
  ], { sides: 14 }));
  // The shield: wide and thin, lens-edged.
  const shield: LoftStation[] = [
    { z: 0.15, w: 0.04, top: 0.012, bottom: 0.012, y: 0.002 }, { z: 0.125, w: 0.12, top: 0.02, bottom: 0.018, y: 0.002 }, { z: 0.08, w: 0.2, top: 0.026, bottom: 0.022, y: 0.002 },
    { z: 0.02, w: 0.236, top: 0.03, bottom: 0.024, y: 0.002 }, { z: -0.05, w: 0.242, top: 0.03, bottom: 0.024, y: 0.002 }, { z: -0.14, w: 0.216, top: 0.028, bottom: 0.022, y: 0.002 },
    { z: -0.23, w: 0.164, top: 0.024, bottom: 0.02, y: 0.002 }, { z: -0.3, w: 0.108, top: 0.018, bottom: 0.016, y: 0.002 }, { z: -0.34, w: 0.05, top: 0.01, bottom: 0.01, y: 0.002 },
  ];
  p.hull.push(loft(shield, { sides: 28 }));
  // The body's depth, under the shell.
  const core: LoftStation[] = [
    { z: 0.13, w: 0.05, top: 0.03, bottom: 0.03, y: 0.003 }, { z: 0.05, w: 0.1, top: 0.042, bottom: 0.04, y: 0.003 }, { z: -0.08, w: 0.136, top: 0.048, bottom: 0.046, y: 0.003 },
    { z: -0.2, w: 0.13, top: 0.046, bottom: 0.044, y: 0.004 }, { z: -0.3, w: 0.1, top: 0.04, bottom: 0.036, y: 0.005 },
  ];
  p.hull.push(loft(core, { sides: 24 }));
  // The shell on its back, pointed toward the neck, and the dark trench round it.
  const shell = (grow: number, y: number, top: number): THREE.BufferGeometry => loft([
    { z: 0.1 + 0.02 * (grow - 1), w: 0, top: 0, y }, { z: 0.05, w: 0.036 * grow, top: top * 0.6, bottom: 0.004, y }, { z: -0.04, w: 0.076 * grow, top: top * 0.92, bottom: 0.004, y },
    { z: -0.13, w: 0.098 * grow, top, bottom: 0.004, y }, { z: -0.21, w: 0.086 * grow, top: top * 0.86, bottom: 0.004, y }, { z: -0.255, w: 0.05 * grow, top: top * 0.5, bottom: 0.004, y },
    { z: -0.27 - 0.02 * (grow - 1), w: 0, top: 0, y },
  ], { sides: 20 });
  p.hullDark.push(shell(1.2, 0.038, 0.016));
  p.accent.push(shell(1, 0.044, 0.03));
  p.windows.push(bead(0.012, 0.004, 0.03, 0, 0.074, -0.15));
  // The stern block, squarer, with its dome and two prongs aft.
  p.hull.push(loft([
    { z: -0.27, w: 0.07, top: 0.03, bottom: 0.026, y: 0.006 }, { z: -0.315, w: 0.136, top: 0.044, bottom: 0.034, y: 0.007 }, { z: -0.38, w: 0.156, top: 0.05, bottom: 0.036, y: 0.008 },
    { z: -0.44, w: 0.146, top: 0.046, bottom: 0.034, y: 0.008 }, { z: -0.482, w: 0.11, top: 0.034, bottom: 0.026, y: 0.008 }, { z: -0.492, w: 0.06, top: 0.02, bottom: 0.016, y: 0.008 },
  ], { sides: 24, power: 3 }));
  p.accent.push(lobe(0.09, 0.016, 0.04, 0, 0.052, -0.385));
  p.hullDark.push(at(new THREE.BoxGeometry(0.2, 0.004, 0.006), 0, 0.05, -0.33));
  for (const side of [-1, 1] as const) {
    // Ribs from the trench out to the rim, and lights between them along the rim.
    const spokes: [number, number, number, number][] = [[0.066, 0.05, 0.16, 0.1], [0.098, -0.01, 0.222, 0.03], [0.116, -0.08, 0.232, -0.06], [0.112, -0.16, 0.2, -0.165], [0.086, -0.235, 0.146, -0.255]];
    for (const [x0, z0, x1, z1] of spokes) p.hullDark.push(rib(shield, 2, [side * x0, z0], [side * x1, z1], 0.0075, 0.0025));
    const rim: [number, number][] = [[0.186, 0.07], [0.228, -0.015], [0.222, -0.11], [0.18, -0.2], [0.126, -0.275]];
    for (const [x, z] of rim) p.windows.push(bead(0.005, 0.003, 0.008, side * x, loftSurface(shield, side * x, z) + 0.003, z));
    // Fins under the head, raked aft.
    p.hullDark.push(at(rot(loft([{ z: -0.06, w: 0.004, top: 0.004, bottom: 0.014 }, { z: 0.02, w: 0.007, top: 0.004, bottom: 0.056 }, { z: 0.066, w: 0.003, top: 0.004, bottom: 0.016 }], { sides: 8 }), 0.42, 0, side * 0.26), side * 0.032, -0.036, 0.27));
    // The stern block's prongs and its side lights.
    const prong = curve([[side * 0.12, 0.012, -0.44], [side * 0.132, 0.01, -0.475], [side * 0.126, 0.008, -0.5]]);
    p.hull.push(taperedTube(prong, (t) => 0.018 * (1 - 0.75 * t), 8, 8));
    for (const z of [-0.34, -0.38, -0.42]) p.windows.push(bead(0.003, 0.004, 0.01, side * 0.156, 0.01, z));
  }
  // Underside: the bay, and the projector under the neck.
  p.hullDark.push(lobe(0.085, 0.014, 0.13, 0, -0.04, -0.1));
  for (const x of [-0.03, 0.03]) p.windows.push(bead(0.006, 0.004, 0.05, x, -0.053, -0.1));
  p.hullDark.push(lobe(0.02, 0.012, 0.03, 0, -0.03, 0.14));
  p.engine.push(bead(0.009, 0.006, 0.012, 0, -0.04, 0.152));
  const engines = [new THREE.Vector3(0, 0.01, -0.497), new THREE.Vector3(0.07, 0.008, -0.49), new THREE.Vector3(-0.07, 0.008, -0.49)];
  for (const e of engines) p.engine.push(bead(0.026, 0.014, 0.01, e.x, e.y, e.z + 0.006, 12, 6));
  return finish(p, 'covenant', 17.82, engines, new THREE.Vector3(0, -0.046, 0.16), [1, 0.8, 0.8]);
}

/**
 * Covenant CAS-class assault carrier (Kerel-pattern). From the side the bow is the deepest part of the ship: an
 * upper hull and a lower jaw joined at the nose and open aft, the jaw ending in a point under a hollow. The upper
 * hull runs on aft as a long thinning spine; under it a slim after hull carries the bays, a raised stern block and
 * a drooping tail. In plan the fore body is a narrow rounded bar, and two swept wings stand out abaft amidships.
 * A dark trench of lights runs down the back to a pale dome. Smooth, without plating.
 */
export function buildCovenantCas(): BuiltShip {
  const p = parts();
  // Upper hull: nose, hood and spine.
  const upper: LoftStation[] = [
    { z: 0.5, w: 0, top: 0, y: -0.01 }, { z: 0.49, w: 0.034, top: 0.02, bottom: 0.02, y: -0.008 }, { z: 0.455, w: 0.06, top: 0.04, bottom: 0.03, y: -0.002 },
    { z: 0.4, w: 0.069, top: 0.05, bottom: 0.03, y: 0.006 }, { z: 0.32, w: 0.069, top: 0.046, bottom: 0.024, y: 0.016 }, { z: 0.22, w: 0.07, top: 0.036, bottom: 0.016, y: 0.022 },
    { z: 0.1, w: 0.086, top: 0.028, bottom: 0.014, y: 0.024 }, { z: 0, w: 0.1, top: 0.024, bottom: 0.014, y: 0.022 }, { z: -0.1, w: 0.096, top: 0.02, bottom: 0.014, y: 0.02 },
    { z: -0.19, w: 0.074, top: 0.016, bottom: 0.012, y: 0.016 }, { z: -0.235, w: 0.04, top: 0.01, bottom: 0.008, y: 0.014 }, { z: -0.25, w: 0, top: 0, y: 0.013 },
  ];
  p.hull.push(loft(upper, { sides: 24, power: 2.4 }));
  // The lower jaw: from the nose aft to a point, deepest a sixth of the way back.
  p.hull.push(loft([
    { z: 0.492, w: 0, top: 0, y: -0.02 }, { z: 0.47, w: 0.046, top: 0.02, bottom: 0.022, y: -0.026 }, { z: 0.41, w: 0.064, top: 0.024, bottom: 0.034, y: -0.03 },
    { z: 0.34, w: 0.066, top: 0.022, bottom: 0.04, y: -0.028 }, { z: 0.25, w: 0.06, top: 0.016, bottom: 0.036, y: -0.026 }, { z: 0.17, w: 0.044, top: 0.01, bottom: 0.024, y: -0.024 },
    { z: 0.11, w: 0.016, top: 0.004, bottom: 0.008, y: -0.024 }, { z: 0.095, w: 0, top: 0, y: -0.024 },
  ], { sides: 20, power: 2.4 }));
  // The hollow between them.
  p.hullDark.push(loft([
    { z: 0.36, w: 0, top: 0, y: -0.006 }, { z: 0.31, w: 0.05, top: 0.01, bottom: 0.01, y: -0.006 }, { z: 0.2, w: 0.058, top: 0.014, bottom: 0.012, y: -0.004 },
    { z: 0.1, w: 0.05, top: 0.014, bottom: 0.012, y: 0 }, { z: 0.04, w: 0, top: 0, y: 0.004 },
  ], { sides: 14 }));
  // The after hull, its raised stern block and the tail.
  p.hull.push(loft([
    { z: 0.12, w: 0, top: 0, y: -0.004 }, { z: 0.09, w: 0.03, top: 0.012, bottom: 0.014, y: -0.004 }, { z: 0, w: 0.056, top: 0.018, bottom: 0.022, y: -0.004 },
    { z: -0.14, w: 0.062, top: 0.02, bottom: 0.022, y: -0.004 }, { z: -0.24, w: 0.058, top: 0.024, bottom: 0.02, y: -0.002 }, { z: -0.29, w: 0.056, top: 0.04, bottom: 0.02, y: 0 },
    { z: -0.37, w: 0.05, top: 0.036, bottom: 0.018, y: 0 }, { z: -0.41, w: 0.036, top: 0.018, bottom: 0.014, y: -0.002 }, { z: -0.46, w: 0.022, top: 0.01, bottom: 0.01, y: -0.008 },
    { z: -0.5, w: 0, top: 0, y: -0.014 },
  ], { sides: 20, power: 2.6 }));
  p.accent.push(lobe(0.03, 0.012, 0.045, 0, 0.036, -0.325));
  p.windows.push(at(new THREE.BoxGeometry(0.05, 0.003, 0.003), 0, 0.03, -0.268));
  // The trench down the back and the dome at its after end.
  const trench: LoftStation[] = [];
  for (const [z, w] of [[0.27, 0], [0.24, 0.008], [0.12, 0.016], [0, 0.03], [-0.07, 0.044], [-0.13, 0.05], [-0.19, 0.03], [-0.225, 0]] as const) {
    trench.push({ z, w, top: Math.max(0, loftSurface(upper, 0, z, 2.4) + 0.0026 - loftSurface(upper, 1, z, 2.4)), bottom: 0.002, y: loftSurface(upper, 1, z, 2.4) });
  }
  p.hullDark.push(loft(trench, { sides: 14, power: 6 }));
  p.accent.push(lobe(0.022, 0.012, 0.05, 0, loftSurface(upper, 0, -0.1, 2.4) + 0.002, -0.1));
  p.engine.push(bead(0.012, 0.004, 0.014, 0, loftSurface(upper, 0, -0.155, 2.4) + 0.004, -0.155, 10, 6));
  for (let i = 0; i < 9; i++) {
    const z = 0.2 - i * 0.034, spread = 0.006 + 0.003 * i;
    for (const x of [-spread, spread]) p.windows.push(at(new THREE.BoxGeometry(0.003, 0.002, 0.012), x, loftSurface(upper, 0, z, 2.4) + 0.0036, z));
  }
  // Hangar bays under the after hull.
  p.hullDark.push(at(new THREE.BoxGeometry(0.07, 0.016, 0.17), 0, -0.03, -0.08));
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) p.windows.push(at(new THREE.BoxGeometry(0.002, 0.008, 0.026), side * 0.0358, -0.031, -0.02 - i * 0.04));
    // The wings: a hard leading edge with a horn, a long swept trailing edge.
    const wing: LoftStation[] = [
      { z: 0.02, w: 0, top: 0, x: side * 0.15, y: 0.006 }, { z: -0.004, w: 0.012, top: 0.004, x: side * 0.146, y: 0.006 }, { z: -0.022, w: 0.05, top: 0.011, x: side * 0.112, y: 0.006 },
      { z: -0.07, w: 0.056, top: 0.014, x: side * 0.114, y: 0.006 }, { z: -0.13, w: 0.05, top: 0.013, x: side * 0.108, y: 0.006 }, { z: -0.2, w: 0.034, top: 0.011, x: side * 0.086, y: 0.006 },
      { z: -0.27, w: 0.014, top: 0.008, x: side * 0.062, y: 0.004 }, { z: -0.3, w: 0, top: 0, x: side * 0.054, y: 0.004 },
    ];
    p.hull.push(loft(wing, { sides: 16 }));
    // The pod on each wing, and its lights.
    p.accent.push(lobe(0.022, 0.008, 0.04, side * 0.118, 0.018, -0.085, side * 0.2));
    p.hullDark.push(lobe(0.03, 0.005, 0.052, side * 0.118, 0.0175, -0.085, side * 0.2));
    p.windows.push(bead(0.004, 0.003, 0.005, side * 0.118, 0.027, -0.075));
    for (const [x, z] of [[0.158, -0.05], [0.162, -0.1], [0.146, -0.16], [0.118, -0.215]]) p.windows.push(bead(0.004, 0.003, 0.006, side * x, 0.008, z));
    // Rim lights along the fore body and a seam where hood meets spine.
    for (let i = 0; i < 6; i++) { const z = 0.42 - i * 0.07; p.windows.push(bead(0.003, 0.004, 0.007, side * (loftWidth(upper, z) - 0.001), loftSurface(upper, 1, z), z)); }
    const seam: [number, number, number][] = [];
    for (const z of [0.44, 0.3, 0.16, 0.02, -0.12]) { const x = side * loftWidth(upper, z) * 0.62; seam.push([x, loftSurface(upper, x, z, 2.4) + 0.001, z]); }
    p.accent.push(taperedTube(curve(seam), () => 0.0026, 18, 5));
  }
  // The projectors under the jaw.
  p.hullDark.push(lobe(0.024, 0.01, 0.036, 0, -0.064, 0.3));
  for (const x of [-0.012, 0.012]) p.engine.push(bead(0.006, 0.004, 0.009, x, -0.072, 0.31));
  const engines = [new THREE.Vector3(0, 0.004, -0.455), new THREE.Vector3(0.034, -0.004, -0.42), new THREE.Vector3(-0.034, -0.004, -0.42)];
  for (const e of engines) p.engine.push(bead(0.013, 0.008, 0.012, e.x, e.y, e.z, 12, 6));
  return finish(p, 'covenant', 53.47, engines, new THREE.Vector3(0, -0.074, 0.31), [1, 0.8, 0.8]);
}
