import type { BattleView } from '@/rendering/battleView';
import type { ShipState } from '@/simulation/types';
import { FACTIONS } from '@/data/factions';
import { engagementBand, shipEngagementRange } from '@/simulation/ai';
import { v3 } from '@/core/vec3';
import { BATTLESPACE_SCALE } from '@/simulation/constants';
import { layoutLabels, type LabelCandidate } from './labelLayout';
import { resolveOverlayDetail, summariseFleetLabels, type FleetLabelSummary, type OverlayDetail, type ResolvedOverlayDetail } from './fleetLabels';
import { CONTACT_KINDS, CONTACT_MARKS, SENSORS_ON, SIDE_COLOURS, bearingOf, contactKind, formatBearing, formatRange, moveDestination, moveReadout, plotScale,
  projectInto, ringLadder, traceMark, type ContactKind, type MoveDisc, type Point3 } from './sensors';

/** Render units to a simulation unit (the renderer's KM): the camera is in the one, the ships in the other. */
const UNITS = 10;
/** Points round a ring of the plot, and their directions, worked out once. */
const RING_POINTS = 72;
const RING_COS = Array.from({ length: RING_POINTS + 1 }, (_, i) => Math.cos((i / RING_POINTS) * Math.PI * 2));
const RING_SIN = Array.from({ length: RING_POINTS + 1 }, (_, i) => Math.sin((i / RING_POINTS) * Math.PI * 2));
const smooth = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
/** The marks drawn with a stalk to the plane when there are few enough of them to draw one each. */
const STALKED: Record<ContactKind, boolean> = { fighter: false, frigate: false, cruiser: true, capital: true, carrier: true, emplacement: true };
const PLOT_FONT = 'Consolas, "Roboto Mono", monospace';
/** Up to this many marks of one side and kind are drawn with a dark edge, and up to this many selected ships with a ring each. */
const EDGED_MARKS = 160;
const RINGED_SHIPS = 64;

/**
 * The sensors plot for one frame, set by the battle screen (see ui/sensors.ts for the sums behind it). With a
 * blend above nothing, the overlay draws the battle as a plot over the picture: a reference plane with range
 * rings, a mark for every ship, each fleet's mark, name and strength, stalks to the plane, and a move order's
 * disc. Positions and lengths are in simulation units.
 */
export interface PlotFrame {
  /** 0: the battle as models, annotated as it always was. 1: the battle as a plot. */
  blend: number;
  /** The middle of the reference plane's disc, and the level it lies on. */
  datum: Point3;
  /** How far from the datum the furthest ship is, level with the plane. */
  spread: number;
  /** What is left of each fleet, 0 to 1. */
  strength: Map<string, number>;
  /** For each fleet with ships selected, the longest reach of those ships' guns. */
  reach: Map<string, number>;
  /** A move order being laid. */
  move?: MoveDisc;
  /** The battle's landmarks: a planet, a station, a relay. `radius` is the body's own (0 for a structure). */
  landmarks: { name: string; pos: Point3; radius: number }[];
}

/** Tactical annotations stay bounded even when a whole massive fleet is selected.
 * This view only reads the simulation; the main selection gets range envelopes,
 * up to eight target lines, and priority in the non-overlapping label layout.
 */
/** One of the player's own orders to a ship, for the overlay to mark: where it points, in the simulation's space. */
export interface OrderMark {
  shipId: string;
  kind: 'move' | 'hold' | 'helm' | 'line';
  to?: { x: number; y: number; z: number };
}

/** The colours the player's own orders are marked in. */
export const ORDER_COLOURS: Record<OrderMark['kind'], string> = { move: '#7fe0a8', hold: '#ffd27a', helm: '#ffffff', line: '#9dffd6' };

