# Covenant: the fleet fleshed out with Halo's own classes (18 Dec 2026)

Owner's request: "Halo Ships, shape, references, weapons, unique sounds, and weapons effect as its totally
different universe to mass effect, and flesh our their ships and types too".

This is the Covenant's ships, craft and weapons. The UNSC's, and the look and sound of both sides' weapons, are
other packages. The Covenant had two classes (the CCS-class battlecruiser and the CAS-class assault carrier). It
now has ten: eight are new.

This is the second attempt at this package. The first gave the fleet seven ships of its own invention under
made-up names; none of that is kept but its weapon figures and its way of holding a model's weapons to its
hardpoints. Every class here is one of Halo's, under its own name, modelled after the owner's pictures of it.

- Data: `src/data/haloCovenant.ts` (seven weapons, eight classes)
- Models: `src/rendering/ships/haloCovenant.ts` (eight builders)
- Tests: `tests/halo-covenant.test.ts` (46 tests)
- Pictures of every hull as the game draws it: `docs/apex/qa/covenant-20261218/`

Everything here exists only under crossover rules. Every class and weapon is `AU_MODIFIED`; strict lore excludes
them all and refuses a battle that fields one (tested).

## What it rests on

Three kinds of fact, kept apart in every entry's provenance note:

1. **The owner's reference atlas** (`APEX_Ship_Reference_Atlas_v2`): pattern names, lengths, the armament
   families each class carries, and the pictures the models are built from. Each class's note gives its catalogue
   id (`Atlas HALO-0xx`) and each model's comment gives the picture files. The atlas labels its lengths "secondary
   wiki transcription", and they are labelled so here. None of its pictures is in the repository. The atlas
   indexes these ships by pattern name; the letter codes used as headings (CRS, SDV, CPV, RCS, ORS, CSO) came with
   the task, and the pattern name is in each description.
2. **Recollection, not checked against a source.** This machine cannot reach Halopedia, and the atlas's armament
   field "is an index, not a complete weapon count". So how many of each weapon a class carries, and the facts
   listed below, are from memory of the setting. Each says so in its note, in the words "from recollection; not
   checked against a source", so that they can be found and corrected.
3. **The simulator's own figures.** The atlas "deliberately supplies no universal Halo-to-Mass-Effect damage
   multiplier". Every combat number is sized against the Covenant and UNSC classes that were already here, and
   was then measured (below). Every weapon's note ends "The simulator's choice".

### Recalled and unverified, for the owner's research to confirm or correct

| What | Where it is used |
| --- | --- |
| How many torpedo tubes, plasma turrets, pulse lasers and projectors each class has | every class |
| The Seraph is shielded and carries plasma charges for use against ships (the atlas lists plasma guns only) | `covenant_seraph`, `covenant_fighter_charge` |
| The light cruiser carries pulse lasers for its own defence (the atlas lists plasma torpedoes only) | `covenant_crs` |
| The heavy cruiser carries two projectors | `covenant_ors` |
| The carriers' craft are Seraphs | `covenant_ruma`, `covenant_cso` |
| The destroyer's blades below are a pair, as its spires above are (the model picture shows one) | the CPV model |

### One hull that is not a likeness

The atlas has **no picture of the Ruma-pattern light carrier** ("no image found on retrieved page") and gives it
no letter code. Its class is in the game under its pattern name, at the atlas's length and with the atlas's
weapon families, but its hull is an adaptation drawn in the manner of the carrier family the atlas does show
(HALO-054). The class's provenance note, its description in the game and its model's comment all say so. It
should be redrawn when the owner's research brings a picture.

## The classes

