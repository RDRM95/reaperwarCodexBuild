import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildGethCruiser, buildGethDreadnought } from '@/rendering/ships/geth';
import { buildQuarianHeavy } from '@/rendering/ships/quarian';
import type { BuiltShip } from '@/rendering/ships/types';

/**
 * The geth cruiser and dreadnought and the quarian heavy cruiser were the last hulls built from boxes: a tapered box
 * under a chain of square plates, and a tapered box with boxes on it. The owner asked for them to be redesigned.
 * Each keeps what made it its faction's (the geth head, optic and segments; the quarian spinal gun and bolted-on
 * modules) on a rounded hull. What the simulation and the effects read off each model is unchanged.
 *
 * The geth dreadnought was rebuilt again on 3 Dec 2026 from the owner's reference atlas, which shows a different
 * ship from the ringed tube it had been: its own case is at the end.
 */
const meshes = (ship: BuiltShip) => ship.group.children.filter((c): c is THREE.Mesh<THREE.BufferGeometry> => (c as THREE.Mesh).isMesh);
const points = (mesh: THREE.Mesh<THREE.BufferGeometry>) => (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry).getAttribute('position');
const part = (ship: BuiltShip, name: string) => points(ship.group.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry>);
const volume = (mesh: THREE.Mesh<THREE.BufferGeometry>): number => {
  const p = points(mesh), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < p.count; i += 3) v += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2))) / 6;
  return v;
};
const round = (values: number[]) => values.map(v => +v.toFixed(4));

// Length, muzzle and engine nodes as measured on the box models; triangles before and after.
const EXPECTED = [
  { name: 'geth cruiser', build: buildGethCruiser, length: 5.2, muzzle: [0, 0, 2.76], engines: [[0.26, 0, -2.72], [-0.26, 0, -2.72]], before: 676, after: 944 },
  { name: 'quarian heavy cruiser', build: buildQuarianHeavy, length: 8.2, muzzle: [0, 0.1, 4.264], engines: [[0.45, 0.25, -4.32], [-0.45, 0.25, -4.32], [0, -0.3, -4.32]], before: 720, after: 928 },
] as const;

