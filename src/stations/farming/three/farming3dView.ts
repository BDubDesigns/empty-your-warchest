import * as THREE from 'three';
import { clockText } from '../../../app/clockText';
import { gpuOf } from '../../../app/deviceHints';
import { groundMesh } from '../../../app/ground';
import type { Haptics } from '../../../app/haptics';
import { itemText } from '../../../app/itemText';
import { loadModel } from '../../../app/models';
import { capturePointer } from '../../../app/pointer';
import type { ScreenView } from '../../../app/screen';
import {
  fillCardStars,
  Flashes,
  hudLayout,
  scrollTray,
  uiButton,
  uiCard,
  uiChip,
  uiPill,
  type ButtonOptions,
  type FlashTone,
  HintFold,
} from '../../../app/ui';
import { Sfx, type SoundLoop } from '../../../app/sfx';
import { SkillBar } from '../../../app/skillBar';
import { releaseContext, restoreContext } from '../../../app/trouble';
import { WarchestHud, type ScreenPoint } from '../../../app/warchestHud';
import type { LevelReveal } from '../../../app/levelReveal';
import { textureBytes } from '../../../bench/logic/stats';
import {
  canRewater,
  cropById,
  cropsOpen,
  farmStation,
  growMinutes,
  growth,
  growSpeed,
  isRipe,
  ripeAt,
  stageOf,
  type Clock,
  type EventLogger,
  type Game,
  type GraphicsSettings,
  type GraphicsTier,
  type Harvest,
  type LiveTuning,
  type Planting,
  type WorkClock,
  type StationHints,
} from '../../../core';
import type { Crop, Farming, FarmingFeel } from '../../../data';
import { TreeLine } from '../../archery/three/scenery';
import type { PlotPoint } from '../logic/cover';
import type { DigTool } from '../logic/dig';
import { plotAt, plotLayout, plotsCrossed, type PlotSpot } from '../logic/layout';
import {
  PlotRound,
  RewaterRound,
  type PlotRoundResult,
  type RewaterResult,
  type RoundEvent,
} from '../logic/round';
import type { SweepEvent } from '../logic/sweep';
import { WateringCan } from './can';
import { Clods, Seeds } from './clods';
import { FarmMenu, PinPicker } from './farmMenu';
import { COLORS, Field, type PlotLook } from './field';
import { FLAT, type SoilShape } from './soil';
import { DigTools } from './tools';
import './farming.css';

export interface Farming3DDeps {
  game: Game;
  logger: EventLogger;
  /** The time now, and the workers' clock: crops grow on its minutes, live. */
  clock: Clock;
  work: WorkClock;
  feel: LiveTuning<FarmingFeel>;
  /** The graphics tier: how sharp, shadows, soil detail, trees and clods. Calm frames feed it. */
  graphics: GraphicsSettings;
  haptics: Haptics;
  /** Hints that fade: the hint shows for the first rounds here, then waits behind a ?. */
  hints: StationHints;
  /** The level-up reveal, shown from the round's end card. */
  levelReveal: LevelReveal;
  /** Leaves the station (the end card's Back to camp). */
  onLeave: () => void;
}

const DEG = Math.PI / 180;
const TREES = [
  'models/kenney/tree_default.glb',
  'models/kenney/tree_oak.glb',
  'models/kenney/tree_fat.glb',
];
const SOIL_MAP = 'textures/ground/farm_soil.jpg';
const SOUNDS: Record<string, string> = {
  seed: 'audio/splitting/press-click.mp3',
  pour: 'audio/firemaking/steam-2.mp3',
  band: 'audio/woodcutting/chop-perfect.mp3',
  thud: 'audio/woodcutting/land-1.mp3',
  splat: 'audio/woodcutting/land-2.mp3',
  harvest: 'audio/warchest/log-in-1.mp3',
  star: 'audio/woodcutting/star.mp3',
};
/** The can's rose is this high over the soil while watering (m). */
const CAN_HEIGHT = 0.55;
/** A plant's pop as it goes in or comes out lasts this long (seconds). */
const POP_SECONDS = 0.3;
/** The card waits this long after a round ends, so its last moment is seen. */
const CARD_DELAY = 0.6;
/** The mound rises over this long once covered (seconds). */
const MOUND_SECONDS = 0.35;
/** A finger that moves less than this (CSS px) between down and up is a tap. */
const TAP_PX = 14;
/** Puddle warnings and pushes' sounds come at most this often (seconds). */
const NAG_SECONDS = 1.2;
const PUSH_SOUND_SECONDS = 0.12;
const TOOLS: readonly { tool: DigTool; label: string }[] = [
  { tool: 'shovel', label: '🪏 Shovel' },
  { tool: 'spade', label: '🥄 Spade' },
  { tool: 'boot', label: '🥾 Boot' },
];

type Mode = 'farm' | 'round' | 'rewater' | 'card';

/**
 * The farm in 3D (Farming 2.0): raised beds of real-looking soil seen from above, a signpost at
 * each. Tap an empty plot for a round at it (the camera comes down to it): hold to dig its hole to
 * the ring (shovel, hand spade, or the boot to kick dirt back), tap to drop the seeds in, swipe the
 * dug dirt back over them, and sweep the can over the mound. Or Skip to plant it at once. Crops
 * grow on the workers' clock (playing, and away up to the cap), shown live; swipe across ripe ones
 * to harvest. The rules (core/farm.ts, PlotRound) decide everything; this draws them and feeds
 * them the player's moves.
 */
/** A flash's tone, in the kit's colours: good green, bad red, and the rest plain. */
const FLASH_TONES: Record<'good' | 'bad' | 'meh', FlashTone> = {
  good: 'good',
  bad: 'bad',
  meh: 'plain',
};

export class Farming3DView implements ScreenView {
  readonly #element: HTMLElement;
  readonly #deps: Farming3DDeps;
  readonly #rules: Farming;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(40, 1, 0.05, 120);
  readonly #timer = new THREE.Timer();
  /** Frozen behind the leave card: the loop skips the round and the drawing. */
  #held = false;
  readonly #sfx = new Sfx();
  readonly #pourSound: SoundLoop;
  readonly #hud: WarchestHud;
  readonly #skillBar: SkillBar;
  readonly #skill: string;
  readonly #ui: ReturnType<Farming3DView['buildUi']>;
  readonly #menu: FarmMenu;
  readonly #pins: PinPicker;
  readonly #soilMap: THREE.Texture;
  #field: Field;
  #fence: THREE.Group;
  readonly #can: WateringCan;
  readonly #tools: DigTools;
  readonly #clods: Clods;
  readonly #seeds: Seeds;
  readonly #rings: ReturnType<typeof rings>;
  readonly #sun: THREE.DirectionalLight;
  readonly #ground: THREE.Mesh;
  readonly #groundLooks: { high: THREE.Material; low: THREE.Material };
  readonly #trees: TreeLine;
  /** The open plots' spots: the field is built for them (again, when more open). */
  #spots: PlotSpot[];
  readonly #raycaster = new THREE.Raycaster();
  #tier: GraphicsTier;
  #look: Farming['looks']['tiers']['high'];
  #mode: Mode = 'farm';
  /** The seed picked to plant. */
  #crop: string | undefined;
  #round: PlotRound | undefined;
  #rewater: RewaterRound | undefined;
  /** The plot the camera is on (a round's or a re-watering's). */
  #active: number | undefined;
  /** How far the camera is down to the active plot (0 the field, 1 the plot), eased. */
  #zoom = 0;
  /** The finger: where it went down and is now (CSS px), and on the field (for swipes). */
  #pointer:
    | {
        id: number;
        downX: number;
        downY: number;
        x: number;
        y: number;
        last: THREE.Vector3 | undefined;
        harvested: boolean;
      }
    | undefined;
  /** Where the can's stream lands, on the field. */
  #aim: THREE.Vector3 | undefined;
  /** The digging tool's angle round the hole (follows the finger). */
  #toolAngle = Math.PI * 0.3;
  /** When the current scoop or kick started (round seconds), for the tool's swing. */
  #scoopAt: number | undefined;
  /** When the mound appeared (clock seconds), to rise. */
  #moundAt = 0;
  /** When each plot last had something go in or come out (a little pop), by plot. */
  readonly #pops = new Map<number, { at: number; crop: Crop | undefined }>();
  #clock = 0;
  #shake = 0;
  #endedAt: number | undefined;
  #nagAt = -10;
  #pushSoundAt = -10;
  #statsAt = 0;
  #ripeAt = 0;
  #perf = { frames: 0, seconds: 0, worst: 0, calls: 0, triangles: 0 };
  #shown = '';

