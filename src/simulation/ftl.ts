import { dot, normalize, scale, sub, v3, type Vec3 } from '@/core/vec3';
import type { ShipState } from './types';

/**
 * A fleet's jump inside a battle (the owner, 21 Dec 2026: "the mega dreadnaughts take forever to arrive in battle,
 * its space, mass effect tech ... ftl jumps should appear so player can choose to traverse the distance faster,
 * stay at sublight or wait (so they can align formations)").
 *
 * A fleet that is a long way from the enemy can cross the distance in one jump and arrive, in the formation it
 * left in, just outside the reach of the enemy's guns: close enough that the battle begins, not so close that it
 * arrives under them. A fleet that outranges its enemy arrives able to fire. The drive takes a few seconds to spin up, in which the fleet carries on as it
 * was, and a good while to charge again.
 *
 * By the Codex a ship cannot fight at FTL and discharges its drive core after it; the figures here are the game's.
 */
/** Seconds between the order and the jump. */
export const FTL_SPIN_UP = 4;
/** Seconds before the same fleet can jump again. */
export const FTL_RECHARGE = 45;
/** A fleet arrives with its nearest hull this many of the enemy's reaches from the nearest enemy. */
export const FTL_STANDOFF = 1.12;
/** A jump shorter than this share of that reach is not worth the drive, and is not offered. */
export const FTL_LEAST = 0.35;
/** A fleet the game commands waits this long after it arrives before it jumps: the other side's time to choose. */
export const FTL_PATIENCE = 12;

/**
 * How far this fleet would jump, and which way, or undefined if a jump would gain it nothing.
 *
 * @param anchor the fleet's place.
 * @param own the fleet's hulls that would go.
 * @param enemies the enemy's warships.
 * @param reach the enemy's gun range.
 */
export function jumpOffer(anchor: Vec3, own: readonly ShipState[], enemies: readonly ShipState[], reach: number): { delta: Vec3; distance: number } | undefined {
  if (!own.length || !enemies.length || !(reach > 0)) return undefined;
  let cx = 0, cz = 0;
  for (const e of enemies) { cx += e.pos.x; cz += e.pos.z; }
  const flat = v3(cx / enemies.length - anchor.x, 0, cz / enemies.length - anchor.z);
  if (flat.x * flat.x + flat.z * flat.z < 1e-9) return undefined;
  const dir = normalize(flat);
  let nearest = Infinity, front = -Infinity;
  for (const e of enemies) nearest = Math.min(nearest, dot(sub(e.pos, anchor), dir) - e.radiusKm);
  for (const s of own) front = Math.max(front, dot(sub(s.pos, anchor), dir) + s.radiusKm);
  const distance = nearest - front - FTL_STANDOFF * reach;
  if (distance < FTL_LEAST * reach) return undefined;
  return { delta: scale(dir, distance), distance };
}
