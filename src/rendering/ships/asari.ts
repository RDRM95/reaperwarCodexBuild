import * as THREE from 'three';
import { at, latheBody, taperedBox, taperedTube, zCylinder } from '../geometry';
import { assemble, newParts, type Parts } from './alliance';
import { buildFighter, type FighterSpec } from './fighterKit';
import { loft, loftSurface, loftWidth, type LoftStation } from './loft';
import type { BuiltShip } from './types';

/**
 * Asari Republics hull family. Design language: graceful, curved, advanced: smooth hulls carrying great swept
 * surfaces, violet illumination. The Destiny Ascension's swept surface is the family's mark; the cruiser and
 * dreadnought carry it at their own scale. Original procedural models.
 */

const GLOW = 0xd0a8ff;

function curvedBody(parts: Parts, L: number, R: number, squash = 0.8): void {
  const body = latheBody(
    [
      { z: -L * 0.5, r: R * 0.25 },
      { z: -L * 0.35, r: R * 0.6 },
      { z: -L * 0.1, r: R },
      { z: L * 0.15, r: R * 0.9 },
      { z: L * 0.35, r: R * 0.55 },
      { z: L * 0.48, r: R * 0.18 },
      { z: L * 0.5, r: 0.01 },
    ],
    24,
    squash,
  );
  parts.hull.push(body);
  // Engine ring at the stern.
  parts.engine.push(at(zCylinder(R * 0.3, R * 0.22, R * 0.1, 16), 0, 0, -L * 0.5 - 0.02));
  parts.hullDark.push(at(zCylinder(R * 0.36, R * 0.3, R * 0.4, 16, true), 0, 0, -L * 0.5 + R * 0.15));
}

/**
 * The Destiny Ascension's swept surface in plan (x across, z along), in shares of that ship's length: the root lies
 * along the centre line, the tip trails far aft. The cruiser and dreadnought carry the same surface at smaller
 * scale, so the three are one family.
 */
const BLADE: readonly (readonly [number, number])[] = [[0.015, 0.281], [0.0525, 0.25], [0.12, 0.169], [0.2156, -0.081], [0.3156, -0.372], [0.2563, -0.391], [0.0906, -0.319], [0.01, -0.275]];

/** One swept surface: `turn` 0 lies it to starboard, π to port, π/2 stands it on the back, −π/2 hangs it below. */
function sweptSurface(parts: Parts, L: number, scale: number, turn: number, z: number, lift: number): void {
  const outline = new THREE.Shape();
  outline.moveTo(BLADE[0][0] * scale * L, BLADE[0][1] * scale * L);
  for (let i = 1; i < BLADE.length; i++) outline.lineTo(BLADE[i][0] * scale * L, BLADE[i][1] * scale * L);
  outline.closePath();
  const t = 0.012 * scale * L;
  const panel = new THREE.ExtrudeGeometry(outline, { depth: t, bevelEnabled: false, steps: 1, curveSegments: 1 });
  panel.rotateX(Math.PI / 2).translate(lift * L, t / 2, z * L).rotateZ(turn);
  parts.hull.push(panel);
  // The leading-edge spar, tapered to the tip.
  const edge = new THREE.CatmullRomCurve3(BLADE.slice(0, 5).map(([x, bz]) => new THREE.Vector3((x * scale + lift) * L, 0, (bz * scale + z) * L)));
  parts.accent.push(taperedTube(edge, (u) => 0.011 * scale * L * (1 - 0.72 * u), 14, 6, 0.76).rotateZ(turn));
  // A dark inlay following the surface's sweep, and lights along it.
  const inlay = new THREE.CatmullRomCurve3([[0.05, 0.12], [0.1, 0.02], [0.17, -0.16], [0.235, -0.33]].map(([x, bz]) => new THREE.Vector3((x * scale + lift) * L, 0, (bz * scale + z) * L)));
  parts.hullDark.push(taperedTube(inlay, () => 0.0075 * scale * L, 8, 4, 1).rotateZ(turn));
  for (let i = 0; i < 4; i++) {
    const p = inlay.getPoint((i + 0.5) / 4);
    parts.windows.push(new THREE.BoxGeometry(0.004 * scale * L, 0.0165 * scale * L, 0.014 * scale * L).translate(p.x, 0, p.z).rotateZ(turn));
  }
}

