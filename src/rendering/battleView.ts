import * as THREE from 'three';
import { Rng } from '@/core/rng';
import { cinematicWing, planShot, steadyMove, type ShotKind } from './director';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BattleLike } from '@/simulation/battleLike';
import { SIM_DT } from '@/simulation/battle';
import type { BattleEvent, ShipState, WeaponState } from '@/simulation/types';
import type { WeaponSignature } from '@/data/types';
import { getFaction } from '@/data/factions';
import { CameraRig, type CameraSubject, type CinematicFrame, type ShotMove } from './cameras';
import { EffectsSystem, type BeamDraw, type BeamLook } from './effects';
import type { DetonationMoment } from './nuclear';
import { buildEnvironment, disposeEnvironment, type EnvironmentBuild } from './environment';
import { KM } from './geometry';
import { instantiateShip, getShipTemplate, hasModel, type BuiltShip } from './ships';
import { SHIP_CLASSES } from '@/data/ships';
import { InstancedFleet } from './instancedFleet';
import { DETAIL_MESH_NAMES, lodLevelSquared, type LodLevel } from './lod';
import { detailReach } from '@/core/hardwareProfile';
import { CHARGE_LEAD, MAC_HEAVY, chargeShare, engineGlowSize, explosionSize, farPointBrightness, muzzleFlashSize, projectorWeight, shieldStyle, tracerColour } from './visualWeight';
import { pointOnLevel, rectContains, type ScreenRect } from '@/ui/areaOrders';
import { cockpitStyle, seatFor, type Seat } from './cockpit';
import { fitBridgeSeat, readHull } from './seatFit';
import { InteriorView } from './interior/interiorView';
import { weaponBeamOrigin, weaponFlashPose, weaponMuzzleInto } from './weaponFlash';
import { weaponWorldOffset } from '@/simulation/fireControl';
import { primaryGunneryMount,isMainGunShot,gunneryFrame } from './gunnery';
import { attitudeOffset, drawnUp, hullAttitude, turnBank } from './attitude';
import { buildPlume, plumeMaterial } from './plumes';
import { animateReaperRig, captureReaperRig, isArticulatedReaper, selectReaperRigDetail, type ReaperRig } from './reaperMotion';
import { collectLimbs } from './breakup';
import { deathLight, deathList, isStagedDeath } from './deathSequence';
import { DAMAGE_LEVELS, WOUND_THRESHOLD, damageLook, destructionPlan, woundWidth, type DeathCause, type DestructionBurst, type DestructionPlan, type FatalBlow, type HullBox } from './destruction';
import { MAX_WOUNDS, addWound, coolWounds, createHullDamage, damageHull, disposeHullDamage, isPlating, woundCount, type HullDamage } from './hullDamage';
import { DAMAGE_ONSET, REAPER_ARMOUR_MESHES, REAPER_SEAM_MESHES, reaperDamageGlow, type ReaperDamageGlow } from './damageGlow';
import { EmitterLightPool, easeEmitterCharge, emitterTarget } from './emitterLights';
import { bloomFor, createBloomPipeline, type BloomPipeline } from './bloom';
import { TONE_EXPOSURE } from './sceneColour';

/**
 * Binds a BattleSimulation to a Three.js scene. The simulation owns all
 * state; this class only reads it (with interpolation between fixed steps)
 * and reacts to its events.
 */

export interface ShipVisual {
  ship: ShipState;
  built: BuiltShip;
  glows: THREE.Sprite[];
  /** The light its drives throw astern (plumes.ts): one mesh for all of them. Reapers have none. */
  plume?: THREE.Mesh;
  dying?: { timer: number; plan: DestructionPlan; next: number; shown: boolean; seamBase?: number[]; glowBase?: number[] };
  removed: boolean;
  /** Whether the hull has its own materials (made the first time it is hurt). */
  tinted: boolean;
  /** The damage this hull is drawn with (hullDamage.ts): wounds, scorching, fire inside. Its own materials share it. */
  damage?: HullDamage;
  /** Its lights and its drive, with the brightness each had intact: they flicker and fail as the hull does. */
  lightMats?: { mat: THREE.MeshStandardMaterial; base: number }[];
  driveMats?: { mat: THREE.MeshStandardMaterial; base: number }[];
  /** Its plating, for finding the place on it a blow fell. */
  plating?: THREE.Mesh[];
  /** The last blow that reached the hull: if it dies of it, how it dies (destruction.ts). */
  blow?: FatalBlow & { t: number };
  /** Light inside the hull from a warhead that has just gone off in it; it dies away. */
  innerFlash?: number;
  nextVent?: number;
  /** Wounds given to a hull that came into view already hurt (each tried once, wherever it fell). */
  scars?: number;
  /** Reaper damage response: unique seam and armour materials (cloned with the tint). */
  seamMats?: THREE.MeshStandardMaterial[];
  emberMats?: THREE.MeshStandardMaterial[];
  /** Current level of detail. */
  lod: LodLevel;
  reaperRig?: ReaperRig;
  /** Eased glow of the weapon emitter, 0 to 1 (render state). */
  emitterCharge?: number;
}

export interface GraphicsSettings {
  /** `ultra` is for a strong discrete GPU: detail three times further out, native pixel density, 8x antialiasing. */
  quality: 'low' | 'medium' | 'high' | 'ultra';
  showEngineGlow: boolean;
  pixelRatioCap: number;
  /** Restrained HDR bloom on light sources. Unset: on with the high preset. */
  bloom?: boolean;
  /** Distance-based level of detail (default on). */
  lod?: boolean;
  /** A modelled bridge round the cockpit camera on a warship (default on). Off: the flat window frame. */
  interiors?: boolean;
  /** Accessibility: detonation flashes at three tenths of their brightness and exposure that barely moves. */
  reducedFlash?: boolean;
  /** Accessibility: how much the camera is shaken by blasts, 0 (not at all) to 1 (default). */
  cameraShake?: number;
}

const INITIAL_FAR_POINTS = 2048;
const INTERIOR_KEEP_SECONDS = 30;
/** The sun on a hull, and the fill that rides with the camera. */
const SUN_LIGHT = 2.3, FILL_LIGHT = 0.45;
/** How strongly hulls mirror their surroundings: from outside, and from a seat aboard. */
const ENVIRONMENT = 0.35, SEAT_ENVIRONMENT = 0.06;
/** A detonation smaller than this in the picture (its size over its distance) is drawn as its flash alone. */
export const DETONATION_DETAIL_ANGLE = 0.0016;
/** With the reduced-flash setting: this much of every flash's brightness and of every dip in exposure. */
export const REDUCED_FLASH = 0.3;

/** How wide the gun camera's own beam is drawn, as a share of its width from any other camera. */
export const OWN_BEAM_IN_SIGHT = 0.4;
/** Places found on hulls by ray in one frame (a wound is put where the plating is): past this a blow is marked where the simulation put it. */
const SURFACE_CASTS_A_FRAME = 4;
/** A blow counts as what killed a hull if it fell this many seconds or fewer before the hull died. */
const FATAL_BLOW_SECONDS = 1.2;

/**
 * A Reaper's stream as matter on its way (the owner, 21 Dec 2026: "its the cadence and weight of it, still a bit too
 * light and laser like ... also when beams miss they stop dead, need missed shots to trail off"). Seconds its head
 * takes to run out from the gun when it fires, and its tail to run out after the gun stops; how many times the
 * gun's useful reach a stream that strikes nothing goes on for; and the surge it comes with (so much brighter and
 * thicker at first, settling over so many seconds).
 */
export const STREAM_TRAVEL = 0.3, STREAM_FAR = 2.4, STREAM_SURGE = 0.45, STREAM_SURGE_SECONDS = 0.5;
/** Seconds the streak of a jump is seen for, and the most hulls of one jump that are given one (the largest fleets are hundreds). */
export const FTL_STREAK_SECONDS = 0.9, FTL_STREAKS = 160;
/** Explosions walked down a hull that a Reaper's main gun has cut down, before the last and largest. */
export const STREAM_KILL_BLASTS = 6;

