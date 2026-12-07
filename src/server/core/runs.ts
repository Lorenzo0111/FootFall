import { realtime, redis } from '@devvit/web/server';
import type {
  LiveUpdate,
  RunResult,
  SealInfo,
  StartResponse,
  SubmitResponse,
  TileEventMsg,
} from '../../shared/api';
import { botRun } from '../../shared/core/bots';
import { dayKey, weekKey } from '../../shared/core/dates';
import { minCost } from '../../shared/core/path';
import { GHOST } from '../../shared/core/players';
import {
  applyErosion,
  applyWear,
  collapseThreshold,
  resolveCollapses,
  RUN_RULES,
  sealedFraction,
  stepLimitFor,
  type Tuning,
} from '../../shared/core/rules';
import { countFreshTiles, replayRun, scoreRun } from '../../shared/core/run';
import { decodeWear, encodeWear, type Layout } from '../../shared/core/tiles';
import { loadOrCreate, parseSealed, sealedTimes, viewOf } from './day';
import { channelFor, K } from './keys';
import { getTuning } from './settings';
import { recordRun } from './users';

export class UserError extends Error {}

type Snapshot = StartResponse & { version: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lock the grid the player sees right now; a collapse during their walk won't block them. */
export const startRun = async (day: string, username: string): Promise<StartResponse> => {
  if (day !== dayKey()) throw new UserError('This maze has fossilized. Walk today’s maze instead!');
  if (await redis.hGet(K.runs(day), username))
    throw new UserError('You already walked today’s maze.');
  const existing = await redis.hGet(K.starts(day), username);
  if (existing) return JSON.parse(existing) as Snapshot;

  const [rec, tuning] = await Promise.all([loadOrCreate(day), getTuning()]);
  const view = viewOf(rec, tuning);
  const mc = minCost(view.grid, rec.layout.size, rec.layout.start, rec.layout.exit) ?? 0;
  const snap: Snapshot = {
    grid: view.grid,
    wear: view.wear,
    minCost: mc,
    stepLimit: stepLimitFor(mc),
    startedAt: Date.now(),
    sealedFraction: sealedFraction(view.grid, rec.layout),
    version: rec.version,
  };
  await redis.hSetNX(K.starts(day), username, JSON.stringify(snap));
  const stored = await redis.hGet(K.starts(day), username);
  return stored ? (JSON.parse(stored) as Snapshot) : snap;
};

type WalkerResult = { tiles: number[]; by: string; ghost: boolean };

type Mutation = {
  grid: string;
  wear: number[];
  players: number;
  ghosts: number;
  version: number;
  threshold: number;
  events: TileEventMsg[];
  sealedAdd: Record<string, SealInfo>;
  sealedDel: string[];
  sealedBy: Map<string, number>;
};

/**
 * The critical section. Under an optimistic Redis transaction (WATCH/MULTI/EXEC):
 * erode old walls, add wear for each walker, collapse worn tiles (keeping the
 * maze solvable), and persist. Retries with backoff on conflicts.
 */
const mutateDay = async (
  day: string,
  walkersFor: (grid: string, wear: number[], layout: Layout) => WalkerResult[],
  extra: {
    guard?: () => Promise<string | null>;
    queue?: (tx: Awaited<ReturnType<typeof redis.watch>>, m: Mutation) => Promise<void>;
  } = {}
): Promise<Mutation & { layout: Layout }> => {
  const tuning: Tuning = await getTuning();
  for (let attempt = 0; attempt < 8; attempt++) {
    const tx = await redis.watch(K.grid(day), K.wear(day), K.meta(day), K.runs(day));
    const [meta, grid0, wearRaw, sealedRaw] = await Promise.all([
      redis.hGetAll(K.meta(day)),
      redis.get(K.grid(day)),
      redis.get(K.wear(day)),
      redis.hGetAll(K.sealed(day)),
    ]);
    if (!meta.layout || !grid0) {
      await tx.unwatch();
      throw new UserError('Maze not found');
    }
    const blocked = extra.guard ? await extra.guard() : null;
    if (blocked) {
      await tx.unwatch();
      throw new UserError(blocked);
    }
    const layout = JSON.parse(meta.layout) as Layout;
    const sealedMap = parseSealed(sealedRaw);
    const now = Date.now();

    const er = applyErosion(
      grid0,
      decodeWear(wearRaw, grid0.length),
      sealedTimes(sealedMap),
      now,
      tuning
    );
    let grid = er.grid;
    let wear = er.wear;
    const events: TileEventMsg[] = er.events.map((e) => ({
      ...e,
      by: sealedMap[String(e.i)]?.by ?? '',
      at: now,
    }));
    const sealedDel = er.events.map((e) => String(e.i));
    const sealedAdd: Record<string, SealInfo> = {};
    const sealedBy = new Map<string, number>();
    let players = Number(meta.players ?? 0);
    let ghosts = Number(meta.ghosts ?? 0);
    let threshold = collapseThreshold(players + ghosts, tuning);

    for (const w of walkersFor(grid, wear, layout)) {
      if (w.ghost) ghosts++;
      else players++;
      wear = applyWear(wear, w.tiles);
      threshold = collapseThreshold(players + ghosts, tuning);
      const res = resolveCollapses(grid, wear, layout, threshold);
      grid = res.grid;
      for (const e of res.events) {
        events.push({ ...e, by: w.by, at: now });
        if (e.kind === 'sealed') {
          sealedAdd[String(e.i)] = { by: w.by, at: now, ghost: w.ghost };
          sealedBy.set(w.by, (sealedBy.get(w.by) ?? 0) + 1);
        }
      }
    }
    const version = Number(meta.version ?? 0) + 1;
    const m: Mutation = {
      grid,
      wear,
      players,
      ghosts,
      version,
      threshold,
      events,
      sealedAdd,
      sealedDel,
      sealedBy,
    };

    await tx.multi();
    await tx.set(K.grid(day), grid);
    await tx.set(K.wear(day), encodeWear(wear));
    await tx.hSet(K.meta(day), {
      players: String(players),
      ghosts: String(ghosts),
      version: String(version),
    });
    if (sealedDel.length) await tx.hDel(K.sealed(day), sealedDel);
    if (Object.keys(sealedAdd).length) {
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(sealedAdd)) fields[k] = JSON.stringify(v);
      await tx.hSet(K.sealed(day), fields);
    }
    for (const [name, n] of sealedBy) await tx.zIncrBy(K.sealers(day), name, n);
    if (extra.queue) await extra.queue(tx, m);
    let ok = false;
    try {
      const res = await tx.exec();
      ok = Array.isArray(res) && res.length > 0;
    } catch (e) {
      console.warn(`Footfall: tx conflict on ${day} (attempt ${attempt + 1})`, e);
    }
    if (ok) return { ...m, layout };
    await sleep(40 * 2 ** attempt + Math.random() * 60);
  }
  throw new Error('The maze is very busy right now, please try again.');
};

