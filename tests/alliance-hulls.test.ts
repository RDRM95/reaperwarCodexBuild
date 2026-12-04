import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildAllianceCarrier, buildAllianceFrigate, buildAllianceOmaha } from '@/rendering/ships/alliance';
import { buildAllianceCruiser, buildAllianceDreadnought, buildCerberusCruiser, buildCerberusDreadnought } from '@/rendering/ships/humanLine';
import { PALETTES } from '@/rendering/materials';
import type { BuiltShip } from '@/rendering/ships/types';

/**
 * The line dreadnought and cruiser. On 10 Nov 2026 they were given outlines of their own (a flat arrowhead deck
 * and a forked deck). On 4 Dec they were rebuilt from the owner's reference atlas, which shows the ships of the
 * games: a narrow spine with the main gun, a side hull either side of it tipped so that its outboard edge hangs
 * low, gun rails running out ahead of the bow, the drives at the side hulls' after ends. Length and muzzle are
 * as they have always been; the drives have moved to where the references carry them.
 */
const EXPECTED = {
  dreadnought: { build: buildAllianceDreadnought, length: 8.88, muzzle: [0, -0.07992, 4.2624], drives: 4, maxTriangles: 3200 },
  cruiser: { build: buildAllianceCruiser, length: 5.2, muzzle: [0, -0.0468, 2.496], drives: 2, maxTriangles: 2500 },
} as const;

const meshes = (ship: BuiltShip) => ship.group.children.filter(c => (c as THREE.Mesh).isMesh) as THREE.Mesh<THREE.BufferGeometry>[];
const triangles = (ship: BuiltShip) => meshes(ship).reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
const size = (ship: BuiltShip) => new THREE.Box3().setFromObject(ship.group).getSize(new THREE.Vector3());

/**
 * Half-beam of the pale armour at one station along the hull, as fractions of its length: the widest point at which
 * the plane across the hull at that station cuts a triangle edge.
 */
function halfBeam(ship: BuiltShip, station: number): number {
  const position = (ship.group.getObjectByName('hull') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
  const z = station * ship.lengthUnits;
  let widest = 0;
  for (let t = 0; t < position.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const i = t + e, j = t + (e + 1) % 3;
      const zi = position.getZ(i), zj = position.getZ(j);
      if ((zi - z) * (zj - z) > 0 || zi === zj) continue;
      const x = position.getX(i) + (position.getX(j) - position.getX(i)) * (z - zi) / (zj - zi);
      widest = Math.max(widest, Math.abs(x));
    }
  }
  return widest / ship.lengthUnits;
}

/** Where along the hull its highest point sits, as a fraction of its length (negative is aft). */
function crownStation(ship: BuiltShip): number {
  let top = -Infinity, station = 0;
  for (const mesh of meshes(ship)) {
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) if (position.getY(i) > top) { top = position.getY(i); station = position.getZ(i) / ship.lengthUnits; }
  }
  return station;
}

