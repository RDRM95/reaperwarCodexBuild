import * as THREE from 'three';
import { at, merge, rot, taperedBox, taperedTube, wedge, zCylinder } from '../geometry';
import type { BuiltShip } from './types';

/** Original, deliberately simplified crossover stand-ins. The silhouettes are
 * inspired by their settings; these contain no extracted meshes or textures.
 * Geometry is merged by material and cached by the ordinary ship registry. */
export type Family = 'unsc' | 'covenant' | 'imperium' | 'chaos';
type Layer = 'hull' | 'hullDark' | 'accent' | 'engine' | 'windows';
export type Parts = Record<Layer, THREE.BufferGeometry[]>;
type Palette = Record<Layer, THREE.MeshStandardMaterial>;

const metal = (color: number, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, metalness: 0.65, roughness });
const light = (color: number, strength: number) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength, metalness: 0.15, roughness: 0.4 });
const PALETTES: Record<Family, Palette> = {
  // Halo (halo.ts): gunmetal armour over dark structure; nacreous indigo shell.
  unsc: { hull: metal(0x70787a, 0.55), hullDark: metal(0x262d30, 0.6), accent: metal(0x4a5a52, 0.55), engine: light(0x9fd2ff, 3), windows: light(0xbfe2f2, 1.3) },
  covenant: { hull: metal(0x554c8c, 0.3), hullDark: metal(0x221c3e, 0.34), accent: metal(0x8479b4, 0.26), engine: light(0xb69cff, 3), windows: light(0x91f1ed, 1.6) },
  imperium: { hull: metal(0x4e6356), hullDark: metal(0x252d30), accent: metal(0xc1a675), engine: light(0xffb45c, 3), windows: light(0xffd59b, 1.8) },
  chaos: { hull: metal(0x683d38), hullDark: metal(0x261e28), accent: metal(0xb58261), engine: light(0xff4a35, 3), windows: light(0xf48757, 1.7) },
};
const GLOWS: Record<Family, number> = { unsc: 0x8fcbff, covenant: 0xc87aff, imperium: 0xffb45c, chaos: 0xff4a35 };
export const parts = (): Parts => ({ hull: [], hullDark: [], accent: [], engine: [], windows: [] });
export const sphere = (x: number, y: number, z: number) => new THREE.SphereGeometry(1, 16, 10).scale(x, y, z);
export const curve = (points: number[][]) => new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p as [number, number, number])));

/** The visible hull, exhaust markers and muzzle use one normalization. Curved
 * wings and ram prows therefore cannot silently exceed the catalogue length. */
export function finish(p: Parts, family: Family, length: number, engines: THREE.Vector3[], muzzle: THREE.Vector3, glowScales?: number[]): BuiltShip {
  const group = new THREE.Group();
  for (const name of Object.keys(p) as Layer[]) {
    if (!p[name].length) continue;
    const mesh = new THREE.Mesh(merge(p[name]), PALETTES[family][name]);
    mesh.name = name;
    group.add(mesh);
  }
  const box = new THREE.Box3().setFromObject(group);
  const centre = box.getCenter(new THREE.Vector3());
  const factor = length / box.getSize(new THREE.Vector3()).z;
  group.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) { mesh.geometry.translate(-centre.x, -centre.y, -centre.z).scale(factor, factor, factor); mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere(); }
  });
  const transform = (point: THREE.Vector3) => point.sub(centre).multiplyScalar(factor);
  return { group, engineNodes: engines.map(transform), muzzle: transform(muzzle), lengthUnits: length, glowColor: GLOWS[family], glowScales };
}

function exhaust(p: Parts, positions: THREE.Vector3[], radius: number): void {
  for (const point of positions) {
    p.hullDark.push(at(zCylinder(radius * 1.2, radius, 0.055, 10, true), point.x, point.y, point.z + 0.02));
    p.engine.push(at(zCylinder(radius * 0.85, radius * 0.85, 0.008, 10), point.x, point.y, point.z));
  }
}

