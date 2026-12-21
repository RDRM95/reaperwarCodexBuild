import { expect as base, test } from '@playwright/test';
import { buildCustomBattle } from '../src/scenarios';
const expect = base.configure({ timeout: 30_000 });

/**
 * The owner, 21 Dec 2026: "the mega dreadnaughts take forever to arrive in battle, its space, mass effect tech ...
 * ftl jumps should appear so player can choose to traverse the distance faster, stay at sublight or wait (so they
 * can align formations)"; "dont like the hover and sit and shoot effect"; "reapers can one shot ships, improve and
 * expand effect".
 *
 * In the real game, in a real browser (software rendering: nobody sees a graphics card's picture here): a battle
 * begun a long way apart asks how to close; J spins the drives up and jumps the fleet, in formation, to outside
 * the enemy's guns; the enemy answers in its own time; ships in range are under way; and a ship a Reaper's gun
 * cuts down dies with the walked explosions. The battle is stepped by the test, not left to the clock.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { reaperwar: any } }

const far = (b: 'reaper' | 'turian') => buildCustomBattle({ seed: 5, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 260, maxDuration: 600,
  sideA: { faction: 'alliance', name: 'Fifth Fleet', formation: 'line_abreast', counts: { alliance_dreadnought: 3, alliance_cruiser: 6, alliance_frigate: 6 } },
  sideB: b === 'reaper' ? { faction: 'reaper', name: 'Reapers', formation: 'line_abreast', counts: { reaper_capital: 2, reaper_destroyer: 4 } }
    : { faction: 'turian', name: 'Hierarchy', formation: 'line_abreast', counts: { turian_dreadnought: 2, turian_cruiser: 6, turian_frigate: 6 } } });

/** Steps the battle `seconds` on, a picture drawn every half second of it. */
const step = (page: any, seconds: number) => page.evaluate((seconds: number) => new Promise<void>((resolve) => {
  const b = window.reaperwar.battle;
  let left = Math.round(seconds / 0.5);
  const go = () => { for (let k = 0; k < 10 && !b.sim.finished; k++) b.sim.step(); b.hud.refresh(); if (--left > 0) requestAnimationFrame(go); else requestAnimationFrame(() => requestAnimationFrame(() => resolve())); };
  go();
}), seconds);

