import { botRun } from './bots';
import { DAY_MS, dayStartMs, MINUTE_MS } from './dates';
import { generateDay } from './maze';
import { minCost } from './path';
import {
  applyErosion,
  applyWear,
  collapseThreshold,
  DEFAULT_TUNING,
  resolveCollapses,
  stepLimitFor,
  type Tuning,
} from './rules';
import { replayRun } from './run';
import { countTiles, type Layout, TILE } from './tiles';

export type SimSeal = { by: string; at: number };

export type SimDay = {
  layout: Layout;
  grid: string;
  wear: number[];
  sealed: Map<number, SimSeal>;
  players: number;
  initialMinCost: number;
  finalMinCost: number;
  maxSealed: number;
  sealedEvents: number;
  crackedEvents: number;
  erodedEvents: number;
};

/**
 * Plays a whole day with bots, spreading the runs over `spreadMs`.
 * Pure: used by the tuning script, the tests and the demo-archive builder.
 */
export const simulateDay = (
  day: string,
  players: number,
  opts: { tuning?: Tuning; startMs?: number; spreadMs?: number; names?: (n: number) => string } = {}
): SimDay => {
  const tuning = opts.tuning ?? DEFAULT_TUNING;
  const startMs = opts.startMs ?? dayStartMs(day);
  const spread = opts.spreadMs ?? DAY_MS - MINUTE_MS;
  const { layout, grid: g0 } = generateDay(day);
  let grid = g0;
  let wear = new Array<number>(grid.length).fill(0);
  const sealed = new Map<number, SimSeal>();
  const initialMinCost = minCost(grid, layout.size, layout.start, layout.exit) ?? 0;
  let maxSealed = 0;
  let sealedEvents = 0;
  let crackedEvents = 0;
  let erodedEvents = 0;
  for (let p = 0; p < players; p++) {
    const now = startMs + Math.floor((spread * p) / Math.max(1, players));
    const eroded = applyErosion(
      grid,
      wear,
      new Map([...sealed].map(([i, s]) => [i, s.at])),
      now,
      tuning
    );
    grid = eroded.grid;
    wear = eroded.wear;
    for (const e of eroded.events) sealed.delete(e.i);
    erodedEvents += eroded.events.length;

    const bot = botRun(grid, wear, layout, `${day}:bot:${p}`);
    if (!bot) continue;
    const mc = minCost(grid, layout.size, layout.start, layout.exit) ?? 0;
    const rep = replayRun(grid, layout, bot.moves, stepLimitFor(mc));
    if (!rep.ok) continue;
    wear = applyWear(wear, rep.tiles);
    const res = resolveCollapses(grid, wear, layout, collapseThreshold(p + 1, tuning));
    grid = res.grid;
    for (const e of res.events) {
      if (e.kind === 'sealed') {
        sealed.set(e.i, { by: opts.names ? opts.names(p) : `bot${p}`, at: now });
        sealedEvents++;
      } else crackedEvents++;
    }
    maxSealed = Math.max(maxSealed, countTiles(grid, TILE.SEALED));
  }
  return {
    layout,
    grid,
    wear,
    sealed,
    players,
    initialMinCost,
    finalMinCost: minCost(grid, layout.size, layout.start, layout.exit) ?? -1,
    maxSealed,
    sealedEvents,
    crackedEvents,
    erodedEvents,
  };
};
