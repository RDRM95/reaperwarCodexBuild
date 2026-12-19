import { expect, test, type Page } from '@playwright/test';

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
  await expect(page.locator('[data-system="map"]')).toBeHidden();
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
