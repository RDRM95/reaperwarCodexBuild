import { SystemBattle, type SystemConfig } from '@/system/systemBattle';
import { SystemMap } from './systemMap';
import { SOL_SCENARIOS } from '@/system/solScenario';
import { OCULUS_DEFAULT, OCULUS_PER_SHIP, withOculus } from '@/scenarios/oculus';
import { audio, panOf, signatureCues, type SoundId } from '@/audio/engine';
import { shieldStyle } from '@/rendering/visualWeight';
import { deathSounds } from '@/rendering/deathSequence';
import { installShipReferenceInspector } from '@/references/ShipReferenceInspector';
import { DEFAULT_PREFERENCES, storage, type Preferences } from '@/core/storage';
import { applyLocalGpuProfile, shouldApplyLocalGpuProfile } from '@/core/hardwareProfile';
import { BattleView } from '@/rendering/battleView';
import type { CameraMode } from '@/rendering/cameras';
import { BattleSimulation, SIM_DT } from '@/simulation/battle';
import type { BattleLike } from '@/simulation/battleLike';
import { RemoteBattle } from '@/simulation/remoteBattle';
import type { FromWorker } from '@/simulation/simWorkerCore';
import { BATTLESPACE_SCALE } from '@/simulation/constants';
import { buildKeysHelp } from './keysHelp';
import { FORMATION_LABELS, FORMATION_NOTES, type BattleConfig, type BattleEvent, type BattleResult, type FleetOrders, type FormationType, type ShipOrder, type ShipState } from '@/simulation/types';
import { PRESETS, getPreset } from '@/timelines/presets';
import { cloneRules, type RuleSet } from '@/timelines/rules';
import type { ComparisonReport } from '@/scenarios/comparison';
import { buildScenario } from '@/scenarios';
import { assignAreaTargets, isArea, meanLevel, rectBetween, type ScreenRect } from './areaOrders';
import { clear, el } from './dom';
import { BENCHMARK_MEASURE_SECONDS, BENCHMARK_SCENES, BENCHMARK_WARM_UP_BATTLE_SECONDS, formatBenchmark, summariseBenchmark, type BenchmarkReport, type BenchmarkScene, type FrameSample } from './benchmark';
import { applyUiScale, normaliseUiScale } from './tvDisplay';
import { helmDue, helmSent, steerHelm, takeHelm, type Helm } from './helm';
import { TacticalOverlay, type OrderMark, type PlotFrame } from './overlay';
import { SENSORS_ON, frameContacts, fleetStrengths, keyedStages, landmarkNames, liftFromDrag, moveDestination, plotBlend, plotScale, summariseField, zoomAbout, zoomStages,
  type Field, type MoveDisc, type Point3, type SafeArea, type ZoomStages } from './sensors';
import { shipEngagementRange } from '@/simulation/ai';
import { createHud, type Hud } from './screens/hud';
import { renderMenu } from './screens/menu';
import { renderBriefing } from './screens/briefing';
import { renderResults } from './screens/results';
import { renderComparison } from './screens/comparison';
import { renderCodex } from './screens/codex';
import { renderDatabase } from './screens/database';
import { renderCustom } from './screens/custom';
import { renderTimelines } from './screens/timelines';
import { renderSettings } from './screens/settings';
import { renderCampaign, renderCampaignSetup } from './screens/campaign';
import { renderPostWar } from './screens/postwar';
import { renderSaves } from './screens/saves';
import { createPostWar, type PostWarState } from '@/campaign/postwar';
import { applyEngagementResult, createCampaign, type CampaignOptions } from '@/campaign/engine';
import { normaliseCampaign } from '@/campaign/depth';
import type { CampaignState, PendingEngagement } from '@/campaign/state';
import { renderAuHub } from './screens/auHub';
import { renderCivilization } from './screens/civilization';
import { applyCivilizationBattleResult, beginCivilizationBattle, cancelCivilizationBattle, createCivilization, normalizeCivilizationState } from '@/civilization/engine';
import type { CivilizationInput, CivilizationOrigin, CivilizationState } from '@/civilization/types';
import { buildCustomBattle, type CustomBattleInput, type CustomFleetInput } from '@/scenarios';
import { TargetTelemetry } from './screens/gunneryOverlay';
import { CockpitOverlay } from './screens/cockpitOverlay';
import { gunCamStep, type GunCamState } from './gunCam';
import { CHASE_VIEWS } from '@/rendering/cockpit';
import { detonationTier } from '@/rendering/nuclear';
import { Theatre } from './screens/theatre';
import { primaryGunneryMount,isMainGunShot } from '@/rendering/gunnery';

export type ScreenName = 'menu' | 'briefing' | 'battle' | 'results' | 'comparison' | 'codex' | 'database' | 'custom' | 'timelines' | 'settings' | 'campaign' | 'campaign_setup' | 'postwar' | 'saves' | 'au_hub' | 'civilization';

export interface CivilizationBattleLink { civilizationId: string; }

export interface CampaignBattleLink {
  state: CampaignState;
  pending: PendingEngagement;
}

export interface LastBattle {
  sim: BattleLike;
  result: BattleResult;
  config: BattleConfig;
  comparison?: ComparisonReport;
  comparisonSide?: 'a' | 'b';
  campaign?: CampaignBattleLink;
  civilization?: CivilizationBattleLink;
}

/** Speed steps available to the player. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

/** The sensors view looks down on the battle's plane at this angle (radians: about fifty degrees), and takes this long to pull back or fall in. */
export const SENSORS_PITCH = 0.88;
export const SENSORS_GLIDE_SECONDS = 1.25;
/** The plot comes in, and goes, over this long when its key is used. */
const SENSORS_KEY_SECONDS = 0.9;
/** How much further the wheel must turn out, once a place's camera is as far back as it goes, to carry on into the system map (about two notches). */
const SYSTEM_HANDOVER_WHEEL = 180;
/** The angle the tactical view is fallen back in to when there is none of the player's own to go back to (the battle's opening angle). */
const TACTICAL_PITCH = 0.42;

/**
 * Drives a live battle: fixed-step simulation at the chosen speed, the 3D
 * view, the tactical overlay, the HUD and all input.
 */
export class BattleController {
  sim: BattleLike;
  readonly view: BattleView;
  readonly overlay: TacticalOverlay;
  hud: Hud;
  readonly gunneryOverlay:TargetTelemetry;
  readonly cockpitOverlay: CockpitOverlay;
  /** Interference across the picture while the exposure is recovering from a flash (sensors, not eyes: none in a reduced-flash session). */
  private readonly sensorWash: HTMLElement;
  private sensorWashShown = 0;
  /** The tactical overlay's cut-out while on a modelled bridge (a CSS clip-path), to set it only when it changes. */
  private overlayClip = '';
  /** The automatic gun camera (see gunCam.ts): on or off, where it is in a cut, and whether the gun has just fired. Toggled with G. */
  autoGunCam = false;
  private gunCam: GunCamState = {};
  private gunCamFired = false;
  readonly theatre: Theatre;
  private lastGunTarget?:string;
  private lastGunReady=false;
  private lastCritical=false;
  speedIndex = 2;
  paused = false;
  hudHidden = false;
  private accumulator = 0;
  private lastFrame = performance.now();
  private raf = 0;
  private disposed = false;
  private keys = new Set<string>();
  private dragging: { button: number; x: number; y: number; moved: boolean } | null = null;
  /** A rectangle being dragged on the battle to mark ships: where it started and where the pointer is. */
  private area: { button: number; from: { x: number; y: number }; to: { x: number; y: number } } | null = null;
  private readonly areaBox = document.createElement('div');
  /** While on, a plain left-drag marks an area; otherwise it takes Shift or Ctrl. Toggled with B. */
  areaMode = false;
  /** The ship whose helm the player has, if any (see helm.ts). */
  helm?: Helm;
  /** The player's own orders to ships, as given: for the overlay's marks and the HUD. The simulation holds the orders themselves. */
  readonly shipOrders = new Map<string, OrderMark>();
  /** Set by L: the next left-click on the battle gives the long rails their line. */
  railLineArmed = false;
  private readonly helmBox = document.createElement('div');
  private hudTimer = 0;
  // ---- The sensors view (see sensors.ts): the orbit camera pulled back until the battle is drawn as a plot.
  /** Set by the sensors key until the view is left: the plot is then shown whatever the overlay setting. */
  sensorsEngaged = false;
  /** How much of the picture is plot this frame, 0 to 1. */
  sensorsBlend = 0;
  /** The camera distances at which the picture changes character, for the ships as they stand (render units). */
  sensorsStages?: ZoomStages;
  /** What the sensors key left, to go back to: the camera, and the orbit camera's framing. */
  private sensorsSaved?: { mode: CameraMode; focus: Point3; distance: number; pitch: number };
  /**
   * How far the sensors key has brought the plot in, 0 to 1: it rises over a second when the key opens the view and
   * falls when the view is left, so the plot comes and goes with the camera's move and not at a stroke.
   */
  private sensorsKey = 0;
  /** The distance the key pulled back to: under the key the plot is whole there (see `keyedStages`). */
  private sensorsFit = 0;
  private sensorsShown = false;
  private sensorsField?: Field;
  private sensorsTimer = 0;
  /** The field's sizes, eased so that a ship lost at the edge does not jolt the plot. */
  private readonly sensorsSpan = { radius: 0, sideRadius: 0, longestHull: 0, set: false };
  /** The distance the battle's own opening view stands at: the tactical view is never taken to be closer. */
  private readonly openingDistance: number;
  private readonly plotFrame: PlotFrame = { blend: 0, datum: { x: 0, y: 0, z: 0 }, spread: 0, strength: new Map(), reach: new Map(), landmarks: [] };
  private plotDatumSet = false;
  /** Where the pointer is over the battle, kept while it is there: a move order's disc follows it. */
  private pointerAt?: { x: number; y: number; width: number; height: number };
  /** With Shift held over a move's disc: where the pointer was and the place on the disc it had, to lift the destination from. */
  private liftAnchor?: { y: number; foot: Point3 };
  /** Where the pointer last rested over the battle, until the next frame has looked up what is under it. */
  private hoverAt?: { x: number; y: number; width: number; height: number };
  /** Set when the simulation runs in a worker: `sim` is then this mirror of it. */
  private remote?: RemoteBattle;
  private worker?: Worker;
  private ended = false;
  private systemEndShown = false;
  /** How far the wheel has gone on turning out since the camera reached the edge of this place. */
  private wheeledOut = 0;
  /** Set while this place waits for its first measured frame to be entered on its plot: what to do once it has been. */
  private plotArrival?: () => void;
  /** Events consumed by the HUD since last frame. */
  private pendingEvents: BattleEvent[] = [];
  /** Set while this battle is a benchmark run (see benchmark.ts). */
  benchmark?: { scene: BenchmarkScene; phase: 'warm-up' | 'measure'; startedAt: number; samples: FrameSample[]; ships: number };
  readonly isReplay: boolean;
  /** Set when this battle resolves a campaign engagement. */
  campaignLink?: CampaignBattleLink;
  civilizationLink?: CivilizationBattleLink;

  constructor(
    readonly app: App,
    readonly config: BattleConfig,
    private canvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    isReplay: boolean,
    /** Set when this battle is one place of a system battle: the place's own simulation is shown, and time is the system's. */
    readonly system?: { battle: SystemBattle; site: string },
  ) {
    this.isReplay = isReplay;
    if (system) {
      // A place of a system battle is stepped with every other place, on this thread.
      this.sim = system.battle.simAt(system.site)!;
    } else if (app.prefs.simulationThread === 'worker' && typeof Worker !== 'undefined') {
      // The simulation steps in a worker; this thread draws a mirror of it. See docs/apex/SIM_WORKER_DESIGN_2026-11-11.md.
      const worker = new Worker(new URL('../simulation/simWorker.ts', import.meta.url), { type: 'module' });
      const remote = new RemoteBattle(config, message => worker.postMessage(message), SIM_DT);
      worker.onmessage = (event: MessageEvent<FromWorker>) => remote.receive(event.data);
      this.worker = worker;
      this.remote = remote;
      this.sim = remote;
    } else {
      this.sim = new BattleSimulation(config);
    }
    this.view = new BattleView(canvas, this.sim, app.prefs.graphics);
    this.openingDistance = this.view.rig.distance;
    this.view.onDetonation = (moment, distance) => {
      // Heard when it goes off, which for a penetrator is a beat after its strike. Distances as for every other sound.
      const { plan } = moment;
      if (plan.kind === 'external') audio.play('nuclear_external', distance / 10, Math.min(1, 0.6 + 0.12 * plan.tier));
      else if (plan.tier >= 2) audio.play('nuclear_internal', distance / 10, Math.min(1, 0.35 + 0.2 * plan.tier));
    };
    this.view.onBreakup = (role, position) => {
      const cue = deathSounds(role);
      if (cue.atBreakup) audio.play(cue.atBreakup, position.distanceTo(this.view.rig.camera.position) / 10, cue.intensity);
    };
    this.view.onWeaponCharge = (_ship, weapon, position) => {
      // A MAC's capacitors, a projector gathering: heard from outside as the light at the muzzle is seen (the gun sight has its own sounds).
      const cue = signatureCues(weapon.def)?.charge, camera = this.view.rig.camera;
      if (!cue || this.view.rig.mode === 'gunnery') return;
      const away = position.clone().sub(camera.position), m = camera.matrixWorld.elements;
      audio.play(cue, away.length() / 10, 0.6, panOf(away.x * m[0] + away.y * m[1] + away.z * m[2], away.length()));
    };
    this.overlay = new TacticalOverlay(overlayCanvas);
    this.overlay.visible = app.prefs.showOverlay;
    this.overlay.detail = app.prefs.overlayDetail;
    const prevOnEvent = this.sim.onEvent;
    this.sim.onEvent = (e) => {
      prevOnEvent?.(e);
      this.pendingEvents.push(e);
      this.onSimEvent(e);
    };
    this.hud = createHud(app, this);
    this.gunneryOverlay = new TargetTelemetry(app.ui);
    this.cockpitOverlay = new CockpitOverlay(app.ui);
    this.sensorWash = el('div', { class: 'sensor-interference', 'aria-hidden': 'true' });
    app.ui.appendChild(this.sensorWash);
    this.theatre = new Theatre(app.ui, this);
    this.areaBox.className = 'select-box';
    this.areaBox.style.display = 'none';
    app.ui.appendChild(this.areaBox);
    this.helmBox.className = 'helm-readout';
    this.helmBox.style.display = 'none';
    app.ui.appendChild(this.helmBox);
    this.resize();
    this.bindInput();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    audio.startAmbience();
  }

