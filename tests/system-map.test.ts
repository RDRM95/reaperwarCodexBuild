import { describe, expect, it } from 'vitest';
import { apparent, SKY_REACH } from '@/rendering/environment';
import { AU_KM, SOL_SITES, sitePosition } from '@/system/sol';
import { MAP_SCALE, fitTo, scaleBar, toScreen, toSystem, zoomAbout, type MapView } from '@/ui/systemMap';

/** The system map's arithmetic, and how a body is shown from a place: both at true scale. */
describe('the system map', () => {
  const W = 900, H = 600, view: MapView = { cx: 1e8, cz: -2e8, kmPerPx: 4e5 };

  it('goes from the system to the screen and back to the same place', () => {
    for (const p of [{ x: 0, z: 0 }, { x: 3.2e8, z: -1.1e8 }, { x: -5.9e9, z: 2e9 }]) {
      const s = toScreen(view, p, W, H), back = toSystem(view, s.x, s.y, W, H);
      expect(back.x).toBeCloseTo(p.x, 3);
      expect(back.z).toBeCloseTo(p.z, 3);
    }
    // The centre of the view is the centre of the picture, and a hundred pixels is a hundred times the scale.
    expect(toScreen(view, { x: view.cx, z: view.cz }, W, H)).toEqual({ x: W / 2, y: H / 2 });
    expect(toScreen(view, { x: view.cx + 100 * view.kmPerPx, z: view.cz }, W, H).x).toBeCloseTo(W / 2 + 100, 9);
  });

  it('zooms about the pointer: what was under it stays under it, and the scale stops at its limits', () => {
    const x = 640, y = 130, under = toSystem(view, x, y, W, H);
    for (const factor of [0.5, 0.8, 1.25, 3]) {
      const z = zoomAbout(view, factor, x, y, W, H), still = toSystem(z, x, y, W, H);
      expect(z.kmPerPx).toBeCloseTo(view.kmPerPx * factor, 3);
      expect(still.x).toBeCloseTo(under.x, 0);
      expect(still.z).toBeCloseTo(under.z, 0);
    }
    expect(zoomAbout(view, 1e9, x, y, W, H).kmPerPx).toBe(MAP_SCALE.max);
    expect(zoomAbout(view, 1e-9, x, y, W, H).kmPerPx).toBe(MAP_SCALE.min);
    // From the whole system to a planet and its moon is a range of several thousand to one.
    expect(MAP_SCALE.max / MAP_SCALE.min).toBeGreaterThan(5000);
  });

  it('frames the places asked for: all of them, or Earth and Luna alone, each wholly in the picture', () => {
    const year = 2186.7, inside = (v: MapView, id: string) => { const s = toScreen(v, sitePosition(id, year), W, H); return s.x > 0 && s.x < W && s.y > 0 && s.y < H; };
    const all = fitTo([...SOL_SITES.map((s) => sitePosition(s.id, year)), { x: 0, z: 0 }], W, H, 0.12);
    for (const s of SOL_SITES) expect(inside(all, s.id), s.id).toBe(true);
    const near = fitTo(['earth', 'luna'].map((id) => sitePosition(id, year)), W, H, 0.3);
    expect(inside(near, 'earth')).toBe(true);
    expect(inside(near, 'luna')).toBe(true);
    // In that view the two are a good part of the picture apart; in the whole-system view they are on one pixel.
    const apart = (v: MapView) => { const a = toScreen(v, sitePosition('earth', year), W, H), b = toScreen(v, sitePosition('luna', year), W, H); return Math.hypot(a.x - b.x, a.y - b.y); };
    expect(apart(near)).toBeGreaterThan(150);
    expect(apart(all)).toBeLessThan(1);
    expect(all.kmPerPx / near.kmPerPx).toBeGreaterThan(1000);
  });

  it('draws its scale as a bar of a round length about a sixth of the picture wide', () => {
    for (const kmPerPx of [50, 4000, 4e5, 2.5e7]) {
      const bar = scaleBar(kmPerPx, W), lead = bar.km / 10 ** Math.floor(Math.log10(bar.km));
      expect([1, 2, 5, 10]).toContain(Math.round(lead));
      expect(bar.px).toBeGreaterThan(W / 14);
      expect(bar.px).toBeLessThan(W / 2.5);
      expect(bar.px * kmPerPx).toBeCloseTo(bar.km, 6);
    }
    expect(AU_KM).toBeGreaterThan(1.49e8);
  });
});

describe('a body seen from a place', () => {
  it('is at its true size and distance where the camera can see that far, and otherwise fills the sky by as much', () => {
    // Earth from 2,000 km up: true size, true distance (ten scene units to the kilometre).
    const earth = apparent(6_371, 8_371);
    expect(earth).toEqual({ radius: 63_710, distance: 83_710 });
    // Luna from Earth, and Jupiter from among its moons, are beyond the camera's reach: brought in, the same angle across.
    for (const [radiusKm, distanceKm] of [[1_737, 384_400], [69_911, 249_911]] as const) {
      const a = apparent(radiusKm, distanceKm);
      expect(a.distance).toBe(SKY_REACH);
      expect(a.radius / a.distance).toBeCloseTo(radiusKm / distanceKm, 12);
    }
    // Luna from Earth is about half a degree across.
    const luna = apparent(1_737, 384_400);
    expect((2 * Math.atan(luna.radius / luna.distance) * 180) / Math.PI).toBeCloseTo(0.52, 1);
  });
});