const broadcast = async (day: string, m: Mutation): Promise<LiveUpdate> => {
  const update: LiveUpdate = {
    type: 'update',
    day,
    version: m.version,
    grid: m.grid,
    wear: m.wear,
    players: m.players,
    ghosts: m.ghosts,
    threshold: m.threshold,
    events: m.events,
    sealed: m.sealedAdd,
  };
  try {
    await realtime.send(channelFor(day), update);
  } catch (e) {
    console.warn('Footfall: realtime send failed', e);
  }
  return update;
};

export const rankOf = async (key: string, member: string): Promise<number | null> => {
  const [r, card] = await Promise.all([redis.zRank(key, member), redis.zCard(key)]);
  return r === undefined ? null : card - r;
};

export const submitRun = async (
  day: string,
  username: string,
  moves: string,
  durationMs: number
): Promise<SubmitResponse> => {
  if (day !== dayKey())
    throw new UserError(
      'This maze fossilized while you were walking. Your run was kept as practice.'
    );
  const snapRaw = await redis.hGet(K.starts(day), username);
  if (!snapRaw) throw new UserError('Start your walk first.');
  const snap = JSON.parse(snapRaw) as Snapshot;
  const elapsed = Date.now() - snap.startedAt;
  const minMs = moves.length * RUN_RULES.minMsPerMove;
  if (durationMs < minMs || elapsed < minMs)
    throw new UserError('That was faster than humanly possible.');

  const rec = await loadOrCreate(day);
  const rep = replayRun(snap.grid, rec.layout, moves, snap.stepLimit);
  if (!rep.ok) throw new UserError(`Invalid run: ${rep.reason}`);
  const score = scoreRun({
    cost: rep.cost,
    minCost: snap.minCost,
    tiles: rep.tiles,
    wearAtStart: snap.wear,
    relicCount: rep.relics.length,
    sealedFraction: snap.sealedFraction,
  });

  const holder: { result?: RunResult } = {};
  const m = await mutateDay(day, () => [{ tiles: rep.tiles, by: username, ghost: false }], {
    guard: async () =>
      (await redis.hGet(K.runs(day), username)) ? 'You already walked today’s maze.' : null,
    queue: async (tx, mut) => {
      const mine = mut.events.filter((e) => e.by === username);
      const result: RunResult = {
        day,
        score,
        cost: rep.cost,
        minCost: snap.minCost,
        path: rep.tiles,
        relics: rep.relics,
        freshTiles: countFreshTiles(rep.tiles, snap.wear),
        sealed: mine.filter((e) => e.kind === 'sealed').map((e) => e.i),
        cracked: mine.filter((e) => e.kind === 'cracked').map((e) => e.i),
        rank: null,
        submittedAt: Date.now(),
      };
      holder.result = result;
      await tx.hSet(K.runs(day), { [username]: JSON.stringify(result) });
      await tx.zAdd(K.dayLb(day), { member: username, score: score.total });
      await tx.zIncrBy(K.weekLb(weekKey(day)), username, score.total);
    },
  });
  const final = holder.result;
  if (!final) throw new Error('Run was not recorded');
  const [update, rank, stats] = await Promise.all([
    broadcast(day, m),
    rankOf(K.dayLb(day), username),
    recordRun(username, day, { sealed: final.sealed.length, relics: final.relics.length }),
  ]);
  return { result: { ...final, rank }, update, stats };
};

