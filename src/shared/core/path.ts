import { DIR_LIST, type Dir, neighbor, stepCost, TILE } from './tiles';

/**
 * Dijkstra over (tile, hasKey) states. The key state matters on "keys" days
 * where a lock tile only opens once the key tile has been visited.
 */

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    const k = this.keys;
    const v = this.vals;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((k[p] as number) <= key) break;
      k[i] = k[p] as number;
      v[i] = v[p] as number;
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const k = this.keys;
    const v = this.vals;
    const top = v[0] as number;
    const lastK = k.pop() as number;
    const lastV = v.pop() as number;
    if (k.length > 0) {
      let i = 0;
      const n = k.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        let mk = lastK;
        if (l < n && (k[l] as number) < mk) {
          m = l;
          mk = k[l] as number;
        }
        if (r < n && (k[r] as number) < mk) {
          m = r;
        }
        if (m === i) break;
        k[i] = k[m] as number;
        v[i] = v[m] as number;
        i = m;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

export type PathResult = {
  cost: number;
  /** Tiles from start to goal inclusive. */
  tiles: number[];
  moves: Dir[];
  endsWithKey: boolean;
};

export type WeightFn = (to: number, baseCost: number) => number;

/**
 * Lowest-cost route from `start` to any tile in `goals`.
 * `weight` lets bots add noise or preferences on top of the real step cost.
 */
export const findPath = (
  grid: string,
  size: number,
  start: number,
  goals: number | ReadonlySet<number>,
  opts: { hasKey?: boolean; weight?: WeightFn } = {}
): PathResult | null => {
  const n = size * size;
  const isGoal =
    typeof goals === 'number' ? (i: number) => i === goals : (i: number) => goals.has(i);
  const dist = new Float64Array(n * 2).fill(Infinity);
  const real = new Float64Array(n * 2).fill(Infinity);
  const prev = new Int32Array(n * 2).fill(-1);
  const startKey = opts.hasKey || grid[start] === TILE.KEY ? 1 : 0;
  const s0 = start * 2 + startKey;
  dist[s0] = 0;
  real[s0] = 0;
  const heap = new MinHeap();
  heap.push(0, s0);
  while (heap.size > 0) {
    const s = heap.pop();
    const tile = s >> 1;
    const key = s & 1;
    if (isGoal(tile)) {
      const tiles: number[] = [];
      let cur = s;
      while (cur !== -1) {
        tiles.push(cur >> 1);
        cur = prev[cur] as number;
      }
      tiles.reverse();
      const moves: Dir[] = [];
      for (let i = 1; i < tiles.length; i++) {
        const a = tiles[i - 1] as number;
        const b = tiles[i] as number;
        for (const d of DIR_LIST) if (neighbor(a, d, size) === b) moves.push(d);
      }
      return { cost: real[s] as number, tiles, moves, endsWithKey: key === 1 };
    }
    const ds = dist[s] as number;
    for (const d of DIR_LIST) {
      const c = stepCost(grid, size, tile, d, key === 1);
      if (c === null) continue;
      const to = neighbor(tile, d, size);
      const nk = key === 1 || grid[to] === TILE.KEY ? 1 : 0;
      const ns = to * 2 + nk;
      const w = opts.weight ? opts.weight(to, c) : c;
      const nd = ds + w;
      if (nd < (dist[ns] as number)) {
        dist[ns] = nd;
        real[ns] = (real[s] as number) + c;
        prev[ns] = s;
        heap.push(nd, ns);
      }
    }
  }
  return null;
};

export const minCost = (grid: string, size: number, start: number, exit: number): number | null =>
  findPath(grid, size, start, exit)?.cost ?? null;

export const isSolvable = (grid: string, size: number, start: number, exit: number): boolean =>
  findPath(grid, size, start, exit) !== null;

/** BFS step distance (ignores costs, keys and arrows) from a set of sources over non-solid tiles. */
export const floodDistance = (
  grid: string,
  size: number,
  sources: readonly number[]
): Int32Array => {
  const dist = new Int32Array(size * size).fill(-1);
  const queue: number[] = [];
  for (const s of sources) {
    dist[s] = 0;
    queue.push(s);
  }
  for (let h = 0; h < queue.length; h++) {
    const cur = queue[h] as number;
    for (const d of DIR_LIST) {
      const nb = neighbor(cur, d, size);
      if (nb < 0 || dist[nb] !== -1) continue;
      const ch = grid[nb];
      if (ch === TILE.STONE || ch === TILE.SEALED) continue;
      dist[nb] = (dist[cur] as number) + 1;
      queue.push(nb);
    }
  }
  return dist;
};
