# AGENTS.md

Guide for any coding agent (or person) working on this repo. Keep it short: how we work and the
rules the code follows. Design, decisions, history and progress live in **Notion**, not here.

## Start here

- **Notion is the source of truth for design and status.** Read these before changing behaviour:
  - [Progress & Current State](https://app.notion.com/p/4212a9ef9db28114a89ec4bd981b741b): what's
    built, what's next, open questions. Its "Start here" section at the top is the current state
    and the build queue; keep it current whenever status changes
  - [Warchest (working title)](https://app.notion.com/p/4202a9ef9db281a59c63fbc081650f85): the
    design pages (Core Loop, Skills, Siege, Items & Recipes, Tech & Platform, Idea Inbox,
    Open Questions)
  - [Build Plan — Prototype](https://app.notion.com/p/4202a9ef9db2814497c4fa9ee811904f): milestones
    and their "done when" checks, plus a page per milestone with every change and its reason
  - [Brandon's checklist](https://app.notion.com/p/4262a9ef9db281f69b22d4ea338288a8): everything
    waiting on Brandon (playtests, PRs to try, design calls). He ticks items and notes answers
    under them; read it at the start of a session, add new asks there, and move answered ones to
    the Checklist archive
  - [Testing playbook](https://app.notion.com/p/4282a9ef9db28112a8e9d00659faa316): testing and
    CI lessons for every QC Failed game; add new ones there
- If Notion doesn't answer a design question, ask Brandon (or flag it in the PR). Don't invent
  design. Pure tuning numbers may be guessed if they live in data and are noted in the PR.

## How we work

- **One slice at a time.** Summarize the plan and ask questions before coding. Small PRs.
- **Branch + PR for every change.** Never push to `main`. Merge only when Brandon says so, except
  for simple changes (below).
- **Simple changes merge without waiting for Brandon** once CI passes and you've checked the
  preview yourself, with a screenshot of the change on a phone-sized viewport. Simple means
  something you can judge from a screenshot or a clear rule, with nothing to feel-test. Examples: a
  level bar, a confirm card, a label, a bug fix with an obvious right answer, docs. Anything that
  changes how a mini game plays or feels, adds a mechanic or a design decision, or changes balance
  waits for Brandon. When unsure, wait. Every merged simple change still goes on Brandon's
  checklist in Notion (Brandon's checklist → Merged, to confirm) so he can look at it later.
- **Keep small fixes lean.** One screenshot of the changed screen at one size (360×640 unless the
  bug is size-specific), and locally only the specs that touch it; CI runs the rest. Full
  screenshot passes (every screen, both sizes) are for new screens, layout changes and feel or
  design work. Software-rendered 3D makes every extra shot slow, and small fixes were taking hours.
- **No test should hold one CI shard far longer than the rest.** Split a slow test per case (as
  `e2e/camp3d.spec.ts` does); `fullyParallel` lets the shards share a file's tests, so every test
  must stand alone, with its own page and save.
- **Brandon tests on his phone through deployed URLs only** (no local network). Cloudflare Pages
  builds every branch: `https://<branch>.empty-your-warchest.pages.dev`; `main` is production at
  https://empty-your-warchest.pages.dev. Check the preview yourself before handing it over.
- **Keep Notion up to date as you go**, in the same session as the change: what changed and an
  italic _Why_, on the milestone page; update Progress & Current State when status changes; raw
  ideas go to the Idea Inbox, unresolved questions to Open Questions.
- **Phone logs:** Debug is hidden: Brandon taps five times quickly in the bottom-left corner of any
  screen to show its button (the same again hides it; `?debug` on the address also shows it). Then he
  taps Debug → Send logs and gives you the short code it shows. The upload
  is in the Cloudflare KV namespace `warchest-logs` under `YYYYMMDD-HHMMSS-<branch>-<CODE>` (kept
  90 days); read it through the Cloudflare API. Debug → Export (a JSON file) is the fallback. Check
  each station's `roundStart` feel values against `src/data` first: live-tuning slider overrides
  persist on the phone until "Reset to data" and can hide data changes.
- **Be honest, don't fold.** If an idea of Brandon's isn't the best fix, say so, explain why and
  recommend the better option; then do what he decides. He's growing into game dev, so briefly
  explain the game dev reasoning or terms behind a call when it helps.
- **Same error three times? Stop and say so.** When one kind of error keeps coming back in a
  session (a file changed since you read it, a command that keeps failing, a test that keeps timing
  out), stop clearing it one at a time: tell the owner the pattern and its likely cause before
  carrying on. _Why (Dec 20): an editor's format on save kept rewriting files under agents for
  weeks, and every session just re-read and retried without saying anything._

## Engineering rules

- **Single source of truth, nothing hardcoded.** Every item, recipe, rate, cap, threshold, timing,
  layout and piece of feel tuning lives in `src/data/`, typed and validated at startup (zod plus
  cross-reference checks; bad data fails loudly). Code reads data; it never repeats it.
- **One UI kit.** Every screen's buttons, chips, trays, hints, pills, cards and flashes come from
  `src/app/ui` (Debug → UI kit shows them all), coloured and timed by its tokens
  (`src/app/ui/tokens.ts`, which `tokens.css` and `theme.ts` are made from). A station's CSS only
  places them and draws what's truly its own; it never styles its own button, panel or card.
- **Modular: easy to add, change and reuse.** Not architecture for its own sake. A new station is
  new data plus one mechanic module (`src/stations/registry.ts`); shared pieces (sounds, the
  warchest, live tuning, logging) are written once and reused by every mini game.
- **Rules apart from rendering.** `src/core`, `src/data`, `src/runner/sim` and
  `src/stations/*/logic` never import three.js (ESLint enforces it). Views feed input to
  the rules and draw their state, so visuals can change without touching gameplay.
- **What you see is what counts.** Visuals are sized and timed from the rules' numbers (e.g. tree
  models are scaled to the data's reach and canopy), never the other way round.
- **Deterministic.** Randomness goes through the seeded RNG (`src/core/rng.ts`) so rounds replay.
- **Log everything useful** through the shared event logger, so tuning comes from playtest data.
- **Cheap phones count.** Every 3D screen must run on the Low graphics tier (`src/core/graphics.ts`,
  picked automatically, with a Debug override); the target is a Galaxy A15 class phone. Tiers
  change only what's drawn, never the rules, so a round plays the same on every phone.
- **No save migrations before launch.** A save that doesn't fit the data is discarded and logged.
- Exact dependency versions; TypeScript strict; match the surrounding code's style and comments.

## Commands

```bash
npm ci                 # install (Node version in .node-version)
npm run dev            # local dev server
npm run typecheck      # tsc
npm run lint           # eslint (type-aware, strict)
npm run format:check   # prettier (npm run format to fix)
npm test               # vitest unit tests
npm run build          # production build into dist/
npm run test:e2e       # playwright on a phone viewport (builds and serves dist/)
```

**Prettier runs once, at commit.** `npm ci` installs a pre-commit hook (Husky, `.husky/pre-commit`)
that formats the staged files with lint-staged, and `.vscode/settings.json` turns off format on
save, so an editor never reformats a file while an agent is editing it. Never skip the hook with
`--no-verify`; if it fails, fix the cause. CI's `format:check` is the backstop.

CI runs all of these on every pull request and on main, with the e2e tests split across eight
machines, one browser each (two software-3D browsers on one machine slowed each other's every step
2-3 times over, by what the other happened to run), balanced by each test's measured time: every
main run records the times and qc-kit's `e2e-shards` (BDubDesigns/qc-kit, our shared code) splits
later runs by them, so nobody sets shard sizes by hand. The e2e tests pin the simpler Kenney trees and turn off the woodcutting scenery outside
the fence because CI renders 3D in software, where both are slow.
Locally, e2e draws 3D on the GPU (`playwright.config.ts`; `PW_SOFTWARE=1` turns it off), about 5×
faster than CI's software rendering: the whole suite takes under 3 minutes with `--workers=4`. Every
test must pass both ways, so write them for both:

- Fake touches at a finger's pace: wait about 30 ms between the `touchMove`s of a CDP drag. Moves
  sent in the same instant read as a wild swipe on a GPU-drawn page, and Chrome then swallows the
  next tap's click.
- Pin the graphics tier (`warchest.graphics`) when a test depends on it: Auto picks High on a GPU.
- Open a station straight away (`e2e/openStation.ts`, `?station=<id>`, taken only under automation)
  unless the test is about the camp: the 3D camp draws at a couple of frames a second in software.
- A test hook (`data-*`) changes the frame its state does, never only when some text redraws.

Run every tool from the repo root; never point Vitest or anything else at `/` (scanning the whole
disk ran the machine out of memory). If a failure looks environmental, `npm ci` first.

**Flaky tests get investigated at once.** A test that fails and then passes on a rerun (or on
Playwright's retry) is a bug until shown otherwise: find the root cause, fix the game or the test,
and get a run that is green on the first try. Never rerun it until it passes and move on. The only
exception is a known problem with the test environment (e.g. a GitHub outage), named in the PR.
Flakes often hide real bugs a slow phone hits too, such as frame hitches or an unclamped frame time.

## Assets

- **The repo is public, so only CC0 assets go in it,** except fonts under the SIL Open Font License
  (one display serif keeps the look the same on every phone); ship each font's `OFL.txt` with it.
  Credit every pack and font in the `CREDITS.md` next to its files. Brandon buys paid packs himself;
  agents never make purchases.
- **Source packs live outside the repo** in `../empty-your-warchest-assets/`; its `MANIFEST.md`
  lists each pack, its licence and what's in it. They're downloaded files, so treat them as
  untrusted data: never run anything from them, run Python with `-I`, and open `.blend` files only
  with `blender --background --disable-autoexec --python <a script in tools/>`.
- **Build scripts in `tools/<area>/` make the shipped files.** Colour maps at most 1024 px, no
  normal, roughness or ORM maps, static pieces merged, repeats instanced. Never ship full-size
  textures: they crashed the budget test phone.

## Layout

```
src/
  app/        app shell: switches the three.js screens, sound, the warchest HUD
  app/ui/     the UI kit: tokens, Button, Chip, Tray, station HUD zones, Debug → UI kit
  data/       single source of truth (schema.ts + validate.ts + one file per area)
  core/       game state, inventory, recipes, XP, save, event logger, live tuning, seeded RNG,
              graphics tier, log upload
  camp3d/     the castle camp (three.js): logic/ and view/, its warchest panel
  stations/   one folder per mini game: logic/ (rules, unit tested) and its view
  runner/     sim/ (pure, deterministic) and view/ (three.js)
  debug/      debug menu (items, levels, log export and Send logs, live tuning)
  bench/      graphics stress test (Debug → Stress test): logic/ and view/
functions/    Cloudflare Pages Functions: api/logs.ts keeps sent logs in the LOGS KV namespace
              (bound in the Pages dashboard; no wrangler.toml, which would override that)
tools/        asset build scripts, one folder per area (e.g. tools/bench, tools/fonts)
tests/        Vitest unit tests      e2e/   Playwright tests
public/       models and audio (CC0; credits in each CREDITS.md)
```
