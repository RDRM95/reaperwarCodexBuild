import * as THREE from 'three';

/**
 * Hull plating, drawn by the hull's own shader.
 *
 * A warship's model is a few hundred flat faces in one colour: at a distance that is a silhouette, and close to it
 * is a toy. Armour is laid in plates. Here every face of a hull's plating is divided into plates, twenty-five metres
 * by twelve, laid in courses like brickwork along the hull: a fine dark seam between plates, each plate a shade
 * lighter or darker than its neighbours and a little rougher or smoother, so that sunlight does not lie on a
 * dreadnought as on a sheet of card. The plates are a fixed size, not a share of the hull, so they give scale: a
 * frigate is half a dozen plates long and a dreadnought forty.
 *
 * It costs no geometry, no texture and no draw call: a few lines in the fragment shader of materials the fleet
 * already shares (so batched hulls have it too), and it fades out by itself where a plate would be smaller than a
 * few pixels, so a distant fleet neither shimmers nor pays for it. Silhouettes, colours and models are untouched.
 */
export interface Plating {
  /** How dark the seams between plates are (0 to 1 of the plating's own colour). */
  seam: number;
  /** How far one plate's shade may differ from the next (0.1: five per cent either way). */
  tone: number;
  /** How far one plate's roughness may differ from the next. */
  rough: number;
}

/** Plates for each render unit (100 m), along a course and across it. */
export const PLATES_PER_UNIT: readonly [number, number] = [4, 8.5];
export const PLATING_KEY = 'plating-1';

/** Painted armour: seams read against pale paint; shade varies little. */
export const PLATING_PAINTED: Plating = { seam: 0.26, tone: 0.1, rough: 0.16 };
/** Bare dark structure: seams hardly darker than it is, the plates' sheen varying more. */
export const PLATING_BARE: Plating = { seam: 0.38, tone: 0.2, rough: 0.24 };

const DECLARE = /* glsl */`
uniform vec3 uPlating;
varying vec3 vPlatePos;
varying vec3 vPlateNormal;
`;

/** Sets `plTone` (this plate's shade, −0.5 to 0.5) and `plFade` (1 close to, 0 where plates are too small to draw). */
const PAINT = /* glsl */`
float plTone = 0.0;
float plFade = 0.0;
{
  // A normal of no length (a degenerate face) is not normalised: that would be "not a number", and a black pixel.
  float nl = length(vPlateNormal);
  vec3 an = nl > 0.00001 ? abs(vPlateNormal / nl) : vec3(0.0, 1.0, 0.0);
  // The two directions the face lies along, the hull's length first wherever the face has it.
  vec2 uv = an.x > an.y && an.x > an.z ? vPlatePos.zy : an.y > an.z ? vPlatePos.zx : vPlatePos.xy;
  vec2 g = uv * vec2(${PLATES_PER_UNIT[0].toFixed(1)}, ${PLATES_PER_UNIT[1].toFixed(1)});
  // Courses break joint, as brickwork does.
  g.x += 0.5 * mod(floor(g.y), 2.0);
  vec2 across = fwidth(g);
  float pixels = max(across.x, across.y);
  plFade = 1.0 - smoothstep(0.2, 0.7, pixels);
  if (plFade > 0.0) {
    vec2 cell = floor(g), f = fract(g);
    plTone = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453) - 0.5;
    // A seam two tenths of a metre wide would be nothing: it is drawn about a pixel wide, and never wider than a twelfth of a plate.
    vec2 edge = min(f, 1.0 - f) / max(across, vec2(1e-5));
    float seam = 1.0 - smoothstep(0.6, 1.5, min(edge.x, edge.y));
    diffuseColor.rgb *= 1.0 - plFade * (uPlating.x * seam * (1.0 - smoothstep(0.1, 0.4, pixels)) - uPlating.y * plTone);
  }
}
`;

const ROUGH = /* glsl */`
roughnessFactor = clamp(roughnessFactor + uPlating.z * plTone * plFade, 0.04, 1.0);
`;

/** Add plating to a shader that is about to be compiled (a standard material's). Safe to combine with other patches. */
export function applyPlating(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, plating: Plating): void {
  if (!shader.fragmentShader.includes('#include <roughnessmap_fragment>')) return;
  shader.uniforms.uPlating = { value: new THREE.Vector3(plating.seam, plating.tone, plating.rough) };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPlatePos;\nvarying vec3 vPlateNormal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlatePos = transformed;\nvPlateNormal = objectNormal;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${DECLARE}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROUGH}`);
}

/** The plating a material was given, if any (it is kept on the material, so a copy of the material has it too). */
export const platingOf = (material: THREE.Material): Plating | undefined => material.userData.plating as Plating | undefined;

/** Give a shared hull material its plating. Once: a material that has it is left as it is. */
export function withPlating<T extends THREE.Material>(material: T, plating: Plating): T {
  if (platingOf(material) || !(material as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial) return material;
  material.userData.plating = { ...plating };
  material.onBeforeCompile = (shader) => applyPlating(shader, plating);
  material.customProgramCacheKey = () => PLATING_KEY;
  material.needsUpdate = true;
  return material;
}

/** Mesh names that are plating: the pale armour and the dark structure under it. */
const PLATED: Record<string, Plating> = { hull: PLATING_PAINTED, hullDark: PLATING_BARE };

/** Give a ship model's armour and structure their plating (by the names every builder gives those meshes). */
export function plateHull(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh, plating = PLATED[o.name];
    if (mesh.isMesh && plating && !Array.isArray(mesh.material)) withPlating(mesh.material, plating);
  });
}
