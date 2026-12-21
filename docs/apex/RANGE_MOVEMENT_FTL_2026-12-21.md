# Range, movement, FTL, formations and the bridge — 21 Dec 2026

Unpublished at the time of writing: on `claude/beautiful-volta-kq8793`, not on the default branch.

Everything here was rendered in software (Chromium with SwiftShader). Nobody has seen it on a graphics card, and
no sound was heard: sounds are measured in tests, not listened to.

## What the owner asked for

Over several messages on 20 and 21 Dec: range "feels short"; the Reaper gun "still a bit too light and laser
like" and "when beams miss they stop dead"; mass-round trails as the games show them; labels that "vibrate when
follow cam is on"; "hollow holes you can see through"; "reapers can one shot ships, improve and expand effect";
"dont like the hover and sit and shoot effect"; "too much stunt flyer from fighters"; "only the geth should be so
uniform ... each faction should have a unique fighting doctrine"; "the mega dreadnaughts take forever to arrive
... ftl jumps should appear so player can choose to traverse the distance faster, stay at sublight or wait";
"formations need overhaul) audit and find flaw"; "fleet unit numbers ease of use"; "clipping on cockpit view of
fighters and bridge screen clip into railing"; "not just reskins".

## 1. Range

`BATTLESPACE_SCALE` went from 0.4 to 0.65 of the catalogue's distances. Weapon range, projectile speed, blast
radius, ship speed, acceleration and sensor range all scale with it; hull sizes do not. First shots that opened at
15 Reaper lengths now open at 24.

Formations keep their old proportion to range (`SLOT_SPREAD`), fighter wing spacing and the separation rule's
stopping reach scale with the battlespace, and the tracer colour rule no longer assumes 0.4.

Measured on standard battles before and after: the same winners in the one-sided ones; close fights turn either
way with the seed, as they did.

## 2. The Reaper gun, rounds, damage, labels

- **Stream.** A thicker core in a soft red sheath, a glare at the emitter. Its head takes 0.3 s to run out to the
  target, it surges as it starts, and it runs out for 0.3 s after the gun stops. A stream that misses carries on
  to 2.4 times the range and thins to a point.
- **One-shot kills.** A ship destroyed under a Reaper's stream dies with six explosions walked along the hull in
  half a second and a larger one at the middle, on top of its ordinary destruction. Seven sprites and a ring a kill.
- **Rounds** are the pale blue-white of the games (they were amber) and fade over the last third of a second of
  their flight instead of vanishing.
- **Holes.** Burn-through is capped to a seventh of a hull's length except for a nuclear death (it was up to
  half), and a wreck at the end of its life goes in a blast rather than dissolving into thin sheets.
- **Labels** are laid where ships are drawn (between simulation steps), so they are steady under the follow camera.

Reference for the look: the owner's atlas pictures, looked at and not committed. Two web searches found no usable
description of the games' weapon effects, and the Mass Effect wiki is not reachable from the session.

## 3. No hull sits and shoots: each navy's fighting way

`src/simulation/fightingWay.ts`. A warship in range used to steer for a fixed station and stop there. Its station
now moves in a loop: across the enemy's front, a little above and below, and in toward the enemy and back.

| Navy | Across | In and out | Beat (s) | Together | In a line |
|---|---|---|---|---|---|
| Alliance | 0.30 | 0.08 | 46 | 0.35 | The line worked by divisions |
| Turian | 0.14 | 0.18 | 60 | 0.65 | Ranks kept; presses in and eases off |
| Asari | 0.42 | 0.14 | 34 | 0.10 | Never still; wide sweeps, each in its own time |
| Salarian | 0.20 | 0.36 | 30 | 0.15 | Strike and fade |
| Quarian | 0.30 | 0.10 | 40 | 0 | A swarm of captains |
| Geth | 0.26 | 0.10 | 40 | 1 | One mind: the fleet moves as one body |
| Cerberus | 0.22 | 0.30 | 28 | 0.20 | Quick drives in at the enemy |
| Reaper | 0.16 | 0 | 72 | 0.15 | Never gives ground; a slow drift across its prey |

"Across" and "in and out" are shares of a hull's own top speed. No swing is wider than half the distance between
two places in a line, so fleets side by side do not swing into each other. It uses no random numbers.

**Measured** (share of the time a ship in range of its target is nearly still, under 15 % of its speed):

| | Before | After |
|---|---|---|
| Alliance dreadnoughts, line battle | 51 to 52 % | 18 to 25 % |
| Turian dreadnoughts | 37 to 42 % | 15 to 25 % |
| Reaper capital ships, large battle | 14 to 26 % | 14 to 19 % |
| Reaper destroyers, large battle | 28 to 34 % | 19 % |

Frigates and cruisers were already under way (1 to 15 % nearly still) and are much as they were.

Over 21 measured battles the same side won in 20; no two hulls of one side came nearer than 1.3 of their combined
radii (1.4 before).

**Fighters.** The weave on a strike run is halved and slowed (8 s, 5 % of the way left, 0.4 km at most; it was
5 s, 12 %, 0.9 km). Wing-mates of every navy but the geth hold a place of their own a little off the ruled one.

## 4. FTL inside a battle

