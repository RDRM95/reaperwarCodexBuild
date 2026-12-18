# Weapon signatures: how other settings' weapons look and sound

18 December 2026. Owner's request: "Halo Ships, shape, references, weapons, unique sounds, and weapons effect as
its totally different universe to mass effect".

Until now a UNSC MAC round was drawn and heard as a Mass Effect mass accelerator's, a Covenant energy projector as
a blue Thanix stream, a plasma torpedo as a disruptor torpedo, and a Covenant shield flared as a kinetic barrier.
A weapon may carry a `signature` (`src/data/types.ts`); one that does is now drawn and heard as its own family's.
The simulation does not read the field: a seeded battle is fought the same with signatures and with them stripped
(tested).

Nothing here was seen on a real graphics card or heard. The pictures are software renders (SwiftShader); the sounds
were rendered off the sound card by Chromium's own Web Audio and measured, and nobody has listened to them.

## Where the looks and sounds come from

- The owner's atlas says of Halo's weapons only this (`HALO_VISUAL_AND_TECH_GUIDANCE.md`): Covenant plasma weapons
  and energy projectors keep their different firing presentation; not every plasma shot is to be the same orange
  laser; a shield hit is the selected game's, not a Mass Effect barrier's; launch points stay tied to the hull.
- Of its 223 Halo pictures, which are hull references, three show a weapon or a shield at work. HALOIMG-182 and
  HALOIMG-183 (Rasus-pattern interdictor) show a Covenant hull's shield lit in pale blue-green patches where fire
  meets it: the energy shield's look is modelled on those. HALOIMG-206 (Syfon-pattern assault carrier) shows the
  projector as a thin white-blue line from a glow under the ship's belly: the projector's emitter glow and white
  core follow it.