  get speed(): number {
    return SPEEDS[this.speedIndex];
  }

  get playerFleetIds(): string[] {
    // At a place of a system battle fleets come and go: the player's are those of his that are here now.
    if (this.system) {
      const ids: string[] = [];
      for (const fleet of this.system.battle.fleetsAt(this.system.site)) if (fleet.spec.playerControlled && fleet.where.state === 'present') ids.push(fleet.where.simFleetId);
      return ids;
    }
    return this.config.fleets.filter((f) => f.playerControlled).map((f) => f.id);
  }

  /** Active organic fleets whose spinal batteries the player may command. */
  get fireControlFleetIds(): string[] {
    return this.playerFleetIds.filter((id) => {
      const fleet = this.sim.fleets.get(id);
      return fleet?.spec.side === this.config.perspectiveSide && fleet.spec.faction !== 'reaper';
    });
  }

  /** Fire-control scope is separate from the existing general fleet orders. */
  setPrimaryFire(held: boolean, fleetId?: string): void {
    if (this.sim.finished) return;
    const permitted = this.fireControlFleetIds;
    const ids = fleetId ? permitted.filter((id) => id === fleetId) : permitted;
    let accepted = 0;
    for (const id of ids) {
      if (!this.sim.fleetBatteryStatus(id)?.total) continue;
      this.sim.issueOrders(id, { primaryFire: held ? 'hold' : 'free' });
      accepted++;
    }
    this.hud.refresh();
    if (accepted > 0) {
      this.app.playUi('ui_confirm');
      this.hud.toast(held ? 'SPINAL BATTERIES: HOLD FIRE' : 'SPINAL BATTERIES: FREE FIRE');
    }
  }

  releasePrimaryVolley(fleetId?: string): void {
    if (this.sim.finished) return;
    const permitted = this.fireControlFleetIds;
    const ids = fleetId ? permitted.filter((id) => id === fleetId) : permitted;
    let released = 0;
    for (const id of ids) if (this.sim.releasePrimaryVolley(id)) released++;
    this.hud.refresh();
    if (released > 0) {
      this.app.playUi('ui_confirm');
      this.hud.toast(`SPINAL VOLLEY: ${released} ${released === 1 ? 'FLEET' : 'FLEETS'}`);
    }
  }

