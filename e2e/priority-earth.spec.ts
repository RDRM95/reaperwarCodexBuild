import { expect as base, test, type Page } from '@playwright/test';
// Every wait for something to appear or go has half a minute, not the default five seconds: these battles build
// whole scenes between steps, and the machine the checks run on is several times slower than a desk (21 Dec 2026).
const expect = base.configure({ timeout: 30_000 });

/**
 * The owner, 20 Dec 2026: "what else can we add, plan and add".
 *
 * "SOL — Priority: Earth" in the real game, from the menu to the result: the choice between the two battles for
 * Sol; the start at the relay with the Reapers holding Earth; the Crucible's readout on the battle's HUD and on
 * the system map; the Citadel in Earth's sky; the fleets and the Crucible sent to Earth; the docking counted; and
 * the result with what each side lost, by class and by place.
 */
const state = (page: Page) => page.evaluate(() => {
  const a = window.reaperwar, sys = a.system;
  return { site: a.battle?.system?.site as string | undefined, time: sys.time as number, goal: sys.goalSeconds as number, at: sys.goalShipAt() as string, result: sys.result?.winner as string | undefined, map: a.systemMap.open as boolean };
});

test('Priority: Earth: the Crucible is brought to the Citadel, and the result counts what it cost', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  // The two battles for Sol, and the way back from the choice.
  await page.click('[data-menu="sol-system-battle"]');
  await expect(page.locator('[data-sol="chooser"]')).toBeVisible();
  await expect(page.locator('[data-sol="sol_system"]')).toBeVisible();
  await expect(page.locator('[data-sol="sol_priority_earth"]')).toBeVisible();
  await page.click('[data-sol="back"]');
  await expect(page.locator('[data-sol="chooser"]')).toBeHidden({ timeout: 30_000 });
  await page.click('[data-menu="sol-system-battle"]');
  await page.click('[data-sol="sol_priority_earth"]');
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });

  // It opens at the relay, where the allied fleets are, with the Crucible not yet come.
  const start = await state(page);
  expect(start.site).toBe('charon');
  expect(start.at).toBe('awaited');
  await expect(page.locator('[data-hud="system-goal"]')).toBeVisible();
  await expect(page.locator('[data-hud="system-goal"]')).toContainText('CRUCIBLE NOT YET IN THE SYSTEM', { timeout: 30_000 });
  await page.screenshot({ path: 'docs/apex/qa/priority-earth-20261220/start-at-the-relay.jpg', type: 'jpeg', quality: 82 });

  // The map: the Reapers hold Earth, Luna and Mars; the Crucible's readout heads the panel.
  await page.keyboard.press('n');
  await expect(page.locator('[data-system="map"]')).toBeVisible();
  await expect(page.locator('[data-system="goal"]')).toContainText('CRUCIBLE');
  await expect(page.locator('[data-site="earth"]')).toContainText('ENEMY HELD');
  await expect(page.locator('[data-site="earth"]')).toContainText('Reapers over Earth');
  await expect(page.locator('[data-site="charon"]')).toContainText('Sword: Alliance fleets');
  await page.screenshot({ path: 'docs/apex/qa/priority-earth-20261220/map-at-the-start.jpg', type: 'jpeg', quality: 82 });

  // Send the first fleet by the panel, as a player does.
  await page.click('[data-fleet="sword_alliance"]');
  await page.click('[data-action="system-send-earth"]');
  expect(await page.evaluate(() => { const w = window.reaperwar.system.fleets.get('sword_alliance').where; return w.state === 'present' && w.to; })).toBe('earth');

  // The rest of the battle is run forward by stepping it, every allied fleet sent to Earth as it comes (the
  // orders the player would give), until the Crucible has been docking for a while.
  const forward = (untilGoal: number) => page.evaluate((untilGoal) => {
    const sys = window.reaperwar.system; let n = 0;
    while (!sys.result && sys.goalSeconds < untilGoal && n++ < 60_000) {
      if (sys.tick % 20 === 0) for (const f of sys.fleets.values()) if (f.spec.side === 'A' && f.where.state === 'present' && f.where.site !== 'earth' && f.where.leaveAt === undefined) sys.orderJump(f.spec.id, 'earth');
      sys.step();
    }
  }, untilGoal);
  await forward(25);
  const docking = await state(page);
  expect(docking.result).toBeUndefined();
  expect(docking.at).toBe('earth');
  expect(docking.goal).toBeGreaterThanOrEqual(25);
  await expect(page.locator('[data-system="goal"]')).toContainText('The Crucible is docking with the Citadel', { timeout: 30_000 });
  await page.screenshot({ path: 'docs/apex/qa/priority-earth-20261220/map-docking.jpg', type: 'jpeg', quality: 82 });

  // Down at Earth: the Citadel is in the sky, the Crucible is in the battle, and the HUD counts the docking.
  await page.click('[data-action="system-view-earth"]');
  await expect.poll(async () => (await state(page)).site, { timeout: 60_000 }).toBe('earth');
  await expect(page.locator('[data-hud="system-goal"]')).toContainText('DOCKING WITH THE CITADEL', { timeout: 30_000 });
  const scene = await page.evaluate(() => {
    const b = window.reaperwar.battle; let citadel = false;
    b.view.scene.traverse((o: { name: string }) => { if (o.name === 'citadel') citadel = true; });
    return { citadel, crucible: b.sim.ships.some((s: { classId: string; alive: boolean }) => s.classId === 'crucible' && s.alive) };
  });
  expect(scene).toEqual({ citadel: true, crucible: true });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'docs/apex/qa/priority-earth-20261220/earth-with-the-citadel.jpg', type: 'jpeg', quality: 82 });

  // To the end. Whichever way it goes, the result is shown over the map with each side's losses.
  await forward(1e9);
  const end = await state(page);
  expect(end.result === 'A' || end.result === 'B').toBe(true);
  const result = page.locator('[data-system="result"]');
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toContainText(end.result === 'A' ? 'THE CRUCIBLE FIRES' : 'THE CRUCIBLE IS LOST');
  await expect(result).toContainText('YOUR FLEETS');
  await expect(result).toContainText('THE ENEMY');
  const shown = await page.evaluate(() => {
    const sys = window.reaperwar.system, ours = sys.losses('A'), theirs = sys.losses('B');
    const read = (side: string) => Number(document.querySelector(`[data-losses="${side}"] [data-lost="ships"]`)?.textContent);
    return { ours: ours.ships, theirs: theirs.ships, shownOurs: read('ours'), shownTheirs: read('theirs') };
  });
  expect(shown.shownOurs).toBe(shown.ours);
  expect(shown.shownTheirs).toBe(shown.theirs);
  expect(shown.ours).toBeGreaterThan(0);
  await expect(page.locator('[data-losses="ours"]')).toContainText('Earth orbit');
  await page.screenshot({ path: 'docs/apex/qa/priority-earth-20261220/result.jpg', type: 'jpeg', quality: 82 });

  // The result can be put away to look at the map and brought back; then the menu.
  await page.click('[data-action="system-result-map"]');
  await expect(result).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('[data-system="result-note"]')).toBeVisible();
  await page.click('[data-action="system-result-show"]');
  await expect(result).toBeVisible();
  await page.click('[data-action="system-menu"]');
  await expect(page.locator('[data-menu="sol-system-battle"]')).toBeVisible();
  expect(errors).toEqual([]);
});