describe('Alliance line hulls', () => {
  it.each(Object.entries(EXPECTED))('%s keeps its length and muzzle, with its drives in pairs at the stern, in five merged meshes', (_name, expected) => {
    const ship = expected.build(), L = expected.length;
    expect(ship.lengthUnits).toBe(L);
    expect(size(ship).z).toBeGreaterThan(L * 0.985);
    expect(size(ship).z).toBeLessThanOrEqual(L + 1e-6);
    expect(ship.muzzle!.toArray().map(v => +v.toFixed(5))).toEqual(expected.muzzle);
    expect(ship.engineNodes).toHaveLength(expected.drives);
    const box = new THREE.Box3().setFromObject(ship.group).expandByScalar(L * 0.005);
    for (const node of ship.engineNodes) {
      expect(node.z / L).toBeLessThan(-0.44);
      expect(box.containsPoint(node)).toBe(true);
      // Each drive has its mirror image on the other side.
      expect(ship.engineNodes.some(other => Math.abs(other.x + node.x) < 1e-6 && Math.abs(other.y - node.y) < 1e-6 && Math.abs(other.z - node.z) < 1e-6)).toBe(true);
    }
    expect(meshes(ship).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    expect(triangles(ship)).toBeLessThanOrEqual(expected.maxTriangles);
    for (const mesh of meshes(ship)) {
      for (const name of ['position', 'normal']) expect(Array.from(mesh.geometry.getAttribute(name).array).every(Number.isFinite)).toBe(true);
    }
  });

  it('stay long, narrow and low, in the references\' proportions', () => {
    for (const { build } of Object.values(EXPECTED)) {
      const s = size(build());
      expect(s.z / s.x).toBeGreaterThan(3);
      expect(s.z / s.x).toBeLessThan(4.2);
      expect(s.z / s.y).toBeGreaterThan(5);
    }
  });

  /** The lowest and highest pale armour between two distances off the centre line, and its extent along the hull, in shares of the length. */
  const armour = (ship: BuiltShip, layer: string, from: number, to: number) => {
    const position = (ship.group.getObjectByName(layer) as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position'), L = ship.lengthUnits;
    let low = Infinity, high = -Infinity, bow = -Infinity, stern = Infinity;
    for (let i = 0; i < position.count; i++) {
      const x = Math.abs(position.getX(i)) / L;
      if (x < from || x >= to) continue;
      low = Math.min(low, position.getY(i) / L); high = Math.max(high, position.getY(i) / L);
      bow = Math.max(bow, position.getZ(i) / L); stern = Math.min(stern, position.getZ(i) / L);
    }
    return { low, high, bow, stern };
  };

  it('the cruiser is a dart: a pointed bow, side hulls widening aft and hanging low outboard, two gun rails ahead', () => {
    const ship = buildAllianceCruiser();
    expect(halfBeam(ship, 0.39)).toBeLessThan(0.05);
    expect(halfBeam(ship, 0.25)).toBeLessThan(halfBeam(ship, 0));
    expect(halfBeam(ship, 0)).toBeLessThan(halfBeam(ship, -0.3));
    expect(halfBeam(ship, -0.3)).toBeGreaterThan(0.12);
    // A chevron from ahead: the outboard armour hangs below the spine's.
    expect(armour(ship, 'hull', 0.11, 1).low).toBeLessThan(armour(ship, 'hull', 0, 0.035).low - 0.004);
    expect(armour(ship, 'hull', 0.11, 1).high).toBeLessThan(armour(ship, 'hull', 0, 0.035).high - 0.03);
    // The tail block is the highest part.
    expect(crownStation(ship)).toBeLessThan(-0.3);
    // Two rails run out to the bow either side of the muzzle, and nothing on the centre line reaches so far.
    const rails = armour(ship, 'hullDark', 0.005, 0.02), centre = armour(ship, 'hullDark', 0, 0.004);
    expect(rails.bow).toBeCloseTo(0.5, 3);
    expect(centre.bow).toBeLessThan(0.45);
    expect(ship.muzzle!.z / ship.lengthUnits).toBeLessThan(rails.bow);
  });

  it('the dreadnought is an upper hull over two keel hulls, with drives high and low', () => {
    const ship = buildAllianceDreadnought();
    // Three bodies abreast amidships: pale armour on the centre line and outboard, a dark seam between.
    expect(halfBeam(ship, 0)).toBeGreaterThan(0.12);
    const upper = armour(ship, 'hull', 0, 0.04), keels = armour(ship, 'hull', 0.062, 1);
    expect(upper.low).toBeGreaterThan(0);
    expect(keels.high).toBeLessThan(upper.low);
    expect(keels.low).toBeLessThan(-0.05);
    // The keels run further forward than the upper hull, and end in gun rails at the bow.
    expect(keels.bow).toBeGreaterThan(0.36);
    expect(armour(ship, 'hullDark', 0.055, 0.075).bow).toBeGreaterThan(0.49);
    // The deck's blade runs aft of the upper hull.
    expect(upper.stern).toBeLessThan(-0.46);
    const high = ship.engineNodes.filter(n => n.y > 0), low = ship.engineNodes.filter(n => n.y < 0);
    expect(high).toHaveLength(2);
    expect(low).toHaveLength(2);
    expect(Math.abs(low[0].x)).toBeGreaterThan(Math.abs(high[0].x) * 2);
  });

  it('the two classes are told apart by more than size', () => {
    const cruiser = buildAllianceCruiser(), dreadnought = buildAllianceDreadnought();
    const c = size(cruiser), d = size(dreadnought);
    // The dreadnought is the deeper hull for its length, and carries its bulk forward where the cruiser is a point.
    expect(d.y / d.z).toBeGreaterThan(c.y / c.z * 1.15);
    expect(halfBeam(dreadnought, 0.3)).toBeGreaterThan(halfBeam(cruiser, 0.3) * 1.3);
    expect(dreadnought.engineNodes.length).toBeGreaterThan(cruiser.engineNodes.length);
  });

  it('the Cerberus cruiser and dreadnought are the same hulls in Cerberus colours, with dark strakes and fins added', () => {
    const pairs = [[buildAllianceCruiser(), buildCerberusCruiser(), 5.6], [buildAllianceDreadnought(), buildCerberusDreadnought(), 9]] as const;
    for (const [alliance, cerberus, length] of pairs) {
      expect(cerberus.lengthUnits).toBe(length);
      expect(size(cerberus).z).toBeGreaterThan(length * 0.985);
      expect(cerberus.engineNodes).toHaveLength(alliance.engineNodes.length);
      expect(cerberus.muzzle!.z / length).toBeCloseTo(alliance.muzzle!.z / alliance.lengthUnits, 5);
      expect(meshes(cerberus).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
      const dark = (ship: BuiltShip) => (ship.group.getObjectByName('hullDark') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position').count;
      expect(dark(cerberus)).toBeGreaterThan(dark(alliance) * 1.2);
      // The strakes stand outboard of the Alliance hull's beam.
      expect(size(cerberus).x / length).toBeGreaterThan(size(alliance).x / alliance.lengthUnits);
      const hue = (ship: BuiltShip) => ((ship.group.getObjectByName('accent') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHSL({ h: 0, s: 0, l: 0 }).h;
      expect(hue(alliance)).toBeGreaterThan(0.5);
      expect(hue(cerberus)).toBeLessThan(0.15);
    }
  });

  it('the frigate is a swept-wing dart: same length, muzzle and four engine nodes, low chisel bow', () => {
    const ship = buildAllianceFrigate();
    expect(ship.lengthUnits).toBe(1.7);
    expect(ship.muzzle!.toArray().map(v => +v.toFixed(5))).toEqual([0, -0.02, 0.85]);
    expect(ship.engineNodes.map(p => p.toArray().map(v => +v.toFixed(5)))).toEqual([[0.78, -0.06, -0.8], [-0.78, -0.06, -0.8], [0.09, 0, -0.85], [-0.09, 0, -0.85]]);
    expect(meshes(ship).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    expect(triangles(ship)).toBeLessThanOrEqual(900);
    // The hull now reaches its own muzzle; the old one stopped a tenth of a length short of it.
    const box = new THREE.Box3().setFromObject(ship.group);
    expect(box.max.z).toBeCloseTo(0.85, 5);
    expect(box.min.z).toBeGreaterThan(-0.87);
    // Wings sweep back: full span aft, fuselage only forward, drawn to a point.
    expect(halfBeam(ship, -0.3)).toBeGreaterThan(0.45);
    expect(halfBeam(ship, 0)).toBeLessThan(0.26);
    expect(halfBeam(ship, 0.2)).toBeLessThan(0.08);
    expect(halfBeam(ship, 0.4)).toBeLessThan(halfBeam(ship, 0.2) * 0.6);
    // The pale armour's upper face falls toward the bow.
    const top = (station: number): number => {
      const position = (ship.group.getObjectByName('hull') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
      let highest = -Infinity;
      for (let i = 0; i < position.count; i++) if (Math.abs(position.getZ(i) / ship.lengthUnits - station) < 0.02) highest = Math.max(highest, position.getY(i));
      return highest / ship.lengthUnits;
    };
    expect(top(0.5)).toBeLessThan(0.01);
    expect(top(-0.3)).toBeGreaterThan(0.05);
  });

  it('the carrier is a twin-prong flight deck with an island, in the armour of the line hulls', () => {
    const ship = buildAllianceCarrier();
    expect(ship.lengthUnits).toBe(9);
    // Prong tips to exhaust is the stated length; the old model was 9.82 units long for a stated 9.
    const box = new THREE.Box3().setFromObject(ship.group);
    expect(box.max.z).toBeCloseTo(4.5, 5);
    expect(box.min.z).toBeGreaterThan(-4.5);
    expect(box.min.z).toBeLessThan(-4.45);
    expect(ship.engineNodes.map(p => p.toArray().map(v => +v.toFixed(5)))).toEqual([[0.603, 0.18, -4.5], [-0.603, 0.18, -4.5], [0, -0.27, -4.5]]);
    expect(meshes(ship).map(m => m.name).sort()).toEqual(['accent', 'engine', 'hull', 'hullDark', 'windows']);
    // Measured 1,976 (the box model was 432). A fleet carries one to four carriers.
    expect(triangles(ship)).toBeLessThanOrEqual(2100);
    const s = size(ship);
    expect(s.z / s.x).toBeGreaterThan(3);
    expect(s.z / s.y).toBeGreaterThan(5);
    // Full beam past amidships, and the prongs still carry most of it well forward.
    expect(halfBeam(ship, -0.2)).toBeCloseTo(0.15, 3);
    expect(halfBeam(ship, 0.35)).toBeGreaterThan(0.12);
    // The line's chevron section: the flight deck hangs lower at its edge than beside the drives, and the island
    // stands upright on it.
    const deck = (from: number, to: number): number => {
      const p = (ship.group.getObjectByName('hull') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
      let top = -Infinity;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 9, z = p.getZ(i) / 9; if (x <= -from && x > -to && z > -0.2 && z < 0.25) top = Math.max(top, p.getY(i) / 9); }
      return top;
    };
    expect(deck(0.118, 0.13)).toBeLessThan(deck(0, 0.07) - 0.008);
    // The launch channel: forward of the recovery deck no pale armour comes within 5 % of the length of the centre line.
    const hull = (ship.group.getObjectByName('hull') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
    let innermost = Infinity;
    for (let i = 0; i < hull.count; i++) if (hull.getZ(i) > 0.23 * 9) innermost = Math.min(innermost, Math.abs(hull.getX(i)));
    expect(innermost / 9).toBeGreaterThan(0.05);
    // The highest point is the island's mast: aft of amidships and on the starboard deck edge.
    let top = -Infinity, topX = 0, topZ = 0;
    for (const mesh of meshes(ship)) {
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) if (position.getY(i) > top) { top = position.getY(i); topX = position.getX(i); topZ = position.getZ(i); }
    }
    expect(topX / 9).toBeGreaterThan(0.1);
    expect(topZ / 9).toBeLessThan(-0.15);
    // Hangars are openings with a strip of light in them, not lit slabs: the old model's two slabs were 0.3 units
    // tall and 2.4 long (30 m by 240 m). No lit element is now taller than 4.5 m.
    const lit = (ship.group.getObjectByName('windows') as THREE.Mesh<THREE.BufferGeometry>).geometry.getAttribute('position');
    let tallest = 0;
    for (let t = 0; t < lit.count; t += 36) {
      let low = Infinity, high = -Infinity;
      for (let i = t; i < t + 36; i++) { low = Math.min(low, lit.getY(i)); high = Math.max(high, lit.getY(i)); }
      tallest = Math.max(tallest, high - low);
    }
    expect(tallest).toBeLessThan(0.045);
  });

  it('lit ports are many and small, and belong to the detail tier that distant ships drop', () => {
    for (const { build, length } of Object.values(EXPECTED)) {
      const windows = build().group.getObjectByName('windows') as THREE.Mesh<THREE.BufferGeometry>;
      // Twelve triangles a port.
      expect(windows.geometry.getAttribute('position').count / 36).toBeGreaterThan(50);
      const box = new THREE.Box3().setFromBufferAttribute(windows.geometry.getAttribute('position') as THREE.BufferAttribute);
      expect(box.getSize(new THREE.Vector3()).z).toBeGreaterThan(length * 0.5);
    }
  });

  it('Alliance armour is matt paint over darker machinery', () => {
    const { hull, hullDark } = PALETTES.alliance;
    expect(hull.metalness).toBeLessThanOrEqual(0.25);
    expect(hull.roughness).toBeGreaterThanOrEqual(0.7);
    const pale = hull.color.getHSL({ h: 0, s: 0, l: 0 }).l, dark = hullDark.color.getHSL({ h: 0, s: 0, l: 0 }).l;
    expect(pale).toBeGreaterThan(3 * dark);
  });

  it('the heavy gunship hull of the Omaha family is untouched', () => {
    const omaha = buildAllianceOmaha();
    expect(triangles(omaha)).toBe(1952);
    expect(omaha.engineNodes).toHaveLength(6);
    expect(size(omaha).z).toBeCloseTo(17.802, 3);
  });
});
