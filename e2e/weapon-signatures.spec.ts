import { expect, test, type Page } from '@playwright/test';
import { buildCustomBattle } from '../src/scenarios';

/**
 * Owner's request, 18 Dec 2026: "Halo Ships, shape, references, weapons, unique sounds, and weapons effect as its
 * totally different universe to mass effect".
 *
 * In the real game, in a real browser: a UNSC squadron fights a Covenant one and is drawn and heard as neither
 * navy of Mass Effect is. The picture is rendered in software (SwiftShader) and its pixels are read; the sounds
 * are rendered off the sound card by the browser's own Web Audio and measured. Nobody sees a graphics card's
 * picture or hears a sound here.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { reaperwar: any; apexAudio: any } }

const fleets = (a: string, an: Record<string, number>, b: string, bn: Record<string, number>, start = 40) => buildCustomBattle({ seed: 11, rulesId: 'multiverse_crossover', environment: 'deep_space', startingDistanceKm: start, maxDuration: 300,
  sideA: { faction: a as never, name: 'Side A', formation: 'line_abreast', counts: an }, sideB: { faction: b as never, name: 'Side B', formation: 'line_abreast', counts: bn } });
const HALO = fleets('unsc', { unsc_marathon: 4 }, 'covenant', { covenant_ccs: 3 });

/** Open the game and start a battle that is stepped by hand, with the interface out of the picture. */
async function stage(page: Page, config: unknown, bloom: boolean): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  // A shader that does not compile is reported on the console, not thrown.
  page.on('console', (m) => { if (m.type() === 'error' || /Shader Error|INVALID_OPERATION|not compiled/.test(m.text())) errors.push(`console: ${m.text().slice(0, 600)}`); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('[data-menu="quick-battle"]')).toBeVisible();
  await page.evaluate(({ config, bloom }) => {
    const app = window.reaperwar;
    app.prefs.graphics.quality = 'high'; app.prefs.graphics.bloom = bloom;
    app.startBattle(config);
    const b = app.battle; b.paused = true; cancelAnimationFrame(b.raf); b.loop = () => {};
    b.hud.root.style.visibility = 'hidden'; b.overlay.visible = false;
    const win = window as any;
    /** One step of the battle and one frame of the view. */
    win.tick = () => { b.sim.step(); b.view.update(0.05, 1); };
    /** Look at a point of the battle (kilometres) from `distance` render units, and let the camera arrive. */
    win.lookAt = (p: { x: number; y: number; z: number }, distance: number, yaw = 0.8) => {
      const view = b.view;
      view.followId = undefined; b.setCamera('tactical');
      view.rig.focus.set(p.x * 10, p.y * 10, p.z * 10); view.rig.distance = distance; view.rig.yaw = yaw; view.rig.pitch = 0.3;
      for (let i = 0; i < 14; i++) view.update(0.05, 1);
    };
    /** The mean colour of the picture in a square about where a point of the battle (kilometres) is drawn, and of the brightest tenth of that square. */
    win.colourAt = (p: { x: number; y: number; z: number }, half = 6) => {
      const view = b.view;
      view.update(0.001, 1); view.render();
      const canvas = view.renderer.domElement as HTMLCanvasElement, copy = document.createElement('canvas');
      copy.width = canvas.width; copy.height = canvas.height;
      const ctx = copy.getContext('2d')!; ctx.drawImage(canvas, 0, 0);
      const v = view.rig.camera.position.clone().set(p.x * 10, p.y * 10, p.z * 10).project(view.rig.camera);
      const x = Math.round((v.x + 1) / 2 * canvas.width), y = Math.round((1 - v.y) / 2 * canvas.height);
      const d = ctx.getImageData(Math.max(0, x - half), Math.max(0, y - half), half * 2 + 1, half * 2 + 1).data;
      const px: number[][] = [];
      for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
      px.sort((m, n) => (n[0] + n[1] + n[2]) - (m[0] + m[1] + m[2]));
      const mean = (list: number[][]) => [0, 1, 2].map((c) => Math.round(list.reduce((s, q) => s + q[c], 0) / list.length));
      const all = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let white = 0;
      for (let i = 0; i < all.length; i += 4) if (all[i] > 250 && all[i + 1] > 250 && all[i + 2] > 250) white++;
      return { onScreen: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1, mean: mean(px), bright: mean(px.slice(0, Math.max(1, Math.floor(px.length / 10)))), white: white / (all.length / 4) };
    };
  }, { config, bloom });
  return errors;
}

