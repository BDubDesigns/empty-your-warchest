import * as THREE from 'three';
import type { Camp } from '../../data';
import { assemblyEnd, assemblyStarts, stepPose, type StepKind } from '../logic/assemble';

// A building assembling piece by piece (C2a, Brandon's idea): each step (a wall, the roof, a prop:
// already in its place) rises out of the ground or drops in from above in turn, as the rules in
// logic/assemble.ts time it, saying when each lands (for its dust and its knock) and when to
// hammer in between. Any tap skips to the end. Reusable: the walls (C2b) and new buildings (C2c)
// hand it their own steps.

export interface AssemblyStep {
  /** The piece, built in its place; moved up and down from `rest`. */
  object: THREE.Object3D;
  kind: StepKind;
  /** How far a `rise` comes up (m): its own height. */
  height: number;
  /** Where it lands: the foot of its middle (its dust). */
  foot: THREE.Vector3;
  /** How far round its foot its dust spreads (m): half its width. */
  reach: number;
}

export interface AssemblyEvents {
  /** A step has landed (`index` in the list). */
  land(step: AssemblyStep, index: number): void;
  /** A hammer's knock, while the pieces are coming. */
  hammer(): void;
}

export class Assembly {
  readonly #steps: AssemblyStep[];
  readonly #rests: THREE.Vector3[];
  readonly #build: Camp['build'];
  readonly #events: AssemblyEvents;
  readonly #starts: number[];
  readonly #end: number;
  readonly #lastLanding: number;
  readonly #landed: boolean[];
  #time = 0;
  #nextHammer: number;
  #skipped = false;

  constructor(steps: AssemblyStep[], build: Camp['build'], events: AssemblyEvents) {
    this.#steps = steps;
    this.#rests = steps.map((step) => step.object.position.clone());
    this.#build = build;
    this.#events = events;
    const kinds = steps.map((step) => step.kind);
    this.#starts = assemblyStarts(kinds, build);
    this.#end = assemblyEnd(kinds, build);
    this.#lastLanding = this.#end - build.hold;
    this.#landed = steps.map(() => false);
    this.#nextHammer = build.delay + build.sounds.hammerEvery / 2;
    this.#pose();
  }

  /** The build's whole length (s), its beat at the end too. */
  get seconds(): number {
    return this.#end;
  }

  /** Whether every piece is down and the beat after it is over (or it was skipped). */
  get done(): boolean {
    return this.#time >= this.#end;
  }

  get skipped(): boolean {
    return this.#skipped;
  }

  /** On by `dt` s. */
  update(dt: number): void {
    if (this.done) return;
    this.#time += dt;
    while (this.#time >= this.#nextHammer && this.#nextHammer < this.#lastLanding) {
      this.#events.hammer();
      this.#nextHammer += this.#build.sounds.hammerEvery;
    }
    this.#pose();
  }

  /** Every piece in its place at once, the build over: no more landings or knocks. */
  skip(): void {
    if (this.done) return;
    this.#skipped = true;
    this.#landed.fill(true);
    this.#time = this.#end;
    this.#pose();
  }

  #pose(): void {
    this.#steps.forEach((step, index) => {
      const rest = this.#rests[index];
      if (!rest) return;
      const pose = stepPose(step.kind, this.#time - (this.#starts[index] ?? 0), this.#build);
      step.object.visible = pose.shown;
      const way = step.kind === 'rise' ? step.height : this.#build.drop;
      step.object.position.set(rest.x, rest.y + pose.offset * way, rest.z);
      if (pose.landed && !this.#landed[index]) {
        this.#landed[index] = true;
        this.#events.land(step, index);
      }
    });
  }
}
