import * as THREE from 'three';
import { BlobShadows, blobTexture } from '../../../app/blobShadows';
import { gpuOf } from '../../../app/deviceHints';
import type { Haptics } from '../../../app/haptics';
import { LeaveCard } from '../../../app/leaveCard';
import { countOf } from '../../../app/leaveGuard';
import { loadModel } from '../../../app/models';
import { capturePointer } from '../../../app/pointer';
import type { ScreenView } from '../../../app/screen';
import { Sfx } from '../../../app/sfx';
import { SkillBar, type XpDeposit } from '../../../app/skillBar';
import { releaseContext, restoreContext } from '../../../app/trouble';
import {
  fillCardStars,
  holdZone,
  hudLayout,
  scrollTray,
  uiButton,
  uiCard,
  uiChip,
  uiPill,
  type ButtonOptions,
  HintFold,
} from '../../../app/ui';
import { WarchestHud, type ScreenPoint } from '../../../app/warchestHud';
import type { LevelReveal } from '../../../app/levelReveal';
import {
  buildCastleScene,
  type CastleScene,
  type CastlePartLook,
} from '../../../castle/view/castleScene';
import type {
  EventLogger,
  Game,
  GraphicsSettings,
  GraphicsTier,
  LiveChoice,
  LiveTuning,
  StationHints,
} from '../../../core';
import {
  characterFiles,
  loadCharacterKit,
  type CharacterKit,
  type PlacedCharacter,
} from '../../../characters/view/characterKit';
import { middleOf, type Characters, type Siege, type SiegeFeel } from '../../../data';
import type { BellSpotSetting, GhostLine, HitBoxes, SpotsSetting } from '../feel';
import type { BodyShape } from '../logic/castleBodies';
import { objectiveShort, objectiveText } from '../logic/objectives';
import { loadPhysics, type Physics } from '../logic/physics';
import {
  SiegeRound,
  type GuardState,
  type GuardMood,
  type MaterialKind,
  type PartMode,
  type Pose,
  type SiegeEvent,
  type SiegeResult,
} from '../logic/round';
import {
  aimedVolley,
  siegeWeapon,
  solveAim,
  spearsShot,
  volleySize,
  type ThrowMode,
  type Vec3,
} from '../logic/throw';
import { bellUrl, puffTexture, stageTint, whooshUrl } from './looks';

export interface Siege3DDeps {
  game: Game;
  logger: EventLogger;
  feel: LiveTuning<SiegeFeel>;
  /** Whether the last shot's path stays drawn, kept on this phone. */
  ghost: LiveChoice<GhostLine>;
  /** Debug: whether the guards' hit boxes (the rules' boxes) are drawn over them. */
  hitBoxes: LiveChoice<HitBoxes>;
  /** Debug: where the bell stands (Random: the round's seed picks). */
  bellSpot: LiveChoice<BellSpotSetting>;
  /** Debug: the spots open as they're earned, or all at once. */
  spots: LiveChoice<SpotsSetting>;
  /** The graphics tier: what the siege draws (shadows, debris, dust). Calm frames feed its pick. */
  graphics: GraphicsSettings;
  haptics: Haptics;
  /** Hints that fade: the hint shows for the first rounds here, then waits behind a ?. */
  hints: StationHints;
  /** The level-up reveal, shown from the round's end card. */
  levelReveal: LevelReveal;
  /** Leaves the station (the card's Back to camp). */
  onLeave: () => void;
}

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
/** Withdraw's confirm. */
const WITHDRAW_TITLE = 'Withdraw from the siege?';
const SOUNDS: Record<string, string> = {
  'stone-1': 'audio/woodcutting/rock-1.mp3',
  'stone-2': 'audio/woodcutting/rock-2.mp3',
  'wood-1': 'audio/woodcutting/chop-1.mp3',
  'wood-2': 'audio/woodcutting/chop-2.mp3',
  'wood-3': 'audio/woodcutting/chop-3.mp3',
  'thud-1': 'audio/woodcutting/land-1.mp3',
  'thud-2': 'audio/woodcutting/land-2.mp3',
  'thud-3': 'audio/woodcutting/land-3.mp3',
  'break-wood': 'audio/woodcutting/crash-wood.mp3',
  'break-stone': 'audio/splitting/press-slam.mp3',
  release: 'audio/splitting/press-clunk.mp3',
  wind: 'audio/splitting/press-click.mp3',
  rumble: 'audio/woodcutting/crash-rumble.mp3',
  creak: 'audio/woodcutting/creak-2.mp3',
  star: 'audio/woodcutting/star.mp3',
};
/** Segments, at most, in the solid line along the last shot's path. */
const GHOST_SEGMENTS = 120;
/** The last shot's line, and the spears, show from this far from the camera on (m). */
const GHOST_NEAR = 8;
/** A touch that moves less than this (px) is a tap (it skips the follow shot or kill look), not an aim. */
const TAP_PX = 10;
/** How far past its spear the follow shot looks (m). */
const FOLLOW_LOOK = 8;
/** The longest a follow shot rides one spear (real seconds), in case it never comes down. */
const FOLLOW_MOST_SECONDS = 4;
/** The follow shot's camera never goes lower than this over the field (m). */
const FOLLOW_FLOOR = 1;
/** How much of a target must be nearer than what's in the way to count as seen (m). */
const SEEN_SLACK = 1.2;
/** The crosshair's ring: its least size on screen (px). */
const CROSSHAIR_PX = 30;
/** Real seconds a title (an objective done) shows. */
const TITLE_SECONDS = 2.4;
/** How often the targets on screen are noted for the e2e tests and screenshots (s). */
const TARGETS_SECONDS = 0.25;
/** Least gap between two hit-stops (s), so a volley doesn't stutter. */
const STOP_GAP = 0.25;
/** Beyond this far from the camera (m) a guard's animation isn't played on. */
const ANIMATE_WITHIN = 140;
/** How long a fallen guard's animation runs before it's left on its last frame (s). */
const DIE_SECONDS = 2.5;
/** Frames drawn (textures uploaded) before what it costs to draw is measured. */
const MEASURE_FRAMES = 4;
/** How far up a tower its landmark for the tests and screenshots is (m): low on its drum. */
const LANDMARK_HEIGHT = 1.5;
/** How far out in front of the captain his gold mark hangs (m). */
const MARK_OUT = 0.8;
/** Where an objective is from where you're looking, for its line in the list. */
type Where = '' | 'left' | 'right' | 'up' | 'down' | 'hidden';
const WHERE_TEXT: Record<Where, string> = {
  '': '',
  left: ' ◀ turn left',
  right: ' ▶ turn right',
  up: ' ▲ look up',
  down: ' ▼ look down',
  hidden: ' · out of sight',
};
/** How long the alarm bell keeps tolling once it's rung (real seconds between tolls, and how many). */
const TOLL_SECONDS = 1.1;
const TOLLS = 4;
/** The mark over the guard running for the bell. */
const RUNNER_MARK = '#ff5a3c';
const COLORS = {
  sense: 0xff2a2a,
  stone: 0x9b978d,
  wood: 0xc39a66,
  dust: 0xcdbb9c,
  ghost: 0x7fe8ff,
  hitBox: 0x7dff5a,
};

/**
 * How sharp the castle's textures are at a slant (three.js keeps it to what the GPU can do).
 */
const ANISOTROPY = 4;

/** The characters the siege shows: its guards' looks and its captain (not the camp's workers). */
function siegeCharacters(characters: Characters, skins: Siege['skins']): string[] {
  return [...characters.guards, skins.captain.character];
}

type SiegeGuardClips = Siege['skins']['guard']['clips'] | Siege['skins']['captain']['clips'];

/** The models the siege's things wear (`skins` in the data), loaded. */
interface Skins {
  spear: THREE.Object3D;
  /** What the weapon rides on at a spot you build, by the stand's id. */
  stands: Map<string, THREE.Object3D>;
}

/**
 * Your men pushing a stand (the weapon on it) to spot `spot`: from `from` to `to` (its foot, on
 * the field), the castle `way` (flat, unit); started at `at` (real seconds). Only a look: the
 * rules built it already.
 */
interface Push {
  spot: number;
  stand: THREE.Object3D;
  /** How tall and how long it's drawn (m). */
  height: number;
  length: number;
  men: PlacedCharacter[];
  from: THREE.Vector3;
  to: THREE.Vector3;
  way: THREE.Vector3;
  /** Which side the camera watches from (+1: turned left of behind it, -1: right). */
  side: 1 | -1;
  at: number;
}

/** A guard (or the captain) as drawn: his character, playing what he's about. */
interface GuardLook {
  root: THREE.Group;
  placed: PlacedCharacter;
  /** The clips he plays (the guards' or the captain's). */
  clips: SiegeGuardClips;
  down: boolean;
  downAt: number;
  /** His own outline in red, drawn through walls while a Sense potion lasts. */
  sense: THREE.Object3D[];
  /** The gold mark over him, while his objective's live. */
  mark: THREE.Sprite;
  /** His own materials (they glow gold while his objective's live), freed with him. */
  owned: THREE.MeshLambertMaterial[];
  /** His own meshes (hidden while the captain's in the keep; his Sense outline still shows). */
  meshes: THREE.Mesh[];
  /** His hit box (Debug → Options: Siege hit boxes), as the rules have it, and its height built. */
  box: THREE.LineSegments;
  boxHeight: number;
  /** The mark over him while he runs for the bell. */
  runnerMark: THREE.Sprite;
}

/** The spear rack's gold: its mark, and its own materials (they glow while it stands). */
interface RackLook {
  part: number;
  mark: THREE.Sprite;
  materials: THREE.MeshLambertMaterial[];
}

/**
 * The follow shot: the camera rides behind the shot's lead spear until it hits (`hitAt`, real
 * seconds), holds on it a moment, then eases back to the vantage point (`out`).
 */
interface Follow {
  spear: number;
  throw: number;
  at: number;
  hitAt: number | undefined;
  out: boolean;
  skipped: boolean;
  last: THREE.Vector3 | undefined;
}

/**
 * A castle part as the siege draws it: the castle's look of it (or the spear rack's group), where
 * that look was as built (an instance's matrix), and the rules' frame for it as built, inverted:
 * so drawn now it's the rules' frame now, times the two.
 */
interface PartLook {
  look: CastlePartLook | { kind: 'rack'; object: THREE.Object3D } | undefined;
  built: THREE.Matrix4;
  unframe: THREE.Matrix4;
  /** What's fixed to it (slits, doorways, ivy), as built. */
  fixed: { look: CastlePartLook; built: THREE.Matrix4 }[];
  mode: PartMode;
  stage: number;
}

interface Puff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

