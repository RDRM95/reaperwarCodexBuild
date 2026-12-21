import { PROJECTOR_CORE, RAIL_STREAK, SIGNATURE_LOOKS, explosionSize, explosionSmoke, impactSize, impactSparks, macRound, missileAge, plasmaBoltSize, plasmaTorpedoSize,
  pointDefenceBrightness, projectorProfile, pulseLit, tracerColour, tracerShown, tracerSize, type SignatureLook } from './visualWeight';
import * as THREE from 'three';
import type { WeaponSignature } from '@/data/types';
import { Rng } from '@/core/rng';
import { KM } from './geometry';
import { ENERGY_SHIELD_COLOUR, HullBarriers } from './barriers';
import { breakupVelocity } from './breakup';
import { FragmentBatch, SparkBatch } from './effectBatches';
import { NuclearDetonations, planDetonation, type DetonationMoment } from './nuclear';
import { Wrecks } from './wrecks';

/**
 * Pooled visual effects: tracer projectiles, beams, impact flashes, barrier
 * shimmer, explosions (sprite bursts + debris) and point-defence laser
 * flashes. Everything is driven from simulation events and state, so the
 * visuals never disagree with the results.
 */

function radialTexture(inner: string, mid: string, outer: string, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.12, mid);
  g.addColorStop(0.45, outer.replace(/[\d.]+\)$/, '0.18)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

interface Spark {
  /** Which batch draws it: one per texture, plus one that ignores depth. */
  batch: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  /** Linear colour. */
  r: number; g: number; b: number;
}

/** A generic debris fragment, drawn through an instanced batch of its shape. */
interface Fragment {
  shape: number;
  pos: THREE.Vector3;
  rotation: THREE.Euler;
  scale: number;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/** Loose plating in flight at once: past this a new piece is not thrown. */
const MAX_FRAGMENTS = 700;

/**
 * How long a piercing round's lance is drawn: `full` at most, and no longer than the way the round has flown
 * (`speed` in render units a second; its age is read from what is left of the life it was fired with).
 */
/** A round of this calibre (its damage) or more leaves a wake; its length in lengths of the round; and the blue of a mass effect field. */
export const WAKE_CALIBRE = 120, WAKE_LENGTHS = 7, EEZO_BLUE = 0x4f9dff;
/** Seconds over which a round at the end of its flight thins to nothing. */
export const ROUND_FADE_SECONDS = 0.35;

export function railStreak(full: number, speed: number, ttl: number | undefined, weapon: { range?: number; projectileSpeed?: number }): number {
  if (ttl === undefined || !weapon.range || !weapon.projectileSpeed) return full;
  const flown = Math.max(0, (weapon.range * 1.6) / weapon.projectileSpeed + 0.5 - ttl) * speed;
  return Math.max(0.05, Math.min(full, flown));
}

/**
 * The shape a round in flight is drawn as: a bolt one unit long and a tenth across, pointed ahead (+z) with its
 * widest part a fifth of the way back from its point and a long tail drawn to nothing. (It was a square stick.)
 */
export function boltGeometry(): THREE.BufferGeometry {
  const w = 0.05, shoulder = 0.3;
  const position = new Float32Array([0, 0, 0.5, w, 0, shoulder, 0, w, shoulder, -w, 0, shoulder, 0, -w, shoulder, 0, 0, -0.5]);
  const index = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A missile's point of light: its radius in render units, its scale at a distance, and the widest it is drawn as an angle (radians). */
const MISSILE_RADIUS = 0.12, MISSILE_SCALE = 2.2, MISSILE_ANGLE = 0.006;
/** The scale a missile is drawn at from `distance` away (render units): never wider than MISSILE_ANGLE. */
export function missileScale(distance: number): number {
  return Math.min(MISSILE_SCALE, Math.max(0.02, (distance * MISSILE_ANGLE) / MISSILE_RADIUS));
}

/**
 * How a beam is drawn: the Reapers' red, the Collectors' yellow, a Thanix gun's blue; a Covenant energy projector's
 * heavy white and violet, or a pulse laser's thin strobing blue-white.
 */
export type BeamLook = 'thanix' | 'reaper_beam' | 'collector' | 'energy_projector' | 'pulse_laser';

/** A beam to draw. `age` and `left` (seconds since it began, seconds of it remaining) shape an energy projector's; `serial` tells one pulse laser from the next. */
export interface BeamDraw { start: THREE.Vector3; end: THREE.Vector3; kind: BeamLook; intensity: number; age?: number; left?: number; serial?: number;
  /** The beam strikes nothing where it ends (it goes on past): no splash is drawn there. */
  open?: boolean;
  /** It thins to nothing over its last quarter: a stream going off into space. */
  taper?: boolean;
  /** No light at where it starts: the stream has left the gun and this is the last of it on its way. */
  loose?: boolean }

/** Slugs of brighter metal drawn running down a Reaper's stream at once, and how many times a second each runs its length. */
export const STREAM_SLUGS = 5, STREAM_RUNS = 2.4;
const STREAM_HOT = linear(0xffb070), STREAM_CORE = linear(0xfff0d8);

/** What a round or a missile in flight is drawn from: the simulation's own projectile or missile serves. */
export interface FlightDraw {
  id?: number;
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  big?: boolean;
  ttl?: number;
  alive?: boolean;
  weapon?: { damage: number; blast?: unknown; pierce?: unknown; projectileSpeed?: number; range?: number; signature?: WeaponSignature };
}

/** Signature sprites drawn in a frame at most, bars at most, shots from a weapon that strikes at once kept at a time, and lengths of trail kept. */
export const SIGNATURE_SPRITES = 6144, SIGNATURE_BARS = 2304, SIGNATURE_PULSES = 192, SIGNATURE_PUFFS = 1536;
const PULSE_STRIDE = 9, PUFF_STRIDE = 14;
/** A MAC's capacitors as they fill: white with yellow in it (linear). */
const SIGNATURE_CHARGE: readonly [number, number, number] = [1, 0.9, 0.55];

/** A number from 0 to 1 that is the same for the same `n` and has nothing to do with its neighbours'. */
function scatter(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** A colour as the sprite and bar batches take it: linear red, green and blue. */
type Linear = readonly [number, number, number];
/** The light of a mass effect drive at a jump: the blue-white of the games' relay and FTL flashes. */
const FTL_LIGHT: Linear = [0.42, 0.72, 1];
function linear(hex: number): Linear {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
}
interface LinearLook { colour: Linear; core: Linear; trail: Linear }
const linearLook = (look: SignatureLook): LinearLook => ({ colour: linear(look.colour), core: linear(look.core), trail: linear(look.trail) });
export class EffectsSystem {
  readonly group = new THREE.Group();
  private readonly rng = new Rng('fx');
  private readonly flashTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,220,160,0.7)', 'rgba(255,120,40,0)');
  private readonly fireTex = radialTexture('rgba(255,250,230,1)', 'rgba(255,150,60,0.8)', 'rgba(120,30,10,0)');
  private readonly smokeTex = radialTexture('rgba(80,80,90,0.9)', 'rgba(40,40,50,0.5)', 'rgba(0,0,0,0)');
  private readonly blueTex = radialTexture('rgba(220,240,255,1)', 'rgba(120,180,255,0.7)', 'rgba(40,80,200,0)');
  private readonly redTex = radialTexture('rgba(255,240,230,1)', 'rgba(255,80,40,0.8)', 'rgba(120,10,0,0)');
  /** White falling to nothing, with no colour of its own: whatever is drawn with it is the colour it is given. */
  private readonly softTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.8)', 'rgba(255,255,255,0)');

  private sparks: Spark[] = [];
  /** Pieces of the destroyed ship's own model. Generic fragments are in `fragments`. */
  private fragments: Fragment[] = [];
  readonly barriers = new HullBarriers();
  /** One batch per spark texture, then one for the HADES core, which shows through hulls. */
  private readonly sparkTextures = [this.flashTex, this.fireTex, this.smokeTex, this.blueTex, this.redTex, this.softTex];
  private readonly sparkBatches = [...this.sparkTextures.map(texture => new SparkBatch(texture)), new SparkBatch(this.blueTex, false)];
  private readonly sparkColour = new THREE.Color();
  private nuclearRings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; life: number; size: number; span: number }[] = [];
  private ringPool: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly nuclearRingGeometry = new THREE.TorusGeometry(1, 0.025, 5, 64);
  get nuclearRingCount(): number { return this.nuclearRings.length; }
  /** Nuclear detonations: flash, vapour, light through plating (nuclear.ts). One draw call for all of them, two with light inside hulls. */
  readonly nuclear = new NuclearDetonations();
  /** What is left of destroyed hulls: torn sections and whole pieces, drifting, cooling and crumbling (wrecks.ts). */
  readonly wrecks = new Wrecks({
    ember: (position, velocity, life, size, colour) => this.spark(position, velocity, life, size, size * 0.15, this.fireTex, colour),
    shard: (position, velocity, size, life) => this.shard(position, velocity, size, life),
    fireball: (position, size, drift) => this.secondary(position, size, drift),
    blast: (position, size, drift, reaper) => this.fireballOf(position, size, reaper, drift, 1),
    busy: () => this.sparks.length / 900,
  });
  /** Told of each detonation at the moment it goes off (a penetrator's is a beat after its strike). */
  onDetonation?: (moment: DetonationMoment) => void;

  // Tracers (instanced).
  private readonly tracerMax = 1024;
  /** The wake a heavy round leaves: one more instanced draw, however many rounds are in flight. */
  private readonly wakeMesh: THREE.InstancedMesh;
  private readonly tracerMesh: THREE.InstancedMesh;
  private readonly tracerColour = new THREE.Color();
  private readonly tracerDummy = new THREE.Object3D();

  // Beams.
  private readonly beamPool: { core: THREE.Mesh; glow: THREE.Mesh; impact: THREE.Sprite; sheath: THREE.Mesh; tip: THREE.Mesh }[] = [];
  private readonly beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  private readonly beamMid = new THREE.Vector3();
  /** A Reaper stream's sheath, and the point an open stream thins away to (a cone, its point the way the stream goes). */
  private readonly streamSheathMat = new THREE.ShaderMaterial({
    // Light, not a tube: brightest where the eye looks through the most of it and gone at its edge.
    uniforms: { uColour: { value: new THREE.Color(0xc0141c) }, uOpacity: { value: 0.3 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColour; uniform float uOpacity; varying vec3 vN; varying vec3 vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColour * uOpacity * f * f * f, 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
  private readonly streamTipGeometry = new THREE.ConeGeometry(1, 1, 10, 1, true).rotateX(Math.PI / 2);
  private readonly beamCoreMatReaper = new THREE.MeshBasicMaterial({ color: 0xfff0e0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatReaper = new THREE.MeshBasicMaterial({ color: 0xff1738, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  // The Collectors' particle beam: a hot yellow, as it is seen cutting the first Normandy apart.
  private readonly beamCoreMatCollector = new THREE.MeshBasicMaterial({ color: 0xfffbe0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatCollector = new THREE.MeshBasicMaterial({ color: 0xffb21e, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamCoreMatThanix = new THREE.MeshBasicMaterial({ color: 0xf0f8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatThanix = new THREE.MeshBasicMaterial({ color: 0x4fa0ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  // A Covenant energy projector: a white core in a pale violet sleeve, and round those a wide violet-blue edge.
  private readonly beamCoreMatProjector = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatProjector = new THREE.MeshBasicMaterial({ color: 0xc9b8ff, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamCoreMatProjectorEdge = new THREE.MeshBasicMaterial({ color: SIGNATURE_LOOKS.energy_projector.colour, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatProjectorEdge = new THREE.MeshBasicMaterial({ color: SIGNATURE_LOOKS.energy_projector.trail, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamCoreMatPulse = new THREE.MeshBasicMaterial({ color: SIGNATURE_LOOKS.pulse_laser.core, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly beamGlowMatPulse = new THREE.MeshBasicMaterial({ color: SIGNATURE_LOOKS.pulse_laser.colour, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });

  // Point defence lines.
  private readonly pdGeometry = new THREE.BufferGeometry();
  private readonly pdPositions = new Float32Array(512 * 6);
  private readonly pdColors = new Float32Array(512 * 6);
  private readonly pdLines: THREE.LineSegments;

  // Missiles (instanced points).
  private readonly missileMesh: THREE.InstancedMesh;

  // Weapon signatures (see visualWeight.ts): other navies' rounds, missiles and beams. Everything they are drawn
  // with is made once: one batch of soft sprites and one of bars, refilled each frame from the simulation's own
  // projectiles and missiles, and two rings of numbers for what outlives the frame it was made in (the trail a
  // missile leaves, a shot from a weapon that strikes at once).
  private readonly looks: Record<WeaponSignature, LinearLook>;
  private readonly sigBatch = new SparkBatch(this.softTex, true, SIGNATURE_SPRITES);
  private readonly barMesh: THREE.InstancedMesh;
  private readonly barColour = new THREE.Color();
  private barCount = 0;
  private sigOpen = false;
  private sigClock = 0;
  /** Brightness of a signature's hottest parts: 1 drawn straight to the canvas, more into the HDR target. */
  private sigBoost = 1;
  private readonly pulses = new Float32Array(SIGNATURE_PULSES * PULSE_STRIDE);
  private pulseNext = 0;
  /** Lengths of trail: where each ends and began, when it was laid, how long it lasts, its width, colour, kind and missile. */
  private readonly puffs = new Float32Array(SIGNATURE_PUFFS * PUFF_STRIDE);
  private puffNext = 0;
  /** For each missile that leaves a trail: the last step of its flight a length was laid at, and where in the ring that length is. */
  private readonly puffStep = new Map<number, number>();
  private readonly puffLast = new Map<number, number>();
  private nextBurn = 0;
  private readonly sigDir = new THREE.Vector3();
  private readonly sigSide = new THREE.Vector3();
  private readonly sigUp = new THREE.Vector3();
  get signatureSprites(): number { return this.sigBatch.count; }
  get signatureBars(): number { return this.barCount; }

  /** Loose plating: a plate, a torn shard and a length of frame. Thin: what a hull sheds is its skin and its ribs, not blocks. */
  private readonly debrisGeo = [new THREE.BoxGeometry(1, 0.07, 1.5), new THREE.TetrahedronGeometry(0.8).scale(1.2, 0.16, 0.9), new THREE.BoxGeometry(0.13, 0.13, 2.6)];
  private readonly pieceBox = new THREE.Box3();
  private readonly pieceCentre = new THREE.Vector3();
  private readonly debrisMat = new THREE.MeshStandardMaterial({ color: 0x4a4d54, metalness: 0.7, roughness: 0.5, emissive: 0x5a1a04, emissiveIntensity: 0.8, side: THREE.DoubleSide });
  private readonly fragmentBatches = this.debrisGeo.map(geometry => new FragmentBatch(geometry, this.debrisMat, this.group));
  private readonly fragmentDummy = new THREE.Object3D();
  private readonly sprayOut = new THREE.Vector3();

  /** Point light reused for the biggest explosions. */
  readonly flashLight = new THREE.PointLight(0xffa060, 0, 400 * KM, 1.5);
  private flashLightLife = 0;

  constructor() {
    this.beamGeometry.rotateX(Math.PI / 2);
    const tracerGeo = boltGeometry();
    // White, tinted for each round: a pale blue-white for a slug, blue to violet for a round with a blast (see tracerColour).
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tracerMesh = new THREE.InstancedMesh(tracerGeo, tracerMat, this.tracerMax);
    this.tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.count = 0;
    this.group.add(this.tracerMesh);
    // A mass accelerator's round is cased in a mass effect field: it leaves a thin wake of that field's blue
    // behind it, long and faint. The same bolt shape, drawn once more for each heavy round.
    this.wakeMesh = new THREE.InstancedMesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }), this.tracerMax);
    this.wakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wakeMesh.frustumCulled = false;
    this.wakeMesh.count = 0;
    this.group.add(this.wakeMesh);

    this.pdGeometry.setAttribute('position', new THREE.BufferAttribute(this.pdPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.pdGeometry.setAttribute('color', new THREE.BufferAttribute(this.pdColors, 3).setUsage(THREE.DynamicDrawUsage));
    this.pdLines = new THREE.LineSegments(this.pdGeometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.pdLines.frustumCulled = false;
    this.pdGeometry.setDrawRange(0, 0);
    this.group.add(this.pdLines);

    const mGeo = new THREE.SphereGeometry(MISSILE_RADIUS, 10, 6);
    const mMat = new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.missileMesh = new THREE.InstancedMesh(mGeo, mMat, 512);
    this.missileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.missileMesh.frustumCulled = false;
    this.missileMesh.count = 0;
    this.group.add(this.missileMesh);

    this.looks = Object.fromEntries(Object.entries(SIGNATURE_LOOKS).map(([id, look]) => [id, linearLook(look)])) as Record<WeaponSignature, LinearLook>;
    // A bar one unit long and one across, lying along its line of flight. It has no ends (where two lengths of a
    // trail join, an end would be drawn over the next length's side and the joint would shine) and is drawn from
    // both sides, so that seen end-on it is not a notch: its light is therefore twice what one side would give.
    const barGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true).rotateX(Math.PI / 2);
    this.barMesh = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), SIGNATURE_BARS);
    this.barMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.barMesh.frustumCulled = false;
    this.barMesh.count = 0;
    this.barMesh.setColorAt(0, this.barColour.setRGB(1, 1, 1));
    this.group.add(this.barMesh, this.sigBatch.mesh);

    this.group.add(this.flashLight, this.barriers.group, this.nuclear.group, this.wrecks.group);
    this.nuclear.onDetonation = (moment) => this.detonated(moment);
    for (const batch of this.sparkBatches) this.group.add(batch.mesh);
  }

  // ------------------------------------------------------------ primitives

  /**
   * Add a spark to its batch. It is drawn from this frame on: `shownScale` is its size until the first update.
   * `batch` is the index of its texture in `sparkTextures`, or the last batch for one that ignores depth.
   */
  private addSpark(batch: number, pos: THREE.Vector3, vel: THREE.Vector3, life: number, shownScale: number, startScale: number, endScale: number, color: number): void {
    const c = this.sparkColour.setHex(color);
    this.sparks.push({ batch, pos: pos.clone(), vel, life, maxLife: life, startScale, endScale, r: c.r, g: c.g, b: c.b });
    const target = this.sparkBatches[batch];
    target.push(pos.x, pos.y, pos.z, shownScale, c.r, c.g, c.b, 1);
    target.commit();
  }

  private spark(pos: THREE.Vector3, vel: THREE.Vector3, life: number, startScale: number, endScale: number, tex: THREE.Texture, color: number): void {
    if (this.sparks.length > 900) return;
    this.addSpark(this.sparkTextures.indexOf(tex as THREE.CanvasTexture), pos, vel, life, startScale, startScale, endScale, color);
  }

  // ------------------------------------------------------------ event hooks

  /** Muzzle flash for a mass accelerator shot. */
  muzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3, size: number, reaper = false): void {
    this.spark(pos, dir.clone().multiplyScalar(size * 2), 0.1, size * 0.5, size * 1.3, reaper ? this.redTex : this.flashTex, 0xffffff);
  }

  /** Impact: barrier hit shimmer or hull hit sparks. */
  impact(pos: THREE.Vector3, barrierDamage: number, hullDamage: number, targetRadiusUnits: number, targetPos: () => THREE.Vector3 | undefined, damageType: string, glancing = false): void {
    const total = barrierDamage + hullDamage;
    if(glancing){
      // Glancing rounds leave a short grazing flare. Avoid using the same
      // large impact cloud as a direct HADES/NOVA penetration.
      const size=Math.min(1.6,.24+Math.sqrt(total)*.016);
      this.spark(pos,new THREE.Vector3(),.13,size*.4,size*1.1,
        barrierDamage>hullDamage?this.blueTex:this.fireTex,
        barrierDamage>hullDamage?0x86c7ff:0xe8a876);
      return;
    }
    const size = impactSize(total);
    if (barrierDamage > hullDamage && barrierDamage > 3) {
      this.spark(pos, new THREE.Vector3(), 0.2, size * 0.6, size * 1.4, this.blueTex, 0x9fd0ff);
    } else if (total > 0) {
      const tex = damageType === 'reaper_beam' ? this.redTex : this.fireTex;
      this.spark(pos, new THREE.Vector3(), 0.25, size * 0.7, size * 1.6, tex, 0xffffff);
      // What a round throws off a hull goes away from the hull: a spray out of the wound, not a ball round it.
      const centre = targetPos();
      const out = centre ? this.sprayOut.copy(pos).sub(centre) : this.sprayOut.set(0, 0, 0);
      const aimed = out.lengthSq() > 1e-6;
      if (aimed) out.normalize();
      const n = impactSparks(hullDamage);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * (aimed ? 1.3 : 2.5));
        if (aimed) v.addScaledVector(out, size * (2.2 + 2.6 * this.rng.next()));
        // White-hot as it leaves, orange as it goes.
        const hot = i % 3 === 0;
        this.spark(pos, v, 0.5 + this.rng.next() * 0.5, size * (hot ? 0.3 : 0.25), size * 0.04, this.fireTex, hot ? 0xfff0d0 : 0xffb060);
      }
      if (hullDamage > 400) {
        // A heavy round: a white core for an instant, plating thrown clear, and what is left burning in the wound.
        this.spark(pos, new THREE.Vector3(), 0.09, size * 0.9, size * 0.5, this.flashTex, 0xffffff);
        const plates = Math.min(5, 1 + Math.floor(hullDamage / 900));
        for (let i = 0; i < plates; i++) {
          const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.5);
          if (aimed) v.addScaledVector(out, size * (0.6 + this.rng.next()));
          this.shard(pos, v, size * (0.03 + 0.04 * this.rng.next()), 3 + this.rng.next() * 4);
        }
        this.spark(pos, aimed ? out.clone().multiplyScalar(size * 0.25) : new THREE.Vector3(0, 0.5, 0), 2.5, size * 0.8, size * 2.6, this.smokeTex, 0x888888);
      }
    }
  }

  /** A piece of loose plating, drawn with the other fragments. */
  private shard(position: THREE.Vector3, velocity: THREE.Vector3, size: number, life: number): void {
    if (this.fragments.length >= MAX_FRAGMENTS) return;
    this.fragments.push({ shape: this.fragments.length % this.debrisGeo.length, scale: size, pos: position.clone(), rotation: new THREE.Euler(this.rng.next() * 6, this.rng.next() * 6, 0), vel: velocity.clone(),
      spin: new THREE.Vector3(this.rng.gaussian(0, 2.5), this.rng.gaussian(0, 2.5), this.rng.gaussian(0, 2.5)), life });
  }

  /**
   * A hull parting into sections. Not the fireball a hull used to vanish in (that hid everything): a white flash
   * where it parts, fire in proportion to `flash`, molten metal thrown from the tear and plating thrown clear, so
   * that what is left of the ship is there to be seen as it comes apart.
   */
  rupture(pos: THREE.Vector3, lengthUnits: number, velocity: THREE.Vector3, flash: number, shards: number, reaper: boolean): void {
    const size = explosionSize(lengthUnits), big = size > 4;
    this.spark(pos, velocity.clone(), 0.28, size * 0.5, size * (0.9 + 1.2 * flash), this.flashTex, 0xffffff);
    const fires = Math.round((big ? 14 : size > 1.5 ? 8 : 4) * flash);
    for (let i = 0; i < fires; i++) {
      const off = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.3);
      const s = size * (0.14 + this.rng.next() * 0.22);
      this.spark(pos.clone().add(off), off.clone().multiplyScalar(0.5).add(velocity), 0.5 + this.rng.next() * 0.8, s * 0.3, s * 1.7, reaper && this.rng.chance(0.5) ? this.redTex : this.fireTex, 0xffffff);
    }
    // Molten metal, fast and bright, and plating, slower and for longer.
    const streaks = Math.min(26, Math.round(8 * shards + size));
    for (let i = 0; i < streaks; i++) {
      const way = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).normalize();
      this.spark(pos.clone().addScaledVector(way, size * 0.1), way.multiplyScalar(size * (0.5 + 1.1 * this.rng.next())).add(velocity), 0.6 + this.rng.next() * 1.1,
        size * 0.11, size * 0.012, this.fireTex, reaper ? 0xff7a48 : i % 2 ? 0xffb060 : 0xfff0d0);
    }
    const plates = Math.min(90, Math.floor(8 + size * 5 * shards));
    for (let i = 0; i < plates; i++) {
      const way = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1));
      this.shard(pos.clone().addScaledVector(way, size * 0.14), way.multiplyScalar(size * 0.22).add(velocity), size * (0.012 + this.rng.next() ** 2 * 0.05), 8 + this.rng.next() * 9);
    }
    this.drawFragments();
    if (big && 40 * size * flash > this.flashLight.intensity) {
      this.flashLight.position.copy(pos);
      this.flashLight.color.setHex(reaper ? 0xff6040 : 0xffb070);
      this.flashLight.intensity = 40 * size * Math.max(0.4, flash);
      this.flashLightLife = 1;
    }
  }

  /**
   * A drive core breaching as a hull parts: the flash and the cloud of a detonation in the open (nuclear.ts), sized
   * to the hull and to nothing in the simulation, which has already destroyed the ship.
   */
  coreBreach(position: THREE.Vector3, lengthUnits: number, velocity: THREE.Vector3, detail = 1): void {
    // A cloud three tenths of the hull's length across.
    const payload = Math.max(60, 40 * (10 ** ((0.3 * lengthUnits - 0.9) / 1.5) - 1));
    this.nuclear.detonate(planDetonation('external', Math.min(payload, 2900), lengthUnits, 1), position, new THREE.Vector3(0, 1, 0), velocity, undefined, detail);
  }

  /** A discharge: capacitors or a drive core letting go, in the ship's own drive colour, gone in an instant. */
  arc(pos: THREE.Vector3, size: number, colour: number, drift = new THREE.Vector3()): void {
    this.spark(pos, drift.clone(), 0.16, size * 0.9, size * 0.35, this.flashTex, colour);
    this.spark(pos, drift.clone(), 0.3, size * 0.3, size * 1.5, this.blueTex, colour);
    for (let i = 0; i < 6; i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 1.6).add(drift);
      this.spark(pos, v, 0.25 + this.rng.next() * 0.3, size * 0.12, size * 0.02, this.flashTex, colour);
    }
  }

  /** A wound venting: what is burning inside a hull, blown out through a hole in it. */
  vent(pos: THREE.Vector3, outward: THREE.Vector3, size: number, drift = new THREE.Vector3()): void {
    this.spark(pos, outward.clone().multiplyScalar(size * 0.8).add(drift), 0.45, size * 0.35, size * 1.2, this.fireTex, 0xffffff);
    for (let i = 0; i < 3; i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.6).addScaledVector(outward, size * (1.5 + 2 * this.rng.next())).add(drift);
      this.spark(pos, v, 0.5 + this.rng.next() * 0.6, size * 0.14, size * 0.02, this.fireTex, 0xffc080);
    }
  }

  /** Fire left behind by a burning craft: it stays where it was shed. */
  trail(pos: THREE.Vector3, velocity: THREE.Vector3, size: number): void {
    this.spark(pos, velocity.clone().multiplyScalar(0.25), 0.55 + this.rng.next() * 0.3, size * 0.5, size * 1.5, this.fireTex, 0xffffff);
    if (this.rng.chance(0.5)) this.spark(pos, new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size).addScaledVector(velocity, 0.3), 0.7, size * 0.16, size * 0.02, this.fireTex, 0xffb060);
  }

  /**
   * A HADES penetrator's warhead going off inside a hull: only ever called for a detonation the simulation has
   * confirmed (the round reached the hull). `entry` is where the round struck and `centre` the hull's centre: the
   * warhead goes off between them, deeper for a heavier round, a beat after the strike. See nuclear.ts for what is
   * drawn; nothing is drawn outside the hull but the light that gets out of it.
   */
  internalDetonation(entry: THREE.Vector3, centre: THREE.Vector3, payloadDamage: number, hullDamage: number, targetLength: number, velocity = new THREE.Vector3(),
    anchor?: () => THREE.Vector3 | undefined, detail = 1): void {
    const plan = planDetonation('internal', payloadDamage, targetLength, hullDamage);
    const outward = entry.clone().sub(centre);
    if (outward.lengthSq() < 1e-9) outward.set(0, 0, -1);
    const depth = 0.3 + 0.1 * plan.tier;
    this.nuclear.detonate(plan, entry.clone().lerp(centre, depth), outward, velocity, anchor, detail);
  }

  /** The old name and arguments (a burst at a hull's centre, travelling along `heading`), kept for the effects QA script. */
  hadesBurst(position: THREE.Vector3, length: number, payloadDamage: number, heading: THREE.Vector3, velocity = new THREE.Vector3()): void {
    this.internalDetonation(position.clone().addScaledVector(heading.clone().normalize(), -length * 0.3), position, payloadDamage, payloadDamage, length, velocity);
  }

  /**
   * A nuclear warhead going off against a barrier or a hull (a weapon marked `warhead: 'nuclear'`): the flash and
   * the cloud of vapour stand off the surface that stopped it. `outward` points from the hull toward where the
   * warhead came from.
   */
  externalDetonation(position: THREE.Vector3, outward: THREE.Vector3, payloadDamage: number, hullDamage: number, targetLength: number, velocity = new THREE.Vector3(),
    anchor?: () => THREE.Vector3 | undefined, detail = 1): void {
    this.nuclear.detonate(planDetonation('external', payloadDamage, targetLength, hullDamage), position, outward, velocity, anchor, detail);
  }

  /** At the moment a detonation goes off: its fragments, and its claim on the pooled light. Then whoever is listening (the camera, the bridge, the sound). */
  private detonated(moment: DetonationMoment): void {
    const { plan, position, outward, velocity } = moment;
    // Fragments are of the hull: white-hot and fast, cooling to orange as they slow. None where no hull was reached.
    const room = Math.max(0, 900 - this.sparks.length);
    const count = Math.min(plan.fragments.count, room);
    for (let i = 0; i < count; i++) {
      const way = new THREE.Vector3(this.rng.gaussian(), this.rng.gaussian(), this.rng.gaussian()).normalize();
      // Thrown away from the hull more than into it.
      if (way.dot(outward) < 0 && i % 3 !== 0) way.negate();
      const speed = plan.fragments.speed * (0.5 + this.rng.next());
      const hot = i % 2 === 0;
      this.spark(position.clone().addScaledVector(way, plan.radius * 0.2), way.multiplyScalar(speed).add(velocity), hot ? 0.45 + this.rng.next() * 0.4 : 1.0 + this.rng.next() * 1.3,
        plan.radius * (hot ? 0.12 : 0.09), plan.radius * 0.015, this.fireTex, hot ? 0xfff2d6 : 0xffa24a);
    }
    if (plan.light.intensity > this.flashLight.intensity) {
      this.flashLight.position.copy(position).addScaledVector(outward, plan.radius * (plan.kind === 'external' ? 0.6 : 1.2));
      this.flashLight.color.setHex(plan.kind === 'external' ? 0xf4f8ff : 0xffe2b8);
      this.flashLight.intensity = plan.light.intensity * this.nuclear.flashScale;
      this.flashLightLife = plan.light.life;
    }
    this.onDetonation?.(moment);
  }

  /** The discharge of a gun whose round carries a blast: a flash in the round's own colour and a ring thrown back off the muzzle. */
  lanceDischarge(position: THREE.Vector3, direction: THREE.Vector3, size: number, colour: number): void {
    this.spark(position, direction.clone().multiplyScalar(size * 3), 0.22, size * 0.9, size * 2.6, this.flashTex, 0xffffff);
    this.spark(position, direction.clone().multiplyScalar(size * 1.2), 0.5, size * 0.6, size * 3.4, this.blueTex, colour);
    if (this.nuclearRings.length < 12) this.shockRing(position, direction, size * 0.5, 0.6, colour);
    this.flashLight.position.copy(position); this.flashLight.color.setHex(colour); this.flashLight.intensity = Math.max(this.flashLight.intensity, 40 * size); this.flashLightLife = 0.5;
  }

  /**
   * A round with a blast going off: `radius` is the blast's reach in render units. A white core, a ball of the
   * round's colour that swells to the blast's edge, two shock rings at right angles that run out to it, and
   * incandescent fragments. Drawn from the shared spark batches and the ring pool, so it costs no draw call.
   */
  kineticBlast(position: THREE.Vector3, radius: number, colour: number, travel = new THREE.Vector3(0, 0, 1)): void {
    // The flash: for a quarter of a second a white ball wider than the blast itself, then the fireball.
    this.addSpark(this.sparkBatches.length - 1, position, new THREE.Vector3(), 0.28, radius * 1.6, radius * 1.2, radius * 2.6, 0xffffff);
    this.addSpark(this.sparkBatches.length - 1, position, new THREE.Vector3(), 0.7, radius * 0.8, radius * 0.5, radius * 1.5, 0xffffff);
    this.spark(position, new THREE.Vector3(), 1.3, radius * 0.9, radius * 2.4, this.blueTex, colour);
    this.spark(position, new THREE.Vector3(), 2.6, radius * 0.7, radius * 2.8, this.blueTex, colour);
    this.spark(position, new THREE.Vector3(), 4.0, radius * 0.5, radius * 2.2, this.smokeTex, 0x6a5a8c);
    const axis = travel.clone().normalize();
    const across = new THREE.Vector3(0, 1, 0).cross(axis);
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
    this.shockRing(position, axis, radius / 4.9, 1.5, colour);
    this.shockRing(position, across.normalize(), radius / 4.9 * 0.8, 1.9, 0xffffff);
    for (let i = 0; i < 40; i++) {
      const out = new THREE.Vector3(this.rng.gaussian(), this.rng.gaussian(), this.rng.gaussian()).normalize();
      this.spark(position.clone().addScaledVector(out, radius * 0.05), out.multiplyScalar(radius * (0.35 + this.rng.next() * 0.5)), 1.4 + this.rng.next() * 1.6, radius * 0.11, radius * 0.015, this.fireTex, i % 3 ? colour : 0xffffff);
    }
    this.flashLight.position.copy(position); this.flashLight.color.setHex(colour); this.flashLight.intensity = Math.max(this.flashLight.intensity, 14 * radius); this.flashLightLife = 1.4;
  }

  /** A ring from the pool, facing along `axis`, that runs out to 4.9 times `size` over `span` seconds. */
  private shockRing(position: THREE.Vector3, axis: THREE.Vector3, size: number, span: number, colour: number, limit = 12): void {
    if (this.nuclearRings.length >= limit) return;
    const mesh = this.ringPool.pop() ?? new THREE.Mesh(this.nuclearRingGeometry, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.material.color.setHex(colour);
    mesh.visible = true; mesh.position.copy(position); mesh.scale.setScalar(size * 0.4);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize());
    this.group.add(mesh); this.nuclearRings.push({ mesh, life: span, size, span });
  }

  /**
   * A hull gone in its fireball, scaled to the ship: what a fighter ends in, and any hull too far off to be drawn
   * coming apart. `pieces` are parts that come away whole (a Reaper's limbs): they drift off and crumble
   * (wrecks.ts). Returns duration in seconds.
   */
  explosion(pos: THREE.Vector3, lengthUnits: number, reaper: boolean, pieces: THREE.Object3D[] = [], velocity = new THREE.Vector3(), flash = 1): number {
    const size = explosionSize(lengthUnits);
    this.fireballOf(pos, size, reaper, velocity, flash);
    this.throwPieces(pos, size, pieces, velocity, reaper);
    return size > 4 ? 2.6 : 1.2;
  }

  /** Parts that come away whole, thrown outward from the centre of the break. */
  throwPieces(pos: THREE.Vector3, size: number, pieces: THREE.Object3D[], velocity: THREE.Vector3, reaper: boolean): void {
    pieces.forEach((piece, i) => {
      const box = this.pieceBox.setFromObject(piece);
      const offset = box.getCenter(this.pieceCentre).sub(pos);
      this.wrecks.addPiece(piece, breakupVelocity(offset, size, this.rng).add(velocity),
        new THREE.Vector3(this.rng.gaussian(0, 0.35), this.rng.gaussian(0, 0.35), this.rng.gaussian(0, 0.35)), 8 + this.rng.next() * 6,
        Math.max(0.2, box.getSize(new THREE.Vector3()).length()), reaper, `${i}:${Math.round(pos.x * 7 + pos.z * 13)}`);
    });
  }

  /** A fireball of the given size (render units): fire, a core flash, a cloud, plating, and the pooled light for a big one. */
  private fireballOf(pos: THREE.Vector3, size: number, reaper: boolean, velocity: THREE.Vector3, flash: number): void {
    const big = size > 4;
    const n = Math.round((big ? 30 : size > 1.5 ? 14 : 6) * flash);
    for (let i = 0; i < n; i++) {
      const off = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.45);
      const delay = this.rng.next() * (big ? 1.4 : 0.4);
      const life = 0.7 + this.rng.next() * 0.7 + delay;
      const s = size * (0.2 + this.rng.next() * 0.35);
      this.spark(pos.clone().add(off), velocity.clone().multiplyScalar(0.8), life, s * 0.3, s * 1.8, reaper && this.rng.chance(0.5) ? this.redTex : this.fireTex, 0xffffff);
    }
    // Core flash.
    this.spark(pos, velocity.clone(), 0.35, size * 0.8, size * 2.2, this.flashTex, 0xffffff);
    // Smoke / debris cloud.
    for (let i = 0; i < explosionSmoke(size); i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.5).add(velocity);
      this.spark(pos, v, 4 + this.rng.next() * 4, size * 0.4, size * 2.2, this.smokeTex, 0x9a9a9a);
    }
    // Plating thrown clear.
    const fragments = Math.min(60, Math.floor(size * 5));
    for (let i = 0; i < fragments; i++) {
      this.shard(pos.clone().add(new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.3)),
        new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.35).add(velocity), size * (0.02 + this.rng.next() ** 2 * 0.07), 12 + this.rng.next() * 10);
    }
    if (fragments > 0) this.drawFragments();
    if (big) {
      this.flashLight.position.copy(pos);
      this.flashLight.color.setHex(reaper ? 0xff6040 : 0xffb070);
      this.flashLight.intensity = 60 * size;
      this.flashLightLife = 1.2;
    }
  }

  /** Secondary explosion along a dying capital ship (pre-destruction sequence). */
  /** A secondary explosion on a dying hull. `drift` is the hull's own velocity, so the burst stays with it. */
  secondary(pos: THREE.Vector3, size: number, drift = new THREE.Vector3()): void {
    this.spark(pos, drift.clone(), 0.5, size * 0.3, size * 1.1, this.fireTex, 0xffffff);
    for (let i = 0; i < 4; i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 0.5).add(drift);
      this.spark(pos, v, 0.8, size * 0.15, size * 0.03, this.fireTex, 0xffc080);
    }
  }

  // --------------------------------------------------------- per-frame sync

  /** Update tracers from simulation projectiles (positions in km). */
  setTracers(items: readonly FlightDraw[], alpha: number, dt: number): void {
    let n = 0, wakes = 0;
    const dir = this.sigDir;
    this.openSignatures();
    const stride=Math.max(1,Math.ceil(items.length/this.tracerMax));
    for(let i=0;i<items.length;i+=stride){
      const it=items[i];
      const calibre=it.weapon?.damage??(it.big?900:50);
      const big=calibre>=600;
      if (n >= this.tracerMax) break;
      // Another navy's round is drawn as its own kind of thing, and never as a tracer (see drawRound).
      const signature = it.weapon?.signature;
      if (signature === 'mac' || signature === 'plasma_cannon' || signature === 'pulse_laser') { this.drawRound(signature, it, calibre, alpha, dt); continue; }
      // A light cannon's rounds are drawn one in four, as tracer is loaded (see visualWeight.ts).
      if (!tracerShown(calibre, it.id ?? 0)) continue;
      const px = (it.pos.x + it.vel.x * alpha * dt) * KM;
      const py = (it.pos.y + it.vel.y * alpha * dt) * KM;
      const pz = (it.pos.z + it.vel.z * alpha * dt) * KM;
      dir.set(it.vel.x, it.vel.y, it.vel.z);
      const speed = dir.length() * KM;
      dir.normalize();
      this.tracerDummy.position.set(px, py, pz);
      this.tracerDummy.lookAt(px + dir.x, py + dir.y, pz + dir.z);
      // Subtle calibre-dependent visual thickness: large HADES/NOVA
      // projectiles read as heavy axial slugs, not a global bloom flash.
      // Projectile origin, timing, trajectory and impact remain sim-owned.
      const superHeavy=calibre>=10000?
        Math.min(2.7,1.6+Math.log10(calibre/10000)*0.55):1;
      // Secondary guns are fine streaks, so the main batteries read first (see visualWeight.ts).
      const size = tracerSize(calibre);
      // A piercing round is drawn as a long lance of light: it is through the line before the eye has followed it.
      let len = Math.max(big ? 1.5 : 0.8, speed * 0.06) * size.length * Math.sqrt(superHeavy) * (it.weapon?.pierce ? RAIL_STREAK : 1);
      if (it.weapon?.pierce) {
        // The lance trails the round and is never longer than the way the round has come: it does not reach back
        // through the ship that fired it.
        len = railStreak(len, speed, it.ttl, it.weapon);
        this.tracerDummy.position.addScaledVector(dir, -len / 2);
        this.tracerDummy.updateMatrix();
      }
      // A round at the end of its flight thins away over its last third of a second: it does not stop dead.
      const fade = it.ttl !== undefined ? Math.min(1, Math.max(0, it.ttl) / ROUND_FADE_SECONDS) : 1;
      const w = size.width*superHeavy*fade;
      this.tracerDummy.scale.set(w, w, len);
      this.tracerDummy.updateMatrix();
      this.tracerMesh.setColorAt(n, this.tracerColour.setHex(tracerColour(it.weapon)));
      this.tracerMesh.setMatrixAt(n++, this.tracerDummy.matrix);
      if (calibre >= WAKE_CALIBRE && !it.weapon?.pierce) {
        // Behind the round, and never longer than the way it has come.
        const wake = railStreak(len * WAKE_LENGTHS, speed, it.ttl, it.weapon ?? {});
        this.tracerDummy.position.set(px, py, pz).addScaledVector(dir, -(len * 0.4 + wake / 2));
        this.tracerDummy.scale.set(w * 0.5, w * 0.5, wake);
        this.tracerDummy.updateMatrix();
        this.wakeMesh.setColorAt(wakes, this.tracerColour.setHex(EEZO_BLUE));
        this.wakeMesh.setMatrixAt(wakes++, this.tracerDummy.matrix);
      }
    }
    this.wakeMesh.count = wakes;
    this.wakeMesh.instanceMatrix.needsUpdate = true;
    if (this.wakeMesh.instanceColor) this.wakeMesh.instanceColor.needsUpdate = true;
    this.tracerMesh.count = n;
    this.tracerMesh.instanceMatrix.needsUpdate = true;
    if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true;
  }

  /**
   * A missile is drawn as a point of light. From a seat on the ship that launched it, it was a ball a few dozen
   * metres across leaving the bow, and filled the picture: `eye` is where the camera is, and a missile is drawn no
   * larger than a few pixels' worth of the way to it.
   */
  setMissiles(items: readonly FlightDraw[], alpha: number, dt: number, eye?: THREE.Vector3): void {
    let n = 0;
    this.openSignatures();
    const stride=Math.max(1,Math.ceil(items.length/512));
    // A trail is laid a puff at a time, more thinly the more missiles there are to lay one (see drawMissile).
    let trailing = 0;
    for (let i = 0; i < items.length; i += stride) { const s = items[i].weapon?.signature; if (items[i].alive !== false && (s === 'archer' || s === 'plasma_torpedo')) trailing++; }
    for(let i=0;i<items.length;i+=stride){
      const it=items[i];
      if(it.alive===false)continue;
      if (n >= 512) break;
      // A javelin is the Alliance's own torpedo and is drawn as one: what is its own is how it is launched.
      const signature = it.weapon?.signature;
      if (signature && signature !== 'javelin' && this.drawMissile(signature, it, alpha, dt, eye, trailing)) continue;
      this.tracerDummy.position.set((it.pos.x + it.vel.x * alpha * dt) * KM, (it.pos.y + it.vel.y * alpha * dt) * KM, (it.pos.z + it.vel.z * alpha * dt) * KM);
      this.tracerDummy.rotation.set(0, 0, 0);
      this.tracerDummy.scale.setScalar(eye ? missileScale(this.tracerDummy.position.distanceTo(eye)) : MISSILE_SCALE);
      this.tracerDummy.updateMatrix();
      this.missileMesh.setMatrixAt(n++, this.tracerDummy.matrix);
    }
    this.missileMesh.count = n;
    this.missileMesh.instanceMatrix.needsUpdate = true;
  }

  /** Active beams: reuse geometry, meshes and impact sprites instead of
   * searching the pool and spawning a short-lived spark on every frame. */
  setBeams(beams: readonly BeamDraw[]): void {
    let used = 0;
    this.openSignatures();
    for (const beam of beams) {
      if (beam.kind === 'energy_projector') { used = this.drawProjector(beam, used); continue; }
      if (beam.kind === 'pulse_laser') {
        // Pulses, not a stream: between them there is nothing but a glint at the emitter.
        const look = this.looks.pulse_laser;
        this.glow(beam.start.x, beam.start.y, beam.start.z, 0.5 * beam.intensity, look.colour, 0.7);
        if (!pulseLit(this.sigClock, beam.serial ?? 0)) continue;
        const slot = this.beamSlot(used++), r = 0.035 * beam.intensity;
        this.layBeam(slot, beam.start, beam.end, r, 2.6, this.beamCoreMatPulse, this.beamGlowMatPulse);
        slot.impact.visible = false;
        this.glow(beam.end.x, beam.end.y, beam.end.z, 0.9 * beam.intensity, look.core, 1);
        continue;
      }
      const slot = this.beamSlot(used++);
      const collector = beam.kind === 'collector', reaper = beam.kind === 'reaper_beam' || collector;
      slot.core.material = collector ? this.beamCoreMatCollector : reaper ? this.beamCoreMatReaper : this.beamCoreMatThanix;
      slot.glow.material = collector ? this.beamGlowMatCollector : reaper ? this.beamGlowMatReaper : this.beamGlowMatThanix;
      const len = beam.start.distanceTo(beam.end);
      const mid = this.beamMid.copy(beam.start).add(beam.end).multiplyScalar(0.5);
      // A Reaper's stream is not steady light: it shivers, and brighter slugs of metal run down it from the gun.
      const stream = beam.kind === 'reaper_beam' && beam.intensity > 0.2;
      // (A stream is half as thick again as the beam it was drawn as: a thing with weight.)
      const coreR = (stream ? 0.135 : reaper ? 0.09 : 0.05) * beam.intensity * (stream ? 0.86 + 0.14 * Math.sin(this.sigClock * 47 + (beam.serial ?? 0) * 2.1) : 1);
      if (stream) {
        // Each slug is a bar of hotter metal lying along the stream, a twentieth of its length, with a bright head.
        const sx = beam.end.x - beam.start.x, sy = beam.end.y - beam.start.y, sz = beam.end.z - beam.start.z;
        const span = Math.hypot(sx, sy, sz) || 1, ux = sx / span, uy = sy / span, uz = sz / span;
        const slug = Math.min(span * 0.05, coreR * 60);
        for (let i = 0; i < STREAM_SLUGS; i++) {
          const f = (this.sigClock * STREAM_RUNS + i / STREAM_SLUGS + (beam.serial ?? 0) * 0.37) % 1;
          const x = beam.start.x + sx * f, y = beam.start.y + sy * f, z = beam.start.z + sz * f;
          this.bar(x, y, z, ux, uy, uz, coreR * 3.4, slug, STREAM_HOT, 1.5);
          this.glow(x + ux * slug * 0.5, y + uy * slug * 0.5, z + uz * slug * 0.5, coreR * 9, STREAM_CORE, 0.85);
        }
      }
      slot.core.visible = true;
      slot.core.position.copy(mid);
      slot.core.lookAt(beam.end);
      slot.core.scale.set(coreR, coreR, len);
      slot.glow.visible = true;
      slot.glow.position.copy(mid);
      slot.glow.lookAt(beam.end);
      slot.glow.scale.set(coreR * 3.2, coreR * 3.2, len);
      // A stream has a dull red sheath about it, a glare at the gun it leaves, and, where it goes off into space,
      // a point it thins away to.
      slot.sheath.visible = stream;
      slot.tip.visible = stream && !!beam.taper;
      if (stream) {
        slot.sheath.position.copy(mid);
        slot.sheath.lookAt(beam.end);
        slot.sheath.scale.set(coreR * 7.5, coreR * 7.5, len);
        if (!beam.loose) { this.glow(beam.start.x, beam.start.y, beam.start.z, coreR * 34, STREAM_HOT, 0.9); this.glow(beam.start.x, beam.start.y, beam.start.z, coreR * 13, STREAM_CORE, 1); }
        if (beam.taper) {
          const tip = len * 0.3;
          slot.tip.position.copy(beam.end).addScaledVector(this.beamMid.copy(beam.end).sub(beam.start).normalize(), tip / 2);
          slot.tip.lookAt(this.beamMid.multiplyScalar(tip).add(slot.tip.position));
          slot.tip.scale.set(coreR * 3.2, coreR * 3.2, tip);
        }
      }
      slot.impact.visible = !beam.open;
      slot.impact.position.copy(beam.end);
      slot.impact.scale.setScalar(coreR * 9);
      const mat = slot.impact.material as THREE.SpriteMaterial;
      mat.map = reaper ? this.redTex : this.blueTex;
    }
    for (let i = used; i < this.beamPool.length; i++) {
      const slot = this.beamPool[i];
      slot.core.visible = false;
      slot.glow.visible = false;
      slot.impact.visible = false;
      slot.sheath.visible = false;
      slot.tip.visible = false;
    }
  }

  /** The beam pool's slot at `index`, made the first time it is asked for. */
  private beamSlot(index: number): { core: THREE.Mesh; glow: THREE.Mesh; impact: THREE.Sprite; sheath: THREE.Mesh; tip: THREE.Mesh } {
    let slot = this.beamPool[index];
    if (!slot) {
      const core = new THREE.Mesh(this.beamGeometry, this.beamCoreMatReaper);
      const glow = new THREE.Mesh(this.beamGeometry, this.beamGlowMatReaper);
      const impact = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.redTex, color: 0xffffff, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      core.frustumCulled = false;
      glow.frustumCulled = false;
      const sheath = new THREE.Mesh(this.beamGeometry, this.streamSheathMat), tip = new THREE.Mesh(this.streamTipGeometry, this.beamGlowMatReaper);
      sheath.frustumCulled = false; tip.frustumCulled = false; sheath.visible = false; tip.visible = false;
      this.group.add(core, glow, impact, sheath, tip);
      slot = { core, glow, impact, sheath, tip };
      this.beamPool.push(slot);
    }
    return slot;
  }

  /** Lay a slot's two cylinders from `start` to `end`: a core `radius` across and a glow `spread` times that. */
  private layBeam(slot: { core: THREE.Mesh; glow: THREE.Mesh; sheath?: THREE.Mesh; tip?: THREE.Mesh }, start: THREE.Vector3, end: THREE.Vector3, radius: number, spread: number, core: THREE.Material, glow: THREE.Material): void {
    // (A slot a Reaper's stream used last frame may be another weapon's this frame.)
    if (slot.sheath) slot.sheath.visible = false;
    if (slot.tip) slot.tip.visible = false;
    const len = start.distanceTo(end), mid = this.beamMid.copy(start).add(end).multiplyScalar(0.5);
    slot.core.material = core; slot.glow.material = glow;
    slot.core.visible = true; slot.core.position.copy(mid); slot.core.lookAt(end); slot.core.scale.set(radius, radius, len);
    slot.glow.visible = true; slot.glow.position.copy(mid); slot.glow.lookAt(end); slot.glow.scale.set(radius * spread, radius * spread, len);
  }

  // ------------------------------------------------------ weapon signatures

  /** The frame's signature sprites and bars are begun by whichever of the frame's calls comes first, and ended in `update`. */
  private openSignatures(): void {
    if (this.sigOpen) return;
    this.sigOpen = true;
    this.sigBatch.begin();
    this.barCount = 0;
  }

  /**
   * A drive core spinning up for a jump: a blue-white light about the hull that grows and brightens with `k` (0 to 1).
   * One sprite a hull, in the frame's batch: no object is made.
   */
  driveGlow(x: number, y: number, z: number, size: number, k: number): void {
    this.openSignatures();
    this.glow(x, y, z, size * (0.35 + 0.7 * k), FTL_LIGHT, 0.12 + 0.38 * k, 1 + 1.4 * k * k);
  }

  /**
   * A hull's jump: the streak it leaves from where it was to where it is, a flash at each end, all fading as `k`
   * falls from 1 to 0 (the streak thins toward the place it left, which goes dark first). One bar and two sprites.
   */
  driveStreak(from: THREE.Vector3, to: THREE.Vector3, size: number, k: number): void {
    this.openSignatures();
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, len = Math.hypot(dx, dy, dz);
    if (len > 1e-6) {
      // The tail runs in after the ship: what is left of the streak is its forward part.
      const kept = Math.min(1, k * 1.4), back = len * kept;
      this.bar(to.x - dx / len * back / 2, to.y - dy / len * back / 2, to.z - dz / len * back / 2, dx / len, dy / len, dz / len, size * (0.05 + 0.2 * k), back, FTL_LIGHT, 0.6 + 2.4 * k * k);
    }
    this.glow(to.x, to.y, to.z, size * (0.8 + 2.6 * k), FTL_LIGHT, Math.min(1, 0.2 + k), 1 + 3 * k * k);
    if (k > 0.5) this.glow(from.x, from.y, from.z, size * 1.6 * (k - 0.5) * 2, FTL_LIGHT, (k - 0.5) * 2, 2);
  }

  /** A soft point of light, `size` across at its faint edge. `gain` over 1 is brighter than the colour itself. */
  private glow(x: number, y: number, z: number, size: number, colour: Linear, opacity: number, gain = 1): void {
    this.sigBatch.push(x, y, z, size, colour[0] * gain, colour[1] * gain, colour[2] * gain, opacity);
  }

  /** A bar of light centred at a point, lying along a direction (a unit vector): `width` across, `length` long. */
  private bar(x: number, y: number, z: number, dx: number, dy: number, dz: number, width: number, length: number, colour: Linear, gain: number): void {
    if (this.barCount >= SIGNATURE_BARS) return;
    const d = this.tracerDummy;
    d.position.set(x, y, z);
    d.lookAt(x + dx, y + dy, z + dz);
    d.scale.set(width, width, length);
    d.updateMatrix();
    this.barMesh.setColorAt(this.barCount, this.barColour.setRGB(colour[0] * gain, colour[1] * gain, colour[2] * gain));
    this.barMesh.setMatrixAt(this.barCount++, d.matrix);
  }

  /**
   * A round of another navy's gun, in flight.
   * - `mac`: a short thick white-hot bar in an orange sheath, a glow about its nose, and a long faint wake behind
   *   it that fades away from the round and is never longer than the way the round has come.
   * - `plasma_cannon`: a soft-edged glowing slug of blue-violet plasma, drawn out behind into a tail.
   * - `pulse_laser` (one that throws a bolt): a short hard dash of blue-white light.
   */
  private drawRound(signature: 'mac' | 'plasma_cannon' | 'pulse_laser', it: FlightDraw, calibre: number, alpha: number, dt: number): void {
    const px = (it.pos.x + it.vel.x * alpha * dt) * KM, py = (it.pos.y + it.vel.y * alpha * dt) * KM, pz = (it.pos.z + it.vel.z * alpha * dt) * KM;
    const dir = this.sigDir.set(it.vel.x, it.vel.y, it.vel.z);
    const speed = dir.length() * KM;
    if (speed < 1e-6) dir.set(0, 0, 1); else dir.normalize();
    const look = this.looks[signature], boost = this.sigBoost;
    if (signature === 'mac') {
      const m = macRound(calibre);
      // The bar's nose is at the round. The sheath is light, not a thing: glows along the bar that run together,
      // widest and brightest at the nose, and reaching a little further back than the bar does.
      this.bar(px - dir.x * m.core.length / 2, py - dir.y * m.core.length / 2, pz - dir.z * m.core.length / 2, dir.x, dir.y, dir.z, m.core.width, m.core.length, look.core, boost);
      this.glow(px, py, pz, m.glow, look.colour, 0.6);
      this.glow(px, py, pz, m.glow * 0.35, look.core, 0.9, boost);
      for (let k = 1; k <= 6; k++) {
        const back = m.sheath.length * k / 6;
        this.glow(px - dir.x * back, py - dir.y * back, pz - dir.z * back, m.sheath.width * (2.6 - 0.2 * k), look.colour, 0.85 - 0.1 * k);
      }
      // The wake: three lengths, each fainter than the one ahead of it.
      const wake = railStreak(m.wake.length, speed, it.ttl, it.weapon ?? {});
      let back = m.sheath.length;
      for (let k = 0; k < 3; k++) {
        const part = wake * (k === 0 ? 0.2 : k === 1 ? 0.3 : 0.5);
        this.bar(px - dir.x * (back + part / 2), py - dir.y * (back + part / 2), pz - dir.z * (back + part / 2), dir.x, dir.y, dir.z, m.wake.width * (1 - 0.25 * k), part, look.trail, k === 0 ? 0.1 : k === 1 ? 0.05 : 0.02);
        back += part;
      }
      return;
    }
    if (signature === 'plasma_cannon') {
      this.plasmaBolt(px, py, pz, dir, plasmaBoltSize(calibre) * (1 + 0.1 * Math.sin(this.sigClock * 17 + (it.id ?? 0))), look);
      return;
    }
    const length = Math.max(0.6, Math.min(2.4, speed * 0.012));
    this.bar(px - dir.x * length / 2, py - dir.y * length / 2, pz - dir.z * length / 2, dir.x, dir.y, dir.z, 0.09, length, look.colour, 0.6 * boost);
    this.glow(px, py, pz, 0.6, look.colour, 0.9);
  }

  /** A bolt of plasma `size` across: a haze, a body, a pale heart, and a tail of smaller lights behind it. `dir` is its heading. */
  private plasmaBolt(x: number, y: number, z: number, dir: THREE.Vector3, size: number, look: LinearLook): void {
    this.glow(x, y, z, size * 2.6, look.trail, 0.45);
    this.glow(x, y, z, size * 1.4, look.colour, 0.95);
    this.glow(x, y, z, size * 0.6, look.core, 1, this.sigBoost);
    for (let k = 1; k <= 3; k++) {
      const back = size * (0.35 + 0.42 * k);
      this.glow(x - dir.x * back, y - dir.y * back, z - dir.z * back, size * (1.25 - 0.28 * k), look.colour, 0.8 - 0.2 * k);
    }
  }

  /**
   * A missile of another navy's, or one of this simulator's own making. Returns false for one that is drawn as any
   * other missile is.
   * - `archer`: a small bright motor and a thin pale trail that stays where it was laid, and so curves as the
   *   missile homes. A heavier missile under the same signature (a nuclear one) has a bigger motor.
   * - `plasma_torpedo`: a teardrop of red and magenta plasma round a white-hot heart that swells as it flies and
   *   pulses, and leaves a glow along its path that fades.
   * - `overload`: a blue-white core with arcs crawling over it, never the same twice.
   * - `plasma_cannon` (a bolt the simulation guides): as the unguided bolt.
   * `eye` is the camera: close to it a missile is drawn smaller, as every missile is, and does not fill the picture.
   */
  private drawMissile(signature: WeaponSignature, it: FlightDraw, alpha: number, dt: number, eye: THREE.Vector3 | undefined, trailing: number): boolean {
    if (signature !== 'archer' && signature !== 'plasma_torpedo' && signature !== 'overload' && signature !== 'plasma_cannon') return false;
    const x = (it.pos.x + it.vel.x * alpha * dt) * KM, y = (it.pos.y + it.vel.y * alpha * dt) * KM, z = (it.pos.z + it.vel.z * alpha * dt) * KM;
    const dir = this.sigDir.set(it.vel.x, it.vel.y, it.vel.z);
    if (dir.lengthSq() < 1e-12) dir.set(0, 0, 1); else dir.normalize();
    const look = this.looks[signature], id = it.id ?? 0, clock = this.sigClock, boost = this.sigBoost;
    const distance = eye ? Math.hypot(x - eye.x, y - eye.y, z - eye.z) : Infinity;
    if (signature === 'archer') {
      const heavy = 1 + 0.8 * Math.min(1, (it.weapon?.damage ?? 0) / 3000);
      const near = Math.min(1, distance * 0.012 / (0.9 * heavy));
      this.glow(x, y, z, 0.9 * heavy * near, look.colour, 0.9);
      this.glow(x, y, z, 0.36 * heavy * near, look.core, 1, boost);
      this.layTrail(id, it.ttl, 0.8, trailing, x, y, z, 0.1 * heavy * near, look.trail, 0.22);
      return true;
    }
    if (signature === 'plasma_torpedo') {
      const full = plasmaTorpedoSize(it.weapon?.damage ?? 0, missileAge(it.ttl, it.weapon), clock, id);
      const size = full * Math.min(1, distance * 0.03 / full);
      this.glow(x, y, z, size * 3.2, look.trail, 0.5);
      this.glow(x, y, z, size * 1.7, look.colour, 1);
      this.glow(x, y, z, size * 0.7, look.core, 1, boost);
      // The teardrop: four lights behind it, each smaller than the last.
      for (let k = 1; k <= 4; k++) {
        const back = size * (0.3 + 0.5 * k);
        this.glow(x - dir.x * back, y - dir.y * back, z - dir.z * back, size * (1.45 - 0.27 * k), k < 3 ? look.colour : look.trail, 0.85 - 0.15 * k);
      }
      // The glow it leaves is as wide all along as the torpedo is at its full size: it does not pulse.
      const band = (0.5 + 0.3 * Math.min(1, (it.weapon?.damage ?? 0) / 1500)) * Math.min(1, size / full);
      this.layTrail(id, it.ttl, 1.8, trailing, x - dir.x * size * 1.3, y - dir.y * size * 1.3, z - dir.z * size * 1.3, band, look.trail, 0.36, true);
      return true;
    }
    if (signature === 'plasma_cannon') {
      const size = plasmaBoltSize(it.weapon?.damage ?? 0);
      this.plasmaBolt(x, y, z, dir, size * Math.min(1, distance * 0.03 / size), look);
      return true;
    }
    // Overload: the arcs are redrawn twenty-four times a second, each time somewhere else.
    const near = Math.min(1, distance * 0.02 / 0.8), beat = Math.floor(clock * 24), flicker = 0.7 + 0.3 * scatter(beat + id * 7.3);
    this.glow(x, y, z, 1.7 * near, look.colour, 0.55 * flicker);
    this.glow(x, y, z, 0.6 * near, look.core, 1, boost);
    for (let k = 0; k < 3; k++) {
      const seed = beat * 3.1 + id * 17 + k * 101;
      const a = this.sigSide.set(scatter(seed) - 0.5, scatter(seed + 1) - 0.5, scatter(seed + 2) - 0.5);
      if (a.lengthSq() < 1e-6) a.set(0, 1, 0); else a.normalize();
      const reach = (0.45 + 0.7 * scatter(seed + 3)) * near;
      this.bar(x + a.x * reach * 0.5, y + a.y * reach * 0.5, z + a.z * reach * 0.5, a.x, a.y, a.z, 0.05 * near, reach, k === 0 ? look.core : look.trail, 0.5);
      this.glow(x + a.x * reach, y + a.y * reach, z + a.z * reach, 0.22 * near, look.colour, 0.8);
    }
    return true;
  }

  /**
   * Lay the next length of a missile's trail, if its flight has come to the next step: from where the last length
   * ended to where the missile is now, so that the lengths join and the trail bends as the missile turned. The
   * steps are of the missile's own time (what is left of its life), so a battle that is paused lays nothing; and
   * they are longer the more missiles are laying trails, so that the ring is never asked for more than it holds.
   * `soft`: a band of glow (a plasma torpedo's), where a missile's is a thin hard line.
   */
  private layTrail(id: number, ttl: number | undefined, life: number, trailing: number, x: number, y: number, z: number, size: number, colour: Linear, opacity: number, soft = false): void {
    if (ttl === undefined) return;
    const every = Math.max(0.05, trailing * life / (SIGNATURE_PUFFS * 0.75));
    const step = Math.floor(ttl / every);
    if (this.puffStep.get(id) === step) return;
    if (this.puffStep.size > 4096) { this.puffStep.clear(); this.puffLast.clear(); }
    this.puffStep.set(id, step);
    const p = this.puffs, last = this.puffLast.get(id), o = this.puffNext * PUFF_STRIDE;
    // The length before this one, if the ring still holds it and it is this missile's.
    const from = last !== undefined && p[last + 13] === id && p[last + 7] > 0 ? last : -1;
    this.puffLast.set(id, o);
    this.puffNext = (this.puffNext + 1) % SIGNATURE_PUFFS;
    p[o] = x; p[o + 1] = y; p[o + 2] = z;
    p[o + 3] = from < 0 ? x : p[from]; p[o + 4] = from < 0 ? y : p[from + 1]; p[o + 5] = from < 0 ? z : p[from + 2];
    p[o + 6] = this.sigClock; p[o + 7] = life; p[o + 8] = size;
    p[o + 9] = colour[0] * opacity; p[o + 10] = colour[1] * opacity; p[o + 11] = colour[2] * opacity;
    p[o + 12] = soft ? 1 : 0; p[o + 13] = id;
  }

  /**
   * A shot from a signature weapon that strikes at once (the simulation resolves it in the tick it is fired, as it
   * does a GARDIAN laser's): it is seen crossing from `from` to `to` all the same. A pulse laser's is a hard dash of
   * light over a seventh of a second; a plasma cannon's a bolt over a quarter.
   */
  pulse(from: THREE.Vector3, to: THREE.Vector3, signature: WeaponSignature): void {
    const o = this.pulseNext * PULSE_STRIDE, p = this.pulses;
    this.pulseNext = (this.pulseNext + 1) % SIGNATURE_PULSES;
    p[o] = from.x; p[o + 1] = from.y; p[o + 2] = from.z; p[o + 3] = to.x; p[o + 4] = to.y; p[o + 5] = to.z;
    p[o + 6] = this.sigClock; p[o + 7] = signature === 'plasma_cannon' ? 0.26 : 0.14; p[o + 8] = signature === 'plasma_cannon' ? 1 : 0;
  }

  /** Draw the shots and the trail puffs that are still alive. */
  private drawLingering(): void {
    const clock = this.sigClock, pulses = this.pulses, dir = this.sigDir;
    for (let o = 0; o < pulses.length; o += PULSE_STRIDE) {
      const life = pulses[o + 7];
      if (!(life > 0)) continue;
      const t = (clock - pulses[o + 6]) / life;
      if (t < 0 || t >= 1) { if (t >= 1) pulses[o + 7] = 0; continue; }
      dir.set(pulses[o + 3] - pulses[o], pulses[o + 4] - pulses[o + 1], pulses[o + 5] - pulses[o + 2]);
      const span = dir.length();
      if (span < 1e-6) continue;
      dir.multiplyScalar(1 / span);
      const x = pulses[o] + dir.x * span * t, y = pulses[o + 1] + dir.y * span * t, z = pulses[o + 2] + dir.z * span * t;
      if (pulses[o + 8] === 1) { this.plasmaBolt(x, y, z, dir, 0.55, this.looks.plasma_cannon); continue; }
      const look = this.looks.pulse_laser, dash = Math.max(0.5, Math.min(5, span * 0.16));
      this.bar(x, y, z, dir.x, dir.y, dir.z, 0.09, dash, look.colour, 0.6 * this.sigBoost);
      this.glow(x + dir.x * dash / 2, y + dir.y * dash / 2, z + dir.z * dash / 2, 0.7, look.colour, 0.9);
      // The line it flies down, faintly, while it is young; a glint at the emitter; a spark where it lands.
      if (t < 0.5) this.bar(pulses[o] + dir.x * span / 2, pulses[o + 1] + dir.y * span / 2, pulses[o + 2] + dir.z * span / 2, dir.x, dir.y, dir.z, 0.035, span, look.colour, 0.15 * (1 - 2 * t));
      this.glow(pulses[o], pulses[o + 1], pulses[o + 2], 1.1 * (1 - t), look.colour, 0.9);
      if (t > 0.75) this.glow(pulses[o + 3], pulses[o + 4], pulses[o + 5], 0.9, look.core, 4 * (1 - t));
    }
    const puffs = this.puffs;
    for (let o = 0; o < puffs.length; o += PUFF_STRIDE) {
      const life = puffs[o + 7];
      if (!(life > 0)) continue;
      const t = (clock - puffs[o + 6]) / life;
      if (t < 0 || t >= 1) { if (t >= 1) puffs[o + 7] = 0; continue; }
      // It thins as it fades: a trail goes out from its far end.
      const fade = (1 - t) * (1 - t), size = puffs[o + 8] * (1 - 0.4 * t);
      dir.set(puffs[o] - puffs[o + 3], puffs[o + 1] - puffs[o + 4], puffs[o + 2] - puffs[o + 5]);
      const span = dir.length();
      if (span < 1e-6) continue;
      // A band of glow is two lines, a faint wide one about a brighter narrow one; a missile's trail is one line.
      const soft = puffs[o + 12] === 1;
      for (let layer = 0; layer < (soft ? 2 : 1) && this.barCount < SIGNATURE_BARS; layer++) {
        const width = soft ? size * (layer ? 0.9 : 0.32) : size, gain = fade * (soft && layer ? 0.3 : 1);
        const d = this.tracerDummy;
        d.position.set((puffs[o] + puffs[o + 3]) / 2, (puffs[o + 1] + puffs[o + 4]) / 2, (puffs[o + 2] + puffs[o + 5]) / 2);
        d.lookAt(puffs[o], puffs[o + 1], puffs[o + 2]);
        d.scale.set(width, width, span);
        d.updateMatrix();
        this.barMesh.setColorAt(this.barCount, this.barColour.setRGB(puffs[o + 9] * gain, puffs[o + 10] * gain, puffs[o + 11] * gain));
        this.barMesh.setMatrixAt(this.barCount++, d.matrix);
      }
    }
  }

  /**
   * An energy projector's beam: a white core in a pale sleeve, a wide violet-blue edge round those, a glow at the
   * emitter that is brightest before the beam opens, and a bloom of light where it lands. Takes two slots of the
   * beam pool; returns the next free one. Its width through its firing is `projectorProfile`.
   */
  private drawProjector(beam: BeamDraw, used: number): number {
    const look = this.looks.energy_projector, boost = this.sigBoost;
    const age = beam.age ?? 1, left = beam.left ?? 1;
    const width = projectorProfile(age, left, this.sigClock), full = PROJECTOR_CORE * beam.intensity, r = full * width;
    // The gathered glow: at its largest in the pilot line's seventh of a second, then held smaller while the beam is open.
    const gathered = age < 0.14 ? 1 : Math.max(0.45, 1 - (age - 0.14) * 3);
    const s = beam.start, e = beam.end;
    this.glow(s.x, s.y, s.z, full * 26 * gathered, look.colour, 0.55);
    this.glow(s.x, s.y, s.z, full * 10 * gathered, look.core, 1, boost);
    if (r <= 1e-5) return used;
    const inner = this.beamSlot(used++), outer = this.beamSlot(used++);
    this.layBeam(inner, s, e, r, 2.1, this.beamCoreMatProjector, this.beamGlowMatProjector);
    this.layBeam(outer, s, e, r * 3.3, 1.8, this.beamCoreMatProjectorEdge, this.beamGlowMatProjectorEdge);
    inner.impact.visible = false;
    outer.impact.visible = false;
    const flare = 1 + 0.2 * Math.sin(this.sigClock * 47);
    this.glow(e.x, e.y, e.z, r * 30 * flare, look.colour, 0.6);
    this.glow(e.x, e.y, e.z, r * 12 * flare, look.core, 1, boost);
    return used;
  }

  /**
   * What an energy projector does to plating while it rests on it: metal boiled off and thrown back up the beam,
   * and a glow that crawls out over the hull from where it rests. Call it every frame the beam is on a hull: it
   * throws something fourteen times a second, whatever the number of beams.
   */
  projectorBurn(end: THREE.Vector3, start: THREE.Vector3, weight: number, drift?: THREE.Vector3): void {
    if (this.sigClock < this.nextBurn) return;
    this.nextBurn = this.sigClock + 0.07;
    const back = this.sigSide.copy(start).sub(end);
    if (back.lengthSq() < 1e-8) back.set(0, 1, 0); else back.normalize();
    const size = 0.5 * weight, look = SIGNATURE_LOOKS.energy_projector;
    for (let i = 0; i < 2; i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 2.2).addScaledVector(back, size * (3 + 3 * this.rng.next()));
      if (drift) v.add(drift);
      this.spark(end, v, 0.35 + 0.4 * this.rng.next(), size * 0.3, size * 0.04, this.softTex, i ? look.colour : 0xffffff);
    }
    const crawl = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1));
    crawl.addScaledVector(back, -crawl.dot(back)).multiplyScalar(size * 1.2);
    if (drift) crawl.add(drift);
    this.spark(end, crawl, 0.9, size * 0.9, size * 2.4, this.softTex, look.colour);
  }

  /**
   * A weapon charging before it fires, drawn each frame it charges (`share` 0 to 1: `chargeShare`).
   * - `mac`: light at the bow, white-yellow, small and hard, growing and flickering as the capacitors fill.
   * - `energy_projector`: a violet glow gathering at the emitter, and motes of light drawn in to it.
   * `serial` tells one weapon from the next, so that no two flicker together.
   */
  chargeGlow(position: THREE.Vector3, share: number, signature: WeaponSignature, damage: number, serial: number): void {
    if (!(share > 0)) return;
    this.openSignatures();
    const look = this.looks[signature], boost = this.sigBoost, clock = this.sigClock, { x, y, z } = position;
    if (signature === 'mac') {
      const size = (0.5 + 1.5 * share) * macRound(damage).core.width / 0.4 * (0.85 + 0.15 * scatter(Math.floor(clock * 30) + serial * 13));
      this.glow(x, y, z, size * 2.6, look.colour, 0.4 * share);
      this.glow(x, y, z, size, SIGNATURE_CHARGE, 0.9 * share, boost);
      return;
    }
    const size = PROJECTOR_CORE * 18 * (0.75 + 0.6 * Math.min(1, damage / 3600)) * (0.25 + 0.75 * share);
    this.glow(x, y, z, size * 1.9, look.colour, 0.6 * share);
    this.glow(x, y, z, size * 0.6, look.core, share, boost);
    // Six motes, each on its own line, falling in to the emitter and beginning again.
    for (let k = 0; k < 6; k++) {
      const seed = serial * 31 + k * 7.7, fall = (clock * (0.9 + 0.5 * scatter(seed)) + scatter(seed + 1)) % 1;
      const a = this.sigSide.set(scatter(seed + 2) - 0.5, scatter(seed + 3) - 0.5, scatter(seed + 4) - 0.5);
      if (a.lengthSq() < 1e-6) a.set(0, -1, 0); else a.normalize();
      const out = size * 2.2 * (1 - fall);
      this.glow(x + a.x * out, y + a.y * out, z + a.z * out, size * 0.22, look.colour, share * fall);
    }
  }

  /**
   * A MAC's discharge: a great white-yellow flash thrown forward off the bow, a ring of shock about it that opens
   * across the line of fire, and white-hot gas from the coils blown out ahead. `heavy`: a second, wider ring.
   */
  macDischarge(position: THREE.Vector3, direction: THREE.Vector3, size: number, heavy = false): void {
    this.spark(position, direction.clone().multiplyScalar(size * 2.6), 0.16, size * 0.8, size * 2.6, this.flashTex, 0xfff4c8);
    this.spark(position, direction.clone().multiplyScalar(size * 0.6), 0.34, size * 0.5, size * 1.7, this.softTex, 0xffd884);
    this.shockRing(position, direction, size * 0.15, 0.4, 0xffe6b0, 20);
    if (heavy) this.shockRing(position, direction, size * 0.26, 0.7, 0xffc070, 20);
    for (let i = 0; i < (heavy ? 12 : 8); i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1)).multiplyScalar(size * 1.1).addScaledVector(direction, size * (5 + 6 * this.rng.next()));
      this.spark(position, v, 0.18 + 0.2 * this.rng.next(), size * 0.16, size * 0.02, this.softTex, i % 2 ? 0xffe6b0 : 0xffffff);
    }
    this.flashLight.position.copy(position); this.flashLight.color.setHex(0xffe2a8);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, (heavy ? 60 : 34) * size * this.nuclear.flashScale); this.flashLightLife = 0.4;
  }

  /**
   * A signature weapon's launch, where it leaves the hull. `outward` is the way it leaves (a unit vector).
   * - `archer`: the pod's cell blown open: a small hard flash and a pale puff.
   * - `javelin`: a cold launch: a puff of gas thrown off the rack, then the motor's light a little way out.
   * - `overload`: an electrical snap: a blue-white discharge at the tube.
   * - `plasma_torpedo`: plasma welling out of its bank: a magenta bloom.
   * - `plasma_cannon`, `pulse_laser`: a glint at the mount, in the weapon's own colour.
   */
  launchFlash(signature: WeaponSignature, position: THREE.Vector3, outward: THREE.Vector3, size = 1): void {
    const look = SIGNATURE_LOOKS[signature];
    switch (signature) {
      case 'archer':
        this.spark(position, outward.clone().multiplyScalar(size * 1.5), 0.12, size * 0.35, size * 0.9, this.flashTex, 0xfff0d0);
        this.spark(position, outward.clone().multiplyScalar(size * 0.7), 0.6, size * 0.3, size * 1.3, this.softTex, 0x59606c);
        break;
      case 'javelin':
        this.spark(position, outward.clone().multiplyScalar(size * 1.2), 0.5, size * 0.3, size * 1.5, this.softTex, 0x6c7888);
        this.spark(position.clone().addScaledVector(outward, size * 0.9), outward.clone().multiplyScalar(size * 3), 0.16, size * 0.3, size * 0.8, this.softTex, look.core);
        break;
      case 'overload':
        this.arc(position, size * 0.9, look.colour);
        break;
      case 'plasma_torpedo':
        this.spark(position, outward.clone().multiplyScalar(size * 0.8), 0.45, size * 0.5, size * 2.2, this.softTex, look.colour);
        this.spark(position, outward.clone().multiplyScalar(size * 0.8), 0.2, size * 0.3, size * 0.9, this.softTex, look.core);
        break;
      default:
        this.spark(position, outward.clone().multiplyScalar(size), 0.12, size * 0.3, size * 0.8, this.softTex, look.colour);
    }
  }

  /**
   * A blow stopped by an energy shield (another setting's: see shieldStyle), whatever struck it: a pale flare where
   * it was stopped, in the shield's own blue-green, and motes of the same light that run out across the shield
   * from the hit and fade. Not the blue burst a kinetic barrier answers with. `centre` is the hull's centre.
   */
  shieldFlare(position: THREE.Vector3, damage: number, centre?: THREE.Vector3, drift?: THREE.Vector3): void {
    const size = impactSize(damage) * 0.6, still = drift ?? new THREE.Vector3();
    const out = centre ? this.sprayOut.copy(position).sub(centre) : this.sprayOut.set(0, 1, 0);
    if (out.lengthSq() > 1e-6) out.normalize(); else out.set(0, 1, 0);
    this.spark(position, still.clone(), 0.12, size * 0.4, size * 0.9, this.softTex, 0xffffff);
    this.spark(position, still.clone(), 0.4, size * 0.7, size * 2.0, this.softTex, ENERGY_SHIELD_COLOUR);
    const motes = Math.min(10, 4 + Math.floor(damage / 400));
    for (let i = 0; i < motes; i++) {
      const v = new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1));
      v.addScaledVector(out, -v.dot(out));
      if (v.lengthSq() < 1e-6) continue;
      v.normalize().multiplyScalar(size * (1.5 + 2.5 * this.rng.next()));
      this.spark(position, v.add(still), 0.3 + 0.35 * this.rng.next(), size * 0.22, size * 0.05, this.softTex, i % 3 ? ENERGY_SHIELD_COLOUR : 0xffffff);
    }
  }

  /**
   * A signature weapon's strike, where its kind's would be wrong. Returns false for one that strikes as any other
   * round or missile does (an Archer's warhead, a javelin's). `centre` is the centre of the hull struck.
   * - `mac`: a kinetic blow. Stopped by a barrier: a hard white flash, and the barrier's own flare. On plating: a
   *   white flash, a ring flat on the hull, molten metal sprayed out of the wound and plating thrown clear; no ball
   *   of fire and no smoke, since nothing burns.
   * - `plasma_torpedo`, `plasma_cannon`: it splashes: a bloom of its own colour, and plasma that crawls out over
   *   the surface and boils there for a second or two.
   * - `overload`: a discharge, and arcs that run out over the hull in every direction.
   * - `pulse_laser`: a glint.
   */
  signatureImpact(signature: WeaponSignature, position: THREE.Vector3, barrierDamage: number, hullDamage: number, centre?: THREE.Vector3, drift?: THREE.Vector3): boolean {
    if (signature === 'archer' || signature === 'javelin' || signature === 'energy_projector') return false;
    const total = barrierDamage + hullDamage, look = SIGNATURE_LOOKS[signature];
    if (!(total > 0)) return true;
    const out = centre ? this.sprayOut.copy(position).sub(centre) : this.sprayOut.set(0, 0, 0);
    const aimed = out.lengthSq() > 1e-6;
    if (aimed) out.normalize(); else out.set(0, 1, 0);
    const still = drift ?? new THREE.Vector3();
    const random = (): THREE.Vector3 => new THREE.Vector3(this.rng.gaussian(0, 1), this.rng.gaussian(0, 1), this.rng.gaussian(0, 1));
    /** A direction along the surface: across `out`. */
    const along = (): THREE.Vector3 => { const v = random(); v.addScaledVector(out, -v.dot(out)); return v.lengthSq() > 1e-6 ? v.normalize() : v.set(1, 0, 0); };
    if (signature === 'mac') {
      const size = impactSize(total), stopped = barrierDamage > hullDamage;
      this.spark(position, still.clone(), 0.12, size * (stopped ? 0.4 : 0.7), size * (stopped ? 0.9 : 1.5), this.softTex, 0xffffff);
      // Stopped by a shield or a barrier, that is all of it: the field's own flare is the rest (barriers.ts).
      if (stopped) return true;
      this.shockRing(position, out, size * 0.11, 0.36, 0xffd9a0, 20);
      const n = Math.min(26, 10 + Math.floor(hullDamage / 250));
      for (let i = 0; i < n; i++) {
        // Out of the wound in a cone, and some of it along the plating.
        const v = random().multiplyScalar(size * 0.9).addScaledVector(out, size * (1.6 + 2.6 * this.rng.next()));
        if (i % 4 === 0) v.copy(along()).multiplyScalar(size * (1.4 + 1.6 * this.rng.next()));
        this.spark(position, v.add(still), 0.45 + this.rng.next() * 0.8, size * (i % 3 === 0 ? 0.3 : 0.22), size * 0.03, this.softTex, i % 3 === 0 ? 0xfff6e0 : i % 3 === 1 ? 0xffc860 : 0xff8a2a);
      }
      const plates = Math.min(6, 1 + Math.floor(hullDamage / 700));
      for (let i = 0; i < plates; i++) this.shard(position, random().multiplyScalar(size * 0.5).addScaledVector(out, size * (0.8 + this.rng.next())).add(still), size * (0.03 + 0.04 * this.rng.next()), 3 + this.rng.next() * 4);
      this.drawFragments();
      return true;
    }
    if (signature === 'plasma_torpedo' || signature === 'plasma_cannon') {
      const size = impactSize(total) * (signature === 'plasma_torpedo' ? 0.8 : 0.55);
      this.spark(position, still.clone(), 0.14, size * 0.35, size * 0.9, this.softTex, look.core);
      this.spark(position, still.clone(), 0.5, size * 0.6, size * 1.9, this.softTex, look.colour);
      const blobs = signature === 'plasma_torpedo' ? 16 : 5;
      for (let i = 0; i < blobs; i++) {
        // Slow, and along the surface: it spreads over what it has hit and stays to boil. Each is small; there are many.
        const v = along().multiplyScalar(size * (0.25 + 0.75 * this.rng.next())).addScaledVector(out, size * 0.06);
        this.spark(position.clone().addScaledVector(v, 0.25), v.add(still), 0.8 + 1.6 * this.rng.next(), size * (0.14 + 0.14 * this.rng.next()), size * (0.3 + 0.3 * this.rng.next()), this.softTex, i % 5 === 0 ? look.core : i % 2 ? look.colour : look.trail);
      }
      for (let i = 0; i < blobs / 2; i++) this.spark(position, random().multiplyScalar(size * 0.6).addScaledVector(out, size * (1.2 + 1.6 * this.rng.next())).add(still), 0.4 + 0.5 * this.rng.next(), size * 0.12, size * 0.02, this.softTex, look.colour);
      return true;
    }
    if (signature === 'overload') {
      const size = Math.max(1.2, impactSize(total) * 1.3);
      this.arc(position, size, look.colour, still);
      for (let i = 0; i < 14; i++) {
        const v = along().multiplyScalar(size * (4 + 7 * this.rng.next())).addScaledVector(out, size * 0.4);
        this.spark(position, v.add(still), 0.25 + 0.45 * this.rng.next(), size * 0.2, size * 0.03, this.softTex, i % 3 === 0 ? 0xffffff : i % 3 === 1 ? look.colour : look.trail);
      }
      return true;
    }
    // A pulse laser's bolt.
    this.spark(position, still.clone(), 0.1, 0.25, 0.7, this.softTex, look.core);
    return true;
  }

  /** Read fixed-tick GARDIAN/Reaper PD vectors directly; no GPU-frame
   * THREE.Vector3 allocations or array mapping per shot. Optional scale
   * converts km into render units. Uniform sampling retains all battle wings.
   */
  setPointDefence(lines: readonly { from: {x:number;y:number;z:number}; to: {x:number;y:number;z:number}; kind?: 'gardian'|'reaper_pd'; reaper?:boolean }[], positionScale = 1,
    skip?: (from: { x: number; y: number; z: number }) => boolean): void {
    let n=0;
    const capacity=512;
    const stride=Math.max(1,Math.ceil(lines.length/capacity));
    for(let index=0;index<lines.length&&n<capacity;index+=stride){
      const l=lines[index];
      // A shot the view draws as something of its own (a pulse laser's pulses) is not also drawn as a GARDIAN laser's trace.
      if (skip?.(l.from)) continue;
      const i=n++*6;
      this.pdPositions[i]=l.from.x*positionScale;
      this.pdPositions[i+1]=l.from.y*positionScale;
      this.pdPositions[i+2]=l.from.z*positionScale;
      this.pdPositions[i+3]=l.to.x*positionScale;
      this.pdPositions[i+4]=l.to.y*positionScale;
      this.pdPositions[i+5]=l.to.z*positionScale;
      const reaper=l.reaper??(l.kind==='reaper_pd');
      const glow=pointDefenceBrightness(reaper);
      const r=(reaper?1:.5)*glow, g=(reaper?.25:.95)*glow, b=(reaper?.15:1)*glow;
      this.pdColors[i]=r;this.pdColors[i+1]=g;this.pdColors[i+2]=b;
      this.pdColors[i+3]=r;this.pdColors[i+4]=g;this.pdColors[i+5]=b;
    }
    this.pdGeometry.setDrawRange(0,n*2);
    (this.pdGeometry.attributes.position as THREE.BufferAttribute).needsUpdate=true;
    (this.pdGeometry.attributes.color as THREE.BufferAttribute).needsUpdate=true;
  }

  update(dt: number): void {
    // Signatures: what outlives a frame is drawn now, and the frame's sprites and bars are handed over.
    this.sigClock += Math.max(0, dt);
    this.openSignatures();
    this.drawLingering();
    this.sigBatch.commit();
    this.barMesh.count = this.barCount;
    this.barMesh.instanceMatrix.needsUpdate = true;
    if (this.barMesh.instanceColor) this.barMesh.instanceColor.needsUpdate = true;
    this.sigOpen = false;
    const rings = [];
    for (const ring of this.nuclearRings) {
      ring.life -= dt;
      if (ring.life <= 0) { this.group.remove(ring.mesh); ring.mesh.visible = false; this.ringPool.push(ring.mesh); continue; }
      ring.mesh.scale.setScalar(ring.size * (0.4 + (1 - ring.life / ring.span) * 4.5));
      ring.mesh.material.opacity = 0.7 * ring.life / ring.span;
      rings.push(ring);
    }
    this.nuclearRings = rings;
    // Sparks.
    const keep: Spark[] = [];
    for (const batch of this.sparkBatches) batch.begin();
    for (const s of this.sparks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      const t = 1 - s.life / s.maxLife;
      s.pos.addScaledVector(s.vel, dt);
      this.sparkBatches[s.batch].push(s.pos.x, s.pos.y, s.pos.z, s.startScale + (s.endScale - s.startScale) * t, s.r, s.g, s.b,
        t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9);
      keep.push(s);
    }
    for (const batch of this.sparkBatches) batch.commit();
    this.sparks = keep;
    // Generic fragments.
    const keepF: Fragment[] = [];
    for (const f of this.fragments) {
      f.life -= dt;
      if (f.life <= 0) continue;
      f.pos.addScaledVector(f.vel, dt);
      f.rotation.x += f.spin.x * dt;
      f.rotation.y += f.spin.y * dt;
      f.rotation.z += f.spin.z * dt;
      if (f.life < 2) f.scale *= Math.max(0.6, 1 - dt * 0.3);
      keepF.push(f);
    }
    this.fragments = keepF;
    this.drawFragments();
    this.wrecks.update(dt);
    this.barriers.update(dt);
    this.nuclear.update(dt);
    if (this.flashLightLife > 0) {
      this.flashLightLife -= dt;
      this.flashLight.intensity *= Math.max(0, 1 - dt * 3);
      if (this.flashLightLife <= 0) this.flashLight.intensity = 0;
    }
  }

  /** Write every live fragment into the batch of its shape. */
  private drawFragments(): void {
    for (const batch of this.fragmentBatches) batch.begin();
    const dummy = this.fragmentDummy;
    for (const f of this.fragments) {
      dummy.position.copy(f.pos);
      dummy.rotation.copy(f.rotation);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      this.fragmentBatches[f.shape].push(dummy.matrix);
    }
    for (const batch of this.fragmentBatches) batch.commit();
  }

  /**
   * The scene is drawn into the HDR target (bloom on): barrier shells convert their colours, and layers blend in linear light before tone mapping, so a beam core at 0.95 no longer
   * burns out the way it does when tone-mapped layers add up on the canvas. Give the cores real HDR brightness in the
   * beam's own hue instead (linear RGB): they read hot again, and their spill of light keeps the beam's colour.
   */
  setHdrScene(boost: number): void {
    this.barriers.hdr = true;
    this.nuclear.setHdr(boost);
    this.beamCoreMatReaper.color.setRGB(1.0 * boost, 0.42 * boost, 0.3 * boost);
    this.beamCoreMatThanix.color.setRGB(0.4 * boost, 0.62 * boost, 1.0 * boost);
    this.beamCoreMatCollector.color.setRGB(1.0 * boost, 0.78 * boost, 0.24 * boost);
    // A projector's core is given its brightness in violet, as a Thanix stream's is in blue: the bloom takes
    // coloured light and leaves white alone (bloom.ts), and the tone mapping shows this much of it as near white.
    this.beamCoreMatProjector.color.setRGB(0.72 * boost, 0.56 * boost, 1.0 * boost);
    this.beamCoreMatPulse.color.setRGB(0.66 * boost, 0.6 * boost, 1.0 * boost);
    this.sigBoost = Math.max(1, Math.min(boost, 2.2));
  }

  dispose(): void {
    this.clear();
    this.barriers.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.group.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const beam of this.beamPool) beam.impact.material.dispose();
    for (const texture of [this.flashTex, this.fireTex, this.smokeTex, this.blueTex, this.redTex, this.softTex]) texture.dispose();
    for (const batch of this.fragmentBatches) batch.dispose();
    for (const geometry of this.debrisGeo) geometry.dispose();
    this.debrisMat.dispose();
    this.nuclearRingGeometry.dispose();
    for (const ring of this.ringPool) ring.material.dispose();
  }

  clear(): void {
    this.sparks = [];
    for (const batch of this.sparkBatches) { batch.begin(); batch.commit(); }
    this.wrecks.clear();
    this.fragments = [];
    this.drawFragments();
    this.barriers.clear();
    this.nuclear.clear();
    for (const ring of this.nuclearRings) { this.group.remove(ring.mesh); ring.mesh.visible = false; this.ringPool.push(ring.mesh); }
    this.nuclearRings = [];
    this.setBeams([]);
    this.setPointDefence([]);
    this.tracerMesh.count = 0;
    this.wakeMesh.count = 0;
    this.missileMesh.count = 0;
    this.pulses.fill(0); this.puffs.fill(0); this.puffStep.clear(); this.puffLast.clear();
    this.sigBatch.begin(); this.sigBatch.commit();
    this.barCount = 0; this.barMesh.count = 0; this.sigOpen = false;
    this.flashLight.intensity = 0;
  }
}
