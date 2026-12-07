import { eraMultiplier, RUN_RULES } from './rules';
import { type Dir, type Layout, neighbor, stepCost, TILE } from './tiles';

export type Replay =
  | {
      ok: true;
      cost: number;
      /** Every tile visited in order, starting with the entrance. */
      tiles: number[];
      relics: number[];
    }
  | { ok: false; reason: string };

const VALID = /^[UDLR]*$/;

/**
 * Replay a move string on the grid snapshot the run started with.
 * The server uses this to validate submissions; the client uses it for practice.
 */
export const replayRun = (
  grid: string,
  layout: Layout,
  moves: string,
  stepLimit: number
): Replay => {
  if (!VALID.test(moves)) return { ok: false, reason: 'Invalid moves' };
  const { size, start, exit } = layout;
  let pos = start;
  let cost = 0;
  let hasKey = grid[start] === TILE.KEY;
  const tiles = [start];
  const relics = new Set<number>();
  for (let m = 0; m < moves.length; m++) {
    if (pos === exit) return { ok: false, reason: 'Moves after the exit' };
    const dir = moves[m] as Dir;
    const c = stepCost(grid, size, pos, dir, hasKey);
    if (c === null) return { ok: false, reason: `Blocked move #${m + 1}` };
    pos = neighbor(pos, dir, size);
    cost += c;
    if (cost > stepLimit) return { ok: false, reason: 'Step limit exceeded' };
    if (grid[pos] === TILE.KEY) hasKey = true;
    if (layout.relics.includes(pos)) relics.add(pos);
    tiles.push(pos);
  }
  if (pos !== exit) return { ok: false, reason: 'Did not reach the exit' };
  return { ok: true, cost, tiles, relics: [...relics] };
};

export type ScoreBreakdown = {
  base: number;
  efficiency: number;
  rarity: number;
  relics: number;
  era: number;
  total: number;
};

export const scoreRun = (opts: {
  cost: number;
  minCost: number;
  tiles: readonly number[];
  wearAtStart: readonly number[];
  relicCount: number;
  sealedFraction: number;
}): ScoreBreakdown => {
  const base = 1000;
  const efficiency = Math.round(
    RUN_RULES.maxEfficiency * Math.min(1, opts.minCost / Math.max(1, opts.cost))
  );
  let rarity = 0;
  for (const t of new Set(opts.tiles))
    rarity += RUN_RULES.rarityPerTile / (1 + (opts.wearAtStart[t] ?? 0));
  rarity = Math.round(rarity);
  const relics = opts.relicCount * RUN_RULES.relicBonus;
  const era = eraMultiplier(opts.sealedFraction);
  const total = Math.round((base + efficiency + rarity + relics) * era);
  return { base, efficiency, rarity, relics, era, total };
};

/** Tiles nobody had stepped on before this run. */
export const countFreshTiles = (
  tiles: readonly number[],
  wearAtStart: readonly number[]
): number => {
  let n = 0;
  for (const t of new Set(tiles)) if ((wearAtStart[t] ?? 0) === 0) n++;
  return n;
};
