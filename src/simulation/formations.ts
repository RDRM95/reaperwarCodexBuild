import { v3, type Vec3 } from '@/core/vec3';
import type { ShipRole } from '@/data/types';
import type { FormationType } from './types';
import { BATTLESPACE_SCALE } from './constants';

/**
 * Formation slot assignment. Slots are expressed in fleet-local space: +z is
 * the fleet's facing, +x to the right, +y up. Distances in km. Capital ships
 * are spaced so that a two-kilometre Reaper or a kilometre-long dreadnought
 * does not overlap its neighbours.
 */

export interface SlotShip {
  id: string;
  role: ShipRole;
  lengthKm: number;
}

const tier = (role: ShipRole): number => {
  switch (role) {
    case 'reaper_capital':
    case 'dreadnought':
    case 'carrier':
      return 0;
    case 'cruiser':
    case 'reaper_destroyer':
      return 1;
    case 'frigate':
      return 2;
    case 'fighter':
      return 3;
  }
};

/** Symmetric spread of n items along an axis with spacing s: 0, +s, -s, +2s, ... */
function spreadIndex(i: number): number {
  if (i === 0) return 0;
  const k = Math.ceil(i / 2);
  return i % 2 === 1 ? k : -k;
}

const CHUNK_LIMITS = [8, 12, 16, 24];
/**
 * How far apart stations stand, as a share of the catalogue's spacing. While the battlespace was compressed to
 * 0.4 this was held at 0.55, the least that keeps hulls from overlapping: 1.375 times the battlespace's own
 * scale, and every battle was measured with fleets that wide for their guns' reach. The battlespace is larger now
 * (constants.ts) and stations keep that proportion to it, so a fleet is as wide against its range as it was.
 */
export const SLOT_SPREAD = 1.375;
export const SLOT_SCALE = Math.max(BATTLESPACE_SCALE * SLOT_SPREAD, 0.55);
// Original catalogue bounds for the four nominal layout tiers. Keeping this
// guard preserves established small ME layouts while bigger crossover/future
// hulls receive the same physical clearance used by large formations.
const NOMINAL_TIER_MAX_KM = [2.4, 0.56, 0.216, 0.018];
/** Half-height of a large fleet's altitude bands as a share of its frontage. */
export const ALTITUDE_BAND_SHARE = 0.07;
/** The most a battle group stands above or below its fleet's level, in slot units after scaling: six while stations stood at 0.55 of the catalogue's spacing, and in proportion since (SLOT_SCALE). */
export const ALTITUDE_BAND_LIMIT = 6 * (Math.max(BATTLESPACE_SCALE * 1.375, 0.55) / 0.55);

export function assignSlots(ships: SlotShip[], formation: FormationType, seed = 0): Map<string, Vec3> {
  const counts = [0, 0, 0, 0];
  for (const ship of ships) counts[tier(ship.role)]++;
  const ruled = RULED.has(formation);
  const large = ruled || counts.some((count, i) => count > CHUNK_LIMITS[i]);
  const raw = ruled ? assignRuled(ships, formation) : large ? assignBattleGroups(ships, formation, seed) : assignSlotsNominal(ships, formation, true);
  // Spacing between ships compresses with the battlespace, but never below
  // what keeps hulls from overlapping.
  const slots = new Map<string, Vec3>();
  for (const [id, v] of raw) slots.set(id, v3(v.x * SLOT_SCALE, v.y * SLOT_SCALE, v.z * SLOT_SCALE));
  const oversized = ships.some(ship => ship.lengthKm > NOMINAL_TIER_MAX_KM[tier(ship.role)]);
  // (A fleet with hulls beyond the catalogue's sizes is set out by clearance below, and is left to it.)
  if (!large && !oversized) trimStations(ships, slots);
  // (A scattered fleet is set down by a sequence that knows nothing of its neighbours, and at thirty ships two of
  // its hulls stood within 1.3 of their combined radii: the audit of 21 Dec 2026. It is cleared like a large one.)
  if (large || oversized || formation === 'dispersed') separateFormationHulls(ships, slots);
  return slots;
}

/** The formations that are set out by rule at any size of fleet, and are not broken into battle groups. */
const RULED: ReadonlySet<FormationType> = new Set<FormationType>(['wall', 'echelon', 'globe', 'crescent']);

