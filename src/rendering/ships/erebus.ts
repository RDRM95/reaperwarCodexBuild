import * as THREE from 'three';
import { at, zCylinder } from '../geometry';
import { assemble, newParts, type Parts } from './alliance';
import { loft, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * Erebus-class rift gun (AU, Cerberus): one accelerator the length of the ship. The simulator's own design, not
 * modelled from any picture.
 *
 * A barrel of four rails round an open bore, braced by eleven accelerator rings that grow towards the breech; a
 * muzzle ring with four prongs; behind the breech a block of capacitors, a short crew hull under it in Cerberus's
 * white with the black brow and the orange line, two radiator vanes, and three drives. It is all gun: a thing
 * built to fire a few rounds, not to stand in a line.
 */
type Add = (layer: keyof Parts, ...gs: THREE.BufferGeometry[]) => void;
const slab = (stations: LoftStation[], chamfer = 0.35): THREE.BufferGeometry => loft(stations, { section: 'chamfer', chamfer });

export function buildErebus(): BuiltShip {
  const L = 19, parts = newParts();
  const add: Add = (layer, ...gs) => { for (const g of gs) parts[layer].push(g.scale(L, L, L)); };
  const breech = -0.2, muzzle = 0.5;
  // The bore, dark, and the light of the charge in it at the muzzle and between the rings.
  add('hullDark', at(zCylinder(0.011, 0.014, muzzle - breech, 12), 0, 0, (muzzle + breech) / 2));
  add('windows', at(zCylinder(0.0075, 0.0075, 0.012, 10), 0, 0, muzzle - 0.004));
  // Four rails the length of the barrel.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    add('hull', slab([{ z: breech, w: 0.007, top: 0.006, y: 0.026 }, { z: muzzle - 0.05, w: 0.005, top: 0.004, y: 0.02 }, { z: muzzle, w: 0.003, top: 0.003, y: 0.018 }], 0.3).rotateZ(a));
    add('accent', slab([{ z: breech + 0.04, w: 0.0015, top: 0.0012, y: 0.0325 }, { z: muzzle - 0.1, w: 0.0012, top: 0.001, y: 0.0248 }], 0.2).rotateZ(a));
  }
  // The accelerator rings, larger towards the breech, each with a lit seam.
  const rings = 11;
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), z = breech + 0.03 + t * (muzzle - breech - 0.07), r = 0.046 - t * 0.02;
    add('hullDark', at(new THREE.TorusGeometry(r, 0.0062, 6, 20), 0, 0, z));
    add('windows', at(new THREE.TorusGeometry(r * 0.72, 0.0016, 4, 20), 0, 0, z + 0.004));
  }
  // The muzzle: a heavy ring and four prongs reaching forward of it.
  add('hull', at(new THREE.TorusGeometry(0.026, 0.0075, 8, 24), 0, 0, muzzle - 0.012));
  for (let i = 0; i < 4; i++) add('hullDark', slab([{ z: muzzle - 0.03, w: 0.004, top: 0.005, y: 0.03 }, { z: muzzle + 0.0, w: 0.002, top: 0.002, y: 0.034 }], 0.3).rotateZ((i / 4) * Math.PI * 2));

  // The breech and the capacitors: a drum, and six banks round it.
  add('hull', at(zCylinder(0.05, 0.058, 0.1, 16), 0, 0, breech - 0.05));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add('hullDark', slab([{ z: breech - 0.11, w: 0.014, top: 0.012, y: 0.062 }, { z: breech + 0.02, w: 0.012, top: 0.01, y: 0.056 }], 0.3).rotateZ(a));
    add('windows', at(new THREE.BoxGeometry(0.004, 0.002, 0.06), 0, 0.0745, breech - 0.045).rotateZ(a));
  }
  // The crew hull, slung under the breech: white, with the black brow and the orange line of its navy.
  add('hull', slab([{ z: -0.47, w: 0.03, top: 0.02, bottom: 0.026, y: -0.075 }, { z: -0.34, w: 0.042, top: 0.026, bottom: 0.032, y: -0.08 }, { z: -0.16, w: 0.034, top: 0.022, bottom: 0.028, y: -0.078 }, { z: -0.04, w: 0.012, top: 0.008, bottom: 0.014, y: -0.07 }]));
  add('hullDark', slab([{ z: -0.2, w: 0.022, top: 0.001, bottom: 0.0006, y: -0.0555 }, { z: -0.06, w: 0.009, top: 0.001, bottom: 0.0006, y: -0.0615 }], 0.1));
  add('accent', slab([{ z: -0.44, w: 0.0025, top: 0.0008, bottom: 0.0004, y: -0.0545 }, { z: -0.22, w: 0.0025, top: 0.0008, bottom: 0.0004, y: -0.0545 }], 0.1));
  for (let i = 0; i < 9; i++) for (const side of [-1, 1]) add('windows', at(new THREE.BoxGeometry(0.0012, 0.003, 0.008), side * 0.0405, -0.078, -0.42 + i * 0.03));
  // Pylons from the crew hull up to the breech.
  for (const z of [-0.4, -0.27, -0.14]) add('hullDark', slab([{ z: z - 0.012, w: 0.008, top: 0.03, y: -0.03 }, { z: z + 0.012, w: 0.008, top: 0.03, y: -0.03 }], 0.2));
  // The spine aft of the breech, two radiator vanes, and three drives.
  add('hullDark', at(zCylinder(0.03, 0.036, 0.2, 12), 0, 0, -0.39));
  for (const side of [-1, 1]) {
    add('hullDark', slab([{ z: -0.46, w: 0.05, top: 0.002, x: side * 0.085 }, { z: -0.3, w: 0.06, top: 0.002, x: side * 0.095 }, { z: -0.22, w: 0.02, top: 0.002, x: side * 0.055 }], 0.1));
    add('accent', slab([{ z: -0.45, w: 0.002, top: 0.0026, x: side * 0.134 }, { z: -0.31, w: 0.002, top: 0.0026, x: side * 0.154 }], 0.1));
  }
  const nodes: THREE.Vector3[] = [];
  for (const [x, y] of [[0, 0.004], [-0.03, -0.078], [0.03, -0.078]] as const) {
    add('hullDark', at(zCylinder(0.016, 0.02, 0.03, 12), x, y, -0.492));
    add('engine', at(zCylinder(0.013, 0.015, 0.006, 10), x, y, -0.508));
    nodes.push(new THREE.Vector3(x * L, y * L, -0.512 * L));
  }
  const built = assemble(parts, 'cerberus', nodes, L, new THREE.Vector3(0, 0, muzzle * L), 0xffa040);
  built.group.name = 'Erebus-class rift gun (AU)';
  return built;
}