interface AsariFit {
  /** The lens hull's breadth and depth against the cruiser's. */
  girth: number;
  /** The four swept surfaces' sizes against the Destiny Ascension's, per length: lateral pair, dorsal, ventral (0 for none). */
  lateral: number;
  dorsal: number;
  ventral: number;
  /** A collar round the hull forward of the surfaces, as the Destiny Ascension carries. */
  collar?: boolean;
  /** Rows of ports a side. */
  rows: number;
}

/**
 * The asari line. The owner's comparison sheet (a fan's, the only picture there is) draws these ships from the
 * side as a smooth lens of a hull with tall swept blades standing above and hanging below it. Each is built as a
 * lens hull carrying the Destiny Ascension's swept surface at its own scale. Plan views are reconstruction: the
 * sheet has none.
 */
function asariLine(L: number, fit: AsariFit): BuiltShip {
  const parts = newParts();
  const k = fit.girth;
  const lens: LoftStation[] = [
    { z: -0.5, w: 0.018 * k, top: 0.012 * k, bottom: 0.012 * k }, { z: -0.43, w: 0.06 * k, top: 0.03 * k, bottom: 0.032 * k }, { z: -0.16, w: 0.11 * k, top: 0.046 * k, bottom: 0.052 * k },
    { z: 0.14, w: 0.096 * k, top: 0.04 * k, bottom: 0.046 * k }, { z: 0.38, w: 0.05 * k, top: 0.022 * k, bottom: 0.028 * k }, { z: 0.485, w: 0.014 * k, top: 0.008 * k, bottom: 0.01 * k }, { z: 0.5, w: 0, top: 0, y: -0.002 },
  ];
  parts.hull.push(loft(lens, { sides: 20, power: 2.2 }).scale(L, L, L));
  // Dark seams drawn fore and aft along the back and the belly, and the bridge's glass in the forward one.
  for (const side of [-1, 1]) for (const under of [false, true]) {
    const line: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const z = -0.4 + 0.76 * i / 8, x = side * loftWidth(lens, z) * 0.52;
      line.push(new THREE.Vector3(x * L, (loftSurface(lens, x, z, 2.2, under) + (under ? 0.001 : -0.001)) * L, z * L));
    }
    parts.hullDark.push(taperedTube(new THREE.CatmullRomCurve3(line), () => 0.0032 * L, 16, 4, 1));
  }
  parts.windows.push(new THREE.BoxGeometry(0.05 * k * L, 0.003 * L, 0.012 * L).translate(0, (loftSurface(lens, 0, 0.3, 2.2) + 0.0005) * L, 0.3 * L));
  // Ports along the rim.
  for (const side of [-1, 1]) for (let row = 0; row < fit.rows; row++) for (let i = 0; i < 12; i++) {
    const z = -0.38 + 0.7 * i / 11, w = loftWidth(lens, z);
    const x = side * w * (0.985 - row * 0.05);
    parts.windows.push(new THREE.BoxGeometry(0.0022 * L, 0.0034 * L, 0.0075 * L).translate(x * L, (loftSurface(lens, x, z, 2.2) + 0.0005) * L, z * L));
  }
  // The swept surfaces.
  for (const turn of [0, Math.PI]) sweptSurface(parts, L, fit.lateral, turn, -0.04, 0.04 * k);
  if (fit.dorsal) sweptSurface(parts, L, fit.dorsal, Math.PI / 2, -0.06, 0.012 * k);
  if (fit.ventral) sweptSurface(parts, L, fit.ventral, -Math.PI / 2, -0.02, 0.014 * k);
  if (fit.collar) {
    const r = 0.104 * k * L;
    parts.accent.push(new THREE.TorusGeometry(r, 0.009 * L, 6, 28).scale(1, 0.47, 1).translate(0, -0.003 * L, 0.1 * L));
    parts.windows.push(new THREE.TorusGeometry(r * 0.97, 0.003 * L, 4, 28).scale(1, 0.47, 1).translate(0, -0.003 * L, 0.11 * L));
  }
  // The main gun under the bow, and the drive ring at the stern.
  parts.hullDark.push(at(zCylinder(0.01 * k * L, 0.014 * k * L, 0.2 * L, 10), 0, -0.02 * k * L, 0.39 * L));
  parts.hullDark.push(at(zCylinder(0.03 * k * L, 0.024 * k * L, 0.05 * L, 14, true), 0, 0, -0.475 * L));
  parts.engine.push(at(zCylinder(0.022 * k * L, 0.017 * k * L, 0.008 * L, 14), 0, 0, -0.495 * L));
  return assemble(parts, 'asari', [new THREE.Vector3(0, 0, -L * 0.5)], L, new THREE.Vector3(0, -0.02 * k * L, L * 0.49), GLOW);
}

