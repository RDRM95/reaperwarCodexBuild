import * as THREE from 'three';
import { at, taperedBox, taperedTube, zCylinder } from '../geometry';
import { assemble, engineBlock, newParts, type Parts } from './alliance';
import { buildFighter, finPanel, mirrorX, spindle, wingPanel, type FighterSpec } from './fighterKit';
import { loft, loftSurface, loftWidth, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * Geth hull family. Design language: unmistakably synthetic — segmented
 * white-grey hulls, exposed lattice frames, a forward hooded "head" with a
 * single bright optic, pale blue-white lights. Original fan models.
 */

const GLOW = 0xe8f0ff;

/** Hooded head with a single optic, like a geth platform's flashlight head. */
function gethHead(parts: Parts, r: number, z: number): void {
  parts.hull.push(at(zCylinder(r * 0.6, r, r * 1.2, 12), 0, 0, z));
  parts.hullDark.push(at(zCylinder(r * 0.55, r * 0.5, r * 0.3, 12), 0, 0, z + r * 0.7));
  parts.windows.push(at(zCylinder(r * 0.35, r * 0.3, r * 0.1, 12), 0, 0, z + r * 0.85));
  // Hood plates.
  for (const a of [0.9, 2.2]) {
    const plate = taperedBox(r * 0.5, r * 0.12, r * 1.4, 0.6, 1);
    plate.translate(0, r * 1.0, 0);
    plate.rotateZ(a);
    plate.translate(0, 0, z - r * 0.1);
    parts.hull.push(plate);
    const plate2 = plate.clone();
    plate2.scale(-1, 1, 1);
    parts.hull.push(plate2);
  }
}

function lattice(parts: Parts, x: number, y: number, z0: number, z1: number, n: number, size: number): void {
  for (let i = 0; i < n; i++) {
    const z = z0 + ((z1 - z0) * i) / Math.max(1, n - 1);
    parts.hullDark.push(at(new THREE.BoxGeometry(size, size * 2.4, size), x, y, z));
    parts.windows.push(at(new THREE.BoxGeometry(size * 0.3, size * 0.3, size * 0.6), x, y + size * 1.3, z));
  }
}

/**
 * The body of a geth capital: a rounded, segmented hull carrying the family's hooded head and single optic, with the
 * main gun running out ahead of the head to the muzzle, forward-swept mandibles from the shoulders, collars round
 * the body, a lattice of lit struts along each flank, and a fin above and below. Original procedural geometry. It
 * replaces a tapered box under a chain of square plates. All sizes are in units of `r`, the body's radius.
 */
function gethCapital(parts: Parts, L: number, r: number, collars: number, sides: number, muzzleZ: number): void {
  const tail = -L * 0.5 + r * 1.3, shoulder = L * 0.3 - r * 0.9;
  parts.hull.push(spindle([{ z: tail, r: 0 }, { z: tail, r: r * 0.66 }, { z: tail + r * 1.8, r: r * 0.92 }, { z: -L * 0.06, r },
    { z: shoulder - r * 1.4, r: r * 0.86 }, { z: shoulder, r: r * 0.62 }, { z: shoulder + r * 0.5, r: 0 }], sides, 0.9));
  gethHead(parts, r * 0.9, L * 0.3);
  // The main gun runs from the face of the head to the muzzle.
  const breech = L * 0.3 + r * 0.7;
  parts.hullDark.push(at(zCylinder(r * 0.2, r * 0.27, muzzleZ - breech, 10), 0, 0, (muzzleZ + breech) / 2));
  // Segment collars, evenly along the body.
  const from = tail + r * 1.6, to = shoulder - r * 1.6;
  for (let i = 0; i < collars; i++) {
    const z = from + (to - from) * i / Math.max(1, collars - 1);
    const collar = zCylinder(r * 1.05, r * 1.05, r * 0.36, sides);
    collar.scale(1, 0.9, 1);
    parts.accent.push(at(collar, 0, 0, z));
  }
  // Mandibles: swept forward from the shoulders to either side of the gun.
  const mandible = at(wingPanel(r * 1.9, r * 2.6, r * 0.4, -r * 4.3, r * 0.24, -r * 0.3), r * 0.78, 0, shoulder - r * 0.6);
  parts.hullDark.push(mandible, mirrorX(mandible));
  for (const side of [-1, 1]) lattice(parts, side * r * 1.02, r * 0.38, from, to, collars, r * 0.2);
  parts.hullDark.push(at(finPanel(r * 1.5, r * 3.4, r * 0.8, r * 2.2, r * 0.18), 0, r * 0.8, -L * 0.02));
  parts.hullDark.push(at(finPanel(r * 1.1, r * 2.6, r * 0.6, r * 1.6, r * 0.16, 0, true), 0, -r * 0.8, -L * 0.04));
}

/** Drive nacelles and lit exhausts at the given nodes; each nacelle runs forward from its node into the hull. */
function gethDrives(parts: Parts, nodes: readonly THREE.Vector3[], radius: number, length: number): void {
  for (const node of nodes) {
    parts.hullDark.push(at(zCylinder(radius, radius * 1.2, length, 12), node.x, node.y, node.z + length / 2 + radius * 0.1));
    parts.engine.push(at(zCylinder(radius * 0.8, radius * 0.62, radius * 0.25, 12), node.x, node.y, node.z + radius * 0.12));
  }
}

/**
 * Geth dreadnought, about 1.1 km. Rebuilt on 3 Dec 2026 against the owner's reference atlas (the views are listed
 * in `docs/apex/REFERENCE_ATLAS_2026-12-03.md`); it had been the cruiser's ribbed tube with a ring round it, which
 * the references do not show.
 *
 * A broad, dark carapace in three overlapping shells, humped a third of the way back, over a deeper black belly;
 * a long raised spine shell between two lit troughs; a crescent brow over a blunt forehead; the main gun in a
 * wedge-shaped pod slung forward and below on a neck; a flat tail that narrows to a point and carries three round
 * wells on its back; hooked claws under the belly. Sizes are in shares of the length, +z the bow.
 */
export function buildGethDreadnought(): BuiltShip {
  const L = 11;
  const parts = newParts();
  const add = (layer: keyof Parts, ...gs: THREE.BufferGeometry[]): void => { for (const g of gs) parts[layer].push(g.scale(L, L, L)); };
  const tube = (points: [number, number, number][], radius: (t: number) => number, sides = 6): THREE.BufferGeometry =>
    taperedTube(new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))), radius, 14, sides);
  const P = 2.6;
  // The belly: what shows below and between the shells.
  const belly: LoftStation[] = [
    { z: 0.305, w: 0.05, top: 0.03, bottom: 0.03, y: -0.03 }, { z: 0.27, w: 0.098, top: 0.05, bottom: 0.05, y: -0.034 }, { z: 0.16, w: 0.122, top: 0.06, bottom: 0.062, y: -0.036 },
    { z: 0.02, w: 0.124, top: 0.06, bottom: 0.07, y: -0.036 }, { z: -0.1, w: 0.106, top: 0.05, bottom: 0.068, y: -0.036 }, { z: -0.2, w: 0.086, top: 0.03, bottom: 0.05, y: -0.04 },
    { z: -0.26, w: 0.05, top: 0.016, bottom: 0.03, y: -0.044 },
  ];
  add('hullDark', loft(belly, { sides: 20, power: P }));
  // Three shells, each lapping over the one behind: the step and the dark gap under it are the segment lines.
  const fore: LoftStation[] = [
    { z: 0.325, w: 0.04, top: 0.02, bottom: 0.03, y: -0.004 }, { z: 0.31, w: 0.088, top: 0.04, bottom: 0.044, y: -0.002 }, { z: 0.27, w: 0.122, top: 0.058, bottom: 0.05, y: 0.002 },
    { z: 0.2, w: 0.138, top: 0.07, bottom: 0.05, y: 0.008 }, { z: 0.145, w: 0.143, top: 0.076, bottom: 0.048, y: 0.012 },
  ];
  const mid: LoftStation[] = [
    { z: 0.165, w: 0.134, top: 0.068, bottom: 0.044, y: 0.012 }, { z: 0.1, w: 0.138, top: 0.072, bottom: 0.044, y: 0.012 }, { z: 0.02, w: 0.137, top: 0.066, bottom: 0.042, y: 0.008 },
    { z: -0.035, w: 0.132, top: 0.06, bottom: 0.04, y: 0.004 },
  ];
  const aft: LoftStation[] = [
    { z: -0.015, w: 0.124, top: 0.052, bottom: 0.036, y: 0.004 }, { z: -0.08, w: 0.118, top: 0.046, bottom: 0.036, y: -0.004 }, { z: -0.15, w: 0.104, top: 0.036, bottom: 0.034, y: -0.014 },
    { z: -0.195, w: 0.092, top: 0.03, bottom: 0.03, y: -0.02 },
  ];
  for (const shell of [fore, mid, aft]) add('hull', loft(shell, { sides: 24, power: P }));
  // The tail: flat, swelling a little abaft the waist, then narrowing to a point that droops.
  const tail: LoftStation[] = [
    { z: -0.17, w: 0.08, top: 0.024, bottom: 0.028, y: -0.03 }, { z: -0.215, w: 0.1, top: 0.024, bottom: 0.03, y: -0.034 }, { z: -0.28, w: 0.108, top: 0.022, bottom: 0.028, y: -0.04 },
    { z: -0.36, w: 0.092, top: 0.018, bottom: 0.022, y: -0.05 }, { z: -0.44, w: 0.056, top: 0.012, bottom: 0.016, y: -0.062 }, { z: -0.487, w: 0.022, top: 0.006, bottom: 0.008, y: -0.07 },
    { z: -0.5, w: 0, top: 0, y: -0.073 },
  ];
  add('hull', loft(tail, { sides: 20, power: 3 }));
  // Three wells in the tail's back: a raised rim and a black floor.
  for (const [x, z, r] of [[0.05, -0.265, 0.03], [-0.05, -0.265, 0.03], [0, -0.355, 0.027]] as const) {
    const y = loftSurface(tail, x, z, 3);
    add('hull', at(new THREE.TorusGeometry(r, r * 0.26, 6, 16).rotateX(Math.PI / 2), x, y - r * 0.05, z));
    add('hullDark', at(new THREE.CylinderGeometry(r * 0.9, r * 0.9, r * 0.3, 16), x, y - r * 0.02, z));
    add('windows', at(new THREE.CylinderGeometry(r * 0.16, r * 0.16, r * 0.32, 8), x, y - r * 0.015, z));
  }
  // The spine shell down the back, and the troughs of lights either side of it.
  const within = (shell: readonly LoftStation[], x: number, z: number): number => (z <= shell[0].z && z >= shell[shell.length - 1].z ? loftSurface(shell, x, z, P) : -1);
  const top = (x: number, z: number): number => Math.max(within(fore, x, z), within(mid, x, z), within(aft, x, z));
  const spine: LoftStation[] = [];
  for (const [z, w] of [[0.285, 0], [0.25, 0.018], [0.17, 0.036], [0.06, 0.042], [-0.04, 0.036], [-0.12, 0.022], [-0.165, 0]] as const) {
    spine.push({ z, w, top: w > 0 ? 0.014 + w * 0.2 : 0, bottom: 0.012, y: top(0, z) - 0.004 });
  }
  add('accent', loft(spine, { sides: 14, power: 2.4 }));
  for (const side of [-1, 1] as const) {
    const trough: LoftStation[] = [];
    for (const [z, w] of [[0.215, 0], [0.19, 0.012], [0.1, 0.018], [0.02, 0.016], [-0.02, 0]] as const) {
      const x = side * 0.066;
      trough.push({ z, w, top: 0.003, bottom: 0.006, x, y: top(x, z) });
    }
    add('hullDark', loft(trough, { sides: 10, power: 4 }));
    for (let i = 0; i < 6; i++) { const z = 0.18 - i * 0.034, x = side * (0.066 + (i % 2 ? 0.006 : -0.006)); add('windows', at(new THREE.BoxGeometry(0.005, 0.002, 0.012), x, top(side * 0.066, z) + 0.0036, z)); }
    // Lights in the gap between shells and belly, and under the forehead.
    for (let i = 0; i < 9; i++) { const z = 0.25 - i * 0.05; add('windows', at(new THREE.BoxGeometry(0.003, 0.004, 0.014), side * (loftWidth(belly, z) * 0.985), -0.04 + (i % 3) * 0.005, z)); }
    // Dark laps under each shell's after edge.
    for (const [shell, z] of [[fore, 0.147], [mid, -0.033]] as const) {
      const rim: [number, number, number][] = [];
      for (let i = 0; i <= 6; i++) { const x = side * loftWidth(shell, z) * (0.12 + 0.86 * i / 6); rim.push([x, loftSurface(shell, x, z, P) - 0.004, z - 0.004]); }
      add('hullDark', tube(rim, () => 0.006, 5));
    }
    // Claws under the belly: two pairs, hooked forward.
    for (const [z, reach] of [[0.06, 0.05], [-0.01, 0.042]] as const) {
      add('hullDark', tube([[side * 0.06, -0.085, z], [side * 0.075, -0.115, z + 0.012], [side * 0.07, -0.085 - reach, z + 0.04], [side * 0.058, -0.094 - reach, z + 0.06]], (t) => 0.0085 * (1 - 0.8 * t) + 0.0012));
    }
    // Flank plates on the tail and stub fins at its waist.
    add('hull', at(loft([{ z: -0.2, w: 0.004, top: 0.014, bottom: 0.016 }, { z: -0.3, w: 0.006, top: 0.012, bottom: 0.016 }, { z: -0.4, w: 0.003, top: 0.007, bottom: 0.01 }], { section: 'chamfer' }), 0, 0, 0)
      .applyMatrix4(new THREE.Matrix4().makeTranslation(side * 0.1, -0.042, 0)));
  }
  // The crescent brow over the forehead, its horns hooked forward.
  add('hull', tube([[-0.085, 0.03, 0.305], [-0.078, 0.056, 0.268], [-0.04, 0.078, 0.246], [0, 0.086, 0.24], [0.04, 0.078, 0.246], [0.078, 0.056, 0.268], [0.085, 0.03, 0.305]], (t) => 0.004 + 0.009 * Math.sin(Math.PI * t), 7));
  // Neck and gun pod, slung forward and below.
  add('hullDark', loft([
    { z: 0.29, w: 0.03, top: 0.02, bottom: 0.02, y: -0.022 }, { z: 0.33, w: 0.024, top: 0.016, bottom: 0.016, y: -0.03 }, { z: 0.37, w: 0.024, top: 0.014, bottom: 0.016, y: -0.048 },
  ], { sides: 10 }));
  for (const z of [0.318, 0.334, 0.35]) add('accent', loft([{ z: z - 0.004, w: 0.028, top: 0.019, bottom: 0.019, y: -0.028 - (z - 0.318) * 0.45 }, { z: z + 0.004, w: 0.028, top: 0.019, bottom: 0.019, y: -0.03 - (z - 0.318) * 0.45 }], { sides: 10 }));
  add('hull', loft([
    { z: 0.352, w: 0.04, top: 0.03, bottom: 0.03, y: -0.058 }, { z: 0.372, w: 0.05, top: 0.036, bottom: 0.036, y: -0.06 }, { z: 0.43, w: 0.046, top: 0.028, bottom: 0.034, y: -0.068 },
    { z: 0.475, w: 0.03, top: 0.014, bottom: 0.024, y: -0.082 }, { z: 0.5, w: 0.01, top: 0.004, bottom: 0.008, y: -0.094 },
  ], { section: 'chamfer', chamfer: 0.36 }));
  // The slot in the pod's upper face, the bore in it, and its sensor.
  add('hullDark', at(new THREE.BoxGeometry(0.034, 0.012, 0.07).rotateX(0.3), 0, -0.05, 0.445));
  for (const x of [-0.022, 0, 0.022]) for (const z of [0.385, 0.405]) add('hullDark', at(new THREE.BoxGeometry(0.011, 0.004, 0.011), x, -0.0235 - (z - 0.372) * 0.14, z));
  add('windows', at(new THREE.BoxGeometry(0.02, 0.003, 0.004), 0, -0.047, 0.418));
  const muzzle = new THREE.Vector3(0, -0.074 * L, 0.488 * L);
  add('hullDark', at(zCylinder(0.007, 0.009, 0.06, 10), 0, -0.074, 0.458));
  // Drives: three under the tail's after edge.
  const nodes = [new THREE.Vector3(0, -0.07 * L, -0.462 * L), new THREE.Vector3(0.062 * L, -0.06 * L, -0.38 * L), new THREE.Vector3(-0.062 * L, -0.06 * L, -0.38 * L)];
  for (const n of nodes) {
    const x = n.x / L, y = n.y / L, z = n.z / L;
    add('hullDark', at(zCylinder(0.014, 0.017, 0.05, 10), x, y, z + 0.028));
    add('engine', at(zCylinder(0.011, 0.009, 0.004, 10), x, y, z + 0.004));
  }
  return assemble(parts, 'geth_dreadnought', nodes, L, muzzle, 0xa8c4ff);
}