/** Demo "ghosts": synthetic walkers, clearly labelled as such, to show the mechanic in small communities. */
export const runGhosts = async (
  day: string,
  count: number
): Promise<{ sealed: number; cracked: number }> => {
  await loadOrCreate(day);
  const n = Math.max(1, Math.min(200, Math.round(count)));
  const salt = `${Date.now()}`;
  const m = await mutateDay(day, (grid0, wear0, layout) => {
    // Bots walk one after another on the evolving maze.
    const out: WalkerResult[] = [];
    let grid = grid0;
    let wear = wear0;
    for (let b = 0; b < n; b++) {
      const bot = botRun(grid, wear, layout, `${day}:${salt}:${b}`);
      if (!bot) continue;
      const rep = replayRun(grid, layout, bot.moves, 99999);
      if (!rep.ok) continue;
      out.push({ tiles: rep.tiles, by: GHOST, ghost: true });
      wear = applyWear(wear, rep.tiles);
      // Approximate the evolving grid so later ghosts route around new walls.
      grid = resolveCollapses(grid, wear, layout, collapseThreshold(b + 1)).grid;
    }
    return out;
  });
  await broadcast(day, m);
  return {
    sealed: m.events.filter((e) => e.kind === 'sealed').length,
    cracked: m.events.filter((e) => e.kind === 'cracked').length,
  };
};
