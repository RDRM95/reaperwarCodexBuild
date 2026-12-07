import * as THREE from 'three';
import { SCENE_COLOUR_GLSL, sceneDefines } from './sceneColour';

/**
 * Drive plumes: the light a ship's drives throw astern of it.
 *
 * A drive was a lit disc in its nozzle and a round glow about it, and a ship at full thrust looked like one
 * standing still with its lamps on. Each drive now has a plume astern of it, a tapering body of light that is
 * longest and brightest at full thrust, a stub at idle and nearly nothing while the ship coasts.
 *
 * All of one ship's plumes are one mesh (one draw call), and every ship of one colour shares one material: the
 * thrust is the mesh's own and is handed to the material as the mesh is drawn.
 */
const SIDES = 8, RINGS = 4;
/** A plume's radius at the nozzle and its length at full thrust, as shares of the drive's glow. */
export const PLUME = { radius: 0.24, length: 2.8, idle: 0.2 } as const;

/**
 * The plumes of one ship: a cone astern of each of `nodes` (the hull's own frame, bow at +z), sized by `sizes`
 * (each drive's glow). Each vertex carries where its drive is and how far along the plume it lies, so that the
 * shader can draw the plume out with thrust.
 */
export function plumeGeometry(nodes: readonly THREE.Vector3[], sizes: readonly number[]): THREE.BufferGeometry {
  const position: number[] = [], base: number[] = [], along: number[] = [], index: number[] = [];
  nodes.forEach((node, n) => {
    const radius = sizes[n] * PLUME.radius, length = sizes[n] * PLUME.length, first = position.length / 3;
    for (let r = 0; r <= RINGS; r++) {
      const t = r / RINGS, taper = (1 - t) ** 1.4 * radius;
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2;
        // Where the vertex stands from its drive: across the plume, and astern by its share of the full length.
        position.push(Math.cos(a) * taper, Math.sin(a) * taper, -t * length);
        base.push(node.x, node.y, node.z);
        along.push(t);
      }
    }
    for (let r = 0; r < RINGS; r++) for (let s = 0; s < SIDES; s++) {
      const a = first + r * SIDES + s, b = first + r * SIDES + (s + 1) % SIDES, c = a + SIDES, d = b + SIDES;
      index.push(a, c, b, b, c, d);
    }
  });
  const g = new THREE.BufferGeometry();
  // `position` holds the offset from the drive; the drive's own place is `aBase`. The shader adds them.
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.setIndex(index);
  return g;
}

/** How long a plume is drawn for a thrust of 0 to 1, as a share of its full length: a stub at idle, all of it at full. Pure. */
export function plumeReach(thrust: number): number {
  const t = Math.max(0, Math.min(1, thrust));
  return PLUME.idle + (1 - PLUME.idle) * t;
}

/** How bright a plume is drawn for a thrust of 0 to 1: nearly nothing coasting, full at full thrust. Pure. */
export function plumeLight(thrust: number): number {
  const t = Math.max(0, Math.min(1, thrust));
  return 0.08 + 0.92 * Math.sqrt(t);
}

export function plumeMaterial(colour: number, hdr: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColour: { value: new THREE.Color(colour) }, uReach: { value: 1 }, uLight: { value: 1 }, uTime: { value: 0 } },
    defines: sceneDefines(hdr),
    vertexShader: `
      attribute vec3 aBase; attribute float aAlong;
      uniform float uReach; uniform float uTime;
      varying float vAlong;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vAlong = aAlong;
        // Drawn out with thrust, and never quite still: the far end shivers.
        float shiver = 1.0 + 0.05 * aAlong * sin(uTime * 37.0 + aBase.x * 11.0 + aBase.y * 7.0);
        vec3 at = aBase + vec3(position.xy, position.z * uReach * shiver);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${SCENE_COLOUR_GLSL}
      uniform vec3 uColour; uniform float uLight;
      varying float vAlong;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        float fade = clamp(1.0 - vAlong, 0.0, 1.0);
        // Brightest and whitest at the nozzle, the drive's own colour along its length, nothing at its end.
        float body = fade * fade * uLight;
        vec3 rgb = mix(uColour, vec3(1.0), 0.55 * fade * fade * fade);
        gl_FragColor = additiveOut(rgb, body * 0.9);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

/**
 * One ship's plume mesh. Its thrust is set on `userData.thrust` (0 to 1) and handed to the shared material as the
 * mesh is drawn, with the time for the shiver.
 */
export function buildPlume(nodes: readonly THREE.Vector3[], sizes: readonly number[], material: THREE.ShaderMaterial, clock: { seconds: number }): THREE.Mesh {
  const mesh = new THREE.Mesh(plumeGeometry(nodes, sizes), material);
  mesh.name = 'plume';
  mesh.userData.thrust = 0.5;
  // Its vertices are placed by the shader: its own bounds are of the offsets alone.
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => {
    material.uniforms.uReach.value = plumeReach(mesh.userData.thrust as number);
    material.uniforms.uLight.value = plumeLight(mesh.userData.thrust as number) * ((mesh.userData.fade as number | undefined) ?? 1);
    material.uniforms.uTime.value = clock.seconds;
    material.uniformsNeedUpdate = true;
  };
  return mesh;
}
