# Priority: Earth — the war's last battle, and the Sol battle's weak points (20 Dec 2026)

The owner: "what else can we add, plan and add".

## The plan, and what was built

The Sol system battle was the newest part of the game and the least finished: one scenario, a result that was a line in a panel, Reapers that all did the same thing, and planets that were plain coloured balls. The plan was to finish it with the battle the war ends on.

| Planned | Built |
| --- | --- |
| A second battle for Sol: the Crucible brought to the Citadel | "SOL — Priority: Earth", chosen from the main menu beside "The Reapers Arrive" |
| The Crucible as a ship, the Citadel at Earth | Class `crucible` with its own model; the Citadel in Earth's sky in that battle |
| Reapers that garrison and hunt | `garrison` fleets stay; the others go to the nearest enemy, or to the Crucible wherever it is |
| A result screen | Over the map: the outcome, and each side's losses by class and by place |
| Orders that survive a crossing | Formation, priority, focus fire, primary fire, protect capitals, fighters and point-defence setting are carried |
| Planets that look like themselves | Belts on Jupiter and Saturn, Jupiter's storm, Saturn's rings with their gap, craters on Luna, coasts broken up close to |

## Priority: Earth

**Canon (Mass Effect 3):** the Reapers hold Earth and have brought the Citadel to it. The allied fleets come through the Charon Relay as Sword, which engages the Reapers, and Shield, which escorts the Crucible. The Crucible docks with the Citadel. Harbinger is at Earth.

**The simulator's:** the number of ships on each side; the Reapers at Luna and Mars; that every people sends a fleet (in canon that depends on the player's own war); every time; and the hundred seconds the docking takes.

- You start at the relay with the Alliance and turian fleets. The asari arrive at 25 s, the salarians at 40 s, the quarians and geth at 55 s, and Shield with the Crucible at 80 s.
- The Reapers hold Earth with Harbinger, three capital ships and ten destroyers, which never leave. A capital ship and five destroyers each at Luna and Mars go wherever an enemy is, and to the Crucible above all. Two more groups return to Earth at 200 s and 340 s.
- **You win** when the Crucible has been at Earth, alive, for 100 seconds in all. **You lose** if it is destroyed, or if you have no ship left.
- The Crucible's place and its docking are shown at the head of the system map's panel and across the top of the battle.

### Measured

Headless, every allied fleet sent on a fixed plan, Oculus at eight a ship.

| Rules | Plan | Runs won | Allied warships lost, of 148 |
| --- | --- | --- | --- |
| Canon ME3 | Everything to Earth as it arrives | 3 of 3 | 55 to 68 |
| Canon ME3 | Sword to Earth; Shield follows a minute later | 2 of 3 | 57 to 69 |
| Canon ME3 | Nothing | 0 of 2 | (the Crucible is never brought) |
| Prime/Apex | Either | 4 of 4 | 10 to 15 |

The Prime/Apex figures were measured before the Crucible was made tougher and the returning groups re-timed; I did not repeat them afterwards. Under the canon rules the Reapers are not beaten in any run: between 14 and 18 of their ships are left when the Crucible fires.

The lost run was lost at 67 of 100 seconds, to the Crucible's destruction. The Crucible went through three sets of figures before these (hull 46,000 to 64,000, barriers 16,000 to 24,000): with the first, the canon rules gave one win in four.

If nothing is done the battle may not end: the Reapers that come for the Crucible at the relay can be destroyed there by the whole allied fleet, and the garrison over Earth does not leave.

## The Crucible

Canon gives the Crucible no size, no weapons and no protection, and the owner's atlas (entry ME-078) holds no picture of it and adopts "no hard scale". So:

- **Canon:** that it exists, what it is for, that it is escorted and docks with the Citadel.
- **The simulator's:** five kilometres long; hull 64,000, armour 150, barriers 24,000; point defence only; half the speed of a dreadnought.
- **Its hull is an adaptation built from recollection** of its final approach: a sphere of plates at the head, open at the front, held in hoops; a collar; a long framed stem; four swept vanes; four drives. It should be corrected against a picture when one is to hand.

It is allowed under Strict Lore and appears in the Custom Battle list.

## The Citadel

The Citadel model already in the game (the "Citadel" battlefield) had a fault: its five wards were all tilted about the same axis, so they leaned the same way as a bundle, where the code said they opened outward. Each ward now leans out from the axis on its own bearing. This changes the Citadel battlefield's picture as well as Earth's.

At Earth it is drawn with its wards well open, 115 km from the middle of the fighting, as scenery: ships do not collide with it, and the Crucible does not fly to it. The docking is a count of seconds at Earth, not a manoeuvre.

## Worlds

- **Jupiter and Saturn** have belts and zones, curled at their edges; Jupiter has a great red storm in its southern hemisphere. They are seen from twenty degrees off the equator and half lit, ahead of and below the fighting, where they were under it and out of the picture.
- **Saturn's rings** have the faint inner ring, the bright middle ring, the gap and the outer ring, with ringlets through all of them.
- **Luna** has level dark plains and craters, some rayed.
- **A world seen from close to** (Earth, Luna, Mars at true size) has its coasts and edges broken up below the size of the map's cells, and grain in its flat colours. Earth's coasts were straight-edged blocks.

These are generated likenesses of the right kind, not maps: nothing is where it is on the real body.

## Checked

- `tests/priority-earth.test.ts` (11 tests): the goal (won by time at the place, lost with the ship, not before it has come); garrisons and hunters; orders carried; losses by class and place; the scenario under three rule sets; the Crucible's class and model; a full battle won and one left alone; the worlds' styles; the Citadel's wards.
- `e2e/priority-earth.spec.ts`: in the real game from the menu: the choice of battle and the way back; the start at the relay; the readouts; a fleet sent by the panel; the Citadel in Earth's scene and the Crucible in its battle; the result with losses that match the simulation's; putting the result away and bringing it back.
- Unit suite: 1,224 passed in 136 files. Browser suite: 72 of 73 passed on the full run; the one failure was an older menu test that found two panels where it expected one, because the new chooser shared the timeline panel's class. The chooser was given its own class and that test file passed on a re-run (the full suite was not run again after that one-line change).
- The one-file build opens from disk and runs a battle on the worker and on the main thread with no network requests.
- Pictures: `docs/apex/qa/priority-earth-20261220/`.
- Software rendering only. Nothing was seen on a graphics card.

## Not done, or weak

- **The docking is a timer.** The Crucible does not fly to the Citadel or join it, and nothing is drawn when it fires.
- **The Crucible's hull is from recollection** and may be wrong in its proportions and parts.
- **The scripted plans are not a player.** A player who uses the fleets well should do better than they do; one who splits them may do worse. No person has played it.
- **Which peoples come is fixed.** There is no choice of who joined the war.
- **Doing nothing can leave the battle without an end** (above).
- **The Reapers' strategy is still simple:** hold, or go to the nearest enemy or the Crucible. They do not withdraw, mass before attacking, or guard the Citadel in particular.
- **Still only Sol**, and not in Custom Battle.