export class TacticalOverlay {
  private ctx: CanvasRenderingContext2D;
  visible = true;
  hoverId?: string;
  detail: OverlayDetail = 'auto';
  private resolvedDetail: ResolvedOverlayDetail = 'ships';
  /** Actual draw workload, also useful to visual/performance QA. */
  drawCounts = { labels: 0, targetLines: 0, rangeRings: 0 };
  /** Camera work is measured separately so aggregate mode can be checked
   * without changing the existing drawing-budget diagnostics. */
  drawStats = { mode: 'ships' as ResolvedOverlayDetail, liveShips: 0, shipProjections: 0, fleetProjections: 0, projections: 0, fleetLabels: 0, shipLabels: 0 };
  /** The sensors plot to draw this frame, if the camera is far enough out for one. Set by the battle screen. */
  plot?: PlotFrame;
  /**
   * The plot's own work in the last frame, counted apart from the annotations' above: marks drawn, points put
   * through the camera for them and for the plane, rings and stalks. The annotations' budget is theirs alone.
   */
  plotStats = { blend: 0, marks: 0, projections: 0, rings: 0, stalks: 0, wings: 0, ringStepKm: 0 };
  /** Where the last frame drew each fleet's mark, for the pointer to find one. */
  readonly fleetMarks: { fleetId: string; x: number; y: number; label?: { x: number; y: number; width: number; height: number } }[] = [];
  /** Marks waiting to be filled, by side (ours, theirs) and kind: x, y pairs. Kept between frames. */
  private readonly markRuns: number[][] = Array.from({ length: CONTACT_KINDS.length * 2 }, () => []);
  private readonly ringRun: number[] = [];
  private readonly stalkRuns: number[][] = [[], [], [], []];
  private readonly at = { x: 0, y: 0, depth: 0 };
  private readonly foot = { x: 0, y: 0, depth: 0 };
  /** Where each fleet's marks fall in the picture this frame: its name goes under them, not over them. */
  private readonly fleetBoxes = new Map<string, { left: number; right: number; bottom: number }>();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number, dpr: number): void {
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private rangeRing(view: BattleView, ship: ShipState, radius: number, colour: string, dashed: boolean): void {
    if (!(radius > 0)) return;
    const ctx = this.ctx;
    ctx.beginPath();
    let connected = false;
    for (let i = 0; i <= 40; i++) {
      const angle = i * Math.PI / 20;
      this.drawStats.projections++;
      const p = view.project(v3(ship.pos.x + Math.cos(angle) * radius, ship.pos.y, ship.pos.z + Math.sin(angle) * radius), this.width, this.height);
      if (!p) { connected = false; continue; }
      if (connected) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      connected = true;
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.setLineDash(dashed ? [5, 7] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    this.drawCounts.rangeRings++;
  }

  private width = 0;
  private height = 0;

  draw(view: BattleView, w: number, h: number, mode: string): void {
    const ctx = this.ctx;
    this.width = w; this.height = h;
    ctx.clearRect(0, 0, w, h);
    this.drawCounts = { labels: 0, targetLines: 0, rangeRings: 0 };
    this.drawStats = { mode: this.resolvedDetail, liveShips: 0, shipProjections: 0, fleetProjections: 0, projections: 0, fleetLabels: 0, shipLabels: 0 };
    this.plotStats = { blend: 0, marks: 0, projections: 0, rings: 0, stalks: 0, wings: 0, ringStepKm: 0 };
    this.fleetMarks.length = 0;
    if (!this.visible) return;
    const sim = view.sim;
    // Labels are put where the ships are drawn this frame, not where the simulation's last step left them: the
    // simulation steps twenty times a second and the picture is drawn sixty, so a label placed by the steps shook
    // against a hull (and a camera following it) that moved between them.
    const fleets = summariseFleetLabels(sim.ships, (ship) => view.drawn(ship));
    const liveShips = fleets.reduce((total, fleet) => total + fleet.count, 0);
    this.resolvedDetail = resolveOverlayDetail(this.detail, this.resolvedDetail, liveShips);
    this.drawStats.mode = this.resolvedDetail; this.drawStats.liveShips = liveShips;
    // The sensors plot belongs to the orbit camera: pulled back far enough, the battle is drawn as a plot.
    const plot = mode === 'tactical' && this.plot && this.plot.blend > 0.004 ? this.plot : undefined;
    const blend = plot?.blend ?? 0, sensors = blend >= SENSORS_ON;
    this.plotStats.blend = blend;
    // With the plot up, fleets are named and counted whatever the label setting, and ships are named only when
    // picked out; the ships' own markers fade as the plot's marks come in, and are gone by the time it is the view.
    const ownFleetLabels = this.resolvedDetail === 'fleets';
    const aggregate = ownFleetLabels || sensors;
    const markerFade = aggregate ? 1 : 1 - smooth(blend / SENSORS_ON);
    const fleetFade = ownFleetLabels ? 1 : smooth((blend - SENSORS_ON) / 0.4);
    if (plot) this.drawPlane(view, w, h, plot);
    const projectionCache = new Map<string, ReturnType<BattleView['project']>>();
    const projectShip = (ship: ShipState) => {
      if (projectionCache.has(ship.id)) return projectionCache.get(ship.id);
      this.drawStats.shipProjections++; this.drawStats.projections++;
      const point = view.project(view.drawn(ship), w, h); projectionCache.set(ship.id, point);
      return point;
    };
    const command = mode === 'command';
    const detailed = mode === 'tactical' || command;
    ctx.font = '10px Consolas, "Roboto Mono", monospace';
    ctx.textBaseline = 'middle';
    let primary: ShipState | undefined;
    for (const id of view.selectedIds) {
      const s = sim.getShip(id);
      if (s?.alive && !s.escaped) { primary = s; break; }
    }
    const inspected = primary ?? (this.hoverId ? sim.getShip(this.hoverId) : undefined);
    // In the sensors view a selection of several ships shows its fleet's reach (drawn with the fleet's mark), not one ship's.
    if (detailed && inspected?.alive && !inspected.escaped && inspected.weapons.length && !(sensors && view.selectedIds.size > 1)) {
      this.rangeRing(view, inspected, shipEngagementRange(inspected), 'rgba(79,163,255,0.35)', true);
      this.rangeRing(view, inspected, engagementBand(inspected).preferred, 'rgba(255,138,31,0.40)', false);
    }

    for (const id of view.selectedIds) {
      if (this.drawCounts.targetLines >= 8) break;
      const s = sim.getShip(id);
      if (!s?.alive || s.escaped) continue;
      const t = s.targetId ? sim.getShip(s.targetId) : undefined;
      if (!t?.alive || t.escaped) continue;
      const a = projectShip(s), b = projectShip(t);
      if (!a || !b) continue;
      ctx.strokeStyle = 'rgba(255,138,31,0.55)';
      ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      this.drawCounts.targetLines++;
    }
    ctx.setLineDash([]);
    if (plot) this.drawContacts(view, w, h, plot);

    const candidates: LabelCandidate[] = [];
    const fleetDetails = new Map<string, { label: string; colour: string; side?: string; strength?: number }>();
    if (aggregate) for (const summary of fleets) {
      const fleet = sim.fleets.get(summary.fleetId);
      if (!fleet) continue;
      this.drawStats.fleetProjections++; this.drawStats.projections++;
      const point = view.project(summary.position, w, h);
      if (!point || point.x < -80 || point.y < -80 || point.x > w + 80 || point.y > h + 80) continue;
      const colour = FACTIONS[fleet.spec.faction].colour;
      const fullName = fleet.spec.name || FACTIONS[fleet.spec.faction].shortName;
      const name = fullName.length > 34 ? `${fullName.slice(0, 31)}…` : fullName;
      const friendly = fleet.spec.side === sim.config.perspectiveSide;
      const strength = sensors ? plot?.strength.get(summary.fleetId) : undefined;
      // In the sensors view the label also says what is left of the fleet.
      const label = `${name.toUpperCase()} · ${summary.count} SHIPS${strength === undefined ? '' : ` · ${Math.round(strength * 100)}%`}`;
      const id = `fleet:${summary.fleetId}`;
      let below = 14, height = 19, across = point.x;
      if (plot) {
        const scale = plotScale(h), box = this.fleetBoxes.get(summary.fleetId);
        if (sensors) {
          ctx.font = `${Math.round(10 * scale)}px ${PLOT_FONT}`; height = Math.round(21 * scale);
          // Under the fleet's own marks, so that its name does not cover its ships; but not far from its middle.
          below = Math.min(box ? box.bottom - point.y + 10 * scale : 15 * scale, h * 0.16);
          if (box) across = Math.min(Math.max(point.x, box.left), box.right);
        }
        this.drawFleetMark(view, w, h, plot, summary, point, friendly);
      }
      const width = Math.min(w - 8, ctx.measureText(label).width + 12);
      // The frame about a fleet's middle gives way to the plot's own mark for it.
      if (blend < 1) {
        ctx.strokeStyle = colour; ctx.globalAlpha = 0.9 * fleetFade * (1 - blend); ctx.lineWidth = 1.5;
        ctx.strokeRect(point.x - 8, point.y - 6, 16, 12); ctx.globalAlpha = 1;
      }
      ctx.font = '10px Consolas, "Roboto Mono", monospace';
      candidates.push({ id, x: across - width / 2, y: point.y + below, width, height,
        priority: friendly ? 50_000 : 40_000 });
      fleetDetails.set(id, { label, colour, side: sensors ? (friendly ? SIDE_COLOURS.friendly : SIDE_COLOURS.hostile) : undefined, strength });
    }

    // Fleet mode inspects only the primary/hovered hull and its target. A mass
    // selection no longer creates a projection/marker for every selected ship.
    const detailShips = new Map<string, ShipState>();
    if (aggregate) for (const id of [primary?.id, this.hoverId, primary?.targetId]) {
      const ship = id ? sim.getShip(id) : undefined;
      if (ship?.alive && !ship.escaped) detailShips.set(ship.id, ship);
    }
    const ships: { s: ShipState; x: number; y: number; depth: number }[] = [];
    for (const s of aggregate ? detailShips.values() : sim.ships) {
      if (!s.alive || s.escaped) continue;
      const p = projectShip(s);
      if (!p || p.x < -40 || p.y < -40 || p.x > w + 40 || p.y > h + 40) continue;
      ships.push({ s, x: p.x, y: p.y, depth: p.depth });
    }
    ships.sort((a, b) => b.depth - a.depth);
    const details = new Map<string, { ship: ShipState; label: string; highlighted: boolean }>();
    for (const { s, x, y, depth } of ships) {
      const friendly = s.side === sim.config.perspectiveSide;
      const colour = FACTIONS[s.faction].colour;
      const selected = view.selectedIds.has(s.id), hovered = this.hoverId === s.id;
      const far = depth > 6000;
      if (s.role === 'fighter' && (far || !command)) {
        if (command || depth < 3000) {
          ctx.fillStyle = colour; ctx.globalAlpha = 0.5;
          ctx.fillRect(x - 1, y - 1, 2, 2); ctx.globalAlpha = 1;
        }
        continue;
      }
      const capital = ['reaper_capital', 'dreadnought', 'carrier'].includes(s.role);
      const size = capital ? 9 : s.role === 'cruiser' || s.role === 'reaper_destroyer' ? 7 : 5;
      ctx.strokeStyle = colour; ctx.lineWidth = selected || hovered ? 2 : 1;
      ctx.globalAlpha = (selected || hovered ? 1 : 0.75) * markerFade;
      ctx.beginPath();
      if (friendly) {
        ctx.moveTo(x, y - size); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.lineTo(x - size, y);
      } else { ctx.moveTo(x, y - size); ctx.lineTo(x + size, y + size); ctx.lineTo(x - size, y + size); }
      ctx.closePath(); ctx.stroke();
      if (selected && (view.selectedIds.size <= 12 || s.id === primary?.id || hovered)) {
        ctx.strokeStyle = '#ff8a1f';
        ctx.strokeRect(x - size - 6, y - size - 6, size * 2 + 12, size * 2 + 12);
      }
      const showDetail = command || selected || hovered || (!far && size >= 7) || depth < 2500;
      if (showDetail) {
        const important = selected || hovered || s.id === primary?.targetId;
        const label = important || size >= 9 || (size >= 7 && depth < 1200) ? s.name.toUpperCase() : '';
        const width = Math.max(40, label ? ctx.measureText(label).width + 4 : 40);
        const priority = (s.id === primary?.id ? 1_000_000 : selected ? 100_000 : hovered ? 90_000 : s.id === primary?.targetId ? 80_000 : 0) + (capital ? 1000 : size === 7 ? 100 : 10) + Math.max(0, 3000 - depth) / 100;
        candidates.push({ id: s.id, x: x - width / 2, y: y + size + 4, width, height: label ? 24 : 9, priority });
        details.set(s.id, { ship: s, label, highlighted: important });
      }
      ctx.globalAlpha = 1;
    }
    for (const placement of layoutLabels(candidates, w, h, command ? 90 : 60)) {
      const fleet = fleetDetails.get(placement.id);
      if (fleet) {
        if (fleetFade <= 0.01) continue;
        if (sensors) {
          const mark = this.fleetMarks.find((m) => placement.id === `fleet:${m.fleetId}`);
          if (mark) mark.label = { x: placement.x, y: placement.y, width: placement.width, height: placement.height };
        }
        ctx.globalAlpha = fleetFade;
        ctx.fillStyle = fleet.side ? 'rgba(6,9,15,0.66)' : 'rgba(6,9,15,0.82)';
        ctx.fillRect(placement.x, placement.y, placement.width, placement.height);
        const bar = fleet.side ? Math.max(2, Math.round(2 * plotScale(h))) : 0;
        if (fleet.side) {
          // The fleet's side down the label's edge, and what is left of it along the foot.
          ctx.font = `${Math.round(10 * plotScale(h))}px ${PLOT_FONT}`;
          ctx.fillStyle = fleet.side;
          ctx.fillRect(placement.x, placement.y, 2, placement.height);
          ctx.globalAlpha = fleetFade * 0.28; ctx.fillRect(placement.x + 2, placement.y + placement.height - bar, placement.width - 2, bar);
          ctx.globalAlpha = fleetFade; ctx.fillRect(placement.x + 2, placement.y + placement.height - bar, (placement.width - 2) * (fleet.strength ?? 0), bar);
        }
        ctx.fillStyle = fleet.colour; ctx.textAlign = 'center';
        ctx.fillText(fleet.label, placement.x + placement.width / 2, placement.y + (placement.height - bar) / 2, placement.width - 8);
        ctx.font = '10px Consolas, "Roboto Mono", monospace';
        ctx.globalAlpha = 1;
        this.drawCounts.labels++; this.drawStats.fleetLabels++;
        continue;
      }
      const detail = details.get(placement.id)!;
      const s = detail.ship;
      const centre = placement.x + placement.width / 2;
      const by = placement.y + 1;
      const bx = centre - 18;
      ctx.globalAlpha = markerFade;
      if (detail.highlighted) {
        ctx.fillStyle = 'rgba(6,9,15,0.8)';
        ctx.fillRect(placement.x, placement.y, placement.width, placement.height);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(bx, by, 36, 5);
      ctx.fillStyle = '#4fa3ff'; ctx.fillRect(bx, by, 36 * Math.max(0, s.barriers) / Math.max(1, s.maxBarriers), 2);
      ctx.fillStyle = s.hull / s.maxHull < 0.3 ? '#ff3b2f' : '#ff8a1f';
      ctx.fillRect(bx, by + 3, 36 * Math.max(0, s.hull) / Math.max(1, s.maxHull), 2);
      if (detail.label) {
        ctx.fillStyle = FACTIONS[s.faction].colour; ctx.textAlign = 'center';
        ctx.fillText(detail.label, centre, by + 14);
      }
      this.drawCounts.labels++;
      this.drawStats.shipLabels++;
    }
    ctx.globalAlpha = 1;
    if (command) {
      ctx.strokeStyle = 'rgba(79,163,255,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 0; gx < w; gx += 60) { ctx.moveTo(gx, 0); ctx.lineTo(gx, h); }
      for (let gy = 0; gy < h; gy += 60) { ctx.moveTo(0, gy); ctx.lineTo(w, gy); }
      ctx.stroke();
    }
    this.drawOrders(view, w, h);
    if (plot?.move && sensors) this.drawMove(view, w, h, plot, plot.move);
    ctx.strokeStyle = 'rgba(79,163,255,0.35)'; ctx.lineWidth = 1;
    const m = 8, L = 26;
    ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) {
      ctx.moveTo(cx, cy + sy * L); ctx.lineTo(cx, cy); ctx.lineTo(cx + sx * L, cy);
    }
    ctx.stroke();
  }

  // ------------------------------------------------------------------ the sensors plot

  /** The fleet whose mark was drawn within `reach` pixels of a point of the screen, if any (the nearest), or whose name is under the point. */
  fleetMarkAt(x: number, y: number, reach = 14): string | undefined {
    let best: string | undefined, bestD = reach;
    for (const mark of this.fleetMarks) {
      const d = Math.hypot(mark.x - x, mark.y - y);
      if (d <= bestD) { bestD = d; best = mark.fleetId; }
    }
    if (best) return best;
    // Not on a mark: on a fleet's name, then.
    for (const { fleetId, label } of this.fleetMarks) {
      if (label && x >= label.x && x <= label.x + label.width && y >= label.y && y <= label.y + label.height) return fleetId;
    }
    return best;
  }

  /** Put a point of the simulation's space through the camera. */
  private place(view: BattleView, x: number, y: number, z: number, out: { x: number; y: number; depth: number }): boolean {
    const cam = view.rig.camera;
    this.plotStats.projections++;
    return projectInto(cam.matrixWorldInverse.elements, cam.projectionMatrix.elements, x * UNITS, y * UNITS, z * UNITS, this.width, this.height, out);
  }

  /** Add a level circle to the current path. Points behind the camera break the line. Returns false if any were. */
  private traceRing(view: BattleView, cx: number, y: number, cz: number, radius: number): boolean {
    const ctx = this.ctx, at = this.at;
    let joined = false, whole = true;
    for (let i = 0; i <= RING_POINTS; i++) {
      if (!this.place(view, cx + RING_SIN[i] * radius, y, cz + RING_COS[i] * radius, at)) { joined = false; whole = false; continue; }
      if (joined) ctx.lineTo(at.x, at.y); else ctx.moveTo(at.x, at.y);
      joined = true;
    }
    return whole;
  }

  /**
   * The reference plane: the picture darkened so that the plot reads over it, then a disc on the plane's level
   * about its datum with range rings, cross lines and bearing ticks. The rings are spaced by what the picture
   * spans (1, 2 or 5 times a power of ten kilometres), so they hold at any zoom; the disc reaches past the
   * furthest ship and out under the middle of the picture, so it grows as the view pulls back or moves off.
   */
  private drawPlane(view: BattleView, w: number, h: number, plot: PlotFrame): void {
    const ctx = this.ctx, b = plot.blend, scale = plotScale(h), rig = view.rig, cam = rig.camera, d = plot.datum;
    ctx.save();
    ctx.fillStyle = `rgba(3,6,11,${(0.68 * b).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    // How many pixels a simulation unit spans at the camera's focus: the scale of the middle of the picture.
    const pixelsPerUnit = (h / (2 * Math.tan((cam.fov * Math.PI) / 360))) * UNITS / Math.max(1e-6, cam.position.distanceTo(rig.focus));
    const ladder = ringLadder(pixelsPerUnit * BATTLESPACE_SCALE, 64 * scale);
    const major = ladder.major * BATTLESPACE_SCALE, minor = ladder.minor * BATTLESPACE_SCALE;
    const off = Math.hypot(rig.focus.x / UNITS - d.x, rig.focus.z / UNITS - d.z);
    const radius = Math.max(plot.spread * 1.15, off + (Math.min(w, h) * 0.3) / pixelsPerUnit, major);
    this.plotStats.ringStepKm = ladder.major;
    ctx.lineWidth = 1;
    // The disc itself, faintly, and its rim.
    ctx.beginPath();
    const whole = this.traceRing(view, d.x, d.y, d.z, radius);
    if (whole) { ctx.fillStyle = `rgba(70,120,180,${(0.075 * b).toFixed(3)})`; ctx.fill(); }
    ctx.strokeStyle = `rgba(120,170,220,${(0.55 * b).toFixed(3)})`; ctx.lineWidth = 1.2 * scale; ctx.stroke();
    ctx.lineWidth = 1;
    // Rings. Too many to read (a camera close in over a wide field) and the finer ones are left out.
    const count = Math.floor(radius / major + 1e-9);
    if (count <= 60) {
      ctx.beginPath();
      for (let k = 1; k <= count; k++) { this.traceRing(view, d.x, d.y, d.z, k * major); this.plotStats.rings++; }
      ctx.strokeStyle = `rgba(120,170,220,${(0.3 * b).toFixed(3)})`; ctx.stroke();
      const finer = Math.floor(radius / minor + 1e-9);
      if (ladder.minorAlpha > 0.02 && finer <= 60) {
        ctx.beginPath();
        for (let k = 1; k <= finer; k++) {
          const r = k * minor, onMajor = Math.abs(r / major - Math.round(r / major)) < 1e-6;
          if (!onMajor) { this.traceRing(view, d.x, d.y, d.z, r); this.plotStats.rings++; }
        }
        ctx.strokeStyle = `rgba(120,170,220,${(0.16 * b * ladder.minorAlpha).toFixed(3)})`; ctx.stroke();
      }
    }
    // Cross lines through the datum, and ticks round the rim: every ten degrees, longer and numbered every thirty.
    const at = this.at, to = this.foot;
    ctx.beginPath();
    for (const [sx, sz] of [[1, 0], [0, 1]]) {
      if (this.place(view, d.x - sx * radius, d.y, d.z - sz * radius, at) && this.place(view, d.x + sx * radius, d.y, d.z + sz * radius, to)) { ctx.moveTo(at.x, at.y); ctx.lineTo(to.x, to.y); }
    }
    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg * Math.PI) / 180, sx = Math.sin(a), sz = Math.cos(a), inner = radius * (deg % 30 === 0 ? 0.955 : 0.98);
      if (this.place(view, d.x + sx * inner, d.y, d.z + sz * inner, at) && this.place(view, d.x + sx * radius, d.y, d.z + sz * radius, to)) { ctx.moveTo(at.x, at.y); ctx.lineTo(to.x, to.y); }
    }
    ctx.strokeStyle = `rgba(120,170,220,${(0.34 * b).toFixed(3)})`; ctx.stroke();
    ctx.font = `${Math.round(9 * scale)}px ${PLOT_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(150,190,230,${(0.7 * b).toFixed(3)})`;
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg * Math.PI) / 180;
      if (this.place(view, d.x + Math.sin(a) * radius * 1.045, d.y, d.z + Math.cos(a) * radius * 1.045, at)) ctx.fillText(formatBearing(deg), at.x, at.y);
    }
    // Each firm ring is labelled once, where it is in the picture: toward the camera's right, or nearest it, or opposite.
    if (count <= 60) {
      const every = count > 12 ? Math.ceil(count / 8) : 1;
      for (let k = every; k <= count; k += every) {
        for (const turn of [Math.PI / 2, 0, -Math.PI / 2, Math.PI]) {
          const a = rig.yaw + turn;
          if (!this.place(view, d.x + Math.sin(a) * k * major, d.y, d.z + Math.cos(a) * k * major, at)) continue;
          if (at.x < 46 || at.x > w - 46 || at.y < 16 || at.y > h - 16) continue;
          const text = formatRange(k * ladder.major).toUpperCase(), tw = ctx.measureText(text).width + 6;
          ctx.fillStyle = `rgba(3,6,11,${(0.68 * b).toFixed(3)})`; ctx.fillRect(at.x - tw / 2, at.y - 6 * scale, tw, 12 * scale);
          ctx.fillStyle = `rgba(150,190,230,${(0.8 * b).toFixed(3)})`; ctx.fillText(text, at.x, at.y);
          break;
        }
      }
    }
    // Landmarks. One inside the disc is marked where it is, with a stalk to the plane; one beyond it (a planet
    // far below) is marked on the rim, on its bearing, and said to lie above or below the plane.
    ctx.strokeStyle = `rgba(215,225,240,${(0.8 * b).toFixed(3)})`; ctx.fillStyle = `rgba(215,225,240,${(0.9 * b).toFixed(3)})`;
    ctx.font = `${Math.round(10 * scale)}px ${PLOT_FONT}`;
    for (const mark of plot.landmarks) {
      const dx = mark.pos.x - d.x, dz = mark.pos.z - d.z, run = Math.hypot(dx, dz), inside = run <= radius;
      const ux = run > 1e-9 ? dx / run : 0, uz = run > 1e-9 ? dz / run : 1, r = 5 * scale;
      if (!this.place(view, inside ? mark.pos.x : d.x + ux * radius, inside ? mark.pos.y : d.y, inside ? mark.pos.z : d.z + uz * radius, at)) continue;
      ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
      ctx.moveTo(at.x - r * 1.6, at.y); ctx.lineTo(at.x + r * 1.6, at.y); ctx.moveTo(at.x, at.y - r * 1.6); ctx.lineTo(at.x, at.y + r * 1.6);
      if (inside && this.place(view, mark.pos.x, d.y, mark.pos.z, to)) { ctx.moveTo(at.x, at.y); ctx.lineTo(to.x, to.y); }
      ctx.lineWidth = 1.2; ctx.stroke();
      ctx.textAlign = at.x > w * 0.6 ? 'right' : at.x < w * 0.4 ? 'left' : 'center';
      const text = mark.radius > 0 ? mark.name : `${mark.name} · ${formatRange(run / BATTLESPACE_SCALE).toUpperCase()} · BRG ${formatBearing(bearingOf(dx, dz))}`;
      ctx.fillText(text, at.x + (ctx.textAlign === 'right' ? -r * 2.2 : ctx.textAlign === 'left' ? r * 2.2 : 0), at.y + (ctx.textAlign === 'center' ? -r * 2.6 : 0));
    }
    // A world is said, in the picture's lower corner where nothing covers it, to lie above or below the plane and on what bearing.
    ctx.textAlign = 'left';
    let line = 0;
    for (const mark of plot.landmarks) {
      if (!(mark.radius > 0)) continue;
      const where = mark.pos.y + mark.radius < d.y ? 'BELOW THE PLANE' : mark.pos.y - mark.radius > d.y ? 'ABOVE THE PLANE' : 'ACROSS THE PLANE';
      const x = 22 * scale, y = h - (22 + 16 * line++) * scale, r = 4 * scale;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.moveTo(x - r * 1.6, y); ctx.lineTo(x + r * 1.6, y); ctx.moveTo(x, y - r * 1.6); ctx.lineTo(x, y + r * 1.6); ctx.stroke();
      ctx.fillText(`${mark.name} · ${where} · BRG ${formatBearing(bearingOf(mark.pos.x - d.x, mark.pos.z - d.z))}`, x + r * 2.6, y);
    }
    ctx.restore();
  }

  /**
   * A mark for every ship, in one pass over them. Marks of one side and kind go into one path and are filled
   * together, so two thousand ships are twelve fills; fighters are specks, and a fleet's fighters are counted at
   * their middle as a wing. Capital ships (and cruisers, in a battle of few enough ships) stand on a stalk to the
   * plane: unbroken above it, dashed below.
   */
  private drawContacts(view: BattleView, w: number, h: number, plot: PlotFrame): void {
    const ctx = this.ctx, sim = view.sim, b = plot.blend, scale = plotScale(h), at = this.at, foot = this.foot, level = plot.datum.y;
    const kinds = CONTACT_KINDS.length, own = sim.config.perspectiveSide;
    for (const run of this.markRuns) run.length = 0;
    for (const run of this.stalkRuns) run.length = 0;
    this.ringRun.length = 0;
    this.fleetBoxes.clear();
    const cruisersStalked = this.drawStats.liveShips <= 400;
    const wings = new Map<string, { x: number; y: number; z: number; n: number; friendly: boolean }>();
    for (const ship of sim.ships) {
      if (!ship.alive || ship.escaped) continue;
      const kind = contactKind(ship), friendly = ship.side === own;
      if (kind === 'fighter') {
        if (ship.rearming) continue; // aboard its carrier
        let wing = wings.get(ship.fleetId);
        if (!wing) { wing = { x: 0, y: 0, z: 0, n: 0, friendly }; wings.set(ship.fleetId, wing); }
        wing.x += ship.pos.x; wing.y += ship.pos.y; wing.z += ship.pos.z; wing.n++;
      }
      if (!this.place(view, ship.pos.x, ship.pos.y, ship.pos.z, at) || at.x < -12 || at.y < -12 || at.x > w + 12 || at.y > h + 12) continue;
      const k = CONTACT_KINDS.indexOf(kind);
      this.markRuns[(friendly ? 0 : kinds) + k].push(at.x, at.y);
      if (kind !== 'fighter') {
        const box = this.fleetBoxes.get(ship.fleetId);
        if (!box) this.fleetBoxes.set(ship.fleetId, { left: at.x, right: at.x, bottom: at.y });
        else { if (at.x < box.left) box.left = at.x; if (at.x > box.right) box.right = at.x; if (at.y > box.bottom) box.bottom = at.y; }
      }
      if (kind !== 'fighter' && view.selectedIds.has(ship.id)) this.ringRun.push(at.x, at.y, CONTACT_MARKS[kind].size * scale + 2.5);
      if (STALKED[kind] && (kind !== 'cruiser' || cruisersStalked) && Math.abs(ship.pos.y - level) > 1e-6) {
        const x = at.x, y = at.y;
        if (this.place(view, ship.pos.x, level, ship.pos.z, foot) && Math.abs(foot.y - y) + Math.abs(foot.x - x) >= 4)
          this.stalkRuns[(friendly ? 0 : 2) + (ship.pos.y >= level ? 0 : 1)].push(x, y, foot.x, foot.y);
      }
    }
    ctx.save();
    // Stalks first, under the marks: a line to the plane and a short foot across it.
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const run = this.stalkRuns[i];
      if (!run.length) continue;
      ctx.beginPath();
      for (let j = 0; j < run.length; j += 4) {
        ctx.moveTo(run[j], run[j + 1]); ctx.lineTo(run[j + 2], run[j + 3]);
        ctx.moveTo(run[j + 2] - 3 * scale, run[j + 3]); ctx.lineTo(run[j + 2] + 3 * scale, run[j + 3]);
      }
      ctx.strokeStyle = i < 2 ? SIDE_COLOURS.friendly : SIDE_COLOURS.hostile;
      ctx.globalAlpha = 0.5 * b; ctx.setLineDash(i % 2 ? [3, 3] : []); ctx.stroke();
      this.plotStats.stalks += run.length / 4;
    }
    ctx.setLineDash([]);
    // Marks, the small kinds first so that a capital ship is never hidden under its escorts.
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(3,6,11,0.85)'; ctx.lineJoin = 'round';
    for (let k = 0; k < kinds; k++) for (const side of [kinds, 0]) {
      const run = this.markRuns[side + k];
      if (!run.length) continue;
      const kind = CONTACT_KINDS[k], r = CONTACT_MARKS[kind].size * scale;
      ctx.beginPath();
      for (let j = 0; j < run.length; j += 2) traceMark(ctx, kind, run[j], run[j + 1], r);
      ctx.globalAlpha = (kind === 'fighter' ? 0.75 : 1) * b;
      // A dark edge keeps marks that overlap apart. A speck has none, and neither has a kind with hundreds of
      // marks in the picture: edging those costs more than everything else in the plot, to outline a crowd.
      if (kind !== 'fighter' && run.length <= EDGED_MARKS * 2) ctx.stroke();
      ctx.fillStyle = side === 0 ? SIDE_COLOURS.friendly : SIDE_COLOURS.hostile;
      ctx.fill();
      this.plotStats.marks += run.length / 2;
    }
    // A ring about each selected ship; with a whole fleet selected, a white pip in each mark instead (a
    // thousand rings are a thousand circles to draw, and hide the marks they ring).
    if (this.ringRun.length) {
      const run = this.ringRun, pips = run.length > RINGED_SHIPS * 3, pip = 1.2 * scale;
      ctx.beginPath();
      for (let j = 0; j < run.length; j += 3) {
        if (pips) ctx.rect(run[j] - pip, run[j + 1] - pip, pip * 2, pip * 2);
        else { ctx.moveTo(run[j] + run[j + 2], run[j + 1]); ctx.arc(run[j], run[j + 1], run[j + 2], 0, Math.PI * 2); }
      }
      ctx.globalAlpha = 0.9 * b; ctx.strokeStyle = ctx.fillStyle = '#ffffff'; ctx.lineWidth = 1;
      if (pips) ctx.fill(); else ctx.stroke();
    }
    // Wings: a fleet's fighters in flight, counted at their middle.
    ctx.font = `${Math.round(9 * scale)}px ${PLOT_FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1.2;
    for (const wing of wings.values()) {
      if (wing.n < 4 || !this.place(view, wing.x / wing.n, wing.y / wing.n, wing.z / wing.n, at)) continue;
      const r = 5 * scale;
      ctx.globalAlpha = 0.85 * b; ctx.strokeStyle = ctx.fillStyle = wing.friendly ? SIDE_COLOURS.friendly : SIDE_COLOURS.hostile;
      ctx.beginPath();
      ctx.moveTo(at.x - r, at.y + r * 0.2); ctx.lineTo(at.x, at.y - r * 0.6); ctx.lineTo(at.x + r, at.y + r * 0.2);
      ctx.moveTo(at.x - r, at.y + r * 0.9); ctx.lineTo(at.x, at.y + r * 0.1); ctx.lineTo(at.x + r, at.y + r * 0.9);
      ctx.stroke();
      ctx.fillText(`×${wing.n}`, at.x + r + 3, at.y);
      this.plotStats.wings++;
    }
    ctx.restore();
  }

  /**
   * A fleet's own mark at its middle (a diamond for ours, a triangle for theirs, as the ships' markers are), on a
   * stalk to the plane with a ring where it meets it; and, for a fleet with ships selected, their longest reach
   * as a faint ring on the fleet's level.
   */
  private drawFleetMark(view: BattleView, w: number, h: number, plot: PlotFrame, summary: FleetLabelSummary, point: { x: number; y: number }, friendly: boolean): void {
    const ctx = this.ctx, b = plot.blend, scale = plotScale(h), r = 9 * scale, foot = this.foot, p = summary.position;
    const colour = friendly ? SIDE_COLOURS.friendly : SIDE_COLOURS.hostile;
    this.fleetMarks.push({ fleetId: summary.fleetId, x: point.x, y: point.y });
    ctx.save();
    ctx.strokeStyle = colour; ctx.fillStyle = colour;
    if (Math.abs(p.y - plot.datum.y) > 1e-6 && this.place(view, p.x, plot.datum.y, p.z, foot) && Math.abs(foot.y - point.y) + Math.abs(foot.x - point.x) >= 4) {
      ctx.globalAlpha = 0.75 * b; ctx.lineWidth = 1.4; ctx.setLineDash(p.y >= plot.datum.y ? [] : [4, 3]);
      ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineTo(foot.x, foot.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.ellipse(foot.x, foot.y, 6 * scale, 2.6 * scale, 0, 0, Math.PI * 2); ctx.stroke();
      this.plotStats.stalks++;
    }
    // A fleet with ships selected has its mark drawn heavier, with a dot at its middle.
    const picked = plot.reach.has(summary.fleetId);
    ctx.globalAlpha = b; ctx.lineWidth = picked ? 2.6 : 1.6;
    if (picked) { ctx.beginPath(); ctx.arc(point.x, point.y, 2.2 * scale, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath();
    if (friendly) { ctx.moveTo(point.x, point.y - r); ctx.lineTo(point.x + r, point.y); ctx.lineTo(point.x, point.y + r); ctx.lineTo(point.x - r, point.y); }
    else { ctx.moveTo(point.x, point.y - r); ctx.lineTo(point.x + r, point.y + r * 0.85); ctx.lineTo(point.x - r, point.y + r * 0.85); }
    ctx.closePath();
    ctx.stroke();
    const reach = plot.reach.get(summary.fleetId);
    if (reach && reach > 0) {
      ctx.beginPath(); this.traceRing(view, p.x, p.y, p.z, reach);
      ctx.globalAlpha = 0.5 * b; ctx.lineWidth = 1; ctx.setLineDash([6, 6]); ctx.stroke(); ctx.setLineDash([]);
      this.plotStats.rings++;
      // Said once, where the ring is in the picture: toward the camera's right, or nearest it, or opposite.
      for (const turn of [Math.PI / 2, 0, -Math.PI / 2, Math.PI]) {
        const a = view.rig.yaw + turn;
        if (!this.place(view, p.x + Math.sin(a) * reach, p.y, p.z + Math.cos(a) * reach, foot) || foot.x < 60 || foot.x > w - 60 || foot.y < 24 || foot.y > h - 16) continue;
        ctx.font = `${Math.round(9 * scale)}px ${PLOT_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha = 0.85 * b;
        ctx.fillText(`REACH ${formatRange(reach / BATTLESPACE_SCALE).toUpperCase()}`, foot.x, foot.y - 8 * scale);
        break;
      }
    }
    ctx.restore();
  }

  /**
   * A move order being laid: a disc on the ships' level about their middle out to where they are being sent, the
   * line there, and the destination. Raised or lowered off the disc, the destination stands on a stalk from the
   * place on the disc under it.
   */
  private drawMove(view: BattleView, w: number, h: number, plot: PlotFrame, move: MoveDisc): void {
    const ctx = this.ctx, scale = plotScale(h), c = move.centre, f = move.foot, to = moveDestination(move), colour = ORDER_COLOURS.move;
    const from = { x: 0, y: 0, depth: 0 }, foot = { x: 0, y: 0, depth: 0 }, top = { x: 0, y: 0, depth: 0 };
    if (!this.place(view, c.x, c.y, c.z, from) || !this.place(view, f.x, f.y, f.z, foot) || !this.place(view, to.x, to.y, to.z, top)) return;
    ctx.save();
    ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.2;
    ctx.beginPath();
    const whole = this.traceRing(view, c.x, c.y, c.z, Math.hypot(f.x - c.x, f.z - c.z));
    if (whole) { ctx.globalAlpha = 0.07; ctx.fill(); }
    ctx.globalAlpha = 0.6; ctx.stroke();
    ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(foot.x, foot.y); ctx.stroke(); ctx.setLineDash([]);
    const lifted = Math.hypot(top.x - foot.x, top.y - foot.y) >= 2;
    if (lifted) {
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(foot.x, foot.y, 7 * scale, 3 * scale, 0, 0, Math.PI * 2); ctx.stroke();
    }
    const r = 6 * scale;
    ctx.globalAlpha = 0.95;
    ctx.beginPath(); ctx.moveTo(top.x, top.y - r); ctx.lineTo(top.x + r, top.y); ctx.lineTo(top.x, top.y + r); ctx.lineTo(top.x - r, top.y); ctx.closePath(); ctx.fill();
    ctx.font = `${Math.round(10 * scale)}px ${PLOT_FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = top.x > w - 240 * scale ? 'right' : 'left';
    const text = moveReadout(move, 1 / BATTLESPACE_SCALE).toUpperCase(), tw = ctx.measureText(text).width + 10, tx = top.x + (ctx.textAlign === 'right' ? -r - 6 : r + 6);
    ctx.fillStyle = 'rgba(6,9,15,0.8)'; ctx.fillRect(ctx.textAlign === 'right' ? tx - tw + 5 : tx - 5, top.y - 8 * scale, tw, 16 * scale);
    ctx.fillStyle = colour; ctx.fillText(text, tx, top.y);
    ctx.restore();
  }

  /** The player's own orders to ships, set by the battle screen. */
  orders: OrderMark[] = [];

  /**
   * Mark the player's own orders: a dashed line from the ship to the place it was sent with a diamond at the
   * place; a square about a ship told to hold; a long rail's line run on through its point to the end of the
   * gun's reach; a ring about the ship whose helm the player has.
   */
  private drawOrders(view: BattleView, w: number, h: number): void {
    if (!this.orders.length) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = 1.5;
    for (const order of this.orders) {
      const ship = view.sim.getShip(order.shipId);
      if (!ship || !ship.alive || ship.escaped) continue;
      const from = view.project(view.drawn(ship), w, h);
      if (!from) continue;
      const colour = ORDER_COLOURS[order.kind];
      ctx.strokeStyle = colour; ctx.fillStyle = colour;
      if (order.kind === 'helm') {
        ctx.globalAlpha = 0.9; ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(from.x, from.y, 16, 0, Math.PI * 2); ctx.stroke();
        ctx.font = 'bold 10px Consolas, "Roboto Mono", monospace'; ctx.textAlign = 'center';
        ctx.fillText('HELM', from.x, from.y - 22);
        continue;
      }
      if (order.kind === 'hold') {
        ctx.globalAlpha = 0.85; ctx.setLineDash([]);
        ctx.strokeRect(from.x - 11, from.y - 11, 22, 22);
        continue;
      }
      if (!order.to) continue;
      let end = order.to;
      if (order.kind === 'line') {
        // Run the line on through its point to the end of the gun's reach.
        const reach = Math.max(0, ...ship.weapons.filter((x) => x.def.pierce).map((x) => x.def.range));
        const dx = end.x - ship.pos.x, dy = end.y - ship.pos.y, dz = end.z - ship.pos.z, len = Math.hypot(dx, dy, dz);
        if (len > 1e-9 && reach > len) end = { x: ship.pos.x + (dx / len) * reach, y: ship.pos.y + (dy / len) * reach, z: ship.pos.z + (dz / len) * reach };
      }
      const to = view.project(end, w, h);
      if (!to) continue;
      ctx.globalAlpha = order.kind === 'line' ? 0.8 : 0.6;
      ctx.setLineDash(order.kind === 'line' ? [10, 5] : [4, 6]);
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
      ctx.setLineDash([]);
      const at = order.kind === 'line' ? view.project(order.to, w, h) : to;
      if (!at) continue;
      ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.moveTo(at.x, at.y - 7); ctx.lineTo(at.x + 7, at.y); ctx.lineTo(at.x, at.y + 7); ctx.lineTo(at.x - 7, at.y); ctx.closePath();
      if (order.kind === 'line') ctx.stroke(); else ctx.fill();
    }
    ctx.restore();
  }
}
