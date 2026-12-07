import { Hono, type Context as HonoContext } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import type {
  ArchiveResponse,
  ErrorResponse,
  FossilResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  LeaderboardScope,
  RunResult,
  ShareResponse,
  SplashResponse,
  StateResponse,
  SubmitRequest,
} from '../../shared/api';
import { dayKey, shortDay, weekKey } from '../../shared/core/dates';
import { asMarkdownLines, runEmojiGrid } from '../../shared/core/emoji';
import { countTiles, TILE } from '../../shared/core/tiles';
import { currentView, dayForRequest, isDayKey, loadOrCreate } from '../core/day';
import { K } from '../core/keys';
import { archive, ensureDailyPost, getFossil, postIdFor } from '../core/rollover';
import { rankOf, startRun, submitRun, UserError } from '../core/runs';
import { getStats } from '../core/users';

export const api = new Hono();

const fail = (c: HonoContext, e: unknown) => {
  const user = e instanceof UserError;
  if (!user) console.error('Footfall API error', e);
  const message = e instanceof Error ? e.message : 'Something went wrong';
  return c.json<ErrorResponse>({ status: 'error', message }, user ? 400 : 500);
};

const needUser = async (): Promise<string> => {
  const name = context.username ?? (await reddit.getCurrentUsername());
  if (!name) throw new UserError('Log in to Reddit to walk the maze.');
  return name;
};

const myRun = async (day: string, username: string | null): Promise<RunResult | null> => {
  if (!username) return null;
  const raw = await redis.hGet(K.runs(day), username);
  if (!raw) return null;
  const run = JSON.parse(raw) as RunResult;
  return { ...run, rank: await rankOf(K.dayLb(day), username) };
};

api.get('/state', async (c) => {
  try {
    const day = await dayForRequest();
    const username = context.username ?? (await reddit.getCurrentUsername()) ?? null;
    const today = dayKey();
    const [view, run, started, stats, todayPostId] = await Promise.all([
      currentView(day),
      myRun(day, username),
      username ? redis.hGet(K.starts(day), username) : Promise.resolve(undefined),
      username ? getStats(username, today) : Promise.resolve(null),
      day === today ? Promise.resolve(context.postId ?? null) : postIdFor(today),
    ]);
    return c.json<StateResponse>({
      ...view,
      todayPostId,
      me: { username, stats, run, started: Boolean(started) },
    });
  } catch (e) {
    return fail(c, e);
  }
});

/** Lightweight payload for the inline feed view. */
api.get('/splash', async (c) => {
  try {
    const day = await dayForRequest();
    const username = context.username ?? null;
    const [view, run, stats] = await Promise.all([
      currentView(day),
      myRun(day, username),
      username ? getStats(username, dayKey()) : Promise.resolve(null),
    ]);
    return c.json<SplashResponse>({
      day,
      status: view.status,
      layout: view.layout,
      grid: view.grid,
      wear: view.wear,
      players: view.players,
      ghosts: view.ghosts,
      threshold: view.threshold,
      sealedCount: countTiles(view.grid, TILE.SEALED),
      myScore: run?.score.total ?? null,
      myRank: run?.rank ?? null,
      streak: stats?.streak ?? 0,
    });
  } catch (e) {
    return fail(c, e);
  }
});

api.post('/run/start', async (c) => {
  try {
    const [day, username] = await Promise.all([dayForRequest(), needUser()]);
    return c.json(await startRun(day, username));
  } catch (e) {
    return fail(c, e);
  }
});

api.post('/run/submit', async (c) => {
  try {
    const body = await c.req.json<SubmitRequest>();
    if (
      typeof body.moves !== 'string' ||
      body.moves.length > 2000 ||
      typeof body.durationMs !== 'number'
    ) {
      throw new UserError('Malformed run');
    }
    const [day, username] = await Promise.all([dayForRequest(), needUser()]);
    return c.json(await submitRun(day, username, body.moves, body.durationMs));
  } catch (e) {
    return fail(c, e);
  }
});

const LB_LABEL: Record<LeaderboardScope, string> = {
  day: 'Today',
  week: 'This week',
  streak: 'Longest streaks',
};