for (const bloom of [true, false]) {
  test(`UNSC and Covenant fire is drawn as its own, with bloom ${bloom ? 'on' : 'off'}: MAC bars, Archer trails, plasma torpedoes, an energy projector, a shield that is not a barrier`, async ({ page }) => {
    test.slow();
    const errors = await stage(page, HALO, bloom);
    const seen = await page.evaluate(() => {
      const b = window.reaperwar.battle, sim = b.sim, view = b.view, fx = view.effects, win = window as any;
      const out: any = { hdr: !!view.bloom, mac: undefined, torpedo: undefined, archer: undefined, beam: undefined, shield: 0, kineticShells: 0, tracersForMacs: 0, missilePointsForSigned: 0, peakSprites: 0, peakBars: 0, charging: 0, white: 0 };
      view.onWeaponChargeWas = view.onWeaponCharge;
      view.onWeaponCharge = (...args: any[]) => { out.charging++; view.onWeaponChargeWas?.(...args); };
      const shells = () => { let energy = 0, kinetic = 0; fx.barriers.group.traverse((o: any) => { if (o.material?.uniforms?.energy && o.visible) { if (o.material.uniforms.energy.value === 1) energy++; else kinetic++; } }); return { energy, kinetic }; };
      for (let i = 0; i < 20 * 24 && !sim.finished; i++) {
        win.tick();
        out.peakSprites = Math.max(out.peakSprites, fx.signatureSprites); out.peakBars = Math.max(out.peakBars, fx.signatureBars);
        // Every round in the air is a MAC's and every missile an Archer or a plasma torpedo: none is drawn as Mass Effect's.
        out.tracersForMacs = Math.max(out.tracersForMacs, fx.tracerMesh.count);
        out.missilePointsForSigned = Math.max(out.missilePointsForSigned, fx.missileMesh.count);
        const s = shells(); out.shield = Math.max(out.shield, s.energy); out.kineticShells = Math.max(out.kineticShells, s.kinetic);
        const round = sim.projectiles.find((p: any) => p.weapon.signature === 'mac');
        if (round && !out.mac) {
          // The round as the view draws it this frame: a step of its flight ahead of where the simulation has it.
          const at = { x: round.pos.x + round.vel.x * 0.05, y: round.pos.y + round.vel.y * 0.05, z: round.pos.z + round.vel.z * 0.05 };
          win.lookAt(at, 16, Math.atan2(round.vel.x, round.vel.z) + 1.4);
          out.mac = win.colourAt(at, 26);
        }
        const torpedo = sim.missiles.find((m: any) => m.alive && m.weapon.signature === 'plasma_torpedo' && m.ttl < m.weapon.range * 2.5 / m.weapon.projectileSpeed + 4 - 2.5);
        if (torpedo && !out.torpedo) {
          const at = { x: torpedo.pos.x + torpedo.vel.x * 0.05, y: torpedo.pos.y + torpedo.vel.y * 0.05, z: torpedo.pos.z + torpedo.vel.z * 0.05 };
          win.lookAt(at, 10, Math.atan2(torpedo.vel.x, torpedo.vel.z) + 1.4);
          out.torpedo = win.colourAt(at, 6);
        }
        const archer = sim.missiles.find((m: any) => m.alive && m.weapon.signature === 'archer' && m.ttl < m.weapon.range * 2.5 / m.weapon.projectileSpeed + 4 - 1.5);
        if (archer && !out.archer) {
          const at = { x: archer.pos.x + archer.vel.x * 0.05, y: archer.pos.y + archer.vel.y * 0.05, z: archer.pos.z + archer.vel.z * 0.05 };
          win.lookAt(at, 6, Math.atan2(archer.vel.x, archer.vel.z) + 1.4);
          out.archer = win.colourAt(at, 3);
        }
        if (!out.beam) {
          for (const ship of sim.ships) for (const w of ship.weapons) {
            if (out.beam || !(w.beamRemaining > 0.4) || w.def.signature !== 'energy_projector' || !w.beamStart || !w.beamEnd || w.def.beamDuration - w.beamRemaining < 0.5) continue;
            // Where the beam is drawn now, not where it was laid when it opened: ships keep way on while they fire
            // (21 Dec 2026), and half a second into a beam its two ends have moved a dozen pixels across this picture.
            const lit = fx.beamPool.filter((slot: any) => slot.core.visible);
            const drawn = lit[0]?.core.position;
            const mid = drawn ? { x: drawn.x / 10, y: drawn.y / 10, z: drawn.z / 10 } : { x: (w.beamStart.x + w.beamEnd.x) / 2, y: (w.beamStart.y + w.beamEnd.y) / 2, z: (w.beamStart.z + w.beamEnd.z) / 2 };
            win.lookAt(mid, 14, Math.atan2(w.beamEnd.x - w.beamStart.x, w.beamEnd.z - w.beamStart.z) + 1.4);
            // (A window of 22 pixels either way: at 4, dead on the beam's middle, every pixel is its white core.)
            out.beam = { ...win.colourAt(mid, 22), slots: lit.length, core: lit[0]?.core.scale.x, edge: lit[1]?.core.scale.x, material: lit[0]?.core.material === fx.beamCoreMatProjector };
          }
        }
      }
      view.render();
      out.gl = view.renderer.getContext().getError();
      out.time = sim.time;
      return out;
    });
    expect(errors).toEqual([]);
    expect(seen.gl).toBe(0);
    expect(seen.hdr).toBe(bloom);
    expect(seen.tracersForMacs).toBe(0);
    expect(seen.missilePointsForSigned).toBe(0);
    expect(seen.peakSprites).toBeGreaterThan(40);
    expect(seen.peakBars).toBeGreaterThan(40);
    // A MAC and a projector were seen (and so heard) to charge.
    expect(seen.charging).toBeGreaterThanOrEqual(4);
    // The MAC round: white-hot at its brightest, and about it more red than green, more green than blue (orange).
    expect(seen.mac?.onScreen).toBe(true);
    expect(Math.min(...seen.mac.bright)).toBeGreaterThan(170);
    expect(seen.mac.mean[0]).toBeGreaterThan(seen.mac.mean[1] + 8);
    expect(seen.mac.mean[1]).toBeGreaterThan(seen.mac.mean[2] + 8);
    // The plasma torpedo: red before blue before green (red to magenta), with a white-hot heart.
    expect(seen.torpedo?.onScreen).toBe(true);
    // By ten levels, not twenty: the bolt swells and fades, and at its brightest with bloom on its glow is nearly
    // white (red 239, blue 222 measured on the merged tree, where the first torpedo is caught at another moment).
    expect(seen.torpedo.mean[0]).toBeGreaterThan(seen.torpedo.mean[2] + 10);
    expect(seen.torpedo.mean[2]).toBeGreaterThan(seen.torpedo.mean[1] + 10);
    expect(Math.min(...seen.torpedo.bright)).toBeGreaterThan(150);
    // An Archer's motor: a bright point, near white (no channel far from the others).
    expect(seen.archer?.onScreen).toBe(true);
    expect(Math.min(...seen.archer.bright)).toBeGreaterThan(120);
    expect(Math.max(...seen.archer.bright) - Math.min(...seen.archer.bright)).toBeLessThan(90);
    // The projector: two layers of the pool, its own material, three times a Thanix stream's core and more; and
    // in the picture, bright, with blue over red over green about a near-white core.
    expect(seen.beam).toBeDefined();
    expect(seen.beam.slots).toBe(2);
    expect(seen.beam.material).toBe(true);
    expect(seen.beam.core).toBeGreaterThan(0.045 * 3);
    expect(seen.beam.edge).toBeGreaterThan(seen.beam.core * 3);
    expect(seen.beam.mean[2]).toBeGreaterThan(seen.beam.mean[1] + 20);
    expect(seen.beam.mean[2]).toBeGreaterThanOrEqual(seen.beam.mean[0]);
    expect(Math.min(...seen.beam.bright)).toBeGreaterThan(190);
    // Not blown out: with a beam across the picture, under a twentieth of it is white.
    for (const shot of [seen.mac, seen.torpedo, seen.archer, seen.beam]) expect(shot.white).toBeLessThan(0.05);
    // A Covenant hull's shield answered as an energy shield and never as a kinetic barrier; a UNSC hull has neither.
    expect(seen.shield).toBeGreaterThanOrEqual(1);
    expect(seen.kineticShells).toBe(0);
  });
}

