import * as THREE from 'three';
import { PLATING_KEY, applyPlating, platingOf } from './plating';

/**
 * Damage drawn on a hull, by the hull's own shader.
 *
 * A ship's model is five merged meshes (plating, dark plating, trim, drives, windows). Until now the only thing a
 * model could do when it was hurt was change colour, and the only thing it could do when it died was come apart
 * into those five meshes, each flying its own way: a kit of parts, not a ship breaking. Nothing here needs more
 * geometry or a physics engine. A hull's materials are given a few uniforms that say where it has been opened, and
 * the fragment shader leaves those places out:
 *
 *   wounds    holes where rounds have struck (up to `MAX_WOUNDS`), ragged, each with a rim of plating that glows
 *             while it is hot and is scorched for good, in the hull's own frame so they stay where they were made;
 *   cuts      up to two ragged planes that everything on one side of is left out: a hull torn into sections is the
 *             same model drawn once for each section, each keeping its own side, with the torn edges glowing;
 *   burn      a ball inside which nothing is left: a warhead that has gone off in the hull, growing;
 *   crumble   the plating going, patch by patch, until none is left: how a wreck ends, in place of vanishing.
 *
 * Through any opening the far side of the hull is seen from inside, dark, lit only by what is burning in there.
 *
 * Every material of one hull shares one set of uniforms (`HullDamage.uniforms`), so the hull is opened once however
 * many meshes it is drawn with. A patched material compiles to one extra shader program for each kind of base
 * material, whatever the number of hulls.
 */
export const MAX_WOUNDS = 8;

export interface HullDamageUniforms {
  /** World to the hull's own frame: wounds and cuts are places on the hull, wherever it has gone since. */
  uHullInverse: { value: THREE.Matrix4 };
  /** Each wound: where (hull frame), and how wide. A width of zero is no wound. */
  uWounds: { value: THREE.Vector4[] };
  /** How hot each wound's rim is, 0 to 1. */
  uWoundHeat: { value: number[] };
  /**
   * The way the blow that made each wound was going (hull frame, a unit vector) and how far it ploughed on (the same
   * units as the width). A round that strikes square bores a round hole; one that strikes at a slant leaves a furrow
   * drawn out along its path. A zero length is a plain round hole.
   */
  uWoundWay: { value: THREE.Vector4[] };
  /** Two cuts, each a plane in the hull frame (normal, distance): what is on the negative side is left out. A zero normal is no cut. */
  uCutA: { value: THREE.Vector4 };
  uCutB: { value: THREE.Vector4 };
  /** How ragged a cut is (the depth of its teeth), how far in from it the plating glows, and how hot. */
  uCutRough: { value: number };
  uCutEdge: { value: number };
  uCutHeat: { value: number };
  /** The ball that has burnt through: where, and how wide; and how hot its edge is. */
  uBurn: { value: THREE.Vector4 };
  uBurnHeat: { value: number };
  /** How much of the plating has crumbled away, 0 to 1. */
  uCrumble: { value: number };
  /** How scorched the whole hull is, 0 to 1. */
  uChar: { value: number };
  /** Light inside the hull, seen through openings, 0 and up. */
  uInner: { value: number };
  /** Features of the hull's raggedness for each unit of its length: set from the hull's size. */
  uGrain: { value: number };
  /** How far the hull's own lights (windows, drives, seams) have gone out, 0 to 1: a wreck has none. */
  uDead: { value: number };
}

export interface HullDamage {
  uniforms: HullDamageUniforms;
  /** Materials made for this hull: disposed with it. */
  materials: THREE.Material[];
  /** The widest a wound may grow: blows on one place widen one hole, but a hole is not the ship. */
  maxWound: number;
}

