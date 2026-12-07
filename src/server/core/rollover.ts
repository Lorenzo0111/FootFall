import { reddit, redis } from '@devvit/web/server';
import type {
  ArchiveEntry,
  FossilResponse,
  FossilStats,
  RunResult,
  SealInfo,
} from '../../shared/api';
import {
  addDays,
  dayIndex,
  dayKey,
  MODIFIER_INFO,
  prettyDay,
  shortDay,
} from '../../shared/core/dates';
import { asMarkdownLines, fossilEmojiGrid } from '../../shared/core/emoji';
import { generateDay } from '../../shared/core/maze';
import { displayName, GHOST, isGhost } from '../../shared/core/players';
import { simulateDay } from '../../shared/core/simulate';
import { countTiles, encodeWear, isDynamicFloor, TILE } from '../../shared/core/tiles';
import { ensureDay, loadDay } from './day';
import { K } from './keys';
import { getTuning } from './settings';

const T3_RE = /^t3_[a-z0-9]+$/;
const asT3 = (s: string | null | undefined): `t3_${string}` | null =>
  s && T3_RE.test(s) ? (s as `t3_${string}`) : null;

export const postIdFor = async (day: string): Promise<string | null> =>
  (await redis.hGet(K.meta(day), 'postId')) ?? null;

const POST_LOCK_TTL_S = 60;

/** Create the daily post once. Concurrent or repeated calls return the same post. */
export const ensureDailyPost = async (day: string): Promise<string | null> => {
  await ensureDay(day);
  const existing = await postIdFor(day);
  if (existing) return existing;
  const ticket = await redis.incrBy(K.postLock(day), 1);
  // Expire the lock so a crash between here and the release below can't block the day forever.
  await redis.expire(K.postLock(day), POST_LOCK_TTL_S);
  if (ticket > 1) return null; // someone else is creating it right now
  // Another call may have finished creating the post between our first check and taking the lock.
  const raced = await postIdFor(day);
  if (raced) return raced;
  try {
    const mod = MODIFIER_INFO[generateDay(day).layout.modifier];
    const post = await reddit.submitCustomPost({
      title: `Footfall · ${prettyDay(day)} · ${mod.name}`,
      entry: 'default',
      postData: { day },
      textFallback: {
        text: `Today's Footfall maze (${mod.name}). Every step wears the floor; worn tiles collapse into walls. Open this post on new Reddit or the app to play.`,
      },
    });
    await Promise.all([
      redis.hSet(K.meta(day), { postId: post.id }),
      redis.set(K.post(post.id), day),
    ]);
    return post.id;
  } catch (e) {
    console.error('Footfall: daily post creation failed', e);
    await redis.del(K.postLock(day)); // allow a retry on the next call
    throw e;
  }
};

const runsOf = async (day: string): Promise<Record<string, RunResult>> => {
  const raw = await redis.hGetAll(K.runs(day));
  const out: Record<string, RunResult> = {};
  for (const [name, v] of Object.entries(raw)) {
    try {
      out[name] = JSON.parse(v) as RunResult;
    } catch {
      // ignore
    }
  }
  return out;
};

export const computeFossil = async (day: string): Promise<FossilResponse | null> => {
  const rec = await loadDay(day);
  if (!rec) return null;
  const [runs, sealers, best] = await Promise.all([
    runsOf(day),
    redis.zRange(K.sealers(day), 0, 4, { by: 'rank', reverse: true }),
    redis.zRange(K.dayLb(day), 0, 0, { by: 'rank', reverse: true }),
  ]);
  let rarest: FossilStats['rarestRun'] = null;
  for (const [name, r] of Object.entries(runs)) {
    if (!rarest || r.score.rarity > rarest.rarity)
      rarest = { name, rarity: r.score.rarity, fresh: r.freshTiles };
  }
  const hottest = rec.wear
    .map((wear, i) => ({ i, wear }))
    .filter((h) => h.wear > 0 && isDynamicFloor(rec.grid[h.i]))
    .sort((a, b) => b.wear - a.wear)
    .slice(0, 5);
  const top = best[0];
  const stats: FossilStats = {
    players: rec.players,
    ghosts: rec.ghosts,
    sealedCount: countTiles(rec.grid, TILE.SEALED),
    crackedCount: countTiles(rec.grid, TILE.CRACKED),
    topSealers: sealers.map((s) => ({ name: s.member, count: s.score })),
    bestRun: top ? { name: top.member, score: top.score } : null,
    rarestRun: rarest,
    hottest,
  };
  return {
    day,
    layout: rec.layout,
    grid: rec.grid,
    wear: rec.wear,
    sealed: rec.sealed,
    stats,
    postId: rec.postId,
  };
};

export const getFossil = async (day: string): Promise<FossilResponse | null> => {
  const cached = await redis.get(K.fossil(day));
  if (cached) return JSON.parse(cached) as FossilResponse;
  if (day >= dayKey()) return computeFossil(day); // live preview, not cached
  const f = await computeFossil(day);
  if (f) await redis.set(K.fossil(day), JSON.stringify(f));
  return f;
};