/**
 * Four formations that keep their shape whatever the size of the fleet (21 Dec 2026).
 *
 * The audit behind them: above a dozen hulls of a kind a fleet is set out as battle groups, each given a local
 * formation by lot, and measured at 123 ships a "line abreast" was 84 units wide and 58 deep, a "defensive
 * screen" 90 by 52 and a "capital column" 35 by 35: at that size the order chosen made little difference to the
 * shape. Those are left as they are (every large battle in the game is fought in them). These four are ruled:
 * the same figure at eight ships and at eight hundred, scaled to the number in each rank.
 *
 * Ahead is +z, right is +x, up is +y, in the catalogue's spacing (assignSlots scales it and then clears hulls).
 */
function assignRuled(ships: SlotShip[], formation: FormationType): Map<string, Vec3> {
  const slots = new Map<string, Vec3>();
  const byTier: SlotShip[][] = [[], [], [], []];
  for (const s of ships) byTier[tier(s.role)].push(s);
  const [caps, cruisers, frigates, fighters] = byTier;
  const capSpacing = Math.max(3.4, ...caps.map((c) => (c.lengthKm * 1.9) / Math.max(BATTLESPACE_SCALE, 0.55)));
  const spacing = [capSpacing, 2.6, 1.9, 0.7];
  const centred = (i: number, n: number): number => i - (n - 1) / 2;
  switch (formation) {
    case 'wall': {
      // Each kind of ship a flat rectangle, two and a half times as wide as it is high, the kinds one behind
      // another and stepped half a place up and across so that each fires between the two ahead of it.
      [caps, cruisers, frigates, fighters].forEach((group, t) => {
        const s = spacing[t], cols = Math.max(1, Math.ceil(Math.sqrt(group.length * 2.5))), rows = Math.ceil(group.length / cols);
        const z = [-3.2, 0, 3.2, 7][t], step = t % 2 ? 0.5 : 0;
        group.forEach((ship, i) => {
          const row = Math.floor(i / cols), inRow = row === rows - 1 ? group.length - row * cols : cols;
          slots.set(ship.id, v3((centred(i % cols, inRow) + step * (inRow > 1 ? 1 : 0)) * s, (centred(row, rows) + step) * s * 0.9, z));
        });
      });
      break;
    }
    case 'echelon': {
      // Each kind a slanted line, its left forward and its right refused; a long line is stacked in ranks above
      // and below so that it stays a line and not a diagonal across the whole battle.
      [caps, cruisers, frigates, fighters].forEach((group, t) => {
        const s = spacing[t], perRank = [8, 12, 16, 24][t], ranks = Math.ceil(group.length / perRank);
        const z = [-4, 0, 4, 8][t];
        group.forEach((ship, i) => {
          const rank = Math.floor(i / perRank), inRank = rank === ranks - 1 ? group.length - rank * perRank : perRank, k = centred(i % perRank, inRank);
          slots.set(ship.id, v3(k * s, centred(rank, ranks) * s * 1.1 + (t % 2 ? 0.6 : 0), z - k * s * 0.6));
        });
      });
      break;
    }
    case 'globe': {
      // The heavy ships in a knot at the centre; cruisers, then frigates, on shells about them, flattened to
      // three fifths of their height since the battle is fought nearer level than not.
      const shell = (group: SlotShip[], radius: number): void => group.forEach((ship, i) => {
        const y = group.length === 1 ? 0 : 1 - (2 * (i + 0.5)) / group.length, ring = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.399963;
        slots.set(ship.id, v3(Math.cos(a) * ring * radius, y * radius * 0.6, Math.sin(a) * ring * radius));
      });
      const need = (n: number, s: number): number => s * Math.sqrt(Math.max(1, n) / (4 * Math.PI)) * 1.6;
      const core = caps.length <= 1 ? 0 : Math.max(capSpacing * 0.6, need(caps.length, capSpacing));
      shell(caps, core);
      const inner = Math.max(core + 3, need(cruisers.length, spacing[1]));
      shell(cruisers, inner);
      const outer = Math.max(inner + 2.6, need(frigates.length, spacing[2]));
      shell(frigates, outer);
      shell(fighters, outer + 2.5);
      break;
    }
    case 'crescent': {
      // Each kind on an arc that opens toward the enemy: the heavy ships on a shallow one at the centre and
      // back, the cruisers outside them, the frigates on the horns, furthest forward.
      [caps, cruisers, frigates, fighters].forEach((group, t) => {
        const s = spacing[t], half = [0.5, 0.95, 1.25, 1.25][t], perRank = [10, 18, 28, 40][t], ranks = Math.ceil(group.length / perRank);
        const back = [-5, -2, 0, 3][t];
        group.forEach((ship, i) => {
          const rank = Math.floor(i / perRank), inRank = rank === ranks - 1 ? group.length - rank * perRank : perRank;
          // The radius that gives this many ships this spacing round this much of an arc, never tighter than the kind inside it.
          const radius = Math.max([4, 8, 11, 13][t], (Math.max(1, inRank - 1) * s) / (2 * half));
          const a = inRank === 1 ? 0 : (centred(i % perRank, inRank) / ((inRank - 1) / 2)) * half;
          slots.set(ship.id, v3(Math.sin(a) * radius, centred(rank, ranks) * s * 1.1, back + (1 - Math.cos(a)) * radius));
        });
      });
      break;
    }
    default: break;
  }
  return slots;
}

