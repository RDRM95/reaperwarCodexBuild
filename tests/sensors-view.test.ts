import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig, glideEase } from '@/rendering/cameras';
import type { BattleView } from '@/rendering/battleView';
import { buildCustomBattle } from '@/scenarios';
import { BattleSimulation } from '@/simulation/battle';
import { BATTLESPACE_SCALE } from '@/simulation/constants';
import { TacticalOverlay, type PlotFrame } from '@/ui/overlay';
import { CONTACT_KINDS, CONTACT_MARKS, SENSORS_ON, SIDE_COLOURS, bearingOf, contactKind, finerStep, fleetStrengths, formatBearing, formatRange, frameContacts,
  keyedStages, landmarkNames, liftFromDrag, moveDestination, moveReadout, niceStep, orbitAxes, plotBlend, plotScale, projectInto, ringLadder, summariseField,
  traceMark, zoomAbout, zoomStages, type PathSink, type SafeArea } from '@/ui/sensors';

/**
 * The sensors view. Owner, 18 Dec 2026: "i am wondering which solar system (for system wide battle with correct
 * scale but easy navigation and zoom out, stellaris style? or homeworld 2? i lean homeworld 2". This is the first
 * half of that: the zoom out and the navigation, on the battles the game has today, written so that nothing in it
 * depends on how big a battle is.
 */

// ------------------------------------------------------------------ helpers

const FOV = (50 * Math.PI) / 180;

/** A battle with every kind of mark in it: capital ships, cruisers, frigates, carriers and their fighters, emplacements. */
function battle(scale = 1): BattleSimulation {
  return new BattleSimulation(buildCustomBattle({ seed: 7, rulesId: 'prime_apex', environment: 'deep_space', startingDistanceKm: 60, maxDuration: 600,
    sideA: { faction: 'alliance', name: 'Alliance line', formation: 'line_abreast',
      counts: { alliance_dreadnought: 2 * scale, alliance_cruiser: 6 * scale, alliance_frigate: 8 * scale, alliance_carrier: 1, alliance_defence_platform: 2 } },
    sideB: { faction: 'reaper', name: 'Reaper pressure', formation: 'strike_wedge', counts: { reaper_capital: 2 * scale, reaper_destroyer: 8 * scale } } }));
}

/** A camera placed as the rig places the orbit camera for a framing. */
function orbitCamera(focus: { x: number; y: number; z: number }, distance: number, yaw: number, pitch: number, aspect = 16 / 9): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, aspect, 0.1, 1e12);
  cam.position.set(focus.x + Math.sin(yaw) * Math.cos(pitch) * distance, focus.y + Math.sin(pitch) * distance, focus.z + Math.cos(yaw) * Math.cos(pitch) * distance);
  cam.lookAt(focus.x, focus.y, focus.z);
  cam.updateMatrixWorld(true);
  return cam;
}

interface Call { op: string; args: unknown[]; fillStyle: string; strokeStyle: string; alpha: number; dash: number[] }

/** A stand-in for the overlay's canvas that writes down what is drawn on it. */
function recorder(): { canvas: HTMLCanvasElement; calls: Call[] } {
  const calls: Call[] = [];
  let state: Record<string, unknown> = { fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', lineWidth: 1, textAlign: '', textBaseline: '', lineJoin: '' };
  let dash: number[] = [];
  const stack: { state: Record<string, unknown>; dash: number[] }[] = [];
  const ctx = new Proxy({}, {
    get(_, prop: string) {
      if (prop in state) return state[prop];
      if (prop === 'measureText') return (text: string) => ({ width: text.length * 6 });
      if (prop === 'save') return () => { stack.push({ state: { ...state }, dash: [...dash] }); };
      if (prop === 'restore') return () => { const s = stack.pop(); if (s) { state = s.state; dash = s.dash; } };
      if (prop === 'setLineDash') return (d: number[]) => { dash = [...d]; };
      return (...args: unknown[]) => { calls.push({ op: prop, args, fillStyle: String(state.fillStyle), strokeStyle: String(state.strokeStyle), alpha: Number(state.globalAlpha), dash: [...dash] }); };
    },
    set(_, prop: string, value) { state[prop] = value; return true; },
  });
  return { canvas: { getContext: () => ctx, width: 0, height: 0 } as unknown as HTMLCanvasElement, calls };
}

const W = 1280, H = 720;

/** What the overlay needs of the battle view: the simulation, the camera rig, the selection, and its projection. */
function viewOf(sim: BattleSimulation, rig: CameraRig): BattleView {
  const tmp = new THREE.Vector3();
  return { sim, rig, selectedIds: new Set<string>(),
    drawn: (ship: { pos: { x: number; y: number; z: number } }) => ship.pos,
    project(pos: { x: number; y: number; z: number }, width: number, height: number) {
      const p = tmp.set(pos.x * 10, pos.y * 10, pos.z * 10), depth = p.distanceTo(rig.camera.position);
      p.project(rig.camera);
      return p.z > 1 ? undefined : { x: (p.x * 0.5 + 0.5) * width, y: (-p.y * 0.5 + 0.5) * height, depth };
    } } as unknown as BattleView;
}

/** The orbit camera looking down on a battle from the distance that holds it, settled. */
function rigOver(sim: BattleSimulation, pitch = 0.88, safe?: SafeArea): CameraRig {
  const rig = new CameraRig(W / H), field = summariseField(sim.ships);
  const frame = frameContacts(field.points.map((p) => ({ x: p.x * 10, y: p.y * 10, z: p.z * 10, r: p.r * 10 })), { yaw: rig.yaw, pitch, fovY: FOV, aspect: W / H, planeY: 0, safe });
  rig.focus.set(frame.focus.x, frame.focus.y, frame.focus.z); rig.distance = frame.distance; rig.pitch = pitch;
  for (let i = 0; i < 240; i++) rig.update(1 / 60, { fleetCentre: new THREE.Vector3() });
  rig.camera.updateMatrixWorld(true);
  return rig;
}

function plotFor(sim: BattleSimulation, blend = 1): PlotFrame {
  const field = summariseField(sim.ships), datum = { x: field.centre.x, y: 0, z: field.centre.z };
  let spread = 0;
  for (const p of field.points) spread = Math.max(spread, Math.hypot(p.x - datum.x, p.z - datum.z) + p.r);
  return { blend, datum, spread, strength: fleetStrengths(sim.ships), reach: new Map(), landmarks: [] };
}

function drawn(sim: BattleSimulation, rig: CameraRig, plot: PlotFrame | undefined, prepare?: (view: BattleView, overlay: TacticalOverlay) => void) {
  const { canvas, calls } = recorder(), overlay = new TacticalOverlay(canvas), view = viewOf(sim, rig);
  overlay.plot = plot;
  prepare?.(view, overlay);
  overlay.draw(view, W, H, 'tactical');
  return { overlay, view, calls, text: calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0])) };
}