| Class | id | Role | Length m | Hull | Armour | Shield | Regen /s | Speed | Turn °/s | Points | Weapons |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Seraph fighter | `covenant_seraph` | fighter | 31 | 70 | 3 | 150 | 12 | 3.7 | 88 | 12 | 2 × covenant_fighter_plasma, 1 × covenant_fighter_charge |
| CRS-class light cruiser | `covenant_crs` | frigate | 300 | 2100 | 60 | 4200 | 34 | 1.12 | 14 | 420 | 4 × covenant_plasma_torpedo, 2 × covenant_pulse_laser |
| SDV-class heavy corvette | `covenant_sdv` | frigate | 956 | 3800 | 70 | 5600 | 45 | 1.05 | 12 | 540 | 2 × covenant_plasma_cannon, 4 × covenant_pulse_laser |
| CPV-class heavy destroyer | `covenant_cpv` | frigate | 1664 | 10000 | 110 | 15000 | 95 | 0.88 | 8 | 1100 | 2 × covenant_plasma_torpedo, 4 × covenant_plasma_cannon, 1 × covenant_light_lance, 3 × covenant_pulse_laser |
| RCS-class armoured cruiser | `covenant_rcs` | cruiser | 2000 | 24000 | 165 | 34000 | 180 | 0.64 | 4 | 2300 | 4 × covenant_plasma_cannon, 1 × covenant_plasma_lance, 6 × covenant_pulse_laser |
| ORS-class heavy cruiser | `covenant_ors` | cruiser | 3000 | 40000 | 145 | 64000 | 280 | 0.6 | 3.6 | 3800 | 4 × covenant_plasma_torpedo, 8 × covenant_plasma_cannon, 2 × covenant_cruiser_lance, 8 × covenant_pulse_laser |
| Ruma-pattern light carrier | `covenant_ruma` | carrier | 3000 | 28000 | 125 | 44000 | 210 | 0.55 | 3.6 | 2600 | 4 × covenant_plasma_torpedo, 4 × covenant_plasma_cannon, 8 × covenant_pulse_laser; 30 Seraphs |
| CSO-class supercarrier | `covenant_cso` | carrier | 28960 | 290000 | 290 | 460000 | 1050 | 0.3 | 1.1 | 23000 | 12 × covenant_plasma_torpedo, 24 × covenant_pulse_laser, 2 × covenant_super_lance; 60 Seraphs |

Speed is in the simulator's units; a shield is the simulator's barrier. The fleet keeps the relationship the
battlecruiser has: a shield half as large again as the hull under it, regenerating strongly, over armour thinner
than the UNSC ship nearest in length (tested).

Three things about the roster that follow from using the published lengths:

- **The light cruiser is the smallest warship of the fleet** (300 m), smaller than the corvette (956 m). It is
  sized as what it is, a small ship, and it fights in the screen. Its whole armament in the atlas is plasma
  torpedoes, which makes it a torpedo boat: four of them sink a battlecruiser, which has little point defence, and
  three of them lose to four UNSC frigates of the same price, which have plenty.
- **The corvette has no projector and no torpedoes**, because the atlas gives it neither.
- **The supercarrier is 28,960 m**, five times the assault carrier. The simulator draws it at that length. Its
  figures are not five times anything: it is priced by what it did in the battles below.

The simulator has no destroyer role: the heavy destroyer fights in the screen, as the UNSC's Halberd does.

## The weapons

| Weapon | id | Look and sound | Damage | Every | Range | Notes |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Pulse laser turret | `covenant_pulse_laser` | pulse_laser | 45 | 6 shots 0.4 s apart, then 2.2 s | 10 | point defence, any bearing |
| Plasma cannon turret | `covenant_plasma_cannon` | plasma_cannon | 400 | 3.2 s | 58 | unguided bolt, 220° arc |
| Light energy projector | `covenant_light_lance` | energy_projector | 560 a second for 1.6 s | 7.5 s | 58 | beam, fixed forward (20° arc) |
| Heavy cruiser energy projector | `covenant_cruiser_lance` | energy_projector | 2200 a second for 2.2 s | 9 s | 80 | beam, fixed forward (18° arc) |
| Supercarrier energy projector | `covenant_super_lance` | energy_projector | 6000 a second for 3 s | 12 s | 104 | beam, fixed forward (16° arc) |
| Seraph plasma cannon | `covenant_fighter_plasma` | plasma_cannon | 9 | 0.3 s | 5.5 | unguided bolt, 24° arc |
| Seraph plasma charge | `covenant_fighter_charge` | plasma_torpedo | 260 | 12 s | 12 | guided, 2 carried |

