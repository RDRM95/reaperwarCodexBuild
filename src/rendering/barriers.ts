import * as THREE from 'three';
import { SCENE_COLOUR_GLSL, sceneDefines } from './sceneColour';
import { merge } from './geometry';
import { getShipTemplate, type BuiltShip } from './ships';

/** Copy opaque hull geometry only. Template geometry is shared by every ship
 * and must never be inflated, disposed or otherwise mutated by an effect. */
export function buildBarrierGeometry(built: BuiltShip): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  built.group.updateWorldMatrix(true, true);
  const inverse = built.group.matrixWorld.clone().invert();
  built.group.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !['hull', 'hullDark', 'plates', 'arms', 'accent', 'carapace'].includes(mesh.name)) return;
    parts.push(mesh.geometry.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
  });
  const geometry = merge(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-centre.x, -centre.y, -centre.z).scale(1.065, 1.065, 1.065).translate(centre.x, centre.y, centre.z);
  geometry.computeBoundingSphere();
  return geometry;
}

/** The colour of a kinetic barrier's shell, and of an energy shield's patch of light (pale blue-green: the atlas's HALOIMG-182). */
export const BARRIER_COLOUR = 0x79bbff, ENERGY_SHIELD_COLOUR = 0x9fe8f4;

/**
 * How much of an energy shield is lit at a point, up to a little over 1: `d` is how far the point is from the line
 * of the hit (from the hull's centre out through where it was struck) as a share of the hull's size, and `age` how
 * many seconds ago the hit was. A patch of light about the hit that widens, and a faint front running out ahead of
 * it; nothing far from the hit, where a kinetic barrier lights its whole shell. The shader below does the same sum.
 */
export function energyShieldLight(d: number, age: number, collapse = 0): number {
  const reach = 0.1 + Math.max(0, age) * 0.55;
  const u = d / reach, v = (d - reach) / 0.03;
  return Math.exp(-Math.min(u * u * 2.2, 60)) + 0.35 * Math.exp(-Math.min(v * v, 60)) + collapse * 0.3;
}

function shieldMaterial(hdr: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { colour: { value: new THREE.Color(BARRIER_COLOUR) }, opacity: { value: 0 }, impact: { value: new THREE.Vector3() }, age: { value: 0 }, extent: { value: 1 }, collapse: { value: 0 }, energy: { value: 0 } },
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){ vP=position; vN=normalize(normalMatrix*normal);
        vec4 mv=modelViewMatrix*vec4(position,1.0); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `${SCENE_COLOUR_GLSL}
      uniform vec3 colour; uniform float opacity; uniform vec3 impact;
      uniform float age; uniform float extent; uniform float collapse; uniform float energy;
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){
        // No pow() here: its result is undefined for a negative base, and on a graphics card that is "not a
        // number", which the bloom then spreads into a black square. Squares are taken by multiplying, and a
        // normal of no length is not normalised.
        vec3 n=vN/max(length(vN),0.00001), v=vV/max(length(vV),0.00001);
        float f=clamp(1.0-abs(dot(n,v)),0.0,1.0);
        float rim=f*f;
        float d=length(vP-impact)/max(extent,0.01);
        float t=(d-age*1.5)/0.035;
        float wave=exp(-min(t*t,60.0));
        vec2 q=abs(mod(vP.xz/max(extent,0.01)*28.0,vec2(1.0,1.732))-vec2(0.5,0.866));
        float hex=smoothstep(0.38,0.47,max(dot(q,vec2(0.866,0.5)),q.y));
        float alpha=opacity*(0.12+rim*0.65+wave*(0.35+hex*0.45)+collapse*0.25);
        vec3 lit=mix(colour,vec3(0.85,0.95,1.0),wave*0.65+collapse*0.25);
        // An energy shield (another setting's): no lattice and no shell. A patch of light about the hit that
        // widens and fades, a faint front ahead of it, and a shimmer across it; when it fails, the whole of it
        // flickers once. See energyShieldLight.
        // How far this point of the shield is from the line of the hit (the hull's centre out through where the
        // simulation put the hit, which is on its own measure of the hull and may stand off the model's).
        float far=length(impact);
        vec3 line=impact/max(far,0.00001);
        float off=length(vP-line*max(dot(vP,line),0.0))/max(extent,0.01);
        float reach=0.1+age*0.55;
        float u=off/reach, w=(off-reach)/0.03;
        float spread=exp(-min(u*u*2.2,60.0))+0.35*exp(-min(w*w,60.0))+collapse*0.3;
        float shimmer=0.8+0.2*sin(vP.x/max(extent,0.01)*90.0+age*40.0)*sin(vP.z/max(extent,0.01)*70.0-age*31.0);
        float glowAlpha=opacity*(spread*shimmer*(0.75+rim*0.5)+collapse*rim*0.3);
        vec3 glowLit=mix(colour,vec3(1.0),clamp(spread-0.55,0.0,1.0)*0.8);
        gl_FragColor=additiveOut(mix(lit,glowLit,energy),min(0.8,mix(alpha,glowAlpha,energy)));
      }`,
    defines: sceneDefines(hdr),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
}