/** Keep mixed tiers clear without moving established small-fleet layouts. */
function separateFormationHulls(ships: SlotShip[], slots: Map<string, Vec3>): void {
  const cellSize = Math.max(0.1, ...ships.map((ship) => ship.lengthKm * 1.1));
  const cells = new Map<string, { pos: Vec3; radius: number }[]>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  // Place the largest tiers first so escort clearance cannot displace a capital.
  const ordered = ships.map((ship, index) => ({ ship, index })).sort((a, b) => tier(a.ship.role) - tier(b.ship.role) || a.index - b.index);
  for (const { ship } of ordered) {
    const pos = slots.get(ship.id)!;
    const origin = { ...pos };
    const radius = Math.max(0.01, ship.lengthKm * 0.55);
    const step = Math.max(0.08, ship.lengthKm * 1.1);
    let attempt = 0;
    for (;;) {
      const cx = Math.floor(pos.x / cellSize), cy = Math.floor(pos.y / cellSize), cz = Math.floor(pos.z / cellSize);
      let overlaps = false;
      for (let x = cx - 1; x <= cx + 1 && !overlaps; x++) {
        for (let y = cy - 1; y <= cy + 1 && !overlaps; y++) {
          for (let z = cz - 1; z <= cz + 1 && !overlaps; z++) {
            for (const other of cells.get(key(x, y, z)) ?? []) {
              if (Math.hypot(pos.x - other.pos.x, pos.y - other.pos.y, pos.z - other.pos.z) < radius + other.radius) {
                overlaps = true;
                break;
              }
            }
          }
        }
      }
      if (!overlaps) {
        const k = key(cx, cy, cz);
        const cell = cells.get(k) ?? [];
        cell.push({ pos, radius });
        cells.set(k, cell);
        break;
      }
      // Search nearby lateral stations instead of stacking displaced escorts
      // into a vertical tower. This runs only on assignment, never per frame.
      const angle = ++attempt * 2.399963229728653;
      const searchRadius = Math.sqrt(attempt) * step;
      pos.x = origin.x + Math.cos(angle) * searchRadius;
      pos.z = origin.z + Math.sin(angle) * searchRadius;
      pos.y = origin.y + Math.sin(attempt * 1.7) * step * 0.35;
    }
  }
}

/**
 * How far a ship of a small fleet stands off its ruled station, as shares of its own length (or of
 * `TRIM_FLOOR_KM` for a hull shorter than that): fore and aft, to either side, and up and down.
 */
export const STATION_TRIM = { along: 0.55, across: 0.3, height: 0.26 }, TRIM_FLOOR_KM = 0.3;

/**
 * The owner, 20 Dec 2026: "a organic element to fleets in general". A large fleet is laid out in uneven battle
 * groups (assignBattleGroups), but a fleet small enough for one ruled formation stood on it exactly: every cruiser
 * the same distance from the next, all on one level, like pieces on a board. Each ship of such a fleet now keeps
 * station a little off its mark, by an amount of its own that it holds for the battle: ahead or astern by up to
 * a quarter of its length or so, to one side by less, and above or below. The formation is the same formation.
 *
 * Reapers keep their ruled order, as in a large fleet; small craft fly in wings off their own leaders. The trim
 * is fixed at deployment from the layout's own noise, not the battle's dice.
 */
