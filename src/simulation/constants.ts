/**
 * Battlespace compression. Catalogue ranges and speeds are expressed in
 * "nominal km"; the simulation multiplies every distance and speed by this
 * factor so that a two-kilometre Reaper and a forty-kilometre engagement
 * range can share a camera frame. Ship lengths are NOT scaled, so hulls read
 * at their true relative sizes. Flight times, closing times and the balance
 * are unaffected because speeds and ranges scale together.
 *
 * 0.65 since 21 Dec 2026; it was 0.4. The owner: "range feels shorts?", then "do the range batch next". Lines
 * that opened fire fifteen Reaper-lengths apart now do so at twenty-four. Stations in a formation keep their
 * proportion to it (formations.ts, SLOT_SPREAD); ship sizes, as before, do not change.
 */
export const BATTLESPACE_SCALE = 0.65;
