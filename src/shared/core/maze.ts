import { modifierFor } from './dates';
import { findPath, floodDistance, isSolvable } from './path';
import { createRng, type Rng } from './rng';
import { ARROW_OF, DIR_LIST, type Dir, idx, type Layout, neighbor, TILE, xOf, yOf } from './tiles';

export const GEN = {
  /** Share of dead ends that get knocked through (braiding). */
  braid: 0.6,
  /** Extra random loops, as a fraction of the maze side length. */
  loops: 0.6,
  relics: 3,
  arrows: 8,
} as const;

export type GeneratedDay = { layout: Layout; grid: string };

const isRoom = (i: number, size: number): boolean =>
  xOf(i, size) % 2 === 1 && yOf(i, size) % 2 === 1;
const isInterior = (i: number, size: number): boolean => {
  const x = xOf(i, size);
  const y = yOf(i, size);
  return x > 0 && y > 0 && x < size - 1 && y < size - 1;
};
/** Wall tile sitting between two rooms (not a pillar, not the border). */
const isConnector = (i: number, size: number): boolean =>
  isInterior(i, size) && (xOf(i, size) + yOf(i, size)) % 2 === 1;

const openNeighbors = (g: string[], i: number, size: number): number[] =>
  DIR_LIST.map((d) => neighbor(i, d, size)).filter((n) => n >= 0 && g[n] !== TILE.STONE);

const carve = (g: string[], size: number, rng: Rng, start: number): void => {
  const visited = new Uint8Array(size * size);
  const stack = [start];
  visited[start] = 1;
  g[start] = TILE.OPEN;
  while (stack.length > 0) {
    const cur = stack[stack.length - 1] as number;
    const options: { wall: number; room: number }[] = [];
    for (const d of DIR_LIST) {
      const wall = neighbor(cur, d, size);
      if (wall < 0) continue;
      const room = neighbor(wall, d, size);
      if (room < 0 || !isInterior(room, size) || visited[room]) continue;
      options.push({ wall, room });
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const { wall, room } = rng.pick(options);
    g[wall] = TILE.OPEN;
    g[room] = TILE.OPEN;
    visited[room] = 1;
    stack.push(room);
  }
};

const braid = (g: string[], size: number, rng: Rng, protect: ReadonlySet<number>): void => {
  const deadEnds: number[] = [];
  for (let i = 0; i < g.length; i++) {
    if (isRoom(i, size) && g[i] === TILE.OPEN && openNeighbors(g, i, size).length === 1)
      deadEnds.push(i);
  }
  rng.shuffle(deadEnds);
  for (const de of deadEnds) {
    if (openNeighbors(g, de, size).length !== 1) continue; // already fixed by a neighbour
    if (protect.has(de) || !rng.chance(GEN.braid)) continue;
    const walls: number[] = [];
    for (const d of DIR_LIST) {
      const w = neighbor(de, d, size);
      if (w < 0 || g[w] !== TILE.STONE || !isConnector(w, size)) continue;
      const beyond = neighbor(w, d, size);
      if (beyond >= 0 && g[beyond] === TILE.OPEN) walls.push(w);
    }
    if (walls.length > 0) g[rng.pick(walls)] = TILE.OPEN;
  }
  // A few extra loops in the open, so there is rarely a single obvious corridor.
  let loops = Math.round(size * GEN.loops);
  for (let tries = 0; loops > 0 && tries < 500; tries++) {
    const i = rng.int(g.length);
    if (!isConnector(i, size) || g[i] !== TILE.STONE) continue;
    const horizontal = yOf(i, size) % 2 === 1;
    const a = neighbor(i, horizontal ? 'L' : 'U', size);
    const b = neighbor(i, horizontal ? 'R' : 'D', size);
    if (g[a] === TILE.OPEN && g[b] === TILE.OPEN) {
      g[i] = TILE.OPEN;
      loops--;
    }
  }
};

const pickRelics = (
  grid: string,
  size: number,
  rng: Rng,
  start: number,
  exit: number,
  blocked: ReadonlySet<number>
): number[] => {
  const main = findPath(grid, size, start, exit);
  const fromPath = floodDistance(grid, size, main ? main.tiles : [start]);
  const candidates: { i: number; w: number }[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (!isRoom(i, size) || grid[i] !== TILE.OPEN || blocked.has(i)) continue;
    const d = fromPath[i] as number;
    if (d < 1) continue;
    candidates.push({ i, w: d + rng.next() * 3 });
  }
  candidates.sort((p, q) => q.w - p.w);
  const relics: number[] = [];
  for (const minGap of [Math.floor(size / 2.5), Math.floor(size / 4), 0]) {
    for (const c of candidates) {
      if (relics.length >= GEN.relics) break;
      if (relics.includes(c.i)) continue;
      const far = relics.every(
        (r) =>
          Math.abs(xOf(r, size) - xOf(c.i, size)) + Math.abs(yOf(r, size) - yOf(c.i, size)) >=
          minGap
      );
      if (far) relics.push(c.i);
    }
  }
  return relics;
};

const addArrows = (
  g: string[],
  size: number,
  rng: Rng,
  start: number,
  exit: number,
  protect: ReadonlySet<number>
) => {
  const connectors: number[] = [];
  for (let i = 0; i < g.length; i++) {
    if (isConnector(i, size) && g[i] === TILE.OPEN && !protect.has(i)) connectors.push(i);
  }
  rng.shuffle(connectors);
  let placed = 0;
  for (const c of connectors) {
    if (placed >= GEN.arrows) break;
    const horizontal = yOf(c, size) % 2 === 1;
    const dirs: Dir[] = horizontal ? ['L', 'R'] : ['U', 'D'];
    if (rng.chance(0.5)) dirs.reverse();
    for (const d of dirs) {
      g[c] = ARROW_OF[d];
      if (isSolvable(g.join(''), size, start, exit)) {
        placed++;
        break;
      }
      g[c] = TILE.OPEN;
    }
  }
};

const addKeyAndGate = (
  g: string[],
  size: number,
  rng: Rng,
  start: number,
  exit: number,
  protect: Set<number>
) => {
  // Seal the exit chamber so its only way in is a gate.
  const entries = DIR_LIST.map((d) => neighbor(exit, d, size)).filter(
    (n) => n >= 0 && g[n] === TILE.OPEN
  );
  const gate = rng.pick(entries);
  for (const e of entries) if (e !== gate) g[e] = TILE.STONE;
  g[gate] = TILE.LOCK;
  const grid = g.join('');
  // The key goes somewhere far from both the entrance and the gate.
  const fromStart = floodDistance(grid, size, [start]);
  const fromGate = floodDistance(grid, size, [gate]);
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < g.length; i++) {
    if (!isRoom(i, size) || g[i] !== TILE.OPEN || protect.has(i)) continue;
    const a = fromStart[i] as number;
    const b = fromGate[i] as number;
    if (a < 0 || b < 0) continue;
    const s = Math.min(a, b) * 2 + a + b + rng.next() * 4;
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  }
  if (best >= 0) g[best] = TILE.KEY;
};

