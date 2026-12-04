# Putting a tool in a character's hand

How the camp's workers came to hold an axe and a bow (Dec 2). The same steps fit any tool or weapon
to any character on this skeleton: the Quaternius Universal Base Characters, their Modular Outfits
and the Universal Animation Libraries all share it. A copy of this lives with the source packs
(`../empty-your-warchest-assets/HOLDING-NOTES.md`) for other games that use them.

## How it works

- A tool is a plain mesh added as a child of a hand **bone** (`hand_r`, `hand_l`), so it follows
  every clip at no cost: no extra animation, no skinning. `src/data/characters.ts` `tools` says
  which bone, where (`at`, metres in the bone's frame), how turned (`turn`, degrees about x then y
  then z) and how big (`scale`). `characterKit.ts` `place(model, tools)` does the fixing.
- A station's work names what its workers hold (`work.tools` in `src/data/camp.ts`), not the clip:
  the idle workers play the lookout's `look_around` clip too, and must not carry his bow.
- **Debug → Character preview** shows the workers holding the tools in turn, on every clip: the
  stand to check a fit by eye (drag to orbit, pinch or scroll to zoom).

## The skeleton's hands (Unreal mannequin bone names, metres)

- A hand bone's **y** runs from the wrist along the fingers; its **z** across the knuckles, from
  the little finger (-z) to the index (+z). The fingers curl toward **-x on the right hand** and
  **+x on the left**, so the palm faces that way.
- A fist's hole runs along the hand's **z**, about **3 cm toward the palm and 9.5 cm out along y**:
  the grip goes at `[-0.03, 0.095, 0]` on the right hand, `[0.03, 0.095, 0]` on the left.
- The **rest pose's fingers are already loosely curled**, and most clips (UAL1 and UAL2) never move
  the fingers, so a handle sits in that fist in almost every clip. Clips that do open the hand
  (`Fixing_Kneeling`, `Counter_Idle_Loop`, the harvest's picking hand) leave a held tool floating:
  give those stations no tool, or pick another clip.
- An arm hanging at rest holds the fist's hole **side to side**. Something through the hole (a bow's
  grip) then lies across the front of the legs; to carry it upright, run it along the hand's **y**
  instead.

## One frame for every tool (tools/characters/build_tools.py)

The build moves every tool into one frame, so one hold fits them all:

- the grip (8 cm up the handle from its end, a fist's width) at the origin;
- the handle along **+y**, the head up;
- the working edge (axe blade, hoe blade) toward **+z**.

In the Fantasy Props MegaKit every hand tool already stands with its handle along +y, head up (the
axe through its node's turn); only the edge's side differs (the axe's on -x, the hoe's on +x), so
each gets a turn about y. Then "through the fist, head over the index finger, edge out along the
fingers" (how a hammer grip points a blade) is, on the right hand: **`turn: [-90, 0, -180]`**,
`at: [-0.03, 0.095, 0]`. That maps the tool's +y to the hand's +z, its +z to the hand's +y, and
its +x to the hand's -x.

## Fitting a new tool (or a new clip)

1. Measure: `node tools/characters/grip.mjs <clip> [r|l] [samples]` prints each finger's joints in
   the hand bone's frame (closed or open, where the hole is), the other hand in this one's frame
   (constant through the clip only if both hands hold one rigid tool: `chop` is one handed), and
   which way the hand's axes point in the world.
2. Work out the turn as a basis, not by guessing angles: write where the tool's x, y and z axes go
   in the hand's frame, then turn that into Euler degrees with three.js
   (`new Matrix4().makeBasis(x, y, z)` then `new Euler().setFromRotationMatrix(m, 'XYZ')`).
3. Check it in Debug → Character preview from the front and the side, on each clip that uses it.
   Two passes caught what the numbers didn't: the bow lying across the legs, then its tips curling
   into the leg (fixed by turning its back the other way).

## Gotchas

- **Keep a material's colour, not only its map.** The characters' matte (Lambert) copies first kept
  only the colour map, which turned the bow (flat colours, no map) white.
- The archery bow (`public/models/quaternius/bow_wooden.glb`) has no string (that station draws its
  own); at the camp's distance nobody misses it. It is 1 m tip to tip, so it's held at scale 1.2.
- Nothing in the packs holds a tool, so there's no reference pose: measure, then check by eye.
- `Mining_Loop` (UAL2) is an overhead strike straight down: the camp's woodsplitters play it with
  the axe at the stump (`split`), where `TreeChopping_Loop`'s side swing read as felling a tree.
  `Bandage_Loop` keeps both hands busy in front of the chest: the fletcher binding feathers.
- The libraries have clips for tools we haven't used yet: a pickaxe for `Mining_Loop` (the tools
  file has one), `Farm_Watering`, `Idle_Torch_Loop`, `Idle_Lantern_Loop`, `Bow_Aim_*` and `Bow_Shoot`,
  `Sword_*`, `Idle_Shield_Loop`.
