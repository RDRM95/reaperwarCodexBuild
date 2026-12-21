import { describe, expect, it } from 'vitest';
import { buildCustomBattle, buildScenario } from '@/scenarios';
import { BattleSimulation, STATION_SECONDS } from '@/simulation/battle';
import { WING_SIZE, WING_SPACING, wingLeader, wingStation } from '@/simulation/ai';
import { measureActivity } from '@/simulation/combatActivity';
import { BATTLESPACE_SCALE } from '@/simulation/constants';

/**
 * Fighters attack in wings and keep attacking. Owner's directive: "Fighters attacking in squadrons and making
 * repeated attack runs." Before this change each fighter chose its own target, and an Alliance fighter facing
 * Reapers without Oculus had two torpedoes a sortie and nothing else to fire: its gun engaged only small craft and
 * missiles. Fighters were firing 15 to 18 % of the time.
 */
describe('fighter wings', () => {
  const earth = (rulesId = 'canon_me3') => new BattleSimulation(buildScenario('battle_of_earth', rulesId, 1));

  it('a wing is four craft that launched together, led by the lowest-numbered one still in the fight', () => {
    // At 20 s under prime_apex, when the wings have launched and none has yet turned for home to rearm.
    const sim = earth('prime_apex');
    while (!sim.finished && sim.time < 20) sim.step();
    const fighters = sim.ships.filter(s => s.role === 'fighter' && s.alive && !s.rearming);
    expect(fighters.length).toBe(48);
    const number = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));
    for (const fighter of fighters) {
      const leader = wingLeader(sim, fighter)!;
      expect(leader.role).toBe('fighter');
      expect(Math.floor((number(leader.id) - 1) / WING_SIZE)).toBe(Math.floor((number(fighter.id) - 1) / WING_SIZE));
      expect(number(leader.id)).toBeLessThanOrEqual(number(fighter.id));
    }
    // When a leader is lost the next craft of the wing leads.
    const wing = fighters.filter(f => wingLeader(sim, f) === wingLeader(sim, fighters[0]));
    if (wing.length > 1) {
      const first = wingLeader(sim, wing[0])!;
      first.alive = false;
      const next = wingLeader(sim, wing.find(f => f !== first)!)!;
      expect(next).not.toBe(first);
      expect(number(next.id)).toBeGreaterThan(number(first.id));
      first.alive = true;
    }
  });

  it('a wing attacks one target', () => {
    const sim = earth('prime_apex');
    let together = 0, looks = 0, next = 30;
    while (!sim.finished && sim.time < 120) {
      sim.step();
      if (sim.time < next) continue;
      next += 5;
      for (const fighter of sim.ships) {
        if (fighter.role !== 'fighter' || !fighter.alive || fighter.escaped || fighter.rearming || fighter.side !== 'A') continue;
        const leader = wingLeader(sim, fighter);
        if (!leader || leader === fighter || !leader.targetId) continue;
        looks++;
        if (fighter.targetId === leader.targetId) together++;
      }
    }
    // Measured: 316 of 316 looks (189 of 208 when first measured, before fighters stayed over their target or
    // flew in formation). A wing-mate is on another target only between its leader's decision and its own next
    // one.
    //
    // 20 Dec 2026: a strike craft goes home when its torpedoes are gone (below), so fewer are out at each look:
    // 78 of 80.
    expect(looks).toBeGreaterThan(50);
    expect(together / looks).toBeGreaterThan(0.85);
  });

  it('on the way in a wing flies in formation, each craft in its place off its leader\'s quarter', () => {
    // One carrier's six wings crossing 90 km to a destroyer; at 14 s all are launched and none has arrived.
    const sim = new BattleSimulation(buildCustomBattle({ seed: 3, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 90, maxDuration: 200,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_carrier: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_destroyer: 1 } } }));
    while (sim.time < 14) sim.step();
    const number = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));
    let mates = 0;
    for (const fighter of sim.ships) {
      if (fighter.role !== 'fighter' || !fighter.alive) continue;
      const wing = wingStation(sim, fighter);
      if (!wing) { expect(wingLeader(sim, fighter)).toBe(fighter); continue; }
      mates++;
      // Measured: every wing-mate is 175 to 250 m (0.07 to 0.10 simulation units) from its place; the places are
      // 400 m apart. Before, a wing-mate flew its own line to the target.
      expect(Math.hypot(wing.station.x - fighter.pos.x, wing.station.y - fighter.pos.y, wing.station.z - fighter.pos.z), fighter.id).toBeLessThan(WING_SPACING * 0.75);
      // Second craft on the leader's right, third on its left, fourth on the right again and a rank further back.
      const place = number(fighter.id) - number(wing.leader.id), leader = wing.leader;
      const across = (fighter.pos.x - leader.pos.x) * leader.heading.z - (fighter.pos.z - leader.pos.z) * leader.heading.x;
      const behind = -((fighter.pos.x - leader.pos.x) * leader.heading.x + (fighter.pos.z - leader.pos.z) * leader.heading.z);
      expect(place).toBeGreaterThanOrEqual(1);
      expect(place).toBeLessThan(WING_SIZE);
      expect(Math.sign(across), fighter.id).toBe(place % 2 === 1 ? 1 : -1);
      expect(behind, fighter.id).toBeGreaterThan(0);
    }
    expect(mates).toBe(18);
  });

  it('a wing stays together while it attacks', () => {
    // Six seeds of each battle: at one seed the share swings (the canon battle at seed 1 measures 79 % within
    // 2.5 km with formation flying and 80 % without, though over six seeds it is 84 % against 75 %).
    for (const rulesId of ['canon_me3', 'prime_apex'] as const) {
      let looks = 0, near = 0, close = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const sim = new BattleSimulation(buildScenario('battle_of_earth', rulesId, seed));
        let next = 1;
        while (!sim.finished && sim.time < 240) {
          sim.step();
          if (sim.time < next) continue;
          next += 1;
          for (const fighter of sim.ships) {
            if (fighter.role !== 'fighter' || !fighter.alive || fighter.escaped || fighter.rearming || fighter.side !== 'A') continue;
            const leader = wingLeader(sim, fighter), target = fighter.targetId ? sim.getShip(fighter.targetId) : undefined;
            if (!leader || leader === fighter || !target) continue;
            // Only while attacking: within 20 km of its target.
            if (Math.hypot(target.pos.x - fighter.pos.x, target.pos.y - fighter.pos.y, target.pos.z - fighter.pos.z) > 20 * BATTLESPACE_SCALE) continue;
            const apart = Math.hypot(leader.pos.x - fighter.pos.x, leader.pos.y - fighter.pos.y, leader.pos.z - fighter.pos.z);
            looks++;
            if (apart <= 2.5 * BATTLESPACE_SCALE) near++;
            if (apart <= 1 * BATTLESPACE_SCALE) close++;
          }
        }
      }
      // Measured: a wing-mate is within 2.5 km of its leader in 84 % of looks under canon rules (3,065 looks) and
      // 90 % under prime_apex (6,177), and within 1 km in 42 % and 44 %. Before wings flew in formation: 75 % and
      // 60 % within 2.5 km, 27 % and 26 % within 1 km.
      //
      // 20 Dec 2026: a run on a warship is flown through and out beyond, weaving, and each craft finishes its own
      // run before it follows its leader out, so a wing opens more as it passes the hull: 76 % and 70 % within
      // 2.5 km (2,563 and 2,651 looks), 45 % and 30 % within 1 km. The wing breaks one way and closes up again.
      expect(looks, rulesId).toBeGreaterThan(1500);
      expect(near / looks, rulesId).toBeGreaterThan(0.62);
      expect(close / looks, rulesId).toBeGreaterThan(0.24);
    }
  });

  /**
   * The owner, 20 Dec 2026: fighters "should not really go for capital, maybe hit and run torpedos weaving in and out
   * of capitals, dodging the heavier fire ... but they dont hover like humming birds around it".
   *
   * One carrier's 24 fighters against a Reaper capital ship that cannot be hurt and does no damage, for 160 s.
   * Measured before and after: within 2 km of its hull in 100 % of looks and 41 %; mean distance from it 3.9 km
   * and 12.4 km; flying with the nose more than 60 degrees off the way it is going in 78 % and 23 %; torpedoes
   * fired 192 and 244; reloads 72 and 102.
   */
  it('a strike on a warship is flown through and out, nose first, not round and round the hull', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 3, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 30, maxDuration: 400,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_carrier: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_capital: 1 } } }));
    const big = sim.ships.find(s => s.role === 'reaper_capital')!;
    big.maxHull = big.hull = 1e12;
    for (const s of sim.ships) if (s.side === 'B' || s.role === 'carrier') for (const w of s.weapons) w.def = { ...w.def, damage: 0, range: s.role === 'carrier' ? 0 : w.def.range };
    let looks = 0, within = 0, noseOff = 0, moving = 0, sum = 0, next = 20;
    while (!sim.finished && sim.time < 180) {
      sim.step();
      if (sim.time < next) continue;
      next += 0.25;
      for (const f of sim.ships) {
        if (f.role !== 'fighter' || !f.alive || f.escaped || f.rearming || f.targetId !== big.id) continue;
        const d = Math.hypot(big.pos.x - f.pos.x, big.pos.y - f.pos.y, big.pos.z - f.pos.z);
        looks++; sum += d;
        if (d < 2 + big.lengthKm / 2) within++;
        const v = Math.hypot(f.vel.x, f.vel.y, f.vel.z);
        if (v > 0.5) { moving++; if ((f.vel.x * f.heading.x + f.vel.y * f.heading.y + f.vel.z * f.heading.z) / v < 0.5) noseOff++; }
      }
    }
    expect(looks).toBeGreaterThan(4000);
    expect(within / looks).toBeLessThan(0.55);
    expect(sum / looks).toBeGreaterThan(3.5);
    expect(noseOff / moving).toBeLessThan(0.35);
    // And it is no less of an attack: more torpedoes reach the target than when they stayed over it.
    // (244 while the battlespace was 0.4 of the catalogue's distances; 200 at 0.65, where the carrier stands further off and a sortie is longer.)
    expect(sim.events.filter(e => e.type === 'weapon_fired' && e.weaponId === 'fighter_torpedo').length).toBeGreaterThan(170);
  });

  it('a strike craft out of torpedoes turns for its carrier at once when there is no small craft for its guns', () => {
    // One carrier's wings against a destroyer that cannot be hurt and does no damage; the carrier holds its fire.
    const sim = new BattleSimulation(buildCustomBattle({ seed: 3, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 40, maxDuration: 200,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_carrier: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_destroyer: 1 } } }));
    const destroyer = sim.ships.find(s => s.role === 'reaper_destroyer')!;
    destroyer.maxHull = destroyer.hull = 1e12;
    for (const s of sim.ships) if (s.side === 'B' || s.role === 'carrier') for (const w of s.weapons) w.def = { ...w.def, damage: 0, range: s.role === 'carrier' ? 0 : w.def.range };
    const spent = new Map<string, number>(), turned = new Map<string, number>();
    let seen = 0, strafed = 0;
    while (!sim.finished && sim.time < 150) {
      sim.step();
      for (; seen < sim.events.length; seen++) {
        const event = sim.events[seen];
        if (event.type === 'ammunition_depleted' && !spent.has(event.shipId) && sim.getShip(event.shipId)?.role === 'fighter') spent.set(event.shipId, event.t);
      }
      for (const fighter of sim.ships) {
        if (fighter.role !== 'fighter') continue;
        if (fighter.rearming && !turned.has(fighter.id)) turned.set(fighter.id, sim.time);
        // A craft with no torpedo left has no warship as its target.
        if (fighter.alive && !fighter.escaped && !fighter.rearming && fighter.weapons.every(w => w.def.magazine === undefined || (w.ammo ?? 0) <= 0) && fighter.targetId === destroyer.id) strafed++;
      }
    }
    // Measured: all 24 spend their torpedoes and each turns for the carrier within a tick. (From 5 Dec to 20 Dec
    // 2026 each stayed STATION_SECONDS over the destroyer with its guns first: that was the hovering.)
    expect(spent.size).toBe(24);
    expect(turned.size).toBe(24);
    for (const [id, at] of turned) expect(at - spent.get(id)!).toBeLessThan(0.2);
    // A craft may hold the target for the moment between its last torpedo and its next choice, and no longer.
    expect(strafed).toBeLessThan(24 * 40);
    // They go home, reload and come back, oftener than when they stayed: measured, 74 reloads in 150 s (48 before).
    expect(sim.events.filter(e => e.type === 'fighter_rearmed').length).toBeGreaterThanOrEqual(60);
  });

  it('with enemy small craft about, a strike craft out of torpedoes stays in the fight with its guns for a time', () => {
    const sim = new BattleSimulation(buildCustomBattle({ seed: 3, rulesId: 'canon_me3', environment: 'deep_space', startingDistanceKm: 40, maxDuration: 200,
      sideA: { faction: 'alliance', name: 'A', formation: 'line_abreast', counts: { alliance_carrier: 1 } },
      sideB: { faction: 'reaper', name: 'B', formation: 'line_abreast', counts: { reaper_destroyer: 1, reaper_oculus: 1 } } }));
    const destroyer = sim.ships.find(s => s.role === 'reaper_destroyer')!, oculus = sim.ships.find(s => s.classId === 'reaper_oculus')!;
    destroyer.maxHull = destroyer.hull = 1e12;
    // The one enemy small craft is alive and far out of the fight, where it draws nobody: it is only there to be about.
    oculus.maxHull = oculus.hull = 1e12; oculus.maxSpeed = 0; oculus.pos = { x: 0, y: 0, z: 40_000 }; oculus.vel = { x: 0, y: 0, z: 0 };
    for (const s of sim.ships) if (s.side === 'B' || s.role === 'carrier') for (const w of s.weapons) w.def = { ...w.def, damage: 0, range: s.role === 'carrier' ? 0 : w.def.range };
    const spent = new Map<string, number>(), turned = new Map<string, number>();
    let seen = 0;
    while (!sim.finished && sim.time < 120 && turned.size < 4) {
      sim.step();
      oculus.pos = { x: 0, y: 0, z: 40_000 };
      for (; seen < sim.events.length; seen++) {
        const event = sim.events[seen];
        if (event.type === 'ammunition_depleted' && !spent.has(event.shipId) && sim.getShip(event.shipId)?.role === 'fighter') spent.set(event.shipId, event.t);
      }
      for (const fighter of sim.ships) if (fighter.role === 'fighter' && fighter.side === 'A' && fighter.rearming && !turned.has(fighter.id)) turned.set(fighter.id, sim.time);
    }
    expect(turned.size).toBeGreaterThanOrEqual(4);
    for (const [id, at] of turned) {
      expect(at - spent.get(id)!).toBeGreaterThan(STATION_SECONDS - 0.1);
      expect(at - spent.get(id)!).toBeLessThan(STATION_SECONDS + 0.1);
    }
  });

  it('fighters fire for a quarter of a battle and make more than two strike runs a minute each', () => {
    // Over six seeds, not one: a fighter's battle differs a great deal from seed to seed (3.7 to 5.8 runs a minute).
    const row = { seconds: { firing: 0, idle: 0 }, hullSeconds: 0, runs: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const one = measureActivity(new BattleSimulation(buildScenario('battle_of_earth', 'canon_me3', seed)), 300).rows.get('A fighter')!;
      row.seconds.firing += one.seconds.firing; row.seconds.idle += one.seconds.idle; row.hullSeconds += one.hullSeconds; row.runs += one.runs;
    }
    // Measured, seed 1: firing 47 %, idle 0.4 %, 5.1 attack runs a minute each (prime_apex: 43 % and 3.3). Before
    // wings flew in formation, 49 % and 5.9 (41 % and 3.9): a wing goes in together, and there are fewer runs. When a fighter turned for its carrier the moment its torpedoes were gone this battle measured
    // 37 % and 3.5; before fighters strafed at all, 20 % (three seeds).
    //
    // 7 Dec 2026: fighters leave by their carrier's bays and hold off them to rearm (carrierBays.ts). Measured over
    // seeds 1 to 6, before and after: firing 56.1 % and 57.4 %; attack runs a minute 4.72 and 4.64; and a fighter
    // lives a fifth longer (8,977 hull-seconds and 10,804). Seed 1 alone went from 4.8 runs a minute to 3.7 and seed 5
    // from 4.6 to 5.8, which is why this is no longer measured on seed 1 alone.
    //
    // 20 Dec 2026: a strike on a warship is flown through and out, and a craft goes home when its torpedoes are
    // gone, in place of circling the hull with its guns (above). Measured over seeds 1 to 6: firing 25.9 %; with
    // no target (on the way to its carrier and back) 19.6 %; 2.34 runs a minute, each of them a torpedo run. It
    // fires for less of the battle and delivers more torpedoes.
    expect(row.seconds.firing / row.hullSeconds).toBeGreaterThan(0.2);
    // (31 % with no target in the larger battlespace of 21 Dec 2026: the way to the carrier and back is longer.)
    expect(row.seconds.idle / row.hullSeconds).toBeLessThan(0.38);
    expect(row.runs / (row.hullSeconds / 60)).toBeGreaterThan(1.9);
  });
});
