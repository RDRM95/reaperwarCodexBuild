import { expect as base, test, type Page } from '@playwright/test';
// Every wait for something to appear or go has half a minute, not the default five seconds: these battles build
// whole scenes between steps, and the machine the checks run on is several times slower than a desk (21 Dec 2026).
const expect = base.configure({ timeout: 30_000 });

/**
 * The owner, 18 Dec 2026: "system wide battle with correct scale but easy navigation and zoom out ... homeworld 2";
 * then "begin".
 *
 * In the real game: the Sol battle starts at Earth; N opens the map of the whole system at its true scale; a fleet
 * is chosen and sent to another place, spins up, crosses and arrives; the player goes down into another place's
 * battle and comes back; the Reapers arrive through the relay; and when a side has nothing left the map says so.
 */
declare global { interface Window { reaperwar: any } } // eslint-disable-line @typescript-eslint/no-explicit-any

const sys = (page: Page) => page.evaluate(() => {
  const s = window.reaperwar.system, where = (id: string) => { const w = s.fleets.get(id)?.where; return w ? `${w.state}${w.state === 'present' ? `:${w.site}` : w.state === 'crossing' ? `:${w.to}` : ''}` : 'none'; };
  return { time: s.time as number, sites: [...s.sites].sort() as string[], fifth: where('fifth'), vanguard: where('vanguard'), result: s.result?.winner as string | undefined,
    here: window.reaperwar.battle?.system?.site as string | undefined, map: !!window.reaperwar.systemMap?.open };
});
/** Advance the whole system by some seconds of its own time, at once. */
const advance = (page: Page, seconds: number) => page.evaluate((secs) => {
  const s = window.reaperwar.system, b = window.reaperwar.battle, was = b.paused;
  b.paused = true;
  const until = s.time + secs;
  while (s.time < until && !s.result) s.step();
  b.paused = was;
}, seconds);

