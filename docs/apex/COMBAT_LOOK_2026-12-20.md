# How battles look and move: damage, fighters, gunnery, the Reaper stream, two new ships (20 Dec 2026)

The owner's words, in the order they came:

- "need to fix the minecraft house destory legobrick effect, ships and reapers look hollow inside, and parts floating because of transparincy, when reapers and ships are damaged"
- "fighters should not really go for capital, maybe hit and run torpedos weaving in and out of capitals, dodging the heavier fire ... but they dont hover like humming birds around it, have everys ship behave as it would in a real mass effect cutscene/battle, also general graphics, polish overhaul, ui etc, shortcutes, use of use, gui, effects, sounds"
- "and a organic element to fleets in general"
- "Sovereign as a Unique Unit, a new cerberus unit that is a destroy aligned TiMs obsession, replicating the weapon that caused the rift of klendagon and one shotted a capital reaper"
- "also reaper beams are kinetic, not lasers, and i notice they stay connected with the ship with the beams susntainement, permission to overhaul movement and weapons to fit mass effect better"
- "also shots from ships missing? it looks sloppy given mass effect tech and range, range feels shorts? mass round trails and ezzo effect where good, but performance minded"

## Damage: no holes, no hollow hull, no bricks

**What was wrong.** A ship model is a shell of overlapping pieces with nothing inside. Three things showed that:

| Before | Now |
| --- | --- |
| A wound was a hole cut in the shell, up to a sixth of the hull's length across. Through it you saw the empty inside, and pieces of the model left standing on nothing. | A wound is a crater painted on the plating: a black, cracked floor that is molten in the cracks while it is hot, and a narrow glowing lip. Nothing is cut out of a living ship. |
| The inside of the hull, seen through any opening, was drawn as a grid of "decks and frames". That grid was the bricks. | Where a hull really is opened (torn in two when it dies, or burnt through by a warhead) the opening shows one solid glowing mass, drawn unlit, so the shell reads as filled. No grid. |
| A wreck disappeared patch by patch, leaving squares of plating in the air. | A wreck burns away along one ragged front, from where it broke to its ends. What the front has passed is gone; what it has not is whole. |

`src/rendering/hullDamage.ts`. Pictures before and after are from `scripts/destruction-qa.mjs` (136 pictures each way; I looked at the close-ups and the death sequences).

## Fighters: strike runs, not hovering

A fighter with torpedoes used to turn away a third of its range from a warship, fly less than its range on with its nose held on the hull, and come round: a loop a few kilometres across round one ship, half of it flown backwards. Out of torpedoes, it stayed fifteen seconds strafing the hull with guns that could not hurt it.

Now a run on a warship is flown through: in at a sprint, weaving; past the hull, clear of it to one side and above or below; nose the way it is going; out to 2.6 ranges beyond; and round again from there. A wing breaks the same way together. With its torpedoes gone it has no warship as a target and turns for its carrier at once, unless there are enemy small craft about for its guns.

Measured, one carrier's 24 fighters against a Reaper capital ship that cannot be hurt, 160 s:

| | Before | Now |
| --- | --- | --- |
| Looks in which a fighter is within 2 km of the hull | 100 % | 41 % |
| Mean distance from it | 3.9 km | 12.4 km |
| Flying with its nose more than 60° off its course | 78 % | 23 % |
| Torpedoes fired | 192 | 244 |
| Reloads at the carrier | 72 | 102 |

Over the Battle of Earth (canon rules, six seeds) a fighter now fires for 26 % of the battle (it was 56 %), is on its way to or from its carrier for 20 % (0.4 %), and makes 2.3 runs a minute (4.6), each of them a torpedo run.

**Reaper Oculus are not changed.** They have a beam and nothing to run out of, and flown as strike runs they did far less: under Reaper Hardcore twenty-four dreadnoughts lost three ships to a Sovereign and its Oculus where they had lost seven to ten. They swarm a hull as before.

**Not done:** fighters do not dodge fire as such. The weave is flown, but nothing in the hit calculation knows about it.

## Gunnery

**Misses.** Measured in the Battle of Earth: a dreadnought hits with 31 % of its shots, a cruiser 36 %, a frigate 47 % (these include point defence). The other shots were aimed between 1.6 and 4.6 of the target's radius off it, up to two ship-lengths wide. They now pass between 1.06 and 1.66 radii off, just outside the sphere a round is tested against, and where the target has barriers up the pass is drawn as a flare on the barrier. **How often a shot hits is not changed**: a round fired as a miss cannot strike the target it missed, and rounds with a blast keep their old wide miss (a near miss with a warhead would have burnt the target as a hit does).

**Wakes.** A round of calibre 120 or more leaves a long faint wake in the blue of a mass effect field: the same bolt shape drawn once more for each such round, in one extra instanced draw call however many rounds are in flight.

