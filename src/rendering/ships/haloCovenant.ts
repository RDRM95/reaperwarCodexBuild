import * as THREE from 'three';
import { at, merge, rot, taperedTube, zCylinder } from '../geometry';
import { finPanel, mirrorX, spindle, wingPanel } from './fighterKit';
import { loft, loftSurface, loftWidth, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * Models for the classes in data/haloCovenant.ts.
 *
 * Every hull here is an original shape drawn for this simulator: procedural geometry written in this file, with
 * no extracted mesh or texture, and not modelled from any picture. None is a likeness of a ship of the Halo
 * setting, and the owner's reference atlas was not used for them: these are new designs with their own names
 * (data/haloCovenant.ts), their own outlines and their own colours, which is why no catalogue entry or picture
 * is cited. Each is a reconstruction of nothing; it is simply what this fleet's ship of that size looks like here.
 *
 * One family, seven outlines. What the hulls share: smooth shells without plating (the registry lays none on this
 * faction), sea-green over a dark core, ribs and crests in pale brass, warm lights, weapons drawn as what they
 * are. What tells them apart at a distance:
 *   - the heavy corvette is a pod with two prongs, like a tuning fork;
 *   - the heavy destroyer is a slender hull under one tall swept sail;
 *   - the light cruiser is a horseshoe, broader than half its length, open at the bow;
 *   - the heavy cruiser is three hulls abreast, joined by arches;
 *   - the light carrier is a gateway: a spine under a broad arched roof that stands on two walls;
 *   - the supercarrier is a great leaf with two tails, a keel blade below forward and a sail above aft;
 *   - the fighter is a dart on drooping wings.
 *
 * Everything is laid out in shares of the hull's length, +z the bow, and `finish` scales the whole to the class's
 * length. Every weapon the class has is drawn where its hardpoint is: each feature records itself (`MOUNTS`), and
 * tests/halo-covenant.test.ts holds the class's hardpoints to that record.
 */

type Layer = 'hull' | 'hullDark' | 'accent' | 'engine' | 'windows';
type Parts = Record<Layer, THREE.BufferGeometry[]>;
type Palette = Record<Layer, THREE.MeshStandardMaterial>;

const metal = (color: number, roughness: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, metalness: 0.65, roughness });
const light = (color: number, strength: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength, metalness: 0.15, roughness: 0.4 });
/**
 * This fleet's own colours: a sea-green shell, a near-black core, pale brass for ribs, crests and turret domes,
 * warm lights. The drives and the weapons' lenses are a pale violet, to sit with the faction's drive plume
 * (data/crossover.ts gives the plume its colour, and it is not this file's to change).
 */
const PALETTE: Palette = {
  hull: metal(0x3d7a70, 0.3), hullDark: metal(0x10262a, 0.36), accent: metal(0xc4a76a, 0.28),
  engine: light(0xd9c8ff, 3), windows: light(0xffe0a2, 1.6),
};
const GLOW = 0xbfa8ff;

/** A weapon drawn on a hull: which, where (model shares on the way in, metres once finished), which way and how many. */
export interface Mount { weaponId: string; at: [number, number, number]; facing: number; count: number }
interface Kit { p: Parts; mounts: Mount[] }
const kit = (): Kit => ({ p: { hull: [], hullDark: [], accent: [], engine: [], windows: [] }, mounts: [] });

/**
 * Where each built class has its weapons, in metres from the middle of the hull as drawn (x to starboard, y up,
 * z toward the bow): filled when the class's model is first built. The class's hardpoints are these.
 */
export const COVENANT_EXPANSION_MOUNTS: Record<string, Mount[]> = {};

const curve = (points: readonly (readonly [number, number, number])[]): THREE.CatmullRomCurve3 => new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(q[0], q[1], q[2])));
/** A rounded lobe: half-sizes, centre, and a turn about the vertical. */
const lobe = (rx: number, ry: number, rz: number, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry => at(rot(new THREE.SphereGeometry(1, 16, 10).scale(rx, ry, rz), 0, yaw, 0), x, y, z);
/** The same in few faces: a light, a lens, a dome too small for more to show. */
const bead = (rx: number, ry: number, rz: number, x: number, y: number, z: number, around = 8, up = 5): THREE.BufferGeometry => at(new THREE.SphereGeometry(1, around, up).scale(rx, ry, rz), x, y, z);

/**
 * The model at its class's length, about the middle of what was drawn; the drive markers, the muzzle and the
 * record of its weapons go through the same scaling, so none of them can come adrift of the hull.
 */
function finish(classId: string, k: Kit, length: number, engines: THREE.Vector3[], muzzle: THREE.Vector3, glowScales?: number[]): BuiltShip {
  const group = new THREE.Group();
  for (const name of Object.keys(k.p) as Layer[]) {
    if (!k.p[name].length) continue;
    const mesh = new THREE.Mesh(merge(k.p[name]), PALETTE[name]);
    mesh.name = name;
    group.add(mesh);
  }
  const box = new THREE.Box3().setFromObject(group), centre = box.getCenter(new THREE.Vector3());
  const factor = length / box.getSize(new THREE.Vector3()).z;
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) { mesh.geometry.translate(-centre.x, -centre.y, -centre.z).scale(factor, factor, factor); mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere(); }
  });
  const place = (point: THREE.Vector3): THREE.Vector3 => point.sub(centre).multiplyScalar(factor);
  // A render unit is a hundred metres; hardpoints are in whole metres.
  COVENANT_EXPANSION_MOUNTS[classId] = k.mounts.map((m) => {
    const q = place(new THREE.Vector3(...m.at)).multiplyScalar(100);
    return { ...m, at: [Math.round(q.x), Math.round(q.y), Math.round(q.z)] };
  });
  return { group, engineNodes: engines.map(place), muzzle: place(muzzle), lengthUnits: length, glowColor: GLOW, glowScales };
}

// ------------------------------------------------------------------------------------------- weapons, as drawn

/**
 * A plasma cannon turret: a brass dome on a dark ring, two barrels trained `yaw` from the bow (toward starboard
 * when positive) and a lit breech between them. `up` is -1 for a turret under the hull.
 */
function turret(k: Kit, x: number, y: number, z: number, r: number, yaw: number, count = 1, up = 1): void {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  k.p.hullDark.push(bead(r * 1.35, r * 0.3, r * 1.35, x, y, z, 12, 4));
  k.p.accent.push(bead(r, r * 0.7, r, x, y + up * r * 0.25, z, 12, 6));
  for (const off of [-0.34, 0.34]) {
    const bx = x + c * off * r, bz = z - s * off * r;
    k.p.hullDark.push(at(rot(zCylinder(r * 0.13, r * 0.17, r * 1.7, 6), 0, yaw, 0), bx + s * r * 1.1, y + up * r * 0.4, bz + c * r * 1.1));
  }
  k.p.engine.push(bead(r * 0.3, r * 0.22, r * 0.3, x + s * r * 0.8, y + up * r * 0.5, z + c * r * 0.8, 6, 4));
  k.mounts.push({ weaponId: 'covenant_plasma_cannon', at: [x, y, z], facing: Math.round(yaw * 180 / Math.PI), count });
}

