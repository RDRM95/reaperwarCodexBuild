import * as THREE from 'three';
import { at, rot, taperedBox, wedge, zCylinder } from '../geometry';
import { assemble, engineBlock, newParts, type Parts } from './alliance';
import { buildFighter, cornerSolid, finPanel, mirrorX, spindle, wingPanel, type FighterSpec } from './fighterKit';
import { loft, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * Turian Hierarchy hull family. Design language: angular, aggressive, highly
 * engineered — tall narrow hulls, split "pincer" bows, large dorsal fins,
 * swept blade-like wings, steel-grey plating with cyan lights.
 * Original fan models.
 */

const GLOW = 0x9fe0ff;

function pincerBow(parts: Parts, width: number, height: number, length: number, z: number): void {
  for (const s of [-1, 1]) {
    const blade = taperedBox(width * 0.3, height, length, 0.25, 1, { frontHeight: 0.35 });
    blade.translate(s * width * 0.32, 0, z);
    parts.hull.push(blade);
  }
  parts.hullDark.push(at(taperedBox(width * 0.4, height * 0.6, length * 0.55, 0.6, 1), 0, 0, z - length * 0.2));
}

function dorsalFin(parts: Parts, height: number, length: number, z: number, y: number): void {
  const fin = taperedBox(0.08, height, length, 0.35, 1, { frontHeight: 0.3 });
  parts.hullDark.push(at(fin, 0, y + height * 0.5, z));
  parts.windows.push(at(new THREE.BoxGeometry(0.1, 0.03, length * 0.6), 0, y + height * 0.95, z - length * 0.1));
}

function bladeWings(parts: Parts, span: number, length: number, z: number, y: number, sweep: number, dihedral: number): void {
  for (const s of [-1, 1]) {
    const wing = taperedBox(span, 0.07, length, 0.35, 1);
    wing.rotateY(s * -sweep);
    wing.rotateZ(s * dihedral);
    parts.hull.push(at(wing, s * span * 0.5, y, z));
    parts.accent.push(at(new THREE.BoxGeometry(span * 0.3, 0.09, 0.2), s * span * 0.55, y, z + length * 0.15));
  }
}

/** Turian dreadnought: ~950 m → 9.5 units. */
export function buildTurianDreadnought(): BuiltShip {
  const L = 9.5;
  const parts = newParts();
  parts.hull.push(taperedBox(0.9, 1.1, L * 0.7, 0.7, 1, { frontHeight: 0.75 }).translate(0, 0, L * 0.02));
  pincerBow(parts, 1.3, 0.6, 2.6, L * 0.36);
  parts.hullDark.push(at(zCylinder(0.15, 0.2, 1.3, 10), 0, -0.05, L * 0.48 - 0.2));
  dorsalFin(parts, 1.4, 3.2, -0.6, 0.5);
  parts.hull.push(at(taperedBox(0.5, 0.5, 1.6, 0.8, 1), 0, 0.65, 1.4));
  parts.windows.push(at(new THREE.BoxGeometry(0.52, 0.05, 0.6), 0, 0.92, 1.5));
  bladeWings(parts, 2.6, 2.2, -1.4, -0.1, 0.5, -0.12);
  // Ventral blade.
  parts.hullDark.push(at(taperedBox(0.1, 0.9, 2.4, 0.4, 1), 0, -0.9, -0.4));
  // Hull plating detail: ribs, lit viewports, accent stripe, broadside turrets and GARDIAN blisters.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) parts.hullDark.push(at(new THREE.BoxGeometry(0.1, 0.36, 0.5), s * 0.5, 0.0, -3 + i * 1.05));
    for (let i = 0; i < 10; i++) parts.windows.push(at(new THREE.BoxGeometry(0.06, 0.05, 0.25), s * 0.47, 0.25, -3.2 + i * 0.65));
    parts.accent.push(at(new THREE.BoxGeometry(0.06, 0.5, 2.2), s * 0.49, 0.1, 2.2));
    for (let i = 0; i < 4; i++) {
      parts.hullDark.push(at(new THREE.BoxGeometry(0.18, 0.12, 0.26), s * 0.52, 0.58, -2.4 + i * 1.1));
      parts.hullDark.push(at(rot(zCylinder(0.025, 0.025, 0.36, 6), 0, (s * Math.PI) / 2, 0), s * 0.7, 0.6, -2.4 + i * 1.1));
    }
    for (let i = 0; i < 3; i++) parts.hullDark.push(at(new THREE.SphereGeometry(0.07, 8, 6), s * 0.46, -0.45, -1.5 + i * 1.6));
  }
  // Dorsal ridge plates along the spine.
  for (let i = 0; i < 5; i++) parts.accent.push(at(taperedBox(0.5, 0.06, 0.5, 0.8, 1), 0, 0.57, -2.8 + i * 0.9));
  const eng = newParts();
  engineBlock(1.5, 1.2, 1.8, [
    { x: 0.45, y: 0.3, r: 0.24 },
    { x: -0.45, y: 0.3, r: 0.24 },
    { x: 0, y: -0.3, r: 0.3 },
  ], eng);
  for (const k of Object.keys(eng) as (keyof Parts)[]) parts[k].push(...eng[k].map((g) => g.translate(0, 0, -L * 0.5 + 1.0)));
  const z0 = -L * 0.5 + 1.0 - 1.8 * 0.7;
  return assemble(parts, 'turian', [new THREE.Vector3(0.45, 0.3, z0), new THREE.Vector3(-0.45, 0.3, z0), new THREE.Vector3(0, -0.3, z0)], L, new THREE.Vector3(0, -0.05, L * 0.5 + 0.4), GLOW);
}

