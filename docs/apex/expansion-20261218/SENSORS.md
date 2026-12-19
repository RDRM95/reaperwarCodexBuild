# The sensors view — 18 to 19 Dec 2026

The owner: "i am wondering which solar system (for system wide battle with correct scale but easy navigation and zoom out, stellaris style? or homeworld 2? i lean homeworld 2". This is the zoom out and the navigation, in the manner of Homeworld 2's sensors manager, on the battles the game has today. The system-wide battle is not built.

## What it is

- **M** (or the Sensors button in the Camera panel) pulls the camera back, without a cut, until every fleet is in the picture, looking down on the battle at an angle. **M** again goes back to the picture that was left.
- There the battle is a plot, not models: each ship a mark whose shape tells its kind (fighter, frigate, cruiser, capital, carrier, emplacement), coloured by side; each fleet with its name, its number of ships and its strength; a disc of range rings labelled in kilometres with bearing ticks; a stalk from each mark to the disc where a ship stands off it; the planet or landmark named at the edge.
- **The wheel** runs continuously from close on a hull out to the plot and back: the plot fades in as the models become too small to read. The key is a shortcut, not a wall between two modes.
- **Commanding from it**: click a fleet's mark or name to select the fleet, or a ship to select it; drag a box as before; right-click open space to move there (a disc shows the destination under the pointer; hold Shift to raise or lower it off the plane); right-click an enemy to attack. Double-click a ship, a fleet's mark or a place to fall in there.
- The simulation runs throughout.

## Who built it

An engineer built the view's arithmetic (`src/ui/sensors.ts`, 41 unit tests), the plot drawn by the overlay, the camera's glide and the wiring, and was stopped by a usage limit before testing it in the game or writing this note. The lead engineer then drove it in the real game, wrote the browser test, measured its cost and wrote this note. No fault was found in what he had built; three of the lead's own first assertions were wrong about how far the camera pulls back and were corrected to what the view does.

## Checked

- `tests/sensors-view.test.ts`: 41 tests of the arithmetic (marks, when the plot takes over, where the camera stands for every fleet to be seen, ring spacing, the move disc).
- `e2e/sensors-view.spec.ts`, in the real game at 1280x720 and 1920x1080, passed twice running: M pulls back through a blend (not a cut) to a plot with every warship of both sides inside the picture; the simulation keeps running; a click on our fleet's mark selects it; a right-click on open space shows the move disc, orders the fleet there, and 20 s of simulation later the fleet is nearer the place; the wheel passes through the blend both ways; a double-click on the enemy fleet's mark falls in on it; M and M again returns the camera to within 5% of where it was.
- The existing camera, order, overlay, HUD and theatre browser tests (ten files, 23 tests) pass with it.
- Pictures: `docs/apex/qa/sensors-20261218/` (the plot at both sizes, and with 2,207 ships).

## Cost

With 2,207 ships on a software-rendered machine, drawing the overlay took 0.5 ms a frame in the tactical view and 9.7 ms a frame as the full plot. That is the plot's whole cost (it is drawn on the 2D overlay; the 3D scene costs what it did). It was not measured on a real graphics machine.

## Not done, or weak

- In a battle of two thousand ships the marks crowd into solid masses and fleet names can sit over another fleet. Marks are not yet thinned or grouped at that density (fighters are grouped into wings).
- The plot's cost at that size is higher than it should be for a 2D drawing; it has not been profiled.
- A double-click on a widely spread fleet falls in at the distance from which that fleet fills the frame, which can be a little further out than the overview was (1.02 of it in one battle): the plot gives way to the models, but the camera does not come closer.
- Not tried by hand: entering the view from the helm, in theatre mode, or with the HUD hidden. The code leaves the view when another camera is asked for, and the existing tests of those modes pass.
- Nothing was seen on a real graphics card.

## What a system-wide battle would still need

1. **Precision far from the origin.** The renderer works in 32-bit numbers: at a planet's distance from the centre a ship's position cannot be told from its neighbour's. The scene must be drawn about whichever place the camera is at, with everything else reduced to marks. This is the main job.
2. **Sites and travel.** Battles happen at places (Earth orbit, Luna, Mars, the relay); between them is nothing to fight over at walking pace. Fleets need an in-system FTL hop between sites, ordered from this view, with arrival as the game already stages reinforcements.
3. **A plane that means something.** Round a star the disc should be the ecliptic, with orbits drawn and bodies at their true sizes; ring spacing already steps by decades and needs no change.
4. **Marks by fleet, then by ship.** From system distance a fleet is one mark; the view already has fleet marks and would show only those until the camera is near a site.
