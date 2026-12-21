import { expect as base, test } from '@playwright/test';
import { buildCustomBattle } from '../src/scenarios';
// Every wait for something to appear or go has half a minute, not the default five seconds: these battles build
// whole scenes between steps, and the machine the checks run on is several times slower than a desk (21 Dec 2026).
const expect = base.configure({ timeout: 30_000 });

/**
 * The owner, 20 Dec 2026: "fix the minecraft house destory legobrick effect, ships and reapers look hollow inside";
 * "reaper beams are kinetic, not lasers, and i notice they stay connected with the ship"; "shots from ships
 * missing? it looks sloppy"; "shortcutes, use of use"; "Sovereign as a Unique Unit, a new cerberus unit".
 *
 * In the real game, in a real browser (software rendering: nobody sees a graphics card's picture here): the
 * controls list; a line battle against Sovereign in which near misses flare off barriers, the Reaper stream is
 * walked and at times goes on past its target, and a hurt hull is drawn with the new damage; the rift gun's round
 * destroying a Reaper capital ship; and no shader failing to compile.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { reaperwar: any } }

test('the controls list, near misses, the Reaper stream, the new damage and the two new ships', async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => { if (/Shader Error|INVALID_OPERATION|not compiled/.test(m.text())) errors.push(`console: ${m.text().slice(0, 500)}`); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('[data-menu="quick-battle"]')).toBeVisible();
  const line = buildCustomBattle({ seed: 5, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 45, maxDuration: 400,
    sideA: { faction: 'alliance', name: 'Fifth Fleet', formation: 'line_abreast', counts: { alliance_dreadnought: 3, alliance_cruiser: 6, alliance_frigate: 6 } },
    sideB: { faction: 'reaper', name: 'Reapers', formation: 'line_abreast', counts: { sovereign: 1, reaper_destroyer: 4 } } });
  await page.evaluate((config) => { window.reaperwar.startBattle(config); }, line);
  await expect(page.locator('[data-action="pause"]')).toBeVisible({ timeout: 60_000 });

  // The controls list: by its button, by ?, and put away by Escape (which then does not open the menu).
  await page.click('[data-action="keys"]');
  const keys = page.locator('[data-hud="keys-help"]');
  await expect(keys).toBeVisible();
  for (const text of ['CONTROLS', 'Pause and resume', 'Sensors: the whole field as a plot', 'Take the helm', 'Right-click']) await expect(keys).toContainText(text);
  await expect(keys).not.toContainText('System map');
  await page.keyboard.press('Escape');
  await expect(keys).toBeHidden({ timeout: 30_000 });
  await page.keyboard.press('?');
  await expect(keys).toBeVisible();
  await page.keyboard.press('?');
  await expect(keys).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('[data-action="pause"]')).toBeVisible();

  // Sovereign is in the battle by its name.
  expect(await page.evaluate(() => window.reaperwar.battle.sim.ships.filter((s: any) => s.classId === 'sovereign').map((s: any) => s.maxBarriers > 50_000))).toEqual([true]);

  // Fought until both lines have been firing for a while and a hull has been hurt enough to show it. The battle
  // is stepped from here, half a second of it for each picture drawn, and not left to run by the clock: on a slow
  // machine a battle left to run gets nowhere in the time a test has (the test runner, 21 Dec 2026).
  await page.evaluate(() => { window.reaperwar.battle.paused = true; });
  let ready = false;
  for (let i = 0; i < 400 && !ready; i++) {
    ready = await page.evaluate(() => new Promise<boolean>((resolve) => {
      const b = window.reaperwar.battle, v = b.view;
      for (let k = 0; k < 10 && !b.sim.finished; k++) b.sim.step();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        let hurt = false;
        for (const visual of v.visuals.values()) if (visual.damage?.materials.length) hurt = true;
        resolve(hurt && v.glances > 5 && v.streamShots > 5 && v.streamOpenFrames > 5);
      }));
    }));
  }
  expect(ready).toBe(true);
  const seen = await page.evaluate(() => {
    const b = window.reaperwar.battle, v = b.view;
    // A hull drawn with damage uses the new program, and its plating material cuts no hole for a wound.
    let programs = new Set<string>();
    for (const visual of v.visuals.values()) for (const m of visual.damage?.materials ?? []) programs.add(m.customProgramCacheKey());
    return { glances: v.glances as number, shots: v.streamShots as number, open: v.streamOpenFrames as number, programs: [...programs], lost: b.sim.ships.filter((s: any) => !s.alive).length };
  });
  expect(seen.glances).toBeGreaterThan(5);
  expect(seen.shots).toBeGreaterThan(5);
  expect(seen.open).toBeGreaterThan(5);
  expect(seen.programs.length).toBeGreaterThan(0);
  for (const key of seen.programs) expect(key).toMatch(/^hull-damage-[4-9]/);
  await page.evaluate(() => { const b = window.reaperwar.battle; b.hud.root.style.visibility = 'hidden'; });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'docs/apex/qa/combat-look-20261220/line-battle.jpg', type: 'jpeg', quality: 84 });

  // The rift gun: charged, it fires once and a Reaper capital ship is gone.
  const duel = buildCustomBattle({ seed: 4, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 55, maxDuration: 400,
    sideA: { faction: 'cerberus', name: 'Cerberus', formation: 'line_abreast', counts: { cerberus_erebus: 1 } },
    sideB: { faction: 'reaper', name: 'Reapers', formation: 'line_abreast', counts: { reaper_capital: 1 } } });
  await page.evaluate((config) => {
    const app = window.reaperwar;
    app.startBattle(config);
    const b = app.battle, gun = b.sim.ships.find((s: any) => s.classId === 'cerberus_erebus');
    // The Reaper's guns are stilled, so that the gun ship lives to fire: what is tested is the round.
    for (const s of b.sim.ships) if (s.side === 'B') for (const w of s.weapons) w.def = { ...w.def, damage: 0 };
    b.paused = true;
    return gun.id;
  }, duel);
  // Stepped from here, as above: four minutes of the battle at most.
  const dead = await page.evaluate(() => {
    const sim = window.reaperwar.battle.sim;
    for (let k = 0; k < 4800 && !sim.finished && !sim.ships.some((s: any) => s.classId === 'reaper_capital' && !s.alive); k++) sim.step();
    return sim.ships.some((s: any) => s.classId === 'reaper_capital' && !s.alive);
  });
  expect(dead).toBe(true);
  const end = await page.evaluate(() => { const sim = window.reaperwar.battle.sim; return { rounds: sim.events.filter((e: any) => e.type === 'weapon_fired' && e.weaponId === 'klendagon_lance').length, first: sim.events.find((e: any) => e.type === 'weapon_fired' && e.weaponId === 'klendagon_lance')?.t as number }; });
  expect(end.rounds).toBe(1);
  expect(end.first).toBeGreaterThanOrEqual(40);
  expect(errors).toEqual([]);
});