test('a distant battle asks how to close; J jumps the fleet in formation to outside their guns; the enemy answers', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => { if (/Shader Error|INVALID_OPERATION|not compiled/.test(m.text())) errors.push(`console: ${m.text().slice(0, 500)}`); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('[data-menu="quick-battle"]')).toBeVisible();
  await page.evaluate((config) => { window.reaperwar.startBattle(config); }, far('turian'));
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => { window.reaperwar.battle.paused = true; });
  expect(await page.evaluate(() => window.reaperwar.battle.sim.config.ftl)).toBe(true);

  // The question, once the fleets have been told what a jump would gain them.
  await step(page, 2.5);
  const prompt = page.locator('[data-hud="approach"]'), button = page.locator('[data-action="ftl-jump"]');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('A jump would carry your fleet');
  for (const choice of ['jump', 'sublight', 'hold']) await expect(prompt.locator(`[data-approach="${choice}"]`)).toBeVisible();
  await expect(button).toBeEnabled();
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/01-approach-question.png' });

  // J: the drives spin up, the question goes, and the fleet arrives as it left.
  const before = await page.evaluate(() => { const b = window.reaperwar.battle; return b.sim.ships.filter((s: any) => s.side === 'A' && s.role !== 'fighter').map((s: any) => ({ id: s.id, x: s.pos.x, y: s.pos.y, z: s.pos.z })); });
  await page.keyboard.press('j');
  await expect(prompt).toBeHidden();
  await expect(button).toContainText('Jump in');
  await step(page, 2.5);
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/02-drives-spinning-up.png' });
  await step(page, 2);
  const jumped = await page.evaluate((before: any[]) => {
    const b = window.reaperwar.battle, fleet = [...b.sim.fleets.values()].find((f: any) => f.spec.side === 'A') as any;
    const moved = before.map((was) => { const s = b.sim.getShip(was.id); return [s.pos.x - was.x, s.pos.y - was.y, s.pos.z - was.z]; });
    const A = b.sim.ships.filter((s: any) => s.side === 'A' && s.role !== 'fighter' && s.alive), B = b.sim.ships.filter((s: any) => s.side === 'B' && s.role !== 'fighter' && s.alive);
    let nearest = Infinity;
    for (const a of A) for (const e of B) nearest = Math.min(nearest, Math.hypot(a.pos.x - e.pos.x, a.pos.y - e.pos.y, a.pos.z - e.pos.z));
    const reach = Math.max(...[...b.sim.fleets.values()].filter((f: any) => f.spec.side === 'B').map((f: any) => f.engagementRange ?? 0));
    return { drawn: b.view.jumpsDrawn as number, readyAt: fleet.jumpReadyAt as number, t: b.sim.time as number, moved, nearest, reach };
  }, before);
  expect(jumped.drawn).toBe(1);
  expect(jumped.readyAt).toBeGreaterThan(jumped.t + 30);
  // Every hull went the same way by the same jump (and has flown a few seconds since): the formation is as it was.
  const dz = jumped.moved.map((m) => m[2]);
  expect(Math.min(...dz)).toBeGreaterThan(40);
  expect(Math.max(...dz) - Math.min(...dz)).toBeLessThan(8);
  // Outside their guns, and not by much.
  expect(jumped.nearest).toBeGreaterThan(jumped.reach * 0.98);
  expect(jumped.nearest).toBeLessThan(jumped.reach * 1.6);
  await expect(button).toContainText('Drive');
  await expect(button).toBeDisabled();
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/03-after-the-jump.png' });

  // Left alone, the battle is joined, and the heavy ships in range are under way, not at a stand.
  await step(page, 60);
  const fight = await page.evaluate(() => {
    const b = window.reaperwar.battle;
    const heavy = b.sim.ships.filter((s: any) => s.alive && s.role === 'dreadnought' && s.engagementMode === 'hold');
    return { shots: b.sim.ships.reduce((n: number, s: any) => n + s.stats.shotsFired, 0) as number, heavy: heavy.length as number, moving: heavy.filter((s: any) => Math.hypot(s.vel.x, s.vel.y, s.vel.z) > s.maxSpeed * 0.05).length as number };
  });
  expect(fight.shots).toBeGreaterThan(50);
  expect(fight.moving).toBeGreaterThanOrEqual(Math.ceil(fight.heavy * 0.5));
  expect(errors).toEqual([]);
});

test('the other answers: sublight leaves the fleet as it is and the enemy jumps in; a Reaper\'s gun cuts ships down with walked explosions', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('[data-menu="quick-battle"]')).toBeVisible();
  await page.evaluate((config) => { window.reaperwar.startBattle(config); }, far('reaper'));
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => { window.reaperwar.battle.paused = true; });
  await step(page, 2.5);
  const prompt = page.locator('[data-hud="approach"]');
  await expect(prompt).toBeVisible();
  await prompt.locator('[data-approach="sublight"]').click();
  await expect(prompt).toBeHidden();
  expect(await page.evaluate(() => [...window.reaperwar.battle.sim.fleets.values()].filter((f: any) => f.jumpAt !== undefined).length)).toBe(0);
  // The Reapers wait their twelve seconds, spin up for four, and are there.
  await step(page, 18);
  const after = await page.evaluate(() => { const b = window.reaperwar.battle, r = [...b.sim.fleets.values()].find((f: any) => f.spec.side === 'B') as any; return { drawn: b.view.jumpsDrawn as number, readyAt: r.jumpReadyAt as number, asked: getComputedStyle(document.querySelector('[data-hud="approach"]')!).display }; });
  expect(after.drawn).toBe(1);
  expect(after.readyAt).toBeGreaterThan(0);
  expect(after.asked).toBe('none');
  // Fought on until a Reaper's main gun has destroyed a ship under its stream.
  let kills = 0;
  for (let i = 0; i < 60 && kills === 0; i++) { await step(page, 5); kills = await page.evaluate(() => window.reaperwar.battle.view.streamKills as number); }
  expect(kills).toBeGreaterThan(0);
  await page.screenshot({ path: 'docs/apex/qa/movement-ftl-20261221/04-cut-down-by-a-reaper.png' });
  expect(errors).toEqual([]);
});