// ------------------------------------------------------------------ marks

describe('the marks of the plot', () => {
  it('give every kind of ship its own mark: an emplacement by being unable to move, a Reaper destroyer with the cruisers', () => {
    const sim = battle();
    const kindOf = (classId: string) => contactKind(sim.ships.find((s) => s.classId === classId)!);
    expect(kindOf('alliance_dreadnought')).toBe('capital');
    expect(kindOf('reaper_capital')).toBe('capital');
    expect(kindOf('alliance_cruiser')).toBe('cruiser');
    expect(kindOf('reaper_destroyer')).toBe('cruiser');
    expect(kindOf('alliance_frigate')).toBe('frigate');
    expect(kindOf('alliance_carrier')).toBe('carrier');
    // The platform has an ordinary role in the catalogue; what makes it an emplacement is that it cannot move.
    const platform = sim.ships.find((s) => s.classId === 'alliance_defence_platform')!;
    expect(platform.maxSpeed).toBe(0);
    expect(contactKind(platform)).toBe('emplacement');
    expect(contactKind({ ...platform, maxSpeed: 0.5 })).not.toBe('emplacement');
    expect(contactKind({ role: 'fighter', maxSpeed: 0, acceleration: 0 })).toBe('fighter');
  });

  it('are six different shapes, each inside its own size', () => {
    const shapes = new Set<string>();
    for (const kind of CONTACT_KINDS) {
      const ops: string[] = []; let reach = 0;
      const note = (x: number, y: number) => { reach = Math.max(reach, Math.abs(x - 100), Math.abs(y - 50)); };
      const path: PathSink = {
        moveTo: (x, y) => { ops.push(`M${(x - 100).toFixed(2)},${(y - 50).toFixed(2)}`); note(x, y); },
        lineTo: (x, y) => { ops.push(`L${(x - 100).toFixed(2)},${(y - 50).toFixed(2)}`); note(x, y); },
        rect: (x, y, w, h) => { ops.push(`R${(x - 100).toFixed(2)},${(y - 50).toFixed(2)},${w.toFixed(2)},${h.toFixed(2)}`); note(x, y); note(x + w, y + h); },
        closePath: () => { ops.push('Z'); },
      };
      traceMark(path, kind, 100, 50, 6);
      expect(ops.length, kind).toBeGreaterThan(0);
      expect(reach, kind).toBeLessThanOrEqual(6 + 1e-9);
      expect(reach, kind).toBeGreaterThan(5);
      shapes.add(ops.join(' '));
    }
    expect(shapes.size).toBe(CONTACT_KINDS.length);
    // Bigger ships have bigger marks, and a fighter is a speck.
    expect(CONTACT_MARKS.fighter.size).toBeLessThan(CONTACT_MARKS.frigate.size);
    expect(CONTACT_MARKS.frigate.size).toBeLessThan(CONTACT_MARKS.cruiser.size);
    expect(CONTACT_MARKS.cruiser.size).toBeLessThan(CONTACT_MARKS.capital.size);
    expect(SIDE_COLOURS.friendly).not.toBe(SIDE_COLOURS.hostile);
  });

  it('are drawn larger in a taller picture, within limits', () => {
    expect(plotScale(720)).toBe(1);
    expect(plotScale(1080)).toBe(1.5);
    expect(plotScale(2160)).toBe(1.5);
    expect(plotScale(480)).toBe(1);
  });
});

// ------------------------------------------------------------------ the zoom