test('the Sol battle: the system map, a fleet sent across the system, other places, and the end', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.click('[data-menu="sol-system-battle"]');
  await page.click('[data-sol="sol_system"]');
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });

  // 1. It starts at Earth, with every place that has a fleet being fought as its own battle.
  const start = await sys(page);
  expect(start.here).toBe('earth');
  expect(start.sites).toEqual(['charon', 'earth', 'jupiter', 'luna', 'mars', 'saturn']);
  expect(start.fifth).toBe('present:jupiter');
  expect(start.vanguard).toBe('awaited');
  await expect(page.locator('[data-action="system-map"]')).toBeVisible();
  // Earth is under the fighting at its true size: a sphere of 63,710 units.
  const planet = await page.evaluate(() => { const p = window.reaperwar.battle.view.env.planet; return p ? p.geometry.parameters.radius as number : 0; });
  expect(planet).toBeCloseTo(63_710, 0);

  // 2. N: the map of the whole system. Every place is listed and drawn; Earth and Luna are one mark at this scale.
  await page.keyboard.press('n');
  await expect(page.locator('[data-system="map"]')).toBeVisible();
  for (const site of ['charon', 'saturn', 'jupiter', 'mars', 'luna', 'earth']) await expect(page.locator(`[data-site="${site}"]`)).toBeVisible();
  await expect(page.locator('[data-site="earth"]')).toContainText('YOU ARE HERE');
  await expect(page.locator('[data-site="earth"]')).toContainText('OBJECTIVE');
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/map-whole-system.jpg', type: 'jpeg', quality: 82 });
  // The wheel zooms the map about the pointer, a long way: from the whole system down towards a planet.
  const scale = () => page.evaluate(() => window.reaperwar.systemMap.view.kmPerPx as number);
  const wide = await scale();
  const box = (await page.locator('[data-system="canvas"]').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -400);
  expect(await scale()).toBeLessThan(wide / 50);
  await page.click('[data-action="system-fit-earth"]');
  expect(await scale()).toBeLessThan(wide / 1000);
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/map-earth-and-luna.jpg', type: 'jpeg', quality: 82 });
  await page.click('[data-action="system-fit-inner"]');

  // 3. Choose the Fifth Fleet and send it to Earth: it spins up, is gone from Jupiter, crosses, and arrives.
  await expect(page.locator('[data-action="system-send-earth"]')).toBeDisabled();
  await page.click('[data-fleet="fifth"]');
  await expect(page.locator('[data-action="system-send-earth"]')).toBeEnabled();
  await expect(page.locator('[data-action="system-send-earth"]')).toContainText('Send Fifth Fleet');
  await page.click('[data-action="system-send-earth"]');
  await expect(page.locator('[data-fleet="fifth"]')).toContainText('leaving for Earth orbit');
  // It can be held back while it spins up, and sent again.
  await page.click('[data-action="system-hold-fifth"]');
  await expect(page.locator('[data-fleet="fifth"]')).not.toContainText('leaving');
  await page.click('[data-action="system-send-earth"]');
  await advance(page, 9);
  expect((await sys(page)).fifth).toBe('crossing:earth');
  await expect(page.locator('[data-fleet="fifth"]')).toContainText('crossing to Earth orbit');
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/map-crossing.jpg', type: 'jpeg', quality: 82 });
  await advance(page, 40);
  const arrived = await sys(page);
  expect(arrived.fifth).toBe('present:earth');
  // By now the Reaper vanguard has come through the relay.
  expect(arrived.vanguard.startsWith('present') || arrived.vanguard.startsWith('crossing')).toBe(true);
  await expect(page.locator('[data-system="log"]')).toContainText(/arrived|left|spinning/);

  // 4. Go down into another place's battle and back: the camera is there, and the fleet that arrived at Earth is ours to command.
  await page.click('[data-action="system-view-mars"]');
  // The map fades away once the place has been built behind it: a minute for that on a slow machine (the default
  // five seconds were not enough on the test runner, 21 Dec 2026).
  await expect(page.locator('[data-system="map"]')).toBeHidden({ timeout: 60_000 });
  await expect.poll(async () => (await sys(page)).here, { timeout: 60_000 }).toBe('mars');
  const mars = await page.evaluate(() => { const b = window.reaperwar.battle; return { ships: b.sim.ships.filter((s: any) => s.alive && !s.escaped).length as number, planet: b.view.env.planet?.geometry.parameters.radius as number, fleets: b.playerFleetIds.length as number }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(mars.ships).toBeGreaterThan(5);
  expect(mars.planet).toBeCloseTo(33_900, 0);
  expect(mars.fleets).toBe(1);
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/site-mars.jpg', type: 'jpeg', quality: 82 });
  await page.keyboard.press('n');
  await expect(page.locator('[data-system="map"]')).toBeVisible();
  await page.click('[data-action="system-view-earth"]');
  await expect.poll(async () => (await sys(page)).here, { timeout: 60_000 }).toBe('earth');
  const earth = await page.evaluate(() => { const b = window.reaperwar.battle; return { fleets: b.playerFleetIds as string[], fifth: b.sim.ships.filter((s: any) => s.fleetId === 'fifth@1' && s.alive && !s.escaped && s.role !== 'fighter').length as number }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(earth.fleets).toContain('fifth@1');
  expect(earth.fifth).toBe(23);
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/site-earth.jpg', type: 'jpeg', quality: 82 });

  // 5. Fought to the end, the map opens by itself and says how it went.
  await advance(page, 1500);
  const end = await sys(page);
  expect(['A', 'B']).toContain(end.result);
  await expect(page.locator('[data-system="result"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-system="result"]')).toContainText(end.result === 'A' ? 'SOL HELD' : 'SOL LOST');
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/map-result.jpg', type: 'jpeg', quality: 82 });
  await page.click('[data-action="system-menu"]');
  await expect(page.locator('[data-menu="sol-system-battle"]')).toBeVisible();
  expect(await page.evaluate(() => !!window.reaperwar.system)).toBe(false);
  expect(errors).toEqual([]);
});

/**
 * The owner, 20 Dec 2026, on making the zoom one continuous move from a ship out to the whole system: "yes thats a
 * great idea".
 *
 * In the real game, with the wheel alone: out from Earth's ships to Earth's plot, on out into the system map
 * (which opens on Earth at its closest scale), out to the system; then in on Mars, down through the map's closest
 * scale into Mars's battle on its plot, and on in to Mars's ships. And out again, which opens the map on Mars.
 */
const zoom = (page: Page) => page.evaluate(() => {
  const a = window.reaperwar, b = a.battle, m = a.systemMap, rig = b.view.rig;
  return { site: b.system.site as string, distance: rig.distance as number, max: rig.zoomMax as number, blend: b.sensorsBlend as number, plot: b.sensorsOn as boolean,
    map: m.open as boolean, fade: m.fade as number, kmPerPx: m.view.kmPerPx as number };
});
const offCentre = (page: Page, site: string) => page.evaluate((id) => {
  const m = window.reaperwar.systemMap, p = m.screenOf(id), r = (document.querySelector('[data-system="canvas"]') as HTMLElement).getBoundingClientRect();
  return Math.hypot(p.x - (r.left + r.width / 2), p.y - (r.top + r.height / 2));
}, site);

test('one zoom: the wheel goes from a ship out to the whole system and in again to another place\'s ships', async ({ page }) => {
  // Twenty minutes: every step of it is a real turn of the wheel and a picture drawn, and on the test runner at its
  // slowest the whole took ten minutes and six seconds against a limit of ten (21 Dec 2026).
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.click('[data-menu="sol-system-battle"]');
  await page.click('[data-sol="sol_system"]');
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.mouse.move(640, 420);

  // 1. Out. The models give way to the place's plot, the camera reaches the edge of the place, and the wheel carries on into the map.
  let plotSeen = 0, edgeSeen = false;
  for (let i = 0; i < 200; i++) {
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(100);
    const z = await zoom(page);
    if (z.map) break;
    plotSeen = Math.max(plotSeen, z.blend);
    if (z.distance >= z.max * 0.999) edgeSeen = true;
  }
  expect((await zoom(page)).map).toBe(true);
  expect(plotSeen).toBeGreaterThan(0.9);
  expect(edgeSeen).toBe(true);
  // The map came up on Earth, at its closest scale or a turn or two of the wheel beyond it, and fades in over the battle.
  const opened = await zoom(page);
  expect(opened.site).toBe('earth');
  expect(opened.kmPerPx).toBeLessThan(8 * 4);
  expect(await offCentre(page, 'earth')).toBeLessThan(220);
  await expect.poll(async () => (await zoom(page)).fade, { timeout: 60_000 }).toBe(1);
  await expect(page.locator('[data-system="map"]')).toBeVisible();
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/zoom-out-of-earth.jpg', type: 'jpeg', quality: 82 });

  // 2. On out: the same wheel takes the map to the scale of the system.
  const box = (await page.locator('[data-system="canvas"]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
  await expect.poll(async () => (await zoom(page)).kmPerPx, { timeout: 30_000 }).toBeGreaterThan(1e6);

  // 3. In on Mars: the pointer on the place, the wheel turned in. The map closes on it to its closest scale, and
  // the next turns go down into Mars's battle.
  await page.click('[data-action="system-look-mars"]');
  let closest = Infinity;
  for (let i = 0; i < 200; i++) {
    const p = await page.evaluate(() => window.reaperwar.systemMap.screenOf('mars') as { x: number; y: number });
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(100);
    const z = await zoom(page);
    if (z.site === 'mars') break;
    closest = Math.min(closest, z.kmPerPx);
  }
  expect((await zoom(page)).site).toBe('mars');
  expect(closest).toBe(8);
  // It arrives on Mars's own plot, pulled right back, and the map clears from over it.
  await expect.poll(async () => { const z = await zoom(page); return z.plot && z.distance >= z.max * 0.95 && !z.map && z.fade === 0; }, { timeout: 90_000 }).toBe(true);
  await expect(page.locator('[data-system="map"]')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('[data-hud="sensors-key"]')).toBeVisible();
  await page.screenshot({ path: 'docs/apex/qa/sol-system-20261219/zoom-into-mars-plot.jpg', type: 'jpeg', quality: 82 });

  // 4. On in: the plot gives way to Mars's ships.
  await page.mouse.move(640, 420);
  for (let i = 0; i < 200; i++) {
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(100);
    if ((await zoom(page)).blend === 0) break;
  }
  const close = await zoom(page);
  expect(close.blend).toBe(0);
  expect(close.site).toBe('mars');
  expect(close.distance).toBeLessThan(close.max / 3);

  // 5. And out again from here: the map opens on Mars.
  for (let i = 0; i < 200; i++) {
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(100);
    if ((await zoom(page)).map) break;
  }
  expect((await zoom(page)).map).toBe(true);
  expect(await offCentre(page, 'mars')).toBeLessThan(220);
  // Wheeling in on the place it came from goes back down to the same battle, without building it again.
  await expect.poll(async () => (await zoom(page)).fade, { timeout: 60_000 }).toBe(1);
  const battle = await page.evaluate(() => { (window as any).__was = window.reaperwar.battle; return true; }); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(battle).toBe(true);
  await page.click('[data-action="system-look-mars"]');
  for (let i = 0; i < 200; i++) {
    const p = await page.evaluate(() => window.reaperwar.systemMap.screenOf('mars') as { x: number; y: number });
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(100);
    if (!(await zoom(page)).map) break;
  }
  expect((await zoom(page)).map).toBe(false);
  expect(await page.evaluate(() => (window as any).__was === window.reaperwar.battle)).toBe(true); // eslint-disable-line @typescript-eslint/no-explicit-any
  expect(errors).toEqual([]);
});
