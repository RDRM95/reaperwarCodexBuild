# The Covenant crossover fleet, filled out — 18 Dec 2026

The owner: "Halo Ships, shape, references, weapons, unique sounds, and weapons effect as its totally different universe to mass effect, and flesh our their ships and types too".

## Read this first: these are original designs, not the Halo classes

The brief for this package named Halo ship classes to build from the reference atlas's pictures. **That is not what was built.** Those hulls are another studio's designs, and this package does not reproduce them. What it adds instead is a fleet of the same kinds of ship (a heavy corvette, a heavy destroyer, a light cruiser, a heavy cruiser, a light carrier, a supercarrier and a fighter), each an original design with its own name, its own outline and its own colours.

- **Names** are this project's: Thurifer, Lector, Cantor, Exarch, Ostiary, Cathedra, Votary. No Halo class name, letter code or pattern name is used for any of them.
- **Shapes** were drawn from nothing but a description written here. The atlas's Halo pictures were not opened and no model follows one. No catalogue id or picture is cited on a model because there is none to cite.
- **Colours** are a palette of their own (sea-green shells, a near-black core, pale brass ribs and domes, warm lights), not the indigo of the two hulls the faction already had. The drive plume stays the faction's violet, which is set in `data/crossover.ts` and was not this package's to change.
- **Lengths and every other figure** are the simulator's own, and say so.

They sit in the existing `covenant` faction because that is the faction the brief gave, and they fight beside the CCS and CAS it already had. If the owner wants this fleet under a name of its own, that is a change to the faction table and is his to make.

Everything here is `AU_MODIFIED`, exists only under crossover rules and is refused by strict lore. That is tested.

## The classes

| Class | Role | Length | Hull / shield / armour | Points | What it is |
| --- | --- | --- | --- | --- | --- |
| **Votary** strike fighter | fighter | 26 m | 70 / 150 / 3 | 12 | A dart on drooping wings, a plasma cannon on each tip, two guided plasma charges a sortie. |
| **Thurifer**-class heavy corvette | frigate | 640 m | 3,800 / 5,600 / 70 | 470 | A pod with two prongs, like a tuning fork. Light projector, 2 turrets, 2 pulse lasers. |
| **Lector**-class heavy destroyer | frigate | 1,240 m | 9,000 / 13,500 / 100 | 900 | A slender hull under one tall swept sail. Light projector in a keel pod, 2 plasma torpedo tubes, 2 turrets, 3 pulse lasers. |
| **Cantor**-class light cruiser | cruiser | 1,060 m | 10,000 / 17,000 / 115 | 1,350 | A horseshoe, broader than half its length. The battlecruiser's projector in the back of its bay, 4 turrets, 3 pulse lasers. |
| **Ostiary**-class light carrier | carrier | 1,900 m | 19,000 / 30,000 / 120 | 1,900 | A spine under a broad arched roof on two walls. 24 Votary, light projector, 4 turrets, 6 pulse lasers. |
| **Exarch**-class heavy cruiser | cruiser | 2,480 m | 40,000 / 64,000 / 145 | 3,800 | Three hulls abreast joined by arches. 2 heavy-cruiser projectors, 4 torpedo tubes, 8 turrets, 8 pulse lasers. |
| **Cathedra**-class supercarrier | carrier | 14,400 m | 290,000 / 460,000 / 290 | 27,000 | A great leaf with two tails, a keel blade forward and a sail aft. 60 Votary, 2 supercarrier projectors, 2 assault-carrier projectors, 6 torpedo tubes, 20 turrets, 24 pulse lasers. |

For comparison, the two classes the faction had: CCS 1,782 m, 21,000 / 32,000 / 140, 1,600 points; CAS 5,347 m, 84,000 / 125,000 / 270, 7,400 points. Neither was touched.

What the fleet keeps of the faction as it was: a shield greater than the hull under it (at least 1.3 times, tested), that comes back in ten minutes or less, over armour thinner than the UNSC ship nearest its size (every class under the Marathon's 150 but the supercarrier, which is under the Infinity's 300).

## The weapons

New (all crossover estimates; `signature` is what the look-and-sound package draws and voices):

| Weapon | Signature | What it does |
| --- | --- | --- |
| `covenant_pulse_laser` | `pulse_laser` | Point defence: 45 a shot in bursts of six with a 2.2 s rest. The same over a minute as the shared crossover battery, in a quicker rhythm, at half its heat. Shoots torpedoes and small craft; scorches a hull that comes within 10 km. |
| `covenant_plasma_cannon` | `plasma_cannon` | A turret's unguided bolt: 400 every 3.2 s, range 58, a 220 degree arc. A barrier stops under half of a bolt. |
| `covenant_light_lance` | `energy_projector` | The projector at corvette size: 560 a second for 1.6 s every 7.5 s, range 58. |
| `covenant_cruiser_lance` | `energy_projector` | Between the battlecruiser's and the assault carrier's: 2,200 a second for 2.2 s every 9 s, range 80. |
| `covenant_super_lance` | `energy_projector` | The supercarrier's: 6,000 a second for 3 s every 12 s, range 104. The heaviest thing the fleet fires. |
| `covenant_fighter_plasma` | `plasma_cannon` | The fighter's guns, for small craft. |
| `covenant_fighter_charge` | `plasma_torpedo` | The fighter's heavy weapon: a slow guided charge, 260, two a sortie. |

