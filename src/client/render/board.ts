import { tileNoise } from '../../shared/core/rng';
import {
  DIR_DELTA,
  DIR_OF_ARROW,
  type Dir,
  dirBetween,
  isArrow,
  type Layout,
  TILE,
  xOf,
  yOf,
} from '../../shared/core/tiles';
import { P } from './palette';

export type FxKind = 'sealed' | 'cracked' | 'eroded';

type Fx = { i: number; kind: FxKind; start: number; dur: number };
type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  r: number;
  color: string;
};

export type TrailStep = { i: number; dir: Dir; t: number };

export type WalkView = {
  pos: number;
  prevPos: number;
  moveStart: number;
  moveDur: number;
  trail: TrailStep[];
  collected: ReadonlySet<number>;
  hasKey: boolean;
  fog: boolean;
  bump: { dir: Dir; t: number } | null;
};

export type GhostWalker = { tiles: number[]; start: number; msPerTile: number };

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

const isSolidCh = (ch: string | undefined) => ch === TILE.STONE || ch === TILE.SEALED;

/**
 * Canvas 2D renderer for a Footfall board. A static layer (floor, heat,
 * walls) is cached offscreen and redrawn only when the data changes; each
 * frame adds the animated parts (relics, player, collapses, fog, ghosts).
 */
export class BoardRenderer {
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private dirty = true;
  private raf = 0;
  private cssSize = 300;
  private dpr = 1;

  layout: Layout | null = null;
  grid = '';
  wear: number[] = [];
  threshold = 3;
  showHeat = true;
  walk: WalkView | null = null;
  ghosts: GhostWalker[] = [];
  /** Ordered path to trace (e.g. your walk on the result screen). */
  pathLine: readonly number[] = [];
  selected = -1;
  avatar: HTMLImageElement | null = null;
  onFrame: ((now: number) => void) | null = null;