All seven are the first attempt's, with its figures, kept because they had been measured; only their notes and
two names changed. The plasma torpedo and the battlecruiser's and assault carrier's projectors are the ones the
fleet already had (`data/crossover.ts`), unchanged. Each weapon names its family of look and sound (`signature`);
drawing and voicing those families is another package.

One rule of the simulator shapes the larger ships: every hull, whatever its size, sheds the same heat a second.
A plasma turret costs almost none, a projector a great deal. A very large ship therefore cannot fire in
proportion to its size, and the supercarrier's worth is its protection, its two projectors and its wing.

## The models

Each is procedural geometry written in `haloCovenant.ts`, laid out from the atlas's pictures of that class, in
the palette the battlecruiser and assault carrier already wore (tested: the same materials). The registry lays
no armour plating on Covenant hulls. Every weapon is a drawn feature at its hardpoint: the model records each one
and the test holds the class's hardpoints to that record to the metre.

| Class | Pictures used (atlas files) | What makes it that class | What is reconstruction |
| --- | --- | --- | --- |
| Seraph | morsam_pattern_seraph ×3, seraph_b2204… | Flat teardrop flown blunt end first, notched nose, stepped plates along the tail, one drive at the point | Underside |
| CRS light cruiser | zanar_pattern_light_cruiser_32a27… | Bulbous head on a short neck, three prongs under it, a broad body of three lobes | Plan (read from one oblique view), stern, underside |
| SDV heavy corvette | ceudar_pattern_heavy_corvette_82649… (four views), _ae358… | A whale-backed upper hull over a flat hoop twice its breadth, toothed inside; an open jaw from the side | How the two hulls are joined amidships |
| CPV heavy destroyer | sinaris_pattern_heavy_destroyer_6f6d2… (side drawing), _a3ffe… | A sloping shield of a fore body with a dome in it, a thin neck, paired spires above the stern and paired blades below; two thirds as tall as long | That the blades are a pair; underside and stern |
| RCS armoured cruiser | maugen_pattern_armored_cruiser ×3 | Hooked head, long thin neck, lens of a body with a shell in a trench, waist, stern of three lobes | Fine detail (two of the pictures are an unfinished artist's model); drives |
| ORS heavy cruiser | varric_pattern_heavy_cruiser_49d6c… (six views), _ae4e0… | A long paddle of a prow carried over a low after body with a citadel and two shoulders; arms curling in beside the neck | Drives |
| Ruma light carrier | none exists in the atlas | (adaptation) the carriers' hooded head and jaw; one arrowhead body with lit hangar slots; two stern prongs | All of it |
| CSO supercarrier | sh_wada_pattern_supercarrier_f9f71… (side), _fbe62… (plan), _52ed8… | A deep head of hood over jaw with a lit seam, a hollow, a long spine, a winged after hull about a citadel | Underside; the side and plan pictures are of different models and were fitted by eye |

QA sheets (the game's own renders; software rendering, not a graphics card): `<class>-six-views.jpg` for each
hull, `family-quarter-views.jpg`, `in-battle.jpg` (a fleet with its supercarrier fighting a UNSC group), and
`cockpit-views.jpg` (the Cockpit camera from inside each: every hull has a bridge, the Seraph, being a fighter, has none, and nothing errors).

### Hangar mouths, for the lead to add to `src/simulation/carrierBays.ts`

That file is shared and was not edited, so both carriers launch from the default flank bays today. The models
have their hangars here (shares of length from the middle of the hull as drawn; x, y, z, then the way out):

```ts
  // The light carrier's hangar slots run down both flanks of its body.
  covenant_ruma: pair(0.16, 0.005, -0.2, 1, 0, 0.35),
  // The supercarrier's bays are in the flanks of its after hull, under the wings.
  covenant_cso: pair(0.08, -0.019, -0.2, 0.6, -0.3, 0.75),
```

## What was measured

Headless battles under crossover rules, deep space, line abreast, 60 km apart unless a fleet has stations or a
very large ship (80 to 90 km), seeds 1 to 4. Each row is four battles. A battle is the same every time it is
fought with the same seed (tested), so these can be reproduced.

### Against the UNSC, old classes and new

| Covenant (points) | Against (points) | Won, of four | Lasted | Who was left, seed by seed (C Covenant, O the other side: hulls alive of those fielded, and the share of their hull left) |
| --- | --- | ---: | ---: | --- |
| 1 crs (420) | 2 charon (420) | 3–1 | 31–63 s | C 1/1 16%; C 1/1 9%; C 1/1 31%; O 2/2 100% |
| 1 crs (420) | 1 paris (310) | 3–1 | 16–30 s | C 1/1 29%; C 1/1 66%; O 1/1 45%; C 1/1 78% |
| 1 crs (420) | 1 halberd (400) | 3–1 | 17–37 s | O 1/1 52%; C 1/1 34%; C 1/1 39%; C 1/1 71% |
| 1 crs (420) | 2 stalwart (460) | 0–4 | 35–39 s | O 2/2 100%; O 2/2 100%; O 2/2 100%; O 2/2 100% |
| 3 crs (1260) | 2 halberd + 1 paris + 1 charon (1320) | 0–4 | 26–53 s | O 3/4 71%; O 3/4 70%; O 3/4 71%; O 1/4 4% |
| 4 crs (1680) | 2 marathon (1900) | 4–0 | 40–48 s | C 3/4 71%; C 2/4 46%; C 3/4 71%; C 2/4 29% |
| 1 sdv (540) | 2 charon (420) | 4–0 | 27–42 s | C 1/1 70%; C 1/1 85%; C 1/1 75%; C 1/1 71% |
| 1 sdv (540) | 1 halberd (400) | 4–0 | 28–44 s | C 1/1 66%; C 1/1 78%; C 1/1 78%; C 1/1 31% |
| 2 sdv (1080) | 3 halberd (1200) | 0–4 | 19–52 s | O 2/3 49%; O 3/3 88%; O 2/3 33%; O 2/3 38% |
| 2 sdv (1080) | 1 marathon (950) | 2–2 | 45–56 s | O 1/1 20%; C 1/2 50%; O 1/1 6%; C 1/2 32% |
| 1 sdv (540) | 2 sahara (460) | 4–0 | 37–121 s | C 1/1 100%; C 1/1 100%; C 1/1 100%; C 1/1 100% |
| 1 cpv (1100) | 1 autumn (1150) | 4–0 | 70–80 s | C 1/1 28%; C 1/1 25%; C 1/1 70%; C 1/1 11% |
| 1 cpv (1100) | 1 vindication (1500) | 2–2 | 37–58 s | O 1/1 35%; C 1/1 13%; C 1/1 31%; O 1/1 25% |
| 1 cpv (1100) | 1 halcyon + 1 paris (1030) | 4–0 | 47–53 s | C 1/1 58%; C 1/1 70%; C 1/1 34%; C 1/1 75% |
| 1 rcs (2300) | 1 vindication + 2 paris (2120) | 4–0 | 106–122 s | C 1/1 38%; C 1/1 16%; C 1/1 73%; C 1/1 29% |
| 1 rcs (2300) | 2 autumn (2300) | 4–0 | 124–143 s | C 1/1 95%; C 1/1 87%; C 1/1 44%; C 1/1 63% |
| 1 rcs (2300) | 1 moncton + 1 halberd (1900) | 3–1 | 73–98 s | O 1/2 24%; C 1/1 94%; C 1/1 26%; C 1/1 15% |
| 1 ors (3800) | 2 vindication + 2 halberd (3800) | 1–3 | 58–72 s | C 1/1 9%; O 3/4 15%; O 2/4 10%; O 2/4 9% |
| 1 ors (3800) | 2 moncton + 2 paris (3620) | 4–0 | 65–70 s | C 1/1 97%; C 1/1 56%; C 1/1 100%; C 1/1 100% |
| 1 ruma (2600) | 1 epoch + 2 paris (2620) | 4–0 | 91–114 s | C 1/1 96%; C 1/1 90%; C 1/1 89%; C 1/1 94% |
| 1 ruma (2600) | 2 orion (2400) | 4–0 | 218–273 s | C 1/1 84%; C 1/1 73%; C 1/1 86%; C 1/1 95% |
| 1 ruma (2600) | 2 autumn + 1 halberd (2700) | 3–1 | 117–145 s | C 1/1 9%; C 1/1 53%; O 2/3 31%; C 1/1 32% |
| 1 cso (23000) | 5 infinity (26000) | 0–4 | 130–192 s | O 3/5 40%; O 3/5 53%; O 3/5 52%; O 4/5 62% |
| 1 cso (23000) | 3 infinity + 4 vindication + 4 moncton (27600) | 0–4 | 184–289 s | O 11/11 84%; O 8/11 36%; O 8/11 70%; O 9/11 46% |

What this says. The small Covenant ships are fair against UNSC frigates and destroyers at their price: a light
cruiser or a corvette beats one or two light frigates and loses to destroyers or a mixed group of about its
cost, and the light cruiser loses outright to ships with heavy point defence (two Stalwarts). The destroyer beats an Autumn narrowly and splits
with a Vindication that costs more. The armoured cruiser and the light carrier beat UNSC groups of their price;
that is the balance the fleet already had (measured in this work: a battlecruiser beats a Vindication in all
four and loses to an Autumn with a Paris in all four), not something these classes introduce: the UNSC's large ships are weak against shields, and its
frigates are strong for their cost. Moncton platforms do badly against shielded ships. The heavy cruiser loses,
closely, to a UNSC group of its price that brings destroyers. The supercarrier alone loses to its price in UNSC
ships every time.

### Against the two classes the fleet had

| Covenant (points) | Against (points) | Won, of four | Lasted | Who was left, seed by seed (C Covenant, O the other side: hulls alive of those fielded, and the share of their hull left) |
| --- | --- | ---: | ---: | --- |
| 4 crs (1680) | 1 ccs (1600) | 4–0 | 30–33 s | C 3/4 75%; C 3/4 75%; C 4/4 100%; C 4/4 100% |
| 3 sdv (1620) | 1 ccs (1600) | 3–1 | 85–120 s | C 3/3 74%; C 2/3 35%; O 1/1 5%; C 1/3 32% |
| 1 cpv (1100) | 1 ccs (1600) | 0–4 | 36–110 s | O 1/1 76%; O 1/1 12%; O 1/1 49%; O 1/1 54% |
| 2 cpv (2200) | 1 ccs (1600) | 4–0 | 49–57 s | C 2/2 56%; C 2/2 67%; C 2/2 67%; C 2/2 68% |
| 1 rcs (2300) | 1 ccs (1600) | 4–0 | 97–108 s | C 1/1 75%; C 1/1 66%; C 1/1 70%; C 1/1 71% |
| 1 ors (3800) | 2 ccs (3200) | 3–1 | 86–106 s | O 1/2 17%; C 1/1 1%; C 1/1 24%; C 1/1 16% |
| 1 ruma (2600) | 1 ccs (1600) | 4–0 | 66–85 s | C 1/1 79%; C 1/1 81%; C 1/1 82%; C 1/1 81% |
| 2 ors (7600) | 1 cas (7400) | 4–0 | 79–113 s | C 1/2 49%; C 1/2 50%; C 1/2 46%; C 1/2 29% |
| 1 ors + 1 rcs + 1 cpv (7200) | 1 cas (7400) | 0–4 | 118–180 s | O 1/1 12%; O 1/1 27%; O 1/1 7%; O 1/1 47% |
| 3 ruma (7800) | 1 cas (7400) | 4–0 | 105–123 s | C 2/3 34%; C 2/3 52%; C 2/3 39%; C 2/3 40% |
| 1 cso (23000) | 3 cas (22200) | 4–0 | 190–200 s | C 1/1 44%; C 1/1 48%; C 1/1 40%; C 1/1 41% |

### Against Reapers

| Covenant (points) | Against (points) | Won, of four | Lasted | Who was left, seed by seed (C Covenant, O the other side: hulls alive of those fielded, and the share of their hull left) |
| --- | --- | ---: | ---: | --- |
| 1 sdv (540) | 2 destroyer (520) | 2–2 | 156–179 s | C 1/1 53%; C 1/1 0%; O 1/2 12%; O 1/2 13% |
| 1 crs (420) | 2 destroyer (520) | 4–0 | 28–42 s | C 1/1 56%; C 1/1 65%; C 1/1 66%; C 1/1 79% |
| 1 cpv (1100) | 4 destroyer (1040) | 4–0 | 86–109 s | C 1/1 72%; C 1/1 80%; C 1/1 76%; C 1/1 74% |
| 1 rcs (2300) | 1 capital (2600) | 0–4 | 98–112 s | O 1/1 68%; O 1/1 64%; O 1/1 64%; O 1/1 59% |
| 1 ors (3800) | 1 capital + 4 destroyer (3640) | 4–0 | 85–113 s | C 1/1 39%; C 1/1 52%; C 1/1 64%; C 1/1 43% |
| 1 ruma (2600) | 1 capital (2600) | 3–1 | 85–100 s | C 1/1 13%; C 1/1 11%; C 1/1 45%; O 1/1 3% |
| 1 cso (23000) | 1 ascendant (29000) | 0–4 | 125–138 s | O 1/1 51%; O 1/1 56%; O 1/1 46%; O 1/1 56% |
| 1 cso (23000) | 10 capital (26000) | 0–4 | 364–378 s | O 5/10 36%; O 5/10 36%; O 5/10 39%; O 5/10 38% |
| 1 cso (23000) | 1 harbinger + 7 capital + 18 destroyer (26880) | 0–4 | 383–488 s | O 19/26 39%; O 15/26 32%; O 21/26 53%; O 19/26 49% |

The supercarrier alone loses to an Ascendant-class Reaper and to ten Reaper capitals; it was priced down from
27,000 to 23,000 points on that evidence, between three assault carriers (which it beats with four tenths of its
hull left) and the Ascendant (29,000, which beats it with half its own hull left).

## Two chapters suggested for the lead

Both were fought four times (seeds 1 to 4, 90 km, line abreast, deep space, crossover rules, up to 1,500 s).

**1. A Covenant fleet with its supercarrier against a UNSC battle group with a line of orbital guns.**

- Covenant, 61,760 points: 1 CSO supercarrier, 1 CAS assault carrier, 2 ORS heavy cruisers, 2 RCS armoured
  cruisers, 4 CCS battlecruisers, 1 Ruma light carrier, 4 CPV heavy destroyers, 6 SDV heavy corvettes, 6 CRS
  light cruisers.
- UNSC, 55,100 points: 3 Infinity, 6 Moncton platforms, 4 Vindication, 6 Autumn, 2 Epoch, 2 Orion, 4 Halcyon,
  8 Halberd, 8 Paris, 6 Charon, 4 Stalwart, 2 Sahara.
- Result: two wins each (first row below). The second and third rows are the same Covenant fleet without its
  assault carrier, against smaller UNSC groups: it loses three of four to 47,280 points and wins three of four
  against 42,340.

| Covenant (points) | Against (points) | Won, of four | Lasted | Who was left, seed by seed (C Covenant, O the other side: hulls alive of those fielded, and the share of their hull left) |
| --- | --- | ---: | ---: | --- |
| 1 cso + 1 cas + 2 ors + 2 rcs + 4 ccs + 1 ruma + 4 cpv + 6 sdv + 6 crs (61760) | 3 infinity + 6 moncton + 4 vindication + 6 autumn + 2 epoch + 2 orion + 4 halcyon + 8 halberd + 8 paris + 6 charon + 4 stalwart + 2 sahara (55100) | 2–2 | 251–938 s | O 10/55 29%; C 1/27 4%; C 3/27 28%; O 26/55 50% |
| 1 cso + 2 ors + 2 rcs + 4 ccs + 1 ruma + 4 cpv + 6 sdv + 6 crs (54360) | 2 infinity + 6 moncton + 4 vindication + 6 autumn + 2 epoch + 1 orion + 4 halcyon + 6 halberd + 6 paris + 6 charon + 4 stalwart + 2 sahara (47280) | 1–3 | 301–1500 s | O 15/49 40%; O 13/49 28%; C 1/26 44%; O 11/49 25% |
| 1 cso + 2 ors + 2 rcs + 4 ccs + 1 ruma + 4 cpv + 6 sdv + 6 crs (54360) | 2 infinity + 6 moncton + 3 vindication + 4 autumn + 2 epoch + 1 orion + 3 halcyon + 6 halberd + 6 paris + 4 charon + 4 stalwart + 2 sahara (42340) | 3–1 | 240–649 s | O 10/43 41%; C 4/26 57%; C 4/26 59%; C 3/26 43% |

**2. The Covenant against a Reaper force.**

- Covenant, 34,140 points: 1 CAS assault carrier, 2 ORS, 2 RCS, 3 CCS, 1 Ruma, 3 CPV, 4 SDV, 4 CRS.
- Reapers, 35,040 points: Harbinger, 9 Reaper capitals, 24 destroyers, 2 Collector cruisers.
- Result: the Covenant wins three of four and is left with two to six hulls of twenty. With a tenth capital and
  twenty-eight destroyers (38,680 points) it is two wins each.

| Covenant (points) | Against (points) | Won, of four | Lasted | Who was left, seed by seed (C Covenant, O the other side: hulls alive of those fielded, and the share of their hull left) |
| --- | --- | ---: | ---: | --- |
| 1 cas + 2 ors + 2 rcs + 3 ccs + 1 ruma + 3 cpv + 4 sdv + 4 crs (34140) | 1 harbinger + 9 capital + 24 destroyer + 2 collector_cruiser (35040) | 3–1 | 279–476 s | C 4/20 33%; O 14/36 24%; C 6/20 43%; C 2/20 24% |
| 1 cas + 2 ors + 2 rcs + 3 ccs + 1 ruma + 3 cpv + 4 sdv + 4 crs (34140) | 1 harbinger + 10 capital + 28 destroyer + 2 collector_cruiser (38680) | 2–2 | 244–799 s | C 2/20 2%; O 17/41 31%; C 3/20 25%; O 22/41 22% |

## Not done, and not verified

- **Nothing here was seen on a graphics card or heard.** Every picture is software rendering in a headless
  browser; there is no audio output on this machine.
- **No source was checked.** Halopedia could not be reached. Everything in the "recalled" table above is from
  memory.
- **The Ruma-pattern light carrier's hull is an adaptation**, as said above.
- **The CRS's plan is read from one oblique picture** and the CSO's from pictures of two different models.
- **Optional classes not built:** the Akton-pattern escort (HALO-047) and the A'uzr-pattern sword frigate
  (HALO-046). The atlas has pictures of both. The RCS-class armoured cruiser, also optional, was built.
- **The carriers launch from the default bays** until the entries above are added to the shared file.
- **The supercarrier's wing is sixty Seraphs**, a token: a ship of that size would carry thousands, and the
  simulator would not survive them.
- **A 29 km hull in a line-abreast formation overlaps its neighbours' stations.** Formations space ships by
  role, not by length; the Ascendant-class Reaper (30 km) has the same effect. Ships do not collide in the
  simulator, so nothing breaks, but in the picture a cruiser can sit inside the supercarrier's outline.
- **Balance against the UNSC is uneven by ship size**, as the first table shows, and this package did not change
  any existing figure to mend it.