test('the Javelin\'s ripple, the overload torpedo, and (on weapons made for the test) a pulse laser and a plasma cannon are drawn as their own', async ({ page }) => {
  test.slow();
  // The Alliance's Javelin frigates and Cerberus's Nemesis frigates fight each other: both signatures are Mass Effect's own navies'.
  const errors = await stage(page, fleets('alliance', { alliance_frigate_javelin: 4 }, 'cerberus', { cerberus_nemesis: 4 }, 16), false);
  const own = await page.evaluate(() => {
    const b = window.reaperwar.battle, sim = b.sim, fx = b.view.effects, win = window as any;
    const fired: any[] = [], previous = sim.onEvent; sim.onEvent = (e: any) => { previous?.(e); if (e.type === 'weapon_fired') fired.push(e); };
    const out = { javelins: 0, javelinPoints: 0, overloads: 0, arcs: 0, ripple: [] as number[], impacts: 0, kineticShells: 0 };
    for (let i = 0; i < 20 * 30 && !sim.finished; i++) {
      win.tick();
      const javelins = sim.missiles.filter((m: any) => m.alive && m.weapon.signature === 'javelin').length, overloads = sim.missiles.filter((m: any) => m.alive && m.weapon.signature === 'overload').length;
      out.javelins = Math.max(out.javelins, javelins); out.overloads = Math.max(out.overloads, overloads);
      // A javelin is drawn as the torpedo it is; an overload torpedo as a core with three arcs.
      if (javelins && !overloads) out.javelinPoints = Math.max(out.javelinPoints, fx.missileMesh.count === sim.missiles.filter((m: any) => m.alive && m.weapon.signature !== 'overload').length ? javelins : 0);
      if (overloads) out.arcs = Math.max(out.arcs, fx.signatureBars / overloads);
      fx.barriers.group.traverse((o: any) => { if (o.material?.uniforms?.energy && o.visible && o.material.uniforms.energy.value === 0) out.kineticShells = 1; });
    }
    // The ripple: one rack's tubes fire one after another, four tenths of a second apart.
    const rack = fired.filter((e) => e.weaponId === 'javelin_rack'), first = rack[0];
    out.ripple = rack.filter((e) => e.shipId === first?.shipId && e.weaponIndex === first?.weaponIndex).slice(0, 6).map((e) => +(e.t - first.t).toFixed(2));
    out.impacts = sim.events.filter((e: any) => e.type === 'projectile_impact' && e.weaponId === 'cerberus_overload_torpedo').length;
    return out;
  });
  expect(errors).toEqual([]);
  expect(own.javelins).toBeGreaterThanOrEqual(6);
  expect(own.javelinPoints).toBeGreaterThanOrEqual(1);
  expect(own.ripple.length).toBeGreaterThanOrEqual(4);
  for (let i = 1; i < own.ripple.length && own.ripple[i] < 3; i++) expect(own.ripple[i] - own.ripple[i - 1]).toBeGreaterThan(0.2);
  expect(own.overloads).toBeGreaterThanOrEqual(2);
  expect(own.arcs).toBe(3);
  expect(own.impacts).toBeGreaterThanOrEqual(1);
  // These are Mass Effect's own navies: their barriers are still kinetic barriers.
  expect(own.kineticShells).toBe(1);

  // No catalogue weapon in this checkout carries these two: the Covenant's defensive battery and half its plasma
  // banks are given them for the test, in this page only.
  const errors2 = await stage(page, HALO, false);
  const made = await page.evaluate(() => {
    const b = window.reaperwar.battle, sim = b.sim, view = b.view, fx = view.effects, win = window as any;
    for (const s of sim.ships) for (const w of s.weapons) {
      if (s.faction !== 'covenant') continue;
      if (w.def.id === 'crossover_point_defence') w.def = { ...w.def, signature: 'pulse_laser' };
      // The banks of one side only: the other side's torpedoes still fly, for the UNSC's own point defence to fire on.
      if (w.def.id === 'covenant_plasma_torpedo' && w.offset.x > 0) { w.def = { ...w.def, kind: 'mass_accelerator', damageType: 'kinetic', signature: 'plasma_cannon', damage: 320, cooldown: 1.4, projectileSpeed: 12, range: 60, magazine: undefined }; w.ammo = undefined; }
    }
    view.ownPdCounted = -1;
    const out = { bolts: 0, boltSprites: 0, tracers: 0, pulses: 0, traces: 0, tracesOfOthers: 0, bolt: undefined as any, splash: 0 };
    for (let i = 0; i < 20 * 22 && !sim.finished; i++) {
      const before = sim.events.length;
      win.tick();
      const bolts = sim.projectiles.filter((p: any) => p.weapon.signature === 'plasma_cannon');
      out.bolts = Math.max(out.bolts, bolts.length); out.tracers = Math.max(out.tracers, fx.tracerMesh.count);
      if (bolts.length && !sim.missiles.length && !sim.projectiles.some((p: any) => p.weapon.signature === 'mac')) out.boltSprites = Math.max(out.boltSprites, fx.signatureSprites / bolts.length);
      // A pulse laser's shot: the view was asked to draw it crossing (a pulse is kept in the ring), and the
      // simulation's own trace of that shot is not drawn as a GARDIAN laser's is.
      const shots = sim.events.slice(before).filter((e: any) => e.type === 'weapon_fired' && sim.getShip(e.shipId)?.weapons[e.weaponIndex]?.def.signature === 'pulse_laser').length;
      if (shots) { let live = 0; for (let o = 7; o < fx.pulses.length; o += 9) if (fx.pulses[o] > 0) live++; out.pulses = Math.max(out.pulses, live); }
      const covenantTraces = sim.flashes.filter((f: any) => sim.ships.some((s: any) => s.faction === 'covenant' && Math.hypot(f.from.x - s.pos.x, f.from.y - s.pos.y, f.from.z - s.pos.z) < s.lengthKm * 0.6)).length;
      if (covenantTraces && covenantTraces === sim.flashes.length) out.traces = Math.max(out.traces, fx.pdGeometry.drawRange.count);
      if (sim.flashes.length > covenantTraces) out.tracesOfOthers = Math.max(out.tracesOfOthers, fx.pdGeometry.drawRange.count);
      if (bolts.length && !out.bolt) {
        const p = bolts[0], at = { x: p.pos.x + p.vel.x * 0.05, y: p.pos.y + p.vel.y * 0.05, z: p.pos.z + p.vel.z * 0.05 };
        win.lookAt(at, 8, Math.atan2(p.vel.x, p.vel.z) + 1.4);
        out.bolt = win.colourAt(at, 34);
      }
      out.splash += sim.events.slice(before).filter((e: any) => e.type === 'projectile_impact' && e.weaponId === 'covenant_plasma_torpedo' && e.hullDamage > 0).length;
    }
    return out;
  });
  expect(errors2).toEqual([]);
  expect(made.bolts).toBeGreaterThanOrEqual(2);
  expect(made.tracers).toBe(0);
  expect(made.boltSprites).toBeGreaterThanOrEqual(6);
  expect(made.splash).toBeGreaterThanOrEqual(1);
  // The bolt in the picture: blue before red before green, bright at its heart.
  expect(made.bolt?.onScreen).toBe(true);
  expect(made.bolt.mean[2]).toBeGreaterThan(made.bolt.mean[0] + 15);
  expect(made.bolt.mean[0]).toBeGreaterThanOrEqual(made.bolt.mean[1]);
  expect(Math.min(...made.bolt.bright)).toBeGreaterThan(130);
  expect(made.pulses).toBeGreaterThanOrEqual(1);
  expect(made.traces).toBe(0);
  // The UNSC's own defensive battery carries no signature, and its traces are drawn as they were.
  expect(made.tracesOfOthers).toBeGreaterThan(0);
});