  setSpeed(i: number): void {
    this.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, i));
    this.hud.refresh();
  }
  togglePause(): void {
    this.paused = !this.paused;
    this.hud.refresh();
  }
  /** Our fighters in flight (an Oculus, when we command the Reapers), in ship order. */
  private flyingFighters(): ShipState[] {
    return this.sim.ships.filter((s) => s.alive && !s.escaped && s.role === 'fighter' && s.side === this.config.perspectiveSide && !s.rearming);
  }

  setCamera(mode: CameraMode): void {
    if (this.sensorsEngaged || this.sensorsOn) {
      // Asking for the tactical camera from the sensors view is asking to leave it; any other camera simply takes over.
      if (mode === 'tactical' && this.view.rig.mode === 'tactical') { this.leaveSensors(); return; }
      this.sensorsEngaged = false;
      this.sensorsSaved = undefined;
      this.syncOverlayVisibility();
    }
    if (mode === 'cockpit') {
      // The seat is the followed ship's. With no ship followed it is a fighter's, if one is flying; asking for the
      // cockpit again while in it moves to the next fighter.
      const current = this.view.followId ? this.sim.getShip(this.view.followId) : undefined;
      const fighters = this.flyingFighters();
      if (this.view.rig.mode === 'cockpit' && fighters.length) {
        const i = fighters.findIndex((f) => f.id === current?.id);
        this.view.followId = fighters[(i + 1) % fighters.length].id;
      } else if (!current?.alive && fighters.length) this.view.followId = fighters[0].id;
    }
    if (mode === 'chase' && this.view.rig.mode === 'chase') this.hud.toast(`CHASE: ${this.view.rig.nextChaseView().toUpperCase()}`);
    else if (mode === 'chase') this.hud.toast(`CHASE: ${CHASE_VIEWS[this.view.rig.chaseIndex % CHASE_VIEWS.length].name.toUpperCase()} · AGAIN FOR THE NEXT`);
    if(mode==='gunnery'){
      const current=this.view.followId?this.sim.getShip(this.view.followId):undefined;
      if(!current?.alive||!primaryGunneryMount(current)){
        const preferred=this.sim.ships.find(s=>s.alive&&!s.escaped&&
          s.side===this.config.perspectiveSide&&!!primaryGunneryMount(s));
        this.view.followId=preferred?.id;
      }
      this.view.gunneryLockedShipId=this.view.followId;
      this.lastGunTarget=undefined;this.lastGunReady=false;this.lastCritical=false;
      audio.init();
    } else {
      this.view.gunneryLockedShipId=undefined;
    }
    this.view.rig.setMode(mode);
    this.gunneryOverlay.show(mode==='gunnery');
    this.cockpitOverlay.show(mode === 'cockpit');
    this.hud.root.classList.toggle('gunnery-mode',mode==='gunnery');
    this.hud.refresh();
  }
  /** The automatic gun camera's step for this frame: cut to the followed ship's gun sight for its shot, and back. */
  private stepGunCam(): void {
    const id = this.view.gunneryLockedShipId ?? this.view.followId;
    const ship = id ? this.sim.getShip(id) : undefined;
    const mount = ship?.alive && !ship.escaped ? primaryGunneryMount(ship) : undefined;
    const target = ship?.targetId ? this.sim.getShip(ship.targetId) : undefined;
    const inRange = !!ship && !!mount && !!target?.alive && !target.escaped
      && Math.hypot(target.pos.x - ship.pos.x, target.pos.y - ship.pos.y, target.pos.z - ship.pos.z) <= mount.def.range && (mount.ammo === undefined || mount.ammo > 0);
    const action = gunCamStep(this.gunCam, { now: performance.now() / 1000, mode: this.view.rig.mode, fired: this.gunCamFired,
      gun: mount ? { reload: mount.def.cooldown, ready: Math.max(0, mount.cooldown), hasTarget: inRange } : undefined });
    this.gunCamFired = false;
    if (!action) return;
    this.setCamera('cut' in action ? action.cut : action.back as CameraMode);
  }

  toggleAutoGunCam(): void {
    this.autoGunCam = !this.autoGunCam;
    this.gunCam = {}; this.gunCamFired = false;
    this.hud.toast(this.autoGunCam ? 'AUTO GUN CAMERA ON · CUTS TO THE MAIN GUN FOR ITS SHOT' : 'AUTO GUN CAMERA OFF');
    this.hud.refresh();
  }

  /** Cycles full HUD → minimal (top bar only) → none (clean frame for recordings). */
  hudLevel: 'full' | 'minimal' | 'none' = 'full';
  toggleHud(): void {
    this.hudLevel = this.hudLevel === 'full' ? 'minimal' : this.hudLevel === 'minimal' ? 'none' : 'full';
    this.hudHidden = this.hudLevel !== 'full';
    this.hud.root.classList.toggle('hidden', this.hudHidden);
    this.hud.root.classList.toggle('none', this.hudLevel === 'none');
    document.body.classList.toggle('hud-none', this.hudLevel === 'none');
    this.syncOverlayVisibility();
    this.hud.refresh();
  }

  /** What theatre mode replaced, to put back on leaving it. */
  private beforeTheatre?: { hudLevel: BattleController['hudLevel']; camera: CameraMode };
  get inTheatre(): boolean { return this.theatre.active; }
  get cameraMode(): CameraMode { return this.view.rig.mode; }
  leaveTheatre(): void { this.setTheatre(false); }
  /**
   * Theatre mode: no interface, no annotations, cinema bars, and the director's camera unless the player is already
   * flying or following. Leaving puts the interface and the camera back as they were. It never touches the battle's
   * pause or speed.
   */
  setTheatre(on: boolean): void {
    if (on === this.theatre.active) return;
    if (on) {
      const camera = this.view.rig.mode;
      this.beforeTheatre = { hudLevel: this.hudLevel, camera };
      while (this.hudLevel !== 'none') this.toggleHud();
      if (camera !== 'free' && camera !== 'follow' && camera !== 'cinematic' && camera !== 'chase' && camera !== 'cockpit') this.setCamera('cinematic');
    }
    this.theatre.show(on);
    if (!on && this.beforeTheatre) {
      const { hudLevel, camera } = this.beforeTheatre;
      this.beforeTheatre = undefined;
      while (this.hudLevel !== hudLevel) this.toggleHud();
      if (this.view.rig.mode === 'cinematic' && camera !== 'cinematic') this.setCamera(camera);
    }
    this.syncOverlayVisibility();
    this.hud.refresh();
  }

  /** HUD layout and tactical annotations have separate visibility policies. */
  syncOverlayVisibility(): void {
    // The sensors view is a plot drawn by the overlay: asked for by its key, it is shown whatever the overlay setting.
    this.overlay.visible = !this.theatre.active && ((this.app.prefs.showOverlay && (!this.hudHidden || this.app.prefs.overlayIndependent)) || this.sensorsEngaged || this.sensorsKey > 0);
    this.overlay.detail = this.app.prefs.overlayDetail;
  }

  setOverlayDetail(detail: Preferences['overlayDetail']): void {
    this.app.prefs.overlayDetail = detail;
    this.overlay.detail = detail;
    void this.app.savePrefs();
    this.hud.refresh();
  }

  setOverlayIndependent(independent: boolean): void {
    this.app.prefs.overlayIndependent = independent;
    this.syncOverlayVisibility();
    void this.app.savePrefs();
    this.hud.refresh();
  }

  toggleOverlay(): void {
    const visible = !this.overlay.visible;
    this.app.prefs.showOverlay = visible;
    // An explicit request to show annotations while the HUD is hidden should
    // take effect immediately, and survive subsequent HUD/camera changes.
    if (visible && this.hudHidden) this.app.prefs.overlayIndependent = true;
    this.syncOverlayVisibility();
    void this.app.savePrefs();
    this.hud.refresh();
  }

  /** One-click viewing mode respects the chosen annotation policy and never
   * changes simulation speed or pause state. */
  toggleWatch(): void {
    const watching = this.view.rig.mode === 'cinematic' && this.hudLevel !== 'full';
    this.view.rig.setMode(watching ? 'tactical' : 'cinematic');
    const desired = watching ? 'full' : 'minimal';
    while (this.hudLevel !== desired) this.toggleHud();
    this.hud.refresh();
  }

  /** Issue a fleet order to all player fleets (or one fleet). */
  order(patch: Partial<FleetOrders>, fleetId?: string): void {
    const ids = fleetId ? [fleetId] : this.playerFleetIds;
    for (const id of ids) this.sim.issueOrders(id, patch);
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    if (patch.order) this.hud.toast(`ORDER: ${patch.order.replace('_', ' ').toUpperCase()}`);
    if (patch.formation) this.hud.toast(`FORMATION: ${patch.formation.replace('_', ' ').toUpperCase()}`);
  }

  /** Right-click / attack command for the current selection. */
  attackWithSelection(targetId: string): void {
    const sel = [...this.view.selectedIds].filter((id) => {
      const s = this.sim.getShip(id);
      return s && s.side === this.config.perspectiveSide && s.alive;
    });
    if (sel.length > 0) this.sim.orderShipsAttack(sel, targetId);
    else for (const id of this.playerFleetIds) this.sim.issueOrders(id, { order: 'attack_target', targetId });
    this.app.playUi('ui_confirm');
    const t = this.sim.getShip(targetId);
    this.hud.toast(`ATTACK: ${(t?.name ?? targetId).toUpperCase()}`);
  }

  /** Whether a press with these keys starts an area and not a camera drag. The free camera keeps Shift for its speed. */
  private startsArea(e: PointerEvent): boolean {
    if (e.pointerType === 'touch' || this.view.rig.mode === 'gunnery' || (e.button !== 0 && e.button !== 2)) return false;
    return e.ctrlKey || (e.shiftKey && this.view.rig.mode !== 'free') || (this.areaMode && e.button === 0);
  }

  /** Our own hulls on the field, fighters aside: what an area can select and what can be ordered about. */
  private ownHull(ship: ShipState): boolean {
    return ship.side === this.config.perspectiveSide && ship.role !== 'fighter';
  }

  /** Select the ships of ours inside a dragged area. `add` keeps what was selected. */
  selectArea(rect: ScreenRect, width: number, height: number, add = false): number {
    const inside = this.view.shipsInRect(rect, width, height, (s) => this.ownHull(s));
    if (!add) this.view.selectedIds.clear();
    for (const ship of inside) this.view.selectedIds.add(ship.id);
    this.hud.refresh();
    if (inside.length) { this.app.playUi('ui_click'); this.hud.toast(`SELECTED: ${inside.length} SHIP${inside.length === 1 ? '' : 'S'}`); }
    return inside.length;
  }

  /**
   * Order an attack on the enemy ships inside a dragged area. The selection attacks them, or every ship of ours
   * if nothing is selected, shared out so that the marked group is engaged as a group.
   */
  attackArea(rect: ScreenRect, width: number, height: number): number {
    const targets = this.view.shipsInRect(rect, width, height, (s) => s.side !== this.config.perspectiveSide && s.role !== 'fighter');
    if (!targets.length) return 0;
    const selected = [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped && this.ownHull(s));
    const attackers = selected.length ? selected : this.sim.ships.filter((s) => s.alive && !s.escaped && this.ownHull(s));
    for (const [targetId, shipIds] of assignAreaTargets(attackers, targets)) this.sim.orderShipsAttack(shipIds, targetId);
    this.app.playUi('ui_confirm');
    this.hud.toast(`ATTACK: ${targets.length} TARGET${targets.length === 1 ? '' : 'S'} · ${attackers.length} SHIP${attackers.length === 1 ? '' : 'S'}`);
    return targets.length;
  }

  /**
   * Order the fleets of the selected ships to a point of the screen, taken on those ships' own level. They move
   * there and hold: the order is the fleet's "defend position". Returns the point (simulation units) or nothing if
   * there is no selection or the point is off the level (above the horizon).
   */
  moveSelectionTo(x: number, y: number, width: number, height: number): { x: number; y: number; z: number } | undefined {
    const selected = [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped && this.ownHull(s));
    if (!selected.length) return undefined;
    const point = this.view.pointOnLevel(x, y, width, height, meanLevel(selected));
    if (!point) return undefined;
    return this.moveSelectionToPoint(point);
  }

  /** The same order to a point of the simulation's space, on any level: the sensors view's move disc can raise it off the ships' own. */
  moveSelectionToPoint(point: { x: number; y: number; z: number }): { x: number; y: number; z: number } | undefined {
    const selected = [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped && this.ownHull(s));
    if (!selected.length) return undefined;
    const fleets = new Set(selected.map((s) => s.fleetId).filter((id) => this.playerFleetIds.includes(id)));
    if (!fleets.size) return undefined;
    // Orders take positions in catalogue kilometres; the simulation scales them.
    const position = { x: point.x / BATTLESPACE_SCALE, y: point.y / BATTLESPACE_SCALE, z: point.z / BATTLESPACE_SCALE };
    for (const id of fleets) this.sim.issueOrders(id, { order: 'defend_position', position });
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    this.hud.toast(`MOVE: ${fleets.size} FLEET${fleets.size === 1 ? '' : 'S'}`);
    return point;
  }

  // ------------------------------------------------------------ the sensors view

  /** Whether the picture is the sensors view: at least half plot. Its key then leaves it, and its marks are what the mouse works on. */
  get sensorsOn(): boolean { return this.sensorsBlend >= SENSORS_ON; }

  /** M: from the battle to the sensors view, and back. */
  toggleSensors(): void {
    if (this.theatre.active || this.view.rig.mode === 'gunnery') return;
    if (this.sensorsEngaged || this.sensorsOn) this.leaveSensors();
    else this.enterSensors();
  }

  /**
   * Come into this place from the system map: on its plot and pulled right back at once, as the map leaves it, so
   * that the wheel goes on in from the scale the map came down to.
   */
  arriveOnPlot(then?: () => void): void {
    // A place only just opened has not measured its field yet: wait for the frame that does.
    if (!this.sensorsStages) { this.plotArrival = then ?? (() => {}); return; }
    this.enterSensors();
    const rig = this.view.rig, goal = rig.glideGoal;
    if (this.sensorsEngaged && goal) {
      rig.glideTo({ ...goal, distance: Math.max(goal.distance, rig.zoomMax) }, 1e-3);
      this.sensorsKey = 1;
    }
    then?.();
  }

  /**
   * Pull the camera back, without a cut, until every fleet is in the picture, looking down on the battle's plane.
   * From another camera the orbit camera first takes up the picture as it stands, so the pull back starts from
   * what is on the screen.
   */
  enterSensors(): void {
    const rig = this.view.rig, from = rig.mode;
    this.surveyField();
    const stages = this.sensorsStages;
    if (!stages || !this.sensorsField?.count) { this.hud.toast('SENSORS: NO CONTACTS'); return; }
    this.sensorsSaved = { mode: from, focus: { x: rig.focus.x, y: rig.focus.y, z: rig.focus.z }, distance: rig.distance, pitch: rig.pitch };
    if (from !== 'tactical') {
      const with_ = ['follow', 'chase', 'cockpit', 'reaper'].includes(from) && this.view.followId ? this.sim.getShip(this.view.followId) : undefined;
      rig.adoptPose(with_ ? rig.focus.clone().set(with_.pos.x * 10, with_.pos.y * 10, with_.pos.z * 10) : undefined);
      this.setCamera('tactical');
    }
    this.sensorsEngaged = true;
    const cam = rig.camera, datum = this.plotFrame.datum;
    const frame = frameContacts(this.sensorsField.points.map((p) => ({ x: p.x * 10, y: p.y * 10, z: p.z * 10, r: p.r * 10 })), {
      yaw: rig.yaw, pitch: SENSORS_PITCH, fovY: (50 * Math.PI) / 180, aspect: cam.aspect, safe: this.sensorsSafeArea(), planeY: datum.y * 10, minDistance: stages.sensors });
    this.sensorsFit = Math.min(frame.distance, stages.max);
    rig.glideTo({ focus: rig.focus.clone().set(frame.focus.x, frame.focus.y, frame.focus.z), distance: this.sensorsFit, pitch: SENSORS_PITCH }, SENSORS_GLIDE_SECONDS);
    this.syncOverlayVisibility();
    this.app.playUi('ui_click');
    this.hud.refresh();
    this.hud.toast('SENSORS · M OR DOUBLE-CLICK TO FALL BACK IN');
  }

  /**
   * Fall back in from the sensors view. To a place (a contact that was double-clicked, a point of the plane):
   * the tactical view there. Otherwise to what the sensors key left: the same camera, and for the orbit camera
   * the same framing.
   */
  leaveSensors(to?: { at: Point3; distance?: number }): void {
    const rig = this.view.rig, saved = this.sensorsSaved, stages = this.sensorsStages;
    this.sensorsEngaged = false;
    this.sensorsSaved = undefined;
    if (rig.mode !== 'tactical') { this.syncOverlayVisibility(); return; }
    // The tactical view: where the player had it, if that is still a view of models; else where one side fills the frame.
    const readable = stages ? stages.plotFrom * 0.92 : rig.distance;
    const tactical = Math.min(saved?.mode === 'tactical' ? saved.distance : stages?.tactical ?? rig.distance, readable);
    if (to) {
      rig.glideTo({ focus: rig.focus.clone().set(to.at.x * 10, to.at.y * 10, to.at.z * 10), distance: Math.min(to.distance ?? tactical, readable), pitch: saved?.mode === 'tactical' ? saved.pitch : TACTICAL_PITCH }, SENSORS_GLIDE_SECONDS);
    } else if (saved && saved.mode !== 'tactical') {
      // Back to the camera it was: that camera's own move in from here.
      this.sensorsKey = 0;
      this.sensorsBlend = 0;
      this.setCamera(saved.mode);
    } else {
      rig.glideTo({ focus: saved ? rig.focus.clone().set(saved.focus.x, saved.focus.y, saved.focus.z) : rig.focus, distance: tactical, pitch: saved?.pitch ?? TACTICAL_PITCH }, SENSORS_GLIDE_SECONDS);
    }
    this.syncOverlayVisibility();
    this.app.playUi('ui_click');
    this.hud.refresh();
  }

  /** The part of the picture clear of the interface as it is in the sensors view (the top bar and the right-hand column), with a margin. */
  private sensorsSafeArea(): SafeArea {
    const canvas = this.canvas.getBoundingClientRect(), pad = 0.06;
    const safe = { left: pad, right: pad, top: pad, bottom: pad + 0.04 };
    if (this.hudLevel === 'none' || canvas.width <= 0 || canvas.height <= 0) return safe;
    const box = (selector: string): DOMRect | undefined => {
      const e = this.hud.root.querySelector<HTMLElement>(selector), r = e?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : undefined;
    };
    const top = box('.hud-top'), right = this.hudLevel === 'full' ? box('.hud-right') : undefined;
    if (top) safe.top = Math.min(0.3, Math.max(0, top.bottom - canvas.top) / canvas.height) + pad * 0.5;
    if (right && right.left > canvas.left + canvas.width * 0.5) safe.right = Math.min(0.4, Math.max(0, canvas.right - right.left) / canvas.width) + pad * 0.5;
    return safe;
  }

  /** Look over the field: where the ships are, what is left of each fleet, how far the selected ships reach. Four times a second is enough. */
  private surveyField(): void {
    const sim = this.sim, plot = this.plotFrame;
    const field = summariseField(sim.ships);
    this.sensorsField = field;
    if (!this.plotDatumSet && field.count) {
      // The plane's datum is where the battle began, and stays there: a fixed thing to take ranges and bearings from.
      this.plotDatumSet = true;
      plot.datum = { x: field.centre.x, y: field.centre.y, z: field.centre.z };
      const env = this.view.env, names = landmarkNames(this.config.environment);
      const sphere = env.planet?.geometry as unknown as { parameters?: { radius?: number } } | undefined;
      if (env.planet && names.body) plot.landmarks.push({ name: names.body, radius: (sphere?.parameters?.radius ?? 0) / 10,
        pos: { x: env.planet.position.x / 10, y: env.planet.position.y / 10, z: env.planet.position.z / 10 } });
      const structure = names.structure ? env.group.getObjectByName(names.structure.object) : undefined;
      if (structure && names.structure) plot.landmarks.push({ name: names.structure.name, radius: 0, pos: { x: structure.position.x / 10, y: structure.position.y / 10, z: structure.position.z / 10 } });
    }
    let spread = 0;
    for (const p of field.points) spread = Math.max(spread, Math.hypot(p.x - plot.datum.x, p.z - plot.datum.z) + p.r);
    plot.spread = spread;
    plot.strength = fleetStrengths(sim.ships);
    plot.reach.clear();
    for (const id of this.view.selectedIds) {
      const s = sim.getShip(id);
      if (!s || !s.alive || s.escaped || !s.weapons.length) continue;
      plot.reach.set(s.fleetId, Math.max(plot.reach.get(s.fleetId) ?? 0, shipEngagementRange(s)));
    }
    const span = this.sensorsSpan;
    if (!span.set && field.count) { span.radius = field.radius; span.sideRadius = field.sideRadius; span.longestHull = field.longestHull; span.set = true; }
  }

  /**
   * The sensors view's part of a frame: how much of the picture is plot at the camera's distance, and what the
   * overlay is to draw of it. The plot comes in with the wheel as the camera is pulled back and goes as it closes,
   * so this runs every frame whether or not the key was used.
   */
  sensorsFrame(dt: number): void {
    const rig = this.view.rig, cam = rig.camera, plot = this.plotFrame;
    this.sensorsTimer -= dt;
    if (!this.sensorsField || this.sensorsTimer <= 0) { this.surveyField(); this.sensorsTimer = 0.25; }
    const field = this.sensorsField!, span = this.sensorsSpan;
    const k = 1 - Math.exp(-Math.max(0, dt) * 2);
    span.radius += (field.radius - span.radius) * k;
    span.sideRadius += (field.sideRadius - span.sideRadius) * k;
    span.longestHull += (field.longestHull - span.longestHull) * k;
    const stages = zoomStages({ radius: span.radius * 10, sideRadius: span.sideRadius * 10, longestHull: span.longestHull * 10 }, (50 * Math.PI) / 180, cam.aspect, this.openingDistance);
    this.sensorsStages = stages;
    rig.zoomMax = stages.max;
    if (this.plotArrival) { const then = this.plotArrival; this.plotArrival = undefined; this.arriveOnPlot(then); }
    // The key's hand on the plot: in over a second when it opens the view, out when the view is left.
    const keyWas = this.sensorsKey, keyTo = this.sensorsEngaged && rig.mode === 'tactical' ? 1 : 0;
    this.sensorsKey = keyTo > keyWas ? Math.min(1, keyWas + dt / SENSORS_KEY_SECONDS) : Math.max(0, keyWas - dt / SENSORS_KEY_SECONDS);
    if ((keyWas > 0) !== (this.sensorsKey > 0)) this.syncOverlayVisibility();
    let blend = 0;
    if (rig.mode === 'tactical' && this.overlay.visible && field.count > 0) {
      blend = plotBlend(rig.distance, stages);
      if (this.sensorsKey > 0) {
        const keyed = plotBlend(rig.distance, keyedStages(stages, this.sensorsFit)), k = this.sensorsKey;
        blend = Math.max(blend, keyed * k * k * (3 - 2 * k));
        // Wheeled all the way back in by hand from the view the key opened: it is left, and there is nothing to go back to.
        if (this.sensorsEngaged && !rig.gliding && k >= 1 && keyed <= 0.02) { this.sensorsEngaged = false; this.sensorsSaved = undefined; }
      }
    }
    this.sensorsBlend = blend;
    const on = blend >= SENSORS_ON;
    if (on !== this.sensorsShown) {
      this.sensorsShown = on;
      this.hud.root.classList.toggle('sensors-on', on);
      this.hud.refresh();
    }
    // Every ship of a selected fleet drawn as its own model costs thousands of draw calls, under a plot that hides them.
    this.view.selectionAsModels = blend < 0.98;
    plot.blend = blend;
    plot.move = on ? this.layMove() : undefined;
    if (!plot.move) this.liftAnchor = undefined;
    this.overlay.plot = blend > 0 ? plot : undefined;
  }

  /** The ships of ours that are selected: what a move order from the sensors view moves. */
  private selectedOwn(): ShipState[] {
    return [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped && s.side === this.config.perspectiveSide);
  }

  /**
   * The move order the pointer is laying, if there is one to lay: ships of ours are selected and the pointer is
   * over the battle and not over a ship. The destination follows the pointer on the ships' own level; with Shift
   * held it stays over the place it had and goes up and down with the pointer.
   */
  private layMove(): MoveDisc | undefined {
    const at = this.pointerAt;
    if (!at || this.dragging || this.area || this.railLineArmed || this.helm || this.sim.finished) return undefined;
    const ships = this.selectedOwn();
    if (!ships.length) return undefined;
    const level = meanLevel(ships), centre = { x: 0, y: level, z: 0 };
    for (const s of ships) { centre.x += s.pos.x / ships.length; centre.z += s.pos.z / ships.length; }
    const lifting = this.keys.has('shift') && !!this.liftAnchor;
    if (lifting) {
      const foot = this.liftAnchor!.foot, cam = this.view.rig.camera;
      const depth = Math.hypot(cam.position.x - foot.x * 10, cam.position.y - foot.y * 10, cam.position.z - foot.z * 10) / 10;
      const unitsPerPixel = (depth * 2 * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, at.height);
      return { centre, foot, lift: liftFromDrag(this.liftAnchor!.y - at.y, unitsPerPixel) };
    }
    // Over a ship the right button attacks it or follows it: there is no move to show.
    if (this.overlay.hoverId) return undefined;
    const foot = this.view.pointOnLevel(at.x, at.y, at.width, at.height, level);
    if (!foot) return undefined;
    this.liftAnchor = this.keys.has('shift') ? { y: at.y, foot } : undefined;
    return { centre, foot, lift: 0 };
  }

  /** Give the move the disc shows: one ship (or Alt held) goes by itself, otherwise the selection's fleets go. */
  private commitMove(move: MoveDisc, alone: boolean): boolean {
    const ships = this.selectedOwn(), point = moveDestination(move);
    return (ships.length === 1 || alone) && ships.length ? this.moveShipsToPoint(ships, point) : !!this.moveSelectionToPoint(point);
  }

  /** Fall in from the sensors view at what was double-clicked: a ship, a fleet's mark, or a place on the plane. */
  private fallInAt(x: number, y: number, width: number, height: number): void {
    const fleetId = this.overlay.fleetMarkAt(x, y, 11 * plotScale(height));
    const hit = fleetId ? undefined : this.view.pick(x, y, width, height);
    if (hit) {
      this.select(hit.id);
      this.leaveSensors({ at: hit.pos });
    } else if (fleetId) {
      const ships = this.sim.ships.filter((s) => s.fleetId === fleetId && s.alive && !s.escaped);
      if (!ships.length) return;
      const mid = { x: 0, y: 0, z: 0 };
      for (const s of ships) { mid.x += s.pos.x / ships.length; mid.y += s.pos.y / ships.length; mid.z += s.pos.z / ships.length; }
      let radius = 0;
      for (const s of ships) if (s.role !== 'fighter') radius = Math.max(radius, Math.hypot(s.pos.x - mid.x, s.pos.y - mid.y, s.pos.z - mid.z) + s.lengthKm);
      this.selectBattleFleet(fleetId);
      // From where this fleet fills the frame.
      this.leaveSensors({ at: mid, distance: Math.max(radius * 10 * 2.6, this.openingDistance * 0.5) });
    } else {
      const point = this.view.pointOnLevel(x, y, width, height, this.plotFrame.datum.y);
      if (point) this.leaveSensors({ at: point });
    }
  }

  // ------------------------------------------------------------ one ship's own orders

  /** The selected ships that are ours to order, or (with none selected) the ship the camera is with. */
  private orderable(): ShipState[] {
    const own = (id: string | undefined): ShipState | undefined => {
      const s = id ? this.sim.getShip(id) : undefined;
      return s && s.alive && !s.escaped && s.side === this.config.perspectiveSide ? s : undefined;
    };
    const selected = [...this.view.selectedIds].map(own).filter((s): s is ShipState => !!s);
    if (selected.length) return selected;
    const with_ = own(this.view.followId);
    return with_ ? [with_] : [];
  }

  /** Give ships the player's own order, and remember it for the overlay. `to` is where it points, in the simulation's space. */
  orderShips(ships: readonly ShipState[], order: ShipOrder | null, to?: { x: number; y: number; z: number }): void {
    if (!ships.length) return;
    this.sim.orderShips(ships.map((s) => s.id), order);
    for (const s of ships) {
      if (!order) this.shipOrders.delete(s.id);
      else this.shipOrders.set(s.id, { shipId: s.id, kind: order.kind, to });
    }
    this.overlay.orders = [...this.shipOrders.values()];
  }

  /** Send ships to a point of the screen, each to its own place about it as they stand about their middle now. */
  moveShipsTo(ships: readonly ShipState[], x: number, y: number, width: number, height: number): boolean {
    if (!ships.length) return false;
    const point = this.view.pointOnLevel(x, y, width, height, meanLevel(ships));
    if (!point) return false;
    return this.moveShipsToPoint(ships, point);
  }

  /** The same, to a point of the simulation's space on any level. */
  moveShipsToPoint(ships: readonly ShipState[], point: { x: number; y: number; z: number }): boolean {
    if (!ships.length) return false;
    const mid = { x: 0, y: 0, z: 0 };
    for (const s of ships) { mid.x += s.pos.x / ships.length; mid.y += s.pos.y / ships.length; mid.z += s.pos.z / ships.length; }
    for (const s of ships) {
      const to = { x: point.x + s.pos.x - mid.x, y: point.y + s.pos.y - mid.y, z: point.z + s.pos.z - mid.z };
      // Orders take positions in catalogue kilometres; the simulation scales them.
      this.orderShips([s], { kind: 'move', position: { x: to.x / BATTLESPACE_SCALE, y: to.y / BATTLESPACE_SCALE, z: to.z / BATTLESPACE_SCALE } }, to);
    }
    if (this.helm && ships.some((s) => s.id === this.helm!.shipId)) this.helm = undefined;
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    this.hud.toast(ships.length === 1 ? `MOVE: ${ships[0].name.toUpperCase()}` : `MOVE: ${ships.length} SHIPS`);
    return true;
  }

  /** X: the ships hold where they are (under the helm: all stop). */
  holdSelection(): void {
    if (this.helm) { this.helm.throttle = 0; this.hud.toast('HELM: ALL STOP'); return; }
    const ships = this.orderable();
    if (!ships.length) return;
    for (const s of ships) this.orderShips([s], { kind: 'hold' }, { ...s.pos });
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    this.hud.toast(ships.length === 1 ? `HOLD: ${ships[0].name.toUpperCase()}` : `HOLD: ${ships.length} SHIPS`);
  }

  /** V: the ships go back to their fleets' places for them. */
  rejoinSelection(): void {
    const ships = this.orderable().filter((s) => this.shipOrders.has(s.id));
    if (!ships.length) return;
    if (this.helm && ships.some((s) => s.id === this.helm!.shipId)) this.helm = undefined;
    this.orderShips(ships, null);
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    this.hud.toast(ships.length === 1 ? `REJOIN: ${ships[0].name.toUpperCase()}` : `REJOIN: ${ships.length} SHIPS`);
  }

  /** C: take the helm of the ship the camera is with (or the one ship selected), or give it back. */
  toggleHelm(): void {
    if (this.helm) { this.releaseHelm(); return; }
    const ships = this.orderable();
    const ship = ships.length === 1 ? ships[0] : ships.find((s) => s.id === this.view.followId);
    if (!ship) { this.hud.toast('HELM: SELECT ONE OF YOUR SHIPS'); return; }
    const speed = Math.hypot(ship.vel.x, ship.vel.y, ship.vel.z);
    this.helm = takeHelm(ship.id, ship.heading, ship.maxSpeed > 0 ? speed / ship.maxSpeed : 0);
    this.view.selectedIds.clear();
    this.view.selectedIds.add(ship.id);
    this.view.followId = ship.id;
    // The helm is steered from with the ship: behind it, or on its bridge.
    if (!['follow', 'chase', 'cockpit'].includes(this.view.rig.mode)) this.setCamera('chase');
    this.sendHelm(ship, true);
    audio.play('helm_bell');
    this.hud.refresh();
    this.hud.toast(`YOU HAVE THE HELM: ${ship.name.toUpperCase()}`);
  }

  releaseHelm(lost = false): void {
    const helm = this.helm;
    if (!helm) return;
    this.helm = undefined;
    const ship = this.sim.getShip(helm.shipId);
    if (ship && ship.alive && !ship.escaped) this.orderShips([ship], null);
    else this.shipOrders.delete(helm.shipId);
    this.overlay.orders = [...this.shipOrders.values()];
    this.helmBox.style.display = 'none';
    this.hud.refresh();
    this.hud.toast(lost ? 'HELM LOST: SHIP DESTROYED' : 'HELM GIVEN BACK');
  }

  private sendHelm(ship: ShipState, force = false): void {
    const helm = this.helm;
    if (!helm) return;
    const now = performance.now() / 1000;
    if (!force && !helmDue(helm, now)) return;
    this.orderShips([ship], { kind: 'helm', heading: helm.heading, throttle: helm.throttle });
    helmSent(helm, now);
  }

  /** Each frame while the player has a helm: the keys, the order, and the readout. */
  private steer(dt: number): void {
    const helm = this.helm;
    if (!helm) return;
    const ship = this.sim.getShip(helm.shipId);
    if (!ship || !ship.alive || ship.escaped) { this.releaseHelm(true); return; }
    const k = this.keys, withShip = ['follow', 'chase', 'cockpit', 'cinematic', 'gunnery'].includes(this.view.rig.mode) && !this.paused;
    // From the tactical, command and free cameras the same keys move the camera: the ship keeps its last heading.
    if (withShip) steerHelm(helm, { turn: (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0), climb: (k.has('r') ? 1 : 0) - (k.has('f') ? 1 : 0),
      power: (k.has('w') ? 1 : 0) - (k.has('s') ? 1 : 0), stop: false }, ship.heading, dt);
    this.sendHelm(ship);
    const speed = Math.hypot(ship.vel.x, ship.vel.y, ship.vel.z) / BATTLESPACE_SCALE;
    const bearing = ((Math.atan2(ship.heading.x, ship.heading.z) * 180) / Math.PI + 360) % 360;
    this.helmBox.style.display = this.hudHidden ? 'none' : 'block';
    this.helmBox.textContent = `HELM · ${ship.name.toUpperCase()} · THROTTLE ${Math.round(helm.throttle * 100)}% · ${speed.toFixed(2)} KM/S · BRG ${bearing.toFixed(0).padStart(3, '0')}`
      + (withShip ? ' · W/S A/D R/F · X STOP · C RELEASE' : ' · CAMERA KEYS ACTIVE (0: CHASE, 9: BRIDGE)');
  }

  /** F, Shift+F: the player's fleets take the next formation of the list, or the one before. */
  stepFormation(by: 1 | -1): void {
    const first = this.playerFleetIds.map((id) => this.sim.fleets.get(id)).find((f) => f);
    if (!first) return;
    const all = Object.keys(FORMATION_LABELS) as FormationType[];
    const next = all[(all.indexOf(first.orders.formation) + by + all.length) % all.length];
    this.order({ formation: next });
    this.hud.toast(`FORMATION: ${FORMATION_LABELS[next].toUpperCase()} — ${FORMATION_NOTES[next]}`);
  }

  /** Whether the player has answered the question of how to close with the enemy (the HUD asks it once a battle). */
  approachChosen = false;

  /** What the player's drives can do now: the longest jump on offer, a jump spinning up, or the time until one is charged. */
  jumpStatus(): { offer?: number; spinning?: number; charging?: number } {
    let offer: number | undefined, spinning: number | undefined, charging: number | undefined;
    for (const id of this.playerFleetIds) {
      const fleet = this.sim.fleets.get(id);
      if (!fleet) continue;
      if (fleet.jumpAt !== undefined) spinning = Math.max(spinning ?? 0, fleet.jumpAt - this.sim.time);
      else if (fleet.jumpDistance !== undefined) offer = Math.max(offer ?? 0, fleet.jumpDistance);
      else if ((fleet.jumpReadyAt ?? 0) > this.sim.time) charging = Math.max(charging ?? 0, fleet.jumpReadyAt! - this.sim.time);
    }
    return { offer, spinning, charging };
  }

  /** J: every fleet of the player's that has a jump worth making spins up its drive. */
  jumpFleets(): void {
    if (this.sim.finished) return;
    this.approachChosen = true;
    let ordered = 0;
    for (const id of this.playerFleetIds) if (this.sim.orderFleetJump(id)) ordered++;
    if (ordered) this.app.playUi('ui_confirm');
    else {
      const status = this.jumpStatus();
      this.hud.toast(status.spinning !== undefined ? 'DRIVES ALREADY SPINNING UP' : status.charging !== undefined ? `DRIVES CHARGING: ${Math.ceil(status.charging)} S` : this.sim.config.ftl ? 'NO JUMP WORTH MAKING: THE ENEMY IS CLOSE' : 'FTL IN BATTLE IS TURNED OFF');
    }
    this.hud.refresh();
  }

  /** The player's answer to the approach question other than a jump: carry on at sublight, or hold and form up. */
  chooseApproach(choice: 'sublight' | 'hold'): void {
    this.approachChosen = true;
    if (choice === 'hold') this.order({ order: 'hold_formation' });
    else { this.app.playUi('ui_confirm'); this.hud.toast('CLOSING AT SUBLIGHT'); }
    this.hud.refresh();
  }

  /** L: arm the long rails. The next left-click on the battle is the point their line is laid through. */
  armRailLine(): void {
    const rails = this.railShips();
    if (!rails.length) { this.hud.toast('NO LONG RAIL IN YOUR FLEET'); return; }
    this.railLineArmed = !this.railLineArmed;
    this.hud.toast(this.railLineArmed ? `LONG RAIL: CLICK A POINT TO FIRE DOWN THE LINE (${rails.length} SHIP${rails.length === 1 ? '' : 'S'})` : 'LONG RAIL: CANCELLED');
  }

  /** The selected ships that carry a piercing gun, or every one of ours that does. */
  private railShips(): ShipState[] {
    const piercing = (s: ShipState): boolean => s.alive && !s.escaped && s.side === this.config.perspectiveSide && s.weapons.some((w) => !!w.def.pierce);
    const selected = [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && piercing(s));
    return selected.length ? selected : this.sim.ships.filter(piercing);
  }

  /** Lay the long rails' line through a point of the screen: the ship under it, or the point on the rail ships' level. */
  railLineAt(x: number, y: number, width: number, height: number): boolean {
    this.railLineArmed = false;
    const rails = this.railShips();
    if (!rails.length) return false;
    const hit = this.view.pick(x, y, width, height), under = hit ? this.sim.getShip(hit.id) : undefined;
    const point = under ? { ...under.pos } : this.view.pointOnLevel(x, y, width, height, meanLevel(rails));
    if (!point) { this.hud.toast('LONG RAIL: NO POINT THERE'); return false; }
    this.orderShips(rails, { kind: 'line', point: { x: point.x / BATTLESPACE_SCALE, y: point.y / BATTLESPACE_SCALE, z: point.z / BATTLESPACE_SCALE } }, point);
    if (this.helm && rails.some((s) => s.id === this.helm!.shipId)) this.helm = undefined;
    this.app.playUi('ui_confirm');
    this.hud.refresh();
    this.hud.toast(`LONG RAIL: ${rails.length} SHIP${rails.length === 1 ? '' : 'S'} FIRING DOWN THE LINE · V TO REJOIN`);
    return true;
  }

  /** A brief ring on the screen where an order was placed. */
  private ping(x: number, y: number, kind: 'move' | 'attack'): void {
    const mark = document.createElement('div');
    mark.className = `order-ping ${kind}`;
    mark.style.left = `${x}px`; mark.style.top = `${y}px`;
    this.areaBox.parentElement?.appendChild(mark);
    window.setTimeout(() => mark.remove(), 700);
  }

  private drawArea(): void {
    const a = this.area;
    if (!a) { this.areaBox.style.display = 'none'; return; }
    const r = rectBetween(a.from, a.to);
    this.areaBox.className = `select-box ${a.button === 2 ? 'attack' : 'select'}`;
    Object.assign(this.areaBox.style, { display: isArea(r) ? 'block' : 'none', left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
  }

  select(id: string | undefined, additive = false): void {
    if (!additive) this.view.selectedIds.clear();
    if (id) {
      if (additive && this.view.selectedIds.has(id)) this.view.selectedIds.delete(id);
      else this.view.selectedIds.add(id);
      if(this.view.rig.mode!=='gunnery') this.view.followId = id;
    }
    this.hud.refresh();
  }

  selectFleet(): void {
    this.view.selectedIds.clear();
    for (const s of this.sim.ships) if (s.alive && !s.escaped && s.side === this.config.perspectiveSide && s.role !== 'fighter') this.view.selectedIds.add(s.id);
    this.hud.refresh();
  }

  /** Fleet-summary rows select one deployed group with one HUD refresh. */
  selectBattleFleet(fleetId: string, additive = false): void {
    const ships = this.sim.ships.filter(s => s.fleetId === fleetId && s.alive && !s.escaped && s.role !== 'fighter');
    const remove = additive && ships.length > 0 && ships.every(s => this.view.selectedIds.has(s.id));
    if (!additive) this.view.selectedIds.clear();
    for (const ship of ships) {
      if (remove) this.view.selectedIds.delete(ship.id); else this.view.selectedIds.add(ship.id);
    }
    if (this.view.rig.mode!=='gunnery' && !remove && ships.length > 0) this.view.followId = ships.reduce((a, b) => a.pointValue >= b.pointValue ? a : b).id;
    this.hud.refresh();
  }

  focusOn(id: string): void {
    const s = this.sim.getShip(id);
    if (!s) return;
    this.view.rig.focus.set(s.pos.x * 10, s.pos.y * 10, s.pos.z * 10);
    if(this.view.rig.mode!=='gunnery') this.view.followId = id;
  }

  private onSimEvent(e: BattleEvent): void {
    if (this.autoGunCam && e.type === 'weapon_fired' && e.shipId === (this.view.gunneryLockedShipId ?? this.view.followId)) {
      const shooter = this.sim.getShip(e.shipId);
      if (shooter && isMainGunShot(shooter, e.weaponIndex)) this.gunCamFired = true;
    }
    if(this.view.rig.mode==='gunnery'){
      const id=this.view.gunneryLockedShipId??this.view.followId;
      this.gunneryOverlay.notify(e,id,this.sim);
      if(e.type==='weapon_fired'&&e.shipId===id){
        const shooter=this.sim.getShip(e.shipId);
        if(shooter&&isMainGunShot(shooter,e.weaponIndex)){
          const kind=shooter.weapons[e.weaponIndex].def.kind;
          audio.play(kind==='reaper_beam'?'gunner_beam':
            kind==='thanix'?'gunner_thanix':'gunner_spinal',0,.54);
        }
      }else if(e.type==='projectile_impact'&&e.shipId===id&&e.glancing){
        audio.play('gunner_glance',0,.24);
      }else if(e.type==='ship_destroyed'&&e.shipId===id){
        this.view.gunnerySignalUntilMs=performance.now()+1150;
        audio.play('gunner_signal',0,.7);
      }else if(e.type==='projectile_impact'&&e.targetId===id&&e.damage>=100)
        audio.play('impact_hull',0,.22);
      if(e.type==='battle_end')this.ended=true;
      return;
    }
    // Audio hooks with camera distance attenuation.
    const cam = this.view.rig.camera.position;
    const dist = (p: { x: number; y: number; z: number }) => Math.hypot(p.x * 10 - cam.x, p.y * 10 - cam.y, p.z * 10 - cam.z) / 10;
    // Where it is heard from: how far to the camera's right it is, of how far away it is.
    const right = this.view.rig.camera.matrixWorld.elements;
    const side = (p: { x: number; y: number; z: number }): number => {
      const dx = p.x * 10 - cam.x, dy = p.y * 10 - cam.y, dz = p.z * 10 - cam.z;
      return panOf(dx * right[0] + dy * right[1] + dz * right[2], Math.hypot(dx, dy, dz));
    };
    switch (e.type) {
      case 'weapon_fired': {
        const s = this.sim.getShip(e.shipId);
        if (!s) break;
        const d = dist(s.pos), pan = side(s.pos);
        // Another navy's weapon is heard as its own (signatureCues), whatever kind the simulation resolves it as.
        const own = signatureCues(s.weapons[e.weaponIndex]?.def);
        if (own) { audio.play(own.fire, d, own.level * (s.role === 'fighter' ? 0.5 : 1), pan, own.hold); break; }
        if (e.kind === 'mass_accelerator') {
          const w = s.weapons[e.weaponIndex];
          // The rift gun is the loudest thing in a battle: the rail's crack over a heavy coil gun's discharge.
          if (w?.def.id === 'klendagon_lance') { audio.play('mac_fire_heavy', d, 1, pan); audio.play('rail_fire', d, 1, pan); }
          else if (w?.def.pierce) audio.play('rail_fire', d, 1, pan);
          else if (w && w.def.damage >= 600) audio.play('ma_large', d, 1, pan);
          else if (s.role !== 'fighter') audio.play('ma_small', d, 0.6, pan);
        } else if (e.weaponId === 'oculus_beam') audio.play('oculus_pulse', d, 0.42, pan);
        else if (e.kind === 'reaper_beam') audio.play('reaper_beam', d, s.role === 'reaper_capital' ? 1 : 0.6, pan);
        else if (e.kind === 'thanix') audio.play('thanix', d, 1, pan);
        else if (e.kind === 'gardian') audio.play('gardian', d, 0.4, pan);
        else if (e.kind === 'disruptor_torpedo' || e.kind === 'missile') audio.play('torpedo', d, 0.5, pan);
        break;
      }
      case 'barriers_down': {
        // A warship's barriers collapsing is heard; a fighter's is not.
        const s = this.sim.getShip(e.shipId);
        if (s && s.role !== 'fighter') audio.play(shieldStyle(s.faction) === 'energy' ? 'shield_down' : 'barrier_down', dist(s.pos), s.role === 'frigate' ? 0.45 : 0.8, side(s.pos));
        break;
      }
      case 'fighters_launched': {
        const s = this.sim.getShip(e.carrierId);
        if (s) audio.play('fighter_launch', dist(s.pos), 0.8, side(s.pos));
        break;
      }
      case 'hades_detonation':
        // An escort's round is the short knock it always was; from a dreadnought's up, the warhead is heard as one
        // when it goes off (the view tells us when: a beat after the strike). See onDetonation below.
        if (detonationTier(e.payloadDamage) < 2) audio.play('hades_internal', dist(e.pos), Math.min(1, Math.sqrt(e.payloadDamage / 1000)), side(e.pos));
        break;
      case 'projectile_impact': {
        // (A light round does little and is not heard. An overload warhead is a small charge that costs a barrier
        // many times itself, and is heard by what it did.)
        if (e.damage < 100 && e.barrierDamage + e.hullDamage < 100) break;
        // An energy shield is not heard as a kinetic barrier; a signature weapon on plating is heard as its own.
        const by = e.weaponId ? signatureCues(this.sim.getShip(e.shipId)?.weapons.find((w) => w.def.id === e.weaponId)?.def)?.impact : undefined;
        const blow = by === 'overload_impact' ? e.barrierDamage + e.hullDamage : e.damage;
        if (blow < 100) break;
        const d = dist(e.pos), struck = this.sim.getShip(e.targetId);
        if (e.barrierDamage > e.hullDamage) audio.play(struck && shieldStyle(struck.faction) === 'energy' ? 'shield_hit' : by === 'overload_impact' ? by : 'impact_barrier', d, Math.min(1, blow / 800), side(e.pos));
        else audio.play(by ?? 'impact_hull', d, Math.min(1, blow / 600), side(e.pos));
        break;
      }
      case 'ship_destroyed': {
        const d = dist(e.pos);
        // A staged death (a Reaper) is heard dying now; its explosion follows at the breakup (see onBreakup).
        const cue = deathSounds(e.role);
        audio.play(cue.atKill, d, cue.intensity, side(e.pos));
        break;
      }
      case 'ftl_spin_up': {
        const fleet = this.sim.fleets.get(e.fleetId);
        if (fleet) audio.play('ftl_charge', dist(fleet.anchor), 0.9, side(fleet.anchor), 4);
        if (fleet?.spec.playerControlled) this.hud.toast(`${fleet.spec.name.toUpperCase()}: DRIVES SPINNING UP`);
        break;
      }
      case 'ftl_leave': {
        const fleet = this.sim.fleets.get(e.fleetId);
        if (fleet) audio.play('ftl_jump', dist(fleet.anchor), 0.9, side(fleet.anchor));
        break;
      }
      case 'ftl_jump': {
        const fleet = this.sim.fleets.get(e.fleetId);
        if (fleet) audio.play('ftl_jump', dist(fleet.anchor), 1, side(fleet.anchor));
        if (fleet) this.hud.toast(fleet.spec.playerControlled ? `${fleet.spec.name.toUpperCase()}: JUMP COMPLETE` : `${fleet.spec.name.toUpperCase()} HAS JUMPED IN`);
        break;
      }
      case 'reinforcement_arrival':
        audio.play('alert');
        this.hud.toast('REINFORCEMENTS DETECTED');
        break;
      case 'battle_end':
        this.ended = true;
        break;
      default:
        break;
    }
  }

  private loop(now: number): void {
    if (this.disposed) return;
    const frameMs = now - this.lastFrame;
    const dtReal = Math.min(0.1, frameMs / 1000);
    this.lastFrame = now;
    this.handleKeys(dtReal);
    if (this.hoverAt && !this.dragging) {
      const at = this.hoverAt;
      const hit = this.view.pick(at.x, at.y, at.width, at.height);
      this.overlay.hoverId = hit?.id;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    }
    this.hoverAt = undefined;
    // A benchmark run times the parts of the frame. Six clock reads a frame; nothing when no benchmark is running.
    const probe = this.benchmark;
    let mark = probe ? performance.now() : 0, simMs = 0, updateMs = 0, renderMs = 0, overlayMs = 0;
    const lap = (): number => { const t = performance.now(), took = t - mark; mark = t; return took; };
    if (this.remote) {
      // The worker steps the simulation. This thread only says how much simulated time has passed and applies the
      // snapshots that are due, so a tick costs this frame the copy, not the simulation.
      const running = !this.paused && !this.sim.finished;
      this.remote.advance(running ? dtReal * this.speed : 0, Math.max(0.2, this.speed * 0.2));
      this.accumulator = this.remote.accumulator;
    } else if (!this.paused && !this.sim.finished) {
      this.accumulator += dtReal * this.speed;
      // Simulation runs on the main thread, so a 40 ms catch-up budget
      // guarantees visible stutter even on a fast CPU/GPU. Reserve most of
      // each display frame for rendering and input. On 144 Hz monitors the
      // budget is shorter than at 60 Hz; 8x speed cannot be guaranteed if
      // the simulation itself takes longer than real time.
      const budgetMs = Math.max(2, Math.min(8, dtReal * 1000 * 0.35));
      const budgetEnd = performance.now() + budgetMs;
      while (this.accumulator >= SIM_DT) {
        if (this.system) this.system.battle.step(); else this.sim.step();
        this.accumulator -= SIM_DT;
        // A fleet here that is leaving for another place is seen to spin its drives up.
        if (this.system) for (const fleet of this.system.battle.fleetsAt(this.system.site)) { const w = fleet.where; if (w.state === 'present' && w.leaveAt !== undefined) this.view.spinUp(w.simFleetId, w.leaveAt - this.system.battle.time); }
        // The system battle is over: the map says how it went.
        if (this.system?.battle.result && !this.systemEndShown) { this.systemEndShown = true; this.app.toggleSystemMap(true); }
        if (performance.now() >= budgetEnd) {
          // Permit bounded catch-up after a heavy volley, without creating a
          // seconds-long spiral where each frame tries to repay old work.
          this.accumulator = Math.min(this.accumulator, Math.max(0.2, this.speed * 0.2));
          break;
        }
      }
    }
    const alpha = this.paused ? 1 : Math.min(1, this.accumulator / SIM_DT);
    if (probe) simMs = lap();
    this.view.timeScale = this.paused ? 0 : this.speed;
    this.view.update(dtReal, alpha);
    if (probe) updateMs = lap();
    this.view.render();
    if (probe) renderMs = lap();
    if (this.view.rig.mode === 'cockpit') this.cockpitOverlay.root.dataset.interior = this.view.interiorActive ? 'modelled' : 'flat';
    if (this.view.rig.mode === 'cockpit') this.cockpitOverlay.clearOf(this.hudLevel === 'full' ? this.hud.root.style.getPropertyValue('--hud-notice-top') : '');
    if (this.view.rig.mode === 'cockpit') this.cockpitOverlay.update({ getShip: (id) => this.sim.getShip(id), project: (pos, w, h) => this.view.project(pos, w, h) }, this.view.followId, performance.now());
    if (this.autoGunCam) this.stepGunCam();
    if(this.view.rig.mode==='gunnery'){
      const id=this.view.gunneryLockedShipId??this.view.followId;
      this.gunneryOverlay.update(this.sim,this.view,id);
      this.gunneryOverlay.clearOf(this.hudLevel === 'none' ? '24px' : this.hud.root.style.getPropertyValue('--hud-notice-top'));
      const ship=id?this.sim.getShip(id):undefined;
      const target=ship?.targetId;
      if(target!==this.lastGunTarget){
        if(target&&ship?.alive)audio.play('target_lock',0,.3);
        this.lastGunTarget=target;
      }
      const main=ship?primaryGunneryMount(ship):undefined;
      const ready=!!main&&main.cooldown<=.03;
      if(ready&&!this.lastGunReady&&ship?.alive)audio.play('gunner_charge',0,.22);
      this.lastGunReady=ready;
      const critical=!!ship&&ship.alive&&(
        ship.hull/Math.max(1,ship.maxHull)<.26||
        ship.subsystems.engines<.24||
        ship.subsystems.weapons<.22
      );
      if(critical&&!this.lastCritical)audio.play('gunner_warning',0,.28);
      this.lastCritical=critical;
    }
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.sensorsFrame(dtReal);
    this.overlay.draw(this.view, w, h, this.view.rig.mode);
    // A flash that has pulled the exposure well down leaves the picture's sensors noisy while they recover.
    const wash = this.view.exposureDip > 0.16 ? Math.round(Math.min(0.5, (this.view.exposureDip - 0.16) * 0.9) * 50) / 50 : 0;
    if (wash !== this.sensorWashShown) { this.sensorWashShown = wash; this.sensorWash.style.opacity = String(wash); }
    // On a modelled bridge the labels belong in its windows, not on its walls.
    const clip = this.view.windowClip(w, h);
    if (clip !== this.overlayClip) { this.overlayClip = clip; this.app.overlayCanvas.style.clipPath = clip; }
    if (probe) overlayMs = lap();
    this.hudTimer -= dtReal;
    this.hud.tick(dtReal, this.pendingEvents);
    this.theatre.tick();
    this.pendingEvents = [];
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      // A ship that is gone has no order to show.
      if (this.shipOrders.size) {
        for (const id of [...this.shipOrders.keys()]) { const s = this.sim.getShip(id); if (!s || !s.alive || s.escaped) this.shipOrders.delete(id); }
        this.overlay.orders = [...this.shipOrders.values()];
      }
      this.hud.refresh();
    }
    if (probe) this.benchmarkFrame(probe, now, { frame: frameMs, sim: simMs, update: updateMs, render: renderMs, overlay: overlayMs, hud: lap(), drawCalls: this.view.drawCalls });
    if (this.ended && this.sim.result) {
      this.ended = false;
      // The result is part of the interface: the theatre gives way to it.
      this.setTheatre(false);
      this.hud.showEnd(this.sim.result);
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  /** What the listener is in, for the beds that sound all the time: the ship the camera is with, and whether it is on its bridge. */
  private soundScene(dt: number): void {
    const mode = this.view.rig.mode, ship = ['follow', 'chase', 'cockpit', 'gunnery'].includes(mode) && this.view.followId ? this.sim.getShip(this.view.followId) : undefined;
    if (!ship || !ship.alive || this.paused) { audio.setScene({ seat: 'none', thrust: 0, alert: 0 }, dt); return; }
    const hull = ship.maxHull > 0 ? ship.hull / ship.maxHull : 1;
    audio.setScene({ seat: this.view.interiorActive ? 'bridge' : 'ship', thrust: ship.engineThrust ?? 0,
      alert: hull < 0.35 ? 1 : hull < 0.75 || (ship.maxBarriers > 0 && ship.barriers <= 0) ? 0.5 : 0 }, dt);
  }

  private handleKeys(dt: number): void {
    const k = this.keys;
    this.steer(dt);
    this.soundScene(dt);
    if (this.view.rig.mode === 'free') {
      const f = (k.has('w') ? 1 : 0) - (k.has('s') ? 1 : 0);
      const s = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
      const u = (k.has('r') || k.has('e') ? 1 : 0) - (k.has('f') || k.has('q') ? 1 : 0);
      if (f || s || u) this.view.rig.freeMove(f, s, u, dt, k.has('shift'));
    } else if (this.view.rig.mode === 'cockpit') {
      // In a seat the arrow keys turn the head, and it looks ahead again when they are let go.
      this.view.rig.glance((k.has('arrowright') ? 1 : 0) - (k.has('arrowleft') ? 1 : 0), (k.has('arrowup') ? 1 : 0) - (k.has('arrowdown') ? 1 : 0));
    } else if (this.view.rig.mode === 'tactical' || this.view.rig.mode === 'command') {
      const f = (k.has('w') ? 1 : 0) - (k.has('s') ? 1 : 0);
      const s = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
      if (f || s) this.view.rig.pan(s * 300 * dt, -f * 300 * dt);
      if (k.has('q')) this.view.rig.orbit(-120 * dt, 0);
      if (k.has('e')) this.view.rig.orbit(120 * dt, 0);
    }
  }

  private bindInput(): void {
    const c = this.canvas;
    // Touch: track active pointers for pinch-to-zoom.
    const touches = new Map<number, { x: number; y: number }>();
    let pinchDistance = 0;
    let pinchCentre: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement) !== c) return;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          const [a, b] = [...touches.values()];
          pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
          pinchCentre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          this.dragging = null; // two fingers: zoom and pan, not orbit
          return;
        }
      }
      if (this.startsArea(e)) {
        const rect = c.getBoundingClientRect(), at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        this.area = { button: e.button, from: at, to: { ...at } };
        c.setPointerCapture(e.pointerId);
        return;
      }
      this.dragging = { button: e.button, x: e.clientX, y: e.clientY, moved: false };
      c.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const rect = c.getBoundingClientRect();
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size >= 2) {
          const [a, b] = [...touches.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinchDistance > 0 && Math.abs(d - pinchDistance) > 1) this.view.rig.zoom((pinchDistance - d) * 4);
          pinchDistance = d;
          // Two-finger drag pans: move by the centroid delta.
          const cx = (a.x + b.x) / 2;
          const cy = (a.y + b.y) / 2;
          if (pinchCentre) this.view.rig.pan(cx - pinchCentre.x, cy - pinchCentre.y);
          pinchCentre = { x: cx, y: cy };
          return;
        }
      }
      if (this.area) {
        this.area.to = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        this.drawArea();
        return;
      }
      if (this.dragging) {
        const dx = e.clientX - this.dragging.x;
        const dy = e.clientY - this.dragging.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.dragging.moved = true;
        if (this.dragging.moved) {
          if (this.dragging.button === 0 || this.dragging.button === 2) this.view.rig.orbit(dx, dy);
          else if (this.view.rig.mode === 'free') this.view.rig.freeTruck(dx, dy);
          else this.view.rig.pan(dx, dy);
          this.dragging.x = e.clientX;
          this.dragging.y = e.clientY;
        }
      } else {
        // Looked up once a frame (see the loop): a mouse reports up to a thousand moves a second, and finding the
        // ship under it walks every ship.
        this.hoverAt = { x: e.clientX - rect.left, y: e.clientY - rect.top, width: rect.width, height: rect.height };
      }
      if (e.pointerType !== 'touch') this.pointerAt = { x: e.clientX - rect.left, y: e.clientY - rect.top, width: rect.width, height: rect.height };
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        touches.delete(e.pointerId);
        if (touches.size < 2) {
          pinchDistance = 0;
          pinchCentre = null;
        }
      }
      const rect = c.getBoundingClientRect();
      let pressed = this.dragging;
      if (this.area) {
        const a = this.area, r = rectBetween(a.from, a.to);
        this.area = null;
        this.drawArea();
        c.releasePointerCapture(e.pointerId);
        if (isArea(r)) {
          if (a.button === 0) this.selectArea(r, rect.width, rect.height, e.ctrlKey);
          else if (this.attackArea(r, rect.width, rect.height)) this.ping((r.left + r.right) / 2, (r.top + r.bottom) / 2, 'attack');
          return;
        }
        // Too short to be an area: it was a click, with the keys it was pressed with.
        pressed = { button: a.button, x: e.clientX, y: e.clientY, moved: false };
      } else if (pressed) c.releasePointerCapture(e.pointerId);
      if (!pressed) return;
      const d = pressed;
      this.dragging = null;
      if (d.moved) return;
      if (d.button === 0 && this.railLineArmed) {
        // The click the long rails were armed for.
        if (this.railLineAt(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height)) this.ping(e.clientX - rect.left, e.clientY - rect.top, 'attack');
        return;
      }
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      // In the sensors view a fleet's mark and its name are things to click: the left button selects the fleet,
      // the right orders an attack on an enemy fleet's lead ship (as its row in the fleet list does).
      const markedFleet = this.sensorsOn ? this.overlay.fleetMarkAt(px, py, 11 * plotScale(rect.height)) : undefined;
      if (d.button === 2 && this.sensorsOn) {
        // A destination raised off the disc is where the move goes, whatever the pointer is now over.
        const move = this.overlay.plot?.move;
        if (move && move.lift !== 0) {
          if (this.commitMove(move, e.altKey)) this.ping(px, py, 'move');
          return;
        }
      }
      if (markedFleet && d.button === 0) {
        this.selectBattleFleet(markedFleet, e.shiftKey);
        this.app.playUi('ui_click');
        return;
      }
      if (markedFleet && d.button === 2 && this.sim.fleets.get(markedFleet)?.spec.side !== this.config.perspectiveSide) {
        const lead = this.sim.ships.filter((s) => s.fleetId === markedFleet && s.alive && !s.escaped && s.role !== 'fighter')
          .reduce<ShipState | undefined>((best, s) => !best || s.pointValue > best.pointValue ? s : best, undefined);
        if (lead) { this.attackWithSelection(lead.id); this.ping(px, py, 'attack'); return; }
      }
      const hit = this.view.pick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      if (d.button === 0) {
        this.select(hit?.id, e.shiftKey);
        if (hit) this.app.playUi('ui_click');
      } else if (d.button === 2) {
        if (hit && hit.side !== this.config.perspectiveSide) this.attackWithSelection(hit.id);
        else if (hit && hit.side === this.config.perspectiveSide) {
          this.select(hit.id);
          this.view.rig.setMode('follow');
          this.hud.refresh();
        } else if (!hit) {
          // Right-click on open space. One ship selected, or Alt held: those ships go there by themselves.
          // Otherwise the selection's fleets go there.
          const ships = [...this.view.selectedIds].map((id) => this.sim.getShip(id)).filter((s): s is ShipState => !!s && s.alive && !s.escaped && s.side === this.config.perspectiveSide);
          const moved = (ships.length === 1 || e.altKey) && ships.length
            ? this.moveShipsTo(ships, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height)
            : !!this.moveSelectionTo(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
          if (moved) this.ping(e.clientX - rect.left, e.clientY - rect.top, 'move');
        }
      }
    };
    c.addEventListener('pointerdown', onDown);
    c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerleave', () => { this.pointerAt = undefined; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      // The free camera has no distance to zoom: the wheel flies it along its view. A notch is 100 in most browsers.
      const rig = this.view.rig;
      if (rig.mode === 'free') { rig.freeDolly(Math.max(-4, Math.min(4, e.deltaY / 100))); return; }
      const before = rig.distance;
      rig.zoom(e.deltaY);
      // In a system battle the wheel does not stop at the edge of the place: pulled right back on the plot and
      // still turning out, it carries on into the map of the system, opened on this place.
      if (this.system && e.deltaY > 0 && rig.mode === 'tactical' && before >= rig.zoomMax * 0.999) {
        this.wheeledOut += e.deltaY;
        if (this.wheeledOut >= SYSTEM_HANDOVER_WHEEL) { this.wheeledOut = 0; this.app.toggleSystemMap(true, this.system.site); }
      } else this.wheeledOut = 0;
      // Over the plot the wheel closes on what is under the pointer, so a fleet across the field is reached by
      // pointing at it and wheeling in. Pulling back, and close in among the models, it zooms about the focus as it always did.
      if (rig.mode === 'tactical' && this.sensorsBlend > 0.05 && rig.distance < before) {
        const rect = c.getBoundingClientRect();
        const under = this.view.pointOnLevel(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, rig.focus.y / 10);
        if (under && Math.hypot(under.x * 10 - rig.focus.x, under.z * 10 - rig.focus.z) < before * 3) {
          const focus = zoomAbout({ x: rig.focus.x / 10, y: rig.focus.y / 10, z: rig.focus.z / 10 }, under, rig.distance / before);
          rig.focus.set(focus.x * 10, focus.y * 10, focus.z * 10);
        }
      }
    }, { passive: false });
    c.addEventListener('dblclick', (e) => {
      const rect = c.getBoundingClientRect();
      if (this.sensorsOn) { this.fallInAt(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height); return; }
      const hit = this.view.pick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      if (hit) {
        this.focusOn(hit.id);
        this.select(hit.id);
      }
    });
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onResize = this.onResize.bind(this);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    this.keys.add(k);
    // The arrow keys turn the head in a seat: they must not also scroll a panel.
    if (k.startsWith('arrow') && this.view.rig.mode === 'cockpit') e.preventDefault();
    if (k === 'shift') this.keys.add('shift');
    switch (k) {
      case ' ':
        e.preventDefault();
        this.togglePause();
        break;
      case '+':
      case '=':
      case ']':
        this.setSpeed(this.speedIndex + 1);
        break;
      case '-':
      case '[':
        this.setSpeed(this.speedIndex - 1);
        break;
      case 'z':
        if(this.view.rig.mode==='gunnery' && !e.repeat){e.preventDefault();this.view.rig.toggleGunneryZoom();}
        break;
      case 'h':
        if (!this.theatre.active) this.toggleHud();
        break;
      case 't':
        if (!e.repeat && this.view.rig.mode !== 'gunnery') this.setTheatre(!this.theatre.active);
        break;
      case 'b':
        if (!e.repeat) {
          this.areaMode = !this.areaMode;
          this.hud.toast(this.areaMode ? 'AREA SELECT ON · LEFT-DRAG MARKS SHIPS' : 'AREA SELECT OFF');
        }
        break;
      case 'o':
        if (!e.repeat) this.toggleOverlay();
        break;
      case '1':
        this.setCamera('tactical');
        break;
      case '2':
        this.setCamera('cinematic');
        break;
      case '3':
        this.setCamera('follow');
        break;
      case '4':
        this.setCamera('free');
        break;
      case '5':
        this.setCamera('projectile');
        break;
      case '6':
        this.setCamera('reaper');
        break;
      case '7':
        this.setCamera('command');
        break;
      case '8':
        if (!e.repeat) this.setCamera('gunnery');
        break;
      case '9':
        if (!e.repeat) this.setCamera('cockpit');
        break;
      case '0':
        if (!e.repeat) this.setCamera('chase');
        break;
      case 'g':
        if (!e.repeat) this.toggleAutoGunCam();
        break;
      case 'c':
        if (!e.repeat) this.toggleHelm();
        break;
      case 'x':
        if (!e.repeat) this.holdSelection();
        break;
      case 'v':
        if (!e.repeat) this.rejoinSelection();
        break;
      case 'l':
        if (!e.repeat) this.armRailLine();
        break;
      case 'j':
        if (!e.repeat) this.jumpFleets();
        break;
      case 'f':
        if (!e.repeat) this.stepFormation(e.shiftKey ? -1 : 1);
        break;
      case 'm':
        if (!e.repeat) this.toggleSensors();
        break;
      case 'n':
        if (!e.repeat && this.system) this.app.toggleSystemMap();
        break;
      case 'tab':
        e.preventDefault();
        this.selectFleet();
        break;
      case '?':
      case 'f1':
        e.preventDefault();
        if (!e.repeat) this.toggleKeys();
        break;
      case 'escape':
        if (this.keysHelp) this.toggleKeys(false);
        else if (this.theatre.active) this.setTheatre(false);
        else this.hud.toggleMenu();
        break;
      default:
        break;
    }
  }
  /** The list of every control, over the battle: shown and put away by ?, F1, the Keys button, Escape or a click beside it. */
  keysHelp?: HTMLElement;
  toggleKeys(on = !this.keysHelp): void {
    if (!on) { this.keysHelp?.remove(); this.keysHelp = undefined; return; }
    if (this.keysHelp) return;
    this.keysHelp = buildKeysHelp(!!this.system, () => this.toggleKeys(false));
    this.hud.root.appendChild(this.keysHelp);
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.key.toLowerCase());
  }
  private onResize(): void {
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.view.resize(w, h);
    this.overlay.resize(w, h, Math.min(window.devicePixelRatio, 2));
  }

  /** Start measuring this battle as a benchmark: it runs fast until the fleets are in contact, then at 1x. */
  startBenchmark(scene: BenchmarkScene): void {
    this.benchmark = { scene, phase: 'warm-up', startedAt: 0, samples: [], ships: 0 };
    this.paused = false;
    this.setSpeed(SPEEDS.length - 1);
    this.setCamera('tactical');
  }

  private benchmarkFrame(run: NonNullable<BattleController['benchmark']>, now: number, sample: FrameSample): void {
    if (run.phase === 'warm-up') {
      if (this.sim.time < BENCHMARK_WARM_UP_BATTLE_SECONDS && !this.sim.finished) return;
      run.phase = 'measure';
      run.startedAt = now;
      run.ships = this.sim.ships.filter((ship) => ship.alive && !ship.escaped).length;
      this.setSpeed(SPEEDS.indexOf(1));
      return;
    }
    run.samples.push(sample);
    const seconds = (now - run.startedAt) / 1000;
    if (seconds < BENCHMARK_MEASURE_SECONDS && !this.sim.finished) return;
    this.benchmark = undefined;
    this.paused = true;
    const renderer = this.view.renderer, gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    const bloom = this.app.prefs.graphics.bloom;
    this.app.showBenchmarkReport(summariseBenchmark(run.samples, {
      scene: BENCHMARK_SCENES[run.scene].label,
      ships: run.ships,
      seconds: Math.round(seconds),
      quality: this.app.prefs.graphics.quality,
      bloom: bloom === undefined ? 'auto' : bloom ? 'on' : 'off',
      simulationThread: this.remote ? 'its own thread' : 'the main thread',
      width: renderer.domElement.width,
      height: renderer.domElement.height,
      pixelRatio: renderer.getPixelRatio(),
      renderer: String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      triangles: this.view.triangles,
    }), run.scene);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    // A place of a system battle goes on being fought after the camera leaves it: it must not go on telling this screen.
    if (this.system) this.sim.onEvent = undefined;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    this.hud.root.remove();
    document.body.classList.remove('hud-none');
    this.gunneryOverlay.root.remove();
    this.cockpitOverlay.root.remove();
    this.sensorWash.remove();
    this.app.overlayCanvas.style.clipPath = '';
    this.theatre.dispose();
    this.areaBox.remove();
    this.helmBox.remove();
    this.overlay.plot = undefined;
    // The beds that sounded for the ship the camera was with fall silent with the battle.
    audio.setScene({ seat: 'none', thrust: 0, alert: 0 }, 0);
    this.view.dispose();
    this.worker?.terminate();
    this.overlay.resize(1, 1, 1);
  }
}