/**
 * Turian cruiser, about 560 m. Rebuilt on 4 Dec 2026 from the owner's reference atlas, which holds one picture of
 * it (a licensed replica seen from above the port bow; `docs/apex/REFERENCE_ATLAS_2026-12-04.md`). A long narrow
 * beam of a hull whose forward half is two rails, one above the other, the lower the longer and hooked at its tip,
 * with the gun between them; dark bands along its flanks; and at the after end a cluster of blades: two great wings
 * swept back and hanging low, flashed in red; a lesser pair above them, raised; two canted fins; and the drives in
 * tubes between. The underside, the stern and the widths in plan are reconstruction: the picture shows none of them.
 */
export function buildTurianCruiser(): BuiltShip {
  const L = 5.6;
  const parts = newParts();
  const add = (layer: keyof Parts, ...gs: THREE.BufferGeometry[]): void => { for (const g of gs) parts[layer].push(g.scale(L, L, L)); };
  const slab = (stations: LoftStation[], chamfer = 0.3): THREE.BufferGeometry => loft(stations, { section: 'chamfer', chamfer });
  const both = (layer: keyof Parts, g: THREE.BufferGeometry): void => add(layer, mirrorX(g), g);
  // The hull beam, and the block that stands on its back.
  add('hull', slab([
    { z: -0.4, w: 0.026, top: 0.024, bottom: 0.026 }, { z: -0.3, w: 0.036, top: 0.034, bottom: 0.034 }, { z: 0.08, w: 0.034, top: 0.03, bottom: 0.032 },
    { z: 0.19, w: 0.024, top: 0.02, bottom: 0.026, y: -0.002 },
  ]));
  add('hull', slab([{ z: -0.14, w: 0.016, top: 0.008, bottom: 0.004, y: 0.034 }, { z: -0.1, w: 0.022, top: 0.02, bottom: 0.004, y: 0.034 }, { z: 0.06, w: 0.022, top: 0.018, bottom: 0.004, y: 0.034 }, { z: 0.11, w: 0.014, top: 0.004, bottom: 0.004, y: 0.032 }]));
  add('windows', at(new THREE.BoxGeometry(0.03, 0.004, 0.003).rotateX(-0.3), 0, 0.044, 0.088));
  // The two rails of the bow, the lower the longer, and the gun between them.
  add('hull', slab([{ z: 0.12, w: 0.02, top: 0.012, bottom: 0.01, y: 0.014 }, { z: 0.36, w: 0.012, top: 0.008, bottom: 0.007, y: 0.012 }, { z: 0.415, w: 0.004, top: 0.003, bottom: 0.004, y: 0.01 }]));
  add('hull', slab([{ z: 0.1, w: 0.022, top: 0.012, bottom: 0.016, y: -0.016 }, { z: 0.44, w: 0.012, top: 0.008, bottom: 0.01, y: -0.018 }, { z: 0.485, w: 0.008, top: 0.006, bottom: 0.014, y: -0.02 }, { z: 0.5, w: 0.003, top: 0.003, bottom: 0.008, y: -0.024 }]));
  add('hullDark', at(zCylinder(0.006, 0.008, 0.3, 8), 0, -0.002, 0.32));
  const muzzle = new THREE.Vector3(0, -0.002 * L, 0.47 * L);
  for (const side of [-1, 1]) {
    // Dark bands along the beam and the upper rail, and a row of ports between.
    add('hullDark', at(new THREE.BoxGeometry(0.0016, 0.009, 0.4), side * 0.0362, 0.012, -0.1));
    add('hullDark', at(new THREE.BoxGeometry(0.0016, 0.005, 0.2).rotateY(side * -0.034), side * 0.0166, 0.014, 0.25));
    for (let i = 0; i < 12; i++) add('windows', at(new THREE.BoxGeometry(0.0022, 0.0042, 0.0075), side * 0.0362, -0.006, -0.28 + i * 0.034));
  }
  // The great wings: swept back from amidships, hanging low, each with its red flash; and their dark roots.
  const wing = wingPanel(0.2, 0.3, 0.07, 0.3, 0.014, -0.075);
  both('hull', at(wing.clone(), 0.032, -0.008, 0.0));
  const span = (f: number): [number, number, number] => [0.032 + 0.2 * f, -0.008 - 0.075 * f, -0.3 * f];
  const [fx, fy, fz] = span(0.36);
  both('accent', at(wingPanel(0.2 * 0.6, 0.15, 0.05, 0.3 * 0.6, 0.0175, -0.075 * 0.6), fx, fy, fz - 0.04));
  both('hullDark', at(wingPanel(0.05, 0.3, 0.26, 0.075, 0.018, -0.019), 0.03, -0.008, 0.012));
  // The lesser wings above them, raised, and the canted fins.
  both('hull', at(wingPanel(0.13, 0.2, 0.05, 0.2, 0.01, 0.04), 0.03, 0.022, -0.12));
  both('hullDark', at(wingPanel(0.13 * 0.5, 0.07, 0.03, 0.1, 0.012, 0.02), 0.03 + 0.065, 0.042, -0.26));
  both('hull', at(finPanel(0.085, 0.17, 0.05, 0.13, 0.008, 0.55), 0.018, 0.03, -0.2));
  // A keel fin.
  add('hullDark', at(finPanel(0.05, 0.2, 0.06, 0.1, 0.008, 0, true), 0, -0.03, -0.08));
  // The drives: two tubes above the after hull with pale tips, a third below, and the exhausts in them.
  const nodes: THREE.Vector3[] = [];
  for (const side of [1, -1]) {
    add('hullDark', at(zCylinder(0.017, 0.02, 0.2, 10), side * 0.046, 0.016, -0.39));
    add('hull', at(zCylinder(0.0205, 0.0205, 0.02, 10), side * 0.046, 0.016, -0.46));
    add('engine', at(zCylinder(0.015, 0.013, 0.006, 10), side * 0.046, 0.016, -0.492));
    nodes.push(new THREE.Vector3(side * 0.046 * L, 0.016 * L, -0.495 * L));
  }
  add('hullDark', at(zCylinder(0.014, 0.017, 0.12, 10), 0, -0.022, -0.4));
  add('engine', at(zCylinder(0.012, 0.01, 0.006, 10), 0, -0.022, -0.462));
  return assemble(parts, 'turian_cruiser', nodes, L, muzzle, GLOW);
}