function imperial(length: number, battleship: boolean): BuiltShip {
  const p = parts(), width = battleship ? 0.25 : 0.21;
  p.hull.push(taperedBox(width * 0.76, 0.075, 0.83, 0.70, 0.85));
  p.hullDark.push(at(taperedBox(width * 0.58, 0.065, 0.78, 0.55, 1), 0, -0.04, -0.02));
  p.accent.push(at(wedge(width, 0.16, 0.25, 0.35), 0, -0.003, 0.35));
  p.hull.push(at(taperedBox(width * 0.68, 0.12, 0.17, 0.08, 1), 0, -0.015, 0.43));
  const batteries = battleship ? 9 : 7;
  for (const side of [-1, 1]) {
    for (let i = 0; i < batteries; i++) {
      const z = -0.29 + i * 0.52 / (batteries - 1);
      p.hull.push(at(taperedBox(0.048, 0.037, 0.041, 0.85, 1), side * width * 0.44, 0.008, z));
      p.hullDark.push(at(rot(zCylinder(0.004, 0.006, 0.055, 6), 0, side * Math.PI / 2, 0), side * width * 0.58, 0.008, z));
      p.accent.push(at(new THREE.BoxGeometry(0.043, 0.009, 0.035), side * width * 0.44, 0.031, z));
    }
    // Stepped buttresses climb from the gun deck into the aft cathedral.
    for (const z of [-0.28, -0.19, -0.10]) {
      p.hull.push(at(rot(new THREE.BoxGeometry(0.022, 0.13, 0.018), 0, 0, side * 0.35), side * 0.042, 0.082, z));
      p.windows.push(at(new THREE.BoxGeometry(0.006, 0.039, 0.014), side * 0.045, 0.115, z));
    }
  }
  p.hull.push(at(taperedBox(0.09, 0.09, 0.29, 0.8, 1), 0, 0.09, -0.20));
  p.accent.push(at(taperedBox(0.10, 0.012, 0.30, 0.8, 1), 0, 0.143, -0.20));
  for (const [i, z] of [-0.29, -0.20, -0.11].entries()) {
    const height = battleship && i === 1 ? 0.15 : 0.10;
    p.hull.push(at(new THREE.BoxGeometry(0.038, height * 0.58, 0.043), 0, 0.15 + height * 0.2, z));
    p.accent.push(at(new THREE.ConeGeometry(0.033, height * 0.65, 4), 0, 0.15 + height * 0.65, z));
    p.windows.push(at(new THREE.BoxGeometry(0.040, 0.009, 0.016), 0, 0.155, z + 0.023));
  }
  for (const z of battleship ? [-0.02, 0.08, 0.18] : [0.02, 0.16]) {
    p.hullDark.push(at(new THREE.SphereGeometry(0.018, 8, 6), 0, 0.055, z));
    p.accent.push(at(zCylinder(0.003, 0.006, 0.055, 6), 0, 0.069, z + 0.02));
  }
  p.hullDark.push(at(taperedBox(width * 0.9, 0.13, 0.16, 0.8, 1), 0, 0.005, -0.39));
  const engines: THREE.Vector3[] = [];
  for (let i = 0; i < (battleship ? 5 : 3); i++) engines.push(new THREE.Vector3((i - (battleship ? 2 : 1)) * 0.043, 0.005, -0.495));
  exhaust(p, engines, 0.022);
  return finish(p, 'imperium', length, engines, new THREE.Vector3(0, -0.025, 0.493));
}

/** Low blade-like hull, raked fins and hooked horns distinguish Chaos from the
 * Imperial cathedral silhouettes while retaining large broadside batteries. */
function chaos(length: number, battleship: boolean): BuiltShip {
  const p = parts(), width = battleship ? 0.24 : 0.20;
  p.hull.push(taperedBox(width * 0.7, 0.075, 0.9, 0.32, 0.9));
  p.hullDark.push(at(taperedBox(width * 0.8, 0.05, 0.67, 0.5, 1), 0, -0.035, -0.06));
  for (const side of [-1, 1]) {
    const fins = battleship ? 5 : 4;
    for (let i = 0; i < fins; i++) {
      const z = -0.31 + i * 0.115;
      p.hull.push(at(rot(taperedBox(0.13, 0.016, 0.15, 0.05, 1), 0, side * -0.72, side * 0.12), side * width * 0.55, 0.024, z));
      p.accent.push(at(rot(taperedBox(0.018, 0.020, 0.13, 0.08, 1), 0, side * -0.72, 0), side * width * 0.65, 0.03, z));
      p.hullDark.push(at(rot(zCylinder(0.004, 0.006, 0.060, 6), 0, side * Math.PI / 2, 0), side * width * 0.54, -0.006, z + 0.03));
      p.windows.push(at(new THREE.BoxGeometry(0.006, 0.010, 0.040), side * width * 0.40, 0.041, z));
    }
    const horn = curve([[side * 0.030, 0.015, 0.25], [side * 0.092, 0.045, 0.38], [side * 0.073, 0.040, 0.50]]);
    p.hull.push(taperedTube(horn, t => 0.024 * (1 - t) + 0.002, 12, 6));
    p.accent.push(at(rot(taperedBox(0.014, 0.12, 0.15, 0.15, 1), 0, 0, side * 0.25), side * 0.043, 0.085, -0.20));
  }
  p.hull.push(at(taperedBox(0.085, 0.075, 0.19, 0.3, 1), 0, 0.069, -0.22));
  p.hullDark.push(at(taperedBox(0.012, battleship ? 0.18 : 0.13, 0.17, 0.1, 1), 0, 0.13, -0.27));
  p.windows.push(at(new THREE.BoxGeometry(0.06, 0.014, 0.010), 0, 0.10, -0.12));
  for (let i = 0; i < (battleship ? 4 : 3); i++) {
    const z = -0.03 + i * 0.075;
    p.hullDark.push(at(new THREE.SphereGeometry(0.014, 8, 6), 0, 0.042, z));
    p.accent.push(at(zCylinder(0.003, 0.005, 0.045, 6), 0, 0.055, z + 0.02));
  }
  p.hullDark.push(at(taperedBox(width, 0.14, 0.17, 0.85, 1), 0, 0, -0.37));
  const engines: THREE.Vector3[] = [];
  for (let i = 0; i < (battleship ? 5 : 3); i++) engines.push(new THREE.Vector3((i - (battleship ? 2 : 1)) * 0.041, 0, -0.49));
  exhaust(p, engines, 0.023);
  return finish(p, 'chaos', length, engines, new THREE.Vector3(0, 0, 0.425));
}

export const buildImperiumLunar = (): BuiltShip => imperial(50, false);
export const buildImperiumRetribution = (): BuiltShip => imperial(80, true);
export const buildChaosMurder = (): BuiltShip => chaos(50, false);
export const buildChaosDesolator = (): BuiltShip => chaos(75, true);