- The Javelin's ripple is the atlas's SYS-008 ("paired or grouped tubes and cold launch", "separate magazine, salvo
  size and recovery time").
- **Everything else is from recollection of the games and has not been checked against a source**: the colours,
  shapes and timings of the MAC round and its discharge, the Archer, the plasma torpedo, the projector's charge and
  cut-off, the pulse laser, the plasma cannon, and every sound. These are the lead engineer's descriptions, built
  as written. The owner's research can correct any of them in one place: the colours in `SIGNATURE_LOOKS`
  (`src/rendering/visualWeight.ts`), the shapes in the functions beside it, the sounds in `src/audio/engine.ts`.
- The overload torpedo is this simulator's own weapon, and so is its look and its sound.

## What each signature is

| Signature | In flight | At the hull | Sound |
| --- | --- | --- | --- |
| `mac` | A white-hot bar 30 to 60 m across and nine times as long (a cruiser's: 43 m by 390 m), in a sheath of orange light, with a faint wake up to 5.6 km long that is never longer than the way the round has come. Not a tracer. | Light gathers at the bow over the last 0.8 s of the reload. The discharge is a white-yellow flash thrown forward, a ring of shock across the line of fire (two for a heavy gun) and gas blown out ahead. On plating: a white flash, a ring flat on the hull, molten metal and plate, no fire and no smoke. | `mac_charge`, then `mac_fire` (or `mac_fire_heavy` from 8,000 a round), `mac_impact` |
| `archer` | A small near-white motor and a thin (10 m) pale trail laid length by length, which stays where it was laid and so bends as the missile homes. A nuclear missile under this signature has a bigger motor. | A hard flash and a pale puff at the pod for each missile. The warhead strikes as any warhead does (a nuclear one as a nuclear detonation). | `archer_launch` |
| `plasma_torpedo` | A teardrop of red and magenta light round a white heart that swells over its first 2.5 s, pulses, and leaves a band of glow along its path for 1.8 s. | A magenta bloom at the bank. It splashes: a bloom, then sixteen small lights that crawl out along the surface and stay for up to 2.4 s. | `plasma_torpedo_launch`, `plasma_impact` |
| `energy_projector` | Two layers: a white core 14 to 18 m in radius in a pale sleeve, and a violet-blue edge six times that. It opens from a thin pilot line (0.14 s), swells past full width, holds with a slight shake, and is cut off in its last fifteenth of a second. | A violet glow gathers at the emitter over the last 1.1 s of the reload, with motes falling in to it; it is brightest under the pilot line. Where the beam rests on bare plating, metal is thrown back up it and a glow crawls out over the hull. | `projector_charge`, `projector_fire` (held as long as the beam) |
| `pulse_laser` | Fired as a point-defence laser: a hard blue-white dash that crosses to its target in a seventh of a second, a glint at the emitter, a spark where it lands; the simulation's own trace of that shot is not also drawn. Held as a beam: lit fourteen times a second. Thrown as a bolt: a short dash. | A glint. | `pulse_laser` |
| `plasma_cannon` | A soft-edged slug of blue plasma with a pale heart and a tail of smaller lights. | A glint at the turret. It splashes as a torpedo does, smaller. | `plasma_cannon`, `plasma_impact` |
| `javelin` | The Alliance's disruptor torpedo, drawn as every other is. | A cold launch: a puff of gas off the rack, then the motor's light. The ripple itself is the weapon's own (six tubes, 0.4 s apart). | `javelin_launch` |
| `overload` | A blue-white core in a cyan glow with three arcs that are redrawn 24 times a second. | A discharge at the tube. Where it strikes, the barrier is lit eight times as strongly as the blow alone would light it, with a discharge and arcs that run out over the hull. | `overload_launch`, `overload_impact` |

A Covenant or UNSC hull's shield is drawn as an **energy shield** (`shieldStyle`, `barriers.ts`): a pale blue-green
patch that spreads from the line of the hit and fades, with motes running out across it, in place of a kinetic
barrier's faceted blue shell; it is heard as `shield_hit` and `shield_down`. This holds whatever struck it. A UNSC
hull with no barriers has no flare at all, as before.

## Measured

### Colour (CIE 1976 ΔE*ab; about 2 is the least the eye can tell, 20 is two plainly different colours)

| Signature | Nearest Mass Effect weapon colour it used to share or sits beside | ΔE |
| --- | --- | --- |
| MAC sheath `#ff8a2a` | slug amber `#ffd080` 41; Collector beam 25; Reaper beam 48 | 41 from what it was drawn as |
| Archer motor `#fff4dc` | disruptor torpedo `#9fd0ff` 44; slug amber 35 | 44 |
| Plasma torpedo `#ff2f7a` | disruptor torpedo 95; Reaper beam `#ff1738` 36 | 95 |
| Projector edge `#b060ff` | Thanix stream `#4fa0ff` 58; Reaper beam 114 | 58 |
| Pulse laser `#c4b0ff` | GARDIAN trace `#80f2ff` 58; torpedo 30; Thanix 28 | 58 |
| Plasma cannon `#5a50ff` | slug amber 145; Thanix 61; lance colours 74 and 52 | 61 |
| Overload glow `#40e8ff` | disruptor torpedo 30; GARDIAN trace 10 | 30 |
| Javelin | the disruptor torpedo's own colour, by intent | 0 |

Between signatures the nearest pair is the projector's edge and the plasma cannon's bolt, the same navy's two kinds
of fire, at 22; no other pair is under 30. Two weak spots, stated plainly: the plasma torpedo's red is 36 from a
Reaper beam's (a slow glowing teardrop and a beam are not mistaken for each other, but the hue is close), and the
overload torpedo's cyan is 10 from a GARDIAN trace's (a torpedo with arcs and a faint line).

### Shape

- A cruiser's MAC round is 3.9 times as wide as a Mass Effect slug of the same damage (43 m against 11 m) and an
  eighth as long (390 m against 3.1 km).
- A projector's core at a battlecruiser's weight is 3.2 times a Thanix stream's in radius (14 m against 4.5 m); an
  assault carrier's 3.9 times.

### Sound (rendered by Chromium, measured by `measureSound`; duration to 40 dB below the loudest moment)

| Sound | Lasts | Centre of spectrum | Starts | Against |
| --- | --- | --- | --- | --- |
| `mac_fire` | 2.5 s | 65 Hz | 1 | `ma_large`: 1.4 s, 115 Hz; the MAC peaks three times as loud |
| `mac_fire_heavy` | 3.4 s | 51 Hz | 1 | |
| `mac_impact` | 1.4 s | 1,690 Hz | 1 | `impact_hull`: 310 Hz |
| `mac_charge` | 1.5 s, loudest 0.5 s in | 1,290 Hz | 1 | |
| `archer_launch` | 0.8 s | 240 Hz | 3 | `torpedo`: 1 start |
| `plasma_torpedo_launch` | 1.5 s, loudest 0.5 s in | 520 Hz | 2 | `torpedo`: loudest at once |
| `plasma_impact` | 1.5 s | 710 Hz, 89 % under 200 Hz | 1 | |
| `plasma_cannon` | 0.9 s | 2,740 Hz (58 % under 200 Hz, 22 % over 2 kHz) | 1 | `ma_small`: 670 Hz, 7 % over 2 kHz |
| `pulse_laser` | 0.13 s | 9,100 Hz | 3 | `gardian`: 2,930 Hz, 1 start |
| `projector_charge` | 1.7 s, loudest 0.8 s in | 2,460 Hz | 1 | |
| `projector_fire` (2 s beam) | 2.7 s, level 0.45 of its loudest throughout | 340 Hz | 1 | `thanix`: 1.5 s, level 0.17 (it dies away) |
| `javelin_launch` | 0.9 s | 320 Hz | 2 | `torpedo`: 1 start |
| `overload_launch` | 0.33 s | 1,730 Hz | 1 | |
| `overload_impact` | 1.25 s | 3,830 Hz | 7 or 8 | |
| `shield_hit` | 1.3 s | 440 Hz | 1 | `impact_barrier`: 1,540 Hz |
| `shield_down` | 1.5 s | 315 Hz | 1 | `barrier_down`: 780 Hz |

A projector's sound holds for as long as its beam does (asked for 3.2 s, it lasts 1.2 s longer than at 2 s).
Every signature sound is of the battle outside the ship and is silent with silent vacuum on.

### Cost

- Drawing: one batch of soft sprites and one of bars for everything, plus two beam-pool slots for each projector
  beam. The same UNSC and Covenant battle (seven hulls against three, 8 to 20 s) averages 85 draw calls a frame
  with signatures and 81 drawn as Mass Effect's (peaks 97 and 87); 4.2 ms against 3.8 ms a frame with bloom off
  and no measurable difference with bloom on (114 ms either way in software rendering, which is the bloom's cost).
- Filling the batches: 0.09 to 0.14 ms a frame over whole battles (Node, one core); 0.32 ms for 60 MAC rounds and
  300 signature missiles in the air at once, against 0.05 ms for the same drawn as Mass Effect's.
- Nothing is made per frame: a thousand frames of every signature at once add no object, geometry or pool slot
  (tested). The batches hold 6,144 sprites and 2,304 bars; past that a shot is not drawn. Trails are laid more
  thinly the more missiles are laying them, so the ring of 1,536 lengths is not overrun.

### Battles fought with the effects attached (headless, crossover rules, every tick drawn)

| Seed | Side A | Side B | Winner, time | Left | Signatures seen | Peak in flight |
| --- | --- | --- | --- | --- | --- | --- |
| 11 | 4 Marathon | 3 CCS | B, 73 s | 2 CCS | mac, archer, plasma_torpedo, energy_projector | 31 shots, 123 sprites, 924 bars |
| 12 | 4 Marathon, 3 Paris | 3 CCS | A, 64 s | 3 Marathon, 3 Paris | the same four | 93, 246, 1,378 |
| 13 | Infinity, 2 Marathon, 4 Halberd | CAS, 3 CCS | B, 180 s | 2 CCS | the same four | 111, 281, 1,618 |
| 14 | 6 Marathon, 6 Stalwart | 2 CAS, 2 CCS | B, 72 s | 2 CAS, 2 CCS | the same four | 96, 276, 1,490 |
| 15 | 6 Javelin frigates, 2 cruisers | 6 Nemesis, 2 Cerberus cruisers | B, 105 s | 4 Nemesis, 2 cruisers | javelin, overload | 94, 120, 72 |

No number that is not a number reached a batch in any of them. Who wins is the classes' affair, not this
package's: no figure of any weapon or class was changed.

## Tests

- `tests/weapon-signatures.test.ts` (52 tests): the catalogue's signatures; a battle fought the same with and
  without them; colour distances; the shapes and their limits; every drawing path against the effects system
  itself (built in Node on a stand-in canvas); pooling, capacity and not-a-number checks; the structure of every
  sound (what parts it has, when, at what pitch) through a recording stand-in for Web Audio; `measureSound`.
- `e2e/weapon-signatures.spec.ts` (5 tests, run on their own port): in the real game with bloom on and off, no
  shader fails to compile, no round of a MAC is a tracer and no signed missile a torpedo's point of light, the
  pixels about a MAC round, a plasma torpedo, an Archer, a projector's beam and a plasma bolt are the colours they
  should be and under a twentieth of the picture is white; a Covenant shield answers as an energy shield; the
  sounds are rendered and measured against the Mass Effect sounds they replace; a Halo battle plays none of those
  Mass Effect sounds, and a Mass Effect battle plays no signature sound and draws no signature sprite.
- QA sheets (the game's own renders): `docs/apex/qa/signatures-20261218/`.

## Not done, or not verified

- **Pulse laser and plasma cannon are carried by no catalogue weapon in this checkout.** Their paths are built for
  the three ways the simulation can resolve such a weapon (a round, a held beam, a shot resolved at once like a
  GARDIAN laser's) and tested with weapon definitions made in the tests; the QA sheet for them is staged in the
  same way and says so. When the Covenant's own weapons arrive they should be looked at again.
- A signature point-defence shot's trace is hidden by finding which ship it began on (a trace does not say whose
  it is). A ship that carries both a signature laser and a plain one keeps all its traces.
- A weapon is seen and heard to charge during the last second of its reload when it has a target in reach. One that
  then does not fire lets the charge go; one that fires with no warning (its first shot after a long wait) has only
  the tenth of a second of whine at the start of its firing sound.
- The simulation's energy projector does its damage evenly from the moment it fires; the pilot line and the
  cut-off are presentation over that.
- Where the simulation places a hit can stand off the model's plating (it has its own measure of a hull). For a
  shield that reads well; for a MAC round on a flat hull the flash and spray can sit a little off the plating, as
  every other impact's does.
- Seen close and with bloom off, a projector's layers and a plasma torpedo's band of glow have hard edges.
- In the gun sight the ship's own guns keep their existing inside-the-hull sounds, whatever their signature.
- The 4 × 2 sheet comparing a kinetic barrier's flare with an energy shield's was not made: the Mass Effect frame
  would not stage closely enough in the time given. The kinetic barrier itself is unchanged.