test('each signature\'s sound, rendered by the browser and measured, is its own and not the Mass Effect sound it replaced', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await expect(page.locator('[data-menu="quick-battle"]')).toBeVisible();
  const m = await page.evaluate(async () => {
    const a = window.apexAudio, out: Record<string, any> = {};
    const ids = [...a.SIGNATURE_SOUNDS, 'ma_large', 'ma_small', 'thanix', 'gardian', 'torpedo', 'impact_hull', 'impact_barrier', 'barrier_down'];
    for (const id of ids) out[id] = a.measureSound(await a.renderSound(id, 7, 2), 44100);
    out.projector_long = a.measureSound(await a.renderSound('projector_fire', 7, 3.2), 44100);
    return out;
  });
  for (const id of Object.keys(m)) { expect(m[id].peak, id).toBeGreaterThan(0.005); expect(m[id].peak, id).toBeLessThan(1.5); expect(Number.isFinite(m[id].centroid), id).toBe(true); }
  // Measured here on 18 Dec 2026 (duration to −40 dB, centre of the spectrum, starts):
  //   mac_fire 2.4 s, 66 Hz        ma_large 1.3 s, 114 Hz       mac_fire_heavy 3.2 s, 51 Hz
  //   projector_fire 2.8 s held    thanix 1.4 s dying           pulse_laser 0.13 s, 9.1 kHz, 3 starts   gardian 3.0 kHz, 1 start
  //   archer_launch 3 starts       torpedo 1 start              mac_impact 1.7 kHz   impact_hull 0.3 kHz
  // A MAC: longer, lower and louder than a Mass Effect main gun; the heavy gun longer and lower again.
  expect(m.mac_fire.duration).toBeGreaterThan(m.ma_large.duration * 1.5);
  expect(m.mac_fire.centroid).toBeLessThan(m.ma_large.centroid * 0.8);
  expect(m.mac_fire.peak).toBeGreaterThan(m.ma_large.peak * 1.8);
  expect(m.mac_fire.low).toBeGreaterThan(0.9);
  expect(m.mac_fire_heavy.duration).toBeGreaterThan(m.mac_fire.duration * 1.2);
  expect(m.mac_fire_heavy.centroid).toBeLessThan(m.mac_fire.centroid);
  // Its strike rings high where a hull struck by a Mass Effect round thuds.
  expect(m.mac_impact.centroid).toBeGreaterThan(m.impact_hull.centroid * 3);
  // The charges swell: they are loudest at their end, and a projector's is the higher.
  expect(m.mac_charge.attack).toBeGreaterThan(0.35);
  expect(m.projector_charge.attack).toBeGreaterThan(0.5);
  expect(m.projector_charge.centroid).toBeGreaterThan(m.mac_charge.centroid * 1.4);
  // A projector holds where a Thanix stream dies away, for as long as its beam holds, and then stops.
  expect(m.projector_fire.sustain).toBeGreaterThan(m.thanix.sustain * 1.6);
  expect(m.projector_long.duration - m.projector_fire.duration).toBeGreaterThan(0.9);
  expect(m.projector_long.duration - m.projector_fire.duration).toBeLessThan(1.5);
  expect(m.projector_fire.duration).toBeLessThan(2 + 1.2);
  // A pulse laser: three cracks, three times as high as a GARDIAN laser's chirp, and short.
  expect(m.pulse_laser.onsets).toBe(3);
  expect(m.gardian.onsets).toBe(1);
  expect(m.pulse_laser.centroid).toBeGreaterThan(m.gardian.centroid * 2);
  expect(m.pulse_laser.duration).toBeLessThan(0.3);
  expect(m.pulse_laser.high).toBeGreaterThan(0.95);
  // Archers leave three at a time; a Mass Effect torpedo leaves once. A javelin: the thud, then the motor.
  expect(m.archer_launch.onsets).toBe(3);
  expect(m.torpedo.onsets).toBe(1);
  expect(m.javelin_launch.onsets).toBe(2);
  // A plasma torpedo's launch swells (a torpedo's is struck), and plasma's strike is low and long.
  expect(m.plasma_torpedo_launch.attack).toBeGreaterThan(0.3);
  expect(m.torpedo.attack).toBeLessThan(0.1);
  expect(m.plasma_impact.duration).toBeGreaterThan(1.1);
  expect(m.plasma_impact.low).toBeGreaterThan(0.7);
  // A plasma cannon is a thump under a hiss: it has both ends of the spectrum, where a light gun has one.
  expect(m.plasma_cannon.high).toBeGreaterThan(m.ma_small.high * 2);
  expect(m.plasma_cannon.low).toBeGreaterThan(0.3);
  // An overload strike crackles: many starts, most of it above 2 kHz. Its launch is a snap, over in half a second.
  expect(m.overload_impact.onsets).toBeGreaterThanOrEqual(5);
  expect(m.overload_impact.high).toBeGreaterThan(0.5);
  expect(m.overload_launch.duration).toBeLessThan(0.6);
  // An energy shield is lower by far than a kinetic barrier, struck or failing.
  expect(m.shield_hit.centroid).toBeLessThan(m.impact_barrier.centroid * 0.5);
  expect(m.shield_down.centroid).toBeLessThan(m.barrier_down.centroid * 0.6);
});