describe('the stages of the zoom', () => {
  const field = { radius: 300, sideRadius: 120, longestHull: 10 };

  it('never show the plot in the view a battle opens in, and bring it in whole by the distance that holds the field', () => {
    const stages = zoomStages(field, FOV, 16 / 9, 320);
    // The opening view stands at 320; the side's own framing is 120 × 2.6 = 312: the larger is the tactical view.
    expect(stages.tactical).toBe(320);
    expect(plotBlend(320, stages)).toBe(0);
    expect(plotBlend(stages.tactical * 1.1, stages)).toBe(0);
    expect(stages.plotFrom).toBeGreaterThan(stages.tactical);
    expect(plotBlend(stages.plotFull, stages)).toBe(1);
    expect(plotBlend(stages.max, stages)).toBe(1);
    const whole = 300 / Math.sin(FOV / 2);
    expect(stages.plotFull).toBeLessThanOrEqual(whole);
    expect(stages.max).toBeCloseTo(whole * 3, 6);
    expect(SENSORS_ON).toBe(0.5);
  });

  it('fade the plot in evenly along the wheel: by the logarithm of the distance, rising all the way', () => {
    const stages = zoomStages(field, FOV, 16 / 9, 320);
    const mid = Math.sqrt(stages.plotFrom * stages.plotFull);
    expect(plotBlend(mid, stages)).toBeCloseTo(0.5, 9);
    let last = -1;
    for (let d = stages.tactical; d <= stages.plotFull * 1.2; d *= 1.02) {
      const b = plotBlend(d, stages);
      expect(b).toBeGreaterThanOrEqual(last);
      // One notch of the wheel (a factor of about 1.13) never moves it by more than a third.
      expect(plotBlend(d * 1.13, stages) - b).toBeLessThan(0.34);
      last = b;
    }
    expect(last).toBe(1);
  });

  it('are ratios and nothing else: a field a million times the size has every stage a million times as far', () => {
    const small = zoomStages(field, FOV, 16 / 9, 320);
    const k = 1e6, large = zoomStages({ radius: field.radius * k, sideRadius: field.sideRadius * k, longestHull: field.longestHull * k }, FOV, 16 / 9, 320 * k);
    for (const key of ['tactical', 'plotFrom', 'plotFull', 'sensors', 'max'] as const) expect(large[key] / small[key]).toBeCloseTo(k, 3);
    for (const f of [0.9, 1.3, 1.7, 2.4, 5]) expect(plotBlend(small.tactical * f * k, large)).toBeCloseTo(plotBlend(small.tactical * f, small), 9);
  });

  it('do not leave a long stretch of specks and no plot when fleets are far apart for their size', () => {
    const far = zoomStages({ radius: 50_000, sideRadius: 120, longestHull: 10 }, FOV, 16 / 9, 320);
    expect(far.plotFull).toBeCloseTo(far.plotFrom * 3, 6);
    expect(far.max).toBeGreaterThan(50_000 * 3);
  });

  it('under the sensors key, have the plot whole at the distance the key pulled back to, however close that is', () => {
    const compact = zoomStages({ radius: 130, sideRadius: 120, longestHull: 10 }, FOV, 16 / 9, 320);
    // Everything fits from little further than the tactical view: the wheel alone shows no plot there.
    const fit = compact.sensors;
    expect(plotBlend(fit, compact)).toBe(0);
    const keyed = keyedStages(compact, fit);
    expect(plotBlend(fit, keyed)).toBe(1);
    expect(keyed.plotFrom).toBeLessThanOrEqual(compact.plotFrom);
    expect(keyed.plotFull / keyed.plotFrom).toBeGreaterThanOrEqual(1.5 - 1e-9);
    // Wheeled in from there it fades out before the hulls are close.
    expect(plotBlend(keyed.plotFrom, keyed)).toBe(0);
    // Fleets far apart: the key changes nothing.
    const wide = zoomStages(field, FOV, 16 / 9, 320);
    expect(keyedStages(wide, wide.plotFull * 2)).toEqual(wide);
  });
});

describe('the field', () => {
  it('is measured over hulls, not over stray fighters, and keeps a fleet that is all fighters', () => {
    const ship = (id: string, role: 'cruiser' | 'fighter', side: string, fleetId: string, x: number) => ({ id, alive: true, escaped: false, role, side, fleetId, pos: { x, y: 0, z: 0 }, lengthKm: 1 });
    const field = summariseField([ship('a', 'cruiser', 'A', 'one', -10), ship('b', 'cruiser', 'A', 'one', 10), ship('f', 'fighter', 'A', 'one', 500),
      ship('c', 'cruiser', 'B', 'two', 110), { ...ship('d', 'cruiser', 'B', 'two', 900), alive: false }, { ...ship('e', 'cruiser', 'B', 'two', -900), escaped: true }]);
    expect(field.count).toBe(3);
    expect(field.centre.x).toBeCloseTo(110 / 3, 9);
    expect(field.radius).toBeCloseTo(110 - 110 / 3 + 0.6, 9);
    expect(field.sideRadius).toBeCloseTo(10.6, 9);
    expect(field.longestHull).toBe(1);
    const swarm = summariseField([ship('a', 'cruiser', 'A', 'one', 0), ship('o1', 'fighter', 'B', 'eyes', 40), ship('o2', 'fighter', 'B', 'eyes', 60)]);
    expect(swarm.count).toBe(3);
    expect(summariseField([]).count).toBe(0);
  });
});

// ------------------------------------------------------------------ framing