/** Asari cruiser, about 500 m: a lens hull with a deep blade hanging below it, a low crest above and two short swept wings. */
export const buildAsariCruiser = (): BuiltShip => asariLine(5.0, { girth: 1, lateral: 0.5, dorsal: 0.3, ventral: 0.72, rows: 1 });

/** Asari frigate, about 170 m: the line at its smallest. A fuller lens for its length, two swept wings and one blade below. */
export const buildAsariFrigate = (): BuiltShip => asariLine(1.7, { girth: 1.2, lateral: 0.46, dorsal: 0, ventral: 0.5, rows: 1 });

/** Asari dreadnought, about 900 m: a fuller hull with a collar, a tall blade above, a deep one below and broad swept wings: a cross from ahead, as the Destiny Ascension is. */
export const buildAsariDreadnought = (): BuiltShip => asariLine(9.0, { girth: 1.15, lateral: 0.66, dorsal: 0.8, ventral: 0.6, collar: true, rows: 2 });

/**
 * Destiny Ascension: broad asymmetric-looking-at-angle swept fan, not an
 * enlarged Asari cruiser with four detached claws. The original procedural
 * interpretation is guided by the user-supplied Destiny Ascension comparison
 * (fan concept), NOT by an extracted/approved game mesh. That sheet's front and side views show four swept
 * surfaces, not two: the upper and lower pair were added on 4 Dec 2026.
 * Geometry is folded into five existing materials for fleet scalability.
 */