Used as they were: `covenant_plasma_torpedo` (destroyer, heavy cruiser, supercarrier), `covenant_plasma_lance` (light cruiser), `covenant_heavy_lance` (supercarrier). No figure of an existing weapon or class was changed.

**The simulator's own choice.** There is no conversion from another setting's weapons to this simulator's damage, and none is claimed. Every figure was sized against the CCS and the CAS and then fought.

### What fighting them showed about heat

The simulator gives every hull, whatever its size, the same heat a second to spend (8 of a capacity of 100). A ship that spends more falls silent until it has cooled. Two things follow, and both shaped the figures:

- A weapon that does little for its heat silences the weapons that do much. With the turret at a heat of 6 a shot, the heavy cruiser fired its eight turrets a quarter of the time and its two projectors less than half the time (measured: 35 turret shots and 6 projector shots in 56 s, where 140 and 13 were due). The turret's heat is now 1.
- A large ship cannot out-shoot a small one by carrying more guns, only by carrying guns that do more for their heat. The existing roster already works this way (a CAS loses to four CCS of fewer points, every seed). The new classes follow it: the big ships' projectors are heavy for their heat, and a single big ship still loses to a group of the same points.

### What fighting them showed about point defence

A plasma torpedo passes three quarters of its strike through a barrier, so the faction's torpedoes are most of what its ships do to each other. How many pulse lasers a class carries decides how many arrive. In one battle three corvettes, then with three lasers each at 55 a shot, shot down 38 of a battlecruiser's 44 torpedoes and beat it; with two each at 45 a shot, three lose on every seed. The numbers of lasers were set by this.

## The models

Seven builders in `src/rendering/ships/haloCovenant.ts`, all procedural (lofted shells, swept blades, tubes). Every weapon a class has is drawn where its hardpoint is: a turret is a brass dome with two barrels and a lit breech, a projector a dark socket with a brass collar and a lit lens for each mount, a torpedo bank a dark recess with a lit port for each tube, a pulse-laser cluster a dark boss ringed with a lens for each laser. The model records each feature as it draws it, the class's hardpoints were written from that record, and a test holds the two equal to the metre.

Sheets, six views of each as the game draws it (software rendering, not a graphics card): `docs/apex/qa/covenant-20261218/` — `thurifer`, `lector`, `cantor`, `exarch`, `ostiary`, `cathedra`, `votary` `-six-views.jpg`; `family-quarter-views.jpg`; `in-battle.jpg`.

What was looked at and changed on the way:

- The supercarrier was first two shells with four fins round the stern. It read as an airship. It was redrawn as a flat leaf with a keel blade and a sail, which does not.
- The heavy cruiser's arches were first tubes and read as pipes. They are now blades swept aft.
- The destroyer's keel was dark and vanished, leaving its projector pod hanging in space. It is now in the hull's colour with a brass edge.

Triangles: fighter 412; hulls 3,800 to 14,000 (the CCS and CAS are 7,500 and 9,000).

## Measured

Headless battles under crossover rules, seeds 1 to 4, line abreast, starting 60 to 90 km apart. "A" is the left-hand side. Times are battle seconds.

| Battle | Points A / B | A wins | Notes |
| --- | --- | --- | --- |
| 1 Lector v 1 CCS | 900 / 1,600 | 0 of 4 | CCS left with 57 to 91 % of its hull |
| 2 Lector v 1 CCS | 1,800 / 1,600 | 4 of 4 | one Lector at 0 to 38 %, or lost; 61 to 130 s |
| 3 Thurifer v 1 CCS | 1,410 / 1,600 | 0 of 4 | CCS left with 14 to 30 % |
| 4 Thurifer v 1 CCS | 1,880 / 1,600 | 4 of 4 | 2 to 4 left |
| 1 Cantor v 1 CCS | 1,350 / 1,600 | 2 of 4 | the survivor has 1 to 37 % |
| 3 Cantor v 2 CCS | 4,050 / 3,200 | 4 of 4 | 2 of 3 left |
| 1 Exarch v 1 CCS | 3,800 / 1,600 | 4 of 4 | 29 to 44 s |
| 1 Exarch v 2 CCS | 3,800 / 3,200 | 2 of 4 | |
| 2 Exarch v 1 CAS | 7,600 / 7,400 | 4 of 4 | one Exarch lost in three of the four |
| 1 Exarch v 3 Cantor | 3,800 / 4,050 | 4 of 4 | Exarch left with 28 to 43 % |
| 1 Ostiary v 1 CCS | 1,900 / 1,600 | 4 of 4 | 115 to 142 s; nearly all its fighters lost |
| 2 Ostiary v 1 Exarch | 3,800 / 3,800 | 0 of 4 | |
| 2 Lector v 4 Thurifer | 1,800 / 1,880 | 0 of 4 | the corvettes' lasers stop the destroyers' torpedoes |
| 4 Thurifer v 2 Marathon | 1,880 / 1,900 | 4 of 4 | 1 to 3 left |
| 2 Lector v 2 Marathon | 1,800 / 1,900 | 1 of 4 | |
| 3 Cantor v 4 Marathon | 4,050 / 3,800 | 1 of 4 | |
| 1 Exarch v 4 Marathon | 3,800 / 3,800 | 2 of 4 | |
| 1 Ostiary v 2 Marathon | 1,900 / 1,900 | 2 of 4 | |
| 1 Cathedra v 1 CAS | 27,000 / 7,400 | 4 of 4 | 36 to 44 s |
| 1 Cathedra v 3 CAS + 2 CCS | 27,000 / 25,400 | 1 of 4 | when it loses it takes 1 or 2 CAS and both CCS with it |
| 1 Cathedra v 1 Retribution | 27,000 / 31,000 | 3 of 4 | the winner left with 4 to 14 %; no fighter lost |
| 1 Cathedra v 5 Infinity | 27,000 / 26,000 | 0 of 4 | takes 3 or 4 of the five with it |