`src/simulation/ftl.ts`. A fleet a long way from the enemy can jump: its drives spin up for 4 s, then every hull
moves by the same step in one instant and the fleet arrives in the formation it left in, its nearest hull 1.12 of
the enemy's reach from the nearest enemy. The drive then takes 45 s to charge. A jump shorter than 0.35 of that
reach is not offered.

- **The choice.** While a jump is on offer the HUD asks once: FTL jump (J), stay at sublight, or hold and form up.
- **The enemy** jumps 12 s after it arrives, if a jump is worth making.
- **Off by default in the simulation**, on by default in the game (Settings → FTL in battle). A headless battle is
  exactly as it was.
- **Drawn** as a blue-white glow on each hull while it spins up, then a streak from where it was to where it is and
  a flash at each end. A fleet arriving in a battle already begun flashes in; a fleet leaving a place in a system
  battle spins up and streaks out.
- **Sounds**: `ftl_charge` and `ftl_jump`, new.

**What it does not do.** By the Codex a ship crosses a system in under a second and discharges its core
afterwards; the spin-up, standoff and recharge figures are the game's own. In the chapter with the Titans no
jump is offered to the Reapers, because the Titans' reach (75 units) is longer than the starting distance. The
system map already showed fleets crossing between places; it is unchanged.

## 5. Formations

**Audit** (every formation, three fleet sizes, three seeds; every change between formations):

1. A small fleet in a defensive screen or a capital column was spread as wide as one four times its size (3
   cruisers and 4 frigates across 25 units). **Fixed**: 10 units. A fleet of ten cruisers and sixteen frigates is
   unchanged, and so is any fleet large enough to be set out as battle groups (the first version of this fix
   narrowed those too, which three older tests caught).
2. A scattered fleet of thirty stood two hulls within 1.3 of their combined radii. **Fixed**: cleared like a large
   fleet.
3. Above a dozen hulls of a kind every formation comes out as much the same block: at 123 ships a line abreast
   measured 84 by 58 units, a defensive screen 90 by 52, a capital column 35 by 35. **Not changed**: every large
   battle in the game is fought in these, and changing them would move all of them.
4. A change of formation takes 10 to 35 s for a fleet of thirty and no two hulls come nearer than 1.18 of their
   combined radii during any of the changes measured. No fault found.

**New**: four formations that keep one figure at any size, beside the six: **wall** (flat, ranks above and
below), **echelon** (a slanted line), **globe** (escorts in a shell about the heavy ships), **crescent** (horns
forward). Ten in all.

**In a battle** every formation is a button drawn from its own layout, with a line under them saying what the
current one is for. F steps to the next, Shift+F back.

**In Custom Battle** a fleet's numbers are set by a size (Patrol 10, Squadron 30, Fleet 80, Armada 200, in the
fleet's own proportions), ½ and ×2, a − and + either side of each number (Shift: five), Match enemy, Default and
Clear.

## 6. Cockpit and bridge

- **Fighter cockpit.** The near plane was 2 m and the seat is 2 m over the fuselage, so the pilot's own craft was
  cut away. It is now a fiftieth of the hull's length.
- **Side screens** on a bridge are clamped to the near side of the rail, a hand above it. The rail ran through
  the middle of them.
- **Each navy's bridge is its own build**: turian narrower with hard-leaning walls and a band of glass; asari
  wide, low-silled, with the largest plot; salarian close with more stations; quarian cramped and low; geth with a
  slit for glass; Cerberus square-sided with the most. The instruments are in the same places in all of them.

## Found on the way to publishing

The cinematic director lost a ship from the picture in about one battle in a hundred (once on the checks): a pair
one nearly above the other, which the larger battlespace makes more common, was given a rise or a push that tilts
or closes past the upper ship. Such a pair is now given an arc (`steadyMove` in `src/rendering/director.ts`).

A second, marginal case turned up in a wider scan (a ship 1 % beyond the edge for under a second), so there is now
a guard after every framing and move: the camera of a directed shot stands back until what the shot is of is
inside 88 % of the way to the picture's edge (`keepInPicture` in `src/rendering/cameras.ts`). Scans of the
director's test over random seeds: 2 shots lost in 268 battles before the two fixes; none in the first 79 battles
scanned with both (the scan was still running when this was written).

## Not done

- **Ship hulls by faction** ("improve and mass effect style all factions ships"): no hull model was changed.
- **A modelled fighter cockpit**: a fighter's view is still its own fuselage under a drawn canopy frame.
- **Behaviour by class beyond the fighting way**: fleets do not pass through each other as in the games' cutscenes.
- **Large-fleet formations** (finding 3).
- **General polish** of graphics, UI and sound beyond what is listed.

## Tests

New: `fighting-way`, `ftl-jump`, `formations-ruled` (unit); `ftl-jump`, `formations` (browser).

Restated, each with what was measured, because a ship in range no longer comes to rest or because a close fight
turned on the seed: `combat-ai` (three "settles" cases are now "keeps its range and sustains fire under way,
without orbiting"), `depleted-fleet`, `combat-engagement`, `alliance-expansion`, `nuclear-battery`,
`cerberus-expansion`, `engagement-3d`, `visual-weight`, `reaper-capital-barrier`, `weapon-signatures`,
`bridge-interior`, and about twenty for the larger battlespace. Two browser tests framed their battle for the old
scale (`area-orders`, `weapon-signatures`) and were corrected.
