import { useCallback, useEffect, useRef, useState } from 'react';
import { setTile, TILE, type Layout } from '../../shared/core/tiles';
import { sfx, unlockAudio } from '../audio';
import type { BoardRenderer, GhostWalker } from '../render/board';
import { dirForKey, Walk } from '../walk';
import { Board } from './Board';
import { Btn } from './widgets';

// A 5×5 maze with two routes. Ghosts wear the top route down until it collapses.
//   #####
//   #..E#
//   #.#.#
//   #S..#
//   #####
const GRID0 = '#####' + '#...#' + '#.#.#' + '#...#' + '#####';
const LAYOUT: Layout = {
  day: 'tutorial',
  size: 5,
  start: 16,
  exit: 8,
  relics: [],
  modifier: 'classic',
  collapsible: 1,
};
const ROUTE_A = [16, 11, 6, 7, 8];
const DOOMED = 6;
const GHOST_MS = 210;
const GHOST_GAP = ROUTE_A.length * GHOST_MS + 250;

type Phase = 'ghosts' | 'collapse' | 'play' | 'done';

const CAPTIONS: Record<Phase, string> = {
  ghosts: 'One maze a day, shared by the whole subreddit. Every explorer leaves footprints…',
  collapse:
    '…and a tile walked too often collapses into a wall, signed by whoever took the last step.',
  play: 'Your turn: the old route is gone. Swipe, tap or use the arrows to find another way out.',
  done: 'Fresh paths score Rarity, late walkers get an Era bonus, and 3 relics hide off the beaten track.',
};

export const Tutorial = ({ onClose }: { onClose: () => void }) => {
  const [phase, setPhase] = useState<Phase>('ghosts');
  const [grid, setGrid] = useState(GRID0);
  const [wear, setWear] = useState<number[]>(() => new Array<number>(25).fill(0));
  const [ghosts, setGhosts] = useState<GhostWalker[]>([]);
  const [count, setCount] = useState(0);
  const rRef = useRef<BoardRenderer | null>(null);
  const [walk, setWalk] = useState<Walk | null>(null);
  const walkRef = useRef<Walk | null>(null);

  useEffect(() => {
    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        const now = performance.now() + 400;
        setGhosts(
          [0, 1, 2].map((k) => ({
            tiles: ROUTE_A,
            start: now + k * GHOST_GAP,
            msPerTile: GHOST_MS,
          }))
        );
      }, 0)
    );
    [0, 1, 2].forEach((k) => {
      timers.push(
        window.setTimeout(
          () => {
            setCount(k + 1);
            setWear((w) => {
              const n = w.slice();
              for (const t of ROUTE_A) n[t] = (n[t] ?? 0) + 1;
              return n;
            });
            sfx.step();
          },
          400 + k * GHOST_GAP + ROUTE_A.length * GHOST_MS
        )
      );
    });
    timers.push(
      window.setTimeout(
        () => {
          setPhase('collapse');
          const next = setTile(GRID0, DOOMED, TILE.SEALED);
          rRef.current?.animate([{ i: DOOMED, kind: 'sealed' }], GRID0);
          setGrid(next);
          sfx.crack();
          window.setTimeout(() => sfx.collapse(), 300);
        },
        400 + 3 * GHOST_GAP + 200
      )
    );
    timers.push(
      window.setTimeout(
        () => {
          setPhase('play');
          setGhosts([]);
          const w = new Walk({
            grid: setTile(GRID0, DOOMED, TILE.SEALED),
            layout: LAYOUT,
            stepLimit: 99,
            fog: false,
          });
          walkRef.current = w;
          setWalk(w);
        },
        400 + 3 * GHOST_GAP + 2200
      )
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const onFrame = useCallback((now: number) => {
    const w = walkRef.current;
    if (!w) return;
    for (const e of w.tick(now)) {
      if (e.type === 'step') sfx.step();
      if (e.type === 'bump') sfx.bump();
      if (e.type === 'exit') {
        sfx.win();
        setPhase('done');
      }
    }
  }, []);

  useEffect(() => {
    if (phase !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      const d = dirForKey(e.key);
      if (d && walkRef.current) {
        e.preventDefault();
        walkRef.current.step(d);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="How to play">
      <div className="modal tutorial">
        <div className="tut-board">
          <Board
            layout={LAYOUT}
            grid={grid}
            wear={wear}
            threshold={3}
            ghosts={ghosts}
            walk={walk}
            maxSize={220}
            onFrame={onFrame}
            onRenderer={(r) => (rRef.current = r)}
            onSwipe={(d) => {
              unlockAudio();
              walk?.slide(d);
            }}
            onTap={(t) => {
              unlockAudio();
              walk?.goTo(t);
            }}
            label="Tutorial maze"
          />
          {phase === 'ghosts' && (
            <div className="tut-counter" aria-live="polite">
              👣 {count} / 3
            </div>
          )}
        </div>
        <p className="tut-caption" aria-live="polite">
          {CAPTIONS[phase]}
        </p>
        <div className="row center">
          {phase === 'done' ? (
            <Btn onClick={onClose} wide>
              Got it, let me walk
            </Btn>
          ) : (
            <Btn kind="ghost" onClick={onClose}>
              Skip
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
};