export function buildDestinyAscension(): BuiltShip {
  const L = 16;
  const parts = newParts();
  curvedBody(parts, L * 0.78, 1.25, 0.72);

  // Broad paired swept shell panels. The transverse span is intentionally
  // prominent at normal spectator distance, matching the reference's fan.
  for (const side of [-1, 1]) {
    const outline = new THREE.Shape();
    const points: Array<[number, number]> = [
      [side * 0.24, 4.5],
      [side * 0.84, 4.0],
      [side * 1.92, 2.7],
      [side * 3.45, -1.3],
      [side * 5.05, -5.95],
      [side * 4.10, -6.25],
      [side * 1.45, -5.10],
      [side * 0.16, -4.40],
    ];
    outline.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) outline.lineTo(...points[i]);
    outline.closePath();
    // Extruded Shape lies in XY; rotate into the horizontal XZ hull plane.
    const panel = new THREE.ExtrudeGeometry(outline, {
      depth: 0.16, bevelEnabled: false, steps: 1, curveSegments: 3,
    });
    panel.rotateX(Math.PI / 2);
    panel.translate(0, 0.18, 0);
    parts.hull.push(panel);

    // Structural leading-edge spar, thickness tapered to the outer tip.
    const edge = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.24, 0.23, 4.5),
      new THREE.Vector3(side * 0.84, 0.23, 4.0),
      new THREE.Vector3(side * 1.92, 0.23, 2.7),
      new THREE.Vector3(side * 3.45, 0.23, -1.3),
      new THREE.Vector3(side * 5.05, 0.23, -5.95),
    ]);
    parts.accent.push(taperedTube(edge, t => 0.18 * (1 - 0.72 * t), 30, 7, 0.76));
    for (let i = 0; i < 5; i++) {
      const z = -3.9 + i * 1.36;
      const x = side * (1.30 + i * 0.14);
      parts.hullDark.push(at(taperedBox(0.28, 0.07, 0.75, 0.45, 0.95), x, 0.25, z));
    }
  }

  // The same swept surfaces stood on end, above and below: from ahead the ship is a cross about its collar, as the
  // owner's reference sheet draws it (4 Dec 2026). They are shorter than the lateral pair.
  for (const up of [1, -1]) {
    const outline = new THREE.Shape();
    const points: Array<[number, number]> = [[0.24, 4.5], [0.84, 4.0], [1.92, 2.7], [3.45, -1.3], [5.05, -5.95], [4.10, -6.25], [1.45, -5.10], [0.16, -4.40]];
    outline.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) outline.lineTo(...points[i]);
    outline.closePath();
    const fin = new THREE.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: false, steps: 1, curveSegments: 3 });
    fin.rotateX(Math.PI / 2);
    fin.translate(0, 0.08, 0);
    fin.scale(0.62, 1, 1);
    fin.rotateZ(up * Math.PI / 2);
    parts.hull.push(fin);
    const edge = new THREE.CatmullRomCurve3([[0.24, 4.5], [0.84, 4.0], [1.92, 2.7], [3.45, -1.3], [5.05, -5.95]].map(([x, z]) => new THREE.Vector3(0, up * x * 0.62, z)));
    parts.accent.push(taperedTube(edge, t => 0.16 * (1 - 0.72 * t), 30, 7, 0.76));
    for (let i = 0; i < 4; i++) parts.windows.push(at(new THREE.BoxGeometry(0.2, 0.05, 0.4), 0, up * (0.95 + i * 0.1), -3.6 + i * 1.3));
  }

  // Central command hull and coaxial cannon run between the swept surfaces.
  parts.hullDark.push(at(taperedBox(0.64, 0.42, 8.8, 0.38, 0.96), 0, 0.04, 0.55));
  parts.hull.push(at(taperedBox(0.28, 0.24, 3.3, 0.16, 0.9), 0, 0.03, 5.75));
  parts.hullDark.push(at(zCylinder(0.18, 0.24, 3.5, 12), 0, -0.20, 5.6));
  // Distinct circular central collar remains visible in bow and side views.
  const collar = new THREE.TorusGeometry(0.94, 0.15, 8, 36);
  collar.translate(0, 0, 0.48);
  parts.accent.push(collar);
  const litCollar = new THREE.TorusGeometry(0.80, 0.045, 6, 36);
  litCollar.translate(0, 0, 0.57);
  parts.windows.push(litCollar);
  parts.windows.push(at(new THREE.BoxGeometry(0.62, 0.06, 2.1), 0, 0.95, -1.1));

  return assemble(parts, 'asari', [new THREE.Vector3(0, 0, -L * 0.39)],
    L, new THREE.Vector3(0, -0.20, 7.5), GLOW);
}

/**
 * Asari fighter: the line's swept surfaces at a fighter's size. A slender rounded body, long wings swept hard
 * back and a little raised, as the Republics' blades are, two fins canted far out, one drive in a barrel nozzle,
 * and the flank flash. No guns ahead of the nose: an asari hull shows no weapon.
 */
export const ASARI_FIGHTER: FighterSpec = {
  faction: 'asari', length: 0.34, glowColor: GLOW,
  body: { width: 0.11, height: 0.075, sides: 8 },
  wing: { span: 0.3, root: 0.3, tip: 0.04, sweep: 0.36, z: 0.06, rise: 0.035 },
  engines: { count: 1, x: 0, radius: 0.05, length: 0.18 },
  fins: { count: 2, height: 0.09, root: 0.14, tip: 0.03, sweep: 0.12, x: 0.03, z: -0.24, cant: 0.8 },
  flash: true, nozzles: true,
};
export function buildAsariFighter(): BuiltShip {
  return buildFighter(ASARI_FIGHTER);
}