describe('framing every fleet', () => {
  const cloud = (n: number, spread: number, seed = 1): { x: number; y: number; z: number; r: number }[] => {
    let s = seed;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; };
    return Array.from({ length: n }, () => ({ x: rnd() * spread * 2, y: rnd() * spread * 0.3, z: rnd() * spread, r: spread * 0.004 }));
  };
  const inside = (points: { x: number; y: number; z: number }[], cam: THREE.PerspectiveCamera, safe: SafeArea) => {
    let tight = Infinity;
    for (const p of points) {
      const v = new THREE.Vector3(p.x, p.y, p.z).project(cam), x = v.x * 0.5 + 0.5, y = -v.y * 0.5 + 0.5;
      expect(v.z).toBeLessThan(1);
      expect(x).toBeGreaterThanOrEqual(safe.left - 1e-6); expect(x).toBeLessThanOrEqual(1 - safe.right + 1e-6);
      expect(y).toBeGreaterThanOrEqual(safe.top - 1e-6); expect(y).toBeLessThanOrEqual(1 - safe.bottom + 1e-6);
      tight = Math.min(tight, x - safe.left, 1 - safe.right - x, y - safe.top, 1 - safe.bottom - y);
    }
    return tight;
  };

  it('puts every point in the clear part of the picture, from any side, and no further off than it must', () => {
    const safe = { left: 0.06, right: 0.3, top: 0.2, bottom: 0.1 };
    for (const [yaw, pitch] of [[0.6, 0.88], [3.7, 0.88], [-1.2, 0.5], [2.2, 1.3]]) {
      const points = cloud(60, 400, Math.round(yaw * 10) + 3);
      const frame = frameContacts(points, { yaw, pitch, fovY: FOV, aspect: 16 / 9, safe, planeY: 0 });
      const tight = inside(points, orbitCamera(frame.focus, frame.distance, yaw, pitch), safe);
      // Some ship is against an edge of the clear area (its own length away at most): the camera is as close as it can be.
      expect(tight).toBeLessThan(0.03);
      expect(frame.focus.y).toBeCloseTo(0, 6);
    }
  });

  it('centres the field in the clear area, not in the screen, when the interface covers one side', () => {
    const points = cloud(40, 300), safe = { left: 0.05, right: 0.35, top: 0.05, bottom: 0.05 };
    const frame = frameContacts(points, { yaw: 0.6, pitch: 0.88, fovY: FOV, aspect: 16 / 9, safe, planeY: 0 });
    const cam = orbitCamera(frame.focus, frame.distance, 0.6, 0.88);
    const xs = points.map((p) => new THREE.Vector3(p.x, p.y, p.z).project(cam).x * 0.5 + 0.5);
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    expect(middle).toBeLessThan(0.45);
    expect(middle).toBeGreaterThan(0.2);
  });

  it('stands at least as far off as it is told to, and still holds everything', () => {
    const points = cloud(10, 20), safe = { left: 0, right: 0, top: 0, bottom: 0 };
    const near = frameContacts(points, { yaw: 1, pitch: 0.88, fovY: FOV, aspect: 16 / 9, planeY: 0 });
    const far = frameContacts(points, { yaw: 1, pitch: 0.88, fovY: FOV, aspect: 16 / 9, planeY: 0, minDistance: near.distance * 4 });
    expect(far.distance).toBeGreaterThanOrEqual(near.distance * 4 - 1e-6);
    inside(points, orbitCamera(far.focus, far.distance, 1, 0.88), safe);
  });

  it('is the same picture at any scale: a field a million times the size is framed from a million times as far', () => {
    const points = cloud(30, 250, 9), big = points.map((p) => ({ x: p.x * 1e6, y: p.y * 1e6, z: p.z * 1e6, r: p.r * 1e6 }));
    const a = frameContacts(points, { yaw: 0.6, pitch: 0.88, fovY: FOV, aspect: 16 / 9, planeY: 0 });
    const b = frameContacts(big, { yaw: 0.6, pitch: 0.88, fovY: FOV, aspect: 16 / 9, planeY: 0 });
    expect(b.distance / a.distance).toBeCloseTo(1e6, 3);
    expect(b.focus.x / 1e6).toBeCloseTo(a.focus.x, 6);
    expect(b.focus.z / 1e6).toBeCloseTo(a.focus.z, 6);
  });

  it('has the same axes as the renderer gives a camera at those angles', () => {
    for (const [yaw, pitch] of [[0.6, 0.88], [-2, 0.2], [4, 1.4]]) {
      const cam = orbitCamera({ x: 3, y: 0, z: -7 }, 100, yaw, pitch), axes = orbitAxes(yaw, pitch);
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const forward = cam.getWorldDirection(new THREE.Vector3());
      for (const k of ['x', 'y', 'z'] as const) {
        expect(axes.right[k]).toBeCloseTo(right[k], 9); expect(axes.up[k]).toBeCloseTo(up[k], 9); expect(axes.forward[k]).toBeCloseTo(forward[k], 9);
      }
    }
  });

  it('keeps the point under the pointer still when the wheel zooms about it', () => {
    const focus = { x: 100, y: 0, z: 40 }, under = { x: 300, y: 0, z: -60 };
    const after = zoomAbout(focus, under, 0.5);
    // Half the distance: the focus is half as far from the point as it was, along the same line.
    expect(after).toEqual({ x: 200, y: 0, z: -10 });
    expect(zoomAbout(focus, under, 1)).toEqual(focus);
  });
});

describe('putting a point through the camera', () => {
  it('agrees with the renderer, and says when a point is behind the camera', () => {
    const cam = orbitCamera({ x: 20, y: 0, z: -40 }, 900, 0.6, 0.88), out = { x: 0, y: 0, depth: 0 };
    for (const p of [[0, 0, 0], [120, 30, -200], [-400, -10, 310], [20, 0, -40]]) {
      const v = new THREE.Vector3(p[0], p[1], p[2]).project(cam);
      expect(projectInto(cam.matrixWorldInverse.elements, cam.projectionMatrix.elements, p[0], p[1], p[2], W, H, out)).toBe(true);
      expect(out.x).toBeCloseTo((v.x * 0.5 + 0.5) * W, 6);
      expect(out.y).toBeCloseTo((-v.y * 0.5 + 0.5) * H, 6);
      expect(out.depth).toBeGreaterThan(0);
    }
    const behind = cam.position.clone().addScaledVector(cam.getWorldDirection(new THREE.Vector3()), -50);
    expect(projectInto(cam.matrixWorldInverse.elements, cam.projectionMatrix.elements, behind.x, behind.y, behind.z, W, H, out)).toBe(false);
  });
});

// ------------------------------------------------------------------ the plane