describe('geth and quarian capital hulls', () => {
  it.each(EXPECTED)('the $name keeps its length, muzzle and engine nodes on a rounded hull with every surface outward', (expected) => {
    const ship = expected.build();
    expect(ship.lengthUnits).toBe(expected.length);
    expect(round(ship.muzzle!.toArray())).toEqual(expected.muzzle);
    expect(ship.engineNodes.map(p => round(p.toArray()))).toEqual(expected.engines);
    expect(meshes(ship).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    let triangles = 0;
    for (const mesh of meshes(ship)) {
      triangles += points(mesh).count / 3;
      expect(volume(mesh), mesh.name).toBeGreaterThan(0);
      expect(Array.from(points(mesh).array).every(Number.isFinite)).toBe(true);
    }
    expect(triangles).toBe(expected.after);
    expect(triangles).toBeLessThan(expected.before * 1.45);
    // A rounded body: the pale hull was 36 or 108 triangles of boxes and is now a body of revolution.
    expect(part(ship, 'hull').count / 3).toBeGreaterThan(200);
    // The main gun reaches the muzzle and stops there.
    const dark = part(ship, 'hullDark');
    let reach = -Infinity;
    for (let i = 0; i < dark.count; i++) if (Math.hypot(dark.getX(i), dark.getY(i) - expected.muzzle[1]) < 0.3) reach = Math.max(reach, dark.getZ(i));
    expect(reach).toBeCloseTo(expected.muzzle[2], 3);
  });

  it('the geth cruiser keeps the head and optic, between forward-swept mandibles, and has no ring', () => {
    const ship = buildGethCruiser(), L = ship.lengthUnits;
    // One optic on the centre line at the head, ahead of every flank light.
    const lit = part(ship, 'windows');
    let optic = -Infinity;
    for (let i = 0; i < lit.count; i++) if (Math.hypot(lit.getX(i), lit.getY(i)) < L * 0.05) optic = Math.max(optic, lit.getZ(i));
    expect(optic).toBeGreaterThan(L * 0.3);
    // Mandible tips: dark, well off the centre line, as far forward as the muzzle.
    const dark = part(ship, 'hullDark');
    let tip = 0;
    for (let i = 0; i < dark.count; i++) if (dark.getZ(i) > ship.muzzle!.z - L * 0.02) tip = Math.max(tip, Math.abs(dark.getX(i)));
    expect(tip).toBeGreaterThan(L * 0.15);
    const noRing = new THREE.Box3().setFromBufferAttribute(part(ship, 'accent') as THREE.BufferAttribute);
    expect(noRing.max.x).toBeLessThan(0.5);
  });

  it('the geth dreadnought is the humped carapace of the references: gun pod slung below the bow, wells in a flat tail', () => {
    const ship = buildGethDreadnought(), L = ship.lengthUnits;
    expect(L).toBe(11);
    expect(meshes(ship).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    let triangles = 0;
    for (const mesh of meshes(ship)) {
      triangles += points(mesh).count / 3;
      expect(volume(mesh), mesh.name).toBeGreaterThan(0);
      expect(Array.from(points(mesh).array).every(Number.isFinite)).toBe(true);
    }
    expect(triangles).toBeLessThan(9000);
    const box = new THREE.Box3().setFromObject(ship.group), size = box.getSize(new THREE.Vector3());
    expect(size.z).toBeCloseTo(L, 1);
    expect(size.x / L).toBeGreaterThan(0.24);
    expect(size.x / L).toBeLessThan(0.32);
    expect(size.y / L).toBeGreaterThan(0.15);
    expect(size.y / L).toBeLessThan(0.26);
    // Humped forward of amidships: the carapace is highest between a twentieth and a quarter of the length ahead
    // of the middle, and by the stern the back is far lower.
    const hull = part(ship, 'hull');
    let crest = -Infinity, crestZ = 0, sternTop = -Infinity, widest = 0;
    for (let i = 0; i < hull.count; i++) {
      const y = hull.getY(i), z = hull.getZ(i);
      if (Math.abs(hull.getX(i)) < L * 0.02 && y > crest) { crest = y; crestZ = z; }
      if (z < -L * 0.3) sternTop = Math.max(sternTop, y);
      widest = Math.max(widest, Math.abs(hull.getX(i)));
    }
    expect(crestZ / L).toBeGreaterThan(0.05);
    expect(crestZ / L).toBeLessThan(0.25);
    expect(crest - sternTop).toBeGreaterThan(L * 0.08);
    // No ring: nothing stands off the hull.
    const accent = new THREE.Box3().setFromBufferAttribute(part(ship, 'accent') as THREE.BufferAttribute);
    expect(accent.max.x).toBeLessThan(widest);
    expect(accent.max.y).toBeLessThan(crest + L * 0.03);
    // The gun: at the bow, below the centre line, its bore ending at the muzzle.
    const muzzle = ship.muzzle!;
    expect(muzzle.z / L).toBeGreaterThan(0.45);
    expect(muzzle.y / L).toBeLessThan(-0.05);
    const dark = part(ship, 'hullDark');
    let reach = -Infinity;
    for (let i = 0; i < dark.count; i++) if (Math.hypot(dark.getX(i), dark.getY(i) - muzzle.y) < 0.12) reach = Math.max(reach, dark.getZ(i));
    expect(reach).toBeCloseTo(muzzle.z, 3);
    // Three wells in the tail's back, each with a light at its centre, and three drives under the tail.
    const lit = part(ship, 'windows'), wells = new Set<string>();
    for (let i = 0; i < lit.count; i++) if (lit.getZ(i) < -L * 0.2) wells.add(`${Math.sign(Math.round(lit.getX(i) / (L * 0.02)))}:${Math.round(lit.getZ(i) / (L * 0.06))}`);
    expect(wells.size).toBe(3);
    expect(ship.engineNodes).toHaveLength(3);
    for (const node of ship.engineNodes) {
      expect(node.z / L).toBeLessThan(-0.3);
      expect(box.containsPoint(node)).toBe(true);
    }
  });

  it('the quarian heavy cruiser keeps its bolted-on modules and carries stub wings', () => {
    const ship = buildQuarianHeavy();
    // Ten modules, each a dark box with a lit strip (twelve triangles apiece), plus the bridge's one lit band.
    expect(part(ship, 'windows').count / 36).toBe(11);
    const hull = new THREE.Box3().setFromBufferAttribute(part(ship, 'hull') as THREE.BufferAttribute);
    expect(hull.max.x).toBeCloseTo(1.6, 2);
    expect(hull.max.x - hull.min.x).toBeGreaterThan(3);
  });
});