export class BattleView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly effects = new EffectsSystem();
  /** One plume material for each colour of drive, shared by every ship of it; and the clock their shiver runs by. */
  private readonly plumeMaterials = new Map<number, THREE.ShaderMaterial>();
  private readonly plumeClock = { seconds: 0 };
  readonly instances = new InstancedFleet();
  private readonly MAX_HERO_VISUALS = 96;
  private readonly frustum = new THREE.Frustum();
  private readonly frustumMatrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  readonly visuals = new Map<string, ShipVisual>();
  private readonly drawnAt = { x: 0, y: 0, z: 0 };
  /**
   * Where a ship is drawn this frame, in the simulation's units: between its last two steps, by how far the frame
   * is between them. What is laid over the picture (a label, a marker) goes here and not at `ship.pos`. The object
   * returned is reused by the next call.
   */
  drawn(ship: { pos: { x: number; y: number; z: number }; prevPos?: { x: number; y: number; z: number } }): { x: number; y: number; z: number } {
    const p = ship.prevPos ?? ship.pos, a = this.alpha, out = this.drawnAt;
    out.x = p.x + (ship.pos.x - p.x) * a; out.y = p.y + (ship.pos.y - p.y) * a; out.z = p.z + (ship.pos.z - p.z) * a;
    return out;
  }
  /** Rounds whose near miss has been drawn, so that each is drawn once. */
  private readonly glanced = new Set<number>();
  /** Near misses drawn so far (for tests and QA). */
  glances = 0;

  /**
   * A round that misses passes just outside its target (battle.ts). Where the target has barriers up, the pass is
   * drawn as the barrier turning the round: a flare on the barrier at the point it came nearest. Nothing is hit and
   * nothing is damaged; a miss is a miss. A round is looked at once, as it goes by.
   */
  private glanceNearMisses(sim: BattleLike): void {
    if (this.glanced.size > 4096) this.glanced.clear();
    for (const p of sim.projectiles) {
      if (!p.intendedTargetId || this.glanced.has(p.id)) continue;
      const t = sim.getShip(p.intendedTargetId);
      if (!t || !t.alive || t.escaped) continue;
      const rx = t.pos.x - p.pos.x, ry = t.pos.y - p.pos.y, rz = t.pos.z - p.pos.z;
      // Not there yet.
      if (rx * p.vel.x + ry * p.vel.y + rz * p.vel.z > 0) continue;
      this.glanced.add(p.id);
      const d = Math.hypot(rx, ry, rz);
      if (t.barriers <= 0 || t.role === 'fighter' || d > t.radiusKm * 2.2 + 0.2) continue;
      const victim = this.visuals.get(t.id);
      if (!victim || victim.removed) continue;
      // On the barrier, on the side the round went by.
      const k = t.radiusKm / Math.max(d, 1e-6);
      this.glancePoint.set((t.pos.x - rx * k) * KM, (t.pos.y - ry * k) * KM, (t.pos.z - rz * k) * KM);
      this.effects.barriers.hit(t.id, t.classId, victim.built.group, this.glancePoint, Math.min(60, p.weapon.damage * 0.12), false, shieldStyle(t.faction));
      this.glances++;
    }
  }
  private readonly glancePoint = new THREE.Vector3();

  /** Each Reaper main gun's shot in progress: the line its stream is walked along, fixed in space when it fired. */
  private readonly sweeps = new Map<string, { remaining: number; from: THREE.Vector3; to: THREE.Vector3;
    /** As it was last drawn, and when (battle seconds): what is left of it runs out from there when the gun stops. */
    seen: number; start: THREE.Vector3; end: THREE.Vector3; open: boolean; intensity: number }>();
  private readonly driveSpin = new Map<string, { from: number; at: number }>();
  private readonly driveStreaks: { from: THREE.Vector3; to: THREE.Vector3; size: number; born: number; shipId: string }[] = [];
  /** A fleet's drives are spinning up and it goes in `seconds`: shown as in a jump inside the battle (called while it is so). */
  spinUp(fleetId: string, seconds: number): void {
    const spin = this.driveSpin.get(fleetId), at = this.sim.time + Math.max(0, seconds);
    if (spin) spin.at = at; else this.driveSpin.set(fleetId, { from: this.sim.time, at });
  }
  /** Fleet jumps drawn so far (for tests and QA). */
  jumpsDrawn = 0;
  private readonly cutBlasts: { at: number; pos: THREE.Vector3; size: number; drift: THREE.Vector3; last?: boolean }[] = [];
  /** Ships a Reaper's main gun has cut down with this effect (for tests and QA). */
  streamKills = 0;

  /**
   * A Reaper's main gun destroys most ships it reaches in one shot (the owner, 21 Dec 2026: "reapers can one shot
   * ships, improve and expand effect while maintaining performance"). The stream is walked along the hull; where
   * the hull dies under it, explosions follow the cut from one end to the other in half a second, and the last, at
   * the middle, is the large one with a ring of blast. Seven sprites' worth and one ring for each such kill, laid
   * on top of the ship's own destruction, which is unchanged.
   */
  private streamKill(e: { shipId: string; killerId?: string; role: string; pos: { x: number; y: number; z: number } }): void {
    if (e.role === 'fighter' || !e.killerId) return;
    const killer = this.sim.getShip(e.killerId), ship = this.sim.getShip(e.shipId);
    if (!killer || !ship || (killer.role !== 'reaper_capital' && killer.role !== 'reaper_destroyer')) return;
    if (!killer.weapons.some((w) => w.def.kind === 'reaper_beam' && w.beamRemaining > 0 && w.beamTargetId === ship.id)) return;
    const length = ship.lengthKm * KM, drift = new THREE.Vector3(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM);
    const centre = new THREE.Vector3(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM), along = new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z);
    const way = this.streamShots % 2 ? 1 : -1, size = Math.max(0.6, length * 0.16);
    for (let i = 0; i < STREAM_KILL_BLASTS; i++) {
      const f = i / (STREAM_KILL_BLASTS - 1) - 0.5;
      this.cutBlasts.push({ at: this.sim.time + 0.08 + (i / STREAM_KILL_BLASTS) * 0.5, pos: centre.clone().addScaledVector(along, way * f * length * 0.8), size: size * (0.7 + 0.5 * Math.abs(Math.sin(i * 2.4))), drift });
    }
    this.cutBlasts.push({ at: this.sim.time + 0.66, pos: centre, size, drift, last: true });
    this.streamKills++;
  }

  /** Tails drawn so far: frames in which a stream whose gun had stopped was still running out (for tests and QA). */
  streamTailFrames = 0;
  /** Shots walked so far, and frames in which a stream was off its target's hull (for tests and QA). */
  streamShots = 0;
  streamOpenFrames = 0;

  /**
   * The owner, 20 Dec 2026: "reaper beams are kinetic, not lasers, and i notice they stay connected with the ship
   * with the beams sustainment". The Codex's Reaper main gun is a magnetohydrodynamic cannon: a stream of molten
   * metal thrown at a fraction of the speed of light. It was drawn as a beam whose far end followed its target's
   * hull wherever that went for as long as it lasted: a tether.
   *
   * The stream is now walked across the target along a line fixed in space when it fires: from off one end of the
   * hull, along it, to off the other, in the time the shot lasts. Where the line is on the hull the stream stops
   * at it; where it is not (the start and end of the walk, a hull that has moved out from under it, a shot that
   * misses) the stream goes on past to the end of its reach. This is how it is drawn: what the shot does to its
   * target is the simulation's, and is unchanged.
   *
   * Moves `end` to where the stream ends this frame; returns whether it goes on past (strikes nothing).
   */
  private sweepStream(key: string, w: ShipState['weapons'][number], target: ShipState | undefined, start: THREE.Vector3, end: THREE.Vector3): boolean {
    const total = w.def.beamDuration ?? 1.5, reach = w.def.range * KM;
    let sweep = this.sweeps.get(key);
    if (!sweep || w.beamRemaining > sweep.remaining + 1e-6) {
      // A new shot. The walk lies along the target's length, as nearly as it can across the line of fire.
      const way = this.tmpA.copy(end).sub(start).normalize();
      const along = target ? this.tmpB.set(target.heading.x, target.heading.y, target.heading.z) : this.tmpB.set(0, 1, 0);
      along.addScaledVector(way, -along.dot(way));
      if (along.lengthSq() < 0.04) along.set(0, 1, 0).addScaledVector(way, -way.y);
      along.normalize();
      const half = (target ? target.radiusKm : 0.4) * KM * 1.2 * (this.streamShots % 2 ? 1 : -1);
      if (!sweep) { sweep = { remaining: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), seen: -1, start: new THREE.Vector3(), end: new THREE.Vector3(), open: false, intensity: 0 }; this.sweeps.set(key, sweep); }
      sweep.from.copy(end).addScaledVector(along, -half);
      sweep.to.copy(end).addScaledVector(along, half);
      this.streamShots++;
      if (this.sweeps.size > 512) for (const k of this.sweeps.keys()) { if (k !== key) this.sweeps.delete(k); if (this.sweeps.size <= 256) break; }
    }
    sweep.remaining = w.beamRemaining;
    const through = (aim: THREE.Vector3): boolean => {
      // On past and out into space, well beyond the reach it is any use at, thinning away: it does not stop dead.
      end.copy(aim).sub(start).normalize().multiplyScalar(reach * STREAM_FAR).add(start);
      this.streamOpenFrames++;
      return true;
    };
    // A shot that misses is not walked: it goes straight on by.
    if (!w.beamHit || !target || !target.alive) return through(this.tmpC.copy(end));
    const aim = this.tmpC.lerpVectors(sweep.from, sweep.to, Math.min(1, Math.max(0, 1 - w.beamRemaining / total)));
    const dx = aim.x - target.pos.x * KM, dy = aim.y - target.pos.y * KM, dz = aim.z - target.pos.z * KM;
    if (dx * dx + dy * dy + dz * dz > (target.radiusKm * KM) ** 2) return through(aim);
    end.copy(aim);
    return false;
  }
  env!: EnvironmentBuild;
  sim: BattleLike;
  /** Interpolation alpha within the current fixed step (0..1). */
  alpha = 0;
  selectedIds = new Set<string>();
  /**
   * Whether every selected ship is drawn as its own detailed model however far off it is. The battle screen turns
   * this off while the battle is shown as a plot (the sensors view): a selected fleet of a thousand ships is
   * otherwise ten thousand draw calls of models too small to see, under a plot that covers them.
   */
  selectionAsModels = true;
  followId?: string;
  /** A gunnery camera can never jump to another hull after locking. */
  gunneryLockedShipId?: string;
  gunneryShot?: {t:number;shipId:string;targetId:string;weaponIndex:number;kind:string};
  gunnerySignalUntilMs=0;
  get gunnerySignalLost():boolean {return this.rig.mode==='gunnery'&&performance.now()<this.gunnerySignalUntilMs;}

  /** Cinematic director state. */
  private directorRng = new Rng(1);
  private cine: { fromId?: string; toId?: string; age: number; hold: number; wreck?: boolean; members?: string[]; kind?: ShotKind; move?: ShotMove; shot: number } = { age: 0, hold: 0, shot: 0 };
  /** Battle seconds that pass in one real second (0 while paused), set by the controller: the director plans a
   * flyby by where a hull will be in real time. */
  timeScale = 1;
  /** Shots shown so far; each new one has the next number, which is how the camera knows to cut. */
  private shotNumber = 0;
  private cineShot = 0;
  private projectileTrack?: { id: number };
  private nextBeamShieldAt = new Map<string, number>();
  private nextBeamWoundAt = new Map<string, number>();
  /** Blasts of the last moments (render units): a hull that dies inside one was shattered by it. */
  private blasts: { t: number; at: THREE.Vector3; radius: number }[] = [];
  /**
   * The damage shaders, compiled before they are wanted: one damaged hull of each class in the battle is drawn for
   * a few frames at the start, too small to see, so that the first hull to be hurt does not stop the picture
   * while its shader is built. The materials are kept (a program is dropped when nothing uses it).
   */
  private prewarm?: { groups: THREE.Group[]; damage: HullDamage[]; frames: number };
  /** How the hulls drawn as themselves have died in this battle, by kind of death (destruction.ts): for QA. */
  readonly deaths: Record<string, number> = {};
  private surfaceCasts = 0;
  private readonly surfaceRay = new THREE.Raycaster();
  private readonly surfaceHits: THREE.Intersection[] = [];
  private readonly hullBoxes = new Map<string, HullBox>();
  /** Render-side chance (where a wound vents, which wound): never the simulation's. */
  private readonly fxRng = new Rng('view-fx');
  private readonly tmpC = new THREE.Vector3();
  private readonly tmpD = new THREE.Vector3();
  private readonly tmpM = new THREE.Matrix4();
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly glowTex: THREE.Texture;
  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private readonly damageGlow: ReaperDamageGlow = { seam: new THREE.Color(), seamIntensity: 0, ember: 0 };
  /** Local weapon light for the nearest charging or firing Reaper emitters. */
  readonly emitterLights = new EmitterLightPool();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  settings: GraphicsSettings;
  private eventQueue: BattleEvent[] = [];
  /** Shared point cloud for ships beyond mesh range (one draw call). */
  private readonly farPoints: THREE.Points;
  private farPositions = new Float32Array(INITIAL_FAR_POINTS * 3);
  private farColours = new Float32Array(INITIAL_FAR_POINTS * 3);
  private readonly tmpColour = new THREE.Color();
  private readonly farColourCache = new Map<string, readonly [number, number, number]>();
  /** Draw calls of the last rendered frame. */
  drawCalls = 0;
  /** Triangles of the scene pass in the last frame. */
  triangles = 0;
  /** Called when a nuclear detonation goes off (a penetrator's is a beat after its strike): `distance` from the camera in render units. */
  onDetonation?: (moment: DetonationMoment, distance: number) => void;
  /** How far the exposure is pulled down by the last flash (0 to 1 of it), and the seconds it takes to come back. */
  exposureDip = 0;
  private exposureRecovery = 1;
  /** Called when a staged death reaches its breakup (render units), so the explosion is heard when it is seen. */
  onBreakup?: (role: string, position: THREE.Vector3) => void;
  /**
   * Told when a weapon that is seen to charge before it fires (a MAC, an energy projector) begins to: `position`
   * is its muzzle. The sound of it is the interface's affair.
   */
  onWeaponCharge?: (ship: ShipState, weapon: WeaponState, position: THREE.Vector3) => void;
  /** The weapons now charging, so that each is announced once a firing. */
  private readonly charging = new Set<WeaponState>();
  /** Ships whose point defence is all drawn by signature (see ownPointDefence), and how many ships there were when they were last counted. */
  private ownPd: ShipState[] = [];
  private ownPdCounted = -1;
  /** A shot at a missile that was gone before the view saw it fired: drawn when the simulation says where the missile died. */
  private readonly pendingPulses = new Map<number, { from: THREE.Vector3; signature: WeaponSignature }>();
  /** Post-processing chain when bloom is on; the scene renders straight to the canvas otherwise. */
  private bloom?: BloomPipeline;
  lodCounts = { full: 0, reduced: 0, point: 0 };
  /** The bridge the cockpit camera stands on: made the first time it is wanted. */
  private interior?: InteriorView;
  private interiorIdle = Infinity;
  /** Where each class's bridge stands, measured on its model (seatFit.ts). */
  private readonly bridgeSeats = new Map<string, Seat>();
  /** Whether a modelled bridge is being drawn round the camera. */
  get interiorActive(): boolean { return this.interior?.active ?? false; }
  /** On a modelled bridge: its windows in a picture of this size, as a CSS `clip-path`. Empty otherwise. */
  windowClip(width: number, height: number): string { return this.interior?.active ? this.interior.windowClip(width, height) : ''; }

  constructor(canvas: HTMLCanvasElement, sim: BattleLike, settings: GraphicsSettings) {
    this.settings = settings;
    this.instances.configure(settings.quality);
    const bloom = bloomFor(settings);
    // With bloom the scene is antialiased in its own target, so the canvas does not need a multisampled buffer too.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low' && !bloom, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.pixelRatioCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = TONE_EXPOSURE;
    this.rig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    // Image-based lighting so metallic hull plating reads as metal rather than
    // black: a neutral PMREM environment at low intensity.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = ENVIRONMENT;
    pmrem.dispose();
    this.sim = sim;

    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(c);

    // The sun does the lighting; what fills the shade is kept low, so that a hull has a lit side and a shaded
    // one and its form is read. (Until 7 Dec 2026 the fills together were four fifths of the sun, and a pale
    // hull was near white from every side.)
    this.sunLight = new THREE.DirectionalLight(0xfff2e0, SUN_LIGHT);
    this.scene.add(this.sunLight);
    this.scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x1a1420, 0.4));
    this.scene.add(new THREE.AmbientLight(0x404a60, 0.25));
    // Camera-relative fill so hulls stay readable when viewed against the sun.
    this.fillLight = new THREE.DirectionalLight(0xb8c8e8, FILL_LIGHT);
    this.scene.add(this.fillLight, this.fillLight.target);
    this.scene.add(this.effects.group, this.instances.group, this.emitterLights.group);
    const farGeom = new THREE.BufferGeometry();
    farGeom.setAttribute('position', new THREE.BufferAttribute(this.farPositions, 3));
    farGeom.setAttribute('color', new THREE.BufferAttribute(this.farColours, 3));
    farGeom.setDrawRange(0, 0);
    this.farPoints = new THREE.Points(farGeom, new THREE.PointsMaterial({ size: 2.2, vertexColors: true, map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    this.farPoints.frustumCulled = false;
    this.farPoints.name = 'far-points';
    this.scene.add(this.farPoints);
    if (bloom) {
      this.bloom = createBloomPipeline(this.renderer, this.scene, this.rig.camera, bloom);
      this.effects.setHdrScene(bloom.beamBoost);
    }
    this.effects.onDetonation = (moment) => this.detonationSeen(moment);
    this.effects.nuclear.flashScale = settings.reducedFlash ? REDUCED_FLASH : 1;
    this.rig.shakeScale = Math.min(1, Math.max(0, settings.cameraShake ?? 1));
    this.bind(sim);
  }

  /** Attach to a (new) simulation, rebuilding the scene content. */
  bind(sim: BattleLike): void {
    this.sim = sim;
    for (const v of this.visuals.values()) { this.scene.remove(v.built.group); if (v.damage) disposeHullDamage(v.damage); }
    this.visuals.clear();
    this.instances.dispose();
    this.effects.clear();
    this.nextBeamShieldAt.clear();
    this.nextBeamWoundAt.clear();
    this.charging.clear();
    this.pendingPulses.clear();
    this.ownPdCounted = -1;
    this.blasts = [];
    this.endPrewarm(true);
    if (this.env) { this.scene.remove(this.env.group); disposeEnvironment(this.env); }
    this.env = buildEnvironment(sim.config.environment, this.bloom !== undefined, sim.config.worldState?.system_site, sim.config.worldState?.system_feature);
    this.scene.add(this.env.group);
    this.sunLight.position.copy(this.env.sunDirection).multiplyScalar(10_000);
    this.sunLight.target.position.set(0, 0, 0);
    this.scene.add(this.sunLight.target);
    // Preserve the original small-battle rendering path and its close-up detail.
    // Only larger fleets lazily create hero hulls and batch the rest on the GPU.
    if (sim.ships.length < 150) for (const ship of sim.ships) this.ensureVisual(ship);
    sim.onEvent = e=>this.eventQueue.push(e);
    this.gunnerySignalUntilMs=0;

    this.selectedIds.clear();
    this.followId = undefined;
    this.cine = { age: 0, hold: 0, shot: 0 };
    this.shotNumber = 0;
    this.cineShot = 0;
    this.directorRng = new Rng(`director-${sim.config.seed}`);
    // Frame the player's fleet.
    const centre = this.sideCentre(sim.config.perspectiveSide);
    this.rig.focus.copy(centre);
    let deploymentRadius = 0;
    for (const ship of sim.ships) if (ship.side === sim.config.perspectiveSide && ship.role !== 'fighter' && ship.alive && !ship.escaped) {
      deploymentRadius = Math.max(deploymentRadius, this.tmpA.set(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM).distanceTo(centre) + ship.lengthKm * KM * 0.6);
    }
    this.rig.distance = Math.max(320, deploymentRadius * 2.6);
    this.rig.yaw = Math.PI + 0.6;
    this.rig.pitch = 0.42;
  }

  /** Grow far-ship GPU buffers geometrically; never drop ships beyond 2048. */
  private ensureFarCapacity(required: number): void {
    if (required * 3 <= this.farPositions.length) return;
    let next = Math.max(INITIAL_FAR_POINTS, this.farPositions.length / 3);
    while (next < required) next *= 2;
    const positions = new Float32Array(next * 3);
    const colours = new Float32Array(next * 3);
    positions.set(this.farPositions);
    colours.set(this.farColours);
    this.farPositions = positions;
    this.farColours = colours;
    this.farPoints.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.farPoints.geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3).setUsage(THREE.DynamicDrawUsage));
  }

  private ensureVisual(ship: ShipState): ShipVisual {
    let v = this.visuals.get(ship.id);
    if (v) return v;
    const built = instantiateShip(ship.classId);
    const glows: THREE.Sprite[] = [];
    if (this.settings.showEngineGlow) {
      const color = ship.faction === 'reaper' ? built.glowColor : getFaction(ship.faction).engineColourHex;
      built.engineNodes.forEach((node, i) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
        sp.position.copy(node);
        const s = engineGlowSize(built.lengthUnits, ship.role, ship.faction === 'reaper') * (built.glowScales?.[i] ?? 1);
        sp.scale.set(s, s, 1);
        built.group.add(sp);
        glows.push(sp);
      });
    }
    // A plume astern of every drive. A Reaper's drives throw none: it is moved by something that shows no flame.
    let plume: THREE.Mesh | undefined;
    if (this.settings.showEngineGlow && ship.faction !== 'reaper' && built.engineNodes.length) {
      const colour = getFaction(ship.faction).engineColourHex;
      let material = this.plumeMaterials.get(colour);
      if (!material) { material = plumeMaterial(colour, this.bloom !== undefined); this.plumeMaterials.set(colour, material); }
      const size = engineGlowSize(built.lengthUnits, ship.role, false);
      plume = buildPlume(built.engineNodes, built.engineNodes.map((_, i) => size * (built.glowScales?.[i] ?? 1)), material, this.plumeClock);
      built.group.add(plume);
    }
    built.group.name = ship.id;
    built.group.userData.shipId = ship.id;
    this.scene.add(built.group);
    v = { ship, built, glows, plume, removed: false, tinted: false, lod: 'full',
      reaperRig: isArticulatedReaper(ship) ? captureReaperRig(built.group, ship.id) : undefined };
    this.visuals.set(ship.id, v);
    this.placeVisual(v, 1);
    return v;
  }

  private placeVisual(v: ShipVisual, alpha: number): void {
    const s = v.ship;
    const g = v.built.group;
    g.position.set(
      (s.prevPos.x + (s.pos.x - s.prevPos.x) * alpha) * KM,
      (s.prevPos.y + (s.pos.y - s.prevPos.y) * alpha) * KM,
      (s.prevPos.z + (s.pos.z - s.prevPos.z) * alpha) * KM,
    );
    this.tmpA.set(s.prevHeading.x + (s.heading.x - s.prevHeading.x) * alpha, s.prevHeading.y + (s.heading.y - s.prevHeading.y) * alpha, s.prevHeading.z + (s.heading.z - s.prevHeading.z) * alpha).normalize();
    hullAttitude(this.tmpA, g.quaternion);
    // Engine exhaust is driven by commanded acceleration, not current speed.
    // Coasting / disabled engines retain only a dim idle lens.
    const output=THREE.MathUtils.clamp(s.engineThrust??0.5,0,1);
    for(const glow of v.glows) {
      const material=glow.material as THREE.SpriteMaterial;
      material.opacity=s.inertialCoast?.12:(.22+.62*Math.sqrt(output));
    }
    // The plume follows the thrust asked of the drives, less what their damage has cost them.
    if (v.plume) v.plume.userData.thrust = s.inertialCoast ? 0 : output * (0.3 + 0.7 * s.subsystems.engines);

    // Controlled ME-style turns: fighter banking, mild escort corrections,
    // and heavy Reapers/dreadnoughts staying essentially level.
    const bank=turnBank(s,this.tmpA.x,this.tmpA.z);
    // A Reaper holds its own roll and trim (attitude.ts): the same ones its batched copy is drawn at.
    const offset=attitudeOffset(s,this.sim.time,bank);
    if(offset)g.quaternion.multiply(offset);
  }

  // ------------------------------------------------------------- per frame

  /** Whether a ship's target is alive and within 1.1 × the reach of its main battery (read-only on the simulation). */
  private reaperEngaged(ship: ShipState): boolean {
    const target = ship.targetId ? this.sim.getShip(ship.targetId) : undefined;
    if (!target?.alive || target.escaped) return false;
    let reach = 0;
    for (const w of ship.weapons) if (!w.def.antiSmall && w.def.range > reach) reach = w.def.range;
    const tx = target.pos.x - ship.pos.x, ty = target.pos.y - ship.pos.y, tz = target.pos.z - ship.pos.z;
    return tx * tx + ty * ty + tz * tz <= reach * reach * 1.21;
  }

  /** Apply a level of detail to a visual: toggles detail meshes, glow sprites and the far-point fallback. */
  private applyLod(v: ShipVisual, level: LodLevel): void {
    if (v.lod === level) return;
    v.lod = level;
    const g = v.built.group;
    g.visible = level !== 'point';
    for (const child of g.children) {
      if ((child as THREE.Sprite).isSprite || child.name === 'plume') child.visible = level === 'full';
      else if (DETAIL_MESH_NAMES.has(child.name)) child.visible = level === 'full';
    }
  }

  update(dt: number, alpha: number): void {
    this.alpha = alpha;
    this.plumeClock.seconds += dt;
    this.surfaceCasts = 0;
    this.warmDamageShaders();
    this.processEvents();
    const sim = this.sim;
    const cam = this.rig.camera.position;
    const lodOn = this.settings.lod !== false;
    const reach = detailReach(this.settings.quality);
    // Every battle is batched: a hull is drawn as its own detailed model only near the camera or when it is
    // selected, followed or in a cinematic shot; the rest are copies in one draw call per part of each class.
    // Battles under 150 ships used to draw every hull as its own model wherever it was: the Battle of Earth
    // (71 hulls) took 356 draw calls where the Final Battle (278) took 134.
    let far = 0;
    let articulatedHeroes = 0;
    let nearVisuals = 0;
    this.lodCounts = { full: 0, reduced: 0, point: 0 };
    this.instances.begin(sim.ships, sim.time);
    this.emitterLights.begin();
    this.ensureFarCapacity(sim.ships.length);
    this.rig.camera.updateMatrixWorld();
    this.frustumMatrix.multiplyMatrices(this.rig.camera.projectionMatrix, this.rig.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.frustumMatrix);
    for (const ship of sim.ships) {
      const previous = this.visuals.get(ship.id);
      if (previous?.removed) continue;
      if (!ship.alive) {
        if (previous) this.updateDying(previous, dt);
        continue;
      }
      if (ship.escaped) {
        if (previous) previous.built.group.visible = false;
        continue;
      }
      const lengthUnits = previous?.built.lengthUnits ?? getShipTemplate(ship.classId).lengthUnits;
      const px = (ship.prevPos.x + (ship.pos.x - ship.prevPos.x) * alpha) * KM;
      const py = (ship.prevPos.y + (ship.pos.y - ship.prevPos.y) * alpha) * KM;
      const pz = (ship.prevPos.z + (ship.pos.z - ship.prevPos.z) * alpha) * KM;
      const dx = px - cam.x, dy = py - cam.y, dz = pz - cam.z;
      const distanceSquared = dx * dx + dy * dy + dz * dz;
      const priority = (this.selectionAsModels && this.selectedIds.has(ship.id)) || this.followId === ship.id ||
        this.cine.fromId === ship.id || this.cine.toId === ship.id ||
        (this.cine.members?.includes(ship.id) ?? false);
      const level = priority ? 'full' : lodLevelSquared(distanceSquared, lengthUnits, ship.role, lodOn, reach);
      this.lodCounts[level]++;
      this.sphere.center.set(px, py, pz);
      this.sphere.radius = lengthUnits * .8 + 2;
      const onScreen = this.frustum.intersectsSphere(this.sphere);
      if (level === 'point') {
        if (previous) previous.built.group.visible = false;
        if (onScreen) {
          this.farPositions[far * 3] = px;
          this.farPositions[far * 3 + 1] = py;
          this.farPositions[far * 3 + 2] = pz;
          let colour = this.farColourCache.get(ship.faction);
          if (!colour) {
            this.tmpColour.setHex(getFaction(ship.faction).engineColourHex);
            colour = [this.tmpColour.r, this.tmpColour.g, this.tmpColour.b];
            this.farColourCache.set(ship.faction, colour);
          }
          // A distant fighter is a faint mote, not a glow as bright as a frigate's.
          const glow = farPointBrightness(ship.role);
          this.farColours[far * 3] = colour[0] * glow;
          this.farColours[far * 3 + 1] = colour[1] * glow;
          this.farColours[far * 3 + 2] = colour[2] * glow;
          far++;
        }
        continue;
      }
      if (!onScreen && !priority) {
        if (previous) previous.built.group.visible = false;
        continue;
      }
      const nearbyRange = Math.max(75, lengthUnits * 22);
      const hero = priority ||
        (distanceSquared <= nearbyRange * nearbyRange && nearVisuals < this.MAX_HERO_VISUALS);
      if (!hero) {
        if (previous) previous.built.group.visible = false;
        this.instances.add(ship, alpha, level);
        continue;
      }
      const v = previous ?? this.ensureVisual(ship);
      this.placeVisual(v, alpha);
      this.applyLod(v, level);
      v.built.group.visible = true;
      nearVisuals++;
      if (v.reaperRig) {
        const detailRange = Math.max(55, lengthUnits * 10);
        const detailed = articulatedHeroes < 24 && (priority ||
          (distanceSquared <= detailRange * detailRange && articulatedHeroes < 12));
        selectReaperRigDetail(v.reaperRig, detailed);
        if (detailed) {
          articulatedHeroes++;
          // Combat stance once the target is within reach of the main battery (render-side reading of the
          // simulation; nothing is written back).
          animateReaperRig(v.reaperRig, ship, sim.time, dt, this.reaperEngaged(ship));
        }
      }
      if ((v.reaperRig || ship.classId === 'collector_cruiser') && v.built.muzzle) {
        // Weapon light: full while the main beam fires, partial when a shot at a target is imminent.
        let firing = false, imminent = false;
        for (const w of ship.weapons) {
          if (w.def.antiSmall || (w.def.kind !== 'reaper_beam' && w.def.kind !== 'thanix')) continue;
          if (w.beamRemaining > 0) firing = true;
          else if (ship.targetId && w.cooldown < 1.5) imminent = true;
        }
        const charge = easeEmitterCharge(v.emitterCharge ?? 0, emitterTarget(firing, imminent && this.reaperEngaged(ship)), dt);
        v.emitterCharge = charge;
        if (charge > 0.02) this.emitterLights.offer({ id: ship.id, charge, distanceSq: distanceSquared, size: lengthUnits, color: v.built.glowColor,
          position: this.tmpA.copy(v.built.muzzle).applyQuaternion(v.built.group.quaternion).add(v.built.group.position).clone() });
      }
      const speedFrac = Math.min(1, Math.hypot(ship.vel.x, ship.vel.y, ship.vel.z) / Math.max(.01, ship.maxSpeed));
      if (level === 'full') for (const gl of v.glows)
        (gl.material as THREE.SpriteMaterial).opacity = .35 + .6 * speedFrac * ship.subsystems.engines;
      // A ship holding its speed asks little of its drives, but they are lit: its plume is drawn for the way it
      // has on as well as for the thrust it is asking for.
      if (v.plume && level === 'full' && !ship.inertialCoast) v.plume.userData.thrust = Math.max(v.plume.userData.thrust as number, 0.62 * speedFrac * (0.3 + 0.7 * ship.subsystems.engines));
      const hullFrac = ship.hull / ship.maxHull;
      if (!v.damage && hullFrac < DAMAGE_LEVELS[0] && ship.role !== 'fighter') this.ensureDamage(v);
      if (v.damage) this.showDamage(v, hullFrac, dt, level === 'full');
      if (v.seamMats && v.emberMats && v.reaperRig && hullFrac < DAMAGE_ONSET) {
        // Reapers: the seams run hot and flicker; the armour keeps its graphite with a faint ember.
        const glow = reaperDamageGlow(hullFrac, sim.time, v.reaperRig.phase, this.damageGlow);
        for (const mat of v.seamMats) { mat.color.copy(glow.seam); mat.emissive.copy(glow.seam); mat.emissiveIntensity = glow.seamIntensity; }
        for (const mat of v.emberMats) { mat.emissive.setRGB(glow.ember, glow.ember * 0.12, 0); mat.emissiveIntensity = 1; }
      }
    }
    this.instances.end();
    this.emitterLights.end();
    const farGeom = this.farPoints.geometry;
    farGeom.setDrawRange(0, far);
    (farGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (farGeom.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.farPoints.visible = far > 0;
    // Effects from sim state.
    // GPU visuals read simulation-owned data directly. No per-shot allocations.
    this.effects.setTracers(sim.projectiles, alpha, SIM_DT);
    this.glanceNearMisses(sim);
    this.effects.setMissiles(sim.missiles, alpha, SIM_DT, this.rig.camera.position);
    const beams: BeamDraw[] = [];
    for (const ship of sim.ships) {
      if (!ship.alive) continue;
      for (const w of ship.weapons) {
        const signature = w.def.signature;
        if (signature && CHARGE_LEAD[signature] !== undefined) this.showCharge(ship, w, signature, CHARGE_LEAD[signature]!);
        if (w.beamRemaining > 0 && w.beamStart && w.beamEnd) {
          // Another navy's beam is drawn as its own (see BeamLook), whatever kind the simulation resolves it as.
          const kind: BeamLook = signature === 'energy_projector' ? 'energy_projector' : signature === 'pulse_laser' ? 'pulse_laser'
            : w.def.kind === 'thanix' ? 'thanix' : w.def.id === 'collector_particle_beam' ? 'collector' : 'reaper_beam';
          const v = this.visuals.get(ship.id);
          // Eyes and narrow forward projectors use their model muzzle;
          // turreted lance decks use the actual visible-hull hardpoint.
          let start: THREE.Vector3;
          if (v) start = weaponBeamOrigin(v.built.group, v.built.muzzle, w, ship.faction === 'reaper');
          else start = new THREE.Vector3(w.beamStart.x * KM, w.beamStart.y * KM, w.beamStart.z * KM);
          const t = w.beamTargetId ? sim.getShip(w.beamTargetId) : undefined;
          // The simulation's beamEnd already tracks the selected rotating hull contact.
          // Do not silently force hits back to the centre of the target.
          const end = new THREE.Vector3(w.beamEnd.x * KM, w.beamEnd.y * KM, w.beamEnd.z * KM);
          // A Reaper's main gun throws a stream of molten metal, and the stream is walked across its target: it is
          // not held on it (sweepStream). `open` is the stream going on past, off the hull or missing it.
          const open = kind === 'reaper_beam' && w.def.id !== 'oculus_beam' && this.sweepStream(`${ship.id}#${w.index}`, w, t, start, end);
          if (w.beamHit && !open && t?.alive && t.barriers > 0 && sim.time >= (this.nextBeamShieldAt.get(t.id) ?? 0)) {
            const victim = this.visuals.get(t.id);
            if (victim && !victim.removed) {
              this.effects.barriers.hit(t.id, t.classId, victim.built.group, end, w.def.damage * 0.25, false, shieldStyle(t.faction));
              this.nextBeamShieldAt.set(t.id, sim.time + 0.25);
            }
          }
          if (w.beamHit && !open && t && t.barriers <= 0 && sim.time >= (this.nextBeamWoundAt.get(t.id) ?? 0)) {
            // A beam on bare plating cuts it: a wound where it rests, widening while it stays, and a line of them where it is walked.
            const victim = this.visuals.get(t.id);
            if (victim && !victim.removed && victim.built.group.visible) {
              this.nextBeamWoundAt.set(t.id, sim.time + 0.35);
              // A beam bores in along its own line.
              this.woundAt(victim, end, w.def.damage * 0.35, 1, this.tmpD.copy(end).sub(start), 2.6);
              this.noteBlow(victim, 'beam', end, this.tmpD.copy(end).sub(start));
            }
          }
          // A projector resting on bare plating boils it.
          if (kind === 'energy_projector' && w.beamHit && t && t.barriers <= 0 && this.visuals.get(t.id)?.built.group.visible)
            this.effects.projectorBurn(end, start, projectorWeight(w.def.damage), this.tmpD.set(t.vel.x, t.vel.y, t.vel.z).multiplyScalar(KM));
          let intensity = w.def.id === 'oculus_beam' ? 0.055 : kind === 'energy_projector' ? projectorWeight(w.def.damage) : kind === 'pulse_laser' ? 1 :
            kind === 'reaper_beam' ? (ship.role === 'reaper_capital' ? 1.5 : 0.9) : kind === 'collector' ? 1.0 : 0.9;
          let reaches = open, tapers = false;
          const stream = kind === 'reaper_beam' && w.def.id !== 'oculus_beam' ? this.sweeps.get(`${ship.id}#${w.index}`) : undefined;
          if (stream) {
            // The stream is matter on its way: its head takes a moment to run out from the gun, and it comes with
            // a surge that settles. Until the head is there nothing is struck.
            const age = (w.def.beamDuration ?? 1.5) - w.beamRemaining;
            tapers = open;
            if (age < STREAM_TRAVEL) { end.sub(start).multiplyScalar(Math.max(0.02, age / STREAM_TRAVEL)).add(start); reaches = true; tapers = false; }
            intensity *= 1 + STREAM_SURGE * Math.max(0, 1 - age / STREAM_SURGE_SECONDS);
            stream.seen = sim.time; stream.start.copy(start); stream.end.copy(end); stream.open = open; stream.intensity = intensity;
          }
          // Seen from its own gun camera a beam starts a few tenths of a unit from the lens: at full width it is a
          // wall of light across the picture. The gunner's own beam is drawn narrower (OWN_BEAM_IN_SIGHT).
          const own = this.rig.mode === 'gunnery' && ship.id === (this.gunneryLockedShipId ?? this.followId);
          beams.push({ start, end, kind, intensity: own ? intensity * OWN_BEAM_IN_SIGHT : intensity, age: (w.def.beamDuration ?? 1.5) - w.beamRemaining, left: w.beamRemaining, serial: w.index, open: reaches, taper: tapers });
        }
      }
    }
    // A stream whose gun has stopped: what was already on its way runs out, from the gun's end onward, and is gone.
    for (const sweep of this.sweeps.values()) {
      const since = sim.time - sweep.seen;
      if (sweep.seen < 0 || since <= 1e-6 || since > STREAM_TRAVEL) continue;
      const f = since / STREAM_TRAVEL;
      const start = new THREE.Vector3().lerpVectors(sweep.start, sweep.end, f);
      beams.push({ start, end: sweep.end, kind: 'reaper_beam', intensity: sweep.intensity * (1 - 0.35 * f), open: true, taper: sweep.open, loose: true, serial: 0 });
      this.streamTailFrames++;
    }
    this.effects.setBeams(beams);
    // Drives spinning up, and the streaks of jumps just made (ftl.ts). Drawn in the frame's sprite batch.
    if (this.driveSpin.size) {
      for (const [fleetId, spin] of this.driveSpin) {
        if (sim.time > spin.at + 0.5) { this.driveSpin.delete(fleetId); continue; }
        const k = Math.min(1, Math.max(0, (sim.time - spin.from) / Math.max(0.1, spin.at - spin.from)));
        let n = 0;
        for (const ship of sim.ships) {
          if (ship.fleetId !== fleetId || !ship.alive || ship.escaped || ship.role === 'fighter' || n >= FTL_STREAKS) continue;
          n++;
          const p = this.drawn(ship);
          this.effects.driveGlow(p.x * KM, p.y * KM, p.z * KM, Math.max(1.2, ship.lengthKm * KM) * 0.9, k);
        }
      }
    }
    if (this.driveStreaks.length) {
      let kept = 0;
      for (const streak of this.driveStreaks) {
        const k = 1 - (sim.time - streak.born) / FTL_STREAK_SECONDS;
        if (k <= 0) continue;
        // The hull has flown on since: the streak ends on it.
        const ship = streak.shipId ? sim.getShip(streak.shipId) : undefined;
        if (ship?.alive && !ship.escaped) { const p = this.drawn(ship); streak.to.set(p.x * KM, p.y * KM, p.z * KM); }
        this.effects.driveStreak(streak.from, streak.to, streak.size, k);
        this.driveStreaks[kept++] = streak;
      }
      this.driveStreaks.length = kept;
    }
    // Explosions due along a hull a Reaper's gun has just cut down (streamKill).
    if (this.cutBlasts.length) {
      let kept = 0;
      for (const blast of this.cutBlasts) {
        if (blast.at > sim.time) { this.cutBlasts[kept++] = blast; continue; }
        if (blast.last) { this.effects.kineticBlast(blast.pos, blast.size * 2.2, 0xff7a3a, blast.drift); this.effects.secondary(blast.pos, blast.size * 1.6, blast.drift); }
        else this.effects.secondary(blast.pos, blast.size, blast.drift);
      }
      this.cutBlasts.length = kept;
    }
    this.effects.setPointDefence(sim.flashes, KM, this.ownPointDefence(sim).length ? this.skipOwnFlash : undefined);
    this.effects.update(dt);
    // The exposure comes back by itself after a flash has pulled it down: quickly at first, as an iris opens.
    if (this.exposureDip > 0) {
      this.exposureDip *= Math.exp(-dt * 3 / Math.max(0.2, this.exposureRecovery));
      if (this.exposureDip < 0.004) this.exposureDip = 0;
    }
    this.renderer.toneMappingExposure = TONE_EXPOSURE * (1 - this.exposureDip);

    // Camera.
    this.cine.age += dt;
    this.updateCamera(dt);
    // From a seat the ship's own hull is seen along its length, and at that angle it mirrors the surroundings'
    // lamps: a white glare where its deck should be. The surroundings are turned down for a seat.
    this.scene.environmentIntensity = this.rig.mode === 'cockpit' ? SEAT_ENVIRONMENT : ENVIRONMENT;
    // Fill light rides with the camera.
    this.fillLight.position.copy(this.rig.camera.position);
    this.fillLight.target.position.copy(this.rig.camera.position).add(this.rig.camera.getWorldDirection(this.tmpB).multiplyScalar(100));
    // Sky objects follow the camera so the starfield never parallaxes.
    for (const o of this.env.skyObjects) if (o.name !== 'sun') o.position.copy(this.rig.camera.position);
    this.env.group.getObjectByName('sun')?.position.copy(this.rig.camera.position).addScaledVector(this.env.sunDirection, 150_000);
  }

  /**
   * Give a hull its own materials, drawn with damage (hullDamage.ts): from here on it can be wounded, scorched,
   * lit from inside, torn and burnt through. Made the first time the hull is hurt, so an unmarked fleet shares its
   * materials as it always did.
   */
  private ensureDamage(v: ShipVisual): HullDamage {
    if (v.damage) return v.damage;
    const damage = createHullDamage(v.built.lengthUnits);
    const seamMats: THREE.MeshStandardMaterial[] = [], emberMats: THREE.MeshStandardMaterial[] = [];
    const lightMats: { mat: THREE.MeshStandardMaterial; base: number }[] = [], driveMats: { mat: THREE.MeshStandardMaterial; base: number }[] = [];
    const seen = new Set<THREE.Material>();
    damageHull(v.built.group, damage, (mesh, copy) => {
      if (seen.has(copy)) return;
      seen.add(copy);
      const mat = copy as THREE.MeshStandardMaterial;
      if (v.reaperRig) {
        // A Reaper's seams run hot and its armour keeps a faint ember (damageGlow.ts): its own copies of both.
        if (REAPER_SEAM_MESHES.has(mesh.name)) seamMats.push(mat);
        else if (REAPER_ARMOUR_MESHES.has(mesh.name)) emberMats.push(mat);
        return;
      }
      if (mesh.name === 'windows' || mesh.name === 'lights') lightMats.push({ mat, base: mat.emissiveIntensity });
      else if (mesh.name === 'engine') driveMats.push({ mat, base: mat.emissiveIntensity });
    });
    if (v.reaperRig) { v.seamMats = seamMats; v.emberMats = emberMats; }
    v.lightMats = lightMats; v.driveMats = driveMats;
    v.damage = damage;
    v.tinted = true;
    this.followDamage(v);
    return damage;
  }

  /** Draw one damaged hull of each class in the battle, those yet to arrive included, far too small to see: see `prewarm`. */
  private warmDamageShaders(): void {
    if (!this.prewarm) {
      const groups: THREE.Group[] = [], damage: HullDamage[] = [], classes = new Set<string>();
      // One of each class: classes differ in what their materials ask of the shader, and each difference is a
      // program. Those that ask the same share one, so this compiles only what the battle can need.
      const wanted: string[] = this.sim.ships.filter((ship) => ship.role !== 'fighter').map((ship) => ship.classId);
      // Fleets still to arrive are in the battle's orders: their classes are warmed too, so that a reinforcement's
      // first loss does not stop the picture either.
      for (const fleet of this.sim.config.fleets) for (const group of fleet.ships) {
        if (SHIP_CLASSES[group.classId] && SHIP_CLASSES[group.classId].role !== 'fighter' && hasModel(group.classId)) wanted.push(group.classId);
      }
      for (const classId of wanted) {
        if (classes.has(classId)) continue;
        classes.add(classId);
        const built = instantiateShip(classId), own = createHullDamage(built.lengthUnits);
        damageHull(built.group, own);
        built.group.scale.setScalar(1e-5);
        this.scene.add(built.group);
        groups.push(built.group); damage.push(own);
      }
      this.prewarm = { groups, damage, frames: 0 };
    }
    const warm = this.prewarm;
    if (!warm.groups.length) return;
    if (warm.frames++ >= 3) { for (const group of warm.groups) this.scene.remove(group); warm.groups = []; return; }
    // In front of the camera, so that it is in the picture (and so drawn), a hundredth of a millimetre long.
    const ahead = this.rig.camera.getWorldDirection(this.tmpC).multiplyScalar(5).add(this.rig.camera.position);
    for (const group of warm.groups) group.position.copy(ahead);
  }

  private endPrewarm(forget: boolean): void {
    if (!this.prewarm) return;
    for (const group of this.prewarm.groups) this.scene.remove(group);
    for (const damage of this.prewarm.damage) disposeHullDamage(damage);
    this.prewarm = forget ? undefined : { groups: [], damage: [], frames: 99 };
  }

  /** A hull's frame for its damage, from where it is drawn now. */
  private followDamage(v: ShipVisual): void {
    const g = v.built.group;
    v.damage!.uniforms.uHullInverse.value.copy(this.tmpM.compose(g.position, g.quaternion, this.unitScale)).invert();
  }

  /**
   * The place on a hull's plating met by a ray, in the hull's own frame: from `origin` along `way` (both in that
   * frame). Undefined where the ray meets nothing, or when this frame has found enough places already.
   */
  private castHull(v: ShipVisual, origin: THREE.Vector3, way: THREE.Vector3): THREE.Vector3 | undefined {
    if (this.surfaceCasts >= SURFACE_CASTS_A_FRAME) return undefined;
    this.surfaceCasts++;
    const g = v.built.group;
    g.updateMatrixWorld(true);
    if (!v.plating) {
      v.plating = [];
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && isPlating(mesh.material) && mesh.geometry?.getAttribute('position')) v.plating!.push(mesh);
      });
    }
    this.surfaceRay.set(origin.clone().applyMatrix4(g.matrixWorld), way.clone().transformDirection(g.matrixWorld));
    const hits = this.surfaceHits;
    hits.length = 0;
    for (const mesh of v.plating) {
      // A part that is not shown (a stand-in behind the part it stands in for) is not plating.
      let shown = true;
      for (let o: THREE.Object3D | null = mesh; o && o !== g; o = o.parent) if (!o.visible && !DETAIL_MESH_NAMES.has(o.name)) { shown = false; break; }
      if (shown) mesh.raycast(this.surfaceRay, hits);
    }
    if (!hits.length) return undefined;
    let nearest = hits[0];
    for (const hit of hits) if (hit.distance < nearest.distance) nearest = hit;
    return g.worldToLocal(nearest.point.clone());
  }

  /**
   * Where the plating is at a station along the hull, looking in from one side: `along` in hull lengths, and
   * (`across`, `up`) the direction out from the hull's axis to look in from. In the hull's frame.
   */
  private surfaceAt(v: ShipVisual, along: number, across: number, up: number): THREE.Vector3 | undefined {
    const length = v.built.lengthUnits, n = Math.hypot(across, up);
    if (n < 1e-6) return undefined;
    return this.castHull(v, new THREE.Vector3(across / n * length, up / n * length, along * length), new THREE.Vector3(-across / n, -up / n, 0));
  }

  /**
   * A blow has reached a hull's plating at `world`, doing `hullDamage`: it leaves a wound there, as wide as the blow
   * was heavy. `way` (in the world) is the way it was going: the wound is drawn out along it, `furrow` widths long, so
   * a hull's scars point back at what made them.
   */
  private woundAt(v: ShipVisual, world: THREE.Vector3, hullDamage: number, heat = 1, way?: THREE.Vector3, furrow = 1.8): void {
    const ship = v.ship;
    if (ship.role === 'fighter' || hullDamage / ship.maxHull < WOUND_THRESHOLD || !v.built.group.visible) return;
    const damage = this.ensureDamage(v), length = v.built.lengthUnits, g = v.built.group;
    g.updateMatrixWorld(true);
    const local = g.worldToLocal(this.tmpC.copy(world)).clone();
    // The simulation's contact is on its own measure of the hull: put the wound where the model's plating is, on
    // the line from there to the hull's axis.
    const axis = new THREE.Vector3(0, 0, THREE.MathUtils.clamp(local.z, -0.45 * length, 0.45 * length));
    const out = local.clone().sub(axis);
    const on = out.lengthSq() > 1e-8 ? this.castHull(v, axis.clone().addScaledVector(out.normalize(), length * 0.8), out.clone().negate()) : undefined;
    const width = woundWidth(hullDamage, ship.maxHull) * length;
    const along = way && way.lengthSq() > 1e-10 ? way.clone().applyQuaternion(this.tmpQ.copy(g.quaternion).invert()).normalize() : undefined;
    addWound(damage, on ?? local, width, heat, along, width * furrow);
  }

  /** Remember the blow that has just reached a hull: what kind, where, and which way it was going (`way`, in the world). */
  private noteBlow(v: ShipVisual, cause: DeathCause, world: THREE.Vector3, way: THREE.Vector3): void {
    const g = v.built.group, length = v.built.lengthUnits;
    g.updateMatrixWorld(true);
    const at = g.worldToLocal(this.tmpC.copy(world));
    const dir = this.tmpA.copy(way).applyQuaternion(this.tmpQ.copy(g.quaternion).invert()).normalize();
    v.blow = { cause, at: [at.x / length, at.y / length, at.z / length], dir: [dir.x, dir.y, dir.z], t: this.sim.time };
  }

  /**
   * A living hull's damage, each frame: its frame kept, its wounds cooling, as many wounds as its state calls for
   * (a hull that comes into view already hurt is given them), its plating scorched, fires inside, lights and drive
   * faltering, wounds venting. See `damageLook`.
   */
  private showDamage(v: ShipVisual, hullFrac: number, dt: number, close: boolean): void {
    const damage = v.damage!, u = damage.uniforms, ship = v.ship, length = v.built.lengthUnits;
    this.followDamage(v);
    const phase = Rng.hashString(ship.id) % 628 / 100;
    const look = damageLook(hullFrac, this.sim.time, phase);
    u.uChar.value = Math.max(u.uChar.value, look.char);
    v.innerFlash = (v.innerFlash ?? 0) * Math.exp(-dt * 2.2);
    u.uInner.value = look.inner + v.innerFlash;
    coolWounds(damage, dt, look.level >= 2 ? 0.16 : 0.03);
    for (const { mat, base } of v.lightMats ?? []) mat.emissiveIntensity = base * look.lights;
    for (const { mat, base } of v.driveMats ?? []) mat.emissiveIntensity = base * look.drive;
    if (look.drive < 1) for (const gl of v.glows) (gl.material as THREE.SpriteMaterial).opacity *= look.drive;
    if (v.plume) v.plume.userData.fade = look.drive;
    if (ship.role === 'fighter') return;
    const wounds = woundCount(damage);
    if (wounds < look.wounds && (v.scars ?? 0) < look.wounds + 4 && this.surfaceCasts < SURFACE_CASTS_A_FRAME) {
      // The same hull is always marked in the same places. Each place is tried once: one that falls on a wound
      // already there widens it, and the next is somewhere else.
      v.scars = (v.scars ?? 0) + 1;
      const rng = new Rng(`scar:${ship.id}:${v.scars}`);
      const along = rng.range(-0.4, 0.4), round = rng.range(0, Math.PI * 2);
      const at = this.surfaceAt(v, along, Math.cos(round), Math.sin(round));
      // Old scars are furrows too, each from its own quarter: a hull is not pocked evenly.
      const width = length * (at ? rng.range(0.028, 0.05) : 0.09);
      const way = new THREE.Vector3(-Math.cos(round) * rng.range(0.2, 1), -Math.sin(round) * rng.range(0.2, 1), rng.range(-1.4, 1.4));
      addWound(damage, at ?? new THREE.Vector3(0, 0, along * length), width, 0.25, way, width * rng.range(0.6, 3));
    }
    if (close && look.venting > 0 && wounds > 0 && this.sim.time >= (v.nextVent ?? 0)) {
      v.nextVent = this.sim.time + (0.5 + this.fxRng.next()) / look.venting;
      // What burns inside is blown out through one of the holes.
      const w = u.uWounds.value[this.fxRng.int(0, MAX_WOUNDS)];
      if (w.w > 0) {
        const g = v.built.group;
        const out = this.tmpC.set(w.x, w.y, 0);
        if (out.lengthSq() < 1e-8) out.set(0, 1, 0);
        out.normalize().applyQuaternion(g.quaternion);
        const at = new THREE.Vector3(w.x, w.y, w.z).applyQuaternion(g.quaternion).add(g.position);
        this.effects.vent(at, out, Math.max(w.w * 1.6, length * 0.04), this.tmpD.set(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM));
        u.uWoundHeat.value[u.uWounds.value.indexOf(w)] = 1;
      }
    }
  }

  /** A hull's extent in its own frame (render units), read once from its class's model. */
  private hullBox(classId: string): HullBox {
    let box = this.hullBoxes.get(classId);
    if (!box) {
      const b = new THREE.Box3().setFromObject(getShipTemplate(classId).group);
      box = { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
      this.hullBoxes.set(classId, box);
    }
    return box;
  }

  /** What killed a hull, as far as it is known: the last blow, if it was recent; a blast it was inside. */
  private fatalBlow(v: ShipVisual): FatalBlow | undefined {
    const ship = v.ship, now = this.sim.time, g = v.built.group;
    for (const blast of this.blasts) {
      if (now - blast.t > 0.4 || g.position.distanceTo(blast.at) > blast.radius) continue;
      // Thrown the way the blast was going: out from where it went off.
      const way = this.tmpA.copy(g.position).sub(blast.at).applyQuaternion(this.tmpQ.copy(g.quaternion).invert()).normalize();
      if (v.blow?.cause === 'nuclear' && now - v.blow.t <= FATAL_BLOW_SECONDS) break;
      return { cause: 'blast', dir: [way.x, way.y, way.z] };
    }
    return v.blow && now - v.blow.t <= FATAL_BLOW_SECONDS ? v.blow : ship.role === 'fighter' ? undefined : { cause: 'kinetic' };
  }

  /** A burst on a dying hull: fire (or a discharge) breaking out through the plating, and the hole it leaves. */
  private deathBurst(v: ShipVisual, burst: DestructionBurst, drift: THREE.Vector3, quiet = false): void {
    const group = v.built.group, length = v.built.lengthUnits;
    const on = v.damage ? this.surfaceAt(v, burst.along, burst.across, burst.up) : undefined;
    // Where no plating is found (open space between a Reaper's limbs), the burst is on the hull's axis, as it was.
    const local = on ?? new THREE.Vector3(burst.across * length * 0.05, burst.up * length * 0.04, burst.along * length);
    if (burst.wound > 0 && v.damage) addWound(v.damage, local, burst.wound * length, 1);
    if (quiet) return;
    const at = local.clone().applyQuaternion(group.quaternion).add(group.position);
    if (burst.arc) this.effects.arc(at, length * burst.scale * 0.45, v.ship.faction === 'reaper' ? v.built.glowColor : getFaction(v.ship.faction).engineColourHex, drift);
    else this.effects.secondary(at, length * burst.scale, drift);
  }

  private updateDying(v: ShipVisual, dt: number): void {
    const ship = v.ship;
    const group = v.built.group;
    if (!v.dying) {
      // A hull that is not being drawn as itself (too far, out of the picture) dies in its fireball.
      const shown = group.visible && v.lod !== 'point';
      const plan = destructionPlan(ship.role, ship.id, shown ? this.fatalBlow(v) : undefined);
      v.dying = { timer: 0, plan, next: 0, shown };
      if (shown) this.deaths[plan.style] = (this.deaths[plan.style] ?? 0) + 1;
      if (!shown || (plan.duration < 0.2 && !plan.sections.length)) {
        this.finishDeath(v);
        return;
      }
      this.ensureDamage(v);
      if (plan.staged && v.seamMats && v.emberMats && v.reaperRig) {
        // A Reaper killed outright never passed through the damage glow: its seams are hot now.
        const glow = reaperDamageGlow(0, this.sim.time, v.reaperRig.phase, this.damageGlow);
        for (const mat of v.seamMats) { mat.color.copy(glow.seam); mat.emissive.copy(glow.seam); mat.emissiveIntensity = glow.seamIntensity; }
        for (const mat of v.emberMats) { mat.emissive.setRGB(glow.ember, glow.ember * 0.12, 0); mat.emissiveIntensity = 1; }
      }
      v.dying.seamBase = (v.seamMats ?? []).map(mat => mat.emissiveIntensity);
      v.dying.glowBase = v.glows.map(gl => (gl.material as THREE.SpriteMaterial).opacity);
    }
    const d = v.dying, plan = d.plan;
    d.timer += dt;
    const f = Math.min(1, d.timer / plan.duration);
    // Keep drifting on the last velocity.
    const drift = this.tmpA.set(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM * 0.6).clone();
    group.position.addScaledVector(drift, dt);
    const length = v.built.lengthUnits;
    if (plan.staged) {
      // The hull lists, slowly and then faster; the lights surge and fail; the limbs curl in.
      const list = deathList(f);
      group.rotateZ(dt * list.roll);
      group.rotateX(dt * list.pitch);
      const light = deathLight(f, this.sim.time, v.reaperRig?.phase ?? 0);
      (v.seamMats ?? []).forEach((mat, i) => { mat.emissiveIntensity = (d.seamBase?.[i] ?? mat.emissiveIntensity) * light; });
      v.glows.forEach((gl, i) => { (gl.material as THREE.SpriteMaterial).opacity = (d.glowBase?.[i] ?? 0) * Math.min(1, light); });
      if (v.reaperRig && isArticulatedReaper(ship)) animateReaperRig(v.reaperRig, ship, this.sim.time, dt * 1.8, false);
    } else {
      // The hull turns as the blow left it; its lights stutter out and its drive dies.
      group.rotateZ(dt * plan.list.roll);
      group.rotateX(dt * plan.list.pitch);
      group.rotateY(dt * plan.list.yaw);
      const stutter = Math.sin(this.sim.time * 31 + length) * Math.sin(this.sim.time * 7.3) > -0.2 ? 1 : 0.15;
      const fail = (1 - f) * (1 - f) * stutter;
      for (const { mat, base } of v.lightMats ?? []) mat.emissiveIntensity = base * fail;
      for (const { mat, base } of v.driveMats ?? []) mat.emissiveIntensity = base * fail;
      v.glows.forEach((gl, i) => { (gl.material as THREE.SpriteMaterial).opacity = (d.glowBase?.[i] ?? 0) * fail; });
      if (v.plume) v.plume.userData.fade = fail;
      // A craft out of control leaves its fire behind it.
      if (plan.style === 'spiral') this.effects.trail(this.tmpC.set(0, 0, -length * 0.45).applyQuaternion(group.quaternion).add(group.position).clone(), drift, Math.max(0.12, length * 0.55));
    }
    if (v.damage) {
      const u = v.damage.uniforms;
      this.followDamage(v);
      // What burns inside grows until the hull parts; the plating scorches.
      u.uInner.value = Math.max(u.uInner.value, plan.inner * (0.25 + 0.75 * f));
      u.uChar.value = Math.max(u.uChar.value, 0.2 + 0.35 * f);
      coolWounds(v.damage, dt, 0.35);
      if (plan.burn && d.timer >= plan.burn.start) {
        const b = plan.burn;
        u.uBurn.value.set(b.centre[0] * length, b.centre[1] * length, b.centre[2] * length, Math.min(1, (d.timer - b.start) / b.seconds) * b.radius * length);
        u.uBurnHeat.value = 1;
      }
    }
    // Fires breaking out of the hull itself, in the ship's own axes.
    while (d.next < plan.bursts.length && plan.bursts[d.next].t <= d.timer) this.deathBurst(v, plan.bursts[d.next++], drift);
    if (d.timer >= plan.duration) this.finishDeath(v);
  }

  /**
   * The break. A hull that is being drawn as itself is torn into the sections of its plan, which drift off as
   * wrecks (wrecks.ts); a Reaper's limbs come away whole first. Anything else (a fighter, a hull too far off, a
   * plan that leaves nothing) goes in its fireball.
   */
  private finishDeath(v: ShipVisual): void {
    const ship = v.ship, group = v.built.group, length = v.built.lengthUnits, d = v.dying!, plan = d.plan;
    const reaper = ship.faction === 'reaper';
    const pos = group.position.clone();
    const vel = new THREE.Vector3(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM * 0.5);
    for (const gl of v.glows) gl.visible = false;
    if (v.plume) v.plume.visible = false;
    let sections = 0;
    if (d.shown && plan.sections.length && group.visible) {
      const damage = this.ensureDamage(v);
      this.followDamage(v);
      // A hull that parts at once still shows where it was hit.
      while (d.next < plan.bursts.length) this.deathBurst(v, plan.bursts[d.next++], vel, d.next > 2);
      if (plan.burn && damage.uniforms.uBurn.value.w <= 0) {
        damage.uniforms.uBurn.value.set(plan.burn.centre[0] * length, plan.burn.centre[1] * length, plan.burn.centre[2] * length, 0.001);
        damage.uniforms.uBurnHeat.value = 1;
      }
      damage.uniforms.uInner.value = Math.max(damage.uniforms.uInner.value, plan.inner);
      // A Reaper's limbs come away whole, outward from the break; its body is what is torn.
      if (v.reaperRig) this.effects.throwPieces(pos, explosionSize(length), collectLimbs(group), vel, true);
      this.effects.rupture(pos, length, vel, plan.flash, plan.shards, reaper);
      if (plan.core) {
        const core = plan.burn ? new THREE.Vector3(plan.burn.centre[0], plan.burn.centre[1], plan.burn.centre[2]).multiplyScalar(length).applyQuaternion(group.quaternion).add(pos) : pos;
        this.effects.coreBreach(core, length, vel, this.detonationDetail(core, 600));
      }
      sections = this.effects.wrecks.breakUp(group, damage, plan, length, this.hullBox(ship.classId), vel, reaper, ship.id);
      // The wreck has the hull's materials now, and ends them when it is gone.
      if (sections) v.damage = v.seamMats = v.emberMats = v.lightMats = v.driveMats = undefined;
    }
    if (!sections) {
      this.effects.explosion(pos, length, reaper, [], vel);
      this.scene.remove(group);
      if (v.damage) { disposeHullDamage(v.damage); v.damage = v.seamMats = v.emberMats = v.lightMats = v.driveMats = undefined; }
    }
    if (plan.staged) this.onBreakup?.(ship.role, pos);
    v.removed = true;
    const camDist = this.rig.camera.position.distanceTo(pos);
    this.rig.addShake(Math.min(1, (length * 30) / Math.max(50, camDist)));
    if (this.followId === ship.id && this.rig.mode !== 'gunnery') this.followId = undefined;
    this.selectedIds.delete(ship.id);
  }

  /**
   * The ships whose every point-defence laser carries a signature. The simulation resolves such a weapon as it
   * does a GARDIAN laser and leaves a trace for the view to draw; the view draws the shot as the weapon's own
   * (effects.pulse) and so must not draw the trace as well. A trace does not say whose it is, but it begins on
   * its ship: one that begins within one of these hulls is that ship's. Counted again when ships are added.
   */
  private ownPointDefence(sim: BattleLike): ShipState[] {
    if (this.ownPdCounted !== sim.ships.length) {
      this.ownPdCounted = sim.ships.length;
      this.ownPd = sim.ships.filter((s) => { const pd = s.weapons.filter((w) => w.def.kind === 'gardian'); return pd.length > 0 && pd.every((w) => w.def.signature === 'pulse_laser' || w.def.signature === 'plasma_cannon'); });
    }
    return this.ownPd;
  }

  private readonly skipOwnFlash = (from: { x: number; y: number; z: number }): boolean => {
    for (const s of this.ownPd) {
      if (!s.alive) continue;
      const dx = from.x - s.pos.x, dy = from.y - s.pos.y, dz = from.z - s.pos.z, reach = s.lengthKm * 0.62 + 0.4;
      if (dx * dx + dy * dy + dz * dz <= reach * reach) return true;
    }
    return false;
  };

  /**
   * A weapon that is seen to charge before it fires: in the last `lead` seconds of its reload, with a target it
   * could fire on within reach, light gathers at its muzzle (effects.chargeGlow), and whoever listens is told once
   * as it begins.
   */
  private showCharge(ship: ShipState, w: WeaponState, signature: WeaponSignature, lead: number): void {
    if (w.beamRemaining > 0 || w.cooldown > lead) { this.charging.delete(w); return; }
    if (w.ammo !== undefined && w.ammo <= 0) return;
    const share = chargeShare(w.cooldown, lead);
    if (share <= 0) return;
    const t = ship.targetId ? this.sim.getShip(ship.targetId) : undefined;
    if (!t?.alive || t.escaped) return;
    const dx = t.pos.x - ship.pos.x, dy = t.pos.y - ship.pos.y, dz = t.pos.z - ship.pos.z, reach = w.def.range * 1.05;
    if (dx * dx + dy * dy + dz * dz > reach * reach) return;
    // The light is drawn on a hull that is drawn as its own model; the charge is announced wherever the hull is.
    const v = this.visuals.get(ship.id), shown = v && !v.removed && v.built.group.visible;
    const at = shown ? weaponMuzzleInto(this.tmpC, v.built.group, v.built.muzzle, w) : this.tmpC.set(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
    if (shown) this.effects.chargeGlow(at, share, signature, w.def.damage, w.index + ship.pointValue);
    if (!this.charging.has(w)) { this.charging.add(w); this.onWeaponCharge?.(ship, w, at); }
  }

  /**
   * A signature weapon has fired: what is seen at the hull as it does. A MAC's discharge at the bow; a missile, a
   * torpedo or a bolt leaving its pod, rack, tube or turret; and for a weapon the simulation resolves at once (as
   * it does a point-defence laser), the shot itself, crossing to what it was fired at.
   */
  private signatureFired(ship: ShipState, w: WeaponState, targetId: string): void {
    const signature = w.def.signature!;
    const v = this.visuals.get(ship.id);
    const mount = v ? undefined : weaponWorldOffset(ship, w);
    const pose = v ? weaponFlashPose(v.built.group, v.built.muzzle, w) : {
      position: new THREE.Vector3(mount!.x, mount!.y, mount!.z).multiplyScalar(KM),
      direction: new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z).normalize(),
    };
    const pov = this.rig.mode === 'gunnery' && ship.id === this.followId;
    if (signature === 'mac') {
      const heavy = w.def.damage >= MAC_HEAVY;
      this.effects.macDischarge(pose.position, pose.direction, muzzleFlashSize(w.def.damage, pov) * 1.35, heavy);
      this.rig.addShake(pov ? 0.2 : heavy ? 0.08 : 0.04);
      if (this.rig.mode === 'projectile') this.projectileTrack = { id: this.sim.projectiles[this.sim.projectiles.length - 1]?.id ?? 0 };
      return;
    }
    if (signature === 'energy_projector') return; // its glow and its beam are drawn from the weapon's own state
    // Whatever leaves a pod or a rack leaves it outward: away from the hull's axis where the mount is off it.
    const centre = this.tmpA.set(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
    const outward = pose.position.clone().sub(centre);
    outward.addScaledVector(pose.direction, -outward.dot(pose.direction) * 0.6);
    if (outward.lengthSq() < 1e-6 || w.def.arc < 180) outward.copy(pose.direction); else outward.normalize();
    if ((signature === 'pulse_laser' || signature === 'plasma_cannon') && w.def.kind === 'gardian') {
      // Resolved in the tick it was fired: draw the shot going to what it was fired at.
      let to: { x: number; y: number; z: number } | undefined = this.sim.getShip(targetId)?.pos;
      if (!to && targetId.startsWith('missile-')) {
        const id = Number(targetId.slice(8));
        to = this.sim.missiles.find((m) => m.id === id)?.pos;
        // The shot that killed it: the missile is gone already, and the simulation's next word says where it died.
        if (!to) { if (this.pendingPulses.size > 64) this.pendingPulses.clear(); this.pendingPulses.set(id, { from: pose.position, signature }); }
      }
      if (to) this.effects.pulse(pose.position, this.tmpB.set(to.x, to.y, to.z).multiplyScalar(KM), signature);
      return;
    }
    const size = signature === 'plasma_torpedo' ? 1.5 : signature === 'archer' ? 1.1 + 0.8 * Math.min(1, w.def.damage / 3000) : signature === 'javelin' || signature === 'overload' ? 0.8 : 0.5;
    this.effects.launchFlash(signature, pose.position, outward, pov ? size * 0.6 : size);
  }

  private processEvents(): void {
    const q = this.eventQueue;
    this.eventQueue = [];
    for (const e of q) {
      switch (e.type) {
        case 'weapon_fired': {
          // Natural cinematic opportunity: the sim has actually fired a
          // high-energy main beam. The camera observes an existing action;
          // it never invents a shot, kill, target or combat order.
          if (this.sim.rules.special.reaperHardcore && e.kind === 'reaper_beam' &&
              this.rig.mode === 'cinematic' && this.cine.age > 5) {
            const shooter = this.sim.getShip(e.shipId);
            const weapon = shooter?.weapons[e.weaponIndex];
            const target = e.targetId ? this.sim.getShip(e.targetId) : undefined;
            if (shooter?.role === 'reaper_capital' && weapon?.def.id === 'reaper_capital_beam' &&
                weapon.beamHit && target?.alive) {
              this.cine = { fromId: shooter.id, toId: target.id, age: 0, hold: 6, kind: 'beam', shot: ++this.shotNumber,
                move: { kind: 'arc', side: this.directorRng.next() < 0.5 ? 1 : -1, hold: 6 } };
            }
          }
          if(this.rig.mode==='gunnery'&&e.shipId===this.followId){
            const shooter=this.sim.getShip(e.shipId);
            if(shooter&&isMainGunShot(shooter,e.weaponIndex)){
              this.gunneryShot={t:e.t,shipId:e.shipId,targetId:e.targetId,weaponIndex:e.weaponIndex,kind:e.kind};
              this.rig.addShake(.045);
            }
          }
          const ship = this.sim.getShip(e.shipId);
          const v = ship ? this.visuals.get(ship.id) : undefined;
          if (!ship) break;
          const w = ship.weapons[e.weaponIndex];
          if (!w) break;
          // Another navy's weapon fires as its own, whatever kind the simulation resolves it as.
          if (w.def.signature) { this.signatureFired(ship, w, e.targetId); break; }
          if (e.kind !== 'mass_accelerator') break;
          const big = w.def.damage >= 600;
          if (!big && Math.random() > 0.35) break; // thin out small-gun flashes
          const worldMuzzle = v ? undefined : weaponWorldOffset(ship, w);
          const pose = v ? weaponFlashPose(v.built.group, v.built.muzzle, w) : {
            position: new THREE.Vector3(worldMuzzle!.x, worldMuzzle!.y, worldMuzzle!.z).multiplyScalar(KM),
            direction: new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z).normalize()
          };
          const pov = this.rig.mode === 'gunnery' && ship.id === this.followId;
          this.effects.muzzleFlash(pose.position, pose.direction, muzzleFlashSize(w.def.damage, pov), ship.faction === 'reaper');
          if (w.def.blast) {
            // A gun whose round carries a blast: the discharge is in the round's colour and is felt.
            this.effects.lanceDischarge(pose.position, pose.direction, muzzleFlashSize(w.def.damage, pov), tracerColour(w.def));
            this.rig.addShake(pov ? 0.22 : 0.07);
          }
          if (big && this.rig.mode === 'projectile') this.projectileTrack = { id: this.sim.projectiles[this.sim.projectiles.length - 1]?.id ?? 0 };
          break;
        }
        case 'projectile_impact': {
          const t = this.sim.getShip(e.targetId);
          const v = t ? this.visuals.get(t.id) : undefined;
          const pos = new THREE.Vector3(e.pos.x * KM, e.pos.y * KM, e.pos.z * KM);
          // A nuclear warhead goes off against whatever stopped it: the barrier where one held, the plating where none did.
          const shooter = e.weaponId ? this.sim.getShip(e.shipId) : undefined;
          if (t && shooter?.weapons.some((w) => w.def.id === e.weaponId && w.def.warhead === 'nuclear')) {
            const centre = this.tmpB.set(t.pos.x * KM, t.pos.y * KM, t.pos.z * KM);
            const outward = pos.clone().sub(centre);
            if (outward.lengthSq() < 1e-6) outward.set(shooter.pos.x * KM, shooter.pos.y * KM, shooter.pos.z * KM).sub(centre);
            const length = v?.built.lengthUnits ?? getShipTemplate(t.classId).lengthUnits;
            // A missile is reported at its own place, a kilometre off; the warhead is drawn at the surface it met.
            const surface = centre.clone().addScaledVector(outward.clone().normalize(), Math.min(outward.length(), length * 0.5));
            if (v && e.barrierDamage > 3) this.effects.barriers.hit(t.id, t.classId, v.built.group, surface, e.barrierDamage * 3);
            if (v && !v.removed && e.hullDamage > 0) {
              this.woundAt(v, surface, e.hullDamage);
              this.noteBlow(v, 'nuclear', surface, this.tmpD.copy(outward).negate());
              if (v.damage) v.innerFlash = Math.max(v.innerFlash ?? 0, 1.5);
            }
            this.effects.externalDetonation(surface, outward, e.damage, e.hullDamage, length, new THREE.Vector3(t.vel.x, t.vel.y, t.vel.z).multiplyScalar(KM),
              this.hullAnchor(t.id), this.detonationDetail(surface, e.damage));
            break;
          }
          const struckBy = e.weaponId ? shooter?.weapons.find((w) => w.def.id === e.weaponId)?.def.signature : undefined;
          // An overload warhead lights the barrier over a wide area: it is the barrier it is made to break.
          if (v && e.barrierDamage > 3) this.effects.barriers.hit(t!.id, t!.classId, v.built.group, pos, e.barrierDamage * (struckBy === 'overload' ? 8 : 1), false, shieldStyle(t!.faction));
          if (v && !v.removed && e.hullDamage > 0 && !e.glancing) {
            // The round has reached the plating: it leaves its mark, and if the hull dies of it, this is how.
            const from = this.sim.getShip(e.shipId);
            const beam = e.damageType === 'reaper_beam' || e.damageType === 'thanix_stream' || e.damageType === 'laser';
            const way = from ? this.tmpD.set(e.pos.x - from.pos.x, e.pos.y - from.pos.y, e.pos.z - from.pos.z) : undefined;
            this.woundAt(v, pos, e.hullDamage, 1, way, beam ? 2.6 : 1.8);
            this.noteBlow(v, beam ? 'beam' : 'kinetic', pos, way ?? this.tmpD.set(0, 0, 1));
          }
          // An energy shield answers a blow in its own way, whatever the blow was.
          if (t && !e.glancing && e.barrierDamage > e.hullDamage && e.barrierDamage > 3 && shieldStyle(t.faction) === 'energy') {
            this.effects.shieldFlare(pos, e.barrierDamage, v && !v.removed ? v.built.group.position : undefined, this.tmpD.set(t.vel.x, t.vel.y, t.vel.z).multiplyScalar(KM));
            break;
          }
          // A signature weapon strikes as its own kind of thing (a MAC's kinetic blow, plasma that splashes and boils).
          if (struckBy && !e.glancing && this.effects.signatureImpact(struckBy, pos, e.barrierDamage, e.hullDamage, v && !v.removed ? v.built.group.position : undefined,
            t ? this.tmpD.set(t.vel.x, t.vel.y, t.vel.z).multiplyScalar(KM) : undefined)) {
            if (struckBy === 'mac' && e.hullDamage > 400) this.rig.addShake(Math.min(0.1, (v ? v.built.lengthUnits : 2) * 4 / Math.max(50, this.rig.camera.position.distanceTo(pos))));
            break;
          }
          this.effects.impact(pos, e.barrierDamage, e.hullDamage, v ? v.built.lengthUnits * 0.55 : 2, () => (v && !v.removed ? v.built.group.position : undefined), e.damageType, e.glancing);
          break;
        }
        case 'blast': {
          const shooter = this.sim.getShip(e.shipId);
          const weapon = shooter?.weapons.find((w) => w.def.id === e.weaponId)?.def;
          const from = shooter ? new THREE.Vector3(e.pos.x - shooter.pos.x, e.pos.y - shooter.pos.y, e.pos.z - shooter.pos.z) : new THREE.Vector3(0, 0, 1);
          this.effects.kineticBlast(new THREE.Vector3(e.pos.x * KM, e.pos.y * KM, e.pos.z * KM), e.radius * KM, tracerColour(weapon), from);
          this.blasts.push({ t: e.t, at: new THREE.Vector3(e.pos.x * KM, e.pos.y * KM, e.pos.z * KM), radius: e.radius * KM });
          if (this.blasts.length > 8) this.blasts.shift();
          this.rig.addShake(0.16);
          break;
        }
        case 'hades_detonation': {
          const ship = this.sim.getShip(e.targetId);
          const visual = ship ? this.visuals.get(ship.id) : undefined;
          if (!ship || visual?.removed) break;
          // The simulation has confirmed it: the round reached the hull and its warhead went off inside.
          const centre = new THREE.Vector3(e.pos.x * KM, e.pos.y * KM, e.pos.z * KM);
          const length = visual?.built.lengthUnits ?? getShipTemplate(ship.classId).lengthUnits;
          const entry = e.entry ? new THREE.Vector3(e.entry.x * KM, e.entry.y * KM, e.entry.z * KM)
            : centre.clone().addScaledVector(this.tmpA.set(ship.heading.x, ship.heading.y, ship.heading.z), -length * 0.3);
          this.effects.internalDetonation(entry, centre, e.payloadDamage, e.internalDamage, length, new THREE.Vector3(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM),
            this.hullAnchor(ship.id), this.detonationDetail(centre, e.payloadDamage));
          if (visual && visual.built.group.visible) {
            // Where the round went in, and the light of its warhead inside the hull, seen through every hole in it.
            this.woundAt(visual, entry, Math.max(e.internalDamage, ship.maxHull * 0.02));
            this.noteBlow(visual, 'nuclear', entry, this.tmpD.copy(centre).sub(entry));
            if (visual.damage) visual.innerFlash = Math.max(visual.innerFlash ?? 0, 2.5);
          }
          break;
        }
        case 'barriers_down': {
          const ship = this.sim.getShip(e.shipId);
          const visual = ship ? this.visuals.get(ship.id) : undefined;
          if (ship && visual) this.effects.barriers.hit(ship.id, ship.classId, visual.built.group, visual.built.group.position, 0, true, shieldStyle(ship.faction));
          break;
        }
        case 'missile_intercepted': {
          const at = new THREE.Vector3(e.pos.x * KM, e.pos.y * KM, e.pos.z * KM), shot = this.pendingPulses.get(e.missileId);
          if (shot) { this.effects.pulse(shot.from, at, shot.signature); this.pendingPulses.delete(e.missileId); }
          this.effects.impact(at, 0, 30, 1, () => undefined, 'warhead');
          break;
        }
        case 'ftl_spin_up':
          this.driveSpin.set(e.fleetId, { from: e.t, at: e.at });
          break;
        case 'ftl_jump': {
          this.driveSpin.delete(e.fleetId);
          let drawn = 0;
          for (const id of e.shipIds) {
            const ship = this.sim.getShip(id);
            if (!ship || ship.role === 'fighter' || drawn >= FTL_STREAKS) continue;
            drawn++;
            const to = new THREE.Vector3(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
            this.driveStreaks.push({ from: to.clone().sub(new THREE.Vector3(e.delta.x, e.delta.y, e.delta.z).multiplyScalar(KM)), to, size: Math.max(1.2, ship.lengthKm * KM), born: e.t, shipId: id });
          }
          this.jumpsDrawn++;
          break;
        }
        case 'ftl_leave': {
          // A fleet leaving for another place: each hull goes the way it was heading, and what is seen is the flash
          // where it was and the streak of its going.
          let drawn = 0;
          for (const id of e.shipIds) {
            const ship = this.sim.getShip(id);
            if (!ship || ship.role === 'fighter' || drawn >= FTL_STREAKS) continue;
            drawn++;
            const at = new THREE.Vector3(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
            const away = new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z).multiplyScalar(Math.max(60, ship.lengthKm * KM * 10));
            this.driveStreaks.push({ from: at.clone().add(away), to: at, size: Math.max(1.2, ship.lengthKm * KM), born: e.t, shipId: '' });
          }
          this.jumpsDrawn++;
          break;
        }
        case 'ship_deployed': {
          // A hull that comes into a battle already begun arrives out of a jump: the flash of it, and no streak.
          const ship = e.t > 0.5 ? this.sim.getShip(e.shipId) : undefined;
          if (ship && ship.role !== 'fighter' && !ship.carrierId && this.driveStreaks.length < FTL_STREAKS * 2) {
            const to = new THREE.Vector3(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
            const back = new THREE.Vector3(ship.heading.x, ship.heading.y, ship.heading.z).multiplyScalar(-Math.max(40, ship.lengthKm * KM * 6));
            this.driveStreaks.push({ from: to.clone().add(back), to, size: Math.max(1.2, ship.lengthKm * KM), born: e.t, shipId: e.shipId });
          }
          break;
        }
        case 'ship_destroyed': {
          const v = this.visuals.get(e.shipId);
          this.streamKill(e);
          // A distant GPU-instanced hull still produces a full explosion when
          // destroyed; only its close-up debris pieces require a hero mesh.
          if (!v) {
            const ship = this.sim.getShip(e.shipId);
            if (ship) {
              const at = new THREE.Vector3(ship.pos.x, ship.pos.y, ship.pos.z).multiplyScalar(KM);
              this.effects.explosion(at, getShipTemplate(ship.classId).lengthUnits, ship.faction === 'reaper');
              // No hero mesh, so no staged death is shown: the breakup is now.
              if (isStagedDeath(ship.role)) this.onBreakup?.(ship.role, at);
            }
          }
          if (v && this.rig.mode === 'cinematic' && this.cine.age >= 5 && (e.role === 'dreadnought' || e.role === 'reaper_capital' || e.role === 'carrier')) {
            // Cinematic director jumps to capital ship deaths.
            // Drawing back from the wreck as it breaks up.
            this.cine = { fromId: e.shipId, toId: undefined, age: 0, hold: 7, wreck: true, shot: ++this.shotNumber,
              move: { kind: 'pull', side: this.directorRng.next() < 0.5 ? 1 : -1, hold: 7 } };
          }
          break;
        }
        default:
          break;
      }
    }
  }

  /** Where a hull's centre is drawn now, for an effect that stays with it; undefined once the hull is gone. */
  private hullAnchor(shipId: string): () => THREE.Vector3 | undefined {
    const at = new THREE.Vector3();
    return () => {
      const visual = this.visuals.get(shipId);
      if (visual && !visual.removed && visual.built.group.visible) return visual.built.group.position;
      const ship = this.sim.getShip(shipId);
      return ship?.alive && !ship.escaped ? at.set(ship.pos.x * KM, ship.pos.y * KM, ship.pos.z * KM) : undefined;
    };
  }

  /** How much of a detonation is worth drawing from where the camera is: all of it, or (a few pixels across) its flash alone. */
  private detonationDetail(position: THREE.Vector3, payload: number): number {
    const size = 0.8 + 0.8 * Math.log10(1 + Math.max(0, payload) / 40);
    return size / Math.max(1, position.distanceTo(this.rig.camera.position)) < DETONATION_DETAIL_ANGLE ? 0 : 1;
  }

  /**
   * A detonation has gone off. The camera's exposure is pulled down by as much as it fills the picture and comes
   * back by itself; the camera is knocked if it is close; the bridge's windows are lit; and whoever plays the sound
   * is told. A detonation behind the camera is still light on everything in front of it, at a third.
   */
  private detonationSeen(moment: DetonationMoment): void {
    const { plan, position } = moment, camera = this.rig.camera;
    const away = this.tmpA.copy(position).sub(camera.position), distance = Math.max(1, away.length());
    const apparent = plan.flash.radius / distance;
    const ahead = away.multiplyScalar(1 / distance).dot(this.tmpB.set(0, 0, -1).applyQuaternion(camera.quaternion)) > 0.2 ? 1 : 0.33;
    const fill = Math.min(1, apparent * 7) * ahead, reduced = this.settings.reducedFlash ? REDUCED_FLASH : 1;
    const dip = plan.exposure.dip * fill * reduced;
    if (dip > this.exposureDip) { this.exposureDip = dip; this.exposureRecovery = plan.exposure.recovery; }
    if (plan.shake > 0) this.rig.addShake(plan.shake * Math.min(1, (plan.radius * 60) / distance));
    this.interior?.flash(Math.min(2.4, apparent * 60 * (1 + plan.tier)) * reduced, plan.kind === 'external' ? 0xeaf2ff : 0xffe0b0);
    this.onDetonation?.(moment, distance);
  }

  // ------------------------------------------------------------- cameras

  private subjectFor(ship: ShipState | undefined): CameraSubject | undefined {
    if (!ship) return undefined;
    const v = this.visuals.get(ship.id);
    const a = this.alpha;
    // The heading between simulation steps, as the hull itself is drawn: taken at the steps, a turning hull
    // swung the chase camera round it twenty times a second.
    const heading = new THREE.Vector3(ship.prevHeading.x + (ship.heading.x - ship.prevHeading.x) * a, ship.prevHeading.y + (ship.heading.y - ship.prevHeading.y) * a,
      ship.prevHeading.z + (ship.heading.z - ship.prevHeading.z) * a).normalize();
    return {
      id: ship.id,
      position: new THREE.Vector3(
        (ship.prevPos.x + (ship.pos.x - ship.prevPos.x) * a) * KM,
        (ship.prevPos.y + (ship.pos.y - ship.prevPos.y) * a) * KM,
        (ship.prevPos.z + (ship.pos.z - ship.prevPos.z) * a) * KM
      ),
      velocity: new THREE.Vector3(ship.vel.x, ship.vel.y, ship.vel.z).multiplyScalar(KM),
      heading,
      size: v?.built.lengthUnits ?? getShipTemplate(ship.classId).lengthUnits,
      seat: this.rig.mode === 'cockpit' ? this.seatOf(ship) : seatFor(ship.role, ship.faction),
      up: drawnUp(ship, heading, this.sim.time, new THREE.Vector3()),
    };
  }

  /** The cockpit camera's seat in this ship: a warship's bridge stands on its hull's back, measured once for its class. */
  private seatOf(ship: ShipState): Seat {
    const table = seatFor(ship.role, ship.faction);
    if (cockpitStyle(ship.role, ship.faction) !== 'bridge') return table;
    let seat = this.bridgeSeats.get(ship.classId);
    if (!seat) {
      const template = getShipTemplate(ship.classId);
      seat = fitBridgeSeat(readHull(template.group, template.lengthUnits), template.lengthUnits, table);
      this.bridgeSeats.set(ship.classId, seat);
    }
    return seat;
  }

  /** The bridge round the cockpit camera: shown on a warship, lit and its instruments read each frame; gone otherwise. */
  private syncInterior(dt: number, subject: CameraSubject | undefined): void {
    const ship = this.rig.mode === 'cockpit' && subject?.id ? this.sim.getShip(subject.id) : undefined;
    if (this.settings.interiors === false || !subject || !ship?.alive || ship.escaped || cockpitStyle(ship.role, ship.faction) !== 'bridge') {
      if (this.interior?.active) { this.interior.hide(); this.bloom?.setOverlay(null); this.interiorIdle = 0; }
      // The bridge's own picture is as large as the battle's: kept through a cut to the gun camera and back, let
      // go once the camera has been elsewhere for half a minute.
      else if (this.interior && this.interiorIdle < INTERIOR_KEEP_SECONDS && (this.interiorIdle += dt) >= INTERIOR_KEEP_SECONDS) this.bloom?.releaseOverlay();
      return;
    }
    if (!this.interior) { this.interior = new InteriorView(); this.interior.setEnvironment(this.scene.environment); }
    const room = this.interior;
    room.show(ship);
    // The sun, in the seat's own frame: x to starboard, y up, the bow at −z.
    const up = this.rig.seatUp, right = this.tmpA.crossVectors(subject.heading, up).normalize(), sun = this.env.sunDirection;
    const target = ship.targetId ? this.sim.getShip(ship.targetId) : undefined;
    room.update(dt, {
      ship, target: target?.alive && !target.escaped ? target : undefined, ships: this.sim.ships,
      sun: this.tmpB.set(sun.dot(right), sun.dot(up), -sun.dot(subject.heading)),
      glanceYaw: this.rig.glanceYaw, glancePitch: this.rig.glancePitch,
      fov: this.rig.camera.fov, aspect: this.rig.camera.aspect, seconds: performance.now() / 1000,
    });
    this.bloom?.setOverlay(room);
  }

  sideCentre(side: 'A' | 'B'): THREE.Vector3 {
    const c = new THREE.Vector3();
    let n = 0;
    for (const s of this.sim.ships) {
      if (s.side !== side || !s.alive || s.escaped || s.role === 'fighter') continue;
      c.add(this.tmpA.set(s.pos.x, s.pos.y, s.pos.z).multiplyScalar(KM));
      n++;
    }
    return n > 0 ? c.multiplyScalar(1 / n) : c;
  }

  private updateCamera(dt: number): void {
    const sim = this.sim;
    const fleetCentre = this.sideCentre(sim.config.perspectiveSide);
    let subject: CameraSubject | undefined;
    if (this.rig.mode === 'follow' || this.rig.mode === 'cockpit' || this.rig.mode === 'chase') {
      const id = this.followId ?? [...this.selectedIds][0];
      const ship = id ? sim.getShip(id) : undefined;
      subject = this.subjectFor(ship && ship.alive ? ship : undefined);
      if (!subject) {
        // Default to the most valuable friendly ship.
        const best = sim.ships.filter((s) => s.alive && !s.escaped && s.side === sim.config.perspectiveSide).sort((a, b) => b.pointValue - a.pointValue)[0];
        if (best) this.followId = best.id;
        subject = this.subjectFor(best);
      }
    } else if (this.rig.mode === 'reaper') {
      const id = this.followId;
      let ship = id ? sim.getShip(id) : undefined;
      if (!ship || !ship.alive || ship.faction !== 'reaper') {
        ship = sim.ships.filter((s) => s.alive && !s.escaped && s.faction === 'reaper').sort((a, b) => b.pointValue - a.pointValue)[0];
        if (ship) this.followId = ship.id;
      }
      subject = this.subjectFor(ship);
    }
    let gunnery: { position: THREE.Vector3; aim: THREE.Vector3; signalLost?: boolean } | undefined;
    if (this.rig.mode === 'gunnery') {
      const id = this.gunneryLockedShipId ?? this.followId;
      const ship = id ? sim.getShip(id) : undefined;
      if (!ship || !ship.alive || ship.escaped || this.gunnerySignalLost) {
        // Never switch ship, barrel or target after signal loss. Hold the last
        // optical orientation until the user explicitly chooses another POV.
        const station = this.rig.camera.position.clone();
        const aim = station.clone().add(new THREE.Vector3(0,0,-1000).applyQuaternion(this.rig.camera.quaternion));
        gunnery = { position: station, aim, signalLost: true };
      }
      if (ship && ship.alive && !ship.escaped && !this.gunnerySignalLost) {
        // First-person optics always remain on the selected MAIN emitter.
        const weapon = primaryGunneryMount(ship);
        if (weapon) {
          // The fixed barrel shares the hull's interpolated 3D pose. Target
          // changes affect HUD telemetry only, never the optical direction.
          gunnery = gunneryFrame(ship, weapon, this.alpha, this.visuals.get(ship.id)?.built);
        }
      }
    }
    let cinematic: CinematicFrame | undefined;
    if (this.rig.mode === 'cinematic') {
      this.cine.hold -= dt;
      const from = this.cine.fromId ? sim.getShip(this.cine.fromId) : undefined;
      if (this.cine.hold <= 0 || !from || (!from.alive && !this.cine.wreck)) this.pickCinematicShot();
      const f = this.cine.fromId ? sim.getShip(this.cine.fromId) : undefined;
      const t = this.cine.toId ? sim.getShip(this.cine.toId) : undefined;
      const fs = this.subjectFor(f);
      if (fs) {
        cinematic = { from: fs, to: this.subjectFor(t && t.alive ? t : undefined), age: this.cine.age, move: this.cine.move, shot: this.cine.shot };
        const members = (this.cine.members ?? []).map(id => sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped);
        if (members.length >= 3) {
          // Where the hulls are drawn, between simulation steps: taken at the steps, the group's centre moved twenty
          // times a second and the camera with it.
          const a = this.alpha;
          const at = (ship: ShipState): THREE.Vector3 => this.tmpA.set(ship.prevPos.x + (ship.pos.x - ship.prevPos.x) * a,
            ship.prevPos.y + (ship.pos.y - ship.prevPos.y) * a, ship.prevPos.z + (ship.pos.z - ship.prevPos.z) * a).multiplyScalar(KM);
          const centre = new THREE.Vector3();
          for (const ship of members) centre.add(at(ship));
          centre.multiplyScalar(1 / members.length);
          let radius = fs.size;
          for (const ship of members) radius = Math.max(radius, at(ship).distanceTo(centre) + ship.lengthKm * KM * 0.6);
          cinematic.group = { centre, radius, heading: fs.heading };
        }
      }
    }
    let projectile: CameraSubject | undefined;
    if (this.rig.mode === 'projectile') {
      let p = this.projectileTrack ? sim.projectiles.find((x) => x.id === this.projectileTrack!.id) : undefined;
      if (!p) {
        p = [...sim.projectiles].sort((a, b) => b.weapon.damage - a.weapon.damage)[0];
        if (p) this.projectileTrack = { id: p.id };
      }
      if (p) {
        projectile = {
          position: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z).multiplyScalar(KM),
          velocity: new THREE.Vector3(p.vel.x, p.vel.y, p.vel.z).multiplyScalar(KM),
          heading: new THREE.Vector3(p.vel.x, p.vel.y, p.vel.z).normalize(),
          size: 2,
        };
      } else {
        // Between shots: hover near the biggest active beam or the fleet.
        const beamShip = sim.ships.find((s) => s.alive && s.weapons.some((w) => w.beamRemaining > 0 && w.def.kind === 'reaper_beam'));
        subject = this.subjectFor(beamShip);
        if (subject) {
          projectile = { position: subject.position.clone().addScaledVector(subject.heading, subject.size * 0.6), velocity: subject.heading.clone().multiplyScalar(50), heading: subject.heading, size: 2 };
        }
      }
    }
    if (this.rig.mode === 'free') {
      // How far the free camera is from the nearest hull: its speed follows from it (CameraRig.freeReach).
      const at = this.rig.freePos;
      let nearest = Infinity;
      for (const ship of sim.ships) {
        if (!ship.alive || ship.escaped) continue;
        const dx = ship.pos.x * KM - at.x, dy = ship.pos.y * KM - at.y, dz = ship.pos.z * KM - at.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < nearest) nearest = d;
      }
      this.rig.freeReach = Number.isFinite(nearest) ? Math.sqrt(nearest) : 600;
    }
    this.rig.update(dt, { subject, cinematic, projectile, gunnery, fleetCentre });
    this.syncInterior(dt, subject);
  }

  private pickCinematicShot(): void {
    const plan = planShot(this.sim.ships, this.directorRng, { fromId: this.cine.fromId, move: this.cine.move?.kind, kind: this.cine.kind, count: this.cineShot++ }, this.timeScale);
    if (!plan) return;
    const members = plan.wide ? cinematicWing(this.sim.ships, plan.fromId) : [];
    const pairFrom = this.sim.getShip(plan.fromId), pairTo = plan.toId ? this.sim.getShip(plan.toId) : undefined;
    const move: ShotMove = { kind: pairFrom ? steadyMove(plan.move, pairFrom.pos, pairTo?.pos) : plan.move, side: plan.side, hold: plan.hold };
    if (plan.move === 'flyby') {
      // The camera stands beside where the hull will be halfway through the shot, a little above its level.
      const subject = this.subjectFor(this.sim.getShip(plan.fromId));
      if (subject) {
        const across = new THREE.Vector3().crossVectors(subject.heading, new THREE.Vector3(0, 1, 0));
        if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
        across.normalize();
        move.anchor = subject.position.clone().addScaledVector(subject.velocity, this.timeScale * plan.hold * 0.5)
          .addScaledVector(across, plan.side * (subject.size * 1.6 + 2)).add(new THREE.Vector3(0, subject.size * 0.35 + 0.6, 0));
      } else move.kind = 'arc';
    }
    this.cine = { fromId: plan.fromId, toId: plan.toId, age: 0, hold: plan.hold, kind: plan.kind, move, shot: ++this.shotNumber,
      members: members.length ? members : undefined };
  }

  // ------------------------------------------------------------ picking

  /** Pick all live ships, including those represented by GPU instances or points. */
  pick(x: number, y: number, width: number, height: number): ShipState | undefined {
    const cam = this.rig.camera;
    let best: ShipState | undefined;
    let bestD = Infinity;
    for (const ship of this.sim.ships) {
      if (!ship.alive || ship.escaped) continue;
      const v = this.visuals.get(ship.id);
      if (v?.removed) continue;
      const centre = this.tmpB.set(
        (ship.prevPos.x + (ship.pos.x - ship.prevPos.x) * this.alpha) * KM,
        (ship.prevPos.y + (ship.pos.y - ship.prevPos.y) * this.alpha) * KM,
        (ship.prevPos.z + (ship.pos.z - ship.prevPos.z) * this.alpha) * KM
      );
      const p = this.tmpA.copy(centre).project(cam);
      if (p.z > 1 || p.z < -1) continue;
      const sx = (p.x * .5 + .5) * width;
      const sy = (-p.y * .5 + .5) * height;
      const length = v?.built.lengthUnits ?? getShipTemplate(ship.classId).lengthUnits;
      const distance = cam.position.distanceTo(centre);
      const radiusPx = Math.max(14, ((length * .5) / Math.max(1, distance)) *
        (height / (2 * Math.tan(cam.fov * Math.PI / 360))));
      const d = Math.hypot(sx - x, sy - y);
      if (d < radiusPx + 6 && d < bestD) { bestD = d; best = ship; }
    }
    return best;
  }

  /** The living, present ships whose centres are drawn inside a rectangle of the screen and that pass `keep`. */
  shipsInRect(rect: ScreenRect, width: number, height: number, keep: (ship: ShipState) => boolean): ShipState[] {
    const cam = this.rig.camera, found: ShipState[] = [];
    for (const ship of this.sim.ships) {
      if (!ship.alive || ship.escaped || !keep(ship) || this.visuals.get(ship.id)?.removed) continue;
      const p = this.tmpA.set(
        (ship.prevPos.x + (ship.pos.x - ship.prevPos.x) * this.alpha) * KM,
        (ship.prevPos.y + (ship.pos.y - ship.prevPos.y) * this.alpha) * KM,
        (ship.prevPos.z + (ship.pos.z - ship.prevPos.z) * this.alpha) * KM).project(cam);
      if (p.z > 1 || p.z < -1) continue;
      if (rectContains(rect, { x: (p.x * .5 + .5) * width, y: (-p.y * .5 + .5) * height })) found.push(ship);
    }
    return found;
  }

  /** Where a point of the screen falls on the level plane at height `level` (simulation units), if it does. */
  pointOnLevel(x: number, y: number, width: number, height: number, level: number): { x: number; y: number; z: number } | undefined {
    const cam = this.rig.camera;
    const direction = this.tmpA.set((x / width) * 2 - 1, -(y / height) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
    const hit = pointOnLevel(cam.position, direction, level * KM, cam.far);
    return hit && { x: hit.x / KM, y: hit.y / KM, z: hit.z / KM };
  }

  /** Project a world position (km) to screen; returns undefined when behind the camera. */
  project(pos: { x: number; y: number; z: number }, width: number, height: number): { x: number; y: number; depth: number } | undefined {
    const p = this.tmpA.set(pos.x * KM, pos.y * KM, pos.z * KM);
    const depth = p.distanceTo(this.rig.camera.position);
    p.project(this.rig.camera);
    if (p.z > 1) return undefined;
    return { x: (p.x * 0.5 + 0.5) * width, y: (-p.y * 0.5 + 0.5) * height, depth };
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.bloom?.setSize(width, height);
    this.rig.resize(width / Math.max(1, height));
  }

  render(): void {
    if (this.bloom) {
      this.bloom.render();
      this.drawCalls = this.bloom.sceneDrawCalls();
      this.triangles = this.bloom.sceneTriangles();
      return;
    }
    this.renderer.render(this.scene, this.rig.camera);
    this.drawCalls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
    if (this.interior?.active) {
      // The bridge, over the battle: a fresh depth buffer, so the ship's own hull cannot come through its deck.
      const auto = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.interior.scene, this.interior.camera);
      this.renderer.autoClear = auto;
    }
  }

  dispose(): void {
    this.bloom?.dispose();
    this.interior?.dispose();
    this.effects.dispose();
    for (const material of this.plumeMaterials.values()) material.dispose();
    this.plumeMaterials.clear();
    this.endPrewarm(false);
    this.instances.dispose();
    this.glowTex.dispose();
    disposeEnvironment(this.env);
    this.scene.environment?.dispose();
    for (const v of this.visuals.values()) {
      for (const glow of v.glows) glow.material.dispose();
      v.plume?.geometry.dispose();
      if (v.damage) disposeHullDamage(v.damage);
    }
    this.farPoints.geometry.dispose();
    (this.farPoints.material as THREE.Material).dispose();
    // The next battle reuses this canvas/context. Clear texture unpack flags
    // before its renderer creates typed-array 3D placeholder textures.
    this.renderer.resetState();
    this.renderer.dispose();
  }
}