describe('the range rings', () => {
  it('step by 1, 2 and 5 times powers of ten', () => {
    expect([0.03, 0.7, 1, 1.1, 2, 2.2, 5, 5.1, 9, 10, 4200, 3e7].map(niceStep)).toEqual([0.05, 1, 1, 2, 2, 5, 5, 10, 10, 10, 5000, 5e7]);
    expect([1, 2, 5, 10, 20, 50, 0.5].map(finerStep)).toEqual([0.5, 1, 2, 5, 10, 20, 0.2]);
  });

  it('are never crowded and never sparse, from a picture a kilometre across to one across a star system', () => {
    for (let pixelsPerKm = 1e3; pixelsPerKm > 1e-9; pixelsPerKm /= 1.07) {
      const ladder = ringLadder(pixelsPerKm, 64), spacing = ladder.major * pixelsPerKm;
      expect(spacing).toBeGreaterThanOrEqual(64 - 1e-6);
      expect(spacing).toBeLessThanOrEqual(64 * 2.5 + 1e-6);
      expect(ladder.minor).toBe(finerStep(ladder.major));
      expect(ladder.minorAlpha).toBeGreaterThanOrEqual(0); expect(ladder.minorAlpha).toBeLessThanOrEqual(1);
    }
  });

  it('change step without a ring appearing or vanishing at a stroke', () => {
    // Pulling back, the firm rings become every second (or so) of themselves. Just before, the finer rings between
    // them have faded to nothing; just after, the rings that stopped being firm are the finer rings, at full strength.
    let last = ringLadder(1000, 64), changes = 0;
    for (let pixelsPerKm = 1000; pixelsPerKm > 1e-6; pixelsPerKm /= 1.0005) {
      const now = ringLadder(pixelsPerKm, 64);
      if (now.major !== last.major) {
        changes++;
        expect(now.major).toBeGreaterThan(last.major);
        expect(now.minor).toBe(last.major);
        expect(last.minorAlpha).toBeLessThan(0.02);
        expect(now.minorAlpha).toBeGreaterThan(0.98);
      } else expect(Math.abs(now.minorAlpha - last.minorAlpha)).toBeLessThan(0.02);
      last = now;
    }
    expect(changes).toBeGreaterThan(20);
  });

  it('are labelled in words that hold from metres to astronomical units', () => {
    expect([0, 0.4, 2.5, 25, 12000, 1.5e6, 6e7, 3e8].map(formatRange)).toEqual(['0 km', '400 m', '2.5 km', '25 km', '12,000 km', '1.5 M km', '0.4 AU', '2 AU']);
    expect(bearingOf(0, 1)).toBe(0);
    expect(bearingOf(1, 0)).toBe(90);
    expect(bearingOf(0, -1)).toBe(180);
    expect(bearingOf(-1, 0)).toBe(270);
    expect([0, 45.4, 359.7, 360].map(formatBearing)).toEqual(['000', '045', '000', '000']);
  });

  it('name the world or the structure a battle is fought beside', () => {
    expect(landmarkNames('earth_orbit')).toEqual({ body: 'EARTH' });
    expect(landmarkNames('citadel').structure?.object).toBe('citadel');
    expect(landmarkNames('relay')).toEqual({ body: 'PLUTO', structure: { name: 'CHARON RELAY', object: 'charon-mass-relay' } });
    expect(landmarkNames('deep_space')).toEqual({});
  });
});

// ------------------------------------------------------------------ the movement disc

describe('the movement disc', () => {
  const disc = { centre: { x: 0, y: 2, z: 0 }, foot: { x: 30, y: 2, z: 40 }, lift: 0 };

  it('sends the ships to the place on the disc, or to as far above or below it as the destination was lifted', () => {
    expect(moveDestination(disc)).toEqual({ x: 30, y: 2, z: 40 });
    expect(moveDestination({ ...disc, lift: 7 })).toEqual({ x: 30, y: 9, z: 40 });
    expect(moveDestination({ ...disc, lift: -3 })).toEqual({ x: 30, y: -1, z: 40 });
    // The pointer moved up the screen raises it; down lowers it; by what that much screen spans there.
    expect(liftFromDrag(50, 0.2)).toBe(10);
    expect(liftFromDrag(-50, 0.2)).toBe(-10);
    expect(liftFromDrag(0, 0.2)).toBe(0);
  });

  it('reads out how far, on what bearing, and how far up or down', () => {
    const km = 1 / BATTLESPACE_SCALE;
    // Fifty units off and eight up or down, read in the battle's own kilometres (125 and 20 at a scale of 0.4; 77 and 12 at 0.65).
    const far = Math.round(50 * km), up = Math.round(8 * km);
    expect(moveReadout(disc, km)).toBe(`MOVE ${far} km · BRG 037 · SHIFT: HEIGHT`);
    expect(moveReadout({ ...disc, lift: 8 }, km)).toBe(`MOVE ${far} km · BRG 037 · UP ${up} km`);
    expect(moveReadout({ ...disc, lift: -8 }, km)).toBe(`MOVE ${far} km · BRG 037 · DOWN ${up} km`);
  });
});

describe("a fleet's strength", () => {
  it('is the hull and barriers its living ships have left, of what all its ships came with', () => {
    const ship = (fleetId: string, hull: number, barriers: number, alive = true, escaped = false) => ({ fleetId, alive, escaped, hull, maxHull: 100, barriers, maxBarriers: 100 });
    const strength = fleetStrengths([ship('a', 100, 100), ship('a', 50, 0), ship('a', 0, 0, false), ship('a', 100, 100, true, true), ship('b', 100, 100), ship('c', -5, -5)]);
    expect(strength.get('a')).toBeCloseTo(250 / 800, 9);
    expect(strength.get('b')).toBe(1);
    expect(strength.get('c')).toBe(0);
  });
});

// ------------------------------------------------------------------ the camera

