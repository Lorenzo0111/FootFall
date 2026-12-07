/**
 * Offline tuning: plays whole days with bots for different crowd sizes and
 * values of k, and reports how much of the maze collapses.
 *
 *   pnpm simulate
 */
import { addDays } from '../src/shared/core/dates';
import { simulateDay } from '../src/shared/core/simulate';
import { countTiles, TILE } from '../src/shared/core/tiles';

const DAYS = Array.from({ length: 7 }, (_, i) => addDays('2026-11-16', i));
const CROWDS = [15, 50, 200, 1000];
const KS = [1, 1.5, 2];
const EROSION = [0, 6];

console.log('players  k    erosion  sealed%(end)  peak%  cracked  detour(final/initial)');
for (const players of CROWDS) {
  for (const k of KS) {
    for (const erosionHours of EROSION) {
      let sealedEnd = 0;
      let peak = 0;
      let cracked = 0;
      let detour = 0;
      for (const day of DAYS) {
        const sim = simulateDay(day, players, { tuning: { k, minThreshold: 3, erosionHours } });
        sealedEnd += countTiles(sim.grid, TILE.SEALED) / sim.layout.collapsible;
        peak += sim.maxSealed / sim.layout.collapsible;
        cracked += countTiles(sim.grid, TILE.CRACKED);
        detour += sim.finalMinCost / sim.initialMinCost;
      }
      const n = DAYS.length;
      console.log(
        `${String(players).padEnd(8)} ${String(k).padEnd(4)} ${String(erosionHours + 'h').padEnd(8)} ` +
          `${((sealedEnd / n) * 100).toFixed(1).padStart(10)}%  ${((peak / n) * 100).toFixed(1).padStart(5)}%  ` +
          `${(cracked / n).toFixed(1).padStart(7)}  ${(detour / n).toFixed(2).padStart(8)}x`
      );
    }
  }
}
