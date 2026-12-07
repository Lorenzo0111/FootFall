import { context, redis } from '@devvit/web/server';
import type { DayView, SealInfo } from '../../shared/api';
import { dayIndex, dayKey } from '../../shared/core/dates';
import { generateDay } from '../../shared/core/maze';
import { applyErosion, collapseThreshold, type Tuning } from '../../shared/core/rules';
import { decodeWear, encodeWear, type Layout } from '../../shared/core/tiles';
import { channelFor, K } from './keys';
import { getTuning } from './settings';

export type DayRecord = {
  day: string;
  layout: Layout;
  grid: string;
  wear: number[];
  sealed: Record<string, SealInfo>;
  status: 'live' | 'fossil';
  version: number;
  players: number;
  ghosts: number;
  postId: string | null;
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDayKey = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s);

/** Create the day's maze in Redis if it doesn't exist yet. Idempotent. */
export const ensureDay = async (day: string): Promise<void> => {
  if (await redis.exists(K.meta(day))) return;
  const { layout, grid } = generateDay(day);
  await Promise.all([
    redis.set(K.grid(day), grid, { nx: true }),
    redis.set(K.wear(day), encodeWear(new Array<number>(grid.length).fill(0)), { nx: true }),
  ]);
  await redis.hSetNX(K.meta(day), 'layout', JSON.stringify(layout));
  await redis.hSetNX(K.meta(day), 'status', 'live');
  await redis.hSetNX(K.meta(day), 'version', '0');
  await redis.hSetNX(K.meta(day), 'players', '0');
  await redis.hSetNX(K.meta(day), 'ghosts', '0');
  await redis.zAdd(K.days(), { member: day, score: dayIndex(day) });
};

export const parseSealed = (raw: Record<string, string>): Record<string, SealInfo> => {
  const out: Record<string, SealInfo> = {};
  for (const [k, v] of Object.entries(raw)) {
    try {
      out[k] = JSON.parse(v) as SealInfo;
    } catch {
      // skip corrupt entry
    }
  }
  return out;
};

export const sealedTimes = (sealed: Record<string, SealInfo>): Map<number, number> =>
  new Map(Object.entries(sealed).map(([i, s]) => [Number(i), s.at]));

export const loadDay = async (day: string): Promise<DayRecord | null> => {
  const [meta, grid, wearRaw, sealedRaw] = await Promise.all([
    redis.hGetAll(K.meta(day)),
    redis.get(K.grid(day)),
    redis.get(K.wear(day)),
    redis.hGetAll(K.sealed(day)),
  ]);
  if (!meta.layout || !grid) return null;
  const layout = JSON.parse(meta.layout) as Layout;
  const today = dayKey();
  return {
    day,
    layout,
    grid,
    wear: decodeWear(wearRaw, grid.length),
    sealed: parseSealed(sealedRaw),
    status: meta.status === 'fossil' || day < today ? 'fossil' : 'live',
    version: Number(meta.version ?? 0),
    players: Number(meta.players ?? 0),
    ghosts: Number(meta.ghosts ?? 0),
    postId: meta.postId ?? null,
  };
};

/** Apply erosion virtually, so every viewer sees old walls crumble even before the next run is saved. */
export const viewOf = (rec: DayRecord, tuning: Tuning, now = Date.now()): DayView => {
  let { grid, wear } = rec;
  const sealed = { ...rec.sealed };
  if (rec.status === 'live') {
    const er = applyErosion(grid, wear, sealedTimes(rec.sealed), now, tuning);
    grid = er.grid;
    wear = er.wear;
    for (const e of er.events) delete sealed[String(e.i)];
  }
  return {
    day: rec.day,
    today: dayKey(now),
    status: rec.status,
    layout: rec.layout,
    grid,
    wear,
    version: rec.version,
    players: rec.players,
    ghosts: rec.ghosts,
    threshold: collapseThreshold(rec.players + rec.ghosts, tuning),
    sealed,
    channel: channelFor(rec.day),
  };
};

/** Which day does the current post show? */
export const dayForRequest = async (): Promise<string> => {
  const pd = context.postData;
  if (pd && isDayKey(pd.day)) return pd.day;
  if (context.postId) {
    const mapped = await redis.get(K.post(context.postId));
    if (isDayKey(mapped)) return mapped;
  }
  return dayKey();
};

export const loadOrCreate = async (day: string): Promise<DayRecord> => {
  let rec = await loadDay(day);
  if (!rec) {
    await ensureDay(day);
    rec = await loadDay(day);
  }
  if (!rec) throw new Error(`Could not create day ${day}`);
  return rec;
};

export const currentView = async (day: string): Promise<DayView> => {
  const [rec, tuning] = await Promise.all([loadOrCreate(day), getTuning()]);
  return viewOf(rec, tuning);
};
