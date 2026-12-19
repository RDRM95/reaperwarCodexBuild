import * as THREE from 'three';
import { SCENE_COLOUR_GLSL, sceneDefines } from './sceneColour';
import type { Environment } from '@/simulation/types';
import { Rng } from '@/core/rng';

/**
 * Space environments: procedural starfield, galaxy band, a planet with a
 * shader atmosphere, moon and sun. No external textures: everything is
 * generated at load time on a canvas or in shaders.
 */

function noiseCanvas(size: number, seed: number, paint: (ctx: CanvasRenderingContext2D, rng: Rng, size: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size / 2;
  const ctx = canvas.getContext('2d')!;
  paint(ctx, new Rng(seed), size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Value-noise helper for the planet painter. */
function makeNoise(rng: Rng, n = 64): (x: number, y: number) => number {
  const grid = new Float32Array(n * n);
  for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
  const g = (x: number, y: number) => grid[((y % n) + n) % n * n + (((x % n) + n) % n)];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = g(xi, yi);
    const b = g(xi + 1, yi);
    const c = g(xi, yi + 1);
    const d = g(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

function fbm(noise: (x: number, y: number) => number, x: number, y: number, octaves = 5): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise(x * f, y * f);
    amp *= 0.5;
    f *= 2.03;
  }
  return v;
}

export interface PlanetStyle {
  ocean: [number, number, number];
  land: [number, number, number];
  landHigh: [number, number, number];
  ice: [number, number, number];
  atmosphere: number;
  cloudiness: number;
  seaLevel: number;
  seed: number;
}

export const PLANET_STYLES: Record<string, PlanetStyle> = {
  earth: { ocean: [12, 38, 92], land: [52, 82, 40], landHigh: [128, 110, 78], ice: [225, 232, 240], atmosphere: 0x5aa4ff, cloudiness: 0.38, seaLevel: 0.5, seed: 7 },
  palaven: { ocean: [40, 70, 95], land: [150, 135, 100], landHigh: [200, 190, 160], ice: [230, 230, 220], atmosphere: 0xa0c8ff, cloudiness: 0.35, seaLevel: 0.46, seed: 19 },
  thessia: { ocean: [30, 60, 120], land: [90, 110, 120], landHigh: [170, 170, 190], ice: [235, 235, 245], atmosphere: 0x9fb0ff, cloudiness: 0.5, seaLevel: 0.52, seed: 31 },
  rannoch: { ocean: [60, 70, 80], land: [160, 120, 80], landHigh: [210, 180, 130], ice: [220, 215, 200], atmosphere: 0xffc890, cloudiness: 0.2, seaLevel: 0.3, seed: 43 },
  pluto: { ocean: [40, 45, 52], land: [95, 102, 115], landHigh: [160, 162, 170], ice: [195, 204, 218], atmosphere: 0x6688aa, cloudiness: 0, seaLevel: 0.2, seed: 71 },
  // Sur'Kesh: humid jungle world — shallow green seas, dense dark-green lowlands, misty highlands.
  surkesh: { ocean: [18, 70, 80], land: [40, 90, 44], landHigh: [120, 140, 90], ice: [225, 235, 225], atmosphere: 0x6fc0a8, cloudiness: 0.4, seaLevel: 0.44, seed: 57 },
  // The other bodies of Sol, for a battle across the system. Likenesses in colour only: the surface is the same
  // generated relief as any world's, so Jupiter and Saturn have no bands and Luna no maria.
  luna: { ocean: [72, 72, 74], land: [126, 126, 124], landHigh: [176, 176, 172], ice: [198, 198, 196], atmosphere: 0x0c0c0e, cloudiness: 0, seaLevel: 0.36, seed: 83 },
  mars: { ocean: [112, 58, 38], land: [164, 86, 54], landHigh: [200, 134, 96], ice: [236, 226, 216], atmosphere: 0xd29a6a, cloudiness: 0.03, seaLevel: 0.22, seed: 91 },
  jupiter: { ocean: [150, 108, 78], land: [204, 168, 128], landHigh: [228, 204, 170], ice: [236, 226, 206], atmosphere: 0xe2c090, cloudiness: 0.62, seaLevel: 0.5, seed: 97 },
  saturn: { ocean: [176, 150, 104], land: [214, 194, 146], landHigh: [232, 218, 180], ice: [240, 232, 208], atmosphere: 0xe8d8a0, cloudiness: 0.55, seaLevel: 0.5, seed: 101 },
};

/**
 * A body as a place of a system battle shows it: at its true size and at its true distance below the fighting,
 * or, where that is further than the camera can see (a gas giant from among its moons, a moon from its planet),
 * brought in to SKY_REACH with its size reduced by the same share, so that it fills the sky by exactly as much.
 * Lengths in kilometres in, scene units out (ten to the kilometre).
 */
export const SKY_REACH = 380_000;
export function apparent(radiusKm: number, distanceKm: number): { radius: number; distance: number } {
  const radius = radiusKm * 10, distance = distanceKm * 10;
  if (distance <= SKY_REACH) return { radius, distance };
  const k = SKY_REACH / distance;
  return { radius: radius * k, distance: SKY_REACH };
}

/** What each place of the Sol battle has in its sky: its own body under it, and its companion body, by true size and distance. */
const SITE_SKIES: Record<string, { label: string; under?: { style: string; radiusKm: number; altitudeKm: number; rings?: boolean }; beside?: { style: string; radiusKm: number; distanceKm: number } }> = {
  earth: { label: 'Earth orbit', under: { style: 'earth', radiusKm: 6_371, altitudeKm: 2_000 }, beside: { style: 'luna', radiusKm: 1_737, distanceKm: 384_400 } },
  luna: { label: 'Luna', under: { style: 'luna', radiusKm: 1_737, altitudeKm: 600 }, beside: { style: 'earth', radiusKm: 6_371, distanceKm: 384_400 } },
  mars: { label: 'Mars', under: { style: 'mars', radiusKm: 3_390, altitudeKm: 900 } },
  jupiter: { label: 'Jupiter', under: { style: 'jupiter', radiusKm: 69_911, altitudeKm: 180_000 } },
  saturn: { label: 'Saturn', under: { style: 'saturn', radiusKm: 58_232, altitudeKm: 150_000, rings: true } },
  charon: { label: 'Charon Relay', beside: { style: 'pluto', radiusKm: 1_188, distanceKm: 19_591 } },
};

export function makePlanetTexture(style: PlanetStyle, size = 1024): THREE.CanvasTexture {
  return noiseCanvas(size, style.seed, (ctx, rng, w) => {
    const h = w / 2;
    const noise = makeNoise(rng, 96);
    const noise2 = makeNoise(rng.fork('clouds'), 64);
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      const lat = (y / Math.max(1, h - 1) - 0.5) * 2; // -1..1
      const polar = Math.pow(Math.abs(lat), 6);
      for (let x = 0; x < w; x++) {
        // Wrap horizontally by sampling in a cylinder.
        const u = x / w;
        const ring = Math.cos(lat * Math.PI / 2);
        const nx = Math.cos(u * Math.PI * 2) * 3 * ring + 10;
        const ny = Math.sin(u * Math.PI * 2) * 3 * ring + 10;
        const e = fbm(noise, nx + lat * 4, ny + lat * 7, 6) + 0.1 * fbm(noise, nx * 4, ny * 4, 3);
        const i = (y * w + x) * 4;
        let r: number, g: number, b: number;
        if (e < style.seaLevel) {
          const depth = (style.seaLevel - e) / style.seaLevel;
          r = style.ocean[0] * (1 - depth * 0.5);
          g = style.ocean[1] * (1 - depth * 0.4);
          b = style.ocean[2] * (1 - depth * 0.25);
        } else {
          const t = Math.min(1, (e - style.seaLevel) / (1 - style.seaLevel) * 2.2);
          r = style.land[0] + (style.landHigh[0] - style.land[0]) * t;
          g = style.land[1] + (style.landHigh[1] - style.land[1]) * t;
          b = style.land[2] + (style.landHigh[2] - style.land[2]) * t;
          // Coastal brightening.
          if (t < 0.08) {
            r = r * 0.7 + 150 * 0.3;
            g = g * 0.7 + 140 * 0.3;
            b = b * 0.7 + 100 * 0.3;
          }
        }
        // Ice caps.
        const iceMix = Math.min(1, Math.max(0, (polar - 0.25) * 3 + (e - 0.5) * 0.5));
        r = r + (style.ice[0] - r) * iceMix;
        g = g + (style.ice[1] - g) * iceMix;
        b = b + (style.ice[2] - b) * iceMix;
        // Clouds.
        const c = fbm(noise2, nx * 1.7 + 3, ny * 1.7 + lat * 5, 5);
        const cloud = Math.max(0, (c - (1 - style.cloudiness)) / style.cloudiness);
        const cm = Math.min(0.85, cloud * 1.2);
        r = r + (225 - r) * cm;
        g = g + (228 - g) * cm;
        b = b + (234 - b) * cm;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

/** A planetary surface receives sunlight, not the camera-relative studio fill
 * used to keep metallic ships legible. Its day/night boundary stays fixed as
 * the spectator camera moves. Cloud alpha uses the same solar shading. */
function planetSurfaceMaterial(map: THREE.Texture, sunDirection: THREE.Vector3, opacity = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, sunDirection: { value: sunDirection.clone().normalize() }, opacity: { value: opacity } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying vec3 vWorldNormal;
      void main(){
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D map; uniform vec3 sunDirection; uniform float opacity;
      varying vec2 vUv; varying vec3 vWorldNormal;
      void main(){
        #include <logdepthbuf_fragment>
        vec4 albedo = texture2D(map, vUv);
        float alpha = albedo.a * opacity;
        if(alpha < 0.015) discard;
        float daylight = max(0.0, dot(normalize(vWorldNormal), sunDirection));
        vec3 irradiance = vec3(0.008, 0.012, 0.020) + vec3(1.12, 1.06, 0.98) * daylight;
        gl_FragColor = vec4(albedo.rgb * irradiance, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
}

const ATMOSPHERE_VERT = `
uniform vec3 sunDirection;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vSun;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  vSun = normalize((viewMatrix * vec4(sunDirection, 0.0)).xyz);
  gl_Position = projectionMatrix * mv;
}`;
const ATMOSPHERE_FRAG = `
${SCENE_COLOUR_GLSL}
uniform vec3 color;
uniform float strength;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vSun;
void main(){
  float horizon = clamp(1.0 - dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
  float limb = pow(max(horizon, 0.0), 2.6);
  float day = smoothstep(-0.25, 0.48, dot(normalize(vNormal), normalize(vSun)));
  float forward = pow(max(0.0, dot(normalize(vSun), normalize(vView))), 12.0);
  // No wide veil over the planet: scattering stays confined to its sunlit limb.
  float density = limb * (0.025 + 0.46 * day + 0.055 * forward) * strength;
  vec3 scattering = color * vec3(0.72, 0.86, 1.12) * (0.75 + 0.25 * forward);
  gl_FragColor = additiveOut(scattering, clamp(density, 0.0, 0.75));
}`;

export function makeAtmosphere(radius: number, color: number, sunDirection = new THREE.Vector3(0.55, 0.35, -0.75), strength = 1, hdr = false): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, sunDirection: { value: sunDirection.clone().normalize() }, strength: { value: strength } },
    vertexShader: ATMOSPHERE_VERT,
    fragmentShader: ATMOSPHERE_FRAG,
    defines: sceneDefines(hdr),
    transparent: true,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.012, 96, 64), mat);
  m.renderOrder = -1;
  return m;
}

export function makeStarfield(count = 6000, radius = 180_000, hdr = false): THREE.Points {
  const rng = new Rng('stars');
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rng.next() * 2 - 1;
    const th = rng.next() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    // Concentrate some stars along a galactic band.
    const band = rng.chance(0.35);
    let y = u;
    if (band) y = u * 0.25 + rng.gaussian(0, 0.08);
    pos[i * 3] = r * Math.cos(th) * radius;
    pos[i * 3 + 1] = y * radius;
    pos[i * 3 + 2] = r * Math.sin(th) * radius;
    const t = rng.next();
    const warm = t < 0.3;
    const c = new THREE.Color().setHSL(warm ? 0.08 : 0.6, warm ? 0.5 : 0.25, 0.75 + rng.next() * 0.25);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    sizes[i] = rng.chance(0.03) ? 3.5 : rng.chance(0.2) ? 2.0 : 1.2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { pixelRatio: { value: 1 } },
    vertexShader: `
      attribute float size; attribute vec3 color; varying vec3 vColor; uniform float pixelRatio;
      void main(){ vColor = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * pixelRatio; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${SCENE_COLOUR_GLSL}
      varying vec3 vColor;
      void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); float a = smoothstep(0.5, 0.1, d); gl_FragColor = blendedOut(vColor, a); }`,
    defines: sceneDefines(hdr),
    transparent: true,
    depthWrite: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'starfield';
  return pts;
}

/**
 * The sky behind everything: the galaxy's band with its dust lanes and its bright core, and two faint clouds of
 * gas, on a huge sphere.
 *
 * The noise is read by the way each point of the sky faces, not by its place on the map the sphere is wrapped
 * in. (Read by the map, the picture was stretched toward the sphere's poles and showed as long streaks down the
 * sky; and it had a seam.)
 */
export function makeGalaxyBand(radius = 170_000): THREE.Mesh {
  const W = 1024, H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rng = new Rng('galaxy');
  const noise = makeNoise(rng, 48);
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const sky = paintSky(noise);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * Math.PI * 2;
      const [r, g, b] = sky(cl * Math.cos(lon), sl, cl * Math.sin(lon));
      const i = (y * W + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.rotation.z = 0.5;
  m.rotation.x = 0.2;
  m.renderOrder = -10;
  return m;
}

/**
 * The colour of the sky (0 to 255 a channel) in the direction (x, y, z), of length one, with the galaxy's band
 * round the sphere's own equator. Pure, given the noise, so that it can be tested without a canvas.
 */
export function paintSky(noise: (x: number, y: number) => number): (x: number, y: number, z: number) => [number, number, number] {
  // Three readings of flat noise, one for each pair of axes: a cloud with no grain toward any pole.
  const cloud = (x: number, y: number, z: number, scale: number, shift: number, octaves: number): number =>
    (fbm(noise, x * scale + shift, y * scale + shift * 0.7, octaves) + fbm(noise, y * scale + shift * 1.3, z * scale + shift * 0.4, octaves) + fbm(noise, z * scale + shift * 0.9, x * scale + shift * 1.7, octaves)) / 3;
  const step = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Where the galaxy's core lies along the band.
  const coreX = Math.cos(1.1), coreZ = Math.sin(1.1);
  return (x, y, z) => {
    const lon = Math.atan2(z, x);
    const fine = Math.min(1, Math.max(0, (cloud(x, y, z, 3.4, 5, 5) - 0.48) * 3.2 + 0.5));
    const band = Math.exp(-((y * 4.4 + 0.14 * Math.sin(lon * 2)) ** 2));
    const lanes = step(0.49, 0.6, cloud(x, y, z, 6.2, 31, 4)) * band;
    const core = band * Math.exp(-(1 - (x * coreX + z * coreZ)) / 0.3);
    const lum = band * (0.22 + 0.78 * fine) * (1 - 0.8 * lanes);
    const warm = core * (0.45 + 0.55 * fine) * (1 - 0.6 * lanes);
    // Two clouds of gas off the band: one blue-green, one red-violet, both faint.
    const teal = step(0.5, 0.62, cloud(x, y, z, 1.4, 57, 3)) * (0.35 + 0.65 * fine) * (1 - 0.6 * band);
    const rose = step(0.51, 0.64, cloud(x, y, z, 1.7, 83, 3)) * (0.35 + 0.65 * fine) * (1 - 0.6 * band);
    return [
      Math.min(255, 62 * lum + 96 * warm + 5 * teal + 36 * rose),
      Math.min(255, 66 * lum + 80 * warm + 24 * teal + 9 * rose),
      Math.min(255, 104 * lum + 62 * warm + 32 * teal + 30 * rose),
    ];
  };
}

/**
 * The Citadel: Presidium ring (7.2 km diameter, canon) and five wards
 * (~44 km long, canon), built at render scale. Original procedural model.
 */
export function makeCitadel(): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.5, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a4250, metalness: 0.6, roughness: 0.5 });
  const lights = new THREE.MeshStandardMaterial({ color: 0xcfe4ff, emissive: 0x9fc8ff, emissiveIntensity: 1.8 });
  const ringR = 36; // 3.6 km radius
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 5, 10, 48), hull);
  g.add(ring);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(ringR, 5.4, 10, 48, Math.PI * 2), lights);
  inner.scale.set(1, 1, 0.2);
  g.add(inner);
  const hubGeo = new THREE.CylinderGeometry(ringR * 0.55, ringR * 0.55, 3, 32, 1, true);
  hubGeo.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(hubGeo, dark));
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4, 40, 10), hull);
  tower.rotation.x = Math.PI / 2;
  tower.position.set(0, 0, 20);
  g.add(tower);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const ward = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(22, 9, 440), hull);
    body.position.set(0, 0, 220 + ringR * 0.6);
    ward.add(body);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(23, 1.2, 420), dark);
    plate.position.set(0, 5, 230 + ringR * 0.6);
    ward.add(plate);
    // Ward lights: city grid on the inner face.
    for (let j = 0; j < 14; j++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(16, 0.4, 8), lights);
      strip.position.set(0, -4.8, 60 + ringR * 0.6 + j * 28);
      ward.add(strip);
    }
    // Wards attach at the ring and open outward (partially open Citadel).
    ward.position.set(Math.cos(a) * ringR, Math.sin(a) * ringR, 0);
    ward.rotation.z = a + Math.PI / 2;
    ward.rotation.x = -0.18;
    g.add(ward);
  }
  g.name = 'citadel';
  return g;
}