describe('the camera glide', () => {
  const centre = new THREE.Vector3();
  const run = (rig: CameraRig, seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { rig.update(1 / 60, { fleetCentre: centre }); each?.(); } };

  it('pulls back to the framing it is given without a cut, and arrives exactly', () => {
    const rig = new CameraRig(16 / 9);
    rig.distance = 400; rig.pitch = 0.42; rig.focus.set(0, 0, -100);
    run(rig, 3);
    const start = rig.camera.position.clone(), goal = { focus: new THREE.Vector3(200, 0, 50), distance: 40_000, pitch: 0.88 };
    rig.glideTo(goal, 1.25);
    expect(rig.gliding).toBe(true);
    expect(rig.glideGoal?.distance).toBe(40_000);
    let last = start.clone(), biggest = 0;
    run(rig, 4, () => { biggest = Math.max(biggest, rig.camera.position.distanceTo(last)); last = rig.camera.position.clone(); });
    expect(rig.gliding).toBe(false);
    expect(rig.distance).toBeCloseTo(40_000, 6);
    expect(rig.pitch).toBeCloseTo(0.88, 9);
    expect(rig.focus.distanceTo(goal.focus)).toBeLessThan(1e-6);
    const travel = rig.camera.position.distanceTo(start);
    expect(travel).toBeGreaterThan(30_000);
    // No frame carries the camera more than a twentieth of the way: it is a move, not a cut.
    expect(biggest / travel).toBeLessThan(0.05);
  });

  it('eases the distance by its logarithm, so a hundredfold pull back is as even as a twofold one', () => {
    for (const to of [800, 40_000, 4e9]) {
      const rig = new CameraRig(16 / 9);
      rig.distance = 400;
      rig.glideTo({ distance: to }, 1);
      run(rig, 0.5);
      // Halfway through the time it is at the geometric mean of where it began and where it is going.
      expect(rig.distance / Math.sqrt(400 * to)).toBeCloseTo(1, 6);
    }
    expect(glideEase(0)).toBe(0); expect(glideEase(0.5)).toBe(0.5); expect(glideEase(1)).toBe(1);
  });

  it("stops where it has got to when the player's own hand is on the camera", () => {
    for (const act of [(rig: CameraRig) => rig.zoom(120), (rig: CameraRig) => rig.orbit(10, 0), (rig: CameraRig) => rig.pan(5, 5)]) {
      const rig = new CameraRig(16 / 9);
      rig.distance = 400;
      rig.glideTo({ distance: 4000 }, 1);
      run(rig, 0.25);
      act(rig);
      expect(rig.gliding).toBe(false);
      const held = rig.distance;
      run(rig, 1);
      expect(rig.distance).toBe(held);
      expect(held).toBeLessThan(4000);
    }
  });

  it('belongs to the orbit camera only, and ends with a change of camera', () => {
    const rig = new CameraRig(16 / 9);
    rig.setMode('free');
    rig.glideTo({ distance: 4000 }, 1);
    expect(rig.gliding).toBe(false);
    rig.setMode('tactical');
    rig.glideTo({ distance: 4000 }, 1);
    rig.setMode('command');
    expect(rig.gliding).toBe(false);
  });

  it('lets the wheel run from close on a hull out to the far limit and back, between limits the battle sets', () => {
    const rig = new CameraRig(16 / 9);
    rig.zoomMax = 9000;
    rig.distance = 400;
    for (let i = 0; i < 200; i++) rig.zoom(120);
    expect(rig.distance).toBe(9000);
    let notches = 0, last = rig.distance;
    while (rig.distance > rig.zoomMin && notches < 500) {
      rig.zoom(-120); notches++;
      // Every notch is the same ratio: no stretch of the wheel is skipped.
      if (rig.distance > rig.zoomMin) expect(last / rig.distance).toBeCloseTo(Math.exp(0.144), 6);
      last = rig.distance;
    }
    expect(rig.distance).toBe(6);
    expect(notches).toBeGreaterThan(40);
    // A battle far larger than today's sets a far limit to match.
    rig.zoomMax = 5e9;
    for (let i = 0; i < 400; i++) rig.zoom(120);
    expect(rig.distance).toBe(5e9);
  });

  it('takes up the picture another camera leaves, so the pull back starts from what is on the screen', () => {
    const rig = new CameraRig(16 / 9), ship = new THREE.Vector3(500, 20, -300);
    rig.setMode('follow');
    const subject = { id: 's', position: ship, velocity: new THREE.Vector3(), heading: new THREE.Vector3(0, 0, 1), size: 10 };
    for (let i = 0; i < 240; i++) rig.update(1 / 60, { fleetCentre: centre, subject });
    const before = rig.camera.position.clone();
    rig.adoptPose(ship);
    rig.setMode('tactical');
    expect(rig.focus.distanceTo(ship)).toBeLessThan(1e-9);
    rig.update(1 / 60, { fleetCentre: centre });
    // The orbit camera wants to be exactly where the camera already is.
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(1e-6);
  });

  it('moves its far plane out with it, so the plane it looks at is never cut away', () => {
    const rig = new CameraRig(16 / 9);
    run(rig, 1);
    expect(rig.camera.far).toBe(600_000);
    rig.zoomMax = 1e9; rig.distance = 1e8;
    run(rig, 3);
    expect(rig.camera.far).toBeGreaterThan(1e9);
    expect(rig.camera.near).toBeLessThanOrEqual(50);
  });
});

// ------------------------------------------------------------------ the plot on the overlay