interface Shell {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  source: THREE.Object3D;
  life: number;
  duration: number;
  strength: number;
}

/** One shell per affected ship, at most forty active shells, cached geometry
 * per hull class. Only actual damage/collapse events make shields visible. */
export class HullBarriers {
  /** Set before the first shell is made: the scene is drawn into the HDR target (bloom on). */
  hdr = false;
  readonly group = new THREE.Group();
  private cache = new Map<string, THREE.BufferGeometry>();
  private active = new Map<string, Shell>();
  private pool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  get activeCount(): number { return this.active.size; }
  get cachedClasses(): number { return this.cache.size; }

  /** `style`: a Mass Effect kinetic barrier's faceted shell (the default), or an energy shield's patch of light about the hit. */
  hit(id: string, classId: string, source: THREE.Object3D, position: THREE.Vector3, damage: number, collapse = false, style: 'kinetic' | 'energy' = 'kinetic'): void {
    if (!(damage > 0) && !collapse) return;
    let shell = this.active.get(id);
    if (!shell && this.active.size >= 40) return;
    let geometry = this.cache.get(classId);
    if (!geometry) { geometry = buildBarrierGeometry(getShipTemplate(classId)); this.cache.set(classId, geometry); }
    source.updateWorldMatrix(true, false);
    if (!shell) {
      const mesh = this.pool.pop() ?? new THREE.Mesh(geometry, shieldMaterial(this.hdr));
      mesh.geometry = geometry; mesh.matrixAutoUpdate = false; mesh.visible = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      shell = { mesh, source, life: 0, duration: 0, strength: 0 };
      this.active.set(id, shell);
    }
    shell.source = source;
    shell.duration = collapse ? 0.85 : 0.5;
    shell.life = shell.duration;
    shell.strength = Math.min(0.9, 0.35 + Math.sqrt(Math.max(0, damage)) / 100);
    const u = shell.mesh.material.uniforms;
    u.impact.value.copy(source.worldToLocal(position.clone()));
    u.extent.value = Math.max(0.1, geometry.boundingSphere!.radius * 2);
    u.collapse.value = collapse ? 1 : 0;
    u.energy.value = style === 'energy' ? 1 : 0;
    u.colour.value.setHex(style === 'energy' ? ENERGY_SHIELD_COLOUR : BARRIER_COLOUR);
    // An energy shield's light is where it was hit, so it may be brighter there than a shell lit all over.
    if (style === 'energy') shell.strength = Math.min(1, shell.strength * 1.5);
    shell.mesh.matrix.copy(source.matrixWorld);
  }

  update(dt: number): void {
    for (const [id, shell] of this.active) {
      shell.life -= Math.max(0, dt);
      if (shell.life <= 0 || !shell.source.parent) {
        shell.mesh.visible = false; this.group.remove(shell.mesh); this.pool.push(shell.mesh); this.active.delete(id);
        continue;
      }
      shell.source.updateWorldMatrix(true, false);
      shell.mesh.matrix.copy(shell.source.matrixWorld);
      const u = shell.mesh.material.uniforms;
      u.age.value = shell.duration - shell.life;
      u.opacity.value = shell.strength * Math.pow(shell.life / shell.duration, 0.8);
    }
  }

  clear(): void {
    for (const shell of this.active.values()) { shell.mesh.visible = false; this.group.remove(shell.mesh); this.pool.push(shell.mesh); }
    this.active.clear();
  }

  dispose(): void {
    this.clear();
    for (const mesh of this.pool) mesh.material.dispose();
    this.pool = [];
    for (const geometry of this.cache.values()) geometry.dispose();
    this.cache.clear();
  }
}