interface Debris {
  mesh: THREE.Mesh;
  material: THREE.MeshLambertMaterial;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

/** What the kill look turns to: a guard, or a point (a collapse). */
type KillTarget = { guard: number } | { point: Vec3 };

/**
 * The kill look: from where the camera stands, it turns to `target` and zooms in, for `seconds`
 * (real), then eases back (`out`). `blend` is how far it's turned there (0 to 1).
 */
interface Look {
  target: KillTarget;
  at: number;
  seconds: number;
  out: boolean;
}

/** The camera as a place and a point it looks at. */
interface Shot {
  position: THREE.Vector3;
  look: THREE.Vector3;
}

/** A finger on the scene: where it went down, where it was last, and whether it's dragging. */
interface Touch {
  id: number;
  x: number;
  y: number;
  last: { x: number; y: number };
  dragging: boolean;
}

/**
 * The siege in 3D, at the castle: the camera stands at one of its vantage points (Hill, Low
 * ground, Siege tower; switch between them any time), and a drag turns the view left and right (and
 * up and down) under the crosshair in its middle. Fire shoots at what's under it, Aimed or Barrage
 * (allowing for the drop), with a kick, and the camera follows the shot's lead spear to what it
 * hits, then comes back. A kill (or a collapse) gets a freeze and a slow-motion look, the camera
 * turning to it from where it is. Every live objective's targets glow gold under a gold mark, and
 * the list says which way to turn for one that's out of view. The last shot's real path can stay
 * as a solid line, so you learn the drop. The rules (SiegeRound, a Rapier physics world) decide
 * everything; this draws the castle's parts, the guards and the spears where it says and adds the
 * juice: hit-stop, shake, dust, debris, sounds and buzzes.
 */
export class Siege3DView implements ScreenView {
  readonly #element: HTMLElement;
  readonly #deps: Siege3DDeps;
  readonly #physics: Physics;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #camera = new THREE.PerspectiveCamera(50, 1, 0.5, 700);
  /**
   * The vantage point's own camera, turned as the player has turned it but never kicked, shaken or
   * sent after a spear: what Fire aims along.
   */
  readonly #aimCamera = new THREE.PerspectiveCamera(50, 1, 0.5, 700);
  readonly #timer = new THREE.Timer();
  /** Frozen behind the leave card: the loop skips the round and the drawing. */
  #held = false;
  readonly #sfx = new Sfx();
  readonly #hud: WarchestHud;
  readonly #skillBar: SkillBar;
  readonly #skill: string;
  readonly #ui: ReturnType<Siege3DView['buildUi']>;
  readonly #figures = new THREE.Group();
  readonly #spearGroup = new THREE.Group();
  readonly #effects = new THREE.Group();
  readonly #ghost: THREE.InstancedMesh;
  readonly #skins: Skins;
  /** The castle's scene, once it's built (until then, `#waiting`: the sky). */
  #castle: CastleScene | undefined;
  readonly #waiting = new THREE.Scene();
  /** On screen (between `start` and `stop`). */
  #started = false;
  /** The castle's first build has begun (it begins when the siege first opens). */
  #buildStarted = false;
  /** The tier the castle was built for (its textures and trees); its shadows follow the tier's. */
  #castleTier: GraphicsTier;
  #sun: THREE.DirectionalLight | undefined;
  /** The castle's parts' matrices as built, by id: each round starts from them. */
  #built = new Map<string, THREE.Matrix4>();
  /** Materials the siege made for the castle's parts (their damage tint), freed with it. */
  #partMaterials: THREE.Material[] = [];
  /** The castle is being built (when the siege first opens, or again for another tier). */
  #rebuilding = true;
  /**
   * Frames drawn this round, to log how smoothly: all, and while looking at a collapse; and the
   * rules' physics time each frame (ms), to tell physics from drawing.
   */
  #perf = newPerf();
  /** The graphics tier drawn at, and its looks (shadows, debris, dust). */
  #tier: GraphicsTier;
  #look: Siege['looks']['tiers']['high'];
  /** Blob shadows (low tier): one per guard and part. */
  #blobs: BlobShadows | undefined;
  readonly #blobTexture = blobTexture();
  readonly #debrisBox = new THREE.BoxGeometry(1, 1, 1);
  readonly #debrisMaterials: Record<MaterialKind, THREE.MeshLambertMaterial> = {
    stone: new THREE.MeshLambertMaterial({ color: COLORS.stone }),
    wood: new THREE.MeshLambertMaterial({ color: COLORS.wood }),
  };
  readonly #senseMaterial = new THREE.MeshBasicMaterial({
    color: COLORS.sense,
    transparent: true,
    opacity: 0.75,
    depthTest: false,
    depthWrite: false,
  });
  /** Debug: the guards' hit boxes, drawn through walls. */
  readonly #boxMaterial = new THREE.LineBasicMaterial({
    color: COLORS.hitBox,
    depthTest: false,
    depthWrite: false,
  });
  /** The guards' and the captain's characters on the castle's tier, and that tier. */
  #kit: CharacterKit;
  readonly #markTexture: THREE.CanvasTexture;
  readonly #runnerTexture: THREE.CanvasTexture;
  readonly #gold: THREE.Color;
  readonly #puffTexture: THREE.Texture;
  readonly #pose: Pose = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  readonly #matrix = new THREE.Matrix4();
  readonly #frame = new THREE.Matrix4();
  readonly #at = new THREE.Vector3();
  readonly #turn = new THREE.Quaternion();
  readonly #one = new THREE.Vector3(1, 1, 1);
  readonly #hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  readonly #raycaster = new THREE.Raycaster();
  #round: SiegeRound | undefined;
  #mode: ThrowMode = 'aimed';
  #vantage = 0;
  /** The stands at the spots built this round (by vantage index), and the push under way. */
  #stands = new Map<number, { object: THREE.Object3D; height: number; length: number }>();
  #push: Push | undefined;
  /**
   * How far the view is turned from where the vantage point looks (degrees: yaw + to the right,
   * pitch + up), and how it was left at each vantage point this round.
   */
  #view = { yaw: 0, pitch: 0 };
  #viewAt = new Map<number, { yaw: number; pitch: number }>();
  /** The spear rack's gold, if the round has one. */
  #rack: RackLook | undefined;
  /** Where each objective is from where you're looking (for its line in the list). */
  #where: Where[] = [];
  #parts: PartLook[] = [];
  /** Instanced meshes with an instance moved this frame: their bounds need working out again. */
  #moved = new Set<THREE.InstancedMesh>();
  #guards: GuardLook[] = [];
  #spears: THREE.Group[] = [];
  #puffs: Puff[] = [];
  #debris: Debris[] = [];
  #touch: Touch | undefined;
  /** A Sense potion's red lasts until then (real seconds). */
  #senseUntil = 0;
  /** The last shot's middle spear, and the path it's flown so far. */
  #trailSpear: number | undefined;
  #trailPoints: THREE.Vector3[] = [];
  /** Real seconds since the view started, for the juice's clocks. */
  #now = 0;
  #frozenUntil = 0;
  #lastStop = -Infinity;
  /** Slow motion: time runs at `factor` until `until`, easing back over its last third. */
  #slow = { until: 0, seconds: 1, factor: 1 };
  #shake = 0;
  /** The kick of the last shot, from 1 (just shot) down to 0 (settled). */
  #kick = 0;
  #gaze: Look | undefined;
  #lookBlend = 0;
  /** The follow shot, how far over to it the camera is (0 to 1), and where it has the camera. */
  #follow: Follow | undefined;
  #followBlend = 0;
  readonly #followShot: Shot = { position: new THREE.Vector3(), look: new THREE.Vector3() };
  readonly #lookPoint = new THREE.Vector3();
  /** Whether this shot has had its kill look (only the first kill of a shot gets one). */
  #killShown = false;
  /** Parts broken lately (real seconds, and where), to tell a big collapse. */
  #breaks: { at: number; point: Vec3 }[] = [];
  #title: { text: string; at: number } | undefined;
  /** The bell's tolls still to sound (real seconds). */
  #tolls: number[] = [];
  #bankedXp: XpDeposit | undefined;
  #finished: { result: SiegeResult; at: number } | undefined;
  #lastPhase = '';
  #targetsAt = -Infinity;
  /** Frames until what it costs to draw is measured (none: measured). */
  #measureIn = MEASURE_FRAMES;

  private constructor(
    element: HTMLElement,
    deps: Siege3DDeps,
    physics: Physics,
    hud: WarchestHud,
    skins: Skins,
    kit: CharacterKit,
    renderer: THREE.WebGLRenderer,
    tier: GraphicsTier,
  ) {
    this.#element = element;
    this.#deps = deps;
    this.#skins = skins;
    this.#kit = kit;
    this.#physics = physics;
    this.#hud = hud;
    this.#renderer = renderer;
    this.#castleTier = tier;
    this.#waiting.background = new THREE.Color(deps.game.data.castle.colors.sky);
    const rules = deps.game.data.siege;
    this.#gold = new THREE.Color(rules.looks.objective.color);
    this.#markTexture = textSprite('▼', rules.looks.objective.color);
    this.#runnerTexture = textSprite('!', RUNNER_MARK);
    const station = deps.game.data.stations.find((entry) => entry.mechanic === 'siege');
    this.#skill = station?.skill ?? siegeWeapon(rules).skill;
    this.#skillBar = new SkillBar(element, { game: deps.game, skill: this.#skill });
    this.#tier = deps.graphics.tier;
    this.#look = rules.looks.tiers[this.#tier];
    renderer.shadowMap.enabled = this.#look.shadows === 'map';
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.className = 'sg-canvas';
    element.dataset.graphics = this.#tier;
    element.append(renderer.domElement);
    // The last shot's path: a solid tube of short segments, bright enough for daylight.
    const segment = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true);
    segment.rotateX(Math.PI / 2);
    this.#ghost = new THREE.InstancedMesh(
      segment,
      new THREE.MeshBasicMaterial({ color: COLORS.ghost, transparent: true, opacity: 0.9 }),
      GHOST_SEGMENTS,
    );
    this.#ghost.count = 0;
    this.#ghost.frustumCulled = false;
    this.#puffTexture = puffTexture();
    this.#ui = this.buildUi();
    this.#sfx.load({ ...SOUNDS, whoosh: whooshUrl(), bell: bellUrl() });
    this.#listen();
    deps.graphics.onTier(({ tier: next }) => {
      this.#applyTier(next);
    });
    new ResizeObserver(() => {
      this.#resize();
    }).observe(element);
  }

  static async create(element: HTMLElement, deps: Siege3DDeps): Promise<Siege3DView> {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    deps.graphics.noteGpu(gpuOf(renderer.getContext()).gpu);
    const tier = deps.graphics.tier;
    const [physics, hud, skins, kit] = await Promise.all([
      loadPhysics(),
      WarchestHud.create(element, {
        game: deps.game,
        item: deps.game.data.siege.item,
        haptics: deps.haptics,
        logger: deps.logger,
      }),
      loadSkins(deps.game.data.siege.skins),
      loadCharacterKit(
        deps.game.data.characters,
        tier,
        ANISOTROPY,
        siegeCharacters(deps.game.data.characters, deps.game.data.siege.skins),
      ),
    ]);
    return new Siege3DView(element, deps, physics, hud, skins, kit, renderer, tier);
  }

  /**
   * Loads the physics engine (and starts its wasm), the models, and the castle's kit and the
   * characters' files (on `tier`) ahead of time.
   */
  static async preload(
    skins?: Siege['skins'],
    kit?: string,
    characters?: Characters,
    tier?: GraphicsTier,
  ): Promise<void> {
    // Into the browser's cache: their own loaders fetch them again from there.
    const files = [
      ...(kit ? [kit] : []),
      ...(characters && tier
        ? characterFiles(characters, tier, skins && siegeCharacters(characters, skins))
        : []),
    ];
    await Promise.all([
      loadPhysics(),
      WarchestHud.preload(),
      ...(skins ? [loadSkins(skins)] : []),
      ...files.map((file) => fetch(file).then((response) => response.arrayBuffer())),
    ]);
  }

  // ScreenView

  start(): void {
    this.#held = false;
    this.#started = true;
    restoreContext(this.#renderer);
    this.#hud.wake();
    this.#resize();
    this.#timer.reset();
    this.#renderer.setAnimationLoop((time) => {
      this.#loop(time);
    });
    // Not built yet: it's built once the siege is on screen (it shows the sky, and says so, till
    // then), and the round starts once it's there.
    if (!this.#castle) {
      if (!this.#buildStarted) {
        this.#buildStarted = true;
        const tier = this.#deps.graphics.tier;
        window.setTimeout(() => {
          void this.#arrive(buildCastleScene(this.#deps.game.data.castle, tier, ANISOTROPY), tier);
        }, 0);
      }
      return;
    }
    // Built for another tier (the phone was moved to Low as it played): build it again first.
    if (this.#deps.graphics.tier !== this.#castleTier) this.#rebuild(this.#deps.graphics.tier);
    else this.#startRound();
  }

  /** Back to camp mid-siege loses the thrown spears (Withdraw is the way to keep what's done). */
  leaveCost(): string | undefined {
    const round = this.#round;
    if (!round || round.phase === 'done' || round.used === 0) return undefined;
    return `The ${countOf(round.used, 'spear')} you've thrown ${round.used === 1 ? 'is' : 'are'} lost.`;
  }

  /** The leave card is over this view: freeze it (the loop stops), or carry on. */
  pause(paused: boolean): void {
    if (this.#held === paused) return;
    this.#held = paused;
    // The first frame back shouldn't count the time spent paused.
    if (!paused) this.#timer.reset();
  }

  stop(): void {
    this.#started = false;
    this.#renderer.setAnimationLoop(null);
    this.#endRound();
    this.#hud.sleep();
    this.#skillBar.settle();
    this.#bankedXp = undefined;
    delete document.body.dataset.siege;
    this.#lastPhase = '';
    releaseContext(this.#renderer, this.#deps.logger, 'siege3d');
  }

  // The castle

  /** Draws the siege in `castle`'s scene: its parts ready to move, tint and hide. */
  #useCastle(castle: CastleScene): void {
    this.#castle = castle;
    castle.scene.add(this.#figures, this.#spearGroup, this.#effects, this.#ghost);
    const lights: THREE.DirectionalLight[] = [];
    castle.scene.traverse((child) => {
      if (child instanceof THREE.DirectionalLight) lights.push(child);
    });
    this.#sun = lights[0];
    if (this.#sun) this.#sun.castShadow = this.#look.shadows === 'map';
    this.#built = new Map();
    const each = new THREE.Matrix4();
    for (const [id, look] of castle.parts) {
      if ('instances' in look) {
        const [first] = look.instances;
        if (first) this.#built.set(id, first.getMatrixAt(look.index, each).clone());
        // Room for each part's damage tint.
        for (const mesh of look.instances) {
          if (!mesh.instanceColor) {
            for (let index = 0; index < mesh.count; index++) {
              mesh.setColorAt(index, new THREE.Color(1, 1, 1));
            }
          }
        }
      } else {
        look.object.matrixAutoUpdate = false;
        this.#built.set(id, new THREE.Matrix4());
        this.#ownMaterials(look.object);
      }
    }
    for (const rack of castle.racks.values()) {
      rack.matrixAutoUpdate = false;
      this.#ownMaterials(rack);
    }
    this.#measureIn = MEASURE_FRAMES;
  }

  /**
   * Gives a part's meshes their own materials, so tinting it tints only it. Each keeps its own
   * colour to tint from (the dark inside a block of the keep is all colour, no texture).
   */
  #ownMaterials(object: THREE.Object3D): void {
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const own = (child.material as THREE.Material).clone();
      if ('color' in own && own.color instanceof THREE.Color) own.userData.base = own.color.clone();
      child.material = own;
      this.#partMaterials.push(own);
    });
  }

  /** Builds the castle again at `tier` (its textures and trees), then starts a round. */
  #rebuild(tier: GraphicsTier): void {
    if (this.#rebuilding) return;
    this.#endRound();
    const old = this.#castle;
    if (old) {
      old.scene.remove(this.#figures, this.#spearGroup, this.#effects, this.#ghost);
      old.dispose();
    }
    for (const material of this.#partMaterials) material.dispose();
    this.#partMaterials = [];
    this.#castle = undefined;
    void this.#arrive(buildCastleScene(this.#deps.game.data.castle, tier, ANISOTROPY), tier);
  }

  /** The castle, once it's built: drawn from now on, and a round starts if the siege is open. */
  async #arrive(build: Promise<CastleScene>, tier: GraphicsTier): Promise<void> {
    this.#rebuilding = true;
    const started = performance.now();
    try {
      // The characters too, if they were loaded for another tier.
      const [castle, kit] = await Promise.all([
        build,
        this.#kit.tier === tier
          ? this.#kit
          : loadCharacterKit(
              this.#deps.game.data.characters,
              tier,
              ANISOTROPY,
              siegeCharacters(this.#deps.game.data.characters, this.#deps.game.data.siege.skins),
            ),
      ]);
      if (kit !== this.#kit) {
        this.#kit.dispose();
        this.#kit = kit;
      }
      this.#castleTier = tier;
      this.#useCastle(castle);
      this.#deps.logger.log('siege.castleBuilt', {
        tier,
        ms: Math.round(performance.now() - started),
      });
    } catch (error) {
      this.#deps.logger.log('siege.castleFailed', { tier, error: String(error) });
      this.#ui.hint.textContent = `Couldn't build the castle: ${String(error)}`;
      this.#ui.hintFold.keep(true);
      return;
    } finally {
      this.#rebuilding = false;
    }
    if (this.#started) this.#startRound();
  }

  // Rounds

  #startRound(): void {
    const { game } = this.#deps;
    const rules = game.data.siege;
    this.#endRound();
    if (!this.#castle) return;
    this.#ui.card.hidden = true;
    this.#ui.hintFold.newRound();
    this.#finished = undefined;
    const weapon = siegeWeapon(rules);
    const aimed = aimedVolley(weapon, game.level(weapon.skill));
    const round = new SiegeRound(
      this.#physics,
      game.data,
      {
        logger: this.#deps.logger,
        feel: () => this.#deps.feel.values,
        spears: () => game.inventory.count(rules.item),
        spend: (count) => {
          game.removeItems(rules.item, count);
        },
        count: (item) => game.inventory.count(item),
        take: (item, count) => {
          game.removeItems(item, count);
        },
        finish: (result) => {
          this.#pay(result);
        },
        onEvent: (event) => {
          this.#onEvent(event);
        },
      },
      {
        aimed,
        seed: Date.now() >>> 0,
        ...(this.#deps.bellSpot.value !== 'random' && { bellSpot: this.#deps.bellSpot.value }),
      },
    );
    this.#round = round;
    this.#vantage = round.vantage;
    this.#viewAt = new Map();
    this.#view = { yaw: 0, pitch: 0 };
    this.#buildRound(round);
    this.#showVantages();
    this.#slow.until = this.#frozenUntil = 0;
    this.#gaze = undefined;
    this.#lookBlend = 0;
    this.#follow = undefined;
    this.#followBlend = 0;
    this.#where = [];
    this.#targetsAt = -Infinity;
    this.#breaks = [];
    this.#title = undefined;
    this.#tolls = [];
    this.#perf = newPerf();
    if (game.inventory.count(rules.item) < 1) this.#showNoSpears();
  }

  /** Throws the round away (leaving, or starting another): its spears are spent. */
  #endRound(): void {
    const round = this.#round;
    if (!round) return;
    round.quit();
    round.dispose();
    this.#round = undefined;
    this.#blobs?.dispose(true);
    this.#blobs = undefined;
    for (const look of this.#guards) {
      const { mixer } = look.placed;
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
      look.root.removeFromParent();
      look.box.removeFromParent();
      look.box.geometry.dispose();
      for (const material of look.owned) material.dispose();
      look.mark.material.dispose();
      look.runnerMark.material.dispose();
    }
    this.#guards = [];
    this.#endPush(false);
    // The stands share their model's geometry and materials: only out of the scene.
    for (const stand of this.#stands.values()) stand.object.removeFromParent();
    this.#stands = new Map();
    const rack = this.#rack;
    if (rack) {
      rack.mark.removeFromParent();
      rack.mark.material.dispose();
      for (const material of rack.materials) material.emissive.setScalar(0);
    }
    this.#rack = undefined;
    // The spears share their model's geometry and materials: only out of the scene.
    for (const spear of this.#spears) spear.removeFromParent();
    this.#spears = [];
    for (const puff of this.#puffs) {
      puff.sprite.removeFromParent();
      puff.material.dispose();
    }
    for (const piece of this.#debris) {
      piece.mesh.removeFromParent();
      piece.material.dispose();
    }
    this.#puffs = [];
    this.#debris = [];
    this.#parts = [];
    this.#touch = undefined;
    this.#trailSpear = undefined;
    this.#trailPoints = [];
    this.#ghost.count = 0;
  }

  /**
   * The round's castle as built (every part back where it was, whole), the spear rack it keeps,
   * and its guards and captain.
   */
  #buildRound(round: SiegeRound): void {
    const castle = this.#castle;
    if (!castle) return;
    // Everything back as built.
    for (const [id, look] of castle.parts) {
      const built = this.#built.get(id);
      if (!built) continue;
      if ('instances' in look) {
        for (const mesh of look.instances) {
          mesh.setMatrixAt(look.index, built);
          mesh.setColorAt(look.index, stageTint(0xffffff, 0));
          this.#moved.add(mesh);
        }
      } else {
        look.object.matrix.copy(built);
        look.object.visible = true;
        tintObject(look.object, 0);
      }
    }
    // The bell only at the round's spot.
    for (const part of castle.layout.parts) {
      const look = part.kind === 'bell' ? castle.parts.get(part.id) : undefined;
      if (look && 'object' in look) look.object.visible = part.owner === round.plan.bell;
    }
    for (const [id, rack] of castle.racks) {
      rack.visible = id === round.plan.rack;
      rack.matrix.identity();
      tintObject(rack, 0);
    }
    // What's fixed to each part, by the part.
    const fixedTo = new Map<string, { look: CastlePartLook; built: THREE.Matrix4 }[]>();
    for (const part of castle.layout.parts) {
      if (!part.of) continue;
      const look = castle.parts.get(part.id);
      const built = this.#built.get(part.id);
      if (!look || !built) continue;
      fixedTo.set(part.of, [...(fixedTo.get(part.of) ?? []), { look, built }]);
    }
    this.#parts = round.parts.map((state) => {
      const look =
        state.kind === 'rack'
          ? (() => {
              const object = castle.racks.get(state.body.id);
              return object ? { kind: 'rack' as const, object } : undefined;
            })()
          : castle.parts.get(state.body.id);
      const { position, rotation } = state.start;
      const unframe = new THREE.Matrix4()
        .compose(
          new THREE.Vector3(position.x, position.y, position.z),
          new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w),
          this.#one,
        )
        .invert();
      return {
        look,
        built: this.#built.get(state.body.id)?.clone() ?? new THREE.Matrix4(),
        unframe,
        fixed: fixedTo.get(state.body.id) ?? [],
        mode: 'fixed',
        stage: 0,
      };
    });
    this.#commitMoved();

    const rules = this.#deps.game.data.siege;
    this.#guards = round.guards.map((guard, index) => {
      const look = this.#guardLook(guard, index);
      this.#figures.add(look.root, look.box);
      return look;
    });
    // The spear rack's gold: its own materials glow, and a mark hangs over it.
    const rackPart = round.parts.findIndex((part) => part.kind === 'rack');
    const rackObject = castle.racks.get(round.parts[rackPart]?.body.id ?? '');
    if (rackObject) {
      const materials: THREE.MeshLambertMaterial[] = [];
      rackObject.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshLambertMaterial) {
          materials.push(child.material);
        }
      });
      const mark = this.#markSprite();
      this.#figures.add(mark);
      this.#rack = { part: rackPart, mark, materials };
    }
    // A blob under each guard and each part (shown on the low tier, for what's come loose).
    this.#blobs = new BlobShadows(
      round.guards.length + round.parts.length,
      rules.looks.blobShadows.opacity,
      this.#blobTexture,
    );
    this.#blobs.mesh.visible = this.#look.shadows === 'blob';
    this.#effects.add(this.#blobs.mesh);
    this.#drawBodies();
  }

  /** The round is over: pay its Command XP and the spears it got back. */
  #pay(result: SiegeResult): void {
    const perf = this.#perf;
    this.#deps.logger.log('siege.perf', {
      fps: Math.round(perf.frames / Math.max(perf.seconds, 0.001)),
      worstMs: Math.round(perf.worst * 1000),
      collapseFps:
        perf.collapseFrames > 0
          ? Math.round(perf.collapseFrames / Math.max(perf.collapseSeconds, 0.001))
          : undefined,
      drawCalls: perf.calls,
      triangles: perf.triangles,
      tier: this.#tier,
      physicsP95Ms: round1(quantile(perf.physicsMs, 0.95)),
      physicsWorstMs: round1(perf.physicsMs.reduce((most, ms) => Math.max(most, ms), 0)),
    });
    const { game } = this.#deps;
    const before = game.xp(this.#skill);
    if (result.xp > 0) game.addXp(this.#skill, result.xp);
    this.#bankedXp = this.#skillBar.hold(game.xp(this.#skill) - before);
    if (result.recovered > 0) game.addItems(game.data.siege.item, result.recovered);
    // The card waits a moment, so the last of it is seen to come down.
    this.#finished = { result, at: this.#now + (result.won ? 0.6 : 0.2) };
  }

  /**
   * Draws at `tier` from now on: the sun's shadow map or blob shadows, and the debris and dust
   * from here on (the castle's textures and trees change the next time the siege opens). Only
   * looks; the round goes on as it was.
   */
  #applyTier(tier: GraphicsTier): void {
    if (tier === this.#tier) return;
    this.#tier = tier;
    this.#look = this.#deps.game.data.siege.looks.tiers[tier];
    this.#element.dataset.graphics = tier;
    const map = this.#look.shadows === 'map';
    this.#renderer.shadowMap.enabled = map;
    if (this.#sun) this.#sun.castShadow = map;
    if (this.#blobs) this.#blobs.mesh.visible = !map;
    // Every look is built again, with or without the shadows.
    this.#castle?.scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      for (const material of [child.material as THREE.Material | THREE.Material[]].flat()) {
        material.needsUpdate = true;
      }
    });
    this.#measureIn = MEASURE_FRAMES;
    this.#deps.logger.log('siege.graphics', { tier });
  }

  /** A gold mark: drawn behind walls as anything is, and through them while a Sense potion lasts. */
  #markSprite(): THREE.Sprite {
    const mark = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.#markTexture, depthWrite: false }),
    );
    mark.renderOrder = 21;
    return mark;
  }

  /**
   * A guard (or the captain): his character (cloned with its skeleton, its own mixer for its
   * clips), scaled evenly so the characters' body fills its share of his box's height, his feet
   * at his root; his red outline for Sense, his own materials (they glow gold while his
   * objective's live), a gold mark over him, and his hit box for Debug.
   */
  #guardLook(guard: GuardState, index: number): GuardLook {
    const { siege: rules, characters } = this.#deps.game.data;
    const placed = this.#kit.place(guard.look);
    placed.root.scale.setScalar((guard.height * rules.skins.guard.fill) / characters.body[1]);
    const clips = guard.role === 'captain' ? rules.skins.captain.clips : rules.skins.guard.clips;
    // Each a little further into it than the last, so they are not in step.
    placed.play(clips.stand, ((index * 0.37) % 1) * this.#kit.clipSeconds(clips.stand));
    const owned: THREE.MeshLambertMaterial[] = [];
    const meshes: THREE.Mesh[] = [];
    placed.root.traverse((child) => {
      if (child instanceof THREE.Mesh) meshes.push(child as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const own = (mesh.material as THREE.MeshLambertMaterial).clone();
      mesh.material = own;
      owned.push(own);
    }
    // His outline: his own meshes again (on his skeleton, so it moves as he does), flat red and
    // drawn over everything.
    const sense = meshes.map((mesh) => {
      const overlay =
        mesh instanceof THREE.SkinnedMesh
          ? (() => {
              const skinned = new THREE.SkinnedMesh(mesh.geometry, this.#senseMaterial);
              skinned.bind(mesh.skeleton, mesh.bindMatrix);
              skinned.bindMode = mesh.bindMode;
              return skinned;
            })()
          : new THREE.Mesh(mesh.geometry, this.#senseMaterial);
      overlay.position.copy(mesh.position);
      overlay.quaternion.copy(mesh.quaternion);
      overlay.scale.copy(mesh.scale);
      overlay.renderOrder = 20;
      overlay.frustumCulled = false;
      overlay.castShadow = false;
      overlay.visible = false;
      mesh.parent?.add(overlay);
      return overlay;
    });
    const root = new THREE.Group();
    root.add(placed.root);
    const mark = this.#markSprite();
    root.add(mark);
    const runnerMark = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.#runnerTexture, depthWrite: false }),
    );
    runnerMark.renderOrder = 21;
    runnerMark.visible = false;
    root.add(runnerMark);
    const [width, height, depth] = guard.size;
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth)),
      this.#boxMaterial,
    );
    box.renderOrder = 22;
    box.frustumCulled = false;
    box.visible = false;
    return {
      root,
      placed,
      clips,
      down: false,
      downAt: 0,
      sense,
      mark,
      owned,
      meshes,
      box,
      boxHeight: height,
      runnerMark,
    };
  }

  /** The clip a standing guard plays for what he's about. */
  #clipFor(look: GuardLook, state: GuardState): string {
    const clips = look.clips;
    const alerted: Partial<Record<GuardMood, string>> =
      'panic' in clips
        ? { panic: clips.panic, hide: clips.hide, run: clips.run, ring: clips.ring }
        : {};
    return alerted[state.mood] ?? (state.walking ? clips.patrol : clips.stand);
  }

  /**
   * Plays `name` on a guard (blending from what he was playing), unless he's playing it. A hit
   * plays through first (the characters' data plays it once, then idles) unless he's down.
   */
  #playClip(look: GuardLook, name: string): void {
    const playing = look.placed.clip;
    if (playing === name) return;
    if (playing === look.clips.hit && name !== look.clips.down) return;
    look.placed.play(name);
  }

  #spearMesh(): THREE.Group {
    // The ballista model's bolt, its length along y (as the rules' capsule) and the rules' length.
    const group = new THREE.Group();
    const bolt = this.#skins.spear.clone(true);
    const size = new THREE.Box3().setFromObject(bolt).getSize(new THREE.Vector3());
    const long = Math.max(size.x, size.y, size.z, 0.001);
    // Its length the spear's; half as thick as that would make it, so it reads as a bolt.
    const along = this.#deps.game.data.siege.projectile.length / long;
    bolt.scale.set(along, along * 0.5, along * 0.5);
    bolt.rotation.z = Math.PI / 2;
    bolt.traverse((child) => {
      child.castShadow = true;
    });
    group.add(bolt);
    return group;
  }

  // Events

  #onEvent(event: SiegeEvent): void {
    const feel = this.#deps.feel.values;
    const round = this.#round;
    if (!round) return;
    switch (event.type) {
      case 'throw': {
        this.#deps.haptics.pulse(event.mode === 'barrage' ? feel.buzzBarrageMs : feel.buzzThrowMs);
        // The string snaps and the frame thumps: a kick you feel.
        this.#play('release', 0.8, event.mode === 'barrage' ? -300 : 0);
        this.#play('wind', 0.6, 700);
        this.#kick = 1;
        // The trail follows this shot's middle spear (of its first volley) as it flies.
        const first = this.#spears.length;
        this.#trailSpear = first + Math.floor((Math.min(event.spears, round.aimed) - 1) / 2);
        this.#trailPoints = [];
        this.#ghost.count = 0;
        this.#endSlow();
        this.#killShown = false;
        // The camera goes after that spear.
        this.#follow = {
          spear: this.#trailSpear,
          throw: round.throws,
          at: this.#now,
          hitAt: undefined,
          out: false,
          skipped: false,
          last: undefined,
        };
        break;
      }
      case 'launch': {
        const spear = this.#spearMesh();
        this.#spearGroup.add(spear);
        this.#spears[event.spear] = spear;
        this.#play('whoosh', 0.16, (Math.random() - 0.5) * 300);
        break;
      }
      case 'hit': {
        const heavy = event.speed >= feel.heavyHitSpeed;
        const kind = event.kind;
        if (kind === 'guard') {
          this.#play('thud-1', 0.35, 500);
          // Hit and still standing: he staggers (a hit that fells him plays his fall instead).
          const look = this.#guards[event.target.index];
          const standing = (this.#round?.guards[event.target.index]?.hp ?? 0) > 0;
          if (look && standing && !look.down) look.placed.play(look.clips.hit);
        } else {
          this.#play(
            kind === 'stone'
              ? `stone-${String(1 + Math.floor(Math.random() * 2))}`
              : `wood-${String(1 + Math.floor(Math.random() * 3))}`,
            Math.min(0.25 + event.speed / 30, 0.8),
            kind === 'stone' ? 200 : 0,
          );
        }
        this.#stop(heavy ? feel.heavyHitStopMs : feel.hitStopMs);
        this.#deps.haptics.pulse(feel.buzzHitMs);
        if (heavy) this.#shake = Math.max(this.#shake, 0.05 * feel.shakeStrength);
        this.#dust(event.at, Math.ceil(feel.dust * 0.4), 0.5);
        break;
      }
      case 'land':
        this.#dust(event.at, Math.ceil(feel.dust * 0.3), 0.35);
        break;
      case 'thud': {
        const strength = Math.min(event.speed / feel.thudSpeed, 3);
        this.#dust(event.at, Math.round(feel.dust * strength * 0.6), 0.8 + strength * 0.3);
        this.#play(
          `thud-${String(1 + Math.floor(Math.random() * 3))}`,
          Math.min(0.1 + strength * 0.12, 0.5),
          event.kind === 'stone' ? -500 : 0,
        );
        if (strength >= 2) {
          this.#shake = Math.max(this.#shake, 0.025 * strength * feel.shakeStrength);
          this.#deps.haptics.pulse(feel.buzzThudMs);
        }
        break;
      }
      case 'loose':
        this.#play('creak', 0.3, -600 + Math.random() * 300);
        break;
      case 'break': {
        this.#breakPart(event.part, event.kind, event.at);
        // Many parts at once is a collapse worth watching.
        this.#breaks = this.#breaks.filter(
          (entry) => this.#now - entry.at <= feel.collapseWindowSeconds,
        );
        this.#breaks.push({ at: this.#now, point: event.at });
        if (!this.#killShown && this.#breaks.length >= feel.collapseParts) {
          const count = this.#breaks.length;
          const middle = this.#breaks.reduce(
            (sum, entry) => ({
              x: sum.x + entry.point.x / count,
              y: sum.y + entry.point.y / count,
              z: sum.z + entry.point.z / count,
            }),
            { x: 0, y: 0, z: 0 },
          );
          this.#killLook({ point: middle }, feel.killCamSeconds, feel.killCamSlowMo);
        }
        break;
      }
      case 'guardDown': {
        const look = this.#guards[event.guard];
        if (look && !look.down) {
          look.down = true;
          look.downAt = this.#now;
        }
        this.#dust(event.at, Math.ceil(feel.dust * 0.6), 0.6);
        if (!this.#killShown) {
          // The shot's first kill: watched, slowed down, felt. Any more in the same shot are
          // quick, so rapid play isn't held up.
          this.#play('thud-2', 0.8, -500);
          this.#play('break-wood', 0.35, 300);
          this.#deps.haptics.pulse(feel.buzzKillMs);
          this.#killLook({ guard: event.guard }, feel.killCamSeconds, feel.killCamSlowMo);
        } else {
          this.#play('thud-2', 0.45, -200);
          this.#deps.haptics.pulse(feel.buzzGuardMs);
        }
        break;
      }
      case 'objective': {
        const objective = round.plan.objectives[event.objective];
        if (!objective) break;
        if (event.complete) {
          this.#play('star', 0.55, -200);
          this.#deps.haptics.pulse(feel.buzzObjectiveMs);
        }
        const names = {
          captain: 'The captain is down!',
          rack: 'The spear rack is broken!',
          guards: `${String(event.done)} of ${String(event.needed)} down`,
        };
        this.#title = {
          text:
            event.complete && objective.kind === 'guards'
              ? 'The battlement is taken!'
              : names[objective.kind],
          at: this.#now,
        };
        break;
      }
      case 'runner':
        if (event.what === 'start') {
          this.#title = { text: 'A guard runs for the bell!', at: this.#now };
          this.#play('creak', 0.45, 900);
          this.#deps.haptics.pulse(feel.buzzGuardMs);
        } else if (event.what === 'killed') {
          this.#title = { text: 'The runner is down!', at: this.#now + 0.3 };
        }
        break;
      case 'bell':
        if (event.rang) {
          // It tolls on a while, loud: the whole castle hears it.
          this.#tolls = Array.from(
            { length: TOLLS },
            (_, index) => this.#now + index * TOLL_SECONDS,
          );
          this.#deps.haptics.rumble(feel.buzzWinMs, 2);
          this.#shake = Math.max(this.#shake, 0.04 * feel.shakeStrength);
          this.#title = {
            text: `The bell!\nReinforcements in ${clock(feel.reinforcementSeconds)}`,
            at: this.#now,
          };
        } else {
          this.#title = { text: 'The bell is down:\nno alarm now', at: this.#now + 0.3 };
        }
        break;
      case 'reinforcements':
        this.#play('rumble', 0.7, -300);
        this.#deps.haptics.rumble(feel.buzzWinMs, 3);
        this.#title = { text: 'Reinforcements!', at: this.#now };
        break;
      case 'vantage':
        this.#play('wind', 0.35, -400);
        // From its new place the list may point another way.
        this.#targetsAt = -Infinity;
        break;
      case 'spotOpen': {
        const name = round.vantages[event.vantage]?.name ?? '';
        this.#play('rumble', 0.35, 400);
        this.#deps.haptics.pulse(feel.buzzObjectiveMs);
        this.#title = { text: `${name} is open:\nbuild a ballista there`, at: this.#now + 1.2 };
        break;
      }
      case 'built':
        this.#startPush(event.vantage);
        break;
      case 'won':
        this.#play('rumble', 0.5);
        this.#deps.haptics.rumble(feel.buzzWinMs, 3);
        this.#slow = {
          until: this.#now + feel.slowMoSeconds,
          seconds: feel.slowMoSeconds,
          factor: feel.slowMo,
        };
        this.#title = { text: 'Every objective done!', at: this.#now + 0.4 };
        break;
      default:
        break;
    }
  }

  /** A part bursts: a few chunks fly off and fade, in a cloud of dust. */
  #breakPart(index: number, kind: MaterialKind, at: Vec3): void {
    const feel = this.#deps.feel.values;
    const state = this.#round?.parts[index];
    if (!state) return;
    this.#play(kind === 'stone' ? 'break-stone' : 'break-wood', 0.55, kind === 'stone' ? -900 : 0);
    this.#stop(feel.heavyHitStopMs);
    this.#deps.haptics.pulse(feel.buzzBreakMs);
    this.#shake = Math.max(this.#shake, 0.06 * feel.shakeStrength);
    const [width, height, depth] = footprintOf(state.body.shapes);
    this.#dust(at, Math.round(feel.dust * 1.6), Math.max(width, height) * 0.8);
    const base = this.#debrisMaterials[kind];
    const { debrisPieces, maxDebris } = this.#look;
    for (let piece = 0; piece < debrisPieces && this.#debris.length < maxDebris; piece++) {
      const material = base.clone();
      material.transparent = true;
      // One box for every chunk, scaled to its size.
      const mesh = new THREE.Mesh(this.#debrisBox, material);
      mesh.scale.set(
        width * (0.2 + Math.random() * 0.15),
        height * (0.2 + Math.random() * 0.15),
        depth * (0.25 + Math.random() * 0.2),
      );
      mesh.position.set(
        at.x + (Math.random() - 0.5) * width * 0.6,
        at.y + (Math.random() - 0.5) * height * 0.6,
        at.z + (Math.random() - 0.5) * depth * 0.6,
      );
      mesh.castShadow = this.#look.shadows === 'map';
      this.#effects.add(mesh);
      this.#debris.push({
        mesh,
        material,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          1.5 + Math.random() * 3,
          (Math.random() - 0.5) * 5,
        ),
        spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        age: 0,
      });
    }
  }

  /** A hit-stop of `ms`, unless one has only just ended (a volley would stutter). */
  #stop(ms: number): void {
    if (ms <= 0 || this.#now - this.#lastStop < STOP_GAP) return;
    this.#lastStop = this.#now;
    this.#frozenUntil = Math.max(this.#frozenUntil, this.#now + ms / 1000);
  }

  /**
   * A kill look: a freeze, then slow motion for `seconds` while the camera turns to `target` from
   * where it is (at the vantage point, or wherever the follow shot has it: that waits, and goes
   * back once this is done).
   */
  #killLook(target: KillTarget, seconds: number, slowMo: number): void {
    const feel = this.#deps.feel.values;
    this.#killShown = true;
    this.#gaze = { target, at: this.#now, seconds, out: false };
    this.#frozenUntil = Math.max(this.#frozenUntil, this.#now + feel.killCamStopMs / 1000);
    this.#lastStop = this.#now;
    this.#slow = { until: this.#now + seconds, seconds, factor: slowMo };
  }

  /** Back to full speed at once (a skip, or the next shot). */
  #endSlow(): void {
    this.#slow.until = this.#now;
    this.#frozenUntil = Math.min(this.#frozenUntil, this.#now);
    if (this.#gaze) this.#gaze.out = true;
  }

  /**
   * The follow shot is over: the camera eases back to the vantage point. Skipped (`how`: a tap, a
   * drag, the next shot, another vantage point) or run its course, it's logged.
   */
  #endFollow(how?: 'tap' | 'drag' | 'fire' | 'vantage'): void {
    const follow = this.#follow;
    if (!follow || follow.out) return;
    follow.out = true;
    follow.skipped = how !== undefined;
    this.#deps.logger.log('siege.follow', {
      throw: follow.throw,
      skipped: follow.skipped,
      ...(how && { how }),
      hit: follow.hitAt !== undefined,
      seconds: round1(this.#now - follow.at),
      vantage: this.#deps.game.data.castle.vantages[this.#vantage]?.id,
    });
  }

  #dust(at: Vec3, count: number, size: number): void {
    const { dustShare, maxPuffs } = this.#look;
    const puffs = Math.round(count * dustShare);
    for (let index = 0; index < puffs && this.#puffs.length < maxPuffs; index++) {
      const material = new THREE.SpriteMaterial({
        map: this.#puffTexture,
        color: COLORS.dust,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set(
        at.x + (Math.random() - 0.5) * size,
        Math.max(at.y, 0.1) + Math.random() * size * 0.3,
        at.z + (Math.random() - 0.5) * size,
      );
      this.#effects.add(sprite);
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.4;
      this.#puffs.push({
        sprite,
        material,
        velocity: new THREE.Vector3(
          Math.cos(angle) * speed,
          0.4 + Math.random() * 0.8,
          Math.sin(angle) * speed,
        ),
        age: 0,
        life: 0.9 + Math.random() * 0.8,
        size: size * (0.6 + Math.random() * 0.6),
      });
    }
  }

  // Loop

  #loop(time: number): void {
    if (this.#held) return;
    this.#timer.update(time);
    const frameDt = this.#timer.getDelta();
    const realDt = Math.min(frameDt, 0.05);
    // How smoothly it draws: overall, and while looking at a collapse (the heaviest).
    const perf = this.#perf;
    perf.frames++;
    perf.seconds += frameDt;
    perf.worst = Math.max(perf.worst, frameDt);
    if (this.#element.dataset.camera === 'collapse') {
      perf.collapseFrames++;
      perf.collapseSeconds += frameDt;
    }
    this.#now += realDt;
    const frozen = this.#now < this.#frozenUntil;
    // Slow motion (a kill, a collapse, the last objective), easing back over its last third.
    const slow = this.#slow;
    const slowLeft = slow.until - this.#now;
    const slowShare = slow.seconds > 0 ? slowLeft / slow.seconds : 0;
    const slowed =
      slowLeft > 0 ? slow.factor + (1 - slow.factor) * Math.max(0, 1 - slowShare * 3) : 1;
    const round = this.#round;
    // The follow shot: time runs slower while its spear flies, so the flight can be watched.
    const follow = this.#follow;
    const riding =
      follow !== undefined && !follow.out && round?.spears[follow.spear]?.flying === true;
    const scale = riding ? Math.min(slowed, this.#deps.feel.values.followSlowMo) : slowed;
    const dt = frozen ? 0 : realDt * scale;
    const physicsFrom = performance.now();
    round?.advance(dt);
    perf.physicsMs.push(performance.now() - physicsFrom);
    // Calm frames (aiming, no kill look, nothing slowed) tell the graphics tier how this phone
    // copes.
    if (round?.phase === 'aim' && !this.#gaze && !this.#follow && !frozen && scale === 1) {
      this.#deps.graphics.sample(realDt * 1000);
    }
    const finished = this.#finished;
    if (finished && this.#now >= finished.at) {
      this.#finished = undefined;
      this.#showCard(finished.result);
    }
    // Your men pushing the weapon to a spot (real time: it's only a look), till it's there.
    const push = this.#push;
    if (push) {
      const { walkSeconds, pushSeconds } = this.#deps.game.data.siege.push;
      const age = this.#now - push.at;
      // How far it's got, for the tests and screenshots.
      this.#element.dataset.push = (age / (walkSeconds + pushSeconds)).toFixed(2);
      if (age >= walkSeconds + pushSeconds) this.#endPush(true);
      else {
        this.#placePush(age);
        for (const man of push.men) man.mixer.update(realDt);
      }
    }
    // Debug: every spot open (picked in Debug → Options, mid-round too).
    if (round && this.#deps.spots.value === 'open') round.openSpots();
    // The camera first: the marks, the ghost line and the crosshair go by where it is.
    this.#updateCamera(realDt);
    this.#drawStands();
    this.#drawBodies();
    this.#animateGuards(dt);
    this.#drawBlobs();
    this.#drawAim();
    // The ghost keeps its width on screen.
    if (this.#ghost.visible && this.#trailPoints.length > 1) this.#drawGhost();
    this.#updateEffects(dt);
    this.#updateUi();
    this.#renderer.render(this.#castle?.scene ?? this.#waiting, this.#camera);
    if (!this.#castle) return;
    const info = this.#renderer.info.render;
    perf.calls = Math.max(perf.calls, info.calls);
    perf.triangles = Math.max(perf.triangles, info.triangles);
    if (this.#measureIn > 0 && --this.#measureIn === 0) this.#measure();
  }

  /** What it costs to draw (for the logs, and the preview's screenshots), once it's all loaded. */
  #measure(): void {
    if (!this.#castle) return;
    const info = this.#renderer.info.render;
    const memory = this.#castle.measure();
    Object.assign(this.#element.dataset, {
      drawCalls: String(info.calls),
      triangles: String(info.triangles),
      textureMb: String(memory.textureMB),
    });
    this.#deps.logger.log('siege.cost', {
      tier: this.#tier,
      castleTier: this.#castleTier,
      drawCalls: info.calls,
      triangles: info.triangles,
      ...memory,
      // The guards' and the captain's colour maps (in textureMB too).
      characterTextureMB: this.#kit.textureMB(),
      looks: this.#round?.guards.map((guard) => guard.look),
    });
  }

  /** Every part, guard and spear where the rules have them, and parts' damage showing. */
  #drawBodies(): void {
    const round = this.#round;
    if (!round) return;
    const pose = this.#pose;
    round.parts.forEach((state, index) => {
      const look = this.#parts[index];
      if (!look) return;
      const stage = state.hp / state.maxHp > 0.66 ? 0 : state.hp / state.maxHp > 0.33 ? 1 : 2;
      const changed = state.mode !== look.mode;
      if (stage !== look.stage) {
        look.stage = stage;
        this.#tintPart(look, stage);
      }
      if (state.mode === 'fixed' || (state.mode === 'frozen' && !changed)) return;
      look.mode = state.mode;
      if (state.mode === 'broken') {
        this.#placePart(look, undefined);
        return;
      }
      round.partPose(index, pose);
      this.#frame.compose(
        this.#at.set(pose.position.x, pose.position.y, pose.position.z),
        this.#turn.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w),
        this.#one,
      );
      this.#placePart(look, this.#frame.multiply(look.unframe));
    });
    this.#commitMoved();

    const sensing = this.#now < this.#senseUntil;
    const feel = this.#deps.feel.values;
    const rules = this.#deps.game.data.siege;
    const boxes = this.#deps.hitBoxes.value === 'on';
    // A live objective's gold: its glow swells and fades, so it catches the eye.
    const { glow, pulse, pulseSeconds, figureGlow } = rules.looks.objective;
    const swell = 0.5 - 0.5 * Math.cos((this.#now / pulseSeconds) * Math.PI * 2);
    const lit = glow * (1 - pulse * swell);
    const live = (objective: number) => {
      const progress = round.progress[objective];
      return progress !== undefined && progress.done < progress.needed;
    };
    const markSize = (mark: THREE.Sprite) => {
      mark.scale.set(feel.markSize * 2, feel.markSize, 1);
      // Behind walls like anything else; through them while a Sense potion lasts.
      mark.material.depthTest = !sensing;
    };
    this.#guards.forEach((look, index) => {
      const state = round.guards[index];
      if (!state) return;
      round.guardPose(index, pose);
      const { x, y, z } = pose.position;
      // In the keep, the captain's out of reach: no gold, only his Sense outline.
      const inside = state.mood === 'inside';
      const target = !state.down && !inside && live(state.objective);
      for (const mesh of look.meshes) mesh.visible = !inside;
      for (const material of look.owned) {
        material.emissive.copy(this.#gold).multiplyScalar(target ? lit * figureGlow : 0);
      }
      if (state.down && (state.role === 'guard' || state.by === 'fall')) {
        // Lying: where his body lies (his die clip does the falling), his feet on what's under it.
        look.root.position.set(x, y - Math.min(state.size[0], state.size[2]) / 2, z);
      } else {
        look.root.position.set(x, y - state.feet, z);
        look.root.rotation.y = state.facing;
      }
      this.#playClip(look, state.down ? look.clips.down : this.#clipFor(look, state));
      for (const overlay of look.sense) overlay.visible = sensing && !state.down;
      // His hit box, as the rules have it (ducked, it's lower; tumbling with him once he's down).
      look.box.visible = boxes && !inside;
      if (boxes) {
        look.box.position.set(x, y, z);
        look.box.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
        look.box.scale.set(1, state.size[1] / look.boxHeight, 1);
      }
      look.mark.visible = target;
      // Over his head (ducked, over the parapet); the captain's out in front of him (his window's
      // wall would hide it).
      const top = state.role === 'captain' ? state.height : state.size[1];
      look.mark.position.set(0, top + feel.markSize * 0.5, state.role === 'captain' ? MARK_OUT : 0);
      markSize(look.mark);
      // The runner: a red mark over him, over the gold, through walls (he must be found).
      const running = !state.down && state.mood === 'run';
      look.runnerMark.visible = running;
      if (running) {
        look.runnerMark.position.set(0, top + feel.markSize * (target ? 1.4 : 0.5), 0);
        look.runnerMark.scale.set(feel.markSize, feel.markSize, 1);
        look.runnerMark.material.depthTest = false;
      }
    });
    const rack = this.#rack;
    const rackState = rack ? round.parts[rack.part] : undefined;
    if (rack && rackState) {
      const standing = rackState.mode !== 'broken';
      for (const material of rack.materials) {
        material.emissive.copy(this.#gold).multiplyScalar(standing ? lit : 0);
      }
      rack.mark.visible = standing;
      round.partPose(rack.part, pose);
      rack.mark.position.set(
        pose.position.x,
        pose.position.y + rackState.body.size[1] + feel.markSize * 0.5 + 0.3,
        pose.position.z,
      );
      markSize(rack.mark);
    }
    this.#spears.forEach((spear, index) => {
      const state = round.spears[index];
      spear.visible = state?.gone !== true;
      if (!spear.visible) return;
      round.spearPose(index, pose);
      spear.position.set(pose.position.x, pose.position.y, pose.position.z);
      spear.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
      // Just out of the ballista, under the vantage point, it'd fill the screen: it shows from a
      // few metres on.
      if (spear.position.distanceTo(this.#aimCamera.position) < GHOST_NEAR) spear.visible = false;
    });
    // The last shot's middle spear leaves its line while it flies.
    const trailed = this.#trailSpear;
    if (trailed !== undefined && round.spears[trailed]?.flying) {
      round.spearPose(trailed, pose);
      const point = new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z);
      const last = this.#trailPoints.at(-1);
      if (!last || last.distanceTo(point) > 0.3) {
        this.#trailPoints.push(point);
        if (this.#trailPoints.length > GHOST_SEGMENTS + 1) this.#trailPoints.shift();
        this.#drawGhost();
      }
    }
  }

  /** A part drawn at `matrix` times where it was built (hidden, if none), and what's fixed to it. */
  #placePart(look: PartLook, frame: THREE.Matrix4 | undefined): void {
    const put = (target: PartLook['look'], built: THREE.Matrix4) => {
      if (!target) return;
      if ('instances' in target) {
        const matrix = frame ? this.#matrix.multiplyMatrices(frame, built) : this.#hidden;
        for (const mesh of target.instances) {
          mesh.setMatrixAt(target.index, matrix);
          this.#moved.add(mesh);
        }
      } else {
        target.object.visible = frame !== undefined;
        if (frame) target.object.matrix.multiplyMatrices(frame, built);
      }
    };
    put(look.look, look.built);
    for (const fixed of look.fixed) put(fixed.look, fixed.built);
  }

  /** A part's damage: darker as it's hurt. */
  #tintPart(look: PartLook, stage: number): void {
    const target = look.look;
    if (!target) return;
    if ('instances' in target) {
      const color = stageTint(0xffffff, stage);
      for (const mesh of target.instances) {
        mesh.setColorAt(target.index, color);
        this.#moved.add(mesh);
      }
    } else tintObject(target.object, stage);
  }

  /** Sends moved instances to the graphics card, and works out their bounds again. */
  #commitMoved(): void {
    for (const mesh of this.#moved) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    this.#moved.clear();
  }

  /**
   * The blob shadows (low tier): under every guard, and under every part that's come loose,
   * where the rules have it. Each is its thing's footprint, shrinking away as it rises.
   */
  #drawBlobs(): void {
    const blobs = this.#blobs;
    const round = this.#round;
    if (!blobs?.mesh.visible || !round) return;
    const { spread, lift, fadeHeight } = this.#deps.game.data.siege.looks.blobShadows;
    const pose = this.#pose;
    let index = 0;
    const under = (width: number, depth: number, bottom: number, turn: number) => {
      const left = Math.min(Math.max(1 - bottom / fadeHeight, 0), 1) * spread;
      blobs.place(
        index++,
        pose.position.x,
        pose.position.z,
        width * left,
        depth * left,
        turn,
        lift,
      );
    };
    round.guards.forEach((guard, at) => {
      round.guardPose(at, pose);
      under(guard.size[0], guard.size[2], pose.position.y - guard.feet, 0);
    });
    round.parts.forEach((part, at) => {
      if (part.mode !== 'loose' && part.mode !== 'frozen') {
        blobs.place(index++, 0, 0, 0);
        return;
      }
      round.partPose(at, pose);
      const [width, , depth] = footprintOf(part.body.shapes);
      const yaw = 2 * Math.atan2(pose.rotation.y, pose.rotation.w);
      under(width, depth, pose.position.y, -yaw);
    });
    blobs.commit();
  }

  /** The guards' animations, on time's own clock (slowed with it); not the far off or long down. */
  #animateGuards(dt: number): void {
    const eye = this.#camera.position;
    for (const look of this.#guards) {
      if (look.down && this.#now - look.downAt > DIE_SECONDS) continue;
      if (look.root.position.distanceTo(eye) > ANIMATE_WITHIN) continue;
      look.placed.mixer.update(dt);
    }
  }

  /** The solid line along the last shot's path, `ghostWidth` thick. */
  #drawGhost(): void {
    const feel = this.#deps.feel.values;
    // Metres a pixel spans at a metre off, so each segment can be made wide enough to see.
    const perPixel =
      (2 * Math.tan((this.#camera.fov * DEG) / 2)) / Math.max(this.#element.clientHeight, 1);
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const forward = new THREE.Vector3(0, 0, 1);
    let count = 0;
    for (let index = 1; index < this.#trailPoints.length; index++) {
      const from = this.#trailPoints[index - 1];
      const to = this.#trailPoints[index];
      if (!from || !to) continue;
      const way = to.clone().sub(from);
      const length = way.length();
      turn.setFromUnitVectors(forward, way.normalize());
      const middle = from.clone().lerp(to, 0.5);
      const far = middle.distanceTo(this.#camera.position);
      // Not where it leaves the ballista, just under the vantage point: there it'd fill the screen.
      if (middle.distanceTo(this.#aimCamera.position) < GHOST_NEAR) continue;
      const width = Math.max(feel.ghostWidth, far * perPixel * feel.ghostPx);
      matrix.compose(middle, turn, new THREE.Vector3(width, width, length));
      this.#ghost.setMatrixAt(count++, matrix);
    }
    this.#ghost.count = count;
    this.#ghost.instanceMatrix.needsUpdate = true;
  }

  /**
   * The crosshair in the middle of the view, `reticleSize` across, or as wide as a barrage's
   * spread if that's wider (not while the camera's away after a spear). The last shot's path shows
   * if it's turned on.
   */
  #drawAim(): void {
    const round = this.#round;
    const ui = this.#ui;
    const feel = this.#deps.feel.values;
    const away = this.#follow !== undefined || this.#push !== undefined;
    this.#ghost.visible = this.#deps.ghost.value === 'on' && !away;
    const showing = round !== undefined && round.phase === 'aim' && ui.card.hidden && !away;
    ui.crosshair.hidden = !showing;
    if (!showing) return;
    const half = Math.tan((this.#aimCamera.fov * DEG) / 2);
    const spread =
      this.#mode === 'barrage'
        ? (Math.tan(feel.barrageSpread * DEG) / half) * (this.#element.clientHeight / 2)
        : 0;
    const radius = Math.max(spread, feel.reticleSize / 2, CROSSHAIR_PX / 2);
    ui.crosshair.style.width = ui.crosshair.style.height = `${String(radius * 2)}px`;
    ui.crosshair.style.left = `${String(this.#element.clientWidth / 2)}px`;
    ui.crosshair.style.top = `${String(this.#element.clientHeight / 2)}px`;
    ui.crosshair.dataset.mode = this.#mode;
  }

  #updateEffects(dt: number): void {
    // The bell's tolls, each as its moment comes.
    while (this.#tolls.length > 0 && (this.#tolls[0] ?? Infinity) <= this.#now) {
      this.#tolls.shift();
      this.#sfx.play('bell', 0.9, (Math.random() - 0.5) * 30);
    }
    const gravity = this.#deps.game.data.siege.physics.gravity;
    const { debrisSeconds } = this.#look;
    this.#puffs = this.#puffs.filter((puff) => {
      puff.age += dt;
      if (puff.age >= puff.life) {
        puff.sprite.removeFromParent();
        puff.material.dispose();
        return false;
      }
      const share = puff.age / puff.life;
      puff.sprite.position.addScaledVector(puff.velocity, dt);
      puff.velocity.multiplyScalar(Math.exp(-2.2 * dt));
      puff.sprite.scale.setScalar(puff.size * (0.6 + share * 1.4));
      puff.material.opacity = 0.7 * (1 - share) ** 1.5;
      return true;
    });
    this.#debris = this.#debris.filter((piece) => {
      piece.age += dt;
      if (piece.age >= debrisSeconds) {
        // The box is shared: only its own look goes.
        piece.mesh.removeFromParent();
        piece.material.dispose();
        return false;
      }
      piece.velocity.y -= gravity * dt;
      piece.mesh.position.addScaledVector(piece.velocity, dt);
      // Debris only bounces off the ground: it never touches the castle, and the rules never see it.
      const floor = 0.08;
      if (piece.mesh.position.y < floor) {
        piece.mesh.position.y = floor;
        piece.velocity.y = Math.abs(piece.velocity.y) * 0.3;
        piece.velocity.x *= 0.6;
        piece.velocity.z *= 0.6;
        piece.spin.multiplyScalar(0.5);
      }
      piece.mesh.rotation.x += piece.spin.x * dt;
      piece.mesh.rotation.y += piece.spin.y * dt;
      piece.mesh.rotation.z += piece.spin.z * dt;
      piece.material.opacity = Math.min(1, (debrisSeconds - piece.age) / 0.5);
      return true;
    });
  }

  // Camera

  /**
   * At the vantage point, turned as the player has turned it (`#view`): where it stands, what it
   * looks at, its field of view. After a shot it rides behind the lead spear (the follow shot) and
   * comes back; a shot kicks it back and up a moment, hits shake it, and a kill look turns it (from
   * where it is) to what came down, zoomed in, and eases back. One at a time: the follow shot waits
   * where it is while a kill look runs.
   */
  #updateCamera(dt: number): void {
    const feel = this.#deps.feel.values;
    const vantage = this.#deps.game.data.castle.vantages[this.#vantage];
    if (!vantage) return;
    const at = new THREE.Vector3(...vantage.at);
    const toward = new THREE.Vector3(...vantage.look).sub(at);
    const reach = toward.length() || 1;
    // Turned from where the vantage point looks: right by the yaw, up by the pitch.
    this.#aimCamera.position.copy(at);
    this.#aimCamera.rotation.set(
      Math.atan2(toward.y, Math.hypot(toward.x, toward.z)) + this.#view.pitch * DEG,
      Math.atan2(-toward.x, -toward.z) - this.#view.yaw * DEG,
      0,
      'YXZ',
    );
    if (this.#aimCamera.fov !== vantage.fov) {
      this.#aimCamera.fov = vantage.fov;
      this.#aimCamera.updateProjectionMatrix();
    }
    this.#aimCamera.updateMatrixWorld();
    const ahead = this.#aimCamera
      .getWorldDirection(new THREE.Vector3())
      .multiplyScalar(reach)
      .add(at);
    // The follow shot: over to it fast, and easing back (faster, if it was skipped).
    this.#updateFollow(dt, at, ahead);
    const riding = this.#followBlend * this.#followBlend * (3 - 2 * this.#followBlend);
    const stand = at.clone().lerp(this.#followShot.position, riding);
    const facing = ahead.clone().lerp(this.#followShot.look, riding);
    // The kill look.
    const look = this.#gaze;
    if (look) {
      const age = this.#now - look.at;
      if (!look.out && age >= look.seconds) look.out = true;
      if (!look.out) {
        this.#lookPoint.copy(this.#killPoint(look.target));
        this.#lookBlend = Math.min(1, this.#lookBlend + dt / Math.max(feel.killCamInSeconds, 0.01));
      } else {
        this.#lookBlend -= dt / Math.max(feel.killCamOutSeconds, 0.01);
        if (this.#lookBlend <= 0) {
          this.#lookBlend = 0;
          this.#gaze = undefined;
        }
      }
    }
    const share = this.#lookBlend * this.#lookBlend * (3 - 2 * this.#lookBlend);
    const target = facing.lerp(this.#lookPoint, share);
    // It zooms in from the vantage point; close behind a spear it's near enough already.
    const fov = vantage.fov * (1 - (1 - feel.killCamZoom) * share * (1 - riding));
    this.#shake *= Math.exp(-9 * dt);
    this.#camera.position.copy(stand);
    if (this.#shake > 0.001) {
      this.#camera.position.add(
        new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, 0).multiplyScalar(
          this.#shake * 4,
        ),
      );
    }
    // A shot's kick: the view jolts back and up, and settles.
    this.#kick = Math.max(0, this.#kick - dt / Math.max(feel.kickSeconds, 0.01));
    const kick = this.#kick * this.#kick;
    const forward = target.clone().sub(stand).normalize();
    this.#camera.position.addScaledVector(forward, -feel.kickBack * kick);
    this.#camera.lookAt(target);
    this.#camera.rotateX(feel.kickTilt * DEG * kick);
    if (Math.abs(this.#camera.fov - fov) > 1e-4) {
      this.#camera.fov = fov;
      this.#camera.updateProjectionMatrix();
    }
    this.#camera.updateMatrixWorld();
    // Your men pushing the weapon to a spot: the camera watches them instead.
    if (this.#push) this.#pushCamera();
  }

  /**
   * The follow shot: where it would have the camera now (`#followShot`), and how far over to it
   * the camera has gone. While its spear flies it rides `followBack` behind it and `followRise`
   * above, looking on past it; once the spear's hit, it stays there and looks at where it struck
   * for `followHoldSeconds` (longer if a kill look is running), then eases back to the vantage
   * point (`at`, looking at `ahead`).
   */
  #updateFollow(dt: number, at: THREE.Vector3, ahead: THREE.Vector3): void {
    const feel = this.#deps.feel.values;
    const follow = this.#follow;
    const round = this.#round;
    const shot = this.#followShot;
    if (!follow || !round) {
      this.#follow = undefined;
      this.#followBlend = 0;
      return;
    }
    if (follow.out) {
      const seconds = Math.max(feel.followReturnSeconds, 0.05) * (follow.skipped ? 0.5 : 1);
      this.#followBlend -= dt / seconds;
      if (this.#followBlend <= 0) {
        this.#followBlend = 0;
        this.#follow = undefined;
      }
      return;
    }
    const spear = round.spears[follow.spear];
    if (!spear) {
      // Not off the ballista yet (or the shot had no spears): still at the vantage point.
      shot.position.copy(at);
      shot.look.copy(ahead);
      if (this.#now - follow.at >= FOLLOW_MOST_SECONDS) this.#endFollow();
      return;
    }
    round.spearPose(follow.spear, this.#pose);
    const now = new THREE.Vector3(
      this.#pose.position.x,
      this.#pose.position.y,
      this.#pose.position.z,
    );
    if (spear.flying) {
      // Behind it and a little above, looking on past it along its flight.
      const travel = follow.last ? now.clone().sub(follow.last) : new THREE.Vector3();
      const heading =
        travel.lengthSq() > 1e-8 ? travel.normalize() : ahead.clone().sub(at).normalize();
      shot.position.copy(now).addScaledVector(heading, -feel.followBack);
      shot.position.y = Math.max(shot.position.y + feel.followRise, FOLLOW_FLOOR);
      shot.look.copy(now).addScaledVector(heading, FOLLOW_LOOK);
      follow.last = now;
    } else {
      // It's hit: hold there, looking at where it struck.
      follow.hitAt ??= this.#now;
      if (!spear.gone) shot.look.lerp(now, Math.min(1, dt * 6));
    }
    this.#followBlend = Math.min(1, this.#followBlend + dt / Math.max(feel.followInSeconds, 0.01));
    const held = follow.hitAt !== undefined && this.#now - follow.hitAt >= feel.followHoldSeconds;
    const watching = this.#gaze !== undefined && !this.#gaze.out;
    if ((held && !watching) || this.#now - follow.at >= FOLLOW_MOST_SECONDS) this.#endFollow();
  }

  /** Where a kill look's target is now: a guard's chest, or a point. */
  #killPoint(target: KillTarget): THREE.Vector3 {
    const round = this.#round;
    if ('point' in target) return new THREE.Vector3(target.point.x, target.point.y, target.point.z);
    if (!round) return new THREE.Vector3();
    round.guardPose(target.guard, this.#pose);
    const { x, y, z } = this.#pose.position;
    return new THREE.Vector3(x, y, z);
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#element;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height);
    for (const camera of [this.#camera, this.#aimCamera]) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
  }

  #play(name: string, volume: number, detune = 0): void {
    this.#sfx.play(name, volume, detune + (Math.random() - 0.5) * 120);
  }

  // Aim

  /**
   * Turns the view by a drag of (`dx`, `dy`) px: what's under the finger moves `aimPerPx` px for
   * each (so the aim goes the way the finger does), kept within the vantage point's yaw and pitch.
   */
  #turnView(dx: number, dy: number): void {
    const vantage = this.#deps.game.data.castle.vantages[this.#vantage];
    if (!vantage) return;
    // Degrees a pixel spans up the view.
    const perPx =
      (vantage.fov / Math.max(this.#element.clientHeight, 1)) * this.#deps.feel.values.aimPerPx;
    const [down, up] = vantage.pitch;
    this.#view.yaw = Math.min(Math.max(this.#view.yaw + dx * perPx, -vantage.yaw), vantage.yaw);
    this.#view.pitch = Math.min(Math.max(this.#view.pitch - dy * perPx, down), up);
  }

  /** Moves the camera (and the ballista) to vantage point `index`, turned as you left it there. */
  #goTo(index: number): void {
    const round = this.#round;
    if (!round || !round.setVantage(index)) return;
    this.#viewAt.set(this.#vantage, { ...this.#view });
    this.#vantage = index;
    this.#view = { ...(this.#viewAt.get(index) ?? { yaw: 0, pitch: 0 }) };
    this.#endFollow('vantage');
    this.#endSlow();
    this.#showVantages();
    // What it costs to draw from here.
    this.#measureIn = MEASURE_FRAMES;
  }

  #listen(): void {
    const canvas = this.#renderer.domElement;
    canvas.addEventListener('pointerdown', (event) => {
      this.#sfx.unlock();
      // A tap skips your men's push: the camera takes the spot now.
      if (this.#push) {
        this.#endPush(true, 'tap');
        return;
      }
      if (this.#touch || !this.#round) return;
      if (!capturePointer(canvas, event.pointerId)) return;
      this.#touch = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        last: { x: event.clientX, y: event.clientY },
        dragging: false,
      };
    });
    canvas.addEventListener('pointermove', (event) => {
      const touch = this.#touch;
      if (!touch || touch.id !== event.pointerId) return;
      if (
        !touch.dragging &&
        Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > TAP_PX
      ) {
        touch.dragging = true;
        // Aiming again ends any follow shot or kill look.
        this.#endFollow('drag');
        this.#endSlow();
      }
      if (!touch.dragging) return;
      // A drag turns the view under the crosshair (the camera stays where it stands).
      this.#turnView(event.clientX - touch.last.x, event.clientY - touch.last.y);
      touch.last = { x: event.clientX, y: event.clientY };
    });
    const end = (event: PointerEvent) => {
      const touch = this.#touch;
      if (!touch || touch.id !== event.pointerId) return;
      this.#touch = undefined;
      // A tap: the follow shot or the kill look ends early.
      if (!touch.dragging) {
        this.#endFollow('tap');
        this.#endSlow();
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', (event) => {
      if (this.#touch?.id === event.pointerId) this.#touch = undefined;
    });
  }

  /** Fire: the ballista shoots at what's under the crosshair, if it can. */
  #fire(): void {
    const round = this.#round;
    if (!round) return;
    this.#endFollow('fire');
    this.#endSlow();
    const rules = this.#deps.game.data.siege;
    const target = this.#crossTarget();
    const aim = solveAim(round.mount(), target, siegeWeapon(rules), rules.physics.gravity);
    if (!round.throw(this.#mode, aim, target)) return;
    // How far the view was turned for it (for tuning each vantage point's range).
    this.#deps.logger.log('siege.look', {
      throw: round.throws,
      vantage: round.vantages[round.vantage]?.id,
      yaw: round1(this.#view.yaw),
      pitch: round1(this.#view.pitch),
    });
  }

  /**
   * What the crosshair is on: the first part, guard, stonework or patch of field the rules have
   * along the view through it, or `aimFallback` metres out if there's nothing.
   */
  #crossTarget(): Vec3 {
    const feel = this.#deps.feel.values;
    // Through the middle of the vantage point's view.
    this.#raycaster.setFromCamera(new THREE.Vector2(0, 0), this.#aimCamera);
    const { origin, direction } = this.#raycaster.ray;
    const from = { x: origin.x, y: origin.y, z: origin.z };
    const way = { x: direction.x, y: direction.y, z: direction.z };
    return (
      this.#round?.rayHit(from, way, feel.aimFallback) ?? {
        x: origin.x + direction.x * feel.aimFallback,
        y: origin.y + direction.y * feel.aimFallback,
        z: origin.z + direction.z * feel.aimFallback,
      }
    );
  }

  /** A Sense potion: one from the warchest, and every guard's outline in red through walls a while. */
  #drinkPotion(): void {
    const { game } = this.#deps;
    const rules = game.data.siege;
    const round = this.#round;
    if (!round || this.#now < this.#senseUntil || game.inventory.count(rules.potion) < 1) return;
    game.removeItems(rules.potion, 1);
    const seconds = this.#deps.feel.values.senseSeconds;
    this.#senseUntil = this.#now + seconds;
    this.#play('creak', 0.4, 1200);
    this.#deps.logger.log('siege.potion', {
      vantage: round.vantages[round.vantage]?.id,
      throws: round.throws,
      seconds,
      left: game.inventory.count(rules.potion),
    });
  }

  // Spots you earn

  /**
   * A spot's chip tapped: go there if its weapon's built; ask to build it if it's open and the
   * warchest has the logs; otherwise say what's missing (and stay put).
   */
  #tapSpot(index: number): void {
    const round = this.#round;
    if (!round || this.#push || round.phase !== 'aim') {
      if (round && round.spotStatus(index) === 'built') this.#goTo(index);
      return;
    }
    const status = round.spotStatus(index);
    const vantage = round.vantages[index];
    this.#deps.logger.log('siege.spotTap', {
      vantage: vantage?.id,
      status,
      short: round.buildShort,
      at: round.vantages[round.vantage]?.id,
    });
    if (status === 'built') {
      this.#goTo(index);
      return;
    }
    const name = vantage?.name ?? '';
    if (status === 'locked') {
      const needs = round
        .spotNeeds(index)
        .flatMap((objective) => {
          const entry = round.plan.objectives[objective];
          return entry ? [objectiveText(entry)] : [];
        })
        .join('\n');
      this.#title = { text: `${needs}\nopens ${name}`, at: this.#now };
      return;
    }
    const { item, count } = round.weapon.build;
    const items = this.#itemName(item, 2);
    if (round.buildShort > 0) {
      this.#title = {
        text: `${String(round.buildShort)} more ${items} to build\na ${round.weapon.name.toLowerCase()} at ${name}`,
        at: this.#now,
      };
      return;
    }
    const have = this.#deps.game.inventory.count(item);
    this.#ui.build.show(
      {
        title: `Build a ${round.weapon.name.toLowerCase()} at ${name}?`,
        text: [
          `It takes ${String(count)} ${this.#itemName(item, count)} from the warchest (you have ${String(have)}).`,
          'Your men push it into place, then you shoot from there.',
          'Machines are used up each siege.',
        ].join('\n'),
        keep: 'Not now',
        go: 'Build',
      },
      (go) => {
        this.#ui.build.hide();
        if (go) this.#round?.build(index);
        else this.#deps.logger.log('siege.buildAsk', { vantage: vantage?.id, confirmed: false });
      },
    );
  }

  /** An item's name for the screen, plural unless there's one ("log", "logs"). */
  #itemName(item: string, count: number): string {
    const name = (
      this.#deps.game.data.items.find((entry) => entry.id === item)?.name ?? item
    ).toLowerCase();
    return count === 1 ? name : `${name}s`;
  }

  /**
   * What the weapon rides on at spot `index`: its model, turned so its front faces the castle
   * (the group's +z), stretched to the stand's size (a reaching stand as tall as where the weapon
   * stands there), its foot at the group's origin.
   */
  #standLook(
    round: SiegeRound,
    index: number,
  ): { object: THREE.Object3D; height: number; length: number } {
    const id = round.spots[index]?.stand ?? '';
    const rules = this.#deps.game.data.siege.skins.stands[id];
    const model = this.#skins.stands.get(id);
    const group = new THREE.Group();
    if (!rules || !model) return { object: group, height: 0, length: 0 };
    const turned = new THREE.Group();
    turned.add(model.clone(true));
    turned.rotation.y = rules.turn * DEG;
    turned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turned);
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    turned.position.set(-middle.x, -box.min.y, -middle.z);
    const height = rules.reach ? Math.max(round.mount(index).y, rules.size[1]) : rules.size[1];
    const stretched = new THREE.Group();
    stretched.add(turned);
    stretched.scale.set(
      rules.size[0] / Math.max(size.x, 1e-3),
      height / Math.max(size.y, 1e-3),
      rules.size[2] / Math.max(size.z, 1e-3),
    );
    group.add(stretched);
    return { object: group, height, length: rules.size[2] };
  }

  /**
   * The weapon's built at spot `index`: your men walk out behind its stand and push it into
   * place, the camera watching from the side (a tap skips it), then the camera takes the spot.
   */
  #startPush(index: number): void {
    const round = this.#round;
    if (!round) return;
    this.#endFollow('vantage');
    this.#endSlow();
    const rules = this.#deps.game.data.siege;
    const look = this.#standLook(round, index);
    const mount = round.mount(index);
    const vantage = round.vantages[index];
    const to = new THREE.Vector3(mount.x, 0, mount.z);
    const way = vantage
      ? new THREE.Vector3(vantage.look[0] - vantage.at[0], 0, vantage.look[2] - vantage.at[2])
      : new THREE.Vector3(0, 0, -1);
    if (way.lengthSq() < 1e-6) way.set(0, 0, -1);
    way.normalize();
    const from = to.clone().addScaledVector(way, -rules.push.from);
    look.object.position.copy(from);
    look.object.lookAt(from.clone().add(way));
    this.#figures.add(look.object);
    this.#stands.set(index, look);
    // Your men, in a row across behind it, each a little into his walk so they're not in step.
    const { guard, skins } = rules;
    const scale = (guard.size[1] * skins.guard.fill) / this.#deps.game.data.characters.body[1];
    const men = Array.from({ length: this.#look.pushMen }, (_, man) => {
      const placed = this.#kit.place(skins.crew.looks[man % skins.crew.looks.length] ?? '');
      placed.root.scale.setScalar(scale);
      placed.play(
        skins.crew.clips.walk,
        ((man * 0.37) % 1) * this.#kit.clipSeconds(skins.crew.clips.walk),
      );
      this.#figures.add(placed.root);
      return placed;
    });
    // The camera watches from the side toward the castle: the trees stand further out.
    const [mx, mz] = middleOf(this.#deps.game.data.castle);
    const middle = new THREE.Vector3(mx, 0, mz).sub(to);
    const left = way
      .clone()
      .negate()
      .applyAxisAngle(UP, rules.push.camera.turn * DEG);
    const side = left.dot(middle) >= 0 ? 1 : -1;
    this.#push = {
      spot: index,
      stand: look.object,
      height: look.height,
      length: look.length,
      men,
      from,
      to,
      way,
      side,
      at: this.#now,
    };
    this.#placePush(0);
    this.#deps.logger.log('siege.pushStart', {
      vantage: vantage?.id,
      men: men.length,
      metres: rules.push.from,
      seconds: rules.push.walkSeconds + rules.push.pushSeconds,
    });
  }

  /**
   * The push `age` real seconds in: the men walk up behind the stand, then lean into it and roll
   * it to its spot (easing in and out). Over, it ends there.
   */
  #placePush(age: number): void {
    const push = this.#push;
    if (!push) return;
    const rules = this.#deps.game.data.siege;
    const { walkFrom, walkSeconds, pushSeconds, gap, behind } = rules.push;
    const walked = walkSeconds > 0 ? Math.min(age / walkSeconds, 1) : 1;
    const pushed = Math.min(Math.max((age - walkSeconds) / pushSeconds, 0), 1);
    const eased = pushed * pushed * (3 - 2 * pushed);
    const foot = push.from.clone().lerp(push.to, eased);
    push.stand.position.copy(foot);
    const across = new THREE.Vector3(-push.way.z, 0, push.way.x);
    const facing = Math.atan2(push.way.x, push.way.z);
    const rear = push.length / 2 + behind + walkFrom * (1 - walked);
    push.men.forEach((man, index) => {
      const side = (index - (push.men.length - 1) / 2) * gap;
      man.root.position.copy(foot).addScaledVector(push.way, -rear).addScaledVector(across, side);
      man.root.rotation.y = facing;
      const clip = walked < 1 ? rules.skins.crew.clips.walk : rules.skins.crew.clips.push;
      if (man.clip !== clip) man.play(clip);
    });
  }

  /**
   * The push is over (run its course, or skipped with a tap): the stand at its spot, the men gone,
   * and the camera takes the spot (`arrive`; not when the round's being thrown away). Logged.
   */
  #endPush(arrive: boolean, how: 'tap' | 'done' = 'done'): void {
    const push = this.#push;
    if (!push) return;
    this.#push = undefined;
    delete this.#element.dataset.push;
    push.stand.position.copy(push.to);
    for (const man of push.men) {
      man.mixer.stopAllAction();
      man.mixer.uncacheRoot(man.mixer.getRoot());
      man.root.removeFromParent();
    }
    if (!arrive) return;
    this.#deps.logger.log('siege.pushEnd', {
      vantage: this.#round?.vantages[push.spot]?.id,
      skipped: how === 'tap',
      seconds: round1(this.#now - push.at),
    });
    this.#goTo(push.spot);
  }

  /**
   * The camera on the push: from the side (`turn` degrees round from behind the stand, `lift` up),
   * far enough off that the stand and its men fill `fill` of the view's height, following it.
   */
  #pushCamera(): void {
    const push = this.#push;
    if (!push) return;
    const { camera, behind } = this.#deps.game.data.siege.push;
    const tall = Math.max(push.height, this.#deps.game.data.siege.guard.size[1]);
    // Its height fits the view's height, and the stand with its men behind it (seen from the
    // side) its width, a phone held upright being narrow: they walk in from out of view.
    const long = (push.length + behind + 1) * Math.sin(camera.turn * DEG);
    const half = Math.tan((camera.fov * DEG) / 2);
    const aspect = this.#camera.aspect || 1;
    const distance =
      Math.max(tall / (2 * camera.fill * half), long / (2 * camera.fill * half * aspect)) +
      push.length / 2;
    // Between the stand and its men, so both stay in view.
    const target = push.stand.position
      .clone()
      .addScaledVector(push.way, -(behind + 1) / 2)
      .add(new THREE.Vector3(0, tall / 2, 0));
    const back = push.way
      .clone()
      .negate()
      .applyAxisAngle(UP, camera.turn * DEG * push.side);
    const lift = camera.lift * DEG;
    const offset = back.multiplyScalar(Math.cos(lift)).add(new THREE.Vector3(0, Math.sin(lift), 0));
    this.#camera.position.copy(target).addScaledVector(offset, distance);
    this.#camera.lookAt(target);
    if (this.#camera.fov !== camera.fov) {
      this.#camera.fov = camera.fov;
      this.#camera.updateProjectionMatrix();
    }
    this.#camera.updateMatrixWorld();
  }

  /** Each stand drawn, but not the one the camera stands on (it'd fill the view). */
  #drawStands(): void {
    for (const [index, stand] of this.#stands) {
      stand.object.visible = index !== this.#vantage || this.#push?.spot === index;
    }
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
    const chip = (className: string, onTap: () => void, size?: 'sm') =>
      uiChip({ role: 'radio', className, onTap, onDown: unlock, ...(size ? { size } : {}) });
    const root = el('div', 'sg-ui');
    // The HUD in the kit's zones: the spots and the round's state up top; the hint, then the
    // shooting controls, at the bottom.
    const hud = hudLayout('sg-hud');
    // The vantage points: tap one to shoot from there, or to build there once it's open. Under
    // each name, what it is now: where you are, ready, what building it takes, or what opens it.
    const vantages = el('div', 'sg-vantages');
    vantages.setAttribute('role', 'radiogroup');
    vantages.setAttribute('aria-label', 'Vantage point');
    const vantageButtons = this.#deps.game.data.castle.vantages.map((vantage, index) => {
      const element = chip('sg-vantage', () => {
        this.#tapSpot(index);
      });
      element.dataset.vantage = vantage.id;
      const label = el('span', 'sg-vantage-state ui-chip-label');
      element.append(el('span', 'sg-vantage-name', vantage.name), label);
      vantages.append(element);
      return { element, label };
    });
    // While your men push the weapon to a spot: what's happening, and that a tap skips it.
    const pushing = uiPill('sg-pushing');
    pushing.hidden = true;
    const status = uiPill('sg-status');
    // Once the bell has rung: the time left until reinforcements arrive, big, at the top.
    const timer = uiPill('sg-timer', { tone: 'danger' });
    timer.setAttribute('role', 'timer');
    timer.setAttribute('aria-label', 'Reinforcements');
    timer.hidden = true;
    // The round's objectives, each ticked off as it's done.
    const objectives = el('ul', 'sg-objectives ui-hint');
    objectives.setAttribute('aria-label', 'Objectives');
    const title = el('div', 'sg-title');
    title.hidden = true;
    // How to aim fades behind a ? after the first rounds; building the castle and out of spears
    // always show. (The objectives are the round's goals, not a hint: they always show.)
    const hintFold = new HintFold({
      key: 'siege',
      hints: this.#deps.hints,
      className: 'sg-hint',
      boxClass: 'sg-hint-box',
    });
    const hint = hintFold.hint;
    const controls = el('div', 'sg-controls');
    const extras = el('div', 'sg-extras');
    const modes = el('div', 'sg-modes');
    modes.setAttribute('role', 'radiogroup');
    modes.setAttribute('aria-label', 'Shot');
    const modeButtons = (['aimed', 'barrage'] as const).map((mode) => {
      const element = chip('sg-mode', () => {
        this.#mode = mode;
      });
      element.dataset.mode = mode;
      const name = el('span', 'sg-mode-name', mode === 'aimed' ? 'Aimed' : 'Barrage');
      const cost = el('span', 'sg-mode-cost ui-chip-label');
      element.append(name, cost);
      modes.append(element);
      return { mode, element, cost };
    });
    // The last shot's path, on or off (kept on this phone).
    const small = { variant: 'secondary', size: 'sm' } as const;
    const ghost = button(
      'Ghost line',
      () => {
        this.#deps.ghost.set(this.#deps.ghost.value === 'on' ? 'off' : 'on');
        this.#deps.logger.log('siege.ghost', { on: this.#deps.ghost.value === 'on' });
      },
      { ...small, className: 'sg-ghost' },
    );
    // A Sense potion: every guard's outline in red through walls for a while (shown when there's one).
    const potion = button(
      'Sense',
      () => {
        this.#drinkPotion();
      },
      { ...small, className: 'sg-potion' },
    );
    // Ends the siege now, with what's done (a star for some), once it's confirmed.
    const withdraw = button(
      'Withdraw',
      () => {
        this.#askWithdraw();
      },
      { ...small, className: 'sg-withdraw' },
    );
    extras.append(ghost, potion, withdraw);
    const fire = button(
      'Fire',
      () => {
        this.#fire();
      },
      { variant: 'danger', size: 'lg', className: 'sg-fire' },
    );
    const shoot = el('div', 'sg-shoot');
    shoot.append(scrollTray(modes).tray, fire);
    controls.append(extras, shoot);
    // The crosshair, over the scene where the weapon's aimed.
    const crosshair = el('div', 'sg-crosshair');
    crosshair.innerHTML =
      '<svg viewBox="0 0 100 100"><circle class="sg-ring" cx="50" cy="50" r="46"/>' +
      '<path class="sg-ticks" d="M50 4V36M50 64V96M4 50H36M64 50H96M50 14h-6M50 14h6M50 86h-6M50 86h6M14 50v-6M14 50v6M86 50v-6M86 50v6"/>' +
      '<circle class="sg-dot" cx="50" cy="50" r="2.2"/></svg>';
    crosshair.setAttribute('aria-hidden', 'true');
    crosshair.hidden = true;
    const endCard = uiCard('sg-card', { hook: 'sg-card' });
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
    const again = button('Again', () => {
      this.#hud.settle();
      this.#skillBar.settle();
      this.#startRound();
    });
    cardButtons.append(leave, again);
    card.replaceChildren(cardStars, cardTitle, cardText, cardButtons);
    card.hidden = true;
    // Up top, stacked under the level bar: the vantage points, the throws (or the timer), and
    // the objectives.
    hud.top.append(scrollTray(vantages).tray, status, timer, pushing, objectives);
    hud.hint.append(hintFold.root);
    hud.actions.append(controls);
    root.append(crosshair, title, hud.root, card);
    // Withdraw's confirm: the shared ask card, saying what ending now keeps, with Keep fighting (the
    // safe one) first.
    const confirm = new LeaveCard(root, 'sg-confirm');
    // Building at a spot asks first too, saying what it takes, with Not now first.
    const build = new LeaveCard(root, 'sg-build');
    this.#element.append(root);
    return {
      root,
      vantages,
      vantageButtons,
      pushing,
      build,
      status,
      timer,
      objectives,
      title,
      hint,
      hintFold,
      controls,
      actions: hud.actions,
      modeButtons,
      fire,
      ghost,
      potion,
      withdraw,
      crosshair,
      card,
      cardStars,
      cardTitle,
      cardText,
      again,
      confirm,
    };
  }

  /** Withdraw tapped: the confirm, saying what ending now keeps. */
  #askWithdraw(): void {
    const round = this.#round;
    if (!round || round.phase === 'done') return;
    const pays = round.paysNow;
    const left = this.#deps.game.inventory.count(this.#deps.game.data.siege.item);
    const plural = (count: number, word: string) =>
      `${String(count)} ${word}${count === 1 ? '' : 's'}`;
    const lines = [
      `Objectives done: ${String(round.done)} of ${String(round.progress.length)}.`,
      pays.won
        ? `You keep ${plural(pays.stars, 'star')}, +${String(pays.xp)} Command XP and ${plural(pays.recovered, 'spear')} back.`
        : `Nothing's done yet: no stars, +${String(pays.xp)} Command XP, and the ${plural(round.used, 'spear')} shot are lost.`,
      `The ${plural(left, 'spear')} you haven't thrown stay in the warchest.`,
    ];
    this.#ui.confirm.show(
      { title: WITHDRAW_TITLE, text: lines.join('\n'), keep: 'Keep fighting', go: 'Withdraw' },
      (go) => {
        this.#answerWithdraw(go);
      },
    );
  }

  /** Withdraw's confirm answered: ends the round, or back to it. Logged either way. */
  #answerWithdraw(confirmed: boolean): void {
    const round = this.#round;
    this.#ui.confirm.hide();
    if (!round) return;
    this.#deps.logger.log('siege.withdrawAsk', {
      confirmed,
      done: round.done,
      total: round.progress.length,
      throws: round.throws,
      used: round.used,
    });
    if (confirmed) round.withdraw();
  }

  /** The vantage buttons, the one you're at lit. */
  #showVantages(): void {
    this.#ui.vantageButtons.forEach(({ element }, index) => {
      element.setAttribute('aria-checked', String(index === this.#vantage));
    });
    this.#element.dataset.vantage = this.#deps.game.data.castle.vantages[this.#vantage]?.id ?? '';
  }

  /**
   * Each spot's chip says what it is now: where you are, ready (built), what building there takes
   * (or how much more it needs), or what opens it; locked or short, it greys out (a tap says why).
   */
  #showSpots(round: SiegeRound): void {
    const short = round.buildShort;
    const { item, count } = round.weapon.build;
    this.#ui.vantageButtons.forEach(({ element, label }, index) => {
      const status = round.spotStatus(index);
      const text =
        status === 'built'
          ? index === this.#vantage
            ? 'Here'
            : 'Ready'
          : status === 'open'
            ? short > 0
              ? `Need ${String(short)} more 🪵`
              : `Build · ${String(count)} 🪵`
            : `🔒 ${round
                .spotNeeds(index)
                .flatMap((objective) => {
                  const entry = round.plan.objectives[objective];
                  return entry ? [objectiveShort(entry)] : [];
                })
                .join(' + ')}`;
      if (label.textContent !== text) {
        label.textContent = text;
        element.setAttribute(
          'aria-label',
          `${round.vantages[index]?.name ?? ''}: ${text.replace('🪵', this.#itemName(item, 2))}`,
        );
      }
      const state = status === 'open' && short > 0 ? 'short' : status;
      if (element.dataset.status !== state) {
        element.dataset.status = state;
        element.classList.toggle('ui-chip-locked', state === 'locked' || state === 'short');
      }
    });
  }

  #updateUi(): void {
    const ui = this.#ui;
    const round = this.#round;
    const phase = round?.phase ?? 'none';
    if (phase !== this.#lastPhase) {
      this.#lastPhase = phase;
      // Lets the e2e test follow along.
      document.body.dataset.siege = phase;
    }
    const rules = this.#deps.game.data.siege;
    const left = this.#deps.game.inventory.count(rules.item);
    this.#element.dataset.thrown = String(round?.used ?? 0);
    this.#element.dataset.done = String(round?.done ?? 0);
    // How far the alarm's got, for the e2e tests and screenshots.
    this.#element.dataset.alarm = round?.alarm ?? 'quiet';
    this.#element.dataset.runner = round?.runner === undefined ? '' : String(round.runner);
    this.#element.dataset.aim = `${this.#view.yaw.toFixed(1)} ${this.#view.pitch.toFixed(1)}`;
    const look = this.#gaze;
    this.#element.dataset.camera = this.#push
      ? 'push'
      : look
        ? 'guard' in look.target
          ? 'kill'
          : 'collapse'
        : this.#follow
          ? 'follow'
          : 'vantage';
    // What building takes is in the warchest too: its count, for the e2e tests.
    this.#element.dataset.logs = String(
      this.#deps.game.inventory.count(siegeWeapon(rules).build.item),
    );
    if (round && this.#now - this.#targetsAt > TARGETS_SECONDS) {
      this.#targetsAt = this.#now;
      this.#element.dataset.targets = JSON.stringify(this.#targetsOnScreen(round));
      this.#where = round.plan.objectives.map((_, index) => this.#whereIs(round, index));
    }
    if (!round) {
      // The castle is still being built: no controls yet, and it says so.
      ui.actions.hidden = ui.status.hidden = ui.objectives.hidden = true;
      if (this.#rebuilding) ui.hint.textContent = 'Building the castle…';
      ui.hint.hidden = false;
      ui.hintFold.keep(true);
      return;
    }
    const title = this.#title;
    const showing =
      title !== undefined && this.#now >= title.at && this.#now - title.at < TITLE_SECONDS;
    ui.title.hidden = !showing;
    if (title && ui.title.textContent !== title.text) ui.title.textContent = title.text;
    // Withdraw's confirm goes once the round's over another way (every objective done).
    if (phase !== 'aim' && phase !== 'won' && ui.confirm.showing) ui.confirm.hide();
    // Building's ask goes once the round's past aiming (every objective done, or over).
    if (phase !== 'aim' && ui.build.showing) ui.build.hide();
    const push = this.#push;
    const aiming =
      phase === 'aim' && ui.card.hidden && !ui.confirm.showing && !ui.build.showing && !push;
    // Between throws they step out but keep their room, so the hint stays put.
    ui.actions.hidden = false;
    holdZone(ui.actions, !aiming);
    ui.vantages.hidden = !ui.card.hidden || push !== undefined;
    ui.pushing.hidden = push === undefined;
    if (push) {
      const text = `Pushing it up to ${round.vantages[push.spot]?.name ?? ''} · tap to skip`;
      if (ui.pushing.textContent !== text) ui.pushing.textContent = text;
    }
    this.#showSpots(round);
    ui.fire.disabled = !round.canThrow;
    ui.ghost.setAttribute('aria-pressed', String(this.#deps.ghost.value === 'on'));
    ui.withdraw.hidden = round.throws === 0;
    const potions = this.#deps.game.inventory.count(rules.potion);
    const senseLeft = this.#senseUntil - this.#now;
    ui.potion.hidden = potions < 1 && senseLeft <= 0;
    ui.potion.disabled = senseLeft > 0;
    ui.potion.setAttribute('aria-pressed', String(senseLeft > 0));
    ui.potion.textContent =
      senseLeft > 0 ? `Sense ${String(Math.ceil(senseLeft))}s` : `Sense ×${String(potions)}`;
    for (const { mode, element, cost } of ui.modeButtons) {
      element.setAttribute('aria-checked', String(mode === this.#mode));
      const spears = spearsShot(mode, round.aimed, left, round.weapon);
      cost.textContent = `${String(spears)} spear${spears === 1 ? '' : 's'}`;
      // A short volley: fewer spears left than the shot takes.
      element.dataset.short = String(spears < volleySize(mode, round.aimed, round.weapon));
    }
    const reinforcements = round.reinforcementsIn;
    const alarmed = reinforcements !== undefined;
    ui.root.dataset.alarm = alarmed ? 'rang' : '';
    ui.status.hidden = !ui.card.hidden || alarmed;
    ui.status.textContent = `Throws ${String(round.throws)} · ${String(round.used)} spears`;
    ui.timer.hidden = !ui.card.hidden || !alarmed;
    if (alarmed) {
      const text = `Reinforcements in ${clock(reinforcements)}`;
      if (ui.timer.textContent !== text) ui.timer.textContent = text;
      ui.timer.dataset.urgent = String(reinforcements <= 30);
      this.#element.dataset.reinforcements = String(Math.ceil(reinforcements));
    } else delete this.#element.dataset.reinforcements;
    ui.objectives.hidden = !ui.card.hidden;
    const items = round.plan.objectives.map((objective, index) => {
      const progress = round.progress[index] ?? { done: 0, needed: 1 };
      const done = progress.done >= progress.needed;
      const count =
        progress.needed > 1 ? ` (${String(progress.done)}/${String(progress.needed)})` : '';
      // Out of view from here: which way to turn, or that this spot can't see it.
      const where = done ? '' : (this.#where[index] ?? '');
      return {
        text: `${done ? '✓' : '○'} ${objectiveText(objective)}${count}${done ? '' : this.#hidingNote(round, index)}`,
        done,
        where,
      };
    });
    const key = items.map((item) => `${item.text}${item.where}`).join('|');
    if (ui.objectives.dataset.key !== key) {
      ui.objectives.dataset.key = key;
      ui.objectives.replaceChildren(
        ...items.map((item) => {
          const line = document.createElement('li');
          line.textContent = item.text;
          if (item.done) line.className = 'sg-done';
          line.dataset.where = item.where;
          if (item.where) {
            const note = document.createElement('span');
            note.className = 'sg-where';
            note.textContent = WHERE_TEXT[item.where];
            line.append(note);
          }
          return line;
        }),
      );
    }
    const hint = this.#rebuilding
      ? 'Building the castle…'
      : phase === 'aim' && left < 1 && !round.reloading
        ? 'Out of spears…'
        : phase === 'aim' && round.throws === 0 && !this.#push
          ? 'Drag to look and aim, then Fire'
          : '';
    if (ui.hint.textContent !== hint) ui.hint.textContent = hint;
    ui.hint.hidden = !ui.card.hidden;
    const howTo = !this.#rebuilding && phase === 'aim' && !(left < 1 && !round.reloading);
    ui.hintFold.keep(!howTo);
  }

  /**
   * What an objective's targets are about, when it changes how to get them: guards ducked behind
   * the parapet, the captain hiding in the keep.
   */
  #hidingNote(round: SiegeRound, objective: number): string {
    const standing = round.guards.filter((guard) => !guard.down && guard.objective === objective);
    const captain = standing.find((guard) => guard.role === 'captain');
    if (captain) return captain.mood === 'inside' ? ' · hiding' : '';
    const hiding = standing.filter((guard) => guard.mood === 'hide').length;
    return hiding > 0 ? ` · ${String(hiding)} hiding` : '';
  }

  /**
   * Where the round's targets are on screen (px in the view, off its edges too, `on` if they're
   * in it): its guards' and the captain's chests and the spear rack, and each tower's foot (a
   * landmark, `tower:<id>`). For the e2e tests and screenshots to aim at, as a player would by eye.
   */
  #targetsOnScreen(
    round: SiegeRound,
  ): { kind: string; x: number; y: number; on: boolean; mood?: GuardMood }[] {
    const { clientWidth: width, clientHeight: height } = this.#element;
    const onScreen = (kind: string, at: THREE.Vector3) => {
      const point = at.project(this.#aimCamera);
      return point.z < 1
        ? [
            {
              kind,
              x: Math.round(((point.x + 1) / 2) * width),
              y: Math.round(((1 - point.y) / 2) * height),
              on: Math.abs(point.x) < 1 && Math.abs(point.y) < 1,
            },
          ]
        : [];
    };
    const guards = round.guards.flatMap((guard, index) => {
      if (guard.down || guard.mood === 'inside') return [];
      round.guardPose(index, this.#pose);
      const { x, y, z } = this.#pose.position;
      return onScreen(guard.role, new THREE.Vector3(x, y, z)).map((target) => ({
        ...target,
        mood: guard.mood,
      }));
    });
    const rack = round.parts.flatMap((part) => {
      if (part.kind !== 'rack' || part.mode === 'broken') return [];
      const [x, y, z] = part.body.foot;
      return onScreen('rack', new THREE.Vector3(x, y + 0.6, z));
    });
    const towers = this.#deps.game.data.castle.towers.flatMap((tower) =>
      onScreen(`tower:${tower.id}`, new THREE.Vector3(tower.at[0], LANDMARK_HEIGHT, tower.at[1])),
    );
    return [...guards, ...rack, ...towers];
  }

  /**
   * Where objective `index`'s targets are from the vantage point, as it's turned: nothing to say
   * if one is in view and in sight; which way to turn if one's in sight but off the screen; or
   * that none can be seen from here (stone in the way: another vantage point, or a breach).
   */
  #whereIs(round: SiegeRound, index: number): Where {
    const objective = round.plan.objectives[index];
    const progress = round.progress[index];
    if (!objective || !progress || progress.done >= progress.needed) return '';
    // Each target's middle and a point higher on it (a parapet hides a guard to the chest).
    const targets: [THREE.Vector3, THREE.Vector3][] = [];
    if (objective.kind === 'rack') {
      round.parts.forEach((part, at) => {
        if (part.kind !== 'rack' || part.mode === 'broken') return;
        round.partPose(at, this.#pose);
        const { x, y, z } = this.#pose.position;
        const tall = part.body.size[1];
        targets.push([
          new THREE.Vector3(x, y + tall / 2, z),
          new THREE.Vector3(x, y + tall * 0.9, z),
        ]);
      });
    } else {
      round.guards.forEach((guard, at) => {
        if (guard.down || guard.objective !== index || guard.mood === 'inside') return;
        round.guardPose(at, this.#pose);
        const { x, y, z } = this.#pose.position;
        targets.push([
          new THREE.Vector3(x, y, z),
          new THREE.Vector3(x, y + guard.size[1] * 0.4, z),
        ]);
      });
    }
    const eye = this.#aimCamera.position;
    const from = { x: eye.x, y: eye.y, z: eye.z };
    const inSight = targets.filter((points) =>
      points.some((point) => round.sees(from, point, SEEN_SLACK)),
    );
    if (inSight.length === 0) return targets.length > 0 ? 'hidden' : '';
    // In the camera's own frame: -z ahead, x to the right, y up.
    const half = Math.tan((this.#aimCamera.fov * DEG) / 2);
    let best: { where: Where; off: number } | undefined;
    for (const [middle] of inSight) {
      const local = middle.clone().applyMatrix4(this.#aimCamera.matrixWorldInverse);
      const ahead = Math.max(-local.z, 1e-6);
      const across = local.z < 0 ? local.x / (ahead * half * this.#aimCamera.aspect) : Infinity;
      const up = local.z < 0 ? local.y / (ahead * half) : 0;
      if (Math.abs(across) < 1 && Math.abs(up) < 1) return '';
      const sideways = Math.abs(across) >= 1;
      const where: Where = sideways ? (local.x < 0 ? 'left' : 'right') : up < 0 ? 'down' : 'up';
      const off = Math.atan2(Math.hypot(local.x, local.y), -local.z);
      if (!best || off < best.off) best = { where, off };
    }
    return best?.where ?? '';
  }

  /** The end card: how it ended, why it got its stars, the objectives and throws, XP and spears back. */
  #showCard(result: SiegeResult): void {
    const ui = this.#ui;
    if (result.won) fillCardStars(ui.cardStars, result.stars);
    else ui.cardStars.replaceChildren();
    for (let index = 0; index < result.stars; index++) {
      window.setTimeout(
        () => {
          this.#sfx.play('star', 0.6, index * 250);
        },
        50 + index * 180,
      );
    }
    const titles: Record<SiegeResult['ending'], string> = {
      all: 'Every objective done!',
      withdrew: result.won ? 'Withdrawn' : 'Withdrawn empty-handed',
      spears: result.won ? 'Out of spears' : 'The castle holds',
      reinforcements: 'Reinforcements arrived',
    };
    ui.cardTitle.textContent = titles[result.ending];
    const stars = `${String(result.stars)} star${result.stars === 1 ? '' : 's'}`;
    // Why it got its stars.
    const why = {
      quiet: `Every objective, and the bell never rang: ${stars}`,
      bell: `The bell rang: ${stars}`,
      some: `${String(result.done)} of ${String(result.total)} objectives: ${stars}`,
      none: 'Nothing done: no stars',
    }[result.starsWhy];
    const lines = [
      why,
      ...(result.rang && result.starsWhy !== 'bell' ? ['The bell rang'] : []),
      `Objectives: ${String(result.done)} of ${String(result.total)}`,
      `Throws: ${String(result.throws)}`,
      `Spears shot: ${String(result.used)}`,
      `Guards down: ${String(result.guardsDown)} · parts down: ${String(result.partsDown)}`,
      `+${String(result.xp)} Command XP${result.starXp > 0 ? ` (★ bonus +${String(result.starXp)})` : ''}`,
    ];
    if (result.won) {
      lines.push(
        `${String(result.recovered)} spear${result.recovered === 1 ? '' : 's'} recovered${result.starSpears > 0 ? ` (★ bonus +${String(result.starSpears)})` : ''}`,
      );
    } else {
      lines.push('Nothing done: no spears recovered');
    }
    ui.cardText.textContent = lines.join('\n');
    ui.again.hidden = false;
    ui.card.hidden = false;
    // The XP ticks in now; the spears back pour into the chest from where they lie.
    const xp = this.#bankedXp;
    this.#bankedXp = undefined;
    if (result.recovered > 0) {
      const deposit = this.#hud.hold(result.recovered, (share) => xp?.arrive(share));
      deposit.pour(this.#spearPoints());
    } else {
      xp?.arrive(1);
    }
    // Levels gained this round that unlock something: their reveal, over the card.
    this.#deps.levelReveal.afterRound(this.#skill);
  }

  /** Where the shot spears lie on screen, for the recovered ones to pour from. */
  #spearPoints(): ScreenPoint[] {
    const { clientWidth: width, clientHeight: height } = this.#element;
    return this.#spears
      .filter((spear) => spear.visible)
      .map((spear) => spear.getWorldPosition(new THREE.Vector3()).project(this.#camera))
      .filter((point) => Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1)
      .map((point) => ({ x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height }));
  }

  #showNoSpears(): void {
    const ui = this.#ui;
    ui.cardStars.replaceChildren();
    ui.cardTitle.textContent = 'No spears';
    ui.cardText.textContent =
      'The warchest has no spears to shoot. Harden staves into spears at the fire pit.';
    ui.again.hidden = true;
    ui.card.hidden = false;
  }
}

/**
 * Darkens a part drawn on its own (its own materials) for its damage: each material's own colour,
 * darker by its stage (a textured one's white; the keep's dark insides stay dark, never white).
 */
function tintObject(object: THREE.Object3D, stage: number): void {
  const tint = stageTint(0xffffff, stage);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material = child.material as THREE.MeshLambertMaterial;
    if (!('color' in material)) return;
    const base = material.userData.base as THREE.Color | undefined;
    material.color.copy(tint);
    if (base) material.color.multiply(base);
  });
}

/** A part's size, roughly: across (x), up (y) and deep (z), from its shapes. */
function footprintOf(shapes: readonly BodyShape[]): [number, number, number] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const grow = (x: number, y: number, z: number) => {
    const point = [x, y, z];
    point.forEach((value, axis) => {
      min[axis] = Math.min(min[axis] ?? value, value);
      max[axis] = Math.max(max[axis] ?? value, value);
    });
  };
  for (const shape of shapes) {
    if (shape.kind === 'box') {
      const [hx, hy, hz] = shape.half;
      const reach = Math.hypot(hx, hz);
      grow(shape.at[0] - reach, shape.at[1] - hy, shape.at[2] - reach);
      grow(shape.at[0] + reach, shape.at[1] + hy, shape.at[2] + reach);
    } else if (shape.kind === 'cone') {
      grow(shape.at[0] - shape.radius, shape.at[1], shape.at[2] - shape.radius);
      grow(shape.at[0] + shape.radius, shape.at[1] + shape.height, shape.at[2] + shape.radius);
    } else {
      for (const [x, y, z] of shape.points) grow(x, y, z);
    }
  }
  return [0, 1, 2].map((axis) => Math.max((max[axis] ?? 0) - (min[axis] ?? 0), 0.1)) as [
    number,
    number,
    number,
  ];
}

/** A word drawn on a canvas, outlined so it reads against sky and stone, for a sprite. */
function textSprite(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.font = '900 92px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = 12;
    context.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    context.strokeText(text, 128, 66);
    context.fillStyle = color;
    context.fillText(text, 128, 66);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Loads the models the siege's things wear (each once, shared). */
async function loadSkins(skins: Siege['skins']): Promise<Skins> {
  const spearModel = await loadModel(skins.bolt.model);
  // The spear is one part of its model (the ballista's bolt), by name.
  const part = skins.bolt.node ? spearModel.getObjectByName(skins.bolt.node) : undefined;
  const spear = (part ?? spearModel).clone(true);
  spear.position.set(0, 0, 0);
  spear.rotation.set(0, 0, 0);
  // What the weapon rides on at the spots you build.
  const stands = new Map(
    await Promise.all(
      Object.entries(skins.stands).map(
        async ([id, stand]) => [id, await loadModel(stand.model)] as const,
      ),
    ),
  );
  return { spear, stands };
}

/** A round's frame record, empty. */
function newPerf() {
  return {
    frames: 0,
    seconds: 0,
    worst: 0,
    collapseFrames: 0,
    collapseSeconds: 0,
    calls: 0,
    triangles: 0,
    physicsMs: [] as number[],
  };
}

/** The value `share` of the way up `values` once sorted (0 if there are none). */
function quantile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Seconds as minutes and seconds ("1:05"), rounded up. */
function clock(seconds: number): string {
  const whole = Math.max(Math.ceil(seconds), 0);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}
