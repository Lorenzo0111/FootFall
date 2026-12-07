import { context, reddit, redis } from '@devvit/web/server';
import type { UserStats } from '../../shared/api';
import { addDays, weekKey } from '../../shared/core/dates';
import { K } from './keys';
import { flairEnabled } from './settings';

/** Footfall terracotta, matching the in-game palette. */
const FLAIR_COLOR = '#b5532c';

export const titleFor = (s: Omit<UserStats, 'title'>): string => {
  if (s.sealed >= 10) return 'Wallmaker';
  if (s.relics >= 10) return 'Relic Hunter';
  if (s.streak >= 3) return 'Pathfinder';
  if (s.runs >= 1) return 'Wanderer';
  return 'Newcomer';
};

const toStats = (raw: Record<string, string>, today: string): UserStats => {
  const lastDay = raw.lastDay ?? '';
  // A streak is still alive if you played today, yesterday, or (with the weekly shield) the day before.
  const alive =
    lastDay === today ||
    lastDay === addDays(today, -1) ||
    (lastDay === addDays(today, -2) && raw.shieldWeek !== weekKey(today));
  const base = {
    streak: alive ? Number(raw.streak ?? 0) : 0,
    best: Number(raw.best ?? 0),
    runs: Number(raw.runs ?? 0),
    sealed: Number(raw.sealed ?? 0),
    relics: Number(raw.relics ?? 0),
  };
  return { ...base, title: titleFor(base) };
};

export const getStats = async (username: string, today: string): Promise<UserStats> =>
  toStats(await redis.hGetAll(K.user(username)), today);

/** Record a finished official run: streak (with a 1-day shield per week), totals, flair. */
export const recordRun = async (
  username: string,
  day: string,
  gained: { sealed: number; relics: number }
): Promise<UserStats> => {
  const key = K.user(username);
  const raw = await redis.hGetAll(key);
  const last = raw.lastDay ?? '';
  let streak = Number(raw.streak ?? 0);
  let shieldWeek = raw.shieldWeek ?? '';
  if (last === day) {
    // already counted
  } else if (last === addDays(day, -1)) {
    streak += 1;
  } else if (last === addDays(day, -2) && shieldWeek !== weekKey(day)) {
    streak += 1;
    shieldWeek = weekKey(day);
  } else {
    streak = 1;
  }
  const best = Math.max(Number(raw.best ?? 0), streak);
  await redis.hSet(key, {
    lastDay: day,
    streak: String(streak),
    best: String(best),
    shieldWeek,
    runs: String(Number(raw.runs ?? 0) + (last === day ? 0 : 1)),
  });
  if (gained.sealed) await redis.hIncrBy(key, 'sealed', gained.sealed);
  if (gained.relics) await redis.hIncrBy(key, 'relics', gained.relics);
  await redis.zAdd(K.bestStreakLb(), { member: username, score: best });
  const stats = await getStats(username, day);
  await setFlair(username, stats);
  return stats;
};

const setFlair = async (username: string, stats: UserStats): Promise<void> => {
  if (!(await flairEnabled())) return;
  try {
    await reddit.setUserFlair({
      subredditName: context.subredditName,
      username,
      text: `${stats.title} · ${stats.streak}d streak`,
      backgroundColor: FLAIR_COLOR,
      textColor: 'light',
    });
  } catch (e) {
    console.warn('Footfall: could not set flair', e);
  }
};