/** Procedural mass relay, positioned off the main fleet approach corridor. */
export function makeCharonRelay(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'charon-mass-relay';
  const hull = new THREE.MeshStandardMaterial({
    color: 0x647a90, metalness: 0.86, roughness: 0.3,
  });
  const edges = new THREE.MeshStandardMaterial({
    color: 0x1c334b, metalness: 0.78, roughness: 0.35,
  });
  const light = new THREE.MeshBasicMaterial({
    color: 0x70c4ff, transparent: true, opacity: 0.68, depthWrite: false,
  });
  const mainY = new THREE.Vector3(0, 1, 0);
  const bar = (a: [number,number,number], b: [number,number,number], thickness: number,
    material: THREE.Material): void => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const offset = end.clone().sub(start);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(thickness * 0.85, thickness,
      offset.length(), 8), material);
    beam.position.copy(start).add(end).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(mainY, offset.normalize());
    g.add(beam);
  };
  for (const sign of [-1, 1]) {
    // Split, hooked relay arms around the blue field core.
    bar([sign*35,-260,-4],[sign*98,-95,0],17,hull);
    bar([sign*98,-95,0],[sign*126,75,0],19,hull);
    bar([sign*126,75,0],[sign*67,258,-6],13,hull);
    bar([sign*73,-184,0],[sign*118,-70,0],8,edges);
    bar([sign*118,-70,0],[sign*145,100,0],7,edges);
    for (const y of [-130, 0, 135]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(27, 42, 25),edges);
      plate.position.set(sign * (110 + Math.abs(y) * .08),y,0);
      plate.rotation.z=sign*0.28;
      g.add(plate);
    }
  }
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(25,2),
    new THREE.MeshBasicMaterial({color:0x83d5ff,transparent:true,opacity:.68,depthWrite:false}));
  g.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(55,3.8,8,56), light);
  g.add(ring);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(31,1.8,6,48),light);
  innerRing.rotation.y = Math.PI/5;
  g.add(innerRing);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(22,370,25),hull);
  spine.position.z=-49;
  g.add(spine);
  return g;
}


