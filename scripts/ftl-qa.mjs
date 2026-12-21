// Visual QA for a fleet's jump inside a battle: the approach question, the drives spinning up, the jump and its streaks.
//   npx vite build && npx vite preview --port 4173 --strictPort; node --import tsx/esm scripts/ftl-qa.mjs <outDir>
// Cloud Chromium with SwiftShader: not a hardware-GPU capture.
import { chromium } from '@playwright/test';
import path from 'node:path';
const out = process.argv[2], base = 'http://localhost:4173';
const { buildCustomBattle } = await import(path.join(process.cwd(), 'src/scenarios/index.ts'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const config = buildCustomBattle({ seed: 5, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 260, maxDuration: 600,
  sideA: { faction: 'alliance', name: 'Fifth Fleet', formation: 'line_abreast', counts: { alliance_dreadnought: 3, alliance_carrier: 1, alliance_cruiser: 8, alliance_frigate: 10 } },
  sideB: { faction: 'reaper', name: 'Reapers', formation: 'line_abreast', counts: { reaper_capital: 2, reaper_destroyer: 6 } } });
await page.goto(base + '/');
await page.waitForSelector('[data-menu="quick-battle"]');
await page.evaluate((cfg) => { window.reaperwar.startBattle(cfg); }, config);
await page.waitForFunction(() => window.reaperwar.battle?.sim.time > 2.2, undefined, { timeout: 120000 });
const stat = () => page.evaluate(() => { const b = window.reaperwar.battle; const f = [...b.sim.fleets.values()]; return { t: +b.sim.time.toFixed(1), ftl: b.sim.config.ftl, fleets: f.map((x) => ({ id: x.spec.id, offer: x.jumpDistance && +x.jumpDistance.toFixed(1), jumpAt: x.jumpAt, ready: x.jumpReadyAt, z: +x.anchor.z.toFixed(0) })), prompt: getComputedStyle(document.querySelector('[data-hud="approach"]')).display, text: document.querySelector('[data-hud="approach"] .approach-text').textContent, button: document.querySelector('[data-action="ftl-jump"]').textContent, jumps: b.view.jumpsDrawn }; });
console.log(JSON.stringify(await stat()));
await page.screenshot({ path: `${out}/1-question.jpg`, type: 'jpeg', quality: 84 });
// Look along the player's line, and jump.
const look = (yaw, pitch, distance) => page.evaluate(([yaw, pitch, distance]) => { const b = window.reaperwar.battle, rig = b.view.rig; rig.glide = undefined; const s = b.sim.ships.find((x) => x.classId === 'alliance_dreadnought'); rig.focus.set(s.pos.x * 10, s.pos.y * 10, s.pos.z * 10); rig.yaw = yaw; rig.pitch = pitch; rig.distance = distance; }, [yaw, pitch, distance]);
await look(0.7, 0.35, 70);
await page.keyboard.press('j');
await page.waitForFunction(() => [...window.reaperwar.battle.sim.fleets.values()].some((f) => f.jumpAt !== undefined), undefined, { timeout: 20000 });
console.log(JSON.stringify(await stat()));
for (const k of [1, 2, 3]) { await page.waitForTimeout(1100); await look(0.7, 0.35, 70); await page.screenshot({ path: `${out}/2-spin-up-${k}.jpg`, type: 'jpeg', quality: 84 }); }
await page.waitForFunction(() => window.reaperwar.battle.view.jumpsDrawn > 0, undefined, { timeout: 30000 });
await look(0.7, 0.35, 70); await page.screenshot({ path: `${out}/3-jump-0.jpg`, type: 'jpeg', quality: 84 });
await page.waitForTimeout(250); await look(0.7, 0.35, 70); await page.screenshot({ path: `${out}/3-jump-1.jpg`, type: 'jpeg', quality: 84 });
await look(2.2, 0.3, 260); await page.screenshot({ path: `${out}/3-jump-wide.jpg`, type: 'jpeg', quality: 84 });
console.log(JSON.stringify(await stat()));
// The Reapers answer after their patience.
await page.waitForFunction(() => window.reaperwar.battle.view.jumpsDrawn > 1 || window.reaperwar.battle.sim.time > 40, undefined, { timeout: 120000 });
await page.screenshot({ path: `${out}/4-after.jpg`, type: 'jpeg', quality: 84 });
console.log(JSON.stringify(await stat()), 'errors', JSON.stringify(errors));
await browser.close();