describe('the plot on the overlay', () => {
  it('is not drawn at all in the tactical view: the annotations are as they were', () => {
    const sim = battle(), rig = rigOver(sim);
    const without = drawn(sim, rig, undefined), zero = drawn(sim, rig, plotFor(sim, 0));
    expect(without.overlay.plotStats.marks).toBe(0);
    expect(zero.overlay.plotStats.marks).toBe(0);
    expect(zero.calls.map((c) => `${c.op}:${c.args.join(',')}`)).toEqual(without.calls.map((c) => `${c.op}:${c.args.join(',')}`));
    expect(without.overlay.fleetMarks).toEqual([]);
    // And never from another camera, whatever the plot says.
    const { canvas } = recorder(), overlay = new TacticalOverlay(canvas);
    overlay.plot = plotFor(sim, 1);
    overlay.draw(viewOf(sim, rig), W, H, 'follow');
    expect(overlay.plotStats.marks).toBe(0);
  });

  it('marks every ship in the picture, in its side\'s colour, and names each fleet with its strength', () => {
    const sim = battle(), rig = rigOver(sim);
    const { overlay, calls, text } = drawn(sim, rig, plotFor(sim, 1));
    const live = sim.ships.filter((s) => s.alive && !s.escaped);
    expect(overlay.plotStats.marks).toBe(live.length);
    const fills = calls.filter((c) => c.op === 'fill');
    expect(fills.some((c) => c.fillStyle === SIDE_COLOURS.friendly)).toBe(true);
    expect(fills.some((c) => c.fillStyle === SIDE_COLOURS.hostile)).toBe(true);
    // Each fleet: its name, how many ships, what is left of it.
    expect(text.filter((t) => /^ALLIANCE LINE · \d+ SHIPS · 100%$/.test(t))).toHaveLength(1);
    expect(text.filter((t) => /^REAPER PRESSURE · \d+ SHIPS · 100%$/.test(t))).toHaveLength(1);
    expect(overlay.fleetMarks).toHaveLength(2);
    // Range rings, labelled in kilometres at a 1-2-5 step.
    expect(overlay.plotStats.rings).toBeGreaterThanOrEqual(2);
    expect(niceStep(overlay.plotStats.ringStepKm)).toBe(overlay.plotStats.ringStepKm);
    expect(text.some((t) => /^[\d,.]+ KM$/.test(t))).toBe(true);
    expect(text).toContain('000'); expect(text).toContain('090');
    // Nothing was drawn at a place that is not a number.
    for (const c of calls) for (const a of c.args) if (typeof a === 'number') expect(Number.isFinite(a), c.op).toBe(true);
  });

  it('names fleets in the sensors view even when the labels are set to individual ships, and fades between the two', () => {
    const sim = battle(), rig = rigOver(sim);
    const ships = (blend: number) => drawn(sim, rig, plotFor(sim, blend), (_, overlay) => { overlay.detail = 'ships'; });
    const tactical = ships(0), half = ships(0.3), sensors = ships(1);
    expect(tactical.text.some((t) => t.includes('SHIPS'))).toBe(false);
    expect(tactical.overlay.drawStats.shipLabels).toBeGreaterThan(0);
    expect(sensors.text.filter((t) => t.includes('SHIPS ·'))).toHaveLength(2);
    expect(sensors.overlay.drawStats.shipLabels).toBe(0);
    // Part-way, the plot's marks are in at that strength and the ships' own markers are on their way out.
    const markAlpha = Math.max(...half.calls.filter((c) => c.op === 'fill' && c.fillStyle === SIDE_COLOURS.friendly).map((c) => c.alpha));
    expect(markAlpha).toBeCloseTo(0.3, 6);
    const marker = half.calls.find((c) => c.op === 'stroke' && c.alpha > 0 && c.alpha < 0.75 && c.strokeStyle.startsWith('#'));
    expect(marker).toBeDefined();
  });

  it('finds a fleet by its mark or by its name', () => {
    const sim = battle(), rig = rigOver(sim);
    const { overlay } = drawn(sim, rig, plotFor(sim, 1));
    for (const mark of overlay.fleetMarks) {
      expect(overlay.fleetMarkAt(mark.x + 3, mark.y - 2)).toBe(mark.fleetId);
      expect(mark.label).toBeDefined();
      expect(overlay.fleetMarkAt(mark.label!.x + 4, mark.label!.y + 4)).toBe(mark.fleetId);
    }
    expect(overlay.fleetMarkAt(3, 3)).toBeUndefined();
  });

  it('stands a capital ship off the plane on a stalk: unbroken above it, dashed below, none for a ship on it', () => {
    const sim = battle();
    for (const s of sim.ships) s.pos.y = 0;
    // Framed with room to spare, so that a ship lifted off the plane is still in the picture.
    const rig = rigOver(sim, 0.88, { left: 0.15, right: 0.15, top: 0.25, bottom: 0.25 });
    expect(drawn(sim, rig, plotFor(sim, 1)).overlay.plotStats.stalks).toBe(0);
    const dreadnoughts = sim.ships.filter((s) => s.classId === 'alliance_dreadnought');
    dreadnoughts[0].pos.y = 6; dreadnoughts[1].pos.y = -6;
    // Two frigates likewise, one up and one down, so that the fleet's middle stays on the plane.
    const frigates = sim.ships.filter((s) => s.classId === 'alliance_frigate');
    frigates[0].pos.y = 6; frigates[1].pos.y = -6;
    const { overlay, calls } = drawn(sim, rig, plotFor(sim, 1));
    // The two capital ships stand on stalks; the frigates have none (a stalk for every escort would hide the plot).
    expect(calls.filter((c) => c.op === 'ellipse')).toHaveLength(0);
    expect(overlay.plotStats.stalks).toBe(2);
    const stalks = calls.filter((c) => c.op === 'stroke' && c.strokeStyle === SIDE_COLOURS.friendly && c.alpha === 0.5);
    expect(stalks.filter((c) => c.dash.length === 0)).toHaveLength(1);
    expect(stalks.filter((c) => c.dash.length > 0)).toHaveLength(1);
    // A whole fleet off the plane: its own mark stands on a stalk too, with a ring where it meets the plane.
    const own = sim.ships.filter((s) => s.side === 'A');
    for (const s of own) s.pos.y = 8;
    const lifted = drawn(sim, rig, plotFor(sim, 1));
    const stalked = own.filter((s) => s.alive && ['capital', 'cruiser', 'carrier', 'emplacement'].includes(contactKind(s))).length;
    expect(lifted.overlay.plotStats.stalks).toBe(stalked + 1);
    expect(lifted.calls.filter((c) => c.op === 'ellipse')).toHaveLength(1);
  });

  it('rings a selected fleet with its reach and each selected ship with a ring of its own', () => {
    const sim = battle(), rig = rigOver(sim), own = sim.ships.filter((s) => s.side === 'A' && s.role !== 'fighter');
    const plot = plotFor(sim, 1);
    plot.reach.set(own[0].fleetId, 20);
    const { text, calls } = drawn(sim, rig, plot, (view) => { for (const s of own) view.selectedIds.add(s.id); });
    expect(text).toContain(`REACH ${formatRange(20 / BATTLESPACE_SCALE).toUpperCase()}`);
    expect(calls.filter((c) => c.op === 'arc').length).toBeGreaterThanOrEqual(own.length);
  });

  it('draws a move order being laid: its disc, its line, and with a lift its stalk and what it reads', () => {
    const sim = battle(), rig = rigOver(sim), plot = plotFor(sim, 1);
    plot.move = { centre: { x: 0, y: 0, z: -10 }, foot: { x: 8, y: 0, z: 4 }, lift: 0 };
    const flat = drawn(sim, rig, plot);
    expect(flat.text.some((t) => t.startsWith('MOVE ') && t.endsWith('SHIFT: HEIGHT'))).toBe(true);
    plot.move = { ...plot.move, lift: 6 };
    const raised = drawn(sim, rig, plot);
    expect(raised.text.some((t) => t.startsWith('MOVE ') && t.endsWith(` UP ${formatRange(6 / BATTLESPACE_SCALE).toUpperCase()}`))).toBe(true);
    expect(raised.calls.filter((c) => c.op === 'ellipse').length).toBe(flat.calls.filter((c) => c.op === 'ellipse').length + 1);
    // Not while the picture is still mostly models.
    plot.blend = 0.3;
    expect(drawn(sim, rig, plot).text.some((t) => t.startsWith('MOVE '))).toBe(false);
  });

  it('marks a landmark: a structure where it is with its range and bearing, a world by which side of the plane it lies', () => {
    const sim = battle(), rig = rigOver(sim), plot = plotFor(sim, 1);
    plot.landmarks.push({ name: 'THE CITADEL', pos: { x: plot.datum.x + 6, y: -4, z: plot.datum.z + 8 }, radius: 0 }, { name: 'EARTH', pos: { x: 0, y: -2450, z: 600 }, radius: 2100 });
    const { text } = drawn(sim, rig, plot);
    expect(text).toContain(`THE CITADEL · ${formatRange(10 / BATTLESPACE_SCALE).toUpperCase()} · BRG 037`);
    expect(text.some((t) => t.startsWith('EARTH · BELOW THE PLANE · BRG '))).toBe(true);
  });

  it('costs a fixed handful of fills however many ships there are, and no text per ship', () => {
    const small = battle(1), large = battle(60);
    const count = (sim: BattleSimulation) => {
      const { overlay, calls } = drawn(sim, rigOver(sim), plotFor(sim, 1));
      return { marks: overlay.plotStats.marks, fills: calls.filter((c) => c.op === 'fill').length, strokes: calls.filter((c) => c.op === 'stroke').length,
        texts: calls.filter((c) => c.op === 'fillText').length, projections: overlay.plotStats.projections };
    };
    const a = count(small), b = count(large);
    expect(b.marks).toBeGreaterThan(1500);
    expect(b.marks).toBeGreaterThan(a.marks * 20);
    // Marks are filled by side and kind: at most twelve fills, plus the disc and the two fleet labels.
    expect(b.fills).toBeLessThanOrEqual(a.fills + 2);
    expect(b.fills).toBeLessThan(24);
    expect(b.strokes).toBeLessThan(40);
    expect(b.texts).toBeLessThan(a.texts + 16);
    // One point through the camera for each ship, two for each on a stalk, and the plane's.
    expect(b.projections).toBeLessThan(b.marks * 2 + 6000);
  });

  it('is the same plot a million times larger: nothing in it is tuned to the size of a battle', () => {
    const sim = battle(), rig = rigOver(sim), near = drawn(sim, rig, plotFor(sim, 1));
    const k = 1e6, far = battle();
    for (const s of far.ships) { s.pos.x *= k; s.pos.y *= k; s.pos.z *= k; s.lengthKm *= k; }
    const farRig = rigOver(far);
    expect(farRig.distance / rig.distance).toBeCloseTo(k, 0);
    const big = drawn(far, farRig, plotFor(far, 1));
    expect(big.overlay.plotStats.marks).toBe(near.overlay.plotStats.marks);
    expect(big.overlay.plotStats.rings).toBe(near.overlay.plotStats.rings);
    expect(big.overlay.plotStats.ringStepKm / near.overlay.plotStats.ringStepKm).toBeCloseTo(k, 3);
    for (let i = 0; i < near.overlay.fleetMarks.length; i++) {
      expect(big.overlay.fleetMarks[i].x).toBeCloseTo(near.overlay.fleetMarks[i].x, 1);
      expect(big.overlay.fleetMarks[i].y).toBeCloseTo(near.overlay.fleetMarks[i].y, 1);
    }
    // The rings are still labelled in something a person can read.
    expect(big.text.some((t) => / M KM$| AU$/.test(t))).toBe(true);
  });
});
