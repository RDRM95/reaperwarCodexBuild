# The Sol system battle — 19 Dec 2026

The owner, 18 Dec: "i am wondering which solar system (for system wide battle with correct scale but easy navigation and zoom out, stellaris style? or homeworld 2? i lean homeworld 2". The recommendation was Sol, in Homeworld 2's manner, with battles at places and fleets crossing between them. On 19 Dec: "begin".

## What it is

**Main menu → Sol System Battle.** The Reapers come through the Charon Relay in three waves and make for Earth. The Alliance starts spread across the system: the Second Fleet and the orbital line at Earth, the Fifth Fleet at Jupiter, squadrons at Luna, Mars, Saturn and the relay. It runs under whichever timeline was last chosen.

- **Six places**: Earth orbit, Luna, Mars, Jupiter, Saturn, the Charon Relay. Each is an ordinary battle of the game, fought at the same time as the others. You watch and command one at a time.
- **N** opens the **system map**: the whole system to scale, each place with what each side has there, fleets crossing as marks along their lines, and a log. Beside it, a list of the places with your fleets in them.
- **Sending a fleet**: click one of your fleets in the list, then "Send" on a place (or right-click the place on the map). It spins its drives up for 8 s, still fighting; then it is gone from that battle, crosses, and arrives in the other place's battle with the same ships in the state they left in. "Hold" calls it off while it spins up.
- **Going to a place**: "Go to battle" in the list, or double-click the place on the map.
- **The Reapers** go from wherever they have nothing left to fight to the nearest place that has you in it, and after that to Earth.
- **It ends** when a side has no ship left anywhere in the system; the map opens and says so.

## Correct scale, and getting about it

| Thing | True, or the simulator's |
| --- | --- |
| Each body's radius, the size of its orbit, and so the distances between places | True (published mean values) |
| Where each body stands on its orbit | The simulator's: circular orbits from mean elements for late 2186, good to a few degrees for planets, nominal for the two moons |
| Ships and planets in a battle | Drawn at true sizes: Earth is a sphere 12,742 km across under a 2,000 km orbit |
| A body too far for the camera (Luna from Earth, Jupiter from among its moons) | Brought nearer and shrunk by the same share, so it is exactly as big in the sky |
| Weapon ranges and ship speeds in a battle | The simulator's compressed tactical scale, as everywhere in the game |
| Crossing times | The simulator's, and slow on purpose: by the Codex every hop here would take under a second. About 9 s Earth to Luna, 27 s to Mars, 35 s relay to Earth; Reapers in half the time |
| Which places are fought over | Earth, Luna, Mars and the Charon Relay are places the games name here; Jupiter and Saturn are the simulator's |

Navigation at true scale is the hard part: Luna is a four-hundredth of the way from Earth to the Sun, and the relay forty times further than that. The map answers it two ways. The wheel zooms about the pointer over a range of several thousand to one, with buttons for the whole system, the inner system, and Earth with Luna. And every place is a row in the list, so nothing has to be found by eye.

## How it is built

- `src/system/sol.ts`: bodies, places, distances, crossing times.
- `src/system/systemBattle.ts`: the system battle. One open-ended `BattleSimulation` per place; fleets move between them. Deterministic.
- `src/simulation/battle.ts`: `addFleet` and `removeFleet` (a fleet arrives or leaves mid-battle carrying each ship's hull, ammunition and hangar), and `openEnded` battles that do not end because one side is absent. One ship-name generator is shared across places.
- `src/ui/systemMap.ts`: the map and its list. `src/ui/app.ts`: `startSystem`, `viewSite`, the N key; the battle screen shows the place's simulation and time is the system's.
- `src/rendering/environment.ts`: each place's bodies at true size (`apparent`).

No floating-origin rework of the renderer was needed: each place is its own small space, so numbers stay small.

## Measured

Headless, two seeds each, Reapers with eight Oculus a ship:

| Rules | You do nothing | You send everything to Earth at the start |
| --- | --- | --- |
| Canon ME3 | Sol lost at 459 and 483 s; no Reaper ship lost from the three waves | Sol lost at 472 and 401 s; the vanguard destroyed or nearly, the main body down to 4 to 6 of 10 |
| Prime/Apex | Sol held at 464 and 419 s; every outlying squadron lost, the Fifth Fleet never engaged | Sol held at 315 and 302 s with most of every fleet left |

So under the canon rules Sol falls whatever is done, as in the story, and what you can change is the price. Under Prime/Apex it can be held, and concentrating is much the cheaper way.

A whole battle of about 460 s runs in about 10 s headless (six places at once).

## Checked

- `tests/system-battle.test.ts` (9 tests): true distances and orbits; crossing times; fleets placed, awaited and arriving; a fleet ordered away arrives with the same ships, hull, hangar and names; departures called off; emplacements left behind; the Reapers' route; the end; determinism; Strict Lore fielding.
- `tests/system-map.test.ts` (5 tests): the map's arithmetic and the true-size rule for bodies.
- `e2e/sol-system.spec.ts`: in the real game, from the menu: Earth at true size; the map with every place; zooming by more than a thousand to one; choosing, sending, holding and re-sending the Fifth Fleet; its crossing and arrival at Earth with its 23 ships under the player's command; going to Mars and back; the end and the result panel.
- Pictures: `docs/apex/qa/sol-system-20261219/`.

## Not done, or weak

- **You see one place at a time.** The zoom is not yet continuous from a hull to the system: the system map is a separate screen (N), and the sensors view (M) is each place's own.
- **Only Sol, only this scenario.** No system battle in Custom Battle, no other systems, no allied AI fleets, no Reaper strategy beyond "nearest enemy, then Earth".
- **Planets are coloured likenesses.** Jupiter and Saturn have no bands (Saturn has a plain ring), Luna no maria; at true size Earth's generated surface is coarse close up.
- **No result screen of its own**: the end is a panel on the map with the reason and the time; losses by class are not totalled across places.
- **A fleet that leaves keeps its fleet orders at their defaults on arrival** (formation and priority are not carried).
- **Not available with the simulation on a worker thread**: a system battle always runs on the drawing thread.
- Nothing was seen on a real graphics card.