export interface EnvironmentBuild {
  group: THREE.Group;
  sunDirection: THREE.Vector3;
  /** Camera-relative objects that must follow the camera (skybox etc.). */
  skyObjects: THREE.Object3D[];
  planet?: THREE.Mesh;
  name: string;
}

/**
 * Build an environment. Planet radii are compressed (Earth drawn at 1/3 real
 * scale, placed so it fills the lower sky from a low-orbit battle) — this is
 * a visual choice, not a simulation value.
 */
/** `hdr`: the scene is drawn into the HDR target (bloom on), so hand-written shaders convert their colours. */
/** `site`: the place of a system battle this is (system/sol.ts), whose bodies are then shown at their true sizes. */
export function buildEnvironment(env: Environment, hdr = false, site?: string): EnvironmentBuild {
  const group = new THREE.Group();
  const sky: THREE.Object3D[] = [];
  const stars = makeStarfield(undefined, undefined, hdr);
  const band = makeGalaxyBand();
  sky.push(stars, band);
  group.add(stars, band);

  const sunDirection = new THREE.Vector3(0.55, 0.35, -0.75).normalize();
  let planet: THREE.Mesh | undefined;
  let name = 'Deep space';

  const addPlanet = (style: PlanetStyle, radius: number, position: THREE.Vector3, label: string, moon?: boolean, detail = 1024) => {
    const tex = makePlanetTexture(style, detail);
    const mat = planetSurfaceMaterial(tex, sunDirection);
    mat.transparent = false;
    mat.depthWrite = true;
    const p = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64), mat);
    p.position.copy(position);
    p.rotation.set(0, 1.2, 1.1);
    p.name = 'planet';
    group.add(p);
    const atm = makeAtmosphere(radius, style.atmosphere, sunDirection, 1, hdr);
    atm.position.copy(position);
    group.add(atm);
    planet = p;
    name = label;
    if (moon) {
      const mg = new THREE.MeshStandardMaterial({ color: 0x9a9a98, roughness: 1 });
      const m = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.27, 32, 24), mg);
      m.position.copy(position).add(new THREE.Vector3(radius * 4.5, radius * 1.4, -radius * 3.5));
      group.add(m);
    }
  };

  const place = site ? SITE_SKIES[site] : undefined;
  if (place) {
    // Its own body, straight under the fighting and a little ahead, so that its limb crosses the picture.
    if (place.under) {
      const a = apparent(place.under.radiusKm, place.under.radiusKm + place.under.altitudeKm);
      const down = new THREE.Vector3(0, -0.97, 0.24).normalize();
      // At its true size a world is three times as large in the picture as the backdrop worlds are: twice the detail.
      addPlanet(PLANET_STYLES[place.under.style], a.radius, down.clone().multiplyScalar(a.distance), place.label, false, 2048);
      if (place.under.rings) {
        // Saturn's rings, from 1.24 to 2.27 of its radius, as one pale translucent band.
        const rings = new THREE.Mesh(new THREE.RingGeometry(a.radius * 1.24, a.radius * 2.27, 128, 1),
          new THREE.MeshBasicMaterial({ color: 0xcdbb8c, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }));
        rings.position.copy(down).multiplyScalar(a.distance);
        rings.rotation.set(Math.PI / 2 - 0.47, 0, 0.3);
        group.add(rings);
      }
    }
    if (place.beside) {
      const a = apparent(place.beside.radiusKm, place.beside.distanceKm);
      const style = PLANET_STYLES[place.beside.style];
      const m = new THREE.Mesh(new THREE.SphereGeometry(a.radius, 48, 32), planetSurfaceMaterial(makePlanetTexture(style, 512), sunDirection));
      m.position.copy(new THREE.Vector3(0.62, 0.22, -0.75).normalize()).multiplyScalar(a.distance);
      m.name = 'companion';
      group.add(m);
    }
    if (site === 'charon') {
      // The relay itself, where the fighting is.
      const relay = makeCharonRelay();
      relay.position.set(1250, 220, -1650);
      relay.rotation.set(0.16, 0.42, -0.1);
      group.add(relay);
    }
    name = place.label;
  }
  switch (place ? 'deep_space' : env) {
    case 'earth_orbit':
      addPlanet(PLANET_STYLES.earth, 21_000, new THREE.Vector3(0, -24_500, 6_000), 'Earth orbit', true);
      break;
    case 'palaven_orbit':
      addPlanet(PLANET_STYLES.palaven, 19_000, new THREE.Vector3(2_000, -22_500, 4_000), 'Palaven orbit', true);
      break;
    case 'thessia_orbit':
      addPlanet(PLANET_STYLES.thessia, 20_000, new THREE.Vector3(-3_000, -23_500, 5_000), 'Thessia orbit');
      break;
    case 'rannoch_orbit':
      addPlanet(PLANET_STYLES.rannoch, 18_000, new THREE.Vector3(0, -21_500, 7_000), 'Rannoch orbit');
      break;
    case 'surkesh_orbit':
      addPlanet(PLANET_STYLES.surkesh, 19_500, new THREE.Vector3(1_500, -23_000, 5_500), 'Sur’Kesh orbit', true);
      break;
    case 'citadel': {
      const citadel = makeCitadel();
      citadel.position.set(-520, -120, 260);
      citadel.rotation.set(0.5, 0.9, 0.2);
      group.add(citadel);
      // Serpent Nebula haze.
      const haze = new THREE.Mesh(new THREE.SphereGeometry(150_000, 24, 12), new THREE.MeshBasicMaterial({ color: 0x5a3a8a, side: THREE.BackSide, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
      haze.renderOrder = -9;
      group.add(haze);
      sky.push(haze);
      name = 'The Citadel, Serpent Nebula';
      break;
    }
    case 'relay': {
      const relay = makeCharonRelay();
      relay.position.set(1250, 220, -1650);
      relay.rotation.set(0.16, 0.42, -0.1);
      group.add(relay);
      addPlanet(PLANET_STYLES.pluto, 2300, new THREE.Vector3(7200, -3400, -9800), 'Charon Relay / Pluto');
      break;
    }
    case 'deep_space':
      break;
  }

  // The sun, far along the way to it: a small hard core, a glow that falls away fast, and fine rays. (It was a
  // glow that fell away slowly, which the picture showed as a flat pale disc.)
  const sunCanvas = document.createElement('canvas');
  sunCanvas.width = sunCanvas.height = 512;
  const sctx = sunCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  grad.addColorStop(0, 'rgba(255,255,250,1)');
  grad.addColorStop(0.03, 'rgba(255,252,240,1)');
  grad.addColorStop(0.07, 'rgba(255,236,190,0.5)');
  grad.addColorStop(0.16, 'rgba(255,214,150,0.14)');
  grad.addColorStop(0.4, 'rgba(255,200,130,0.035)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 512, 512);
  sctx.globalCompositeOperation = 'lighter';
  for (const [angle, reach, strength] of [[0, 250, 0.5], [Math.PI / 2, 250, 0.5], [Math.PI / 4, 120, 0.16], [-Math.PI / 4, 120, 0.16]] as const) {
    sctx.save();
    sctx.translate(256, 256);
    sctx.rotate(angle);
    for (const [thick, share] of [[2, 1], [9, 0.22]] as const) {
      const ray = sctx.createLinearGradient(-reach, 0, reach, 0);
      ray.addColorStop(0, 'rgba(255,236,200,0)');
      ray.addColorStop(0.5, `rgba(255,244,220,${strength * share})`);
      ray.addColorStop(1, 'rgba(255,236,200,0)');
      sctx.fillStyle = ray;
      sctx.fillRect(-reach, -thick / 2, reach * 2, thick);
    }
    sctx.restore();
  }
  const sunTex = new THREE.CanvasTexture(sunCanvas);
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sun.position.copy(sunDirection).multiplyScalar(150_000);
  sun.scale.setScalar(34_000);
  sun.name = 'sun';
  group.add(sun);
  sky.push(sun);

  return { group, sunDirection, skyObjects: sky, planet, name };
}

/** Release all procedural landmark/sky GPU resources between redeployments.
 * Materials/geometries are often shared by dozens of relay/Citadel meshes,
 * so every distinct resource is disposed exactly once.
 */
export function disposeEnvironment(env: EnvironmentBuild): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  env.group.traverse((node) => {
    const renderable = node as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    // Three.js sprites may share the engine's global quad geometry.
    // Only dispose the geometries this environment created itself.
    if (!(node as THREE.Sprite).isSprite && renderable.geometry) geometries.add(renderable.geometry);
    const candidates = renderable.material === undefined ? []
      : Array.isArray(renderable.material) ? renderable.material : [renderable.material];
    for (const material of candidates) {
      if (materials.has(material)) continue;
      materials.add(material);
      if ((material as THREE.ShaderMaterial).isShaderMaterial) {
        for (const uniform of Object.values((material as THREE.ShaderMaterial).uniforms)) {
          const texture = uniform.value as THREE.Texture | null;
          if (texture?.isTexture) textures.add(texture);
        }
      }
      for (const property of Object.values(material)) {
        const texture = property as THREE.Texture | null;
        if (texture && texture.isTexture) textures.add(texture);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}