export const fossilComment = (f: FossilResponse): string => {
  const s = f.stats;
  const lines = [
    `## 🦴 The fossil of ${prettyDay(f.day)}`,
    '',
    `**${s.players}** explorers${s.ghosts ? ` (+${s.ghosts} demo ghosts)` : ''} wore this maze down. ` +
      `**${s.sealedCount}** corridors sealed, **${s.crackedCount}** cracked but held.`,
    '',
    asMarkdownLines(fossilEmojiGrid(f.grid, f.wear, f.layout)),
    '',
    '⬜ untouched · 🟨 walked · 🟧 worn · 🟥 trampled · 🧱 sealed by the crowd',
    '',
  ];
  if (s.bestRun)
    lines.push(
      `🏆 **Top score:** ${displayName(s.bestRun.name)} with ${s.bestRun.score.toLocaleString('en-US')}`,
      ''
    );
  if (s.rarestRun)
    lines.push(
      `🧭 **Rarest path:** ${displayName(s.rarestRun.name)} (${s.rarestRun.fresh} never-walked tiles)`,
      ''
    );
  const sealers = s.topSealers.filter((t) => !isGhost(t.name));
  if (sealers[0])
    lines.push(
      `🧱 **Wallmaker of the day:** ${displayName(sealers[0].name)} sealed ${sealers[0].count}`,
      ''
    );
  lines.push('A new maze is waiting in today’s post. See you on the stones.');
  return lines.join('\n');
};

/** Close a day: freeze it, compute stats, pin the fossil comment on its post. Idempotent. */
export const fossilize = async (day: string): Promise<void> => {
  const rec = await loadDay(day);
  if (!rec) return;
  await redis.hSet(K.meta(day), { status: 'fossil' });
  await redis.del(K.fossil(day));
  const f = await getFossil(day);
  const postId = asT3(rec.postId);
  if (!f || !postId) return;
  const ticket = await redis.incrBy(K.fossilComment(day), 1);
  if (ticket > 1) return;
  try {
    const comment = await reddit.submitComment({
      id: postId,
      text: fossilComment(f),
      runAs: 'APP',
    });
    try {
      await comment.distinguish(true);
    } catch (e) {
      console.warn('Footfall: could not pin fossil comment (is the app a moderator?)', e);
    }
  } catch (e) {
    console.error('Footfall: fossil comment failed', e);
    await redis.del(K.fossilComment(day)); // allow a retry next time
  }
};

/** Midnight UTC job. Safe to run more than once. */
export const rollover = async (
  now = Date.now()
): Promise<{ day: string; postId: string | null }> => {
  const today = dayKey(now);
  const postId = await ensureDailyPost(today);
  for (let back = 1; back <= 2; back++) {
    const d = addDays(today, -back);
    const status = await redis.hGet(K.meta(d), 'status');
    if (status === 'live') await fossilize(d);
  }
  return { day: today, postId: postId ?? (await postIdFor(today)) };
};

export const archive = async (limit = 30): Promise<ArchiveEntry[]> => {
  const today = dayKey();
  const days = await redis.zRange(K.days(), 0, limit, { by: 'rank', reverse: true });
  const out: ArchiveEntry[] = [];
  for (const { member: day } of days) {
    if (day >= today) continue;
    const meta = await redis.hGetAll(K.meta(day));
    const f = await getFossil(day);
    if (!f) continue;
    out.push({
      day,
      modifier: f.layout.modifier,
      players: Number(meta.players ?? 0) + Number(meta.ghosts ?? 0),
      sealed: f.stats.sealedCount,
      postId: meta.postId ?? null,
      grid: f.grid,
      wear: f.wear,
    });
    if (out.length >= limit) break;
  }
  return out;
};

/**
 * Demo helper: fills past days with fully simulated (ghost) days so the
 * archive isn't empty in a brand-new community. Skips days that already exist.
 */
export const buildDemoArchive = async (
  daysBack: number,
  ghostsPerDay: number
): Promise<string[]> => {
  const tuning = await getTuning();
  const today = dayKey();
  const made: string[] = [];
  for (let back = 1; back <= Math.min(14, daysBack); back++) {
    const day = addDays(today, -back);
    if (await redis.exists(K.meta(day))) continue;
    const sim = simulateDay(day, ghostsPerDay, { tuning, names: () => GHOST });
    const sealed: Record<string, string> = {};
    for (const [i, s] of sim.sealed) {
      const info: SealInfo = { by: GHOST, at: s.at, ghost: true };
      sealed[String(i)] = JSON.stringify(info);
    }
    await redis.set(K.grid(day), sim.grid);
    await redis.set(K.wear(day), encodeWear(sim.wear));
    if (Object.keys(sealed).length) await redis.hSet(K.sealed(day), sealed);
    await redis.zAdd(K.sealers(day), { member: GHOST, score: sim.sealedEvents });
    await redis.hSet(K.meta(day), {
      layout: JSON.stringify(sim.layout),
      status: 'fossil',
      version: '1',
      players: '0',
      ghosts: String(ghostsPerDay),
      demo: '1',
    });
    await redis.zAdd(K.days(), { member: day, score: dayIndex(day) });
    made.push(shortDay(day));
  }
  return made;
};
