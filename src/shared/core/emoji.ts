import { isArrow, type Layout, TILE } from './tiles';

/** Wordle-style mini map of a run, for the share comment. */
export const runEmojiGrid = (
  grid: string,
  layout: Layout,
  path: readonly number[],
  relics: readonly number[]
): string => {
  const onPath = new Set(path);
  const rows: string[] = [];
  for (let y = 0; y < layout.size; y++) {
    let row = '';
    for (let x = 0; x < layout.size; x++) {
      const i = y * layout.size + x;
      const ch = grid[i];
      if (i === layout.start) row += '🟩';
      else if (i === layout.exit) row += '🏁';
      else if (relics.includes(i)) row += '🏺';
      else if (ch === TILE.STONE) row += '⬛';
      else if (ch === TILE.SEALED) row += '🧱';
      else if (onPath.has(i)) row += '🟧';
      else row += '🟫';
    }
    rows.push(row);
  }
  return rows.join('\n');
};

/** Heat map of the fossil: how the crowd wore the maze down. */
export const fossilEmojiGrid = (grid: string, wear: readonly number[], layout: Layout): string => {
  let max = 1;
  for (let i = 0; i < wear.length; i++) if ((wear[i] ?? 0) > max) max = wear[i] ?? 0;
  const rows: string[] = [];
  for (let y = 0; y < layout.size; y++) {
    let row = '';
    for (let x = 0; x < layout.size; x++) {
      const i = y * layout.size + x;
      const ch = grid[i];
      const w = (wear[i] ?? 0) / max;
      if (i === layout.start) row += '🟩';
      else if (i === layout.exit) row += '🏁';
      else if (ch === TILE.STONE) row += '⬛';
      else if (ch === TILE.SEALED) row += '🧱';
      else if (ch === TILE.KEY) row += '🗝️';
      else if (ch === TILE.LOCK) row += '🚪';
      else if (isArrow(ch)) row += '🔶';
      else if (w === 0) row += '⬜';
      else if (w < 0.34) row += '🟨';
      else if (w < 0.67) row += '🟧';
      else row += '🟥';
    }
    rows.push(row);
  }
  return rows.join('\n');
};

/** Reddit markdown needs two trailing spaces for a hard line break. */
export const asMarkdownLines = (block: string): string =>
  block
    .split('\n')
    .map((l) => `${l}  `)
    .join('\n');