test('in a battle the UNSC and the Covenant are heard as themselves, and a Mass Effect battle is heard and drawn as it was', async ({ page }) => {
  test.slow();
  const errors = await stage(page, HALO, false);
  const record = () => page.evaluate(() => {
    const b = window.reaperwar.battle, played: Record<string, number> = {}, holds: number[] = [];
    window.apexAudio.audio.play = (id: string, _d: number, _i: number, _p: number, hold: number) => { played[id] = (played[id] ?? 0) + 1; if (id === 'projector_fire') holds.push(hold); };
    let sprites = 0, bars = 0;
    for (let i = 0; i < 20 * 26 && !b.sim.finished; i++) { (window as any).tick(); sprites = Math.max(sprites, b.view.effects.signatureSprites); bars = Math.max(bars, b.view.effects.signatureBars); }
    return { played, holds, sprites, bars };
  });
  const halo = await record();
  expect(errors).toEqual([]);
  for (const id of ['mac_fire', 'mac_charge', 'archer_launch', 'plasma_torpedo_launch', 'projector_fire', 'projector_charge', 'shield_hit']) expect(halo.played[id] ?? 0, id).toBeGreaterThanOrEqual(1);
  // A beam's sound holds as long as its beam: the battlecruiser's projector holds two seconds.
  expect(halo.holds.every((h) => h === 2)).toBe(true);
  // None of the Mass Effect sounds these weapons used to make.
  for (const id of ['ma_large', 'thanix', 'torpedo', 'impact_barrier', 'barrier_down', 'rail_fire']) expect(halo.played[id] ?? 0, id).toBe(0);

  const errors2 = await stage(page, fleets('alliance', { alliance_cruiser: 4, alliance_frigate: 3 }, 'turian', { turian_cruiser: 3, turian_frigate: 3 }, 24), false);
  const me = await record();
  expect(errors2).toEqual([]);
  const signature = ['mac_charge', 'mac_fire', 'mac_fire_heavy', 'mac_impact', 'archer_launch', 'plasma_torpedo_launch', 'plasma_impact', 'plasma_cannon', 'pulse_laser', 'projector_charge', 'projector_fire',
    'javelin_launch', 'overload_launch', 'overload_impact', 'shield_hit', 'shield_down'];
  for (const id of signature) expect(me.played[id] ?? 0, id).toBe(0);
  expect((me.played.ma_large ?? 0) + (me.played.ma_small ?? 0)).toBeGreaterThan(5);
  expect(me.sprites).toBe(0);
  expect(me.bars).toBe(0);
});
