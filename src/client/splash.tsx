import './index.css';

import { StrictMode, useEffect, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import type { SplashResponse } from '../shared/api';
import { botRun } from '../shared/core/bots';
import { MODIFIER_INFO, prettyDay } from '../shared/core/dates';
import { replayRun } from '../shared/core/run';
import { api } from './api';
import type { GhostWalker } from './render/board';
import { Board } from './ui/Board';
import { fmt } from './ui/format';
import { ModifierChip, Wordmark } from './ui/widgets';

const GHOST_MS = 140;

/** Ambient "ghost" footprints wandering today's real maze, so the feed card feels alive. */
const useAmbientGhosts = (d: SplashResponse | null): GhostWalker[] => {
  const [ghosts, setGhosts] = useState<GhostWalker[]>([]);
  useEffect(() => {
    if (!d) return;
    let n = 0;
    const spawn = () => {
      n++;
      const bot = botRun(d.grid, d.wear, d.layout, `splash:${n}:${Math.random()}`);
      if (!bot) return;
      const rep = replayRun(d.grid, d.layout, bot.moves, 99999);
      if (!rep.ok) return;
      const g: GhostWalker = { tiles: rep.tiles, start: performance.now(), msPerTile: GHOST_MS };
      setGhosts((prev) => [
        ...prev.filter((p) => performance.now() - p.start < p.tiles.length * p.msPerTile + 1500),
        g,
      ]);
    };
    const first = window.setTimeout(spawn, 300);
    const t = window.setInterval(spawn, 2600);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [d]);
  return ghosts;
};

const useBoardSize = () => {
  const calc = () => Math.max(160, Math.min(window.innerWidth - 32, window.innerHeight - 230, 420));
  const [size, setSize] = useState(calc);
  useEffect(() => {
    const on = () => setSize(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
};

export const Splash = () => {
  const [d, setD] = useState<SplashResponse | null>(null);
  const [err, setErr] = useState(false);
  const ghosts = useAmbientGhosts(d);
  const size = useBoardSize();

  useEffect(() => {
    api
      .splash()
      .then(setD)
      .catch(() => setErr(true));
  }, []);

  const open = (e: MouseEvent) => requestExpandedMode(e.nativeEvent, 'game');

  return (
    <div className="splash">
      <Wordmark />
      <p className="tagline">One maze. Everyone walks it. The crowd wears it down.</p>
      {d ? (
        <>
          <div className="splash-meta">
            <span>{prettyDay(d.day)}</span>
            <ModifierChip modifier={d.layout.modifier} />
          </div>
          <button className="splash-board" onClick={open} aria-label="Open today's maze">
            <Board
              layout={d.layout}
              grid={d.grid}
              wear={d.wear}
              threshold={d.threshold}
              ghosts={ghosts}
              maxSize={size}
              label={`Today's maze, worn by ${d.players} explorers`}
            />
          </button>
          <div className="splash-stats">
            <span>
              👣 <b>{fmt(d.players)}</b> {d.players === 1 ? 'explorer' : 'explorers'}
              {d.ghosts > 0 && <span className="muted"> +{d.ghosts} ghosts</span>}
            </span>
            <span>
              🧱 <b>{d.sealedCount}</b> corridors sealed
            </span>
            {d.streak > 0 && <span>🔥 {d.streak}</span>}
          </div>
          <button className="btn btn-primary wide" onClick={open}>
            {d.status === 'fossil'
              ? 'See the fossil'
              : d.myScore !== null
                ? `You scored ${fmt(d.myScore)}${d.myRank ? ` · #${d.myRank}` : ''}. See the maze`
                : 'Walk today’s maze'}
          </button>
          {d.status === 'live' && d.myScore === null && (
            <p className="muted small">{MODIFIER_INFO[d.layout.modifier].blurb}</p>
          )}
        </>
      ) : err ? (
        <button className="btn btn-primary" onClick={open}>
          Open Footfall
        </button>
      ) : (
        <p className="muted loading-dots">Unearthing today’s maze</p>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