/**
 * A projector's emitter, looking forward: a dark socket with a brass collar and `count` lit lenses side by side.
 * The lenses stand a little proud of the socket so that they are seen from ahead and from the side.
 */
function emitter(k: Kit, weaponId: string, x: number, y: number, z: number, r: number, count = 1): void {
  k.p.hullDark.push(at(zCylinder(r * 1.25 * Math.max(1, count * 0.75), r * 1.4 * Math.max(1, count * 0.75), r * 1.2, 14).scale(1, count > 1 ? 0.62 : 1, 1), x, y, z - r * 0.5));
  k.p.accent.push(at(new THREE.TorusGeometry(r * 1.3 * Math.max(1, count * 0.75), r * 0.22, 6, 16).scale(1, count > 1 ? 0.62 : 1, 1), x, y, z + r * 0.1));
  for (let i = 0; i < count; i++) k.p.engine.push(bead(r * 0.7, r * 0.7, r * 0.5, x + (i - (count - 1) / 2) * r * 1.7, y, z + r * 0.15, 10, 6));
  k.mounts.push({ weaponId, at: [x, y, z], facing: 0, count });
}

/**
 * A plasma torpedo bank in a flank: a dark oval recess along the hull holding `count` lit ports in a row, under a
 * brass lip. `side` is +1 to starboard.
 */
function bank(k: Kit, x: number, y: number, z: number, r: number, count: number, side: number): void {
  const long = r * (1.2 + count * 0.9);
  k.p.hullDark.push(bead(r * 0.5, r * 1.15, long, x, y, z, 10, 6));
  k.p.accent.push(bead(r * 0.56, r * 0.3, long * 1.08, x - side * r * 0.1, y + r * 1.15, z, 10, 4));
  for (let i = 0; i < count; i++) k.p.engine.push(bead(r * 0.45, r * 0.6, r * 0.6, x + side * r * 0.32, y, z + (i - (count - 1) / 2) * r * 1.9, 8, 5));
  k.mounts.push({ weaponId: 'covenant_plasma_torpedo', at: [x, y, z], facing: side * 90, count });
}

/** A cluster of pulse lasers: a dark boss ringed by `count` small warm lenses. `up` is -1 under the hull. */
function cluster(k: Kit, x: number, y: number, z: number, r: number, count: number, up = 1): void {
  k.p.hullDark.push(bead(r, r * 0.45, r, x, y + up * r * 0.1, z, 10, 5));
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) / count * Math.PI * 2;
    k.p.windows.push(bead(r * 0.24, r * 0.24, r * 0.24, x + Math.sin(a) * r * 0.62, y + up * r * 0.42, z + Math.cos(a) * r * 0.62, 6, 4));
  }
  k.mounts.push({ weaponId: 'covenant_pulse_laser', at: [x, y, z], facing: 0, count });
}

// ----------------------------------------------------------------------------------------------- shared detail

/** A brass strip laid on a round loft's back from one plan point to another, following its surface. */
function rib(on: readonly LoftStation[], power: number, from: readonly [number, number], to: readonly [number, number], radius: number, lift = 0.001, under = false): THREE.BufferGeometry {
  const points: [number, number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const x = from[0] + (to[0] - from[0]) * i / 6, z = from[1] + (to[1] - from[1]) * i / 6;
    points.push([x, loftSurface(on, x, z, power, under) + (under ? -lift : lift), z]);
  }
  return taperedTube(curve(points), (t) => radius * (1 - 0.55 * t), 12, 5);
}

/** Warm lights in a row on a loft's flank, a little below (or above) its widest line. */
function flankLights(k: Kit, on: readonly LoftStation[], from: number, to: number, count: number, size: number, y = 0, side: readonly number[] = [-1, 1]): void {
  for (let i = 0; i < count; i++) {
    const z = from + (to - from) * (i + 0.5) / count, o = stationAt(on, z);
    for (const s of side) k.p.windows.push(bead(size * 0.5, size * 0.6, size, o.x + s * (o.w - size * 0.2), o.y + y, z, 6, 4));
  }
}

/** A loft's centre line and half-width at a station between those given. */
function stationAt(on: readonly LoftStation[], z: number): { x: number; y: number; w: number } {
  const o = [...on].sort((a, b) => a.z - b.z);
  let i = 0;
  while (i < o.length - 2 && z > o[i + 1].z) i++;
  const a = o[i], b = o[i + 1], t = Math.min(1, Math.max(0, (z - a.z) / Math.max(1e-6, b.z - a.z)));
  return { x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * t, y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t, w: a.w + (b.w - a.w) * t };
}

/** Drives as this fleet has them: lit ovals set in a dark surround at the stern. Returns the glow markers. */
function drives(k: Kit, slots: readonly (readonly [number, number, number, number, number])[]): { nodes: THREE.Vector3[]; scales: number[] } {
  const nodes: THREE.Vector3[] = [], scales: number[] = [], largest = Math.max(...slots.map((s) => Math.max(s[3], s[4])));
  for (const [x, y, z, rx, ry] of slots) {
    k.p.hullDark.push(bead(rx * 1.3, ry * 1.3, rx * 0.9, x, y, z + rx * 0.5, 10, 6));
    k.p.engine.push(bead(rx, ry, rx * 0.45, x, y, z, 10, 6));
    nodes.push(new THREE.Vector3(x, y, z - rx * 0.3));
    scales.push(0.45 + 0.55 * Math.max(rx, ry) / largest);
  }
  return { nodes, scales };
}

/**
 * A strut or an arch: a lens-shaped section swept along a curve, its long axis (the chord) lying fore and aft and
 * its short axis across the curve, so that a pylon reads as a blade and not as a pipe. Closed at both ends, faces
 * outward. `chord` and `thick` are whole widths at the share `t` of the way along.
 */