**Range: not changed, and it should be its own piece of work.** Every distance in a battle is compressed to 40 % (`BATTLESPACE_SCALE`), so that a two-kilometre Reaper and a forty-kilometre range share a picture; that is why ranges feel short. I tried 65 % on a copy: the design keeps balance (speeds and ranges scale together), but 40 of 1,225 tests in 25 files fail, each a measured figure in the old units that would have to be measured again. I did not do that in this batch.

## The Reaper main gun

The Codex's Reaper main gun is a magnetohydrodynamic cannon: a stream of molten metal. It was drawn as a beam whose far end followed the target's hull wherever it went: a tether.

The stream is now walked across the target along a line fixed in space when it fires, from off one end of the hull to off the other, in the time the shot lasts. Where the line is on the hull the stream stops at it; where it is not (the ends of the walk, a hull that has moved out from under it, a shot that misses) it goes on past to the end of its reach. Five slugs of brighter metal run down it from the gun, and it shivers.

This is how the shot is drawn. What it does to its target is the simulation's and is unchanged, so in the first and last twelfth of a shot the target takes damage while the stream is drawn just off it.

## Sovereign

A unique unit: `sovereign`. Canon: the vanguard, two kilometres long, destroyed over the Citadel in 2183. The simulator's: its class's hull (the class is named for it); barriers a third heavier than its class's (56,000 against 42,000) and quicker to come back; better handled; no Oculus. 3,300 points, between a capital ship (2,600) and Harbinger (4,000). Allowed under Strict Lore. Nothing limits a fleet to one of it.

## The Erebus-class rift gun (AU, Cerberus)

`cerberus_erebus`, with the weapon `klendagon_lance`.

- **Canon:** the Great Rift of Klendagon is the scar of a mass accelerator round fired thirty-seven million years ago; the round went on and killed a Reaper, the derelict Cerberus later boarded.
- **The simulator's:** that Cerberus built a copy, in a telling where the Illusive Man means to destroy the Reapers; the ship; every figure.

| | |
| --- | --- |
| Length | 1,900 m: the ship is the gun |
| One round | Destroys a Reaper capital ship, Sovereign or Harbinger outright (tested on each) |
| Charge before the first shot | 40 s |
| Between shots | 90 s |
| Rounds | 6 |
| Field of fire | 3° on a ship that turns at 2.6° a second |
| Protection | Hull 4,600, barriers 3,200: less than a Cerberus heavy cruiser |
| Alone against a Reaper capital ship | Killed before it has charged (tested) |

Excluded from Strict Lore. Its hull is my own design and has not been looked at closely in a battle yet. It is heard as the long rail's crack over a heavy coil gun's discharge.

## Organic fleets

- **Stations.** A large fleet was already set out in uneven battle groups. A fleet small enough for one ruled formation stood on it exactly. Each ship of such a fleet now keeps station a little off its mark, by an amount of its own: up to 0.27 of its length ahead or astern, 0.15 to either side, 0.13 above or below. Reapers keep their ruled order; fighters fly in wings.
- **Attitude.** Every warship holds up to 2.6° of its own roll and 1.1° of trim, and sways 0.8° about it over 17 to 34 seconds, each in its own time. (Reapers already held far more.) Drawing only.

The station trim moves small battles: two strike cruisers still beat two Hierarchy cruisers in four seeds of four, but now lose one of the two in seeds 2 and 4.

## Controls

`?`, F1 or the **Keys ?** button lists every key and mouse control in a battle. A test holds the list to the key handler: a key added to one without the other fails.

## Checked

- New: `tests/damage-look.test.ts` (4), `tests/sovereign-erebus.test.ts` (6), `tests/keys-help.test.ts` (3); `tests/fighter-wings.test.ts` rewritten for strike runs (8).
- About twenty older tests' expectations or fixtures were changed, each with its measured reason beside it: fighter activity and wing cohesion, the length of the Battle of Earth (fighters are the last caught), the Alliance expansion's measured duels, stations no longer exactly on their marks, the roll of a warship no longer zero.
- `e2e/combat-look.spec.ts`: in the real game: the controls list by its button, `?` and Escape; Sovereign in a battle by its name; near misses flaring off barriers, the Reaper stream walked and at times going on past; a hurt hull drawn by the new shader with nothing failing to compile; the rift gun charging for forty seconds and destroying a Reaper capital ship with its one round.
- Unit suite: 1,240 passed in 139 files. Browser suite: 74 passed. The one-file build opens from disk and runs a battle on the worker and on the main thread.
- Pictures: `docs/apex/qa/combat-look-20261220/` (damage before and after, the craters, the Reaper stream, the Erebus).
- Software rendering only. Nothing was seen on a graphics card, and no sound was heard.

## Not done

- **"Every ship behaves as in a Mass Effect battle"**: only fighters, the Reaper gun and the look of fire were reworked. Dreadnoughts, cruisers and frigates move as they did.
- **Range** (above).
- **General graphics, UI and sound polish**: the controls list and the rift gun's sound are all of it in this batch.
- **Fighters dodging fire** as a rule of the simulation.
