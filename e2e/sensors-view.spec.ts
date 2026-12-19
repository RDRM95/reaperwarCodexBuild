import { expect, test, type Page } from '@playwright/test';

/**
 * The owner, 18 Dec 2026: "system wide battle with correct scale but easy navigation and zoom out, stellaris style?
 * or homeworld 2? i lean homeworld 2". This is the zoom out and the navigation, on the battles the game has: a
 * sensors view in the manner of Homeworld 2's sensors manager.
 *
 * In the real game: M pulls the camera back without a cut until every fleet is in the picture, drawn as a plot;
 * a click on a fleet's mark selects it; a right-click on open space orders the selection there and the simulation
 * carries the order out; the wheel passes continuously between the plot and the models; M again goes back to the
 * picture that was left; a double-click falls in at what was clicked.
 */
declare global { interface Window { reaperwar: any } } // eslint-disable-line @typescript-eslint/no-explicit-any

const state = (page: Page) => page.evaluate(() => {
  const b = window.reaperwar.battle, rig = b.view.rig;
  return { engaged: b.sensorsEngaged as boolean, on: b.sensorsOn as boolean, blend: b.sensorsBlend as number, mode: rig.mode as string, distance: rig.distance as number,
    focus: [rig.focus.x, rig.focus.y, rig.focus.z] as number[], selected: [...b.view.selectedIds] as string[], time: b.sim.time as number };
});
/** Wait until the camera has come to rest: its distance the same, to two parts in a thousand, 400 ms apart. */
const atRest = async (page: Page) => {
  await expect.poll(async () => {
    const a = (await state(page)).distance;
    await page.waitForTimeout(400);
    const b = (await state(page)).distance;
    return Math.abs(a - b) / Math.max(1, b);
  }, { timeout: 90_000 }).toBeLessThan(0.002);
};
/** Where each fleet's mark is on the screen, and whether every living warship projects inside the picture. */
const plot = (page: Page) => page.evaluate(() => {
  const b = window.reaperwar.battle, cam = b.view.rig.camera, canvas = document.querySelector('#battle-canvas') as HTMLCanvasElement, r = canvas.getBoundingClientRect();
  let outside = 0, ships = 0;
  const v = cam.position.clone();
  for (const s of b.sim.ships) {
    if (!s.alive || s.escaped || s.role === 'fighter') continue;
    ships++;
    v.set(s.pos.x * 10, s.pos.y * 10, s.pos.z * 10).project(cam);
    if (!(v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1)) outside++;
  }
  const marks = (b.overlay.fleetMarks as { fleetId: string; x: number; y: number }[]).map(m => ({ fleetId: m.fleetId, x: r.left + m.x, y: r.top + m.y, ours: b.playerFleetIds.includes(m.fleetId) as boolean }));
  return { ships, outside, marks, width: r.width, height: r.height, left: r.left, top: r.top };
});

