import { findPath } from './path';
import { createRng } from './rng';
import { type Dir, type Layout, TILE } from './tiles';

export type BotStyle = 'sprinter' | 'wanderer' | 'collector';

/**
 * A synthetic walker. Bots follow noisy shortest paths, with a preference for
 * already-worn floor (people follow footprints), and sometimes detour for relics.
 * Used for demo "ghosts" and for tuning the collapse threshold offline.
 */
export const botRun = (
  grid: string,
  wear: readonly number[],
  layout: Layout,
  seed: string,
  style?: BotStyle
): { moves: string; style: BotStyle } | null => {
  const rng = createRng(seed);
  const s: BotStyle =
    style ?? (rng.chance(0.55) ? 'sprinter' : rng.chance(0.6) ? 'wanderer' : 'collector');
  const noise = s === 'sprinter' ? 0.25 : s === 'wanderer' ? 1.6 : 0.6;
  const followCrowd = s === 'sprinter' ? 0.35 : 0.1;
  const tileNoise = new Float64Array(grid.length);
  for (let i = 0; i < grid.length; i++) tileNoise[i] = rng.next() * noise;
  const weight = (to: number, c: number) =>
    c + (tileNoise[to] as number) - Math.min(0.5, followCrowd * Math.log1p(wear[to] ?? 0) * 0.3);

  const waypoints: number[] = [];
  if (layout.modifier === 'keys') {
    const key = grid.indexOf(TILE.KEY);
    if (key >= 0) waypoints.push(key);
  }
  if (s === 'collector')
    waypoints.push(...rng.shuffle(layout.relics.slice()).slice(0, 1 + rng.int(3)));
  else if (s === 'wanderer' && layout.relics.length > 0 && rng.chance(0.4))
    waypoints.push(rng.pick(layout.relics));
  waypoints.push(layout.exit);

  const moves: Dir[] = [];
  let pos = layout.start;
  let hasKey = false;
  for (const wp of waypoints) {
    if (wp === pos) continue;
    const leg = findPath(grid, layout.size, pos, wp, { hasKey, weight });
    if (!leg) {
      if (wp === layout.exit) return null;
      continue;
    }
    moves.push(...leg.moves);
    hasKey = leg.endsWithKey;
    pos = wp;
  }
  return { moves: moves.join(''), style: s };
};
