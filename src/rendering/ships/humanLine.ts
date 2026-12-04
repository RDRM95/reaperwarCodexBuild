import * as THREE from 'three';
import { at, zCylinder } from '../geometry';
import { assemble, newParts, type Parts } from './alliance';
import { loft, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * The human line of battle: the Alliance cruiser and dreadnought, and the Cerberus ships built on the same yards'
 * drawings. Rebuilt on 4 Dec 2026 against the owner's reference atlas (`docs/apex/REFERENCE_ATLAS_2026-12-04.md`
 * lists the pictures used for each and what is reconstruction).
 *
 * The references show one way of building a warship at every size. A narrow spine carries the main gun, whose
 * rails run out ahead of the bow as long needles. Either side of it lies a side hull, tipped so that its outboard
 * edge hangs low: from ahead the ship is a shallow chevron. The side hulls are slabs of pale armour with their
 * edges cut off, parted from the spine by a dark seam, and the drives sit in dark blocks at their after ends.
 * Blue (or Cerberus orange) is carried in long diagonal flashes on the flanks.
 *
 * Everything is laid out in shares of the hull's length, +z the bow, and scaled to the length at the end.
 * Original procedural geometry: stations and boxes written here.
 */

type Layer = keyof Parts;
type P3 = readonly [number, number, number];

/** A slab of armour through stations, its four long edges cut off. */
const slab = (stations: LoftStation[], chamfer = 0.3): THREE.BufferGeometry => loft(stations, { section: 'chamfer', chamfer });

/**
 * A side hull's frame: everything built in it is tipped about a fore-and-aft axis through (`x0`, `y0`) so that the
 * outboard side hangs lower by `angle`, on whichever side it is.
 */
interface Cant { side: 1 | -1; x0: number; y0: number; angle: number }
const tip = (g: THREE.BufferGeometry, c: Cant): THREE.BufferGeometry => g.translate(-c.side * c.x0, -c.y0, 0).rotateZ(-c.side * c.angle).translate(c.side * c.x0, c.y0, 0);
const tipPoint = (p: P3, c: Cant): THREE.Vector3 => new THREE.Vector3(p[0] - c.side * c.x0, p[1] - c.y0, p[2]).applyAxisAngle(new THREE.Vector3(0, 0, 1), -c.side * c.angle).add(new THREE.Vector3(c.side * c.x0, c.y0, 0));