/** Geth cruiser: ~520 m, the dreadnought's body without its ring. Length, muzzle and engine nodes are those of the
 * model it replaces. */
export function buildGethCruiser(): BuiltShip {
  const L = 5.2;
  const parts = newParts();
  gethCapital(parts, L, 0.42, 4, 10, L * 0.3 + 1.2);
  const z0 = -L * 0.5 + 0.65 - 1.1 * 0.7;
  const nodes = [new THREE.Vector3(0.26, 0, z0), new THREE.Vector3(-0.26, 0, z0)];
  gethDrives(parts, nodes, 0.2, 1.1);
  return assemble(parts, 'geth', nodes, L, new THREE.Vector3(0, 0, L * 0.3 + 1.2), GLOW);
}

/**
 * Geth frigate: a 150 m synthetic. A rounded, segmented body carrying the family's hooded head and single optic
 * between two forward-swept mandibles that reach the muzzle; a short lattice of lit struts along its back; a keel
 * fin; two drives. Original procedural geometry. It replaces a model that was a box with a head on it. Length,
 * muzzle and engine nodes are those of the model it replaces.
 */
export function buildGethFrigate(): BuiltShip {
  const L = 1.5;
  const parts = newParts();
  parts.hull.push(spindle([{ z: -0.72, r: 0 }, { z: -0.72, r: 0.07 }, { z: -0.5, r: 0.115 }, { z: -0.1, r: 0.13 }, { z: 0.22, r: 0.105 }, { z: 0.4, r: 0.075 }, { z: 0.4, r: 0 }], 8, 0.85));
  gethHead(parts, 0.09, 0.44);
  // Segment collars round the body.
  for (const [z, r] of [[-0.46, 0.124], [-0.26, 0.134], [-0.06, 0.138]] as const) {
    const collar = zCylinder(r, r, 0.045, 8);
    collar.scale(1, 0.87, 1);
    parts.accent.push(at(collar, 0, 0, z));
  }
  // Mandibles: swept forward from the shoulders to either side of the muzzle.
  const mandible = at(wingPanel(0.27, 0.34, 0.05, -0.55, 0.03, -0.035), 0.1, 0, 0.2);
  parts.hullDark.push(mandible, mirrorX(mandible));
  lattice(parts, 0, 0.105, -0.44, 0.02, 4, 0.026);
  parts.hullDark.push(at(finPanel(0.13, 0.3, 0.08, 0.18, 0.024, 0, true), 0, -0.095, -0.12));
  for (const side of [-1, 1]) {
    parts.hullDark.push(at(zCylinder(0.045, 0.056, 0.28, 8), side * 0.07, 0, -0.6));
    parts.engine.push(at(zCylinder(0.038, 0.03, 0.012, 8), side * 0.07, 0, -0.745));
  }
  return assemble(parts, 'geth', [new THREE.Vector3(0.07, 0, -L * 0.5), new THREE.Vector3(-0.07, 0, -L * 0.5)], L, new THREE.Vector3(0, 0, L * 0.5), GLOW);
}

/** Geth fighter: no pilot, so no canopy. A sensor lens in a bulbous body between two forward-swept mandibles. */
export const GETH_FIGHTER: FighterSpec = {
  faction: 'geth', length: 0.32, glowColor: GLOW,
  body: { width: 0.16, height: 0.14, sides: 8, eye: true },
  wing: { span: 0.3, root: 0.16, tip: 0.04, sweep: -0.3, z: -0.12, rise: -0.06 },
  tipPods: { radius: 0.02, length: 0.14 },
  engines: { count: 1, x: 0, radius: 0.06, length: 0.16 },
};
export function buildGethFighter(): BuiltShip {
  return buildFighter(GETH_FIGHTER);
}