function blade(points: readonly (readonly [number, number, number])[], chord: (t: number) => number, thick: (t: number) => number, segments = 16, around = 10): THREE.BufferGeometry {
  const line = curve(points), positions: number[] = [], indices: number[] = [];
  const fore = new THREE.Vector3(), across = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, at_ = line.getPointAt(t), along = line.getTangentAt(t);
    fore.set(0, 0, 1).addScaledVector(along, -along.z).normalize();
    across.crossVectors(along, fore).normalize();
    for (let j = 0; j < around; j++) {
      const a = j / around * Math.PI * 2, c = Math.cos(a) * chord(t) / 2, s = Math.sin(a) * thick(t) / 2;
      positions.push(at_.x + fore.x * c + across.x * s, at_.y + fore.y * c + across.y * s, at_.z + fore.z * c + across.z * s);
    }
  }
  for (let i = 0; i < segments; i++) for (let j = 0; j < around; j++) {
    const a = i * around + j, b = i * around + (j + 1) % around, c = (i + 1) * around + j, d = (i + 1) * around + (j + 1) % around;
    indices.push(a, b, c, b, d, c);
  }
  for (const [ring, forward] of [[0, false], [segments, true]] as const) {
    const centre = positions.length / 3, q = line.getPointAt(ring / segments);
    positions.push(q.x, q.y, q.z);
    for (let j = 0; j < around; j++) {
      const a = ring * around + j, b = ring * around + (j + 1) % around;
      if (forward) indices.push(centre, a, b); else indices.push(centre, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------------------------------------------ hulls

/**
 * Thurifer-class heavy corvette. A short pod of a hull aft; from its shoulders two prongs run forward, a little
 * apart and turning in at their tips, so that the ship is a tuning fork in plan. The light projector looks out
 * from the pod's nose down the channel between the prongs. A turret on each prong, pulse lasers under the pod.
 */
export function buildCovenantThurifer(): BuiltShip {
  const k = kit(), p = k.p;
  const pod: LoftStation[] = [
    { z: -0.5, w: 0.03, top: 0.02, bottom: 0.018 }, { z: -0.46, w: 0.062, top: 0.036, bottom: 0.032 }, { z: -0.36, w: 0.09, top: 0.05, bottom: 0.042 },
    { z: -0.2, w: 0.1, top: 0.056, bottom: 0.046 }, { z: -0.04, w: 0.09, top: 0.05, bottom: 0.04 }, { z: 0.08, w: 0.062, top: 0.036, bottom: 0.03 },
    { z: 0.15, w: 0.034, top: 0.024, bottom: 0.022 }, { z: 0.17, w: 0.02, top: 0.018, bottom: 0.018 },
  ];
  p.hull.push(loft(pod, { sides: 22, power: 2.3 }));
  // A brass crest down the pod's back, and a dark belly.
  p.accent.push(loft([
    { z: -0.44, w: 0, top: 0, y: 0.03 }, { z: -0.32, w: 0.024, top: 0.02, bottom: 0.006, y: 0.046 }, { z: -0.12, w: 0.028, top: 0.02, bottom: 0.006, y: 0.05 },
    { z: 0.04, w: 0.016, top: 0.014, bottom: 0.006, y: 0.036 }, { z: 0.13, w: 0, top: 0, y: 0.022 },
  ], { sides: 12 }));
  p.hullDark.push(lobe(0.06, 0.016, 0.15, 0, -0.036, -0.2));
  p.windows.push(bead(0.008, 0.004, 0.024, 0, 0.071, -0.2));
  for (const side of [-1, 1] as const) {
    const prong: LoftStation[] = [
      { z: -0.24, w: 0.016, top: 0.016, x: side * 0.082 }, { z: -0.08, w: 0.034, top: 0.03, bottom: 0.026, x: side * 0.108 }, { z: 0.1, w: 0.036, top: 0.03, bottom: 0.026, x: side * 0.124 },
      { z: 0.28, w: 0.028, top: 0.024, bottom: 0.022, x: side * 0.122 }, { z: 0.41, w: 0.017, top: 0.015, x: side * 0.104 }, { z: 0.48, w: 0.007, top: 0.007, x: side * 0.086 }, { z: 0.5, w: 0, top: 0, x: side * 0.08 },
    ];
    p.hull.push(loft(prong, { sides: 16, power: 2.2 }));
    // A brass blade along the top of each prong, and lights down its inner face.
    const ridge: [number, number, number][] = [];
    for (const z of [-0.12, 0.0, 0.14, 0.28, 0.4, 0.47]) { const o = stationAt(prong, z); ridge.push([o.x, loftSurface(prong, o.x, z, 2.2) + 0.002, z]); }
    p.accent.push(taperedTube(curve(ridge), (t) => 0.007 * (1 - 0.6 * t), 14, 5));
    flankLights(k, prong, -0.04, 0.34, 5, 0.008, -0.004, [-side]);
    turret(k, side * 0.136, loftSurface(prong, side * 0.136, 0.2, 2.2) + 0.002, 0.2, 0.017, side * 1.22);
    // Lights along the pod.
    for (const z of [-0.4, -0.33, -0.26]) p.windows.push(bead(0.004, 0.005, 0.01, side * (loftWidth(pod, z) - 0.002), 0.004, z, 6, 4));
  }
  emitter(k, 'covenant_light_lance', 0, 0, 0.176, 0.016);
  cluster(k, 0, -0.058, -0.06, 0.02, 2, -1);
  const { nodes, scales } = drives(k, [[0, 0.002, -0.502, 0.024, 0.014], [0.05, 0.002, -0.47, 0.016, 0.01], [-0.05, 0.002, -0.47, 0.016, 0.01]]);
  return finish('covenant_thurifer', k, 6.4, nodes, new THREE.Vector3(0, 0, 0.19), scales);
}

/**
 * Lector-class heavy destroyer. A slender hull, pointed at the bow, under one tall sail swept back over the
 * stern; a shorter blade hangs under the forward keel and carries the light projector in a pod at its foot. A
 * sponson on each flank holds a torpedo bay; a turret on each shoulder forward.
 */
export function buildCovenantLector(): BuiltShip {
  const k = kit(), p = k.p;
  const body: LoftStation[] = [
    { z: 0.5, w: 0, top: 0, y: -0.004 }, { z: 0.465, w: 0.014, top: 0.012, bottom: 0.012, y: -0.004 }, { z: 0.36, w: 0.03, top: 0.024, bottom: 0.024, y: -0.002 },
    { z: 0.2, w: 0.046, top: 0.034, bottom: 0.034 }, { z: 0, w: 0.056, top: 0.04, bottom: 0.04 }, { z: -0.2, w: 0.058, top: 0.042, bottom: 0.04 },
    { z: -0.36, w: 0.05, top: 0.038, bottom: 0.034 }, { z: -0.46, w: 0.036, top: 0.028, bottom: 0.026 }, { z: -0.498, w: 0.022, top: 0.018, bottom: 0.018 },
  ];
  p.hull.push(loft(body, { sides: 22, power: 2.2 }));
  // The sail: a thin blade whose leading edge climbs aft and whose foot is cut away over the stern.
  const sail: LoftStation[] = [
    { z: 0.14, w: 0.002, top: 0.004, bottom: 0.004, y: 0.034 }, { z: 0.04, w: 0.007, top: 0.03, bottom: 0.03, y: 0.06 }, { z: -0.08, w: 0.008, top: 0.05, bottom: 0.05, y: 0.085 },
    { z: -0.2, w: 0.008, top: 0.055, bottom: 0.06, y: 0.095 }, { z: -0.28, w: 0.007, top: 0.04, bottom: 0.03, y: 0.125 }, { z: -0.35, w: 0.002, top: 0.008, bottom: 0.008, y: 0.15 },
  ];
  p.hull.push(loft(sail, { sides: 12 }));
  p.accent.push(taperedTube(curve(sail.map((s) => [0, (s.y ?? 0) + s.top, s.z] as const)), () => 0.0046, 16, 6));
  for (const [z, y] of [[-0.02, 0.07], [-0.1, 0.09], [-0.18, 0.1], [-0.25, 0.115]] as const) for (const side of [-1, 1]) p.windows.push(bead(0.002, 0.004, 0.008, side * 0.0075, y, z, 6, 4));
  // The keel blade and the projector's pod at its foot.
  const keel: LoftStation[] = [
    { z: 0.34, w: 0.002, top: 0.004, bottom: 0.004, y: -0.024 }, { z: 0.26, w: 0.009, top: 0.02, bottom: 0.03, y: -0.04 }, { z: 0.16, w: 0.012, top: 0.03, bottom: 0.034, y: -0.056 },
    { z: 0.06, w: 0.01, top: 0.03, bottom: 0.03, y: -0.056 }, { z: -0.06, w: 0.003, top: 0.01, bottom: 0.01, y: -0.044 },
  ];
  p.hull.push(loft(keel, { sides: 12 }));
  p.accent.push(taperedTube(curve(keel.slice(0, 3).map((s) => [0, (s.y ?? 0) - (s.bottom ?? s.top), s.z] as const)), () => 0.004, 10, 5));
  p.hull.push(loft([
    { z: 0.07, w: 0.006, top: 0.006, y: -0.09 }, { z: 0.11, w: 0.015, top: 0.014, y: -0.09 }, { z: 0.19, w: 0.016, top: 0.015, y: -0.09 }, { z: 0.215, w: 0.012, top: 0.012, y: -0.09 },
  ], { sides: 12 }));
  emitter(k, 'covenant_light_lance', 0, -0.09, 0.218, 0.0095);
  // A brass band round the hull ahead of the sail, and a dark saddle under the sail's foot.
  p.accent.push(at(new THREE.TorusGeometry(1, 0.09, 6, 24).scale(0.05, 0.038, 0.05).rotateY(0), 0, 0, 0.16).rotateX(0));
  p.hullDark.push(lobe(0.026, 0.01, 0.16, 0, 0.036, -0.1));
  for (const side of [-1, 1] as const) {
    // The torpedo sponson and its bay.
    p.hull.push(lobe(0.026, 0.022, 0.085, side * 0.058, -0.006, -0.1));
    bank(k, side * 0.0815, -0.006, -0.1, 0.012, 1, side);
    { const z = 0.25, x = side * loftWidth(body, z) * 0.62; turret(k, x, loftSurface(body, x, z, 2.2) + 0.001, z, 0.0135, side * 1.22); }
    flankLights(k, body, 0.06, 0.34, 5, 0.006, 0.006, [side]);
    flankLights(k, body, -0.44, -0.24, 4, 0.006, 0.006, [side]);
  }
  cluster(k, 0, loftSurface(body, 0, 0.36, 2.2), 0.36, 0.012, 2);
  cluster(k, 0, loftSurface(body, 0, -0.26, 2.2, true), -0.26, 0.012, 1, -1);
  const { nodes, scales } = drives(k, [[0, 0, -0.5, 0.014, 0.024], [0.034, 0, -0.468, 0.009, 0.016], [-0.034, 0, -0.468, 0.009, 0.016]]);
  return finish('covenant_lector', k, 12.4, nodes, new THREE.Vector3(0, -0.09, 0.225), scales);
}

/**
 * Cantor-class light cruiser. A horseshoe: a low broad body aft, and from its shoulders two horns that reach
 * forward and turn in toward each other, leaving an open bay between them. The projector sits at the back of the
 * bay in a brass collar. Two turrets along each horn; a brass dome on the body's back.
 */
export function buildCovenantCantor(): BuiltShip {
  const k = kit(), p = k.p;
  const body: LoftStation[] = [
    { z: -0.5, w: 0.07, top: 0.014, bottom: 0.014 }, { z: -0.465, w: 0.14, top: 0.03, bottom: 0.028 }, { z: -0.37, w: 0.2, top: 0.046, bottom: 0.04 },
    { z: -0.24, w: 0.226, top: 0.052, bottom: 0.044 }, { z: -0.1, w: 0.2, top: 0.046, bottom: 0.04 }, { z: -0.01, w: 0.13, top: 0.034, bottom: 0.03 },
    { z: 0.035, w: 0.05, top: 0.024, bottom: 0.022 },
  ];
  p.hull.push(loft(body, { sides: 28, power: 2.2 }));
  // The dome on the body's back, in its dark trench, with a light at its crown.
  p.hullDark.push(lobe(0.105, 0.02, 0.12, 0, 0.04, -0.26));
  p.accent.push(lobe(0.08, 0.03, 0.092, 0, 0.046, -0.26));
  p.windows.push(bead(0.012, 0.005, 0.014, 0, 0.075, -0.26));
  for (const side of [-1, 1] as const) {
    const horn: LoftStation[] = [
      { z: -0.34, w: 0.04, top: 0.024, x: side * 0.16 }, { z: -0.14, w: 0.07, top: 0.04, bottom: 0.034, x: side * 0.2 }, { z: 0.06, w: 0.068, top: 0.038, bottom: 0.032, x: side * 0.226 },
      { z: 0.24, w: 0.052, top: 0.03, bottom: 0.026, x: side * 0.224 }, { z: 0.38, w: 0.034, top: 0.021, bottom: 0.019, x: side * 0.196 }, { z: 0.465, w: 0.017, top: 0.011, x: side * 0.162 }, { z: 0.5, w: 0, top: 0, x: side * 0.144 },
    ];
    p.hull.push(loft(horn, { sides: 20, power: 2.2 }));
    // Ribs across the body out to the horn, and a brass edge along the horn's inner rim.
    for (const [x0, z0, x1, z1] of [[0.07, -0.16, 0.2, -0.06], [0.1, -0.26, 0.215, -0.24], [0.07, -0.36, 0.18, -0.4]] as const) p.accent.push(rib(body, 2.2, [side * x0, z0], [side * x1, z1], 0.007, 0.002));
    const rim: [number, number, number][] = [];
    for (const z of [0.0, 0.12, 0.24, 0.36, 0.45, 0.49]) { const o = stationAt(horn, z); rim.push([o.x - side * o.w * 0.86, 0.006, z]); }
    p.accent.push(taperedTube(curve(rim), (t) => 0.0075 * (1 - 0.5 * t), 16, 5));
    for (const z of [0.0, 0.27]) { const o = stationAt(horn, z), x = o.x + side * o.w * 0.3; turret(k, x, loftSurface(horn, x, z, 2.2) + 0.001, z, 0.0145, side * 1.22); }
    flankLights(k, horn, -0.02, 0.4, 7, 0.0075, -0.004, [side]);
    // The dark underside of each horn.
    p.hullDark.push(lobe(0.036, 0.012, 0.16, side * 0.214, -0.026, 0.08));
  }
  // The projector at the back of the bay.
  p.hull.push(lobe(0.05, 0.03, 0.04, 0, 0, 0.012));
  emitter(k, 'covenant_plasma_lance', 0, 0, 0.056, 0.024);
  cluster(k, 0, loftSurface(body, 0, -0.2, 2.2, true), -0.2, 0.02, 2, -1);
  cluster(k, 0, loftSurface(body, 0, -0.43, 2.2), -0.43, 0.014, 1);
  const { nodes, scales } = drives(k, [[0.03, 0, -0.502, 0.02, 0.01], [-0.03, 0, -0.502, 0.02, 0.01], [0.09, 0, -0.482, 0.017, 0.009], [-0.09, 0, -0.482, 0.017, 0.009]]);
  return finish('covenant_cantor', k, 10.6, nodes, new THREE.Vector3(0, 0, 0.075), scales);
}

/**
 * Exarch-class heavy cruiser. Three hulls abreast. The centre hull is long and humped, pointed at the bow; an
 * outrigger lies either side of it and a little lower, shorter and blunt-bowed, joined to it by two arched
 * pylons. Each outrigger's bow is a projector; its outer flank holds the torpedo bays. Turrets on all three backs.
 */
export function buildCovenantExarch(): BuiltShip {
  const k = kit(), p = k.p;
  const centre: LoftStation[] = [
    { z: 0.5, w: 0, top: 0 }, { z: 0.47, w: 0.013, top: 0.012, bottom: 0.01 }, { z: 0.38, w: 0.034, top: 0.03, bottom: 0.024 }, { z: 0.22, w: 0.052, top: 0.048, bottom: 0.034 },
    { z: 0.02, w: 0.064, top: 0.058, bottom: 0.04 }, { z: -0.2, w: 0.068, top: 0.06, bottom: 0.044 }, { z: -0.38, w: 0.058, top: 0.05, bottom: 0.038 },
    { z: -0.47, w: 0.042, top: 0.036, bottom: 0.03 }, { z: -0.498, w: 0.03, top: 0.026, bottom: 0.022 },
  ];
  p.hull.push(loft(centre, { sides: 24, power: 2.3 }));
  // A brass crest along the back, rising to a low sail over the stern.
  p.accent.push(loft([
    { z: 0.36, w: 0, top: 0, y: 0.024 }, { z: 0.2, w: 0.012, top: 0.012, bottom: 0.008, y: 0.04 }, { z: -0.05, w: 0.014, top: 0.014, bottom: 0.008, y: 0.048 },
    { z: -0.22, w: 0.012, top: 0.03, bottom: 0.008, y: 0.05 }, { z: -0.36, w: 0.009, top: 0.05, bottom: 0.008, y: 0.046 }, { z: -0.44, w: 0.004, top: 0.03, bottom: 0.004, y: 0.06 }, { z: -0.47, w: 0, top: 0, y: 0.08 },
  ], { sides: 12 }));
  p.hullDark.push(lobe(0.04, 0.012, 0.2, 0, -0.03, -0.06));
  for (const side of [-1, 1] as const) {
    const out: LoftStation[] = [
      { z: 0.33, w: 0.017, top: 0.017, x: side * 0.152, y: -0.014 }, { z: 0.3, w: 0.023, top: 0.022, x: side * 0.154, y: -0.014 }, { z: 0.18, w: 0.03, top: 0.027, x: side * 0.162, y: -0.014 },
      { z: 0, w: 0.034, top: 0.03, x: side * 0.166, y: -0.014 }, { z: -0.2, w: 0.032, top: 0.028, x: side * 0.166, y: -0.014 }, { z: -0.33, w: 0.024, top: 0.021, x: side * 0.162, y: -0.014 },
      { z: -0.39, w: 0.014, top: 0.013, x: side * 0.158, y: -0.014 },
    ];
    p.hull.push(loft(out, { sides: 18, power: 2.2 }));
    emitter(k, 'covenant_cruiser_lance', side * 0.152, -0.014, 0.332, 0.0125);
    // The arches: each springs from the centre hull's shoulder, rises, and comes down on the outrigger's back.
    for (const z of [0.12, -0.18]) {
      const span: [number, number, number][] = [[side * 0.034, 0.026, z], [side * 0.078, 0.072, z - 0.014], [side * 0.126, 0.064, z - 0.03], [side * 0.166, 0.008, z - 0.04]];
      p.hull.push(blade(span, (t) => 0.085 - 0.03 * t, () => 0.014));
      p.accent.push(taperedTube(curve(span.map(([x, y, sz], i) => [x, y + 0.002, sz + (0.085 - 0.03 * i / 3) / 2] as const)), () => 0.0036, 16, 5));
    }
    bank(k, side * 0.199, -0.014, -0.08, 0.0105, 2, side);
    for (const z of [0.16, -0.27]) { const o = stationAt(out, z); turret(k, o.x + side * 0.006, loftSurface(out, o.x + side * 0.006, z, 2.2) + 0.001, z, 0.0115, side * 1.22); }
    for (const z of [0.27, -0.34]) { const x = side * loftWidth(centre, z) * 0.6; turret(k, x, loftSurface(centre, x, z, 2.3) + 0.001, z, 0.0115, side * 1.22); }
    flankLights(k, out, -0.3, 0.26, 8, 0.0055, 0.008, [-side]);
    flankLights(k, centre, 0.16, 0.4, 4, 0.0055, 0.004, [side]);
    flankLights(k, centre, -0.46, -0.28, 4, 0.0055, 0.004, [side]);
  }
  cluster(k, 0, loftSurface(centre, 0, 0.4, 2.3), 0.4, 0.011, 2);
  cluster(k, 0, loftSurface(centre, 0, -0.1, 2.3, true), -0.1, 0.016, 4, -1);
  cluster(k, 0, loftSurface(centre, 0, -0.42, 2.3, true), -0.42, 0.012, 2, -1);
  const { nodes, scales } = drives(k, [[0, 0.004, -0.5, 0.016, 0.022], [0.03, -0.004, -0.482, 0.009, 0.013], [-0.03, -0.004, -0.482, 0.009, 0.013], [0.158, -0.014, -0.392, 0.011, 0.01], [-0.158, -0.014, -0.392, 0.011, 0.01]]);
  return finish('covenant_exarch', k, 24.8, nodes, new THREE.Vector3(0.152, -0.014, 0.34), scales);
}

/**
 * Ostiary-class light carrier. A gateway: a slender spine of a hull runs the whole length, and over its after half
 * stands a broad arched roof on two side walls, open beneath and open forward either side of the spine. The
 * fighters hang in dark racks under the roof and leave through the arch, past the spine's long neck. A light
 * projector in a pod under the bow, a turret on each corner of the roof.
 */
export function buildCovenantOstiary(): BuiltShip {
  const k = kit(), p = k.p, power = 2.3;
  const spine: LoftStation[] = [
    { z: 0.5, w: 0, top: 0, y: -0.01 }, { z: 0.462, w: 0.016, top: 0.014, bottom: 0.014, y: -0.01 }, { z: 0.34, w: 0.034, top: 0.026, bottom: 0.026, y: -0.008 },
    { z: 0.16, w: 0.044, top: 0.032, bottom: 0.03, y: -0.006 }, { z: -0.02, w: 0.05, top: 0.036, bottom: 0.032, y: -0.004 }, { z: -0.2, w: 0.05, top: 0.036, bottom: 0.032 },
    { z: -0.4, w: 0.04, top: 0.03, bottom: 0.028 }, { z: -0.485, w: 0.026, top: 0.02, bottom: 0.02 },
  ];
  const roof: LoftStation[] = [
    { z: 0.1, w: 0.07, top: 0.006, bottom: 0.004, y: 0.05 }, { z: 0.07, w: 0.118, top: 0.014, bottom: 0.007, y: 0.052 }, { z: 0, w: 0.156, top: 0.024, bottom: 0.009, y: 0.054 },
    { z: -0.14, w: 0.172, top: 0.03, bottom: 0.009, y: 0.055 }, { z: -0.3, w: 0.16, top: 0.028, bottom: 0.009, y: 0.054 }, { z: -0.42, w: 0.118, top: 0.02, bottom: 0.008, y: 0.05 },
    { z: -0.49, w: 0.066, top: 0.011, bottom: 0.006, y: 0.046 },
  ];
  p.hull.push(loft(spine, { sides: 20, power: 2.2 }), loft(roof, { sides: 28, power }));
  // The roof's crest and the ribs of its vault.
  const crest: LoftStation[] = [];
  for (const [z, w, top] of [[0.09, 0, 0], [0.04, 0.012, 0.008], [-0.14, 0.016, 0.012], [-0.34, 0.012, 0.01], [-0.46, 0, 0]] as const) crest.push({ z, w, top, bottom: 0.004, y: loftSurface(roof, 0, z, power) });
  p.accent.push(loft(crest, { sides: 10 }));
  // The pod under the bow.
  p.hull.push(loft([{ z: 0.26, w: 0.008, top: 0.007, y: -0.042 }, { z: 0.3, w: 0.019, top: 0.016, y: -0.044 }, { z: 0.37, w: 0.02, top: 0.017, y: -0.044 }, { z: 0.4, w: 0.015, top: 0.013, y: -0.044 }], { sides: 12 }));
  emitter(k, 'covenant_light_lance', 0, -0.044, 0.403, 0.0105);
  for (const side of [-1, 1] as const) {
    // A side wall: deep and thin, standing under the roof's edge from the arch aft to the stern.
    const wall: LoftStation[] = [
      { z: 0.085, w: 0.008, top: 0.016, bottom: 0.02, x: side * 0.1, y: 0.034 }, { z: 0.03, w: 0.018, top: 0.04, bottom: 0.05, x: side * 0.132, y: 0.014 }, { z: -0.14, w: 0.021, top: 0.044, bottom: 0.058, x: side * 0.15, y: 0.014 },
      { z: -0.3, w: 0.02, top: 0.042, bottom: 0.052, x: side * 0.14, y: 0.014 }, { z: -0.42, w: 0.016, top: 0.034, bottom: 0.038, x: side * 0.102, y: 0.016 }, { z: -0.49, w: 0.011, top: 0.02, bottom: 0.022, x: side * 0.058, y: 0.024 },
    ];
    p.hull.push(loft(wall, { sides: 14, power: 2.6 }));
    for (const z of [0.02, -0.08, -0.18, -0.28, -0.38]) p.accent.push(rib(roof, power, [side * 0.014, z], [side * loftWidth(roof, z - 0.02) * 0.95, z - 0.02], 0.0056, 0.0012));
    // The racks under the roof between spine and wall, and the lit mouth of the arch.
    p.hullDark.push(loft([
      { z: 0.07, w: 0.02, top: 0.008, bottom: 0.008, x: side * 0.07, y: 0.04 }, { z: 0.02, w: 0.04, top: 0.012, bottom: 0.014, x: side * 0.088, y: 0.036 }, { z: -0.2, w: 0.046, top: 0.012, bottom: 0.016, x: side * 0.096, y: 0.036 },
      { z: -0.4, w: 0.03, top: 0.01, bottom: 0.012, x: side * 0.072, y: 0.036 }, { z: -0.47, w: 0.014, top: 0.006, bottom: 0.008, x: side * 0.05, y: 0.036 },
    ], { sides: 12, power: 3 }));
    p.windows.push(at(new THREE.BoxGeometry(0.05, 0.007, 0.004), side * 0.078, 0.03, 0.058));
    for (let i = 0; i < 6; i++) for (const dx of [-0.022, 0, 0.022]) p.windows.push(at(new THREE.BoxGeometry(0.012, 0.002, 0.018), side * (0.094 + dx), 0.0196, -0.02 - i * 0.062));
    flankLights(k, wall, -0.4, 0, 7, 0.0065, -0.02, [side]);
    flankLights(k, spine, 0.14, 0.42, 5, 0.006, 0.004, [side]);
    for (const z of [0.0, -0.3]) { const x = side * loftWidth(roof, z) * 0.74; turret(k, x, loftSurface(roof, x, z, power) + 0.0008, z, 0.0125, side * 1.22); }
  }
  cluster(k, 0, loftSurface(roof, 0, -0.24, power) + 0.01, -0.24, 0.014, 3);
  cluster(k, 0, loftSurface(spine, 0, 0.2, 2.2, true), 0.2, 0.012, 3, -1);
  const { nodes, scales } = drives(k, [[0, 0, -0.488, 0.015, 0.016], [0.058, 0.024, -0.494, 0.008, 0.016], [-0.058, 0.024, -0.494, 0.008, 0.016]]);
  return finish('covenant_ostiary', k, 19, nodes, new THREE.Vector3(0, -0.044, 0.41), scales);
}

/**
 * Cathedra-class supercarrier. In plan a great leaf: pointed at the bow, broadest a little forward of amidships,
 * drawing in aft to a narrow stern from whose quarters two long tails trail. It is two thin shells, a ribbed
 * carapace above and a plainer one below, and between them, set back under the carapace's overhang, a dark core
 * out of which the hangars open: a canyon of lights round the whole rim. A deep blade of a keel hangs under the
 * fore body with the heavy projectors in a pod at its foot; a tall sail stands swept back over the stern. The two
 * great projectors look out from between the shells at the bow.
 */
export function buildCovenantCathedra(): BuiltShip {
  const k = kit(), p = k.p, power = 2.4;
  const upper: LoftStation[] = [
    { z: 0.5, w: 0, top: 0, y: 0.01 }, { z: 0.47, w: 0.022, top: 0.006, bottom: 0.004, y: 0.012 }, { z: 0.4, w: 0.062, top: 0.014, bottom: 0.006, y: 0.015 },
    { z: 0.3, w: 0.118, top: 0.022, bottom: 0.007, y: 0.018 }, { z: 0.16, w: 0.172, top: 0.03, bottom: 0.008, y: 0.02 }, { z: 0.02, w: 0.196, top: 0.034, bottom: 0.008, y: 0.02 },
    { z: -0.1, w: 0.184, top: 0.034, bottom: 0.008, y: 0.02 }, { z: -0.2, w: 0.146, top: 0.03, bottom: 0.008, y: 0.02 }, { z: -0.29, w: 0.092, top: 0.024, bottom: 0.007, y: 0.018 },
    { z: -0.35, w: 0.05, top: 0.016, bottom: 0.006, y: 0.016 }, { z: -0.385, w: 0.024, top: 0.008, bottom: 0.005, y: 0.015 },
  ];
  const lower: LoftStation[] = [
    { z: 0.44, w: 0, top: 0, y: -0.016 }, { z: 0.4, w: 0.04, top: 0.005, bottom: 0.008, y: -0.018 }, { z: 0.3, w: 0.1, top: 0.006, bottom: 0.018, y: -0.02 },
    { z: 0.16, w: 0.155, top: 0.007, bottom: 0.028, y: -0.021 }, { z: 0.02, w: 0.178, top: 0.007, bottom: 0.034, y: -0.021 }, { z: -0.1, w: 0.166, top: 0.007, bottom: 0.034, y: -0.021 },
    { z: -0.2, w: 0.13, top: 0.007, bottom: 0.028, y: -0.021 }, { z: -0.29, w: 0.08, top: 0.006, bottom: 0.02, y: -0.02 }, { z: -0.35, w: 0.042, top: 0.005, bottom: 0.012, y: -0.018 },
    { z: -0.38, w: 0.02, top: 0.004, bottom: 0.006, y: -0.017 },
  ];
  const core: LoftStation[] = [
    { z: 0.43, w: 0.02, top: 0.008, bottom: 0.01 }, { z: 0.4, w: 0.045, top: 0.011, bottom: 0.013 }, { z: 0.3, w: 0.098, top: 0.013, bottom: 0.016 }, { z: 0.16, w: 0.15, top: 0.013, bottom: 0.016 },
    { z: 0.02, w: 0.172, top: 0.013, bottom: 0.016 }, { z: -0.1, w: 0.161, top: 0.013, bottom: 0.016 }, { z: -0.2, w: 0.126, top: 0.013, bottom: 0.016 }, { z: -0.29, w: 0.078, top: 0.013, bottom: 0.016 },
    { z: -0.35, w: 0.04, top: 0.012, bottom: 0.014 }, { z: -0.378, w: 0.022, top: 0.01, bottom: 0.011 },
  ];
  p.hull.push(loft(upper, { sides: 32, power }), loft(lower, { sides: 28, power }));
  p.hullDark.push(loft(core, { sides: 24, power: 3 }));
  // The crest along the carapace's back and the ribs that run out from it to the rim.
  const crest: LoftStation[] = [];
  for (const [z, w, top] of [[0.45, 0, 0], [0.38, 0.007, 0.005], [0.22, 0.011, 0.008], [0.04, 0.013, 0.01], [-0.14, 0.012, 0.01], [-0.3, 0.008, 0.007], [-0.37, 0, 0]] as const) {
    crest.push({ z, w, top, bottom: 0.004, y: loftSurface(upper, 0, z, power) });
  }
  p.accent.push(loft(crest, { sides: 10 }));
  for (const side of [-1, 1] as const) {
    for (const z of [0.37, 0.27, 0.16, 0.05, -0.06, -0.16, -0.25]) p.accent.push(rib(upper, power, [side * 0.012, z], [side * loftWidth(upper, z - 0.05) * 0.965, z - 0.05], 0.0046, 0.001));
    // The hangars: lit mouths in the core's rim, under the overhang, each lying along the rim where it is.
    for (let i = 0; i < 13; i++) {
      const z = 0.37 - i * 0.055, w = loftWidth(core, z), yaw = Math.atan2(side * (loftWidth(core, z + 0.01) - loftWidth(core, z - 0.01)), 0.02);
      p.windows.push(at(rot(new THREE.BoxGeometry(0.0034, 0.0085, 0.03), 0, yaw, 0), side * (w + 0.0004), -0.001, z));
    }
    // The tails: from the leaf's quarter, trailing aft and a little in, each with a light at its tip.
    const tail: LoftStation[] = [
      { z: -0.13, w: 0.018, top: 0.011, x: side * 0.146, y: 0.003 }, { z: -0.24, w: 0.03, top: 0.017, x: side * 0.12, y: 0.003 }, { z: -0.34, w: 0.023, top: 0.014, x: side * 0.101, y: 0.003 },
      { z: -0.43, w: 0.012, top: 0.008, x: side * 0.09, y: 0.003 }, { z: -0.5, w: 0, top: 0, x: side * 0.085, y: 0.003 },
    ];
    p.hull.push(loft(tail, { sides: 16 }));
    const seam: [number, number, number][] = [];
    for (const z of [-0.22, -0.3, -0.38, -0.45, -0.49]) { const o = stationAt(tail, z); seam.push([o.x, loftSurface(tail, o.x, z) + 0.0008, z]); }
    p.accent.push(taperedTube(curve(seam), (t) => 0.004 * (1 - 0.6 * t), 12, 5));
    p.windows.push(bead(0.003, 0.003, 0.005, side * 0.0855, 0.003, -0.492, 6, 4));
    // A torpedo bank where the lower shell's rim runs fore and aft; twin turrets on the carapace.
    bank(k, side * (loftWidth(lower, -0.02) * 0.992), -0.03, -0.02, 0.0062, 3, side);
    for (const z of [0.3, 0.17, 0.04, -0.1, -0.22]) { const x = side * loftWidth(upper, z) * 0.72; turret(k, x, loftSurface(upper, x, z, power) + 0.0006, z, 0.0085, side * 1.22, 2); }
    cluster(k, side * 0.09, loftSurface(upper, side * 0.09, 0.1, power) + 0.001, 0.1, 0.011, 6);
    cluster(k, side * 0.09, loftSurface(lower, side * 0.09, -0.08, power, true) - 0.001, -0.08, 0.011, 6, -1);
    // Lights under the rim of the lower shell.
    for (let i = 0; i < 14; i++) { const z = 0.36 - i * 0.052, x = side * loftWidth(lower, z) * 0.9; p.windows.push(bead(0.0022, 0.0018, 0.0034, x, loftSurface(lower, x, z, power, true) - 0.0004, z, 6, 4)); }
  }
  // The keel blade, its brass edge, and the pod at its foot with the heavy projectors.
  const keel: LoftStation[] = [
    { z: 0.36, w: 0.003, top: 0.004, bottom: 0.004, y: -0.03 }, { z: 0.28, w: 0.01, top: 0.02, bottom: 0.03, y: -0.05 }, { z: 0.18, w: 0.013, top: 0.035, bottom: 0.045, y: -0.075 },
    { z: 0.06, w: 0.013, top: 0.04, bottom: 0.04, y: -0.075 }, { z: -0.06, w: 0.01, top: 0.03, bottom: 0.02, y: -0.06 }, { z: -0.16, w: 0.003, top: 0.006, bottom: 0.006, y: -0.045 },
  ];
  p.hull.push(loft(keel, { sides: 12 }));
  p.accent.push(taperedTube(curve(keel.slice(0, 4).map((s) => [0, (s.y ?? 0) - (s.bottom ?? s.top), s.z] as const)), () => 0.0036, 12, 5));
  p.hull.push(loft([{ z: 0.07, w: 0.01, top: 0.006, y: -0.118 }, { z: 0.11, w: 0.024, top: 0.012, y: -0.118 }, { z: 0.2, w: 0.026, top: 0.013, y: -0.118 }, { z: 0.232, w: 0.02, top: 0.01, y: -0.118 }], { sides: 14 }));
  emitter(k, 'covenant_heavy_lance', 0, -0.118, 0.234, 0.006, 2);
  // The sail over the stern: its leading edge climbs aft and its foot is cut away behind.
  const sail: LoftStation[] = [
    { z: 0, w: 0.003, top: 0.004, bottom: 0.004, y: 0.05 }, { z: -0.1, w: 0.01, top: 0.03, bottom: 0.03, y: 0.075 }, { z: -0.2, w: 0.012, top: 0.045, bottom: 0.05, y: 0.095 },
    { z: -0.28, w: 0.011, top: 0.04, bottom: 0.065, y: 0.1 }, { z: -0.36, w: 0.008, top: 0.025, bottom: 0.02, y: 0.135 }, { z: -0.43, w: 0.003, top: 0.006, bottom: 0.006, y: 0.155 },
  ];
  p.hull.push(loft(sail, { sides: 12 }));
  p.accent.push(taperedTube(curve(sail.map((s) => [0, (s.y ?? 0) + s.top, s.z] as const)), () => 0.0038, 16, 5));
  for (const [z, y] of [[-0.12, 0.085], [-0.18, 0.1], [-0.24, 0.11], [-0.3, 0.125]] as const) for (const side of [-1, 1]) p.windows.push(bead(0.002, 0.003, 0.006, side * 0.011, y, z, 6, 4));
  // The lantern on the back, ahead of the sail: a dome in a dark ring.
  const crown = loftSurface(upper, 0, 0.13, power);
  p.hullDark.push(lobe(0.036, 0.007, 0.05, 0, crown, 0.13));
  p.accent.push(lobe(0.027, 0.014, 0.04, 0, crown + 0.003, 0.13));
  p.windows.push(bead(0.007, 0.004, 0.01, 0, crown + 0.017, 0.13));
  // The great projectors at the bow, between the shells.
  emitter(k, 'covenant_super_lance', 0, -0.001, 0.432, 0.0072, 2);
  const { nodes, scales } = drives(k, [[0, 0, -0.386, 0.02, 0.011], [0.036, 0, -0.366, 0.012, 0.008], [-0.036, 0, -0.366, 0.012, 0.008]]);
  return finish('covenant_cathedra', k, 144, nodes, new THREE.Vector3(0, -0.001, 0.44), scales);
}

/**
 * Votary strike fighter. A dart: a slim pointed fuselage on two wings that droop toward their tips, a plasma
 * cannon in a pod on each tip, one brass fin on its back and its two plasma charges in a dark fairing under the
 * belly. Drawn, like every fighter, at twice its class's length; its canopy is dark glass and nothing on it is lit
 * but its drive and its cannons' mouths.
 */
export function buildCovenantVotary(): BuiltShip {
  const L = 0.52, k = kit(), p = k.p;
  p.hull.push(spindle([{ z: -0.47 * L, r: 0 }, { z: -0.47 * L, r: 0.034 * L }, { z: -0.3 * L, r: 0.062 * L }, { z: -0.05 * L, r: 0.07 * L }, { z: 0.2 * L, r: 0.05 * L }, { z: 0.4 * L, r: 0.02 * L }, { z: 0.5 * L, r: 0 }], 8, 0.62));
  p.hullDark.push(at(spindle([{ z: -0.1 * L, r: 0 }, { z: -0.05 * L, r: 0.022 * L }, { z: 0.05 * L, r: 0.026 * L }, { z: 0.13 * L, r: 0 }], 6, 0.8), 0, 0.03 * L, 0.14 * L));
  const wing = at(wingPanel(0.27 * L, 0.36 * L, 0.12 * L, 0.2 * L, 0.016 * L, -0.07 * L), 0.03 * L, 0, 0.08 * L);
  p.hull.push(wing, mirrorX(wing));
  const stripe = at(wingPanel(0.05 * L, 0.27 * L, 0.24 * L, 0.036 * L, 0.02 * L, -0.013 * L), 0.12 * L, -0.023 * L, 0.03 * L);
  p.accent.push(stripe, mirrorX(stripe));
  // The cannon on each wing tip, its mouth lit; the fairing for the charges under the belly.
  for (const side of [-1, 1]) {
    p.hullDark.push(at(zCylinder(0.011 * L, 0.017 * L, 0.34 * L, 6), side * 0.3 * L, -0.07 * L, 0.0));
    p.engine.push(at(new THREE.SphereGeometry(0.011 * L, 6, 4), side * 0.3 * L, -0.07 * L, 0.17 * L));
  }
  p.hullDark.push(at(spindle([{ z: -0.16 * L, r: 0 }, { z: -0.1 * L, r: 0.03 * L }, { z: 0.08 * L, r: 0.03 * L }, { z: 0.16 * L, r: 0 }], 6, 0.7), 0, -0.04 * L, -0.06 * L));
  p.accent.push(at(finPanel(0.13 * L, 0.26 * L, 0.07 * L, 0.2 * L, 0.012 * L), 0, 0.03 * L, -0.12 * L));
  // The drive: a dark nozzle and a lit disc that stands a hair behind it.
  p.hullDark.push(at(zCylinder(0.036 * L, 0.03 * L, 0.06 * L, 8), 0, 0, -0.47 * L));
  p.engine.push(at(zCylinder(0.024 * L, 0.02 * L, 0.012 * L, 8), 0, 0, -0.503 * L));
  const group = new THREE.Group();
  for (const name of Object.keys(p) as Layer[]) {
    if (!p[name].length) continue;
    const mesh = new THREE.Mesh(merge(p[name]), PALETTE[name]);
    mesh.name = name;
    group.add(mesh);
  }
  return { group, engineNodes: [new THREE.Vector3(0, 0, -0.505 * L)], lengthUnits: L, muzzle: new THREE.Vector3(0, 0, L * 0.5), glowColor: GLOW };
}

export const COVENANT_EXPANSION_BUILDERS: Record<string, () => BuiltShip> = {
  covenant_votary: buildCovenantVotary,
  covenant_thurifer: buildCovenantThurifer,
  covenant_lector: buildCovenantLector,
  covenant_cantor: buildCovenantCantor,
  covenant_exarch: buildCovenantExarch,
  covenant_ostiary: buildCovenantOstiary,
  covenant_cathedra: buildCovenantCathedra,
};