/** The outline of a side hull in plan and depth at stations along it: inner and outer edge, height above and depth below its datum. */
type Rib = readonly [z: number, outer: number, top: number, bottom: number];
const ribAt = (ribs: readonly Rib[], z: number): Rib => {
  const o = [...ribs].sort((a, b) => a[0] - b[0]);
  let i = 0;
  while (i < o.length - 2 && z > o[i + 1][0]) i++;
  const a = o[i], b = o[i + 1], t = THREE.MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
  return [z, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
};

interface Builder {
  L: number;
  parts: Parts;
  add: (layer: Layer, ...gs: THREE.BufferGeometry[]) => void;
  /** A row of small lit ports between two points, each lying along the row. */
  ports: (from: THREE.Vector3, to: THREE.Vector3, count: number) => void;
}

function builder(L: number): Builder {
  const parts = newParts();
  const add = (layer: Layer, ...gs: THREE.BufferGeometry[]): void => { for (const g of gs) parts[layer].push(g.scale(L, L, L)); };
  const ports = (from: THREE.Vector3, to: THREE.Vector3, count: number): void => {
    const yaw = Math.atan2(to.x - from.x, to.z - from.z);
    for (let i = 0; i < count; i++) {
      const p = from.clone().lerp(to, (i + 0.5) / count);
      add('windows', at(new THREE.BoxGeometry(0.0022, 0.0042, 0.0075).rotateY(yaw), p.x, p.y, p.z));
    }
  };
  return { L, parts, add, ports };
}

/** A drive: a dark bell and a lit disc in it, the exhaust at `node` (shares of the length). */
function drive(b: Builder, node: THREE.Vector3, r: number): THREE.Vector3 {
  b.add('hullDark', at(zCylinder(r * 1.25, r, 0.05, 12, true), node.x, node.y, node.z + 0.032));
  b.add('engine', at(zCylinder(r * 0.86, r * 0.75, 0.008, 12), node.x, node.y, node.z + 0.005));
  return node.clone().multiplyScalar(b.L);
}

/**
 * One side hull: a slab between a straight inner edge and the outline given, tipped; with a long flash of colour
 * laid on its outer face, ports along that face, and whatever `fit` adds in the hull's own frame.
 */
function sideHull(b: Builder, c: Cant, inner: number, ribs: readonly Rib[], fit?: (place: (layer: Layer, g: THREE.BufferGeometry) => void, sign: 1 | -1) => void): void {
  const stations: LoftStation[] = ribs.map(([z, outer, top, bottom]) => ({ z, w: (outer - inner) / 2, x: c.side * (inner + outer) / 2, top, bottom, y: c.y0 }));
  const place = (layer: Layer, g: THREE.BufferGeometry): void => b.add(layer, tip(g, c));
  place('hull', slab(stations, 0.34));
  fit?.(place, c.side);
}

/** A diagonal flash on a side hull's outer face: a thin strip from one station to another, falling or rising between them. */
function flash(c: Cant, ribs: readonly Rib[], z0: number, y0: number, z1: number, y1: number, height: number): THREE.BufferGeometry {
  const stations: LoftStation[] = [];
  for (let i = 0; i <= 2; i++) {
    const z = z0 + (z1 - z0) * i / 2;
    stations.push({ z, w: 0.0016, x: c.side * (ribAt(ribs, z)[1] + 0.0006), top: height / 2, bottom: height / 2, y: c.y0 + y0 + (y1 - y0) * i / 2 });
  }
  return loft(stations, { section: 'chamfer', chamfer: 0.1 });
}

/** The colour and a few fittings that tell an Alliance hull from a Cerberus one built on the same drawings. */
export interface LineLivery {
  palette: string;
  glow: number;
  /** Cerberus hulls carry a second, darker armour layer and outboard fins. */
  cerberus: boolean;
}
const ALLIANCE: LineLivery = { palette: 'alliance', glow: 0x4fb8ff, cerberus: false };
const CERBERUS: LineLivery = { palette: 'cerberus', glow: 0xffb060, cerberus: true };

/**
 * The cruiser of the line (the references' York class, 707 m in them). A dart: a pointed bow, the side hulls
 * widening aft to the drives at their ends, a low superstructure on the spine that steps up to a tail block, two
 * gun rails ahead of the bow, glazed galleries along the side hulls' backs.
 */
export function buildLineCruiser(L: number, livery: LineLivery = ALLIANCE): BuiltShip {
  const b = builder(L);
  const { add } = b;
  // The spine, and the dark structure under it that shows in the seams and from below.
  add('hull', slab([
    { z: -0.47, w: 0.03, top: 0.03, bottom: 0.03 }, { z: -0.2, w: 0.032, top: 0.03, bottom: 0.03 }, { z: 0.2, w: 0.026, top: 0.022, bottom: 0.026, y: -0.004 },
    { z: 0.36, w: 0.016, top: 0.012, bottom: 0.018, y: -0.008 }, { z: 0.405, w: 0.004, top: 0.004, bottom: 0.008, y: -0.012 },
  ]));
  add('hullDark', slab([
    { z: -0.455, w: 0.058, top: 0.004, bottom: 0.022, y: -0.022 }, { z: -0.1, w: 0.06, top: 0.004, bottom: 0.024, y: -0.022 }, { z: 0.24, w: 0.04, top: 0.004, bottom: 0.014, y: -0.02 },
    { z: 0.34, w: 0.02, top: 0.003, bottom: 0.008, y: -0.018 },
  ], 0.2));
  // The main gun: two rails either side of the muzzle, running out ahead of the bow.
  const muzzle = new THREE.Vector3(0, -0.009 * L, 0.48 * L);
  for (const side of [-1, 1]) {
    add('hullDark', slab([{ z: 0.26, w: 0.005, top: 0.005, bottom: 0.005, x: side * 0.012, y: -0.009 }, { z: 0.5, w: 0.0018, top: 0.002, bottom: 0.002, x: side * 0.009, y: -0.009 }], 0.2));
  }
  add('hullDark', at(zCylinder(0.006, 0.008, 0.1, 8), 0, -0.009, 0.38));
  // Superstructure: a fore block with a raked face, a low deck, and the tail block the references show highest.
  add('hull', slab([
    { z: 0.225, w: 0.01, top: 0.003, bottom: 0.003, y: 0.024 }, { z: 0.17, w: 0.022, top: 0.022, bottom: 0.004, y: 0.028 }, { z: -0.02, w: 0.025, top: 0.024, bottom: 0.004, y: 0.028 },
    { z: -0.05, w: 0.022, top: 0.014, bottom: 0.004, y: 0.028 },
  ]));
  add('hullDark', slab([{ z: -0.04, w: 0.021, top: 0.012, bottom: 0.004, y: 0.028 }, { z: -0.3, w: 0.022, top: 0.012, bottom: 0.004, y: 0.028 }], 0.25));
  add('hull', slab([
    { z: -0.27, w: 0.018, top: 0.012, bottom: 0.004, y: 0.028 }, { z: -0.32, w: 0.028, top: 0.036, bottom: 0.004, y: 0.028 }, { z: -0.45, w: 0.028, top: 0.038, bottom: 0.004, y: 0.028 },
    { z: -0.478, w: 0.022, top: 0.028, bottom: 0.004, y: 0.028 },
  ]));
  add('windows', at(new THREE.BoxGeometry(0.03, 0.004, 0.003).rotateX(-0.38), 0, 0.043, 0.198));
  add('windows', at(new THREE.BoxGeometry(0.04, 0.004, 0.003), 0, 0.056, -0.3215));
  add('hullDark', at(new THREE.BoxGeometry(0.003, 0.03, 0.004), 0, 0.068, -0.12));
  for (const side of [-1, 1] as const) {
    // The mark's panel on the fore block's flank, and the fins on the tail block.
    add('accent', at(new THREE.BoxGeometry(0.0016, 0.014, 0.03), side * 0.0252, 0.04, 0.09));
    add('hull', at(slab([{ z: -0.47, w: 0.0025, top: 0.03, bottom: 0.0, y: 0.06 }, { z: -0.4, w: 0.0025, top: 0.012, bottom: 0.0, y: 0.06 }, { z: -0.36, w: 0.002, top: 0.002, bottom: 0.0, y: 0.06 }], 0.2), side * 0.02, 0, 0));
    b.ports(new THREE.Vector3(side * 0.0262, 0.036, 0.14), new THREE.Vector3(side * 0.0262, 0.036, 0.0), 6);
    b.ports(new THREE.Vector3(side * 0.0292, 0.044, -0.34), new THREE.Vector3(side * 0.0292, 0.044, -0.44), 4);
    // The side hull.
    const c: Cant = { side, x0: 0.038, y0: -0.006, angle: 0.23 };
    const ribs: Rib[] = [
      [0.385, 0.045, 0.005, 0.007], [0.25, 0.068, 0.01, 0.012], [0.05, 0.1, 0.014, 0.016], [-0.15, 0.124, 0.017, 0.019], [-0.3, 0.134, 0.018, 0.02],
      [-0.42, 0.134, 0.018, 0.02], [-0.468, 0.124, 0.015, 0.018],
    ];
    sideHull(b, c, 0.038, ribs, (place, sign) => {
      // A glazed gallery down the hull's back, toward its outer edge, and a blister inboard of it.
      const gallery: LoftStation[] = [];
      for (const [z, f, w] of [[0.15, 0.62, 0.003], [0.09, 0.62, 0.011], [-0.04, 0.66, 0.015], [-0.12, 0.7, 0.012], [-0.15, 0.72, 0.004]] as const) {
        const r = ribAt(ribs, z);
        gallery.push({ z, w, x: sign * (0.038 + (r[1] - 0.038) * f), top: 0.0028, bottom: 0.002, y: c.y0 + r[2] });
      }
      place('accent', slab(gallery, 0.3));
      const pod: LoftStation[] = [];
      for (const [z, w, top] of [[-0.02, 0.002, 0.002], [-0.06, 0.012, 0.011], [-0.17, 0.013, 0.012], [-0.215, 0.003, 0.003]] as const) pod.push({ z, w, x: sign * 0.062, top, bottom: 0.004, y: c.y0 + ribAt(ribs, z)[2] });
      place('hull', loft(pod, { sides: 8, power: 2.4 }));
      // The drive housings at the after end: a large one outboard, a lesser one inboard.
      place('hullDark', slab([{ z: -0.36, w: 0.024, top: 0.02, bottom: 0.027, x: sign * 0.106, y: c.y0 - 0.003 }, { z: -0.485, w: 0.022, top: 0.018, bottom: 0.025, x: sign * 0.106, y: c.y0 - 0.003 }], 0.25));
      place('hullDark', slab([{ z: -0.4, w: 0.013, top: 0.014, bottom: 0.02, x: sign * 0.062, y: c.y0 - 0.002 }, { z: -0.478, w: 0.012, top: 0.012, bottom: 0.018, x: sign * 0.062, y: c.y0 - 0.002 }], 0.25));
      place('hullDark', new THREE.BoxGeometry(0.0016, 0.0016, 0.3).translate(sign * 0.086, c.y0 + 0.0178, -0.24));
      if (livery.cerberus) {
        // Cerberus: a dark outer strake along the side hull's edge and a fin at its after corner.
        place('hullDark', slab([{ z: 0.2, w: 0.004, top: 0.006, bottom: 0.01, x: sign * (ribAt(ribs, 0.2)[1] + 0.003), y: c.y0 }, { z: -0.1, w: 0.006, top: 0.008, bottom: 0.014, x: sign * (ribAt(ribs, -0.1)[1] + 0.004), y: c.y0 },
          { z: -0.36, w: 0.006, top: 0.008, bottom: 0.014, x: sign * 0.139, y: c.y0 }], 0.2));
        place('hullDark', slab([{ z: -0.47, w: 0.003, top: 0.04, bottom: 0, x: sign * 0.128, y: c.y0 + 0.016 }, { z: -0.4, w: 0.003, top: 0.02, bottom: 0, x: sign * 0.128, y: c.y0 + 0.016 }, { z: -0.33, w: 0.002, top: 0.002, bottom: 0, x: sign * 0.128, y: c.y0 + 0.016 }], 0.2));
      }
    });
    add('accent', tip(flash(c, ribs, 0.2, -0.002, -0.02, -0.004, 0.008), c));
    add('accent', tip(flash(c, ribs, -0.2, -0.004, -0.34, -0.004, 0.007), c));
    const flank = (z: number, y: number): THREE.Vector3 => tipPoint([side * (ribAt(ribs, z)[1] + 0.0012), c.y0 + y, z], c);
    b.ports(flank(0.24, 0.004), flank(-0.02, 0.006), 10);
    b.ports(flank(-0.04, -0.008), flank(-0.34, -0.008), 10);
  }
  // The drives, in the outboard housings.
  const nodes: THREE.Vector3[] = [];
  for (const side of [1, -1] as const) {
    const c: Cant = { side, x0: 0.038, y0: -0.006, angle: 0.23 };
    nodes.push(drive(b, tipPoint([side * 0.106, c.y0 - 0.006, -0.5], c), 0.019));
  }
  return assemble(b.parts, livery.palette, nodes, L, muzzle, livery.glow);
}

/**
 * The dreadnought of the line (the references' Kilimanjaro and Everest classes). An upper hull, a long pale slab
 * with a raked bow face, under a thin deck that overhangs it and runs on aft as a blade; below and either side, two
 * keel hulls, each a deep wedge that rises to the bow and ends in a gun rail; black structure between them with
 * the main gun in it; the drives in stepped blocks at the stern, two high and two low.
 */
export function buildLineDreadnought(L: number, livery: LineLivery = ALLIANCE): BuiltShip {
  const b = builder(L);
  const { add } = b;
  // The upper hull and the deck over it.
  add('hull', slab([
    { z: 0.435, w: 0.018, top: 0.01, bottom: 0.014, y: 0.04 }, { z: 0.395, w: 0.03, top: 0.027, bottom: 0.03, y: 0.044 }, { z: 0.1, w: 0.04, top: 0.03, bottom: 0.034, y: 0.046 },
    { z: -0.25, w: 0.044, top: 0.03, bottom: 0.034, y: 0.046 }, { z: -0.295, w: 0.038, top: 0.022, bottom: 0.03, y: 0.046 },
  ]));
  add(livery.cerberus ? 'hullDark' : 'hull', slab([
    { z: -0.475, w: 0.024, top: 0.003, bottom: 0.004, y: 0.079 }, { z: -0.3, w: 0.052, top: 0.004, bottom: 0.005, y: 0.08 }, { z: 0.04, w: 0.049, top: 0.004, bottom: 0.005, y: 0.08 },
    { z: 0.14, w: 0.032, top: 0.003, bottom: 0.004, y: 0.079 },
  ], 0.2));
  // A dark trench down the deck's middle, and gun houses along its edges.
  add('hullDark', at(new THREE.BoxGeometry(0.012, 0.002, 0.34), 0, 0.0845, -0.22));
  for (const side of [-1, 1]) for (const z of [-0.36, -0.27, -0.18, -0.09]) add(livery.cerberus ? 'hull' : 'hullDark', at(new THREE.BoxGeometry(0.012, 0.005, 0.02), side * 0.034, 0.0865, z));
  // Cerberus: a black blade raked forward over the bow.
  if (livery.cerberus) add('hullDark', slab([{ z: 0.14, w: 0.03, top: 0.004, bottom: 0.004, y: 0.079 }, { z: 0.3, w: 0.02, top: 0.004, bottom: 0.004, y: 0.082 }, { z: 0.47, w: 0.004, top: 0.002, bottom: 0.002, y: 0.088 }], 0.2));
  // The bridge tower and its masts.
  add('hull', slab([{ z: 0.13, w: 0.008, top: 0.004, bottom: 0.004, y: 0.088 }, { z: 0.1, w: 0.014, top: 0.014, bottom: 0.006, y: 0.09 }, { z: 0.03, w: 0.014, top: 0.014, bottom: 0.006, y: 0.09 }, { z: 0.0, w: 0.01, top: 0.006, bottom: 0.006, y: 0.09 }]));
  add('windows', at(new THREE.BoxGeometry(0.02, 0.003, 0.003).rotateX(-0.3), 0, 0.097, 0.112));
  for (const x of [-0.006, 0.006]) add('hullDark', at(new THREE.BoxGeometry(0.002, 0.006, 0.002), x, 0.1055, 0.04));
  // The black structure between the keel hulls, and the main gun in it.
  add('hullDark', slab([
    { z: -0.43, w: 0.062, top: 0.022, bottom: 0.04, y: -0.006 }, { z: -0.1, w: 0.064, top: 0.022, bottom: 0.046, y: -0.006 }, { z: 0.26, w: 0.05, top: 0.02, bottom: 0.026, y: -0.004 },
    { z: 0.365, w: 0.03, top: 0.012, bottom: 0.014, y: -0.004 },
  ], 0.22));
  const muzzle = new THREE.Vector3(0, -0.009 * L, 0.48 * L);
  add('hullDark', at(zCylinder(0.009, 0.013, 0.2, 10), 0, -0.009, 0.38));
  add('hullDark', at(zCylinder(0.013, 0.013, 0.012, 10), 0, -0.009, 0.44));
  const nodes: THREE.Vector3[] = [];
  for (const side of [1, -1] as const) {
    // The mark's panel on the bow face, a flash along the upper hull, ports in two rows.
    add('accent', at(new THREE.BoxGeometry(0.0016, 0.02, 0.026), side * 0.0312, 0.052, 0.375));
    add('accent', at(new THREE.BoxGeometry(0.0016, 0.007, 0.2).rotateX(0.05), side * 0.0432, 0.05, -0.04));
    b.ports(new THREE.Vector3(side * 0.0452, 0.062, -0.24), new THREE.Vector3(side * 0.0412, 0.062, 0.09), 16);
    b.ports(new THREE.Vector3(side * 0.0402, 0.03, 0.12), new THREE.Vector3(side * 0.0318, 0.03, 0.38), 10);
    // The keel hull.
    const c: Cant = { side, x0: 0.06, y0: -0.012, angle: 0.17 };
    const ribs: Rib[] = [
      [0.37, 0.068, 0.008, 0.006], [0.2, 0.098, 0.012, 0.022], [-0.05, 0.128, 0.012, 0.037], [-0.22, 0.136, 0.012, 0.043], [-0.34, 0.132, 0.012, 0.039], [-0.44, 0.114, 0.012, 0.028],
    ];
    sideHull(b, c, 0.06, ribs, (place, sign) => {
      // The gun rail the keel ends in.
      place('hullDark', slab([{ z: 0.34, w: 0.004, top: 0.004, bottom: 0.004, x: sign * 0.064, y: c.y0 }, { z: 0.5, w: 0.0014, top: 0.0016, bottom: 0.0016, x: sign * 0.062, y: c.y0 }], 0.2));
      // A step of darker armour let into the keel's upper edge aft, and the low drive block it ends in.
      place('hullDark', slab([{ z: -0.2, w: 0.03, top: 0.006, bottom: 0.004, x: sign * 0.097, y: c.y0 + 0.012 }, { z: -0.44, w: 0.024, top: 0.006, bottom: 0.004, x: sign * 0.088, y: c.y0 + 0.012 }], 0.2));
      // A long inlay of colour on the keel's back, forward of it.
      place('accent', slab([{ z: 0.2, w: 0.004, top: 0.0022, bottom: 0.002, x: sign * 0.078, y: c.y0 + 0.012 }, { z: 0.12, w: 0.012, top: 0.0022, bottom: 0.002, x: sign * 0.084, y: c.y0 + 0.012 },
        { z: -0.12, w: 0.016, top: 0.0022, bottom: 0.002, x: sign * 0.1, y: c.y0 + 0.012 }, { z: -0.18, w: 0.006, top: 0.0022, bottom: 0.002, x: sign * 0.108, y: c.y0 + 0.012 }], 0.3));
      place('hullDark', slab([{ z: -0.4, w: 0.024, top: 0.014, bottom: 0.026, x: sign * 0.092, y: c.y0 - 0.008 }, { z: -0.488, w: 0.022, top: 0.012, bottom: 0.022, x: sign * 0.092, y: c.y0 - 0.008 }], 0.25));
      if (livery.cerberus) {
        // Cerberus: a dark outer strake down the keel's edge and a fin at its after corner.
        place('hullDark', slab([{ z: 0.22, w: 0.004, top: 0.008, bottom: 0.02, x: sign * (ribAt(ribs, 0.22)[1] + 0.003), y: c.y0 }, { z: -0.05, w: 0.006, top: 0.01, bottom: 0.03, x: sign * 0.132, y: c.y0 },
          { z: -0.34, w: 0.006, top: 0.01, bottom: 0.03, x: sign * 0.137, y: c.y0 }], 0.2));
        place('hullDark', slab([{ z: -0.46, w: 0.003, top: 0.05, bottom: 0, x: sign * 0.122, y: c.y0 + 0.01 }, { z: -0.38, w: 0.003, top: 0.024, bottom: 0, x: sign * 0.122, y: c.y0 + 0.01 }, { z: -0.3, w: 0.002, top: 0.002, bottom: 0, x: sign * 0.122, y: c.y0 + 0.01 }], 0.2));
      }
    });
    add('accent', tip(flash(c, ribs, 0.26, 0.004, -0.04, -0.022, 0.016), c));
    add('accent', tip(flash(c, ribs, -0.22, -0.01, -0.38, -0.026, 0.015), c));
    const flank = (z: number, y: number): THREE.Vector3 => tipPoint([side * (ribAt(ribs, z)[1] + 0.0012), c.y0 + y, z], c);
    b.ports(flank(0.3, 0.007), flank(0.0, 0.007), 10);
    b.ports(flank(-0.04, 0.007), flank(-0.38, 0.007), 12);
    b.ports(flank(-0.06, -0.027), flank(-0.2, -0.029), 6);
    // Drives: one low in the keel's block, one high under the deck's after blade.
    add('hullDark', slab([{ z: -0.28, w: 0.02, top: 0.018, bottom: 0.022, x: side * 0.026, y: 0.048 }, { z: -0.44, w: 0.018, top: 0.016, bottom: 0.02, x: side * 0.026, y: 0.048 }], 0.25));
    nodes.push(drive(b, new THREE.Vector3(side * 0.026, 0.048, -0.455), 0.015));
    nodes.push(drive(b, tipPoint([side * 0.092, c.y0 - 0.014, -0.5], c), 0.018));
  }
  return assemble(b.parts, livery.palette, nodes, L, muzzle, livery.glow);
}

export const buildAllianceCruiser = (): BuiltShip => buildLineCruiser(5.2);
export const buildAllianceDreadnought = (): BuiltShip => buildLineDreadnought(8.88);
/** The Cerberus cruiser of the war: the references show the Alliance cruiser's hull in white, black and orange, with dark strakes and fins added. */
export const buildCerberusCruiser = (): BuiltShip => buildLineCruiser(5.6, CERBERUS);
/** The Cerberus dreadnought (AU Black Fleet): the references show an Alliance dreadnought converted, its deck and a raked bow blade in black. */
export const buildCerberusDreadnought = (): BuiltShip => buildLineDreadnought(9.0, CERBERUS);