/**
 * Turian frigate: a 160 m blade. A tall, narrow faceted hull drawn to a split pincer bow around the spinal gun;
 * broad wings swept hard back and angled down; a tall fin above and a shorter one below; two drives. Original
 * procedural geometry in the turian language of this file. It replaces a model of a handful of boxes whose wings
 * were two flat plates. Length, muzzle and engine nodes are those of the model it replaces.
 */
export function buildTurianFrigate(): BuiltShip {
  const L = 1.6;
  const parts = newParts();
  // Hull: six-sided, a quarter taller than wide, fullest abaft the middle.
  parts.hull.push(spindle([{ z: -0.74, r: 0 }, { z: -0.74, r: 0.09 }, { z: -0.5, r: 0.13 }, { z: -0.1, r: 0.13 }, { z: 0.3, r: 0.085 }, { z: 0.56, r: 0.05 }, { z: 0.62, r: 0 }], 6, 1.25));
  // Pincer bow: two blades either side of the gun, out to the muzzle.
  const blade = cornerSolid([
    [0.036, -0.07, 0.28], [0.05, -0.014, 0.8], [0.036, 0.07, 0.28], [0.05, 0.014, 0.8],
    [0.078, -0.07, 0.28], [0.064, -0.014, 0.8], [0.078, 0.07, 0.28], [0.064, 0.014, 0.8],
  ]);
  parts.hull.push(blade, mirrorX(blade));
  parts.hullDark.push(at(zCylinder(0.014, 0.02, 0.42, 6), 0, 0, 0.56));
  // Wings: swept hard back from the shoulder and angled down, with a cyan stripe a third of the way out.
  const wing = at(wingPanel(0.62, 0.62, 0.12, 0.5, 0.036, -0.17), 0.09, -0.02, 0.14);
  parts.hull.push(wing, mirrorX(wing));
  const stripe = at(wingPanel(0.07, 0.4, 0.34, 0.056, 0.042, -0.019), 0.3, -0.077, -0.03);
  parts.accent.push(stripe, mirrorX(stripe));
  // Dark wing roots, where the drives sit.
  for (const side of [-1, 1]) {
    parts.hullDark.push(at(zCylinder(0.05, 0.062, 0.34, 8), side * 0.09, -0.02, -0.63));
    parts.engine.push(at(zCylinder(0.042, 0.034, 0.012, 8), side * 0.09, -0.02, -0.795));
    // A short row of lit ports along the hull above the wing.
    for (let i = 0; i < 5; i++) parts.windows.push(at(new THREE.BoxGeometry(0.006, 0.012, 0.024), side * 0.116, 0.07, -0.36 + i * 0.09));
  }
  // Fins: a tall swept blade above, a shorter one below.
  parts.hullDark.push(at(finPanel(0.3, 0.52, 0.12, 0.36, 0.032), 0, 0.14, -0.04));
  parts.hullDark.push(at(finPanel(0.16, 0.32, 0.08, 0.2, 0.03, 0, true), 0, -0.14, -0.2));
  // Spine stripe and bridge windows.
  parts.accent.push(at(new THREE.BoxGeometry(0.022, 0.008, 0.3), 0, 0.136, 0.18));
  parts.windows.push(at(new THREE.BoxGeometry(0.05, 0.01, 0.012), 0, 0.1, 0.36));
  return assemble(parts, 'turian', [new THREE.Vector3(0.09, -0.02, -L * 0.5), new THREE.Vector3(-0.09, -0.02, -L * 0.5)], L, new THREE.Vector3(0, 0, L * 0.5), GLOW);
}

/** Turian interceptor: a blade. Drooping, sharply swept wings and a tall fin above and below one drive. */
export const TURIAN_FIGHTER: FighterSpec = {
  faction: 'turian', length: 0.34, glowColor: GLOW,
  body: { width: 0.12, height: 0.1, sides: 6 },
  wing: { span: 0.36, root: 0.3, tip: 0.05, sweep: 0.3, z: 0, rise: -0.1 },
  engines: { count: 1, x: 0, radius: 0.055, length: 0.2 },
  fins: { count: 1, height: 0.16, root: 0.2, tip: 0.05, sweep: 0.14, x: 0, z: -0.18, ventral: true },
};
export function buildTurianFighter(): BuiltShip {
  return buildFighter(TURIAN_FIGHTER);
}