function trimStations(ships: SlotShip[], slots: Map<string, Vec3>): void {
  // By a ship's place in its fleet and nothing else: a small fleet is set out the same whatever the battle's seed.
  const seed = 0x51ed;
  ships.forEach((ship, index) => {
    if (ship.role === 'fighter' || ship.role === 'reaper_capital' || ship.role === 'reaper_destroyer') return;
    const slot = slots.get(ship.id);
    if (!slot) return;
    const size = Math.max(ship.lengthKm, TRIM_FLOOR_KM);
    slot.x += (layoutNoise(seed, index, 41) - 0.5) * size * STATION_TRIM.across;
    slot.y += (layoutNoise(seed, index, 42) - 0.5) * size * STATION_TRIM.height;
    slot.z += (layoutNoise(seed, index, 43) - 0.5) * size * STATION_TRIM.along;
  });
}

/** Stable, independent layout noise. Never use the combat RNG: layouts must be
 * reproducible without changing weapon rolls, AI decisions or replay events. */
function layoutNoise(seed: number, index: number, salt: number): number {
  let x = (seed ^ Math.imul(index + 1, 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Different groups may use a local tactical screen or assault wedge, while
 * the overall fleet still respects its ordered line, column or broad wedge.
 * Chosen at deployment only; no artificial random movement during combat. */
function localFormation(formation: FormationType, seed: number, index: number): FormationType {
  const roll = layoutNoise(seed, index, 17);
  switch (formation) {
    case 'line_abreast': return roll < 0.43 ? 'line_abreast' : roll < 0.68 ? 'defensive_screen' : roll < 0.87 ? 'strike_wedge' : 'fighter_screen';
    case 'strike_wedge': return roll < 0.55 ? 'strike_wedge' : roll < 0.78 ? 'line_abreast' : 'defensive_screen';
    case 'defensive_screen': return roll < 0.61 ? 'defensive_screen' : roll < 0.85 ? 'line_abreast' : 'fighter_screen';
    case 'fighter_screen': return roll < 0.60 ? 'fighter_screen' : roll < 0.85 ? 'defensive_screen' : 'line_abreast';
    case 'capital_column': return roll < 0.82 ? 'capital_column' : 'line_abreast';
    case 'dispersed': return roll < 0.6 ? 'dispersed' : roll < 0.85 ? 'defensive_screen' : 'line_abreast';
    default: return formation;
  }
}

/** Organics should not resolve into identical rows of cloned battle groups.
 * Uneven task-group strengths, distinct local formations and broad strategic
 * salients create a different overview silhouette for each scenario seed.
 * Individual tactical clearance is maintained by separateFormationHulls().
 * The layout costs O(N + G log G) on assignment; nothing runs per render frame.
 * Reaper-only formations deliberately keep their ordered pressure-wave look. */
function assignBattleGroups(ships: SlotShip[], formation: FormationType, seed: number): Map<string, Vec3> {
  const members: SlotShip[][] = [[], [], [], []];
  for (const ship of ships) members[tier(ship.role)].push(ship);
  const limits = [4, 6, 8, 12];
  const count = Math.max(...members.map((group, i) => Math.ceil(group.length / limits[i])));
  const groups: SlotShip[][] = Array.from({ length: count }, () => []);
  const reapers = members[0].every(s => s.role === 'reaper_capital')
    && members[1].every(s => s.role === 'reaper_destroyer')
    && members[2].length === 0 && members[0].length + members[1].length > 0;

  members.forEach((roleShips, role) => {
    if (reapers) {
      roleShips.forEach((ship, i) => groups[i % count].push(ship));
      return;
    }
    // Vary cruiser, escort and capital concentrations *independently* so
    // adjacent groups are not identical 4/6/8/12 templates.
    const weights = groups.map((_, i) => 0.60 + layoutNoise(seed, i, 30 + role) * 1.20);
    const sum = weights.reduce((a, b) => a + b, 0);
    const expected = weights.map(w => roleShips.length * w / sum);
    const quotas = expected.map(Math.floor);
    const remaining = roleShips.length - quotas.reduce((a, b) => a + b, 0);
    const fractions = expected.map((n, i) => ({ i, fraction: n - quotas[i] }))
      .sort((a, b) => b.fraction - a.fraction || a.i - b.i);
    for (let i = 0; i < remaining; i++) quotas[fractions[i].i]++;
    let cursor = 0;
    for (let i = 0; i < count; i++)
      for (let k = 0; k < quotas[i]; k++) groups[i].push(roleShips[cursor++]);
  });

  const layouts = groups.map((group, i) =>
    assignSlotsNominal(group, reapers ? formation : localFormation(formation, seed, i)));
  let width = 0, depth = 0;
  for (const layout of layouts) {
    const positions = [...layout.values()];
    if (!positions.length) continue;
    width = Math.max(width, Math.max(...positions.map(p => p.x)) - Math.min(...positions.map(p => p.x)));
    depth = Math.max(depth, Math.max(...positions.map(p => p.z)) - Math.min(...positions.map(p => p.z)));
  }
  const clearance = Math.max(1.8, ...ships.map(ship => ship.lengthKm * 2.5)) / SLOT_SCALE;
  const lateralStride = width + clearance;
  const rearStride = Math.max(depth + clearance, lateralStride * 0.42);
  const wings = Math.max(1, Math.ceil(Math.sqrt(count * 1.6)));
  // Half the height of the fleet's altitude bands: a share of its frontage, bounded so the top and bottom of a very
  // large fleet stay within reach of the same enemy.
  const bandHeight = Math.min(Math.min(wings, count) * lateralStride * ALTITUDE_BAND_SHARE, ALTITUDE_BAND_LIMIT / SLOT_SCALE);
  const slots = new Map<string, Vec3>();

  layouts.forEach((layout, index) => {
    const wave = Math.floor(index / wings);
    const waveCount = Math.min(wings, count - wave * wings);
    const column = index % wings;
    const mean = Array.from({ length: waveCount }, (_, i) => spreadIndex(i))
      .reduce((a, b) => a + b, 0) / waveCount;
    const wing = spreadIndex(column) - mean;
    const phase = index * 2.399963229728653;
    let x = wing * lateralStride;
    let z = -wave * rearStride;
    // Altitude bands. A fleet is a volume, not a sheet: the centre group of the leading wave keeps the fleet's level
    // and the groups either side of it step alternately below and above, further out the further they stand from the
    // centre. A following wave takes the opposite band, so it stands over or under the gap ahead of it and not
    // directly astern of another group.
    const rank = Math.ceil(column / 2);
    const band = column === 0 && wave === 0 ? 0
      : ((rank + wave) % 2 === 0 ? 1 : -1) * (0.45 + 0.55 * Math.min(1, Math.abs(wing) / Math.max(1, (wings - 1) / 2)));
    let y = band * bandHeight;
    switch (formation) {
      case 'strike_wedge': z -= Math.abs(x) * 0.32; break;
      case 'defensive_screen': z -= wing * wing * lateralStride * 0.09; break;
      case 'fighter_screen': z -= Math.abs(x) * 0.12; break;
      case 'line_abreast': z -= wing * wing * lateralStride * 0.035; break;
      case 'capital_column': {
        const columns = Math.min(3, Math.ceil(Math.sqrt(count)));
        x = spreadIndex(index % columns) * lateralStride * 0.8;
        z = -Math.floor(index / columns) * rearStride;
        break;
      }
      case 'dispersed': {
        const radius = Math.sqrt(index) * lateralStride * 0.74;
        x = Math.cos(phase) * radius * 1.25;
        z = Math.sin(phase) * radius * 0.65;
        break;
      }
    }
    if (reapers) {
      x += (wave % 2) * lateralStride * 0.2;
      y += (wave % 2) * clearance * 0.22;
    } else {
      // Independent salients, reserve pockets and changing frontage make the
      // *whole fleet* asymmetric in free-camera zoom, not just the hull spacing.
      // Preserve the strategic order: columns remain deep, lines remain wide.
      const isColumn = formation === 'capital_column';
      const flank = layoutNoise(seed, index, 1) - 0.5;
      const advance = layoutNoise(seed, index, 2) - 0.5;
      x += flank * lateralStride * (isColumn ? 0.14 : 0.74);
      z += advance * rearStride * (isColumn ? 0.30 : 0.88);
      // Some battlegroups temporarily form reserves or forward assault salients.
      const commitment = layoutNoise(seed, index, 3);
      if (commitment < 0.19) z -= rearStride * 0.28;
      else if (commitment > 0.84) z += rearStride * 0.28;
      y += (layoutNoise(seed, index, 4) - 0.5) * clearance * 0.28;
    }

    const local = [...layout.values()];
    if (!local.length) return;
    const centreX = (Math.min(...local.map(p => p.x)) + Math.max(...local.map(p => p.x))) / 2;
    const centreZ = (Math.min(...local.map(p => p.z)) + Math.max(...local.map(p => p.z))) / 2;
    const yaw = reapers ? 0 : (layoutNoise(seed, index, 5) - 0.5) * 0.34;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const scaleX = reapers ? 1 : 0.84 + layoutNoise(seed, index, 6) * 0.32;
    const scaleZ = reapers ? 1 : 0.84 + layoutNoise(seed, index, 7) * 0.36;
    [...layout].forEach(([id, p], localIndex) => {
      const localX = (p.x - centreX) * scaleX;
      const localZ = (p.z - centreZ) * scaleZ;
      const dx = localX * cos - localZ * sin;
      const dz = localX * sin + localZ * cos;
      // Fixed per-hull station offsets prevent repeated internal diamonds,
      // without making ships wander randomly as the battle progresses.
      const trim = reapers ? 0 : layoutNoise(seed ^ Math.imul(index + 1, 0x71e2a9b7), localIndex, 8) - 0.5;
      const trimZ = reapers ? 0 : layoutNoise(seed ^ Math.imul(index + 1, 0x4cf5ad43), localIndex, 9) - 0.5;
      // Keep the fleet's overall frontage compatible with existing battlespace
      // and weapon-range assumptions. Collision clearance is resolved after.
      const boundedX = (x + dx + trim * clearance * 0.24) * (reapers ? 1 : 0.72);
      slots.set(id, v3(
        boundedX,
        y + p.y + trimZ * clearance * 0.11,
        z + centreZ + dz - Math.abs(dx) * 0.06 + trimZ * clearance * 0.26,
      ));
    });
  });
  // The bands are measured from the fleet's own level: on average its hulls stand where its anchor is, so a fleet
  // ordered to an altitude lane is centred on that lane.
  let meanY = 0;
  for (const slot of slots.values()) meanY += slot.y;
  meanY /= Math.max(1, slots.size);
  for (const slot of slots.values()) slot.y -= meanY;
  return slots;
}

/**
 * @param sized whether a screen's arcs and a column's flanks are sized to the number of ships on them. They are
 *   for a small fleet set out whole. A battle group of a large fleet keeps the fixed figures: the large fleets'
 *   layouts are built round them, and sizing them narrowed every large fleet in the game (found by the tests of
 *   battle-group shape, 21 Dec 2026).
 */
function assignSlotsNominal(ships: SlotShip[], formation: FormationType, sized = false): Map<string, Vec3> {
  const slots = new Map<string, Vec3>();
  const byTier: SlotShip[][] = [[], [], [], []];
  for (const s of ships) byTier[tier(s.role)].push(s);
  const [caps, cruisers, frigates, fighters] = byTier;

  const capSpacing = Math.max(3.2, ...caps.map((c) => (c.lengthKm * 1.7) / Math.max(BATTLESPACE_SCALE, 0.55)));
  const cruSpacing = 2.2;
  const friSpacing = 1.6;

  switch (formation) {
    case 'line_abreast': {
      caps.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * capSpacing, 0, 0)));
      cruisers.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * cruSpacing * 1.3, (i % 2 ? 1 : -1) * 1.2, 4)));
      frigates.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * friSpacing * 1.6, (i % 3) * 1.0 - 1, 9)));
      fighters.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * 0.6, 2 + (i % 4) * 0.5, 13)));
      break;
    }
    case 'defensive_screen': {
      caps.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * capSpacing * 0.9, 0, -4)));
      // The arcs were of one size whatever stood on them, and three cruisers and four frigates were strung across
      // 25 units, as wide as a fleet four times their number (the audit of 21 Dec 2026). An arc is now as wide as
      // its ships need, up to the size it always was: a fleet of ten cruisers and sixteen frigates is unchanged.
      const cruArc = sized ? Math.min(9, Math.max(3, cruisers.length * 1.15)) : 9, friArc = sized ? Math.min(14, Math.max(cruArc + 2, frigates.length * 0.9)) : 14;
      cruisers.forEach((s, i) => {
        const a = (i / Math.max(1, cruisers.length - 1) - 0.5) * Math.PI * 0.8;
        slots.set(s.id, v3(Math.sin(a) * cruArc, (i % 2 ? 1 : -1) * 1.5, 3 + Math.cos(a) * 4));
      });
      frigates.forEach((s, i) => {
        const a = (i / Math.max(1, frigates.length - 1) - 0.5) * Math.PI * 1.1;
        slots.set(s.id, v3(Math.sin(a) * friArc, ((i % 3) - 1) * 2.0, 7 + Math.cos(a) * 6));
      });
      fighters.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * 0.8, 3 + (i % 3) * 0.6, 12)));
      break;
    }
    case 'strike_wedge': {
      caps.forEach((s, i) => {
        const k = Math.ceil(i / 2);
        slots.set(s.id, v3(spreadIndex(i) * capSpacing * 0.8, 0, -k * capSpacing * 0.7));
      });
      cruisers.forEach((s, i) => {
        const k = Math.ceil(i / 2);
        slots.set(s.id, v3(spreadIndex(i) * cruSpacing * 1.4 + (i % 2 ? 2 : -2), (i % 2 ? 1 : -1) * 1.8, -2 - k * 1.2));
      });
      frigates.forEach((s, i) => {
        const k = Math.ceil(i / 2);
        slots.set(s.id, v3(spreadIndex(i) * friSpacing * 2.2, ((i % 3) - 1) * 1.5, 3 - k * 0.8));
      });
      fighters.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * 0.6, 2.5 + (i % 3) * 0.5, 6)));
      break;
    }
    case 'capital_column': {
      caps.forEach((s, i) => slots.set(s.id, v3(0, 0, -i * capSpacing)));
      cruisers.forEach((s, i) =>
        slots.set(s.id, v3((i % 2 ? 1 : -1) * (cruSpacing * 2.2), (i % 4 < 2 ? 1 : -1) * 1.5, -Math.floor(i / 2) * 2.5 + 2)),
      );
      // (Six units out to either side whatever their number, which made a column of eight ships four times as wide
      // as it was deep: with eight frigates or fewer they now stand in at three and a half.)
      const flank = sized && frigates.length <= 8 ? 3.5 : 6;
      frigates.forEach((s, i) =>
        slots.set(s.id, v3((i % 2 ? 1 : -1) * (flank + (i % 4) * 1.2), ((i % 3) - 1) * 2.5, -Math.floor(i / 2) * 1.8 + 4)),
      );
      fighters.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * 0.6, 3 + (i % 3) * 0.5, 8)));
      break;
    }
    case 'fighter_screen': {
      caps.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * capSpacing, 0, -6)));
      cruisers.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * cruSpacing * 1.4, (i % 2 ? 1 : -1) * 1.5, -2)));
      frigates.forEach((s, i) => slots.set(s.id, v3(spreadIndex(i) * friSpacing * 1.6, ((i % 3) - 1) * 1.5, 3)));
      fighters.forEach((s, i) => {
        const a = (i / Math.max(1, fighters.length - 1) - 0.5) * Math.PI;
        slots.set(s.id, v3(Math.sin(a) * 12, ((i % 5) - 2) * 1.2, 10 + Math.cos(a) * 5));
      });
      break;
    }
    case 'dispersed': {
      // Deterministic pseudo-scatter from index.
      const scatter = (i: number, scaleX: number, scaleZ: number): Vec3 => {
        const g = (i * 0.618034) % 1;
        const h = (i * 0.754877) % 1;
        return v3((g - 0.5) * scaleX, ((i * 0.382) % 1 - 0.5) * 6, (h - 0.5) * scaleZ);
      };
      caps.forEach((s, i) => slots.set(s.id, scatter(i + 1, caps.length * capSpacing * 1.4, 14)));
      cruisers.forEach((s, i) => slots.set(s.id, scatter(i + 7, 30, 18)));
      frigates.forEach((s, i) => slots.set(s.id, scatter(i + 19, 40, 22)));
      fighters.forEach((s, i) => slots.set(s.id, scatter(i + 41, 24, 10)));
      break;
    }
  }
  return slots;
}

/** Convert a fleet-local slot to world space given anchor position and heading (unit, y≈0). */
export function slotToWorld(anchor: Vec3, heading: Vec3, slot: Vec3): Vec3 {
  // right = heading × up
  const rx = heading.z;
  const rz = -heading.x;
  return v3(
    anchor.x + rx * slot.x + heading.x * slot.z,
    anchor.y + slot.y,
    anchor.z + rz * slot.x + heading.z * slot.z,
  );
}
