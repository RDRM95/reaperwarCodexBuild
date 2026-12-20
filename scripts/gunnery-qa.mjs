// Visual QA for gunnery: a line battle against Reapers in the built app, with pictures of the Reaper stream, round wakes
// and near misses.   npx vite build && npx vite preview --port 4173 --strictPort; node --import tsx/esm scripts/gunnery-qa.mjs <outDir>
// Cloud Chromium with SwiftShader: not a hardware-GPU capture.
import { chromium } from '@playwright/test';
import path from 'node:path';
const out = process.argv[2], base = 'http://localhost:4173';
const { buildCustomBattle } = await import(path.join(process.cwd(), 'src/scenarios/index.ts'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const config = buildCustomBattle({ seed: 5, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 45, maxDuration: 300,
  sideA: { faction: 'alliance', name: 'Fifth Fleet', formation: 'line_abreast', counts: { alliance_dreadnought: 3, alliance_carrier: 1, alliance_cruiser: 6, alliance_frigate: 6 } },
  sideB: { faction: 'reaper', name: 'Reapers', formation: 'line_abreast', counts: { reaper_capital: 2, reaper_destroyer: 4 } } });
await page.goto(base + '/');
await page.waitForSelector('[data-menu="quick-battle"]');
await page.evaluate((cfg) => { window.reaperwar.startBattle(cfg); const b = window.reaperwar.battle; b.hud.root.style.visibility = 'hidden'; b.overlay.visible = false; document.getElementById('overlay-canvas').style.visibility = 'hidden'; b.speedIndex = 4; }, config);
const look = (classId, side, yaw, pitch, distance) => page.evaluate(([classId, side, yaw, pitch, distance]) => { const b = window.reaperwar.battle, rig = b.view.rig; rig.glide = undefined;
  const s = b.sim.ships.find((x) => x.classId === classId && x.side === side && x.alive); if (s) rig.focus.set(s.pos.x * 10, s.pos.y * 10, s.pos.z * 10);
  rig.yaw = yaw; rig.pitch = pitch; rig.distance = distance; }, [classId, side, yaw, pitch, distance]);
const stat = () => page.evaluate(() => { const b = window.reaperwar.battle, v = b.view; return { t: Math.round(b.sim.time), glances: v.glances, shots: v.streamShots, open: v.streamOpenFrames, proj: b.sim.projectiles.length }; });
// Run until the lines are firing.
for (let i = 0; i < 120; i++) { await page.waitForTimeout(500); const s = await stat(); if (s.shots > 3 && s.glances > 3) break; }
await page.evaluate(() => { window.reaperwar.battle.speedIndex = 1; });
console.log(JSON.stringify(await stat()));
const shots = [['alliance_dreadnought', 'A', 0.9, 0.25, 60, 'target-dreadnought'], ['reaper_capital', 'B', 2.4, 0.3, 110, 'reaper-firing'], ['alliance_cruiser', 'A', 0.3, 0.5, 220, 'line-wide'], ['reaper_capital', 'B', 0.6, 0.2, 45, 'target-reaper']];
for (const [c, side, yaw, pitch, d, name] of shots) {
  for (let k = 0; k < 3; k++) { await look(c, side, yaw, pitch, d); await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}-${k}.jpg`, type: 'jpeg', quality: 84 }); }
}
console.log(JSON.stringify(await stat()), 'errors', JSON.stringify(errors));
await browser.close();