/** Build the day's maze. Pure and deterministic: the same day always gives the same maze. */
export const generateDay = (day: string): GeneratedDay => {
  const modifier = modifierFor(day);
  const size = modifier === 'grand' ? 19 : 15;
  const rng = createRng(`footfall:${day}`);
  const g = new Array<string>(size * size).fill(TILE.STONE);
  const start = idx(1, size - 2, size);
  const exit = idx(size - 2, 1, size);
  carve(g, size, rng, start);

  const protect = new Set<number>([start, exit]);
  braid(g, size, rng, new Set());

  if (modifier === 'keys') addKeyAndGate(g, size, rng, start, exit, protect);
  for (const p of [start, exit]) for (const d of DIR_LIST) protect.add(neighbor(p, d, size));
  if (modifier === 'oneway') addArrows(g, size, rng, start, exit, protect);

  const grid = g.join('');
  const blocked = new Set<number>(protect);
  for (let i = 0; i < grid.length; i++) if (grid[i] !== TILE.OPEN) blocked.add(i);
  const relics = pickRelics(grid, size, rng, start, exit, blocked);

  const layout: Layout = { day, size, start, exit, relics, modifier, collapsible: 0 };
  let collapsible = 0;
  for (let i = 0; i < grid.length; i++)
    if (grid[i] === TILE.OPEN && !isProtected(layout, grid, i)) collapsible++;
  layout.collapsible = collapsible;
  return { layout, grid };
};

/** Tiles that never wear into walls: entrance, exit, their doorways, relics and special tiles. */
export const isProtected = (layout: Layout, grid: string, i: number): boolean => {
  const { start, exit, size } = layout;
  if (i === start || i === exit || layout.relics.includes(i)) return true;
  const ch = grid[i];
  if (ch !== TILE.OPEN && ch !== TILE.CRACKED && ch !== TILE.SEALED) return true;
  for (const d of DIR_LIST) {
    if (neighbor(start, d, size) === i || neighbor(exit, d, size) === i) return true;
  }
  return false;
};