  private fx: Fx[] = [];
  private animFrom = new Map<number, string>();
  private particles: Particle[] = [];
  private shake = { mag: 0, until: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  get tileSize(): number {
    return this.layout ? this.cssSize / this.layout.size : 0;
  }

  resize(cssSize: number): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cssSize === this.cssSize && dpr === this.dpr) return;
    this.cssSize = Math.max(60, Math.floor(cssSize));
    this.dpr = dpr;
    this.canvas.width = Math.round(this.cssSize * dpr);
    this.canvas.height = Math.round(this.cssSize * dpr);
    this.canvas.style.width = `${this.cssSize}px`;
    this.canvas.style.height = `${this.cssSize}px`;
    this.dirty = true;
  }

  setData(layout: Layout, grid: string, wear: readonly number[], threshold: number): void {
    const changed =
      this.layout?.day !== layout.day ||
      this.layout?.size !== layout.size ||
      this.grid !== grid ||
      this.threshold !== threshold ||
      this.wear.length !== wear.length ||
      this.wear.some((w, i) => w !== wear[i]);
    this.layout = layout;
    this.grid = grid;
    this.wear = wear.slice();
    this.threshold = threshold;
    if (changed) this.dirty = true;
  }

  /** Animate tile changes. Call before setData() with the new grid. */
  animate(events: readonly { i: number; kind: FxKind }[], previousGrid: string): void {
    const now = performance.now();
    events.forEach((e, n) => {
      const start = now + n * 220;
      const dur = e.kind === 'cracked' ? 650 : 950;
      this.fx.push({ i: e.i, kind: e.kind, start, dur });
      this.animFrom.set(e.i, previousGrid[e.i] ?? TILE.OPEN);
    });
    this.dirty = true;
  }

  get busy(): boolean {
    return this.fx.length > 0;
  }

  tileAt(clientX: number, clientY: number): number {
    if (!this.layout) return -1;
    const r = this.canvas.getBoundingClientRect();
    const ts = r.width / this.layout.size;
    const x = Math.floor((clientX - r.left) / ts);
    const y = Math.floor((clientY - r.top) / ts);
    if (x < 0 || y < 0 || x >= this.layout.size || y >= this.layout.size) return -1;
    return y * this.layout.size + x;
  }

  /** Tile centre in CSS pixels relative to the canvas. */
  tileCenter(i: number): { x: number; y: number } {
    const ts = this.tileSize;
    const size = this.layout?.size ?? 1;
    return { x: (xOf(i, size) + 0.5) * ts, y: (yOf(i, size) + 0.5) * ts };
  }

  start(): void {
    if (this.raf) return;
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.onFrame?.(t);
      this.draw(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  shakeBy(mag: number, ms: number): void {
    this.shake = { mag: Math.max(this.shake.mag, mag), until: performance.now() + ms };
  }

  // ── Static layer ──────────────────────────────────────────────────────────

  private tileChar(i: number): string {
    return this.animFrom.get(i) ?? this.grid[i] ?? TILE.STONE;
  }

  private renderBase(): void {
    const L = this.layout;
    if (!L) return;
    const px = Math.round(this.cssSize * this.dpr);
    if (this.base.width !== px) {
      this.base.width = px;
      this.base.height = px;
    }
    const ctx = this.base.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const ts = this.tileSize;
    const size = L.size;
    ctx.fillStyle = P.umber;
    ctx.fillRect(0, 0, this.cssSize, this.cssSize);

    // 1. floors, heat, prints, carvings
    for (let i = 0; i < size * size; i++) {
      const ch = this.tileChar(i);
      if (isSolidCh(ch)) continue;
      const x = xOf(i, size) * ts;
      const y = yOf(i, size) * ts;
      drawFloor(ctx, x, y, ts, i);
      const above = i - size >= 0 ? this.tileChar(i - size) : TILE.STONE;
      const left = xOf(i, size) > 0 ? this.tileChar(i - 1) : TILE.STONE;
      if (isSolidCh(above)) {
        const g = ctx.createLinearGradient(0, y, 0, y + ts * 0.42);
        g.addColorStop(0, P.shadow);
        g.addColorStop(1, 'rgba(25,14,8,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, ts, ts * 0.42);
      }
      if (isSolidCh(left)) {
        const g = ctx.createLinearGradient(x, 0, x + ts * 0.2, 0);
        g.addColorStop(0, 'rgba(25,14,8,0.18)');
        g.addColorStop(1, 'rgba(25,14,8,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, ts * 0.2, ts);
      }
      if (this.showHeat) this.drawHeat(ctx, i, x, y, ts);
      if (ch === TILE.CRACKED) drawCracks(ctx, x, y, ts, i, 1);
      if (isArrow(ch)) drawArrow(ctx, x, y, ts, DIR_OF_ARROW[ch] ?? 'R');
      if (i === L.start) drawEntrance(ctx, x, y, ts);
      if (i === L.exit) drawExit(ctx, x, y, ts);
    }
    // 2. walls, row by row so lower rows overlap upper ones (2.5D)
    for (let i = 0; i < size * size; i++) {
      const ch = this.tileChar(i);
      if (!isSolidCh(ch)) continue;
      drawBlock(
        ctx,
        xOf(i, size) * ts,
        yOf(i, size) * ts,
        ts,
        ch === TILE.SEALED ? 'sealed' : 'stone',
        i,
        1
      );
    }
    this.dirty = false;
  }

  private drawHeat(
    ctx: CanvasRenderingContext2D,
    i: number,
    x: number,
    y: number,
    ts: number
  ): void {
    const w = this.wear[i] ?? 0;
    if (w <= 0) return;
    const r = Math.min(1, w / Math.max(1, this.threshold));
    const [cr, cg, cb] = P.heat;
    ctx.fillStyle = `rgba(${cr},${cg},${cb},${0.1 + 0.48 * r})`;
    ctx.fillRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
    const prints = Math.min(4, Math.max(1, Math.ceil(r * 4)));
    for (let p = 0; p < prints; p++) {
      const ang =
        (tileNoise(i, p * 3 + 1) - 0.5) * 1.4 + (tileNoise(i, 99) > 0.5 ? 0 : Math.PI / 2);
      const cx = x + ts * (0.22 + 0.56 * tileNoise(i, p * 3 + 2));
      const cy = y + ts * (0.22 + 0.56 * tileNoise(i, p * 3 + 3));
      drawPrint(ctx, cx, cy, ts * 0.28, ang, p % 2 === 0, P.print);
    }
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  draw(now: number): void {
    const L = this.layout;
    if (!L) return;
    if (this.dirty) this.renderBase();
    const ctx = this.ctx;
    const ts = this.tileSize;
    const size = L.size;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssSize, this.cssSize);
    let sx = 0;
    let sy = 0;
    if (now < this.shake.until) {
      const k = (this.shake.until - now) / 400;
      sx = (Math.random() - 0.5) * this.shake.mag * k;
      sy = (Math.random() - 0.5) * this.shake.mag * k;
    } else this.shake.mag = 0;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.drawImage(this.base, 0, 0, this.cssSize, this.cssSize);

    // highlight (your path): a chalk line through the tiles, in walking order
    if (this.pathLine.length > 1) {
      const pts = this.pathLine;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(31, 21, 16, 0.45)';
      ctx.lineWidth = ts * 0.26;
      const trace = () => {
        ctx.beginPath();
        pts.forEach((i, k) => {
          const c = this.tileCenter(i);
          if (k === 0) ctx.moveTo(c.x, c.y);
          else ctx.lineTo(c.x, c.y);
        });
        ctx.stroke();
      };
      trace();
      ctx.strokeStyle = P.cream;
      ctx.lineWidth = ts * 0.12;
      ctx.setLineDash([ts * 0.22, ts * 0.18]);
      ctx.lineDashOffset = -now / 40;
      trace();
      ctx.restore();
    }

    // special tiles with animation
    const pulse = 0.5 + 0.5 * Math.sin(now / 420);
    for (const r of L.relics) {
      if (this.walk?.collected.has(r)) continue;
      if (isSolidCh(this.grid[r])) continue;
      const c = this.tileCenter(r);
      drawRelic(ctx, c.x, c.y - Math.sin(now / 500 + r) * ts * 0.04, ts, pulse);
    }
    for (let i = 0; i < size * size; i++) {
      const ch = this.grid[i];
      if (ch === TILE.KEY && !(this.walk?.hasKey ?? false)) {
        const c = this.tileCenter(i);
        drawKey(ctx, c.x, c.y, ts, pulse);
      } else if (ch === TILE.LOCK) {
        drawGate(ctx, xOf(i, size) * ts, yOf(i, size) * ts, ts, this.walk?.hasKey ?? false);
      }
    }

    // footsteps of the current walk
    if (this.walk) {
      for (const step of this.walk.trail) {
        const age = clamp01((now - step.t) / 180);
        const c = this.tileCenter(step.i);
        const [dx, dy] = DIR_DELTA[step.dir];
        const ang = Math.atan2(dy, dx) + Math.PI / 2;
        const s = ts * 0.34 * (0.6 + 0.4 * easeOutBack(age));
        drawPrint(ctx, c.x - dy * ts * 0.12, c.y + dx * ts * 0.12, s, ang, true, P.printFresh);
        drawPrint(ctx, c.x + dy * ts * 0.12, c.y - dx * ts * 0.12, s, ang, false, P.printFresh);
      }
    }

    this.drawGhosts(ctx, now, ts);
    this.drawFx(ctx, now, ts, size);

    if (this.walk) this.drawPlayer(ctx, now, ts);
    if (this.walk?.fog) this.drawFog(ctx, now, ts, size);

    if (this.selected >= 0) {
      ctx.strokeStyle = P.cream;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(
        xOf(this.selected, size) * ts + 1,
        yOf(this.selected, size) * ts + 1,
        ts - 2,
        ts - 2
      );
      ctx.setLineDash([]);
    }
    this.drawParticles(ctx, now);
    ctx.restore();
  }

  private drawFx(ctx: CanvasRenderingContext2D, now: number, ts: number, size: number): void {
    if (this.fx.length === 0) return;
    const done: Fx[] = [];
    for (const f of this.fx) {
      const t = (now - f.start) / f.dur;
      if (t < 0) continue;
      const x = xOf(f.i, size) * ts;
      const y = yOf(f.i, size) * ts;
      if (f.kind === 'cracked' || f.kind === 'sealed') {
        const crackT = clamp01(t / (f.kind === 'sealed' ? 0.32 : 0.9));
        drawCracks(ctx, x, y, ts, f.i, crackT);
      }
      if (f.kind === 'sealed' && t >= 0.32) {
        const rise = clamp01((t - 0.32) / 0.68);
        if (!this.hasBurst(f, 'rise')) {
          this.burst(x + ts / 2, y + ts / 2, ts, 14, P.brickTopHi);
          this.shakeBy(Math.max(3, ts * 0.2), 380);
        }
        drawBlock(ctx, x, y, ts, 'sealed', f.i, easeOutBack(rise));
      }
      if (f.kind === 'eroded') {
        const h = 1 - easeOut(clamp01(t));
        drawCracks(ctx, x, y, ts, f.i, 1);
        if (h > 0.01) drawBlock(ctx, x, y, ts, 'sealed', f.i, h);
        if (!this.hasBurst(f, 'erode')) this.burst(x + ts / 2, y + ts / 2, ts, 8, P.floorLo);
      }
      if (f.kind === 'cracked' && !this.hasBurst(f, 'crack')) {
        this.burst(x + ts / 2, y + ts / 2, ts, 6, P.floorLo);
        this.shakeBy(2, 200);
      }
      if (t >= 1) done.push(f);
    }
    if (done.length) {
      this.fx = this.fx.filter((f) => !done.includes(f));
      for (const f of done) if (!this.fx.some((o) => o.i === f.i)) this.animFrom.delete(f.i);
      this.dirty = true;
    }
  }

  private bursts = new WeakMap<Fx, Set<string>>();
  private hasBurst(f: Fx, tag: string): boolean {
    let s = this.bursts.get(f);
    if (!s) {
      s = new Set();
      this.bursts.set(f, s);
    }
    if (s.has(tag)) return true;
    s.add(tag);
    return false;
  }

  burst(x: number, y: number, ts: number, n: number, color: string): void {
    const now = performance.now();
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random()) * ts * 0.06;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - ts * 0.02,
        born: now,
        life: 500 + Math.random() * 500,
        r: ts * (0.05 + Math.random() * 0.08),
        color,
      });
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, now: number): void {
    if (this.particles.length === 0) return;
    this.particles = this.particles.filter((p) => now - p.born < p.life);
    for (const p of this.particles) {
      const t = (now - p.born) / p.life;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.04;
      p.vx *= 0.96;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawGhosts(ctx: CanvasRenderingContext2D, now: number, ts: number): void {
    if (this.ghosts.length === 0) return;
    for (const g of this.ghosts) {
      const prog = (now - g.start) / g.msPerTile;
      if (prog < 0) continue;
      const head = Math.floor(prog);
      for (let k = Math.max(1, head - 6); k <= Math.min(head, g.tiles.length - 1); k++) {
        const i = g.tiles[k] as number;
        const prev = g.tiles[k - 1] as number;
        const dir = dirBetween(prev, i, this.layout?.size ?? 1) ?? 'R';
        const [dx, dy] = DIR_DELTA[dir];
        const c = this.tileCenter(i);
        const fade = 1 - (prog - k) / 7;
        if (fade <= 0) continue;
        ctx.globalAlpha = Math.min(1, fade) * 0.7;
        drawPrint(
          ctx,
          c.x - dy * ts * 0.12,
          c.y + dx * ts * 0.12,
          ts * 0.3,
          Math.atan2(dy, dx) + Math.PI / 2,
          k % 2 === 0,
          P.ghost
        );
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, now: number, ts: number): void {
    const w = this.walk;
    if (!w) return;
    const t = clamp01((now - w.moveStart) / Math.max(1, w.moveDur));
    const a = this.tileCenter(w.prevPos);
    const b = this.tileCenter(w.pos);
    let x = a.x + (b.x - a.x) * easeOut(t);
    let y = a.y + (b.y - a.y) * easeOut(t) - Math.sin(t * Math.PI) * ts * 0.12;
    if (w.bump && now - w.bump.t < 160) {
      const k = Math.sin(((now - w.bump.t) / 160) * Math.PI) * ts * 0.18;
      const [dx, dy] = DIR_DELTA[w.bump.dir];
      x += dx * k;
      y += dy * k;
    }
    const r = ts * 0.36;
    ctx.fillStyle = 'rgba(20,10,5,0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.85, r * 0.85, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = P.terracotta;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (this.avatar && this.avatar.complete && this.avatar.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = P.cream;
      ctx.fill();
      const iw = this.avatar.naturalWidth;
      const ih = this.avatar.naturalHeight;
      const s = (r * 2.1) / Math.max(iw, ih);
      ctx.drawImage(this.avatar, x - (iw * s) / 2, y - (ih * s) / 2 + r * 0.25, iw * s, ih * s);
      ctx.restore();
    } else {
      ctx.fillStyle = P.cream;
      drawPrint(ctx, x - r * 0.22, y + r * 0.05, r * 0.95, -0.15, true, P.cream);
      drawPrint(ctx, x + r * 0.22, y - r * 0.12, r * 0.95, 0.15, false, P.cream);
    }
    ctx.strokeStyle = P.cream;
    ctx.lineWidth = Math.max(1.5, ts * 0.06);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawFog(ctx: CanvasRenderingContext2D, now: number, ts: number, size: number): void {
    const w = this.walk;
    if (!w) return;
    const t = clamp01((now - w.moveStart) / Math.max(1, w.moveDur));
    const a = this.tileCenter(w.prevPos);
    const b = this.tileCenter(w.pos);
    const px = (a.x + (b.x - a.x) * t) / ts - 0.5;
    const py = (a.y + (b.y - a.y) * t) / ts - 0.5;
    const [fr, fg, fb] = P.fog;
    for (let i = 0; i < size * size; i++) {
      const d = Math.hypot(xOf(i, size) - px, yOf(i, size) - py);
      const alpha = clamp01((d - 2.3) / 1.4) * 0.96;
      if (alpha <= 0) continue;
      ctx.fillStyle = `rgba(${fr},${fg},${fb},${alpha})`;
      ctx.fillRect(xOf(i, size) * ts - 0.5, yOf(i, size) * ts - 0.5, ts + 1, ts + 1);
    }
  }
}

// ── Tile painters ───────────────────────────────────────────────────────────

const drawFloor = (ctx: CanvasRenderingContext2D, x: number, y: number, ts: number, i: number) => {
  const n = tileNoise(i, 7);
  ctx.fillStyle = n < 0.33 ? P.floorLo : n < 0.75 ? P.floor : P.floorHi;
  ctx.fillRect(x, y, ts, ts);
  ctx.fillStyle = P.speck;
  for (let k = 0; k < 3; k++) {
    const sx = x + ts * tileNoise(i, 20 + k);
    const sy = y + ts * tileNoise(i, 40 + k);
    ctx.fillRect(sx, sy, Math.max(1, ts * 0.04), Math.max(1, ts * 0.04));
  }
  ctx.strokeStyle = P.grout;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
};

const drawBlock = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ts: number,
  kind: 'stone' | 'sealed',
  i: number,
  h: number
) => {
  if (h <= 0) return;
  const lift = ts * 0.22 * h;
  const topH = ts * h;
  const topY = y + ts - topH - lift;
  const sealed = kind === 'sealed';
  // front face
  ctx.fillStyle = sealed ? P.brickFront : P.stoneFront;
  ctx.fillRect(x, y + ts - lift, ts, lift);
  // top face
  ctx.fillStyle = sealed ? P.brickTop : P.stoneTop;
  ctx.fillRect(x, topY, ts, topH);
  ctx.fillStyle = sealed ? P.brickTopHi : P.stoneTopHi;
  ctx.fillRect(x, topY, ts, Math.max(1, ts * 0.07));
  if (sealed) {
    ctx.strokeStyle = P.brickLine;
    ctx.lineWidth = Math.max(1, ts * 0.04);
    ctx.beginPath();
    const rows = 3;
    for (let r = 1; r < rows; r++) {
      const ly = topY + (topH * r) / rows;
      ctx.moveTo(x, ly);
      ctx.lineTo(x + ts, ly);
    }
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0.5 : 0.25;
      for (let c = off; c < 1; c += 0.5) {
        ctx.moveTo(x + ts * c, topY + (topH * r) / rows);
        ctx.lineTo(x + ts * c, topY + (topH * (r + 1)) / rows);
      }
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = P.stoneSpeck;
    for (let k = 0; k < 2; k++) {
      const sx = x + ts * (0.15 + 0.7 * tileNoise(i, 60 + k));
      const sy = topY + topH * (0.25 + 0.6 * tileNoise(i, 80 + k));
      ctx.fillRect(sx, sy, Math.max(1, ts * 0.06), Math.max(1, ts * 0.05));
    }
  }
};

const drawCracks = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ts: number,
  i: number,
  t: number
) => {
  if (t <= 0) return;
  ctx.strokeStyle = P.crack;
  ctx.lineWidth = Math.max(1, ts * 0.055);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let c = 0; c < 2; c++) {
    const pts: [number, number][] = [];
    let px = 0.5 + (tileNoise(i, 100 + c) - 0.5) * 0.3;
    let py = 0.5 + (tileNoise(i, 110 + c) - 0.5) * 0.3;
    pts.push([px, py]);
    const ang0 = tileNoise(i, 120 + c) * Math.PI * 2;
    for (let s = 0; s < 3; s++) {
      const a = ang0 + (tileNoise(i, 130 + c * 5 + s) - 0.5) * 1.6;
      px = Math.max(0.05, Math.min(0.95, px + Math.cos(a) * 0.18));
      py = Math.max(0.05, Math.min(0.95, py + Math.sin(a) * 0.18));
      pts.push([px, py]);
    }
    const n = Math.max(1, Math.ceil(t * (pts.length - 1)));
    ctx.beginPath();
    ctx.moveTo(x + (pts[0]?.[0] ?? 0) * ts, y + (pts[0]?.[1] ?? 0) * ts);
    for (let s = 1; s <= n; s++) {
      const p = pts[s];
      if (p) ctx.lineTo(x + p[0] * ts, y + p[1] * ts);
    }
    ctx.stroke();
  }
};

const drawPrint = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  angle: number,
  left: boolean,
  color: string
) => {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  if (!left) ctx.scale(-1, 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.12, s * 0.17, s * 0.27, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-s * 0.03, s * 0.3, s * 0.12, s * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const drawArrow = (ctx: CanvasRenderingContext2D, x: number, y: number, ts: number, dir: Dir) => {
  const [dx, dy] = DIR_DELTA[dir];
  const cx = x + ts / 2;
  const cy = y + ts / 2;
  ctx.strokeStyle = '#7a4f30';
  ctx.lineWidth = Math.max(1.5, ts * 0.1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const off of [-0.16, 0.12]) {
    const tipX = cx + dx * ts * (0.12 + off);
    const tipY = cy + dy * ts * (0.12 + off);
    ctx.beginPath();
    ctx.moveTo(tipX - dx * ts * 0.18 - dy * ts * 0.2, tipY - dy * ts * 0.18 - dx * ts * 0.2);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX - dx * ts * 0.18 + dy * ts * 0.2, tipY - dy * ts * 0.18 + dx * ts * 0.2);
    ctx.stroke();
  }
};

const drawEntrance = (ctx: CanvasRenderingContext2D, x: number, y: number, ts: number) => {
  const cx = x + ts / 2;
  const cy = y + ts / 2;
  ctx.fillStyle = P.verdigrisDeep;
  ctx.beginPath();
  ctx.arc(cx, cy, ts * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = P.verdigris;
  ctx.lineWidth = Math.max(1.5, ts * 0.08);
  ctx.stroke();
  // sun rays
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ctx.moveTo(cx + Math.cos(a) * ts * 0.12, cy + Math.sin(a) * ts * 0.12);
    ctx.lineTo(cx + Math.cos(a) * ts * 0.24, cy + Math.sin(a) * ts * 0.24);
  }
  ctx.stroke();
};

const drawExit = (ctx: CanvasRenderingContext2D, x: number, y: number, ts: number) => {
  const m = ts * 0.12;
  ctx.fillStyle = '#1b110c';
  ctx.fillRect(x + m, y + m, ts - 2 * m, ts - 2 * m);
  const steps = 3;
  for (let s = 0; s < steps; s++) {
    ctx.fillStyle = s === 0 ? '#7d6650' : s === 1 ? '#5c4a3a' : '#3d3027';
    const h = (ts - 2 * m) / steps;
    ctx.fillRect(x + m, y + m + s * h, ts - 2 * m, h * 0.55);
  }
  ctx.strokeStyle = P.gold;
  ctx.lineWidth = Math.max(1.5, ts * 0.07);
  ctx.strokeRect(x + m, y + m, ts - 2 * m, ts - 2 * m);
};

const drawRelic = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ts: number,
  pulse: number
) => {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, ts * 0.55);
  g.addColorStop(0, `rgba(240, 190, 90, ${0.35 + 0.25 * pulse})`);
  g.addColorStop(1, 'rgba(240, 190, 90, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - ts * 0.6, cy - ts * 0.6, ts * 1.2, ts * 1.2);
  // amphora
  ctx.fillStyle = P.gold;
  ctx.strokeStyle = P.goldDeep;
  ctx.lineWidth = Math.max(1, ts * 0.05);
  ctx.beginPath();
  ctx.ellipse(cx, cy + ts * 0.06, ts * 0.17, ts * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(cx - ts * 0.06, cy - ts * 0.24, ts * 0.12, ts * 0.14);
  ctx.strokeRect(cx - ts * 0.06, cy - ts * 0.24, ts * 0.12, ts * 0.14);
  ctx.beginPath();
  ctx.moveTo(cx - ts * 0.11, cy - ts * 0.25);
  ctx.lineTo(cx + ts * 0.11, cy - ts * 0.25);
  ctx.stroke();
  ctx.strokeStyle = P.goldDeep;
  ctx.beginPath();
  ctx.moveTo(cx - ts * 0.13, cy + ts * 0.04);
  ctx.lineTo(cx + ts * 0.13, cy + ts * 0.04);
  ctx.stroke();
};

const drawKey = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ts: number,
  pulse: number
) => {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.6 + pulse * 0.15);
  ctx.strokeStyle = P.gold;
  ctx.lineWidth = Math.max(1.5, ts * 0.08);
  ctx.beginPath();
  ctx.arc(-ts * 0.14, 0, ts * 0.11, 0, Math.PI * 2);
  ctx.moveTo(-ts * 0.03, 0);
  ctx.lineTo(ts * 0.26, 0);
  ctx.moveTo(ts * 0.18, 0);
  ctx.lineTo(ts * 0.18, ts * 0.09);
  ctx.moveTo(ts * 0.25, 0);
  ctx.lineTo(ts * 0.25, ts * 0.11);
  ctx.stroke();
  ctx.restore();
};

const drawGate = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ts: number,
  open: boolean
) => {
  ctx.globalAlpha = open ? 0.3 : 1;
  ctx.fillStyle = '#6b4a22';
  ctx.fillRect(x + ts * 0.08, y + ts * 0.06, ts * 0.84, ts * 0.1);
  ctx.strokeStyle = '#c08a3e';
  ctx.lineWidth = Math.max(1.5, ts * 0.07);
  ctx.beginPath();
  for (let b = 0; b < 4; b++) {
    const bx = x + ts * (0.2 + b * 0.2);
    ctx.moveTo(bx, y + ts * 0.12);
    ctx.lineTo(bx, y + ts * 0.92);
  }
  ctx.moveTo(x + ts * 0.12, y + ts * 0.55);
  ctx.lineTo(x + ts * 0.88, y + ts * 0.55);
  ctx.stroke();
  ctx.globalAlpha = 1;
};