  private constructor(
    element: HTMLElement,
    deps: Farming3DDeps,
    hud: WarchestHud,
    trees: THREE.Object3D[],
  ) {
    this.#element = element;
    this.#deps = deps;
    this.#hud = hud;
    this.#rules = deps.game.data.farming;
    this.#skill = farmStation(deps.game.data).skill;
    this.#skillBar = new SkillBar(element, { game: deps.game, skill: this.#skill });
    this.#renderer = new THREE.WebGLRenderer({ antialias: true });
    deps.graphics.noteGpu(gpuOf(this.#renderer.getContext()).gpu);
    this.#tier = deps.graphics.tier;
    this.#look = this.#rules.looks.tiers[this.#tier];
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.#look.pixelRatio));
    this.#renderer.shadowMap.type = THREE.PCFShadowMap;
    this.#renderer.domElement.className = 'fa-canvas';
    element.dataset.graphics = this.#tier;
    element.append(this.#renderer.domElement);
    this.#ui = this.buildUi();
    const tap = () => {
      this.#sfx.unlock();
      this.#sfx.play('seed', 0.25, 600);
    };
    this.#menu = new FarmMenu(
      this.#ui.root,
      {
        game: deps.game,
        now: () => this.#now(),
        pick: (plot) => {
          this.#pins.show(plot);
        },
        tap,
      },
      () => {
        this.#menu.show(false);
      },
    );
    this.#pins = new PinPicker(this.#ui.root, deps.game, tap);
    this.#sfx.load(SOUNDS);
    this.#pourSound = this.#sfx.loop('pour');

    const looks = this.#rules.looks;
    this.#scene.background = new THREE.Color(COLORS.sky);
    this.#scene.fog = new THREE.Fog(
      COLORS.sky,
      looks.treeDistance.min,
      looks.treeDistance.max * 1.6,
    );
    this.#scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 1.5));
    this.#sun = new THREE.DirectionalLight(0xfff1dc, 2.1);
    this.#sun.position.set(-4, 9, 5);
    this.#sun.shadow.mapSize.set(1024, 1024);
    const shadow = this.#sun.shadow.camera;
    shadow.left = shadow.bottom = -7;
    shadow.right = shadow.top = 7;
    shadow.near = 1;
    shadow.far = 30;
    this.#scene.add(this.#sun);

    // The ground: grass round the beds (plain on the low tier, its texture is a big one).
    this.#ground = groundMesh('meadowGrass', 50, 50);
    this.#groundLooks = {
      high: this.#ground.material as THREE.Material,
      low: new THREE.MeshLambertMaterial({ color: COLORS.ground }),
    };
    this.#scene.add(this.#ground);
    const { high, low } = looks.tiers;
    this.#trees = new TreeLine(trees, Math.max(high.trees, low.trees), looks.seed, {
      near: looks.treeDistance.min,
      far: looks.treeDistance.max,
      height: looks.treeHeight,
    });
    this.#scene.add(this.#trees.group);
    // The soil photo, shared by every plot (CC0, public/textures/CREDITS.md).
    this.#soilMap = new THREE.TextureLoader().load(SOIL_MAP);
    this.#soilMap.wrapS = this.#soilMap.wrapT = THREE.RepeatWrapping;
    this.#soilMap.colorSpace = THREE.SRGBColorSpace;
    this.#soilMap.anisotropy = 4;
    const built = this.#build(deps.game.plots);
    this.#spots = built.spots;
    this.#field = built.field;
    this.#fence = built.fence;
    this.#can = new WateringCan(Math.max(high.drops, low.drops));
    this.#can.group.visible = false;
    this.#tools = new DigTools();
    this.#tools.group.visible = false;
    this.#clods = new Clods(Math.max(high.clods, low.clods), looks.soil.wet, looks.soil.dug);
    this.#seeds = new Seeds('#d8c48a');
    this.#rings = rings();
    this.#scene.add(
      this.#can.group,
      this.#can.drops,
      this.#tools.group,
      this.#clods.mesh,
      this.#seeds.mesh,
      this.#rings.band,
      this.#rings.low,
      this.#rings.high,
      this.#rings.edge,
    );

    this.#applyTier(this.#tier, true);
    deps.graphics.onTier(({ tier }) => {
      this.#applyTier(tier);
    });
    this.#listen();
    new ResizeObserver(() => {
      this.#resize();
    }).observe(element);
  }

  /** The field and its fence for `count` open plots (replacing any there were). */
  #build(count: number): { spots: PlotSpot[]; field: Field; fence: THREE.Group } {
    const looks = this.#rules.looks;
    const layout = plotLayout(looks, count);
    const old = this.#field as Field | undefined;
    if (old) {
      this.#scene.remove(old.group);
      old.dispose();
    }
    const oldFence = this.#fence as THREE.Group | undefined;
    if (oldFence) this.#scene.remove(oldFence);
    const field = new Field(this.#rules, layout.spots, this.#look.soilSegments, this.#soilMap);
    const around = fence(layout, looks.margin * 0.7);
    this.#scene.add(field.group, around);
    return { spots: layout.spots, field, fence: around };
  }

  /** More plots opened (a level up): the field grows to show them. */
  #fitField(): void {
    const count = this.#deps.game.plots;
    if (count === this.#spots.length) return;
    const built = this.#build(count);
    this.#spots = built.spots;
    this.#field = built.field;
    this.#fence = built.fence;
    this.#applyTier(this.#tier, true);
  }

  static async create(element: HTMLElement, deps: Farming3DDeps): Promise<Farming3DView> {
    const [hud, trees] = await Promise.all([
      WarchestHud.create(element, {
        game: deps.game,
        item: deps.game.data.farming.crops[0]?.item ?? 'woad',
        haptics: deps.haptics,
        logger: deps.logger,
      }),
      Promise.all(TREES.map((url) => loadModel(url))),
    ]);
    return new Farming3DView(element, deps, hud, trees);
  }

  /** Loads the models ahead of time (e.g. at the camp), so `create` doesn't wait for them. */
  static async preload(): Promise<void> {
    await Promise.all([WarchestHud.preload(), ...TREES.map((url) => loadModel(url))]);
  }

  // ScreenView

  start(): void {
    this.#held = false;
    restoreContext(this.#renderer);
    this.#hud.wake();
    this.#resize();
    this.#mode = 'farm';
    this.#zoom = 0;
    this.#active = undefined;
    this.#ui.card.hidden = true;
    this.#perf = { frames: 0, seconds: 0, worst: 0, calls: 0, triangles: 0 };
    const { game, logger } = this.#deps;
    this.#fitField();
    // A crop's starter pack, the first time it's open here.
    const given = game.starterSeeds();
    if (given.length > 0) {
      const list = given.map((stack) => itemText(game.data, stack.item, stack.count)).join(', ');
      this.#flash(`Starter seeds: ${list}`, 'good');
    }
    const now = this.#now();
    game.noteRipe(now);
    logger.log('farming.visit', {
      level: game.level(this.#skill),
      plots: game.plots,
      at: round2(now),
      tended: game.crew(farmStation(game.data).id),
      seeds: Object.fromEntries(
        this.#rules.crops.map((crop) => [crop.seed, game.inventory.count(crop.seed)]),
      ),
      planted: game.farm.plots.flatMap((plot, index) =>
        plot.planting
          ? [
              {
                plot: index,
                crop: plot.planting.crop,
                seeds: plot.planting.seeds,
                stars: plot.planting.stars,
                by: plot.planting.by,
                grown: round2(growth(this.#rules, plot.planting, now)),
              },
            ]
          : [],
      ),
      feel: this.#deps.feel.values,
    });
    this.#pickCrop();
    this.#timer.reset();
    this.#renderer.setAnimationLoop((time) => {
      this.#loop(time);
    });
  }

  /** The leave card is over this view: freeze it (the loop stops), or carry on. */
  pause(paused: boolean): void {
    if (this.#held === paused) return;
    this.#held = paused;
    if (paused) {
      this.#pourSound.setVolume(0);
      // A finger held down to dig or pour lets go: nothing digs or soaks while the card's up.
      this.#pointer = undefined;
      this.#round?.hold(false);
      this.#aim = undefined;
    }
    // The first frame back shouldn't count the time spent paused.
    if (!paused) this.#timer.reset();
  }

  stop(): void {
    this.#renderer.setAnimationLoop(null);
    this.#round?.exit();
    this.#rewater?.exit();
    this.#round = undefined;
    this.#rewater = undefined;
    this.#active = undefined;
    this.#pointer = undefined;
    this.#menu.show(false);
    this.#pins.hide();
    this.#pourSound.setVolume(0);
    this.#can.stopStream();
    this.#clods.clear();
    this.#seeds.clear();
    this.#hud.sleep();
    this.#hud.settle();
    this.#skillBar.settle();
    if (this.#perf.frames > 0) this.#logPerf('leave');
    delete document.body.dataset.farming;
    releaseContext(this.#renderer, this.#deps.logger, 'farming3d');
  }

  leaveCost(): string | undefined {
    const round = this.#round;
    if (this.#mode === 'round' && round) {
      if (round.phase === 'dig' || (round.phase === 'sow' && round.sown === 0)) {
        return 'Your dig so far is lost.';
      }
      return 'The plot is planted as it stands, without the watering star.';
    }
    if (this.#mode === 'rewater') return "The re-watering only counts once it's done.";
    return undefined;
  }

  /** The farm's clock now (minutes): what's banked, plus what the work clock owes, live. */
  #now(): number {
    const { work, clock } = this.#deps;
    return work.farmAt(clock.now());
  }

  // Planting and harvesting

  /** Keeps the picked seed one there is, else the first open crop with seeds. */
  #pickCrop(): void {
    const { game } = this.#deps;
    const open = cropsOpen(this.#rules, game.level(this.#skill));
    const has = (crop: Crop) => game.inventory.count(crop.seed) > 0;
    const picked = open.find((crop) => crop.id === this.#crop);
    if (picked && has(picked)) return;
    this.#crop = open.find(has)?.id ?? picked?.id;
  }

  /** The crop a plot gets: its pinned crop if there are seeds for it, else the picked seed. */
  #cropFor(plot: number): Crop | undefined {
    const { game } = this.#deps;
    const pin = game.farm.plots[plot]?.pin;
    if (pin !== undefined && game.seedsFor(pin) > 0) return cropById(this.#rules, pin);
    return this.#crop === undefined ? undefined : cropById(this.#rules, this.#crop);
  }

  /** Says there are no seeds for a plot (and where they come from). */
  #noSeeds(crop: Crop | undefined): void {
    const { game } = this.#deps;
    if (!crop) {
      this.#flash('No seeds: birds drop them at the Hunting stand', 'bad');
      return;
    }
    this.#flash(`Out of ${itemText(game.data, crop.seed, 2).replace(/^2 /, '')}`, 'bad');
    this.#pickCrop();
  }

  /** A swipe reached a plot: harvest it if it's ripe. */
  #touchPlot(plot: number): void {
    const { game, haptics } = this.#deps;
    if (plot >= game.plots) return;
    const now = this.#now();
    const planting = game.farm.plots[plot]?.planting;
    if (!planting || !isRipe(this.#rules, planting, now)) return;
    const crop = cropById(this.#rules, planting.crop);
    const harvest = game.harvest(plot, now);
    if (!harvest) return;
    if (this.#pointer) this.#pointer.harvested = true;
    this.#pops.set(plot, { at: this.#clock, crop });
    haptics.pulse(this.#deps.feel.values.buzzHarvestMs);
    this.#pourHarvest(harvest);
  }

  /** Pours a harvest into the chest from its plot, its XP ticking in as the pieces land. */
  #pourHarvest(harvest: Harvest): void {
    const deposit = harvest.xp > 0 ? this.#skillBar.hold(harvest.xp) : undefined;
    const held = this.#hud.hold(
      harvest.count,
      deposit
        ? (share: number) => {
            deposit.arrive(share);
          }
        : undefined,
      harvest.item,
    );
    const at = this.#plotOnScreen(harvest.plot);
    held.pour(
      Array.from({ length: Math.min(harvest.count, 5) }, (_, index) => ({
        x: at.x + (index - 2) * 12,
        y: at.y - index * 4,
      })),
    );
    this.#sfx.play('harvest', 0.5, harvest.plot * 80);
  }

  /** Skip: plants a plot at once at 1 star with the most seeds. */
  #skip(plot: number): void {
    const { game, haptics } = this.#deps;
    const crop = this.#cropFor(plot);
    if (!crop || game.seedsFor(crop.id) < 1) {
      this.#noSeeds(crop);
      return;
    }
    const planting = game.skip(plot, crop.id, this.#now());
    if (!planting) return;
    this.#pops.set(plot, { at: this.#clock, crop: undefined });
    haptics.pulse(this.#deps.feel.values.buzzSeedMs);
    this.#sfx.play('seed', 0.4, 300 + plot * 60);
    this.#flash(`${crop.icon} Planted ${String(planting.seeds)} · ★`, 'meh');
    this.#pickCrop();
  }

  // A round at a plot

  #startRound(plot: number): void {
    const { game, logger } = this.#deps;
    const crop = this.#cropFor(plot);
    const seeds = crop ? game.seedsFor(crop.id) : 0;
    if (!crop || seeds < 1) {
      this.#noSeeds(crop);
      return;
    }
    // Seeded by the plot and the farm's clock, so a replay digs to the same ring.
    const seed = `plot:${String(plot)}@${this.#now().toFixed(3)}`;
    this.#round = new PlotRound(this.#rules, this.#deps.feel.values, { plot, crop, seeds }, seed, {
      logger,
      level: game.level(this.#skill),
      record: (result) => {
        this.#record(result);
      },
      onEvent: (event) => {
        this.#onRound(event);
      },
    });
    this.#ui.hintFold.newRound();
    this.#beginFocus(plot, 'round');
    this.#tools.use('shovel');
  }

  /** A round's result: the plot is planted with its stars. */
  #record(result: PlotRoundResult): void {
    const { game } = this.#deps;
    const planting = game.plant(result.plot, result.crop, this.#now(), {
      stars: result.stars,
      by: 'player',
      seeds: result.seeds,
    });
    if (planting && !game.hasDone('tutorial.farming')) game.markDone('tutorial.farming');
    this.#pickCrop();
  }

  #startRewater(plot: number): void {
    const { game, logger } = this.#deps;
    const planting = game.farm.plots[plot]?.planting;
    if (!planting || !canRewater(this.#rules, planting, this.#now())) return;
    this.#rewater = new RewaterRound(
      this.#rules,
      this.#deps.feel.values,
      { plot, crop: planting.crop, radius: this.#plantedMound() },
      {
        logger,
        level: game.level(this.#skill),
        record: (result) => {
          game.rewater(result.plot, this.#now(), {
            share: round2(result.water.share),
            good: result.water.good,
          });
        },
        onEvent: (event) => {
          if (event.type === 'end') this.#onRewaterEnd(event);
          else this.#onSweep(event);
        },
      },
    );
    this.#beginFocus(plot, 'rewater');
  }

  /** The camera goes down to a plot for a round or a re-watering. */
  #beginFocus(plot: number, mode: 'round' | 'rewater'): void {
    this.#mode = mode;
    this.#active = plot;
    this.#endedAt = undefined;
    this.#aim = undefined;
    this.#scoopAt = undefined;
    this.#clods.clear();
    this.#seeds.clear();
    this.#menu.show(false);
    this.#pins.hide();
    this.#perf = { frames: 0, seconds: 0, worst: 0, calls: 0, triangles: 0 };
    this.#shown = '';
  }

  /** The mound a planted plot shows (m): the middle of the hole sizes, heaped by the data. */
  #plantedMound(): number {
    const { dig, water } = this.#rules;
    return ((dig.target.min + dig.target.max) / 2) * water.moundScale;
  }

  #onRound(event: RoundEvent): void {
    const feel = this.#deps.feel.values;
    const { haptics } = this.#deps;
    const round = this.#round;
    if (!round) return;
    switch (event.type) {
      case 'scoop': {
        this.#scoopAt = round.now;
        haptics.pulse(feel.buzzScoopMs);
        this.#sfx.whoosh(event.tool === 'shovel' ? 0.32 : 0.2, 0.16, 1100, 260);
        this.#sfx.play('thud', event.tool === 'shovel' ? 0.12 : 0.07, -1100);
        this.#throwScoop(event.tool === 'shovel' ? 7 : 4);
        return;
      }
      case 'kick': {
        this.#scoopAt = round.now;
        haptics.pulse(feel.buzzKickMs);
        this.#sfx.whoosh(0.35, 0.2, 700, 180);
        this.#sfx.play('thud', 0.18, -700);
        this.#throwKick();
        return;
      }
      case 'state': {
        if (event.state === 'band') {
          haptics.pulse(feel.buzzBandMs);
          this.#sfx.play('band', 0.35, 300);
          this.#flash('✓ Just right', 'good');
        } else if (event.state === 'over') {
          haptics.pulse(feel.buzzKickMs * 2);
          this.#sfx.play('splat', 0.4, -400);
          this.#shake = Math.max(this.#shake, 0.02 * feel.shakeStrength);
          this.#flash('Too deep: kick some back with the boot', 'bad');
        }
        return;
      }
      case 'floor':
        return;
      case 'phase': {
        this.#shown = '';
        if (event.phase === 'water') {
          this.#moundAt = this.#clock;
          this.#seeds.clear();
          this.#sfx.play('thud', 0.25, -500);
        }
        if (event.phase === 'sow') this.#tools.group.visible = false;
        if (event.phase === 'cover' || event.phase === 'water') this.#tools.group.visible = false;
        return;
      }
      case 'seed': {
        haptics.pulse(feel.buzzSeedMs);
        this.#sfx.play('seed', 0.35, 500 + event.index * 120);
        this.#dropSeed(event.index);
        return;
      }
      case 'push': {
        haptics.pulse(feel.buzzPushMs);
        if (this.#clock - this.#pushSoundAt > PUSH_SOUND_SECONDS) {
          this.#pushSoundAt = this.#clock;
          this.#sfx.whoosh(0.18, 0.12, 700, 280);
        }
        this.#throwPush(event.heap);
        return;
      }
      case 'end': {
        this.#endedAt = this.#clock;
        this.#pourSound.setVolume(0);
        this.#logPerf('round');
        return;
      }
      default:
        this.#onSweep(event);
    }
  }

  #onSweep(event: SweepEvent): void {
    const feel = this.#deps.feel.values;
    if (event.type === 'puddle') {
      if (this.#clock - this.#nagAt < NAG_SECONDS) return;
      this.#nagAt = this.#clock;
      this.#deps.haptics.pulse(feel.buzzPuddleMs);
      this.#sfx.play('splat', 0.25, -200);
      this.#flash('A puddle: keep the can moving', 'bad');
      return;
    }
    if (event.type === 'ready') this.#shown = '';
  }

  #onRewaterEnd(result: RewaterResult): void {
    this.#endedAt = this.#clock;
    this.#pourSound.setVolume(0);
    if (result.reason === 'done') this.#logPerf('rewater');
  }

  // Effects

  /** The active plot's middle, on the field. */
  #activeSpot(): PlotSpot | undefined {
    return this.#active === undefined ? undefined : this.#spots[this.#active];
  }

  /** A point on the active plot (from its middle, m) on the field, at the soil's height. */
  #onPlot(x: number, z: number, lift = 0): THREE.Vector3 {
    const spot = this.#activeSpot();
    const soil = this.#active === undefined ? undefined : this.#field.soil(this.#active);
    const y = (soil?.heightAt(x, z) ?? this.#rules.looks.bedHeight) + lift;
    return new THREE.Vector3((spot?.x ?? 0) + x, y, (spot?.z ?? 0) + z);
  }

  #throwScoop(count: number): void {
    const round = this.#round;
    if (!round) return;
    const hole = round.dig.size;
    const out = { x: Math.cos(this.#toolAngle), z: Math.sin(this.#toolAngle) };
    const from = this.#onPlot(out.x * hole * 0.5, out.z * hole * 0.5, 0.02);
    const pile = hole + Math.max(hole * 0.45, 0.06) * 0.9;
    const to = this.#onPlot(out.x * pile, out.z * pile, 0.02);
    this.#clods.throw(from, to, count, hole * 0.35, 0.18, to.y);
  }

  #throwKick(): void {
    const round = this.#round;
    if (!round) return;
    const hole = round.dig.size;
    const out = { x: Math.cos(this.#toolAngle), z: Math.sin(this.#toolAngle) };
    const from = this.#onPlot(out.x * (hole + 0.08), out.z * (hole + 0.08), 0.04);
    const to = this.#onPlot(0, 0, 0);
    this.#clods.throw(from, to, 7, hole * 0.5, 0.08, to.y);
  }

  #throwPush(heap: number): void {
    const round = this.#round;
    const cover = round?.cover;
    if (!round || !cover) return;
    const angle = cover.angleOf(heap);
    const hole = cover.hole;
    const from = this.#onPlot(Math.cos(angle) * hole * 1.3, Math.sin(angle) * hole * 1.3, 0.03);
    const to = this.#onPlot(Math.cos(angle) * hole * 0.3, Math.sin(angle) * hole * 0.3, 0);
    this.#clods.throw(from, to, 2, hole * 0.2, 0.03, to.y);
  }

  #dropSeed(index: number): void {
    const round = this.#round;
    if (!round) return;
    const hole = round.dig.size;
    const turn = (index / Math.max(round.seeds, 1)) * Math.PI * 2 + 0.6;
    const spread = index === 0 && round.seeds === 1 ? 0 : hole * 0.4;
    const x = Math.cos(turn) * spread;
    const z = Math.sin(turn) * spread;
    const floor = this.#onPlot(x, z).y + 0.012;
    this.#seeds.drop(this.#onPlot(x, z, 0.45), floor, turn);
  }

  // The loop

  #loop(time: number): void {
    if (this.#held) return;
    this.#timer.update(time);
    const dt = Math.min(this.#timer.getDelta(), 0.1);
    this.#clock += dt;
    const feel = this.#deps.feel.values;
    const focused = this.#mode === 'round' || this.#mode === 'rewater';
    this.#zoom += ((focused ? 1 : 0) - this.#zoom) * (1 - Math.exp(-dt * 5));
    this.#tickRound(dt);
    this.#clods.update(dt);
    this.#seeds.update(dt);
    // Growth end is logged as it's seen (once a second is plenty).
    if (this.#clock - this.#ripeAt > 1) {
      this.#ripeAt = this.#clock;
      this.#deps.game.noteRipe(this.#now());
      if (this.#mode === 'farm') this.#fitField();
      this.#menu.refresh();
    }
    // The farm's XP comes in at harvest, not at a round's end: once a swipe's harvest has all
    // landed, levels it gained that unlock something get their reveal.
    if (this.#mode === 'farm' && !this.#pointer && this.#hud.settled) {
      this.#deps.levelReveal.afterRound(this.#skill);
    }
    this.#field.update(this.#plotLooks(), this.#clock);
    this.#drawRings();
    this.#drawCamera(dt, feel);
    this.#updateUi();
    this.#renderer.render(this.#scene, this.#camera);
    if (focused) this.#deps.graphics.sample(dt * 1000);
    const perf = this.#perf;
    perf.frames++;
    perf.seconds += dt;
    perf.worst = Math.max(perf.worst, dt);
    perf.calls = Math.max(perf.calls, this.#renderer.info.render.calls);
    perf.triangles = Math.max(perf.triangles, this.#renderer.info.render.triangles);
    if (this.#clock - this.#statsAt > 1) {
      this.#statsAt = this.#clock;
      this.#element.dataset.calls = String(this.#renderer.info.render.calls);
      this.#element.dataset.triangles = String(this.#renderer.info.render.triangles);
      this.#measureTextures();
    }
  }

  /** Runs a round or re-watering on: its rules, the tool or can, and the card when it's done. */
  #tickRound(dt: number): void {
    const round = this.#round;
    const rewater = this.#rewater;
    const sweep = this.#mode === 'round' ? round?.sweep : rewater?.sweep;
    if (this.#mode === 'round' && round) {
      if (round.phase === 'water') round.aim(this.#spout(), Boolean(this.#pointer));
      round.tick(dt);
      this.#drawTool(round, dt);
      if (round.phase === 'done' && this.#endedAt !== undefined && round.result) {
        if (this.#clock - this.#endedAt >= CARD_DELAY) this.#showCard(round.result);
      }
    } else if (this.#mode === 'rewater' && rewater) {
      rewater.aim(this.#spout(), Boolean(this.#pointer));
      rewater.tick(dt);
      if (rewater.result && this.#endedAt !== undefined) {
        if (this.#clock - this.#endedAt >= CARD_DELAY) this.#showRewaterCard(rewater.result);
      }
    } else {
      this.#tools.group.visible = false;
    }
    const watering = sweep !== undefined && !sweep.result;
    this.#can.group.visible = watering;
    if (watering && this.#aim) {
      const pouring = sweep.isPouring;
      this.#pourSound.setVolume(pouring ? 0.25 : 0);
      this.#can.place(this.#aim, CAN_HEIGHT, pouring, this.#look.drops, dt, this.#clock);
    } else if (watering) {
      this.#pourSound.setVolume(0);
      const rest = this.#onPlot(
        this.#rules.looks.plotSize * 0.32,
        this.#rules.looks.plotSize * 0.3,
      );
      this.#can.place(rest, 0.35, false, 0, dt, this.#clock);
    } else {
      this.#can.stopStream();
    }
  }

  /** Where the can's spout is over the active mound (m from its middle), or undefined. */
  #spout(): PlotPoint | undefined {
    const spot = this.#activeSpot();
    if (!this.#aim || !spot) return undefined;
    return { x: this.#aim.x - spot.x, z: this.#aim.z - spot.z };
  }

  #drawTool(round: PlotRound, dt: number): void {
    const digging = round.phase === 'dig';
    this.#tools.group.visible = digging;
    if (!digging) return;
    this.#tools.use(round.dig.tool);
    const hole = Math.max(round.dig.size, 0.06);
    const scoop = this.#scoopAt;
    const phase =
      round.dig.holding && scoop !== undefined
        ? Math.min((round.now - scoop) / Math.max(round.feel.scoopSeconds, 0.05), 1)
        : -1;
    this.#tools.pose(this.#onPlot(0, 0, 0), hole, this.#toolAngle, phase, dt);
    this.#tools.group.position.y = 0;
  }

  /** The ring the hole is dug to (its band, edged both sides) and the hole's edge, while digging. */
  #drawRings(): void {
    const round = this.#round;
    const on = this.#mode === 'round' && round?.phase === 'dig';
    const { band, low, high, edge } = this.#rings;
    const all = [band, low, high, edge];
    for (const ring of all) ring.visible = on;
    if (!on) return;
    const dig = round.dig;
    const centre = this.#onPlot(0, 0);
    centre.y = this.#rules.looks.bedHeight + 0.012;
    for (const ring of all) ring.position.copy(centre);
    // Built to the rules' radii once a round (the band is fixed; the edge is scaled as it grows).
    const key = `${dig.low.toFixed(4)}:${dig.high.toFixed(4)}`;
    if (band.userData.key !== key) {
      band.userData.key = key;
      const line = 0.007;
      const flat = (inner: number, outer: number) =>
        new THREE.RingGeometry(inner, outer, 72, 1).rotateX(-Math.PI / 2);
      for (const [mesh, geometry] of [
        [band, flat(dig.low, dig.high)],
        [low, flat(dig.low - line, dig.low + line)],
        [high, flat(dig.high - line, dig.high + line)],
      ] as const) {
        mesh.geometry.dispose();
        mesh.geometry = geometry;
      }
    }
    edge.scale.setScalar(Math.max(dig.size, 0.001));
    const state = dig.state;
    const color = state === 'band' ? 0x8affa0 : state === 'over' ? 0xff8a6a : 0x5fe070;
    for (const mesh of [band, low, high]) {
      (mesh.material as THREE.MeshBasicMaterial).color.set(color);
    }
    (band.material as THREE.MeshBasicMaterial).opacity = state === 'band' ? 0.3 : 0.14;
  }

  /** What each plot shows: its soil (the round's, live) and its crop's growth. */
  #plotLooks(): (PlotLook | undefined)[] {
    const { game } = this.#deps;
    const now = this.#now();
    return this.#spots.map((spot) => {
      if (spot.plot >= game.plots) return undefined;
      const planting = game.farm.plots[spot.plot]?.planting;
      const pop = this.#pops.get(spot.plot);
      const popping = pop && this.#clock - pop.at < POP_SECONDS;
      const share = popping ? (this.#clock - pop.at) / POP_SECONDS : 1;
      if (this.#active === spot.plot) {
        const live = this.#liveLook(planting, now, share);
        if (live) return live;
      }
      if (!planting) {
        // Just harvested: the crop shrinks away as it comes out.
        if (popping && pop.crop) {
          return {
            soil: this.#plantedSoil(0.2),
            live: false,
            key: 'harvested',
            crop: pop.crop,
            seeds: 1,
            growth: 1,
            stage: 'ripe',
            pop: 1 - share,
          };
        }
        return {
          soil: FLAT,
          live: false,
          key: 'flat',
          crop: undefined,
          seeds: 0,
          growth: 0,
          stage: 'seed',
          pop: 1,
        };
      }
      const grown = growth(this.#rules, planting, now);
      // Wet when planted, drying as it grows; a re-watering wets it again.
      const fresh = planting.rewatered ? Math.max(1 - (grown - 0.5) * 2, 0) : 1 - grown;
      const wet = Math.round(Math.min(0.15 + fresh * 0.75, 1) * 20) / 20;
      return {
        soil: this.#plantedSoil(wet),
        live: false,
        key: `planted:${String(wet)}`,
        crop: cropById(this.#rules, planting.crop),
        seeds: planting.seeds,
        growth: grown,
        stage: stageOf(this.#rules.looks.stages, grown),
        pop: share,
      };
    });
  }

  #plantedSoil(wet: number): SoilShape {
    return { ...FLAT, mound: this.#plantedMound(), rise: 1, wetAll: wet };
  }

  /** The active plot in a round or re-watering, drawn from the rules as they stand. */
  #liveLook(planting: Planting | undefined, now: number, pop: number): PlotLook | undefined {
    const rewater = this.#mode === 'rewater' || this.#mode === 'card' ? this.#rewater : undefined;
    if (rewater && planting) {
      const grown = growth(this.#rules, planting, now);
      const grid = rewater.sweep.grid;
      return {
        soil: {
          ...this.#plantedSoil(0),
          wet: (x, z) => grid.sample(x, z),
        },
        live: true,
        key: '',
        crop: cropById(this.#rules, planting.crop),
        seeds: planting.seeds,
        growth: grown,
        stage: stageOf(this.#rules.looks.stages, grown),
        pop,
      };
    }
    const round = this.#mode === 'round' || this.#mode === 'card' ? this.#round : undefined;
    if (!round) return undefined;
    const { dig, cover, sweep } = round;
    const sectors = this.#rules.cover.sectors;
    const base = { live: true, key: '', crop: undefined, seeds: 0, growth: 0, pop: 1 } as const;
    if (round.phase === 'dig' || round.phase === 'sow') {
      return {
        ...base,
        stage: 'seed',
        soil: {
          ...FLAT,
          hole: dig.size,
          open: 1,
          pile: dig.pile,
          heaps: Array.from({ length: sectors }, () => 1),
        },
      };
    }
    if (round.phase === 'cover' && cover) {
      const filled = Math.min(cover.filled / Math.max(this.#rules.cover.need, 0.01), 1);
      return {
        ...base,
        stage: 'seed',
        soil: { ...FLAT, hole: dig.size, open: 1 - filled, pile: dig.pile, heaps: cover.heaps },
      };
    }
    // Watering, and the card after: the mound, wet as the grid has it.
    const rise = Math.min((this.#clock - this.#moundAt) / MOUND_SECONDS, 1);
    const grid = sweep?.grid;
    return {
      ...base,
      stage: 'seed',
      soil: {
        ...FLAT,
        mound: round.moundRadius,
        rise: 0.4 + 0.6 * rise,
        wetAll: 0,
        ...(grid && { wet: (x: number, z: number) => grid.sample(x, z) }),
      },
    };
  }

  // Camera

  /**
   * Looks down at the open plots, from far enough back that the field and a margin round it fit
   * the screen's width, and its depth fits between the HUD and the buttons; in a round, down at the
   * one plot the same way. Eased between the two.
   */
  #drawCamera(dt: number, feel: FarmingFeel): void {
    const looks = this.#rules.looks;
    const layout = plotLayout(looks, Math.max(this.#deps.game.plots, 1));
    const aspect = Math.max(this.#camera.aspect, 0.1);
    const half = Math.tan((looks.fov * DEG) / 2);
    const fit = (width: number, depth: number, margin: number, pitch: number) => {
      const across = (width / 2 + margin) / (half * aspect);
      // The middle 60% of the screen's height is for the field (the HUD above, buttons below).
      const deep = ((depth / 2 + margin) * Math.sin(pitch)) / (half * 0.6);
      return Math.max(across, deep);
    };
    const fieldPitch = looks.pitch * DEG;
    const field = {
      pitch: fieldPitch,
      distance: fit(layout.width, layout.depth, looks.margin, fieldPitch),
      target: new THREE.Vector3(
        0,
        0,
        (layout.spots[0]?.z ?? 0) + (layout.depth - looks.plotSize) / 2,
      ),
    };
    field.target.z += field.distance * 0.02;
    const spot = this.#activeSpot();
    const plotPitch = looks.roundPitch * DEG;
    const plot = spot && {
      pitch: plotPitch,
      distance: fit(looks.roundView, looks.roundView, 0, plotPitch),
      target: new THREE.Vector3(spot.x, looks.bedHeight, spot.z + looks.roundView * 0.06),
    };
    const t = plot ? this.#zoom : 0;
    const pitch = field.pitch + ((plot?.pitch ?? field.pitch) - field.pitch) * t;
    const distance = field.distance + ((plot?.distance ?? field.distance) - field.distance) * t;
    const target = field.target.clone().lerp(plot?.target ?? field.target, t);
    this.#camera.fov = looks.fov;
    this.#camera.position
      .copy(target)
      .add(new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(distance));
    this.#camera.lookAt(target);
    this.#shake = Math.max(this.#shake - dt * 0.2, 0);
    if (this.#shake > 0) {
      this.#camera.position.x += (Math.random() - 0.5) * this.#shake * feel.shakeStrength;
      this.#camera.position.y += (Math.random() - 0.5) * this.#shake * feel.shakeStrength;
    }
    this.#camera.updateProjectionMatrix();
    this.#camera.updateMatrixWorld();
  }

  // Input

  #listen(): void {
    const canvas = this.#renderer.domElement;
    canvas.addEventListener('pointerdown', (event) => {
      this.#sfx.unlock();
      if (this.#held || this.#pointer || this.#mode === 'card') return;
      if (this.#menu.open || this.#pins.open) return;
      if (!capturePointer(canvas, event.pointerId)) return;
      this.#pointer = {
        id: event.pointerId,
        downX: event.clientX,
        downY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        last: undefined,
        harvested: false,
      };
      if (this.#mode === 'round' && this.#round?.phase === 'sow') this.#round.dropSeed();
      this.#moved(event);
      if (this.#mode === 'round' && this.#round?.phase === 'dig') this.#round.hold(true);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.#pointer?.id !== event.pointerId) return;
      this.#moved(event);
    });
    const release = (event: PointerEvent) => {
      const pointer = this.#pointer;
      if (pointer?.id !== event.pointerId) return;
      this.#pointer = undefined;
      this.#round?.hold(false);
      this.#aim = undefined;
      const moved = Math.hypot(event.clientX - pointer.downX, event.clientY - pointer.downY);
      if (this.#mode === 'farm' && !pointer.harvested && moved < TAP_PX) this.#tapField(event);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', (event) => {
      if (this.#pointer?.id !== event.pointerId) return;
      this.#pointer = undefined;
      this.#round?.hold(false);
      this.#aim = undefined;
    });
  }

  /** A tap on the field: an empty plot starts a round there. */
  #tapField(event: PointerEvent): void {
    const point = this.#screenToField(event.clientX, event.clientY);
    if (!point) return;
    const plot = plotAt(this.#openSpots(), this.#rules.looks.plotSize, point.x, point.z);
    if (plot === undefined) return;
    const { game } = this.#deps;
    if (game.farm.plots[plot]?.planting) return;
    this.#startRound(plot);
  }

  #screenToField(clientX: number, clientY: number, lift = 0): THREE.Vector3 | undefined {
    const box = this.#renderer.domElement.getBoundingClientRect();
    return this.#fieldPoint(clientX - box.left, clientY - box.top - lift);
  }

  #moved(event: PointerEvent): void {
    const pointer = this.#pointer;
    if (!pointer) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const watering =
      this.#mode === 'rewater' || (this.#mode === 'round' && this.#round?.phase === 'water');
    if (watering) {
      // The stream lands a little above the finger, so it can be seen.
      this.#aim = this.#screenToField(event.clientX, event.clientY, this.#deps.feel.values.liftPx);
      return;
    }
    const point = this.#screenToField(event.clientX, event.clientY);
    if (!point) return;
    const from = pointer.last ?? point;
    pointer.last = point;
    if (this.#mode === 'farm') {
      const size = this.#rules.looks.plotSize;
      for (const plot of plotsCrossed(this.#openSpots(), size, from, point)) this.#touchPlot(plot);
      return;
    }
    const round = this.#round;
    const spot = this.#activeSpot();
    if (this.#mode !== 'round' || !round || !spot) return;
    const at = { x: point.x - spot.x, z: point.z - spot.z };
    if (round.phase === 'dig') {
      // The tool works the rim nearest the finger.
      if (Math.hypot(at.x, at.z) > round.dig.size * 0.4 + 0.02) {
        this.#toolAngle = Math.atan2(at.z, at.x);
      }
      return;
    }
    if (round.phase === 'cover') {
      round.push({ x: from.x - spot.x, z: from.z - spot.z }, at);
    }
  }

  /** Where a screen point (CSS px in the canvas) lands on the soil's top. */
  #fieldPoint(x: number, y: number): THREE.Vector3 | undefined {
    const { clientWidth: width, clientHeight: height } = this.#element;
    if (width === 0 || height === 0) return undefined;
    const ndc = new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1);
    this.#raycaster.setFromCamera(ndc, this.#camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.#rules.looks.bedHeight);
    const hit = new THREE.Vector3();
    return this.#raycaster.ray.intersectPlane(plane, hit) ? hit : undefined;
  }

  #openSpots(): PlotSpot[] {
    return this.#spots.slice(0, this.#deps.game.plots);
  }

  // Layout

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#element;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height);
    this.#camera.aspect = width / height;
    this.#drawCamera(0, this.#deps.feel.values);
    this.#measureTextures();
  }

  /** Where a plot's middle is on the screen, in CSS pixels. */
  #plotOnScreen(plot: number, x = 0, z = 0): ScreenPoint {
    const spot = this.#spots[plot];
    const point = new THREE.Vector3(
      (spot?.x ?? 0) + x,
      this.#rules.looks.bedHeight,
      (spot?.z ?? 0) + z,
    );
    return this.#project(point);
  }

  #project(point: THREE.Vector3): ScreenPoint {
    const projected = point.clone().project(this.#camera);
    const { clientWidth: width, clientHeight: height } = this.#element;
    return { x: ((projected.x + 1) / 2) * width, y: ((1 - projected.y) / 2) * height };
  }

  // Graphics tiers

  /** Draws at `tier` from now on: only looks (how sharp, shadows, soil detail, trees, clods). */
  #applyTier(tier: GraphicsTier, first = false): void {
    if (tier === this.#tier && !first) return;
    this.#tier = tier;
    this.#look = this.#rules.looks.tiers[tier];
    this.#element.dataset.graphics = tier;
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.#look.pixelRatio));
    this.#renderer.shadowMap.enabled = this.#look.shadows;
    this.#sun.castShadow = this.#look.shadows;
    this.#field.setSegments(this.#look.soilSegments);
    this.#fence.traverse((child) => {
      child.castShadow = this.#look.shadows;
    });
    this.#field.setShadows(this.#look.shadows);
    this.#clods.setMost(this.#look.clods);
    this.#trees.show(this.#look.trees);
    this.#ground.material = this.#look.grass ? this.#groundLooks.high : this.#groundLooks.low;
    // Shadow maps are made when a material first compiles: compile again with or without them.
    this.#scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        for (const material of [child.material as THREE.Material | THREE.Material[]].flat()) {
          material.needsUpdate = true;
        }
      }
    });
    this.#resize();
    if (!first) this.#deps.logger.log('farming.graphics', { tier });
  }

  /** Texture memory the scene holds (MB), for the stress-test numbers. */
  #measureTextures(): void {
    const seen = new Set<unknown>();
    const add = (texture: unknown) => {
      if (texture instanceof THREE.Texture) seen.add(texture.image);
    };
    this.#scene.traverseVisible((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      for (const material of [child.material as THREE.Material | THREE.Material[]].flat()) {
        const maps = material as unknown as Record<string, unknown>;
        add(maps.map);
        add(maps.normalMap);
        add(maps.alphaMap);
      }
    });
    let bytes = 0;
    for (const image of seen) {
      const { width, height } = (image ?? {}) as { width?: number; height?: number };
      if (width && height) bytes += textureBytes(width, height);
    }
    this.#element.dataset.textureMb = (bytes / 1024 / 1024).toFixed(1);
  }

  #logPerf(when: 'round' | 'rewater' | 'leave'): void {
    const perf = this.#perf;
    this.#deps.logger.log('farming.perf', {
      when,
      tier: this.#tier,
      seconds: Math.round(perf.seconds),
      fps: Math.round(perf.frames / Math.max(perf.seconds, 0.001)),
      worstMs: Math.round(perf.worst * 1000),
      drawCalls: perf.calls,
      triangles: perf.triangles,
      textureMb: Number(this.#element.dataset.textureMb ?? 0),
    });
    this.#perf = { frames: 0, seconds: 0, worst: 0, calls: 0, triangles: 0 };
  }

  // Overlay

  buildUi() {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text;
      return element;
    };
    const unlock = () => {
      this.#sfx.unlock();
    };
    const button = (label: string, onTap: () => void, options: ButtonOptions = {}) =>
      uiButton(label, { ...options, onTap, onDown: unlock });
    const chip = (label: string, className: string, onTap: () => void) => {
      const element = uiChip({ className, onTap, onDown: unlock });
      element.textContent = label;
      return element;
    };
    const root = el('div', 'fa-ui');
    const status = uiPill('fa-status');
    const meter = el('div', 'fa-meter');
    const meterFill = el('div', 'fa-meter-fill');
    const meterMark = el('div', 'fa-meter-mark');
    meter.append(meterFill, meterMark);
    // Floating words over the scene (the kit's flash).
    const flash = new Flashes('fa-flash');
    const tags = el('div', 'fa-tags');
    // Fades behind a ? after the first rounds at a plot; digging too deep and no seeds always show.
    const hintFold = new HintFold({
      key: 'farming',
      hints: this.#deps.hints,
      className: 'fa-hint',
      boxClass: 'fa-hint-box',
    });
    const hint = hintFold.hint;
    // The bottom of the HUD in the kit's zones: the hint, Sow or Done, then the tools' or the
    // seeds' tray along the bottom.
    const hud = hudLayout('fa-hud');
    const toolRow = el('div', 'fa-tool-row');
    const goRow = hud.actions;
    goRow.classList.add('fa-go-row');
    const toolButtons = TOOLS.map(({ tool, label }) => {
      const pick = chip(label, 'fa-tool fa-dig-tool', () => {
        this.#round?.setTool(tool);
        this.#sfx.play('seed', 0.2, tool === 'boot' ? -300 : 200);
        this.#shown = '';
      });
      pick.dataset.tool = tool;
      return pick;
    });
    const plant = button(
      '🌱 Sow ▶',
      () => {
        if (this.#round?.finishDig()) this.#shown = '';
      },
      { wide: true, className: 'fa-go' },
    );
    const done = button(
      'Done ✓',
      () => {
        if (this.#mode === 'round') this.#round?.finishWater();
        else this.#rewater?.finish();
      },
      { wide: true, className: 'fa-go' },
    );
    // Tapped the wrong plot: back out before any seed goes in (nothing is spent).
    const cancel = button(
      '✕',
      () => {
        const round = this.#round;
        if (!round || round.sown > 0 || round.phase === 'done') return;
        round.exit();
        this.#round = undefined;
        this.#active = undefined;
        this.#mode = 'farm';
        this.#shown = '';
      },
      { variant: 'icon', className: 'fa-cancel', ariaLabel: 'Cancel this plot' },
    );
    toolRow.append(cancel, ...toolButtons);
    const toolTray = scrollTray(toolRow).tray;
    toolTray.classList.add('fa-tool-dock');
    goRow.append(plant, done);
    const menuButton = button(
      '📋 Plots',
      () => {
        this.#menu.show(!this.#menu.open);
      },
      { variant: 'secondary', size: 'sm', className: 'fa-menu-button' },
    );
    // The seeds to plant, on a tray that scrolls sideways when more crops open.
    const seedRow = el('div', 'fa-seed-row');
    const seeds = scrollTray(seedRow).tray;
    seeds.classList.add('fa-seed-dock', 'fa-seeds');
    hud.hint.append(hintFold.root);
    hud.bottom.append(toolTray, seeds);
    const seedButtons = this.#rules.crops.map((crop) => {
      const seed = chip('', 'fa-seed', () => {
        this.#crop = crop.id;
        this.#shown = '';
      });
      seed.dataset.crop = crop.id;
      seedRow.append(seed);
      return { crop, button: seed };
    });
    const endCard = uiCard('fm-card fa-card', { hook: 'fm-card' });
    const card = endCard.root;
    const cardStars = endCard.stars;
    const cardTitle = endCard.title;
    const cardText = endCard.text;
    const cardButtons = endCard.buttons;
    const leave = button(
      'Back to camp',
      () => {
        this.#deps.onLeave();
      },
      { variant: 'secondary' },
    );
    const back = button('Back to the farm', () => {
      this.#hud.settle();
      this.#skillBar.settle();
      this.#ui.card.hidden = true;
      this.#round = undefined;
      this.#rewater = undefined;
      this.#active = undefined;
      this.#mode = 'farm';
    });
    cardButtons.append(leave, back);
    card.replaceChildren(cardStars, cardTitle, cardText, cardButtons);
    card.hidden = true;
    root.append(status, meter, flash.element, tags, hud.root, menuButton, card);
    this.#element.append(root);
    return {
      root,
      status,
      meter,
      meterFill,
      meterMark,
      flash,
      tags,
      plots: new Map<
        number,
        {
          tag: HTMLElement;
          sign: HTMLButtonElement;
          skip: HTMLButtonElement;
          rewater: HTMLButtonElement;
        }
      >(),
      hint,
      hintFold,
      goRow,
      toolButtons,
      toolTray,
      cancel,
      plant,
      done,
      menuButton,
      seeds,
      seedButtons,
      card,
      cardStars,
      cardTitle,
      cardText,
    };
  }

  #flash(text: string, tone: 'good' | 'bad' | 'meh'): void {
    this.#ui.flash.show(text, FLASH_TONES[tone]);
  }

  #updateUi(): void {
    const ui = this.#ui;
    const { game } = this.#deps;
    const mode = this.#mode;
    const element = this.#element;
    if (document.body.dataset.farming !== mode) document.body.dataset.farming = mode;
    element.dataset.mode = mode;
    this.#updatePlots();
    const round = this.#round;
    const rewater = this.#rewater;
    const phase = mode === 'round' ? (round?.phase ?? '') : mode === 'rewater' ? 'water' : '';
    element.dataset.phase = phase;
    if (this.#active === undefined) delete element.dataset.plot;
    else element.dataset.plot = String(this.#active);
    const now = this.#now();
    const ripe = game.farm.plots.filter(
      (entry, plot) =>
        plot < game.plots && entry.planting && isRipe(this.#rules, entry.planting, now),
    ).length;
    const empty = Array.from({ length: game.plots }, (_, plot) => plot).filter(
      (plot) => !game.farm.plots[plot]?.planting,
    ).length;
    const open = cropsOpen(this.#rules, game.level(this.#skill));
    const seedsLeft = open.reduce((sum, crop) => sum + game.inventory.count(crop.seed), 0);
    // The meter: the hole against its ring, the dirt back in, or the mound evenly wet.
    let meter: { fill: number; mark: number | undefined; tone: string } | undefined;
    let status = '';
    let hint = '';
    /** The words must be read: a warning, not how to play. */
    let keep = false;
    const sweep = mode === 'round' ? round?.sweep : mode === 'rewater' ? rewater?.sweep : undefined;
    if (mode === 'round' && round) {
      const dig = round.dig;
      element.dataset.hole = dig.size.toFixed(4);
      element.dataset.low = dig.low.toFixed(4);
      element.dataset.high = dig.high.toFixed(4);
      element.dataset.floor = dig.floor.toFixed(4);
      element.dataset.tool = dig.tool;
      this.#markActive();
      if (round.phase === 'dig') {
        status = `${round.crop.icon} Dig to the ring`;
        keep = dig.state === 'over';
        hint =
          dig.state === 'over'
            ? 'Too deep: pick the boot and hold to kick dirt back'
            : dig.state === 'band'
              ? 'Just right: sow the seeds'
              : 'Hold to dig · the spade is slower, for the last bit';
        meter = {
          fill: dig.size / dig.rules.most,
          mark: dig.target / dig.rules.most,
          tone: dig.state,
        };
      } else if (round.phase === 'sow') {
        const left = round.seeds - round.sown;
        status = `${round.crop.icon} Sow`;
        hint = `Tap to drop a seed in · ${String(left)} to go`;
      } else if (round.phase === 'cover') {
        const filled = round.cover?.filled ?? 0;
        element.dataset.cover = filled.toFixed(3);
        status = `${round.crop.icon} Cover the seeds`;
        hint = 'Swipe the dirt in from the sides';
        meter = { fill: filled, mark: this.#rules.cover.need, tone: 'cover' };
      } else if (round.phase === 'water') {
        status = `${round.crop.icon} Water`;
        hint = 'Sweep the can over the mound · soak it evenly';
      }
    } else if (mode === 'rewater' && rewater) {
      this.#markActive();
      const crop = cropById(this.#rules, game.farm.plots[rewater.plot]?.planting?.crop ?? '');
      status = `${crop.icon} Re-water: +${String(this.#rules.rewater.bonus)} at harvest`;
      hint = 'Sweep the can over the mound · soak it evenly';
    } else if (mode === 'farm') {
      // Every plot growing: no hint, the plots' countdowns say it all.
      keep = ripe === 0 && empty > 0 && seedsLeft === 0;
      hint =
        ripe > 0
          ? 'Swipe across the ripe crops to harvest'
          : empty > 0 && seedsLeft > 0
            ? 'Tap an empty plot to dig and plant it'
            : empty > 0
              ? 'No seeds: birds drop them at the Hunting stand'
              : '';
    }
    if (sweep && !sweep.result) {
      const stats = sweep.grid.stats();
      element.dataset.share = stats.share.toFixed(3);
      element.dataset.coverage = stats.coverage.toFixed(3);
      element.dataset.ready = String(sweep.ready);
      meter = { fill: stats.share, mark: this.#rules.water.good, tone: 'water' };
    }
    if (meter) {
      ui.meterFill.style.width = `${(Math.min(meter.fill, 1) * 100).toFixed(1)}%`;
      ui.meterMark.hidden = meter.mark === undefined;
      ui.meterMark.style.left = `${((meter.mark ?? 0) * 100).toFixed(1)}%`;
      ui.meter.dataset.tone = meter.tone;
    }
    const ready = sweep?.ready === true && !sweep.result;
    const digging = mode === 'round' && round?.phase === 'dig';
    const seedKey = open
      .map((crop) => `${crop.id}:${String(game.inventory.count(crop.seed))}`)
      .join(',');
    const key = [
      mode,
      phase,
      status,
      hint,
      seedKey,
      this.#crop,
      ripe,
      empty,
      ready,
      round?.dig.tool,
      round?.dig.canPlant,
      round?.sown,
      meter === undefined,
    ].join('|');
    if (key === this.#shown) return;
    this.#shown = key;
    ui.status.textContent = status;
    ui.status.hidden = status === '';
    ui.meter.hidden = meter === undefined;
    ui.hint.textContent = hint;
    ui.hint.hidden = mode === 'card' || hint === '';
    ui.hintFold.keep(keep);
    for (const toolButton of ui.toolButtons) {
      toolButton.hidden = !digging;
      const on = toolButton.dataset.tool === round?.dig.tool;
      toolButton.classList.toggle('fa-tool-on', on);
      toolButton.setAttribute('aria-pressed', String(on));
    }
    ui.cancel.hidden = !(mode === 'round' && round && round.sown === 0 && round.phase !== 'done');
    ui.plant.hidden = !digging;
    ui.plant.disabled = !round?.dig.canPlant;
    ui.done.hidden = !ready;
    const toolsOff = mode !== 'round' && mode !== 'rewater';
    ui.goRow.hidden = toolsOff;
    ui.toolTray.hidden = toolsOff || (!digging && ui.cancel.hidden);
    ui.menuButton.hidden = mode !== 'farm';
    // The seeds only while there's a plot free to plant.
    ui.seeds.hidden = mode !== 'farm' || empty === 0;
    for (const { crop, button } of ui.seedButtons) {
      button.hidden = !open.includes(crop);
      const count = game.inventory.count(crop.seed);
      button.textContent = `${crop.icon} ${crop.name} · ${String(count)}`;
      button.classList.toggle('fa-seed-on', crop.id === this.#crop);
      button.setAttribute('aria-pressed', String(crop.id === this.#crop));
      button.disabled = count === 0;
    }
    element.dataset.ripe = String(ripe);
  }

  /** The active plot's middle and the mound's edge on the screen, for tests and screenshots. */
  #markActive(): void {
    const element = this.#element;
    const plot = this.#active;
    if (plot === undefined) return;
    const middle = this.#plotOnScreen(plot);
    const radius = this.#round?.phase === 'water' ? this.#round.moundRadius : this.#plantedMound();
    const edge = this.#plotOnScreen(plot, radius, 0);
    element.dataset.holeX = middle.x.toFixed(1);
    element.dataset.holeY = middle.y.toFixed(1);
    element.dataset.moundPx = Math.abs(edge.x - middle.x).toFixed(1);
  }

  /** Each plot's tag (what's growing, how long to go), its signpost, and its Skip or Re-water. */
  #updatePlots(): void {
    const ui = this.#ui;
    const { game } = this.#deps;
    const now = this.#now();
    const farm = this.#mode === 'farm' && this.#zoom < 0.05;
    for (const spot of this.#spots) {
      let parts = ui.plots.get(spot.plot);
      const open = spot.plot < game.plots;
      if (!parts) {
        if (!open) continue;
        parts = this.#plotUi(spot.plot);
        ui.plots.set(spot.plot, parts);
      }
      const { tag, sign, skip, rewater } = parts;
      // The board's words are painted on it in the scene; the button over it only takes the tap.
      const entry = game.farm.plots[spot.plot];
      const pin = entry?.pin === undefined ? undefined : cropById(this.#rules, entry.pin);
      const seeds = pin ? String(game.inventory.count(pin.seed)) : '';
      this.#field.signText(spot.plot, pin ? { icon: pin.icon, count: seeds } : undefined);
      const signText = pin ? `${pin.icon}${seeds}` : '';
      if (sign.dataset.text !== signText) {
        sign.dataset.text = signText;
        const what = pin ? `: ${pin.name}, ${seeds} seeds` : '';
        sign.setAttribute('aria-label', `Signpost of plot ${String(spot.plot + 1)}${what}`);
      }
      const shown = open && farm;
      tag.hidden = sign.hidden = !shown;
      if (!shown) {
        skip.hidden = rewater.hidden = true;
        continue;
      }
      const middle = this.#plotOnScreen(spot.plot);
      const size = this.#rules.looks.plotSize;
      const front = this.#plotOnScreen(spot.plot, 0, size * 0.5);
      const corner = this.#plotOnScreen(spot.plot, size * 0.3, size * 0.3);
      tag.style.transform = `translate(${px(front.x)}, ${px(front.y)}) translate(-50%, -60%)`;
      tag.dataset.x = String(Math.round(middle.x));
      tag.dataset.y = String(Math.round(middle.y));
      // The tap target covers the board as the camera sees it.
      const board = this.#project(this.#field.signBoard(spot.plot));
      const left = this.#project(this.#field.signBoard(spot.plot, -1));
      const right = this.#project(this.#field.signBoard(spot.plot, 1));
      const { board: boardSize } = this.#rules.looks.sign;
      const width = Math.hypot(right.x - left.x, right.y - left.y);
      const height = (width * boardSize.h) / boardSize.w;
      sign.style.width = px(width);
      sign.style.height = px(height);
      sign.style.transform = `translate(${px(board.x)}, ${px(board.y)}) translate(-50%, -50%)`;
      sign.dataset.pin = pin?.id ?? '';
      sign.classList.toggle('fa-sign-worker', entry?.worker === true);
      const planting = entry?.planting;
      let text = '';
      if (planting) {
        const crop = cropById(this.#rules, planting.crop);
        const ripe = isRipe(this.#rules, planting, now);
        const stars = '★'.repeat(planting.stars);
        text = ripe
          ? `${crop.icon} Ready!`
          : `${crop.icon} ${stars} ${clockText(ripeAt(this.#rules, planting) - now)}`;
        tag.dataset.crop = crop.id;
        tag.dataset.stage = stageOf(this.#rules.looks.stages, growth(this.#rules, planting, now));
        tag.dataset.ripe = String(ripe);
        tag.dataset.stars = String(planting.stars);
        tag.dataset.seeds = String(planting.seeds);
      } else {
        delete tag.dataset.crop;
        tag.dataset.stage = 'empty';
        tag.dataset.ripe = 'false';
      }
      if (tag.textContent !== text) tag.textContent = text;
      tag.classList.toggle('ui-pill-good', tag.dataset.ripe === 'true');
      tag.classList.toggle('ui-pulse', tag.dataset.ripe === 'true');
      skip.hidden = planting !== undefined;
      skip.style.transform = `translate(${px(corner.x)}, ${px(corner.y)}) translate(-50%, -50%)`;
      const can = planting !== undefined && canRewater(this.#rules, planting, now);
      rewater.hidden = !can;
      rewater.style.transform = `translate(${px(corner.x)}, ${px(corner.y)}) translate(-50%, -50%)`;
    }
  }

  #plotUi(plot: number) {
    const tag = document.createElement('div');
    tag.className = 'ui-pill fa-tag';
    tag.dataset.plot = String(plot);
    const sign = document.createElement('button');
    sign.type = 'button';
    sign.className = 'fa-sign';
    sign.dataset.plot = String(plot);
    sign.setAttribute('aria-label', `Signpost of plot ${String(plot + 1)}`);
    sign.addEventListener('click', () => {
      this.#sfx.unlock();
      this.#pins.show(plot);
    });
    // Small kit buttons over the plot, placed by #placeTags.
    const skip = uiButton('⏩ Skip', {
      variant: 'secondary',
      size: 'tag',
      className: 'fa-plot-button fa-skip',
      ariaLabel: `Skip: plant plot ${String(plot + 1)} now`,
      onTap: () => {
        this.#sfx.unlock();
        this.#skip(plot);
      },
    });
    skip.dataset.plot = String(plot);
    const rewater = uiButton(`💧 +${String(this.#rules.rewater.bonus)}`, {
      variant: 'secondary',
      size: 'tag',
      className: 'fa-plot-button fa-rewater ui-pulse',
      ariaLabel: `Re-water plot ${String(plot + 1)}`,
      onTap: () => {
        this.#sfx.unlock();
        this.#startRewater(plot);
      },
    });
    rewater.dataset.plot = String(plot);
    this.#ui.tags.append(tag, sign, skip, rewater);
    return { tag, sign, skip, rewater };
  }

  /** A round's card: its stars, what earned them, and how fast it grows for them. */
  #showCard(result: PlotRoundResult): void {
    const { game } = this.#deps;
    this.#mode = 'card';
    this.#endedAt = undefined;
    this.#aim = undefined;
    const rules = this.#rules;
    const crop = cropById(rules, result.crop);
    this.#stars(result.stars);
    const lines: string[] = [];
    const hole = result.hole;
    lines.push(
      hole.inBand
        ? '✓ The hole was just right'
        : `✗ The hole was too ${hole.size > hole.target ? 'deep' : 'shallow'}`,
    );
    const water = result.water;
    if (water) {
      const even = `${String(Math.round(water.share * 100))}% evenly wet`;
      lines.push(water.good ? `✓ Watered well · ${even}` : `✗ Patchy watering · ${even}`);
    }
    const speed = growSpeed(rules, result.stars);
    const minutes = growMinutes(rules, { crop: crop.id, stars: result.stars });
    lines.push(
      speed > 1
        ? `Grows ${String(Math.round((speed - 1) * 100))}% faster · ripe in ${clockText(minutes)}`
        : `Ripe in ${clockText(minutes)}`,
    );
    lines.push(
      `${String(result.seeds)} seed${result.seeds === 1 ? '' : 's'} → ${itemText(game.data, crop.item, result.seeds * crop.yield)}`,
    );
    this.#ui.cardTitle.textContent = `${crop.icon} ${crop.name} planted`;
    this.#ui.cardText.textContent = lines.join('\n');
    this.#ui.card.hidden = false;
    this.#element.dataset.stars = String(result.stars);
    this.#shown = '';
  }

  #showRewaterCard(result: RewaterResult): void {
    this.#mode = 'card';
    this.#endedAt = undefined;
    this.#aim = undefined;
    const { game } = this.#deps;
    const crop = cropById(this.#rules, game.farm.plots[result.plot]?.planting?.crop ?? '');
    this.#ui.cardStars.replaceChildren();
    this.#ui.cardTitle.textContent = `${crop.icon} Re-watered`;
    this.#ui.cardText.textContent = `+${itemText(game.data, crop.item, this.#rules.rewater.bonus)} at harvest\n${String(Math.round(result.water.share * 100))}% evenly wet`;
    this.#ui.card.hidden = false;
    this.#sfx.play('band', 0.4, 200);
    this.#shown = '';
  }

  #stars(stars: number): void {
    fillCardStars(this.#ui.cardStars, stars);
    for (let index = 0; index < stars; index++) {
      window.setTimeout(
        () => {
          this.#sfx.play('star', 0.6, index * 250);
        },
        50 + index * 180,
      );
    }
  }
}

/**
 * The dig's rings, flat, drawn over the soil so they always show: the band (a faint fill, a line
 * each side; built to the radii by `drawRings`), and the hole's edge (unit sized, scaled).
 */
function rings(): { band: THREE.Mesh; low: THREE.Mesh; high: THREE.Mesh; edge: THREE.Mesh } {
  const flat = (inner: number, color: number, opacity: number) => {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, 1, 72, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthTest: false,
        depthWrite: false,
      }),
    );
    mesh.renderOrder = 3;
    mesh.visible = false;
    return mesh;
  };
  return {
    band: flat(0.8, 0x5fe070, 0.14),
    low: flat(0.98, 0x5fe070, 0.95),
    high: flat(0.98, 0x5fe070, 0.95),
    edge: flat(0.95, 0xfff4e0, 0.7),
  };
}

/**
 * A low post-and-rail fence round the back and sides of the whole field (every plot it will
 * have), `gap` out from it; the near side stays open, toward the camera. One draw for the posts,
 * one for the rails.
 */
function fence(layout: { width: number; depth: number }, gap: number): THREE.Group {
  const left = -layout.width / 2 - gap;
  const right = layout.width / 2 + gap;
  const far = -layout.depth / 2 - gap;
  const near = layout.depth / 2 + gap;
  const sides = [
    { from: new THREE.Vector3(left, 0, far), to: new THREE.Vector3(right, 0, far) },
    { from: new THREE.Vector3(left, 0, far), to: new THREE.Vector3(left, 0, near) },
    { from: new THREE.Vector3(right, 0, far), to: new THREE.Vector3(right, 0, near) },
  ];
  const posts = sides.flatMap(({ from, to }, side) => {
    const count = Math.max(Math.round(from.distanceTo(to) / 1.4), 1);
    // The back's corner posts are the sides' first posts too.
    return Array.from({ length: count + 1 }, (_, index) => index)
      .filter((index) => side === 0 || index > 0)
      .map((index) => from.clone().lerp(to, index / count));
  });
  const material = new THREE.MeshLambertMaterial({ color: COLORS.fence });
  const matrix = new THREE.Matrix4();
  const post = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.1, 0.6, 0.1),
    material,
    posts.length,
  );
  posts.forEach((at, index) => {
    post.setMatrixAt(index, matrix.makeTranslation(at.x, 0.3, at.z));
  });
  const rail = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.06, 0.05),
    material,
    sides.length * 2,
  );
  sides.forEach(({ from, to }, index) => {
    const middle = from.clone().lerp(to, 0.5);
    const angle = Math.atan2(to.z - from.z, to.x - from.x);
    [0.25, 0.48].forEach((height, row) => {
      matrix.compose(
        new THREE.Vector3(middle.x, height, middle.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle),
        new THREE.Vector3(from.distanceTo(to), 1, 1),
      );
      rail.setMatrixAt(index * 2 + row, matrix);
    });
  });
  post.castShadow = rail.castShadow = true;
  const group = new THREE.Group();
  group.add(post, rail);
  return group;
}

function px(value: number): string {
  return `${value.toFixed(1)}px`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
