import { expect as base, test } from '@playwright/test';
const expect = base.configure({ timeout: 30_000 });

/**
 * The owner, 21 Dec 2026: "need to fix, improve, and expand and polish formation systems, fleet unit numbers ease
 * of use"; "make realtime formation easier".
 *
 * In the real game, in a real browser: a fleet's numbers are set by a click in Custom Battle (a size, half and
 * double, a step either side of each number, the other side's strength); its formation is chosen with what it is
 * for written under it; and in the battle every formation is a button with its own picture, and F steps on.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { reaperwar: any } }

test('ship numbers by a click, formations with their pictures, and F to change formation in a fight', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('boot')!).opacity === '0');
  await page.locator('[data-menu="custom-battle"]').click();
  const card = page.locator('[data-fleet-card="sideA"]');
  await expect(card).toBeVisible();
  const hulls = async (key: string) => Number((await page.locator(`[data-power="${key}"]`).first().textContent())!.split(' hulls')[0].replace(/,/g, ''));
  const count = async (id: string) => Number(await page.locator(`[data-count="sideA:${id}"]`).inputValue());

  // A size at a stroke, in the fleet's own proportions: about thirty hulls, every kind it had still in it.
  const before = await hulls('sideA');
  expect(before).toBeGreaterThan(40);
  await page.locator('[data-size="sideA:30"]').click();
  const squadron = await hulls('sideA');
  expect(squadron).toBeGreaterThanOrEqual(27);
  expect(squadron).toBeLessThanOrEqual(33);
  expect(await count('alliance_dreadnought')).toBeGreaterThanOrEqual(1);
  expect(await count('alliance_frigate')).toBeGreaterThan(await count('alliance_cruiser'));
  // Double, and half again.
  await page.locator('[data-scale="sideA:double"]').click();
  expect(await hulls('sideA')).toBeGreaterThanOrEqual(squadron * 2 - 3);
  await page.locator('[data-scale="sideA:half"]').click();
  expect(Math.abs((await hulls('sideA')) - squadron)).toBeLessThanOrEqual(3);
  // One more, five more, one fewer.
  const cruisers = await count('alliance_cruiser');
  await page.locator('[data-step="sideA:alliance_cruiser:+"]').click();
  await page.locator('[data-step="sideA:alliance_cruiser:+"]').click({ modifiers: ['Shift'] });
  await page.locator('[data-step="sideA:alliance_cruiser:-"]').click();
  expect(await count('alliance_cruiser')).toBe(cruisers + 5);
  // As strong as the other side.
  const power = async (key: string) => Number((await page.locator(`[data-power="${key}"]`).first().textContent())!.split('· ')[1].replace(/[^0-9]/g, ''));
  await page.locator('[data-scale="sideA:match"]').click();
  const mine = await power('A'), theirs = await power('B');
  expect(Math.abs(mine - theirs) / theirs).toBeLessThan(0.15);
  // Cleared, and given a size from nothing: its navy's usual fleet at that size.
  await page.locator('[data-scale="sideA:clear"]').click();
  expect(await hulls('sideA')).toBe(0);
  await page.locator('[data-size="sideA:10"]').click();
  expect(await hulls('sideA')).toBeGreaterThanOrEqual(8);
  expect(await hulls('sideA')).toBeLessThanOrEqual(13);
  await page.locator('[data-size="sideA:30"]').click();

  // A formation is chosen with what it is for under it; all ten are offered.
  const select = page.locator('[data-formation-select="sideA"]');
  expect(await select.locator('option').count()).toBe(10);
  await select.selectOption('wall');
  await expect(page.locator('[data-formation-note="sideA"]')).toContainText('every gun bears');
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/05-custom-battle-numbers.png' });

  await page.locator('[data-action="launch-custom"]').click();
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => { window.reaperwar.battle.paused = true; });
  // In the battle: ten buttons, each a picture of eighteen ships, the fleet's own lit.
  const strip = page.locator('[data-hud="formations"]');
  await expect(strip.locator('[data-formation]')).toHaveCount(10);
  expect(await strip.locator('[data-formation="crescent"] circle').count()).toBe(18);
  await expect(strip.locator('[data-formation="wall"]')).toHaveClass(/active/);
  await expect(page.locator('[data-hud="formation-note"]')).toContainText('every gun bears');
  const formation = () => page.evaluate(() => [...window.reaperwar.battle.sim.fleets.values()].find((f: any) => f.spec.playerControlled).orders.formation as string);
  // The fleet stands as a wall: flat from front to back.
  const depth = () => page.evaluate(() => { const b = window.reaperwar.battle, f = [...b.sim.fleets.values()].find((x: any) => x.spec.playerControlled) as any; const z = b.sim.ships.filter((s: any) => s.fleetId === f.spec.id && s.role !== 'fighter').map((s: any) => s.slot.z); return Math.max(...z) - Math.min(...z); });
  const wall = await depth();
  // One click on a picture.
  await strip.locator('[data-formation="globe"]').click();
  expect(await formation()).toBe('globe');
  await expect(strip.locator('[data-formation="globe"]')).toHaveClass(/active/);
  await expect(page.locator('[data-hud="formation-note"]')).toContainText('no open flank');
  expect(await depth()).toBeGreaterThan(wall * 1.5);
  // F steps on to the next, Shift+F back.
  await page.keyboard.press('f');
  expect(await formation()).toBe('crescent');
  await page.keyboard.press('Shift+F');
  expect(await formation()).toBe('globe');
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/06-formation-buttons.png' });
  expect(errors).toEqual([]);
});