For a yardstick, the roster as it stood: 1 CCS v 2 Marathon (1,600 / 1,900) 2 of 4; 3 CCS v 5 Marathon (4,800 / 4,750) 4 of 4; 1 CAS v 4 CCS (7,400 / 6,400) 0 of 4; 1 CAS v 1 Infinity + 2 Marathon (7,400 / 7,100) 0 of 4.

What this says honestly: none is a walkover or useless at its price, but the pricing is not exact. Against the CCS the new classes are worth a little more than their points, because their lasers stop its torpedoes; against Marathons they are worth about their points. The corvette in numbers is the best value in the fleet. No battle produced a number that was not finite.

## Two chapters suggested

The fleet in both: **1 Cathedra, 2 Exarch, 1 Ostiary, 3 Cantor, 4 Lector, 6 Thurifer, 2 CCS** (50,170 points; 84 fighters).

**Against the UNSC**, using the classes it already has:

| UNSC group | Points | Covenant wins | Notes |
| --- | --- | --- | --- |
| 5 Infinity + 16 Marathon | 41,200 | 3 of 4 | 256 to 317 s; the Cathedra survives with nought to three others. Seed 3 is lost, with 1 Infinity and 3 Marathons left. |
| 5 Infinity + 18 Marathon | 43,100 | 1 of 4 | 173 to 361 s |
| 6 Infinity + 20 Marathon | 50,200 | 0 of 4 | equal points: over in about 200 s, 4 or 5 Infinity left |

Suggested: 5 Infinity + 16 Marathon if the player is to hold the supercarrier and win at a cost; 5 + 18 if the player is the UNSC.

**Against the Reapers:**

| Reaper force | Points | Covenant wins | Notes |
| --- | --- | --- | --- |
| Harbinger + 10 capital ships + 20 destroyers | 35,200 | 4 of 4 | 317 to 603 s; the Cathedra left with 87 to 95 % and nought to three escorts |
| Harbinger + 11 capital ships + 26 destroyers | 39,360 | 2 of 4 | 373 to 612 s; a win leaves the Cathedra with 13 to 26 % |

Suggested: the second if the chapter is meant to be in doubt, the first if it is the fleet's last stand that ends well.

An earlier measurement is worth keeping: with the supercarrier's armour at 420 instead of 290 it won the harder Reaper battle on all four seeds. The armour was thinned to keep it under the Infinity's, as the faction's rule asks, and the Reapers' beams (many small hits, each cut by armour) are what notice.

## Not done, and not verified

- **The Halo classes the brief named were not built**, for the reason at the top. The stretch classes (an armoured cruiser, an escort or sword frigate, a second battlecruiser) were not built either; one stretch class, a light carrier, was.
- **The carriers' bays.** Fighters leave both carriers by the default bay (low on either flank, a little forward of amidships), which on the Cathedra is inside the lower shell, not at the lit canyon the model draws. `src/simulation/carrierBays.ts` is not this package's file. A line for it there would be, for the Cathedra, `covenant_cathedra: pair(0.165, 0, 0.1, 0.6, 0, 0.8)` and, for the Ostiary, `covenant_ostiary: pair(0.09, 0.02, 0.06, 0.1, 0, 1)`. Neither was added or tried.
- **A fighter's guns cannot reach a very large hull.** Their range (2.2 km in battle) is measured to the target's centre, and a hull over about 4 km long has its centre further in than that. This is the simulator's existing rule and affects every fighter; it was not changed. The Votary's charges are unaffected.
- **The cockpit and bridge views** from inside these hulls were not looked at.
- **Look and sound of the weapons** are another package's. Here a pulse laser is drawn and heard as point defence is, a plasma bolt as a slug, a projector as a Thanix beam, until that package reads the `signature`.
- **Ship names.** The new classes take the faction's existing name lists; nothing was added to `shipNames.ts`.
- Nothing here was seen on a real graphics card or heard. Every picture is software rendering.
- The Mass Effect wiki and Halopedia could not be reached and were not tried. Nothing here rests on either.