export class App {
  readonly ui: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly overlayCanvas: HTMLCanvasElement;
  prefs: Preferences = { ...DEFAULT_PREFERENCES };
  customTimelines: RuleSet[] = [];
  history: BattleResult[] = [];
  battle?: BattleController;
  /** The system battle being fought, if the battle on the screen is one place of one; and its map. */
  system?: SystemBattle;
  systemMap?: SystemMap;
  lastBattle?: LastBattle;
  screen: ScreenName = 'menu';
  campaign?: CampaignState;
  postwar?: PostWarState;
  civilization?: CivilizationState;
  civilizationBackup?: CivilizationState;
  civilizationBattleConfig?: BattleConfig;
  /** Set when returning to the campaign screen after a fought battle. */
  campaignResume = false;
  private toastTimer = 0;
  private toastElement?: HTMLElement;

  constructor() {
    this.ui = document.getElementById('ui')!;
    this.canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
    this.overlayCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
    const unlock = () => {
      audio.init();
      audio.settings = { ...this.prefs.audio };
      audio.applySettings();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    this.ui.addEventListener('change', (event: Event) => {
      const target = event.target;
      if (target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'checkbox'))) {
        this.playUi('ui_click');
      }
    });
  }

  async init(): Promise<void> {
    const savedPreferences = await storage.get<Partial<Preferences>>('preferences', DEFAULT_PREFERENCES);
    this.prefs = { ...DEFAULT_PREFERENCES, ...savedPreferences };
    this.prefs.uiScale = normaliseUiScale(savedPreferences?.uiScale, window.innerWidth);
    applyUiScale(this.ui, this.prefs.uiScale);
    this.prefs.graphics = { ...DEFAULT_PREFERENCES.graphics, ...this.prefs.graphics };
    this.prefs.audio = { ...DEFAULT_PREFERENCES.audio, ...this.prefs.audio };
    // The local launcher opens the game with ?profile=local-gpu: apply the local-hardware profile the first time.
    if (shouldApplyLocalGpuProfile(window.location.search, this.prefs)) {
      this.prefs = applyLocalGpuProfile(this.prefs);
      void this.savePrefs();
    }
    this.prefs.overlayIndependent = this.prefs.overlayIndependent === true;
    if (!['auto', 'ships', 'fleets'].includes(this.prefs.overlayDetail)) this.prefs.overlayDetail = 'auto';
    this.customTimelines = await storage.get('customTimelines', []);
    this.history = await storage.get('battleHistory', []);
    this.civilization = normalizeCivilizationState(await storage.get('civilization', undefined));
    this.civilizationBackup = normalizeCivilizationState(await storage.get('civilizationBackup', undefined));
    const pendingConfig = await storage.get<BattleConfig | undefined>('civilizationBattle', undefined);
    if (pendingConfig && typeof pendingConfig === 'object' && pendingConfig.id === this.civilization?.pendingBattle?.id && Array.isArray(pendingConfig.fleets)) this.civilizationBattleConfig = pendingConfig;
    audio.settings = { ...this.prefs.audio };
    this.show('menu');
    installShipReferenceInspector();
    // ?benchmark=standard or ?benchmark=large runs the benchmark straight away.
    const wanted = new URLSearchParams(window.location.search).get('benchmark');
    if (wanted === 'standard' || wanted === 'large') this.runBenchmark(wanted);
    document.getElementById('boot')?.classList.add('hidden');
  }

  // ------------------------------------------------------------- timelines

  allTimelines(): RuleSet[] {
    return [...PRESETS, ...this.customTimelines];
  }
  getTimeline(id: string): RuleSet {
    const c = this.customTimelines.find((t) => t.id === id);
    if (c) return cloneRules(c);
    try {
      return getPreset(id);
    } catch {
      return getPreset('canon_me3');
    }
  }
  currentRules(): RuleSet {
    return this.getTimeline(this.prefs.lastTimelineId);
  }
  selectTimeline(id: string): void {
    this.prefs.lastTimelineId = id;
    void this.savePrefs();
  }
  saveCustomTimeline(rules: RuleSet): void {
    const i = this.customTimelines.findIndex((t) => t.id === rules.id);
    if (i >= 0) this.customTimelines[i] = rules;
    else this.customTimelines.push(rules);
    void storage.set('customTimelines', this.customTimelines);
  }
  deleteCustomTimeline(id: string): void {
    this.customTimelines = this.customTimelines.filter((t) => t.id !== id);
    if (this.prefs.lastTimelineId === id) this.prefs.lastTimelineId = 'canon_me3';
    void storage.set('customTimelines', this.customTimelines);
  }

  async savePrefs(): Promise<void> {
    applyUiScale(this.ui, this.prefs.uiScale);
    await storage.set('preferences', this.prefs);
    audio.settings = { ...this.prefs.audio };
    audio.applySettings();
  }

  playUi(id: SoundId): void {
    audio.play(id);
  }

  // ---------------------------------------------------------------- screens

  show(screen: ScreenName, params?: unknown): void {
    if (screen !== this.screen && screen !== 'battle') this.playUi('ui_open');
    if (screen !== 'battle' && this.battle) {
      this.battle.dispose();
      this.battle = undefined;
      this.canvas.style.visibility = 'hidden';
    }
    if (screen !== 'battle') this.endSystem();
    this.screen = screen;
    clear(this.ui);
    let node: HTMLElement;
    switch (screen) {
      case 'menu':
        node = renderMenu(this);
        break;
      case 'briefing':
        node = renderBriefing(this, params as { scenarioId?: string } | undefined);
        break;
      case 'results':
        node = renderResults(this);
        break;
      case 'comparison':
        node = renderComparison(this, params as { report?: ComparisonReport } | undefined);
        break;
      case 'codex':
        node = renderCodex(this);
        break;
      case 'database':
        node = renderDatabase(this);
        break;
      case 'custom':
        node = renderCustom(this, params as { template?: CustomBattleInput } | undefined);
        break;
      case 'timelines':
        node = renderTimelines(this, params as { editId?: string } | undefined);
        break;
      case 'settings':
        node = renderSettings(this);
        break;
      case 'campaign_setup':
        node = renderCampaignSetup(this);
        break;
      case 'campaign':
        node = this.campaign ? renderCampaign(this, this.campaign) : renderMenu(this);
        break;
      case 'postwar':
        node = this.postwar ? renderPostWar(this, this.postwar) : renderMenu(this);
        break;
      case 'saves':
        node = renderSaves(this, params as { saveCurrent?: 'campaign' | 'postwar' } | undefined);
        break;
      case 'au_hub':
        node = renderAuHub(this);
        break;
      case 'civilization':
        node = renderCivilization(this, params as { found?: boolean; origin?: CivilizationOrigin } | undefined);
        break;
      case 'battle':
        node = el('div');
        break;
    }
    this.ui.appendChild(node);
  }

  /** Start (or replay) a battle. */
  startCampaign(opts: CampaignOptions): void {
    this.campaign = createCampaign(opts);
    void storage.set('campaign', this.campaign);
    this.show('campaign');
  }

  startPostWar(rules: RuleSet, seed: number): void {
    this.postwar = createPostWar(rules, seed);
    void storage.set('postwar', this.postwar);
    this.show('postwar');
  }

  async loadPostWar(): Promise<boolean> {
    const saved = await storage.get<PostWarState | undefined>('postwar', undefined);
    if (!saved || typeof saved !== 'object' || !saved.metrics) return false;
    this.postwar = saved;
    this.show('postwar');
    return true;
  }

  async loadCampaign(): Promise<boolean> {
    const saved = await storage.get<CampaignState | undefined>('campaign', undefined);
    if (!saved || typeof saved !== 'object' || !saved.systems || !saved.fleets) return false;
    this.resumeCampaign(saved);
    return true;
  }

  /** Resume a campaign from slot data: it becomes the active game and the autosave. */
  resumeCampaign(state: CampaignState): void {
    this.campaign = normaliseCampaign(state);
    void storage.set('campaign', this.campaign);
    this.show('campaign');
  }

  resumePostWar(state: PostWarState): void {
    this.postwar = state;
    void storage.set('postwar', this.postwar);
    this.show('postwar');
  }

  startBattle(config: BattleConfig, opts: { replay?: boolean; comparison?: ComparisonReport; comparisonSide?: 'a' | 'b'; campaign?: CampaignBattleLink; civilization?: CivilizationBattleLink; system?: { battle: SystemBattle; site: string } } = {}): void {
    if (this.battle) this.battle.dispose();
    if (!opts.system) this.endSystem();
    // A replay is the battle that was fought: it keeps the Oculus that battle had.
    if (!opts.replay && !opts.system) config = withOculus(config, this.prefs.reaperOculus ?? OCULUS_DEFAULT);
    // Fleets may jump inside a battle started from the game, unless the player has turned it off (a replay keeps what its battle had).
    if (!opts.replay && !opts.system && this.prefs.battleFtl !== false) config = { ...config, ftl: true };
    clear(this.ui);
    this.screen = 'battle';
    this.canvas.style.visibility = 'visible';
    const controller = new BattleController(this, config, this.canvas, this.overlayCanvas, !!opts.replay, opts.system);
    this.battle = controller;
    this.ui.appendChild(controller.hud.root);
    controller.hud.setComparison(opts.comparison, opts.comparisonSide);
    controller.campaignLink = opts.campaign;
    controller.civilizationLink = opts.civilization;
    if (config.scenarioId !== 'campaign') {
      this.prefs.lastScenarioId = config.scenarioId;
      void this.savePrefs();
    }
  }

  // ------------------------------------------------------------ a battle across a system

  /** Begin a system battle and go down into the place it is for. */
  startSystem(config: SystemConfig): void {
    this.endSystem();
    // The Reapers fly Oculus as the player has set, as in any battle started from the game.
    const each = OCULUS_PER_SHIP[this.prefs.reaperOculus ?? OCULUS_DEFAULT];
    if (each !== undefined) config = { ...config, fleets: config.fleets.map((f) => (f.faction === 'reaper' && f.oculus === undefined ? { ...f, oculus: each } : f)) };
    if (this.prefs.battleFtl !== false) config = { ...config, ftl: true };
    const system = new SystemBattle(config);
    this.system = system;
    this.systemMap = new SystemMap(system, {
      viewSite: (site) => this.viewSite(site),
      close: () => this.toggleSystemMap(false),
      currentSite: () => this.battle?.system?.site,
      toast: (text) => this.toast(text),
      menu: () => this.show('menu'),
      enterSite: (site) => this.viewSite(site, true),
    });
    this.viewSite(config.startSite ?? config.objectiveSite);
    this.toast('N: THE SYSTEM MAP');
  }

  /** The Sol battle, under the timeline the player last chose (Strict Lore fields it without the invented emplacements). */
  startSolSystem(id?: string): void {
    this.playUi('ui_confirm');
    const scenario = SOL_SCENARIOS.find((s) => s.id === id) ?? SOL_SCENARIOS[0];
    this.startSystem(scenario.build(this.getTimeline(this.prefs.lastTimelineId), Math.floor(Math.random() * 100000)));
  }

  /** Go down into the battle at a place of the system battle. */
  viewSite(site: string, onPlot = false): void {
    const system = this.system, sim = system?.simAt(site);
    if (!system || !sim) { this.toast('NOTHING HAS BEEN THERE YET'); return; }
    // The map stays up over the change of place and clears once the place is on the screen behind it.
    if (this.battle?.system?.site !== site) {
      const was = this.battle?.system ? { speedIndex: this.battle.speedIndex, paused: this.battle.paused } : undefined;
      this.startBattle(sim.config, { system: { battle: system, site } });
      if (was && this.battle) { this.battle.speedIndex = was.speedIndex; this.battle.paused = was.paused; }
      if (this.systemMap) document.body.appendChild(this.systemMap.root);
    }
    // Wheeled in on from the map: the place is entered as the map left it, pulled right back on its own plot, so
    // that the wheel goes on in from there. Asked for by name: its ordinary view.
    if (onPlot && this.battle) this.battle.arriveOnPlot(() => this.systemMap?.show(false));
    else this.systemMap?.show(false);
  }

  /** Open or close the system map over the battle. Time goes on while it is open. */
  toggleSystemMap(on?: boolean, at?: string): void {
    const map = this.systemMap;
    if (!map || !this.system) return;
    if (!map.root.isConnected) document.body.appendChild(map.root);
    map.show(on ?? !map.open, at);
  }

  private endSystem(): void {
    this.systemMap?.dispose();
    this.systemMap = undefined;
    this.system = undefined;
  }

  /** Called by the HUD when a battle ends and the player views results. */
  finishBattle(comparison?: ComparisonReport, comparisonSide?: 'a' | 'b'): void {
    const b = this.battle;
    if (!b || !b.sim.result) return;
    this.lastBattle = { sim: b.sim, result: b.sim.result, config: b.config, comparison, comparisonSide, campaign: b.campaignLink, civilization: b.civilizationLink };
    if (!b.isReplay && b.civilizationLink?.civilizationId === this.civilization?.id && this.civilization) {
      const survivors: Record<string, number> = {};
      for (const ship of b.sim.ships) if (ship.fleetId === 'custom-a' && ship.alive) survivors[ship.classId] = (survivors[ship.classId] ?? 0) + 1;
      const applied = applyCivilizationBattleResult(this.civilization, b.sim.result, survivors);
      if (applied.ok) { this.civilizationBattleConfig = undefined; void this.saveCivilization(); }
      else this.toast(applied.reason ?? 'CIVILIZATION RESULT COULD NOT BE APPLIED');
    }
    if (b.campaignLink && b.campaignLink.state.pending) {
      applyEngagementResult(b.campaignLink.state, b.campaignLink.pending, b.sim.result);
      this.campaign = b.campaignLink.state;
      this.campaignResume = true;
      void storage.set('campaign', this.campaign);
    }
    if (!b.isReplay) {
      this.history.push(b.sim.result);
      this.history = this.history.slice(-50);
      void storage.set('battleHistory', this.history);
    }
    this.show('results');
  }

  async saveCivilization(): Promise<void> {
    await storage.set('civilization', this.civilization ?? null);
    await storage.set('civilizationBackup', this.civilizationBackup ?? null);
    await storage.set('civilizationBattle', this.civilizationBattleConfig ?? null);
  }

  foundCivilization(input: CivilizationInput): void {
    if (this.civilization?.pendingBattle) return this.toast('RESOLVE OR CANCEL THE PENDING ENGAGEMENT FIRST');
    this.adoptCivilization(createCivilization(input));
  }

  adoptCivilization(state: CivilizationState): void {
    if (this.civilization?.pendingBattle) return this.toast('RESOLVE OR CANCEL THE PENDING ENGAGEMENT FIRST');
    const safe = normalizeCivilizationState(state); if (!safe) return this.toast('INVALID CIVILIZATION');
    this.civilizationBackup = this.civilization;
    this.civilization = safe; this.civilizationBattleConfig = undefined;
    void this.saveCivilization(); this.show('civilization');
  }

  restoreCivilizationBackup(): void {
    if (this.civilization?.pendingBattle || !this.civilizationBackup) return;
    const previous = this.civilization; this.civilization = this.civilizationBackup; this.civilizationBackup = previous;
    this.civilizationBattleConfig = undefined;
    void this.saveCivilization(); this.show('civilization');
  }

  cancelCivilizationDeployment(): void {
    const state = this.civilization; if (!state?.pendingBattle) return;
    const result = cancelCivilizationBattle(state, state.pendingBattle.id);
    if (!result.ok) return this.toast(result.reason ?? 'NO PENDING DEPLOYMENT');
    this.civilizationBattleConfig = undefined; void this.saveCivilization();
  }

  startCivilizationBattle(encounter: 'patrol' | 'harvest' | 'invasion' | 'skynet' = 'harvest'): void {
    const state = this.civilization; if (!state) return;
    if (state.pendingBattle) {
      if (this.civilizationBattleConfig?.id !== state.pendingBattle.id) return this.toast('PENDING BATTLE CONFIGURATION MISSING; CANCEL ITS DEPLOYMENT TO CONTINUE');
      this.startBattle(this.civilizationBattleConfig, { civilization: { civilizationId: state.id } }); return;
    }
    const launch = beginCivilizationBattle(state);
    if (!launch.ok || !launch.battle) return this.toast(launch.reason ?? 'FLEET UNAVAILABLE');
    const enemy: CustomFleetInput = encounter === 'skynet'
      ? { faction: 'skynet', name: 'Skynet orbital machines', formation: 'strike_wedge', counts: { skynet_hunter: 8, skynet_harvester: 1 } }
      : { faction: 'reaper', name: 'Reaper harvest force', formation: 'strike_wedge', counts: encounter === 'patrol' ? { reaper_destroyer: 2 } : encounter === 'invasion' ? { reaper_capital: 4, reaper_destroyer: 8 } : { reaper_capital: 1, reaper_destroyer: 4 } };
    const rulesId = state.faction === 'past_cycle' ? 'past_cycles' : 'player_civilization';
    try {
      const cfg = buildCustomBattle({ seed: launch.battle.seed, rulesId, rosterMode: encounter === 'skynet' ? 'multiverse' : 'mass_effect', environment: 'deep_space', startingDistanceKm: 90, maxDuration: 300, sideA: launch.battle.fleet, sideB: enemy });
      cfg.id = launch.battle.id; cfg.name = `${state.name} — engagement ${state.battleSerial}`;
      this.civilizationBattleConfig = cfg; void this.saveCivilization();
      this.startBattle(cfg, { civilization: { civilizationId: state.id } });
    } catch (error) {
      cancelCivilizationBattle(state, launch.battle.id); void this.saveCivilization(); this.toast(error instanceof Error ? error.message : 'CIVILIZATION LAUNCH FAILED');
    }
  }

  /** Run a fixed battle and report what its frames cost on this machine (see benchmark.ts). */
  runBenchmark(scene: BenchmarkScene): void {
    const config = scene === 'standard' ? buildScenario('final_battle_of_earth', 'prime_apex', 1)
      : buildCustomBattle({ seed: 42, rulesId: 'prime_apex', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 600,
        sideA: { faction: 'alliance', name: 'Alliance line', formation: 'line_abreast', counts: { alliance_dreadnought: 144, alliance_cruiser: 432, alliance_frigate: 720 } },
        sideB: { faction: 'reaper', name: 'Reaper pressure', formation: 'strike_wedge', counts: { reaper_capital: 192, reaper_destroyer: 720 } } });
    this.startBattle(config, { replay: true });
    this.battle!.startBenchmark(scene);
    this.toast('BENCHMARK: THE FLEETS CLOSE, THEN 30 SECONDS ARE MEASURED');
  }

  /** The last benchmark report, for anything that drives the page from outside. */
  benchmarkReport?: BenchmarkReport;

  showBenchmarkReport(report: BenchmarkReport, scene: BenchmarkScene): void {
    this.benchmarkReport = report;
    const text = formatBenchmark(report);
    const copied = el('span', { class: 'dim', style: { marginLeft: '10px' } });
    const panel = el('div', { class: 'screen transparent', 'data-screen': 'benchmark-report', style: { background: 'rgba(6,9,15,0.82)', alignItems: 'center', justifyContent: 'center' } }, [
      el('div', { class: 'panel', style: { maxWidth: '920px', width: '92%' } }, [
        el('div', { class: 'panel-title' }, 'BENCHMARK RESULT'),
        el('pre', { class: 'selectable', 'data-benchmark': 'text', style: { whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)', fontSize: '13px', lineHeight: '1.5', margin: '0 0 12px' } }, text),
        report.software ? el('p', { style: { color: 'var(--orange)' } }, 'The browser is drawing with a software renderer, not the graphics card. Check that hardware acceleration is on in the browser settings.') : null,
        el('div', { class: 'row' }, [
          el('button', { class: 'btn', 'data-action': 'benchmark-copy', onclick: () => {
            void navigator.clipboard?.writeText(text).then(() => { copied.textContent = 'Copied.'; }, () => { copied.textContent = 'Could not copy: select the text above instead.'; });
          } }, 'Copy result'),
          el('button', { class: 'btn', 'data-action': 'benchmark-again', onclick: () => this.runBenchmark(scene) }, 'Run again'),
          el('button', { class: 'btn', 'data-action': 'benchmark-close', onclick: () => this.show('settings') }, 'Close'),
          copied,
        ]),
      ]),
    ]);
    this.ui.appendChild(panel);
  }

  toast(text: string): void {
    this.toastElement?.remove();
    const t = el('div', { class: 'toast' }, text);
    this.toastElement = t;
    this.ui.appendChild(t);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      t.remove();
      this.toastElement = undefined;
      this.toastTimer = 0;
    }, 2200);
  }
}