api.get('/leaderboard', async (c) => {
  try {
    const q = c.req.query('scope');
    const scope: LeaderboardScope = q === 'week' || q === 'streak' ? q : 'day';
    const day = await dayForRequest();
    const key =
      scope === 'day' ? K.dayLb(day) : scope === 'week' ? K.weekLb(weekKey(day)) : K.bestStreakLb();
    const username = context.username ?? null;
    const top = await redis.zRange(key, 0, 9, { by: 'rank', reverse: true });
    const entries: LeaderboardEntry[] = top.map((t, i) => ({
      rank: i + 1,
      name: t.member,
      score: t.score,
    }));
    let me: LeaderboardEntry | null = null;
    if (username) {
      const [rank, score] = await Promise.all([rankOf(key, username), redis.zScore(key, username)]);
      if (rank !== null && score !== undefined) me = { rank, name: username, score };
    }
    const label = scope === 'day' ? `${LB_LABEL.day} · ${shortDay(day)}` : LB_LABEL[scope];
    return c.json<LeaderboardResponse>({ scope, label, entries, me });
  } catch (e) {
    return fail(c, e);
  }
});

api.get('/fossil/:day', async (c) => {
  try {
    const day = c.req.param('day');
    if (!isDayKey(day)) throw new UserError('Bad day');
    const f = await getFossil(day);
    if (!f) throw new UserError('No fossil for that day');
    return c.json<FossilResponse>(f);
  } catch (e) {
    return fail(c, e);
  }
});

api.get('/archive', async (c) => {
  try {
    return c.json<ArchiveResponse>({ days: await archive(30) });
  } catch (e) {
    return fail(c, e);
  }
});

/** Today's post, creating it if the scheduler hasn't yet (e.g. right after install). */
api.get('/today', async (c) => {
  try {
    return c.json({ postId: await ensureDailyPost(dayKey()) });
  } catch (e) {
    return fail(c, e);
  }
});

/** Posts the player's result as a comment. Only ever called from an explicit button press. */
api.post('/share', async (c) => {
  try {
    const [day, username] = await Promise.all([dayForRequest(), needUser()]);
    const run = await myRun(day, username);
    if (!run) throw new UserError('Finish your walk first.');
    const postId = context.postId;
    if (!postId) throw new UserError('No post to comment on');
    const rec = await loadOrCreate(day);
    const head =
      `**Footfall · ${shortDay(day)}** — ${run.score.total.toLocaleString('en-US')} pts` +
      (run.rank ? ` · #${run.rank}` : '');
    const sub =
      `🏺 ${run.relics.length}/${rec.layout.relics.length} relics · 👣 ${run.freshTiles} fresh tiles · ` +
      `🧱 sealed ${run.sealed.length} · era ×${run.score.era.toFixed(2)}`;
    const grid = asMarkdownLines(runEmojiGrid(rec.grid, rec.layout, run.path, run.relics));
    const body = `${head}  \n${sub}\n\n${grid}`;
    // One share per user per day: the hash field doubles as a lock while the comment is being posted.
    const claimed = await redis.hSetNX(K.shared(day), username, '');
    if (!claimed) {
      const saved = await redis.hGet(K.shared(day), username);
      return c.json<ShareResponse>({
        ok: true,
        message: "You already shared today's walk.",
        ...(saved ? { commentUrl: saved } : {}),
      });
    }
    let comment;
    try {
      try {
        comment = await reddit.submitComment({ id: postId, text: body, runAs: 'USER' });
      } catch (e) {
        console.warn('Footfall: comment as user failed, falling back to app account', e);
        comment = await reddit.submitComment({
          id: postId,
          text: `u/${username} walked the maze:\n\n${body}`,
          runAs: 'APP',
        });
      }
    } catch (e) {
      await redis.hDel(K.shared(day), [username]); // let the player try again
      throw e;
    }
    await redis.hSet(K.shared(day), { [username]: comment.permalink });
    return c.json<ShareResponse>({
      ok: true,
      message: 'Result shared in the comments!',
      commentUrl: comment.permalink,
    });
  } catch (e) {
    return fail(c, e);
  }
});