for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
  test(`the sensors view at ${size.width}x${size.height}: pull back to a plot, select, order, zoom through, and return`, async ({ page }) => {
    // Ten minutes: every step below waits for the game to show what it should, however slowly it is drawn.
    test.setTimeout(600_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await page.goto('/');
    await page.click('[data-menu="quick-battle"]');
    await page.click('[data-action="launch"]');
    await expect(page.locator('[data-action="pause"]')).toBeVisible();
    await page.waitForTimeout(1500);
    const before = await state(page);
    expect(before.on).toBe(false);
    expect(before.blend).toBe(0);

    // 1. M: the camera pulls back without a cut (the blend passes through the middle) and the plot takes over.
    await page.keyboard.press('m');
    const rising: number[] = [];
    // (Waits here are long: a hosted runner draws a 1920x1080 picture in software at a frame or two a second, and
    // the pull back takes as many frames there as anywhere.)
    await expect.poll(async () => { const s = await state(page); rising.push(s.blend); return s.on && s.blend > 0.9; }, { timeout: 90_000, intervals: [100] }).toBe(true);
    await atRest(page);
    expect(rising.some(b => b > 0.02 && b < 0.98)).toBe(true);
    const inView = await state(page);
    expect(inView.engaged).toBe(true);
    // The opening tactical picture is already a wide one: the pull back is by a tenth or more, not by multiples.
    expect(inView.distance).toBeGreaterThan(before.distance * 1.05);
    await expect(page.locator('[data-hud="sensors-key"]')).toBeVisible();
    // Every warship of both sides is in the picture, and each fleet has its mark.
    const seen = await plot(page);
    expect(seen.ships).toBeGreaterThan(20);
    expect(seen.outside).toBe(0);
    expect(seen.marks.filter(m => m.ours).length).toBeGreaterThanOrEqual(1);
    expect(seen.marks.filter(m => !m.ours).length).toBeGreaterThanOrEqual(1);
    await page.screenshot({ path: `docs/apex/qa/sensors-20261218/sensors-${size.width}.jpg`, type: 'jpeg', quality: 82 });
    // The simulation has kept running.
    await expect.poll(async () => (await state(page)).time, { timeout: 60_000 }).toBeGreaterThan(inView.time + 0.5);

    // 2. A click on our fleet's mark selects the fleet.
    // (Read afresh: the fleets have moved while the clock was watched.)
    const ours = (await plot(page)).marks.find(m => m.ours)!;
    await page.mouse.click(ours.x, ours.y);
    await expect.poll(async () => (await state(page)).selected.length, { timeout: 30_000 }).toBeGreaterThan(5);

    // 3. A right-click on open space orders the selection there, and the simulation carries it out.
    const target = await page.evaluate(() => {
      const b = window.reaperwar.battle, canvas = document.querySelector('#battle-canvas') as HTMLCanvasElement, r = canvas.getBoundingClientRect();
      // Open space: a place on the picture with no ship and no mark under it, to the side of our fleet.
      for (const [fx, fy] of [[0.3, 0.55], [0.22, 0.6], [0.4, 0.75], [0.6, 0.72], [0.3, 0.4]]) {
        const x = r.width * fx, y = r.height * fy;
        if (b.view.pick(x, y, r.width, r.height) || b.overlay.fleetMarkAt(x, y, 30)) continue;
        const el = document.elementFromPoint(r.left + x, r.top + y);
        if (el !== canvas && el?.id !== 'overlay-canvas') continue;
        const p = b.view.pointOnLevel(x, y, r.width, r.height, 0);
        if (p) return { x: r.left + x, y: r.top + y, point: p };
      }
      return undefined;
    });
    expect(target).toBeTruthy();
    await page.mouse.move(target!.x, target!.y);
    // The move disc is laid under the pointer before the order is given.
    await expect.poll(() => page.evaluate(() => !!window.reaperwar.battle.overlay.plot?.move), { timeout: 30_000 }).toBe(true);
    await page.mouse.click(target!.x, target!.y, { button: 'right' });
    const ordered = await page.evaluate(() => { const b = window.reaperwar.battle, f = b.sim.fleets.get(b.playerFleetIds[0]); return { order: f.orders.order as string, position: f.orders.position as { x: number; z: number } | undefined }; });
    expect(ordered.order).toBe('defend_position');
    expect(ordered.position).toBeTruthy();
    const moved = await page.evaluate((point) => {
      const b = window.reaperwar.battle, sim = b.sim, id = b.playerFleetIds[0];
      const mid = () => { const s = sim.ships.filter((x: any) => x.fleetId === id && x.alive && x.role !== 'fighter'); return { x: s.reduce((a: number, x: any) => a + x.pos.x, 0) / s.length, z: s.reduce((a: number, x: any) => a + x.pos.z, 0) / s.length }; }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const was = mid(), far = Math.hypot(was.x - point.x, was.z - point.z);
      b.paused = true;
      for (let i = 0; i < 400 && !sim.finished; i++) sim.step();
      const now = mid();
      b.paused = false;
      return { before: far, after: Math.hypot(now.x - point.x, now.z - point.z) };
    }, target!.point);
    expect(moved.after).toBeLessThan(moved.before - 1);

    // 4. The wheel passes continuously from the plot to the models: the blend falls through the middle, not at a cut.
    await page.mouse.move(size.width * 0.3, size.height * 0.6);
    const falling: number[] = [];
    for (let i = 0; i < 200; i++) {
      await page.mouse.wheel(0, -50);
      await page.waitForTimeout(60);
      const s = await state(page);
      falling.push(s.blend);
      if (s.blend === 0 && i > 3) break;
    }
    await expect.poll(async () => { const b = (await state(page)).blend; falling.push(b); return b; }, { timeout: 60_000 }).toBe(0);
    expect(falling.filter(b => b > 0.05 && b < 0.95).length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < falling.length; i++) expect(falling[i]).toBeLessThanOrEqual(falling[i - 1] + 0.05);
    expect((await state(page)).on).toBe(false);
    // And back out by the wheel alone: the plot returns.
    for (let i = 0; i < 60 && !(await state(page)).on; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(80); }
    await expect.poll(async () => (await state(page)).on, { timeout: 60_000 }).toBe(true);

    // 5. A double-click on an enemy fleet's mark falls in at that fleet: the tactical camera, close, on it.
    await atRest(page);
    const again = await plot(page);
    const theirs = again.marks.find(m => !m.ours)!;
    await page.mouse.dblclick(theirs.x, theirs.y);
    await expect.poll(async () => (await state(page)).blend, { timeout: 90_000 }).toBe(0);
    await atRest(page);
    const fell = await state(page);
    expect(fell.on).toBe(false);
    expect(fell.engaged).toBe(false);
    expect(fell.mode).toBe('tactical');
    // It is looking at that fleet, from where the fleet fills the frame. That is not always nearer than the whole
    // battle's view: the quick battle's seed is drawn afresh, and over three battles at 1920x1080 it was 0.73, 0.93
    // and 1.02 of it (a widely spread fleet). So no distance is asked for, only where the camera looks.
    const off = await page.evaluate((fleetId) => {
      const b = window.reaperwar.battle, rig = b.view.rig, ships = b.sim.ships.filter((s: any) => s.fleetId === fleetId && s.alive); // eslint-disable-line @typescript-eslint/no-explicit-any
      const mid = [0, 1, 2].map(i => ships.reduce((a: number, s: any) => a + [s.pos.x, s.pos.y, s.pos.z][i] * 10, 0) / ships.length); // eslint-disable-line @typescript-eslint/no-explicit-any
      return Math.hypot(rig.focus.x - mid[0], rig.focus.y - mid[1], rig.focus.z - mid[2]) / rig.distance;
    }, theirs.fleetId);
    expect(off).toBeLessThan(0.35);

    // 6. M and M again: out, and back to the picture that was left (read once the fall in has come to rest).
    await atRest(page);
    const left = await state(page);
    await page.keyboard.press('m');
    await expect.poll(async () => (await state(page)).on, { timeout: 90_000 }).toBe(true);
    await page.keyboard.press('m');
    await expect.poll(async () => (await state(page)).blend, { timeout: 90_000 }).toBe(0);
    // The camera comes to rest where it was (the plot is gone a little before the glide ends).
    await expect.poll(async () => { const now = await state(page); return Math.abs(now.distance - left.distance) / left.distance; }, { timeout: 60_000 }).toBeLessThan(0.05);
    const returned = await state(page);
    expect(returned.mode).toBe('tactical');
    await expect(page.locator('[data-hud="sensors-key"]')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
