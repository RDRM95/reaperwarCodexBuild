import { describe, expect, it } from 'vitest';
import { SLOT_SCALE, STATION_TRIM, assignSlots, type SlotShip } from '@/simulation/formations';
import { FORMATION_LABELS, type FormationType } from '@/simulation/types';

/** The six formations a large fleet stands in as battle groups. The four ruled ones (21 Dec 2026) keep one figure at
 *  any size and are held to it in formations-ruled.test.ts. */
const formations = (Object.keys(FORMATION_LABELS) as FormationType[]).filter((f) => !['wall', 'echelon', 'globe', 'crescent'].includes(f));
/**
 * How much further apart stations stand than when these limits were measured (21 Dec 2026: the battlespace went
 * from 0.4 to 0.65 of the catalogue's distances, and stations with it). A limit that was a distance is that distance
 * times this; a limit that is a hull's own clearance is not.
 */
const K = SLOT_SCALE / 0.55;
const group = (count: number, role: SlotShip['role'], lengthKm: number): SlotShip[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${role}-${i}`, role, lengthKm }));

describe('fleet formations', () => {
  for (const formation of formations) {
    it(`${formation}: keeps small mixed fleets finite, unique and repeatable`, () => {
      const ships = [...group(4, 'dreadnought', 0.888), ...group(6, 'cruiser', 0.55), ...group(8, 'frigate', 0.18), ...group(12, 'fighter', 0.018)];
      const slots = assignSlots(ships, formation);
      expect(slots.size).toBe(ships.length);
      expect(assignSlots(ships, formation)).toEqual(slots);
      expect(new Set([...slots.values()].map((p) => `${p.x},${p.y},${p.z}`)).size).toBe(ships.length);
      for (const p of slots.values()) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    });

    it(`${formation}: keeps a hundred 2 km capitals in clear, connected battlegroup waves`, () => {
      const ships = group(100, 'reaper_capital', 2);
      const slots = assignSlots(ships, formation);
      const positions = [...slots.values()];
      const extent = (axis: 'x' | 'y' | 'z') => Math.max(...positions.map(p => p[axis])) - Math.min(...positions.map(p => p[axis]));
      // A hundred two-kilometre hulls should span a broad front or a deliberate
      // column, rather than being packed into the old 40 x 40 x 40 km box.
      // It stands in altitude bands and is not a sheet: 13.1 units tall (15.1 dispersed), where a flat deployment
      // measured under 8, and still several times wider than it is tall. The bands are a share of the frontage, so
      // a column, which has almost none, stays 6.0 tall.
      if (formation === 'capital_column') expect(extent('y')).toBeLessThan(8 * K);
      else {
        expect(extent('y')).toBeGreaterThan(10 * K);
        expect(extent('y')).toBeLessThan(16 * K);
      }
      expect(Math.max(extent('x'), extent('z'))).toBeGreaterThan(extent('y') * 4);
      expect(extent('x')).toBeLessThan((formation === 'dispersed' ? 170 : 120) * K);
      expect(extent('z')).toBeLessThan((formation === 'capital_column' ? 150 : formation === 'dispersed' ? 100 : 60) * K);
      let minimumDistance = Infinity;
      let largestNearest = 0;
      for (let i = 0; i < positions.length; i++) {
        let nearest = Infinity;
        for (let j = 0; j < positions.length; j++) {
          if (i === j) continue;
          const a = positions[i], b = positions[j];
          const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          minimumDistance = Math.min(minimumDistance, distance);
          nearest = Math.min(nearest, distance);
        }
        largestNearest = Math.max(largestNearest, nearest);
      }
      expect(minimumDistance).toBeGreaterThanOrEqual(2.2 - 1e-8);
      expect(largestNearest).toBeLessThan(8 * K);
    });

    it(`${formation}: prevents overlapping hull slots in massive mixed fleets`, () => {
      const ships = [...group(100, 'reaper_capital', 2), ...group(120, 'cruiser', 0.55), ...group(160, 'frigate', 0.18), ...group(240, 'fighter', 0.018)];
      const slots = assignSlots(ships, formation);
      expect(slots.size).toBe(ships.length);
      expect(assignSlots(ships, formation)).toEqual(slots);
      const positions = ships.map((ship) => slots.get(ship.id)!);
      let minimumClearance = Infinity;
      for (let i = 0; i < ships.length; i++) {
        expect(Number.isFinite(positions[i].x + positions[i].y + positions[i].z)).toBe(true);
        for (let j = 0; j < i; j++) {
          const a = positions[i], b = positions[j];
          minimumClearance = Math.min(minimumClearance, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) - (ships[i].lengthKm + ships[j].lengthKm) * 0.55);
        }
      }
      expect(minimumClearance).toBeGreaterThanOrEqual(-1e-8);
    });
  }

  it('keeps the original small line-abreast capital stations, each ship a little off its mark', () => {
    // The owner, 20 Dec 2026: "a organic element to fleets in general". The ruled stations are the same; each
    // ship holds its own trim off its own (STATION_TRIM), the same every time and whatever the seed.
    // (3.2 km apart by the catalogue: 1.76 while stations stood at 0.55 of that.)
    const ruled = [{ x: 0, y: 0, z: 0 }, { x: 3.2 * SLOT_SCALE, y: 0, z: 0 }, { x: -3.2 * SLOT_SCALE, y: 0, z: 0 }, { x: 6.4 * SLOT_SCALE, y: 0, z: 0 }];
    const slots = [...assignSlots(group(4, 'dreadnought', 0.888), 'line_abreast').values()];
    expect(slots.length).toBe(4);
    slots.forEach((slot, i) => {
      expect(Math.abs(slot.x - ruled[i].x)).toBeLessThanOrEqual(0.888 * STATION_TRIM.across / 2 + 1e-9);
      expect(Math.abs(slot.y - ruled[i].y)).toBeLessThanOrEqual(0.888 * STATION_TRIM.height / 2 + 1e-9);
      expect(Math.abs(slot.z - ruled[i].z)).toBeLessThanOrEqual(0.888 * STATION_TRIM.along / 2 + 1e-9);
      // Off its mark, and still clear of its neighbour by most of a ship's length.
      expect(Math.hypot(slot.x - ruled[i].x, slot.y - ruled[i].y, slot.z - ruled[i].z)).toBeGreaterThan(0.01);
    });
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y, slots[i].z - slots[j].z)).toBeGreaterThan(1.3);
    // No two ships are trimmed alike, and the layout does not change from one deployment or seed to the next.
    expect(new Set(slots.map((s, i) => (s.z - ruled[i].z).toFixed(4))).size).toBe(4);
    expect([...assignSlots(group(4, 'dreadnought', 0.888), 'line_abreast', 99).values()]).toEqual(slots);
    // Reapers stand on their marks.
    expect([...assignSlots(group(4, 'reaper_capital', 2), 'line_abreast').values()].every((s) => s.y === 0 && s.z === 0)).toBe(true);
  });
});
