import { describe, expect, it } from 'vitest';
import { botRun } from './bots';
import { addDays, dayKey, modifierFor, weekKey } from './dates';
import { generateDay, isProtected } from './maze';
import { findPath, isSolvable } from './path';
import { applyErosion, applyWear, collapseThreshold, resolveCollapses } from './rules';
import { replayRun, scoreRun } from './run';
import { simulateDay } from './simulate';
import { countTiles, TILE } from './tiles';

const DAYS = Array.from({ length: 21 }, (_, i) => addDays('2026-11-16', i));

describe('dates', () => {
  it('formats keys and weeks', () => {
    expect(dayKey(Date.parse('2026-11-16T23:59:59Z'))).toBe('2026-11-16');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekKey('2026-11-16')).toBe('2026-W47');
    expect(modifierFor('2026-11-22')).toBe('grand'); // Sunday
  });
});

describe('generateDay', () => {
  it('is deterministic', () => {
    expect(generateDay('2026-11-16')).toEqual(generateDay('2026-11-16'));
    expect(generateDay('2026-11-16').grid).not.toEqual(generateDay('2026-11-17').grid);
  });

  it.each(DAYS)('%s is solvable, braided and has relics', (day) => {
    const { layout, grid } = generateDay(day);
    expect(grid.length).toBe(layout.size * layout.size);
    expect(isSolvable(grid, layout.size, layout.start, layout.exit)).toBe(true);
    expect(layout.relics.length).toBe(3);
    for (const r of layout.relics) expect(grid[r]).toBe(TILE.OPEN);
    expect(layout.collapsible).toBeGreaterThan(30);
    if (layout.modifier === 'keys') {
      expect(grid.includes(TILE.KEY)).toBe(true);
      expect(grid.includes(TILE.LOCK)).toBe(true);
      // the gate really is required
      const noKey = grid.replace(TILE.KEY, TILE.OPEN);
      expect(isSolvable(noKey, layout.size, layout.start, layout.exit)).toBe(false);
    }
  });

  it('has many alternative routes (braiding)', () => {
    for (const day of DAYS) {
      const { layout, grid } = generateDay(day);
      if (layout.modifier === 'keys') continue; // the gate corridor is a bottleneck by design
      const main = findPath(grid, layout.size, layout.start, layout.exit);
      expect(main).not.toBeNull();
      // Block the middle of the shortest path: the maze must still be solvable.
      const tiles = main!.tiles.filter((t) => !isProtected(layout, grid, t));
      const mid = tiles[Math.floor(tiles.length / 2)]!;
      const blocked = grid.slice(0, mid) + TILE.SEALED + grid.slice(mid + 1);
      expect(isSolvable(blocked, layout.size, layout.start, layout.exit)).toBe(true);
    }
  });
});

describe('replay & score', () => {
  const { layout, grid } = generateDay('2026-11-16');
  const best = findPath(grid, layout.size, layout.start, layout.exit)!;

  it('accepts the shortest path', () => {
    const r = replayRun(grid, layout, best.moves.join(''), 999);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.cost).toBe(best.cost);
  });

  it('rejects walls, garbage, step limit and early stop', () => {
    expect(replayRun(grid, layout, 'X', 99).ok).toBe(false);
    expect(replayRun(grid, layout, best.moves.join(''), best.cost - 1).ok).toBe(false);
    expect(replayRun(grid, layout, best.moves.slice(0, -1).join(''), 999).ok).toBe(false);
    expect(replayRun(grid, layout, 'LLLL', 999).ok).toBe(false); // entrance is at the left wall
  });

  it('scores a perfect untouched run', () => {
    const s = scoreRun({
      cost: best.cost,
      minCost: best.cost,
      tiles: best.tiles,
      wearAtStart: new Array(grid.length).fill(0),
      relicCount: 1,
      sealedFraction: 0,
    });
    expect(s.efficiency).toBe(300);
    expect(s.rarity).toBe(best.tiles.length * 20);
    expect(s.era).toBe(1);
    expect(s.total).toBe(1000 + 300 + best.tiles.length * 20 + 100);
  });

  it('cracked tiles cost two steps', () => {
    const t = best.tiles[3]!;
    const cracked = grid.slice(0, t) + TILE.CRACKED + grid.slice(t + 1);
    const r = replayRun(cracked, layout, best.moves.join(''), 999);
    expect(r.ok && r.cost).toBe(best.cost + 1);
  });
});

describe('wear & collapse', () => {
  it('threshold scales with players', () => {
    expect(collapseThreshold(0)).toBe(3);
    expect(collapseThreshold(100)).toBe(15);
  });

  it('never makes the maze unsolvable, cracking load-bearing tiles', () => {
    const { layout, grid } = generateDay('2026-11-18');
    // Wear the whole maze far beyond the threshold.
    const wear = new Array<number>(grid.length).fill(50);
    const res = resolveCollapses(grid, wear, layout, 3);
    expect(isSolvable(res.grid, layout.size, layout.start, layout.exit)).toBe(true);
    expect(res.events.some((e) => e.kind === 'sealed')).toBe(true);
    expect(res.events.some((e) => e.kind === 'cracked')).toBe(true);
    // protected tiles untouched
    expect(res.grid[layout.start]).toBe(grid[layout.start]);
    for (const r of layout.relics) expect(res.grid[r]).toBe(TILE.OPEN);
  });

  it('wear counts once per run', () => {
    expect(applyWear([0, 0, 0], [0, 1, 0, 1, 2])).toEqual([1, 1, 1]);
  });

  it('erodes old walls back to cracked floor', () => {
    const grid = '#X.';
    const r = applyErosion(grid, [0, 9, 0], new Map([[1, 0]]), 7 * 3_600_000);
    expect(r.grid).toBe('#~.');
    expect(r.wear[1]).toBe(0);
  });
});

describe('bots & simulation', () => {
  it('bots always finish', () => {
    for (const day of DAYS.slice(0, 7)) {
      const { layout, grid } = generateDay(day);
      for (let b = 0; b < 10; b++) {
        const run = botRun(grid, new Array(grid.length).fill(0), layout, `${day}:${b}`);
        expect(run).not.toBeNull();
        expect(replayRun(grid, layout, run!.moves, 9999).ok).toBe(true);
      }
    }
  });

  it('a busy day collapses corridors but stays solvable', () => {
    const sim = simulateDay('2026-11-16', 150);
    expect(sim.sealedEvents).toBeGreaterThan(0);
    expect(sim.finalMinCost).toBeGreaterThan(0);
    expect(countTiles(sim.grid, TILE.SEALED)).toBe(sim.sealed.size);
  });
});
