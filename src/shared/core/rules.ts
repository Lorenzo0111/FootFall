import { HOUR_MS } from './dates';
import { isProtected } from './maze';
import { isSolvable } from './path';
import { countTiles, type Layout, setTile, TILE } from './tiles';

export type Tuning = {
  /** Collapse threshold = max(minThreshold, ceil(k · √players)). */
  k: number;
  minThreshold: number;
  /** Sealed walls older than this crumble back into cracked floor. 0 disables erosion. */
  erosionHours: number;
};

export const DEFAULT_TUNING: Tuning = { k: 1.5, minThreshold: 3, erosionHours: 6 };

export const RUN_RULES = {
  stepLimitFactor: 3,
  /** Anti-bot: a human can't make more than ~15 moves a second. */
  minMsPerMove: 60,
  relicBonus: 100,
  maxEfficiency: 300,
  rarityPerTile: 20,
  maxEra: 0.5,
} as const;

export const collapseThreshold = (players: number, t: Tuning = DEFAULT_TUNING): number =>
  Math.max(t.minThreshold, Math.ceil(t.k * Math.sqrt(Math.max(0, players))));

export const stepLimitFor = (minCost: number): number =>
  Math.max(12, Math.ceil(minCost * RUN_RULES.stepLimitFactor));

export const sealedFraction = (grid: string, layout: Layout): number =>
  layout.collapsible > 0 ? countTiles(grid, TILE.SEALED) / layout.collapsible : 0;

export const eraMultiplier = (fraction: number): number =>
  1 + Math.min(RUN_RULES.maxEra, Math.round(fraction * 2 * 100) / 100);

export type TileEvent = { i: number; kind: 'sealed' | 'cracked' | 'eroded' };

/** Add one wear to each distinct tile of a run. */
export const applyWear = (wear: number[], tiles: readonly number[]): number[] => {
  const out = wear.slice();
  for (const t of new Set(tiles)) out[t] = (out[t] ?? 0) + 1;
  return out;
};

/**
 * Turn worn-out tiles into walls, most-worn first. Before sealing a tile we
 * check the maze stays solvable; if it would not, the tile cracks instead
 * (still walkable, costs 2 steps). This guarantees the maze is always solvable.
 */
export const resolveCollapses = (
  grid: string,
  wear: readonly number[],
  layout: Layout,
  threshold: number
): { grid: string; events: TileEvent[] } => {
  const { size, start, exit } = layout;
  const candidates: number[] = [];
  for (let i = 0; i < grid.length; i++) {
    const ch = grid[i];
    if (
      (ch === TILE.OPEN || ch === TILE.CRACKED) &&
      (wear[i] ?? 0) >= threshold &&
      !isProtected(layout, grid, i)
    ) {
      candidates.push(i);
    }
  }
  candidates.sort((a, b) => (wear[b] ?? 0) - (wear[a] ?? 0) || a - b);
  const events: TileEvent[] = [];
  let g = grid;
  for (const i of candidates) {
    const tryWall = setTile(g, i, TILE.SEALED);
    if (isSolvable(tryWall, size, start, exit)) {
      g = tryWall;
      events.push({ i, kind: 'sealed' });
    } else if (g[i] === TILE.OPEN) {
      g = setTile(g, i, TILE.CRACKED);
      events.push({ i, kind: 'cracked' });
    }
  }
  return { grid: g, events };
};

/** Old walls crumble back to cracked floor, with their wear reset. */
export const applyErosion = (
  grid: string,
  wear: readonly number[],
  sealedAt: ReadonlyMap<number, number>,
  now: number,
  t: Tuning = DEFAULT_TUNING
): { grid: string; wear: number[]; events: TileEvent[] } => {
  const out = wear.slice();
  if (t.erosionHours <= 0) return { grid, wear: out, events: [] };
  const maxAge = t.erosionHours * HOUR_MS;
  let g = grid;
  const events: TileEvent[] = [];
  for (const [i, at] of sealedAt) {
    if (g[i] === TILE.SEALED && now - at >= maxAge) {
      g = setTile(g, i, TILE.CRACKED);
      out[i] = 0;
      events.push({ i, kind: 'eroded' });
    }
  }
  return { grid: g, wear: out, events };
};