export function createHullDamage(lengthUnits: number): HullDamage {
  return {
    materials: [],
    maxWound: lengthUnits * 0.16,
    uniforms: {
      uHullInverse: { value: new THREE.Matrix4() },
      uWounds: { value: Array.from({ length: MAX_WOUNDS }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uWoundHeat: { value: new Array<number>(MAX_WOUNDS).fill(0) },
      uWoundWay: { value: Array.from({ length: MAX_WOUNDS }, () => new THREE.Vector4(0, 0, 1, 0)) },
      uCutA: { value: new THREE.Vector4(0, 0, 0, 0) },
      uCutB: { value: new THREE.Vector4(0, 0, 0, 0) },
      uCutRough: { value: lengthUnits * 0.06 },
      uCutEdge: { value: lengthUnits * 0.035 },
      uCutHeat: { value: 0 },
      uBurn: { value: new THREE.Vector4(0, 0, 0, 0) },
      uBurnHeat: { value: 0 },
      uCrumble: { value: 0 },
      uChar: { value: 0 },
      uInner: { value: 0 },
      // About fourteen teeth along the hull's length, whatever its size.
      uGrain: { value: 14 / Math.max(0.05, lengthUnits) },
      uDead: { value: 0 },
    },
  };
}

/** Copy one hull's damage to another set of uniforms, all but its cuts: a section of a wreck starts as the ship was. */
export function copyHullDamage(from: HullDamage, to: HullDamage): void {
  const a = from.uniforms, b = to.uniforms;
  a.uWounds.value.forEach((w, i) => b.uWounds.value[i].copy(w));
  b.uWoundHeat.value = [...a.uWoundHeat.value];
  a.uWoundWay.value.forEach((w, i) => b.uWoundWay.value[i].copy(w));
  b.uBurn.value.copy(a.uBurn.value); b.uBurnHeat.value = a.uBurnHeat.value;
  b.uChar.value = a.uChar.value; b.uInner.value = a.uInner.value; b.uCrumble.value = a.uCrumble.value;
  b.uDead.value = a.uDead.value;
  to.maxWound = from.maxWound;
  b.uCutRough.value = a.uCutRough.value; b.uCutEdge.value = a.uCutEdge.value; b.uCutHeat.value = a.uCutHeat.value; b.uGrain.value = a.uGrain.value;
}

/** Plating that can be opened: lit, opaque. A glow or a light (unlit, see-through, added to the picture) is not plating. */
export const isPlating = (material: THREE.Material): boolean =>
  (material as THREE.MeshStandardMaterial).isMeshStandardMaterial === true && !material.transparent;

const DECLARE = /* glsl */`
uniform vec4 uWounds[${MAX_WOUNDS}];
uniform float uWoundHeat[${MAX_WOUNDS}];
uniform vec4 uWoundWay[${MAX_WOUNDS}];
uniform vec4 uCutA;
uniform vec4 uCutB;
uniform float uCutRough;
uniform float uCutEdge;
uniform float uCutHeat;
uniform vec4 uBurn;
uniform float uBurnHeat;
uniform float uCrumble;
uniform float uChar;
uniform float uInner;
uniform float uGrain;
uniform float uDead;
varying vec3 vHullPos;
float hdHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hdNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hdHash(i), hdHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hdHash(i + vec3(0.0, 1.0, 0.0)), hdHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hdHash(i + vec3(0.0, 0.0, 1.0)), hdHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hdHash(i + vec3(0.0, 1.0, 1.0)), hdHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
// What a cut leaves of this fragment: discards it on the far side; returns how near the torn edge it is, 0 to 1.
// The teeth belong to the plane, not to the side kept: the section on the other side of the same cut (the same
// plane, turned round) is torn along exactly the same line, so two sections fit where they parted.
float hdCut(vec4 cut, float n) {
  if (dot(cut.xyz, cut.xyz) < 0.5) return 0.0;
  float turned = cut.x + cut.y * 1.7 + cut.z * 2.9 >= 0.0 ? 1.0 : -1.0;
  float side = dot(cut.xyz, vHullPos) + cut.w + turned * (n - 0.5) * uCutRough;
  if (side < 0.0) discard;
  return 1.0 - smoothstep(0.0, uCutEdge, side);
}
`;

/** Decides what is left of the fragment and how hot and how scorched it is: `hdGlow` and `hdChar` for the two blocks below. */
const OPEN = /* glsl */`
float hdGlow = 0.0;
float hdChar = 0.0;
{
  // Two scales of raggedness: teeth, and the grain of the metal on them.
  float n = hdNoise(vHullPos * uGrain) * 0.7 + hdNoise(vHullPos * uGrain * 3.7) * 0.3;
  // Scorching is not a coat of paint: it lies in patches and streaks, more of them as the hull is hurt more.
  float soot = hdNoise(vHullPos * uGrain * vec3(0.9, 0.9, 0.33) + 5.1) * 0.6 + n * 0.4;
  hdChar = smoothstep(1.0 - uChar * 1.15, 1.08 - uChar * 0.75, soot) * min(1.0, 0.5 + uChar);
  float edge = max(hdCut(uCutA, n), hdCut(uCutB, n));
  hdGlow = edge * uCutHeat;
  hdChar = max(hdChar, edge * 0.9);
  if (uBurn.w > 0.0) {
    float d = length(vHullPos - uBurn.xyz) - uBurn.w * (0.78 + 0.44 * n);
    if (d < 0.0) discard;
    float near = 1.0 - smoothstep(0.0, uBurn.w * 0.3 + uCutEdge, d);
    hdGlow = max(hdGlow, near * uBurnHeat);
    hdChar = max(hdChar, 1.0 - smoothstep(0.0, uBurn.w * 0.8 + uCutEdge * 2.0, d));
  }
  for (int i = 0; i < ${MAX_WOUNDS}; i++) {
    vec4 w = uWounds[i];
    if (w.w <= 0.0) continue;
    // The hole is drawn out along the blow's path: a little back from where it struck, and on as far as it ploughed.
    vec3 rel = vHullPos - w.xyz;
    vec4 way = uWoundWay[i];
    rel -= way.xyz * clamp(dot(rel, way.xyz), -0.25 * way.w, way.w);
    float d = length(rel);
    float hole = w.w * (0.42 + 0.56 * n);
    if (d < hole) discard;
    hdGlow = max(hdGlow, (1.0 - smoothstep(hole, hole + w.w * 0.75, d)) * uWoundHeat[i]);
    hdChar = max(hdChar, (1.0 - smoothstep(w.w * 0.7, w.w * 2.6, d)) * 0.85);
  }
  if (uCrumble > 0.0) {
    float flake = hdNoise(vHullPos * uGrain * 0.55 + 11.3) * 0.65 + n * 0.35;
    if (flake < uCrumble) discard;
    hdGlow = max(hdGlow, (1.0 - smoothstep(uCrumble, uCrumble + 0.06, flake)) * 0.6);
    hdChar = max(hdChar, 1.0 - smoothstep(uCrumble, uCrumble + 0.3, flake));
  }
}
`;

const PAINT = /* glsl */`
diffuseColor.rgb *= mix(1.0, 0.07, hdChar);
// The inside of the hull: no paint, little light.
if (!gl_FrontFacing) diffuseColor.rgb *= 0.16;
`;

const LIGHT = /* glsl */`
// Scorched plating has no lights of its own left; torn and molten edges have theirs.
totalEmissiveRadiance *= (1.0 - hdChar) * (1.0 - uDead);
totalEmissiveRadiance += mix(vec3(1.0, 0.24, 0.04), vec3(1.0, 0.86, 0.62), hdGlow * hdGlow) * hdGlow * 3.2;
if (!gl_FrontFacing) {
  // What is seen through an opening is the hull's frames and deck edges, lit by whatever burns among them.
  // Decks and frames stand out hot against plating that is only warm, and the fire among them is uneven.
  vec3 cell = fract(vHullPos * uGrain * vec3(1.3, 2.6, 1.3));
  float frames = max(step(0.86, cell.y), step(0.92, cell.z));
  float fire = hdNoise(vHullPos * uGrain * 0.8 + 3.3);
  totalEmissiveRadiance += mix(vec3(0.55, 0.07, 0.01), vec3(1.0, 0.42, 0.1), frames) * uInner * (0.05 + 0.22 * fire * fire + 0.85 * frames * (0.35 + 0.65 * fire));
}
`;

/** The one program every patched material of a given base material compiles to. */
const PROGRAM_KEY = 'hull-damage-2';

/**
 * Give a material the hull's damage. The material must be this hull's own (a clone): its shader is changed and it
 * is drawn from both sides, so that the far plating is there to be seen through an opening.
 */
export function patchHullMaterial<T extends THREE.Material>(material: T, damage: HullDamage): T {
  material.side = THREE.DoubleSide;
  // A hull's plating (plating.ts) is part of its material's shader, which a copy of the material does not carry: it is put back here.
  const plating = platingOf(material);
  material.customProgramCacheKey = () => plating ? `${PROGRAM_KEY}|${PLATING_KEY}` : PROGRAM_KEY;
  material.onBeforeCompile = (shader) => {
    if (plating) applyPlating(shader, plating);
    Object.assign(shader.uniforms, damage.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uHullInverse;\nvarying vec3 vHullPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vHullPos = (uHullInverse * modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vHullPos = (uHullInverse * modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
    let fragment = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DECLARE}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${OPEN}`);
    if (fragment.includes('#include <color_fragment>')) fragment = fragment.replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT}`);
    // A material with no emission of its own (an unlit one) is opened and scorched but does not glow.
    if (fragment.includes('#include <emissivemap_fragment>')) fragment = fragment.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LIGHT}`);
    shader.fragmentShader = fragment;
  };
  material.needsUpdate = true;
  damage.materials.push(material);
  return material;
}

/**
 * Give every mesh of plating under `root` its own patched copy of its material (one copy for each distinct
 * material), all sharing `damage`. Returns the copies, by the material each was made from.
 */
export function damageHull(root: THREE.Object3D, damage: HullDamage, each?: (mesh: THREE.Mesh, copy: THREE.Material, original: THREE.Material) => void): Map<THREE.Material, THREE.Material> {
  const copies = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !(mesh.material as THREE.Material).isMaterial) return;
    const original = mesh.material as THREE.Material;
    if (!isPlating(original)) return;
    let copy = copies.get(original);
    if (!copy) { copy = patchHullMaterial(original.clone(), damage); copies.set(original, copy); }
    mesh.material = copy;
    each?.(mesh, copy, original);
  });
  return copies;
}

/** Keep the hull's frame up to date: call each frame, with the hull's world matrix current, for a hull that is drawn with damage. */
export function followHull(damage: HullDamage, hull: THREE.Object3D): void {
  damage.uniforms.uHullInverse.value.copy(hull.matrixWorld).invert();
}

const WOUND = new THREE.Vector3();
/**
 * Open a wound at `at` (hull frame) of the given width. A wound close to one already there widens that one (two
 * rounds through one hole are one larger hole); with every place taken, the smallest wound gives way if the new
 * one is larger. `way` (hull frame) is the way the blow was going and `reach` how far it ploughed on: the hole is
 * drawn out along it. Returns which wound it is, or −1 when it was not kept.
 */
export function addWound(damage: HullDamage, at: THREE.Vector3, width: number, heat = 1, way?: THREE.Vector3, reach = 0): number {
  const wounds = damage.uniforms.uWounds.value, heats = damage.uniforms.uWoundHeat.value, ways = damage.uniforms.uWoundWay.value;
  const furrow = way && way.lengthSq() > 1e-10 ? Math.min(Math.max(0, reach), Math.max(damage.maxWound, 0) * 1.5) : 0;
  let free = -1, smallest = -1;
  for (let i = 0; i < MAX_WOUNDS; i++) {
    const w = wounds[i];
    if (w.w <= 0) { if (free < 0) free = i; continue; }
    if (WOUND.set(w.x, w.y, w.z).distanceTo(at) < (w.w + width) * 0.7) {
      // The same hole, larger: its area grows by the new round's, and it is hot again. It keeps the longer furrow.
      w.w = Math.min(Math.max(damage.maxWound, w.w), Math.sqrt(w.w * w.w + width * width));
      heats[i] = Math.max(heats[i], heat);
      if (furrow > ways[i].w) { WOUND.copy(way!).normalize(); ways[i].set(WOUND.x, WOUND.y, WOUND.z, furrow); }
      return i;
    }
    if (smallest < 0 || w.w < wounds[smallest].w) smallest = i;
  }
  const slot = free >= 0 ? free : smallest >= 0 && wounds[smallest].w < width ? smallest : -1;
  if (slot < 0) return -1;
  wounds[slot].set(at.x, at.y, at.z, Math.min(width, Math.max(damage.maxWound, 0)));
  heats[slot] = heat;
  if (furrow > 0) { WOUND.copy(way!).normalize(); ways[slot].set(WOUND.x, WOUND.y, WOUND.z, furrow); } else ways[slot].set(0, 0, 1, 0);
  return slot;
}

/** Wounds cool: each rim's heat falls toward `floor` (a hull still burning inside keeps a dull glow at its wounds). */
export function coolWounds(damage: HullDamage, dt: number, floor = 0, seconds = 5): void {
  const heats = damage.uniforms.uWoundHeat.value, k = Math.exp(-Math.max(0, dt) * 3 / seconds);
  for (let i = 0; i < MAX_WOUNDS; i++) if (heats[i] > floor) heats[i] = floor + (heats[i] - floor) * k;
}

export const woundCount = (damage: HullDamage): number => damage.uniforms.uWounds.value.reduce((n, w) => n + (w.w > 0 ? 1 : 0), 0);

export function disposeHullDamage(damage: HullDamage): void {
  for (const material of damage.materials) material.dispose();
  damage.materials.length = 0;
}
