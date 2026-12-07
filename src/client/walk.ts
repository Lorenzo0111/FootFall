import { findPath } from '../shared/core/path';
import {
  DIR_LIST,
  type Dir,
  type Layout,
  neighbor,
  stepCost,
  TILE,
  xOf,
  yOf,
} from '../shared/core/tiles';
import type { TrailStep, WalkView } from './render/board';

export type WalkEvent =
  | { type: 'step'; cracked: boolean }
  | { type: 'bump' }
  | { type: 'relic'; i: number }
  | { type: 'key' }
  | { type: 'exit' }
  | { type: 'limit' };

export type WalkConfig = {
  grid: string;
  layout: Layout;
  stepLimit: number;
  fog: boolean;
};

const STEP_MS = 85;
export const FOG_RADIUS = 2.6;

/** Arrow keys and WASD → direction. */
const KEY_DIRS: Readonly<Record<string, Dir>> = {
  ArrowUp: 'U',
  ArrowDown: 'D',
  ArrowLeft: 'L',
  ArrowRight: 'R',
  w: 'U',
  s: 'D',
  a: 'L',
  d: 'R',
};

export const dirForKey = (key: string): Dir | undefined =>
  KEY_DIRS[key.length === 1 ? key.toLowerCase() : key];

/** Client-side walk: input queue, movement animation timing, pickups. */
export class Walk {
  readonly cfg: WalkConfig;
  pos: number;
  prevPos: number;
  moveStart = 0;
  moveDur = 1;
  moves: Dir[] = [];
  cost = 0;
  hasKey = false;
  collected = new Set<number>();
  trail: TrailStep[] = [];
  firstMoveAt = 0;
  finishedAt = 0;
  bump: { dir: Dir; t: number } | null = null;
  private queue: Dir[] = [];

  constructor(cfg: WalkConfig) {
    this.cfg = cfg;
    this.pos = cfg.layout.start;
    this.prevPos = cfg.layout.start;
  }

  get finished(): boolean {
    return this.finishedAt > 0;
  }

  get stepsLeft(): number {
    return this.cfg.stepLimit - this.cost;
  }

  view(): WalkView {
    return {
      pos: this.pos,
      prevPos: this.prevPos,
      moveStart: this.moveStart,
      moveDur: this.moveDur,
      trail: this.trail,
      collected: this.collected,
      hasKey: this.hasKey,
      fog: this.cfg.fog,
      bump: this.bump,
    };
  }

  private size(): number {
    return this.cfg.layout.size;
  }

  private walkable(from: number, dir: Dir): boolean {
    return stepCost(this.cfg.grid, this.size(), from, dir, this.hasKey) !== null;
  }

  /** Where the walker will be after the queued moves. */
  private queuedEnd(): number {
    let p = this.pos;
    for (const d of this.queue) p = neighbor(p, d, this.size());
    return p;
  }

  step(dir: Dir): void {
    if (this.finished) return;
    this.queue.push(dir);
  }

  /** Swipe: keep going along a corridor until a junction or something interesting. */
  slide(dir: Dir): void {
    if (this.finished) return;
    this.queue = [];
    const L = this.cfg.layout;
    const dirs: Dir[] = [];
    let p = this.pos;
    let d: Dir = dir;
    for (let n = 0; n < 40; n++) {
      if (stepCost(this.cfg.grid, this.size(), p, d, this.hasKey) === null) break;
      dirs.push(d);
      p = neighbor(p, d, this.size());
      const ch = this.cfg.grid[p];
      if (p === L.exit || L.relics.includes(p) || ch === TILE.KEY || ch === TILE.CRACKED) break;
      const back: Dir = d === 'U' ? 'D' : d === 'D' ? 'U' : d === 'L' ? 'R' : 'L';
      const exits = DIR_LIST.filter((o) => o !== back && this.walkable(p, o));
      if (exits.length !== 1) break; // junction or dead end
      d = exits[0] as Dir; // follow the corridor around corners
    }
    if (dirs.length === 0) this.queue.push(dir);
    else this.queue.push(...dirs);
  }

  isVisible(i: number): boolean {
    if (!this.cfg.fog) return true;
    const s = this.size();
    return Math.hypot(xOf(i, s) - xOf(this.pos, s), yOf(i, s) - yOf(this.pos, s)) <= FOG_RADIUS;
  }

  /** Tap: walk to a tile along the cheapest route (only through visible tiles in fog). */
  goTo(target: number): boolean {
    if (this.finished || target === this.queuedEnd()) return false;
    const weight = this.cfg.fog
      ? (to: number, c: number) => (this.isVisible(to) ? c : Infinity)
      : undefined;
    const path = findPath(
      this.cfg.grid,
      this.size(),
      this.pos,
      target,
      weight ? { hasKey: this.hasKey, weight } : { hasKey: this.hasKey }
    );
    if (!path || path.moves.length === 0 || !Number.isFinite(path.cost)) return false;
    this.queue = path.moves.slice();
    return true;
  }

  /** Advance the animation clock; returns what happened this frame. */
  tick(now: number): WalkEvent[] {
    const events: WalkEvent[] = [];
    if (this.finished || now < this.moveStart + this.moveDur) return events;
    const dir = this.queue.shift();
    if (!dir) return events;
    const c = stepCost(this.cfg.grid, this.size(), this.pos, dir, this.hasKey);
    if (c === null) {
      this.queue = [];
      this.bump = { dir, t: now };
      events.push({ type: 'bump' });
      return events;
    }
    if (this.cost + c > this.cfg.stepLimit) {
      this.queue = [];
      events.push({ type: 'limit' });
      return events;
    }
    if (this.firstMoveAt === 0) this.firstMoveAt = Date.now();
    this.prevPos = this.pos;
    this.pos = neighbor(this.pos, dir, this.size());
    this.moves.push(dir);
    this.cost += c;
    this.moveStart = now;
    this.moveDur = c === 2 ? STEP_MS * 1.8 : STEP_MS;
    this.trail.push({ i: this.pos, dir, t: now });
    events.push({ type: 'step', cracked: c === 2 });
    const ch = this.cfg.grid[this.pos];
    if (ch === TILE.KEY && !this.hasKey) {
      this.hasKey = true;
      events.push({ type: 'key' });
    }
    if (this.cfg.layout.relics.includes(this.pos) && !this.collected.has(this.pos)) {
      this.collected.add(this.pos);
      events.push({ type: 'relic', i: this.pos });
    }
    if (this.pos === this.cfg.layout.exit) {
      this.finishedAt = Date.now();
      this.queue = [];
      events.push({ type: 'exit' });
    }
    return events;
  }

  get durationMs(): number {
    return this.firstMoveAt ? (this.finishedAt || Date.now()) - this.firstMoveAt : 0;
  }
}
