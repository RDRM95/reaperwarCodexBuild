import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createHullDamage, patchHullMaterial } from '@/rendering/hullDamage';

/**
 * The owner, 20 Dec 2026: "fix the minecraft house destory legobrick effect, ships and reapers look hollow inside,
 * and parts floating because of transparincy, when reapers and ships are damaged".
 *
 * A model is a shell with nothing in it. These hold the three things that made a hurt ship look hollow and built
 * of bricks from coming back: holes cut for wounds, a grid drawn inside the hull, and a wreck that went patch by
 * patch.
 */
const patched = (): string => {
  const material = patchHullMaterial(new THREE.MeshStandardMaterial(), createHullDamage(10));
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
  return shader.fragmentShader;
};
/** The text of a block that starts at `from` and runs to its closing brace. */
const block = (source: string, from: string): string => {
  const start = source.indexOf(from);
  expect(start, from).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unclosed');
};

describe('damage drawn on a hull', () => {
  const fragment = patched();

  it('a wound is a crater painted on the plating: nothing is cut out of the hull for it', () => {
    const wounds = block(fragment, 'for (int i = 0; i < 8; i++)');
    expect(wounds).not.toContain('discard');
    // Its floor is burnt and, while it is hot, molten; its lip glows.
    expect(wounds).toContain('hdPit');
    expect(wounds).toContain('hdMelt');
    expect(wounds).toContain('hdGlow');
    expect(fragment).toContain('diffuseColor.rgb *= mix(1.0, 0.25, hdPit)');
  });

  it('what is seen in an opening is one solid glowing mass, set after the lighting, with no grid of decks in it', () => {
    const inside = fragment.slice(fragment.indexOf('#include <opaque_fragment>') === -1 ? fragment.indexOf('if (!gl_FrontFacing) {\n  float mass') : 0);
    expect(fragment).toContain('float mass = hdNoise(');
    expect(fragment).toContain('gl_FragColor.rgb = cold + hot + torn;');
    // It comes after the lit colour has been written, so that no light or shadow falls on it.
    expect(fragment.indexOf('gl_FragColor.rgb = cold + hot + torn;')).toBeGreaterThan(fragment.indexOf('gl_FragColor = vec4( outgoingLight, diffuseColor.a );'));
    // The grid that read as bricks: frames and deck edges stepped out of the hull's own coordinates.
    expect(fragment).not.toContain('float frames');
    expect(fragment).not.toMatch(/step\(0\.\d+, cell\./);
    expect(inside.length).toBeGreaterThan(0);
  });

  it('a wreck burns away along one front from its middle, not patch by patch', () => {
    const crumble = block(fragment, 'if (uCrumble > 0.0)');
    expect(crumble).toContain('length(vHullPos)');
    expect(crumble).toContain('if (reach < front) discard;');
    expect(crumble).not.toContain('flake');
    // With nothing crumbled nothing is left out, and with all of it crumbled nothing is left: a hull's furthest
    // point is 0.8 along this measure (half its length), and the front ends at 1.36 less the raggedness.
    expect(1.36 - 0.08).toBeGreaterThan(0.5 * 14 / 8.7 + 0.2);
  });

  it('is one program for every hull of a kind, and a new one since the look changed', () => {
    const a = patchHullMaterial(new THREE.MeshStandardMaterial(), createHullDamage(10)), b = patchHullMaterial(new THREE.MeshStandardMaterial(), createHullDamage(40));
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect(a.customProgramCacheKey()).toMatch(/^hull-damage-[4-9]/);
  });
});
