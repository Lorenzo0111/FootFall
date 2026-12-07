/**
 * Tile alphabet. A day's maze is a `size × size` string, one char per tile.
 * Only `.`, `~` and `X` change during the day; everything else is fixed by the
 * generator.
 */
export const TILE = {
  STONE: '#', // original wall
  OPEN: '.', // floor
  CRACKED: '~', // floor that would have collapsed but is load-bearing: costs 2 steps
  SEALED: 'X', // collapsed floor, now a wall signed by whoever sealed it
  KEY: 'K',
  LOCK: 'L',
  UP: '^',
  DOWN: 'v',
  LEFT: '<',
  RIGHT: '>',
} as const;

export type Dir = 'U' | 'D' | 'L' | 'R';
export const DIR_LIST: readonly Dir[] = ['U', 'D', 'L', 'R'];
export const DIR_DELTA: Record<Dir, readonly [number, number]> = {
  U: [0, -1],
  D: [0, 1],
  L: [-1, 0],
  R: [1, 0],
};
export const ARROW_OF: Record<Dir, string> = { U: '^', D: 'v', L: '<', R: '>' };
export const DIR_OF_ARROW: Record<string, Dir> = { '^': 'U', v: 'D', '<': 'L', '>': 'R' };

export type Modifier = 'classic' | 'fog' | 'oneway' | 'keys' | 'grand';

export type Layout = {
  day: string;
  size: number;
  start: number;
  exit: number;
  relics: number[];
  modifier: Modifier;
  /** Number of floor tiles that could ever collapse (for the era multiplier). */
  collapsible: number;
};

export const idx = (x: number, y: number, size: number): number => y * size + x;
export const xOf = (i: number, size: number): number => i % size;
export const yOf = (i: number, size: number): number => Math.floor(i / size);

/** Neighbour index in a direction, or -1 if out of bounds. */
export const neighbor = (i: number, dir: Dir, size: number): number => {
  const [dx, dy] = DIR_DELTA[dir];
  const x = xOf(i, size) + dx;
  const y = yOf(i, size) + dy;
  if (x < 0 || y < 0 || x >= size || y >= size) return -1;
  return idx(x, y, size);
};

export const dirBetween = (from: number, to: number, size: number): Dir | null => {
  for (const d of DIR_LIST) if (neighbor(from, d, size) === to) return d;
  return null;
};

export const isSolid = (ch: string | undefined): boolean =>
  ch === undefined || ch === TILE.STONE || ch === TILE.SEALED;

export const isArrow = (ch: string | undefined): boolean =>
  ch === '^' || ch === 'v' || ch === '<' || ch === '>';

/** Tiles whose state can change (wear, crack, seal). */
export const isDynamicFloor = (ch: string | undefined): boolean =>
  ch === TILE.OPEN || ch === TILE.CRACKED || ch === TILE.SEALED;

/**
 * Cost of stepping from `from` in `dir`, given whether we carry the key.
 * Returns null if the step is blocked.
 */
export const stepCost = (
  grid: string,
  size: number,
  from: number,
  dir: Dir,
  hasKey: boolean
): number | null => {
  const to = neighbor(from, dir, size);
  if (to < 0) return null;
  const ch = grid[to];
  if (isSolid(ch)) return null;
  if (ch === TILE.LOCK && !hasKey) return null;
  if (isArrow(ch) && DIR_OF_ARROW[ch ?? ''] !== dir) return null;
  return ch === TILE.CRACKED ? 2 : 1;
};

export const setTile = (grid: string, i: number, ch: string): string =>
  grid.slice(0, i) + ch + grid.slice(i + 1);

export const countTiles = (grid: string, ch: string): number => {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === ch) n++;
  return n;
};

export const encodeWear = (wear: readonly number[]): string => wear.join(',');
export const decodeWear = (s: string | undefined | null, n: number): number[] => {
  if (!s) return new Array<number>(n).fill(0);
  const parts = s.split(',');
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = Number(parts[i] ?? 0) || 0;
  return out;
};
