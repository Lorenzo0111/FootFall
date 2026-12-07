import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  connectRealtime,
  context,
  disconnectRealtime,
  navigateToPost,
  showLoginPrompt,
  showToast,
} from '@devvit/web/client';
import type { FossilResponse, LiveUpdate, StateResponse } from '../shared/api';
import { MODIFIER_INFO, prettyDay, shortDay } from '../shared/core/dates';
import { findPath } from '../shared/core/path';
import { displayName } from '../shared/core/players';
import { collapseThreshold, sealedFraction, stepLimitFor } from '../shared/core/rules';
import { countFreshTiles, scoreRun } from '../shared/core/run';
import { countTiles, DIR_OF_ARROW, isArrow, type Layout, TILE } from '../shared/core/tiles';
import { api } from './api';
import { sfx, unlockAudio } from './audio';
import type { BoardRenderer } from './render/board';
import { P } from './render/palette';
import { Board } from './ui/Board';
import { Archive, Leaderboard, Profile } from './ui/Panels';
import { ResultPanel, type ResultView } from './ui/Result';
import { ShareButton, type ShareState } from './ui/ShareButton';
import { Tutorial } from './ui/Tutorial';
import { fmt, timeAgo } from './ui/format';
import { Btn, Countdown, DPad, ModifierChip, SoundToggle, Tabs, Wordmark } from './ui/widgets';
import { dirForKey, Walk } from './walk';

type Snapshot = {
  grid: string;
  wear: number[];
  minCost: number;
  stepLimit: number;
  sealedFraction: number;
};
type WalkScreen = {
  kind: 'walk';
  mode: 'official' | 'practice';
  snap: Snapshot;
  layout: Layout;
  title: string;
};
type Screen =
  | { kind: 'home' }
  | WalkScreen
  | { kind: 'result'; view: ResultView; path: number[] }
  | { kind: 'fossil'; fossil: FossilResponse };

const TUT_KEY = 'footfall:tutorial-seen';
const seenTutorial = () => {
  try {
    return localStorage.getItem(TUT_KEY) === '1';
  } catch {
    return false;
  }
};

const isT3 = (s: string | null | undefined): s is `t3_${string}` =>
  typeof s === 'string' && s.startsWith('t3_');

const practiceSnapshot = (layout: Layout, grid: string, wear: number[]): Snapshot => {
  const mc = findPath(grid, layout.size, layout.start, layout.exit)?.cost ?? 0;
  return {
    grid,
    wear,
    minCost: mc,
    stepLimit: stepLimitFor(mc),
    sealedFraction: sealedFraction(grid, layout),
  };
};

const tileInfo = (
  i: number,
  view: {
    layout: Layout;
    grid: string;
    wear: number[];
    threshold: number;
    sealed: StateResponse['sealed'];
  }
): string | null => {
  const ch = view.grid[i];
  const L = view.layout;
  if (i === L.start) return '☀️ The entrance. Everyone starts here.';
  if (i === L.exit) return '🏁 The way out.';
  if (L.relics.includes(i)) return '🏺 A relic: +100 points if your path picks it up.';
  if (ch === TILE.SEALED) {
    const s = view.sealed[String(i)];
    return s ? `🧱 Sealed by ${displayName(s.by)} · ${timeAgo(s.at)}` : '🧱 Sealed by the crowd.';
  }
  if (ch === TILE.CRACKED) return '⚡ Cracked but load-bearing: still walkable, costs 2 steps.';
  if (ch === TILE.KEY) return '🗝️ The key. Pick it up to open the gate.';
  if (ch === TILE.LOCK) return '🚪 A bronze gate. You need the key.';
  if (isArrow(ch))
    return `➡️ Turnstile: can only be crossed going ${{ U: 'up', D: 'down', L: 'left', R: 'right' }[DIR_OF_ARROW[ch ?? ''] ?? 'R']}.`;
  if (ch === TILE.STONE) return null;
  const w = view.wear[i] ?? 0;
  if (w === 0) return '✨ Untouched floor. Walking here scores Rarity.';
  return `👣 Walked by ${w} ${w === 1 ? 'explorer' : 'explorers'} · collapses at ${view.threshold}`;
};

export const App = () => {
  const [state, setState] = useState<StateResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [tab, setTab] = useState<'leaders' | 'fossils' | 'you'>('leaders');
  const [tip, setTip] = useState<{ tile: number; x: number; y: number; text: string } | null>(null);
  const [ticker, setTicker] = useState<{ text: string; t: number } | null>(null);
  const [showTut, setShowTut] = useState(!seenTutorial());
  const [limitHit, setLimitHit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [share, setShare] = useState<ShareState>({
    sharing: false,
    shared: false,
    commentUrl: null,
  });
  const [lbKey, setLbKey] = useState(0);
  const [, setWalkTick] = useState(0);
  const [pastFossil, setPastFossil] = useState<FossilResponse | null>(null);

  const [walk, setWalk] = useState<Walk | null>(null);
  const walkRef = useRef<Walk | null>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);
  const stateRef = useRef(state);
  const screenRef = useRef(screen);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    walkRef.current = walk;
  }, [walk]);
  useEffect(() => {
    if (!ticker) return;
    const t = window.setTimeout(() => setTicker(null), 8000);
    return () => clearTimeout(t);
  }, [ticker]);

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let live = true;
    api
      .state()
      .then(async (s) => {
        if (!live) return;
        setState(s);
        if (s.status === 'fossil') {
          const f = await api.fossil(s.day).catch(() => null);
          if (live) setPastFossil(f);
        }
      })
      .catch((e: unknown) => {
        if (live) setLoadError(e instanceof Error ? e.message : 'Could not reach the maze');
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  /** Merge a live update; animate collapses if the live board is on screen. */
  const applyUpdate = useCallback((u: LiveUpdate, mine = false) => {
    const cur = stateRef.current;
    if (!cur || u.day !== cur.day || u.version <= cur.version) return;
    const kind = screenRef.current.kind;
    const visible = kind === 'home' || kind === 'result';
    if (visible && u.events.length > 0) {
      rendererRef.current?.animate(u.events, cur.grid);
      if (u.events.some((e) => e.kind === 'sealed')) {
        sfx.crack();
        window.setTimeout(() => sfx.collapse(), 320);
      } else if (u.events.some((e) => e.kind === 'cracked')) sfx.crack();
      else sfx.erode();
    }
    const sealed = { ...cur.sealed, ...u.sealed };
    for (const e of u.events) if (e.kind === 'eroded') delete sealed[String(e.i)];
    const next: StateResponse = {
      ...cur,
      grid: u.grid,
      wear: u.wear,
      players: u.players,
      ghosts: u.ghosts,
      threshold: u.threshold,
      version: u.version,
      sealed,
    };
    stateRef.current = next;
    setState(next);
    const last = u.events[u.events.length - 1];
    if (last) {
      const text =
        last.kind === 'sealed'
          ? `🧱 ${displayName(last.by)} sealed a corridor`
          : last.kind === 'cracked'
            ? `⚡ ${displayName(last.by)} cracked a load-bearing tile`
            : '🌬️ An old wall crumbled back into floor';
      setTicker({ text, t: Date.now() });
    } else {
      setTicker({
        text: mine
          ? '👣 Your footprints are pressed into the stone'
          : '👣 Someone just walked the maze',
        t: Date.now(),
      });
    }
    setLbKey((k) => k + 1);
  }, []);

  const liveChannel = state?.status === 'live' ? state.channel : null;
  useEffect(() => {
    if (!liveChannel) return;
    connectRealtime<LiveUpdate>({ channel: liveChannel, onMessage: (m) => applyUpdate(m) });
    return () => disconnectRealtime(liveChannel);
  }, [liveChannel, applyUpdate]);

  // ── Walking ───────────────────────────────────────────────────────────────

  const startWalk = (mode: WalkScreen['mode'], snap: Snapshot, layout: Layout, title: string) => {
    const next = new Walk({
      grid: snap.grid,
      layout,
      stepLimit: snap.stepLimit,
      fog: layout.modifier === 'fog',
    });
    walkRef.current = next;
    setWalk(next);
    setLimitHit(false);
    setTip(null);
    setScreen({ kind: 'walk', mode, snap, layout, title });
  };

  const beginOfficial = async () => {
    unlockAudio();
    if (!state) return;
    if (!state.me.username) {
      showLoginPrompt();
      return;
    }
    try {
      const snap = await api.start();
      startWalk('official', snap, state.layout, 'Official walk');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not start');
    }
  };

  const beginPractice = (fossil?: FossilResponse) => {
    unlockAudio();
    if (fossil) {
      startWalk(
        'practice',
        practiceSnapshot(fossil.layout, fossil.grid, fossil.wear),
        fossil.layout,
        `Practice · fossil of ${shortDay(fossil.day)}`
      );
    } else if (state) {
      startWalk(
        'practice',
        practiceSnapshot(state.layout, state.grid, state.wear),
        state.layout,
        'Practice walk'
      );
    }
  };

  const restartWalk = () => {
    const s = screenRef.current;
    if (s.kind !== 'walk') return;
    startWalk(s.mode, s.snap, s.layout, s.title);
  };

  const finishWalk = async (w: Walk) => {
    const s = screenRef.current;
    if (s.kind !== 'walk' || !state) return;
    sfx.win();
    const local = () => {
      const score = scoreRun({
        cost: w.cost,
        minCost: s.snap.minCost,
        tiles: w.trail.map((t) => t.i).concat(s.layout.start),
        wearAtStart: s.snap.wear,
        relicCount: w.collected.size,
        sealedFraction: s.snap.sealedFraction,
      });
      const path = [s.layout.start, ...w.trail.map((t) => t.i)];
      return {
        score,
        cost: w.cost,
        minCost: s.snap.minCost,
        path,
        relics: [...w.collected],
        freshTiles: countFreshTiles(path, s.snap.wear),
        sealed: [],
        cracked: [],
        rank: null,
      };
    };
    if (s.mode === 'practice') {
      const r = local();
      setScreen({
        kind: 'result',
        path: r.path,
        view: {
          official: false,
          result: r,
          players: state.players,
          relicTotal: s.layout.relics.length,
          username: state.me.username,
        },
      });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.submit({ moves: w.moves.join(''), durationMs: w.durationMs });
      const resultScreen: Screen = {
        kind: 'result',
        path: res.result.path,
        view: {
          official: true,
          result: res.result,
          players: res.update.players,
          relicTotal: s.layout.relics.length,
          username: state.me.username,
        },
      };
      screenRef.current = resultScreen;
      setScreen(resultScreen);
      const cur = stateRef.current;
      if (cur) {
        const next = {
          ...cur,
          me: { ...cur.me, run: res.result, stats: res.stats, started: true },
        };
        stateRef.current = next;
        setState(next);
      }
      // Let the board switch back to the live maze, then play the collapses you caused.
      window.setTimeout(() => applyUpdate(res.update, true), 350);
    } catch (e) {
      const r = local();
      setScreen({
        kind: 'result',
        path: r.path,
        view: {
          official: false,
          result: r,
          players: state.players,
          relicTotal: s.layout.relics.length,
          username: state.me.username,
          note: e instanceof Error ? e.message : 'Your walk could not be recorded.',
        },
      });
    } finally {
      setSubmitting(false);
    }
  };

  // onFrame runs inside the render loop; read the latest finishWalk through a ref.
  const finishWalkRef = useRef(finishWalk);
  useEffect(() => {
    finishWalkRef.current = finishWalk;
  });

  const onFrame = useCallback((now: number) => {
    const w = walkRef.current;
    if (!w || screenRef.current.kind !== 'walk') return;
    const events = w.tick(now);
    if (events.length === 0) return;
    for (const e of events) {
      if (e.type === 'step') sfx.step(e.cracked);
      else if (e.type === 'bump') sfx.bump();
      else if (e.type === 'relic') {
        sfx.relic();
        const r = rendererRef.current;
        if (r) {
          const c = r.tileCenter(e.i);
          r.burst(c.x, c.y, r.tileSize, 16, P.gold);
        }
      } else if (e.type === 'key') sfx.key();
      else if (e.type === 'limit') setLimitHit(true);
      else if (e.type === 'exit') void finishWalkRef.current(w);
    }
    setWalkTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (screen.kind !== 'walk') return;
    const onKey = (e: KeyboardEvent) => {
      const d = dirForKey(e.key);
      if (!d) return;
      e.preventDefault();
      unlockAudio();
      if (e.shiftKey) walkRef.current?.slide(d);
      else walkRef.current?.step(d);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen.kind]);

  // ── Actions ───────────────────────────────────────────────────────────────

  const shareRun = async () => {
    if (share.sharing || share.shared) return;
    setShare((s) => ({ ...s, sharing: true }));
    try {
      const r = await api.share();
      showToast(r.message);
      // Covers both a fresh share and "already shared": either way the button becomes a link to the comment.
      setShare({ sharing: false, shared: r.ok, commentUrl: r.commentUrl ?? null });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not share');
      setShare((s) => ({ ...s, sharing: false }));
    }
  };

  const goToday = async () => {
    try {
      const id = state?.todayPostId ?? (await api.today()).postId;
      if (isT3(id)) navigateToPost(id);
      else showToast('Today’s maze is being carved. Try again in a moment.');
    } catch {
      showToast('Could not find today’s maze');
    }
  };

  const openFossil = async (day: string) => {
    try {
      const f = await api.fossil(day);
      setTip(null);
      setScreen({ kind: 'fossil', fossil: f });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not open fossil');
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  const resultPath = screen.kind === 'result' ? screen.path : undefined;

  if (loadError) {
    return (
      <div className="app center-screen">
        <Wordmark />
        <p className="muted">{loadError}</p>
        <Btn
          onClick={() => {
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
        >
          Try again
        </Btn>
      </div>
    );
  }
  if (!state) {
    return (
      <div className="app center-screen">
        <Wordmark />
        <p className="muted loading-dots">Unearthing today’s maze</p>
      </div>
    );
  }

  const fossilView = screen.kind === 'fossil' ? screen.fossil : null;
  const walking = screen.kind === 'walk' ? screen : null;
  const w = walk;
  const boardLayout = walking?.layout ?? fossilView?.layout ?? state.layout;
  const boardGrid = walking?.snap.grid ?? fossilView?.grid ?? state.grid;
  const boardWear = walking?.snap.wear ?? fossilView?.wear ?? state.wear;
  const boardThreshold = fossilView
    ? collapseThreshold(fossilView.stats.players + fossilView.stats.ghosts)
    : state.threshold;
  const sealedCount = countTiles(state.grid, TILE.SEALED);
  const live = state.status === 'live';
  const run = state.me.run;

  const onBoardTap = (tile: number, at: { x: number; y: number }) => {
    unlockAudio();
    if (walking) {
      walk?.goTo(tile);
      return;
    }
    if (tip?.tile === tile) {
      setTip(null);
      return;
    }
    const text = tileInfo(tile, {
      layout: boardLayout,
      grid: boardGrid,
      wear: boardWear,
      threshold: boardThreshold,
      sealed: fossilView?.sealed ?? state.sealed,
    });
    setTip(text ? { tile, x: at.x, y: at.y, text } : null);
  };

  let overlay: ReactNode = null;
  if (tip && !walking) {
    overlay = (
      <div className="tip" style={{ left: tip.x, top: tip.y }} onClick={() => setTip(null)}>
        {tip.text}
      </div>
    );
  }
  if (walking && limitHit) {
    overlay = (
      <div className="board-overlay">
        <p>
          <b>Your legs give out.</b>
          <br />
          This walk is limited to {walking.snap.stepLimit} steps. Head back to the entrance and try
          a tighter route.
        </p>
        <Btn onClick={restartWalk}>Start over</Btn>
      </div>
    );
  }
  if (walking && submitting) {
    overlay = (
      <div className="board-overlay">
        <p className="loading-dots">Pressing your footprints into the stone</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <Wordmark small />
        <div className="topbar-mid">
          <span className="date">{prettyDay(fossilView?.day ?? state.day)}</span>
          <ModifierChip modifier={boardLayout.modifier} />
        </div>
        <div className="topbar-actions">
          <SoundToggle />
          <button className="icon-btn" aria-label="How to play" onClick={() => setShowTut(true)}>
            ?
          </button>
        </div>
      </header>

      {walking && w ? (
        <div className="hud">
          <div className="hud-title">{walking.title}</div>
          <div className="steps" aria-label={`${w.cost} of ${walking.snap.stepLimit} steps used`}>
            <div className="steps-bar">
              <div
                className={`steps-fill ${w.stepsLeft < walking.snap.stepLimit * 0.2 ? 'low' : ''}`}
                style={{ width: `${(w.cost / walking.snap.stepLimit) * 100}%` }}
              />
            </div>
            <span className="mono">
              {w.cost}/{walking.snap.stepLimit}
            </span>
          </div>
          <div className="hud-items">
            <span title="Relics">
              🏺 {w.collected.size}/{walking.layout.relics.length}
            </span>
            {walking.layout.modifier === 'keys' && (
              <span title="Key">{w.hasKey ? '🗝️ key' : '🔒 no key'}</span>
            )}
            <span className="muted small">best: {walking.snap.minCost}</span>
          </div>
        </div>
      ) : fossilView ? (
        <div className="strip">
          <span>🦴 Fossil</span>
          <span>👣 {fmt(fossilView.stats.players + fossilView.stats.ghosts)} walked</span>
          <span>🧱 {fossilView.stats.sealedCount} sealed</span>
        </div>
      ) : (
        <div className="strip">
          <span className="pulse-dot" aria-hidden={!live} />
          <span>
            <b>{fmt(state.players)}</b> {state.players === 1 ? 'explorer' : 'explorers'}
            {state.ghosts > 0 && <span className="muted"> +{state.ghosts} ghosts</span>}
          </span>
          <span>
            🧱 <b>{sealedCount}</b> sealed
          </span>
          {live ? (
            <span className="muted">
              fossil in <Countdown />
            </span>
          ) : (
            <span className="muted">fossilized</span>
          )}
        </div>
      )}

      <Board
        layout={boardLayout}
        grid={boardGrid}
        wear={boardWear}
        threshold={boardThreshold}
        walk={walking ? walk : null}
        pathLine={resultPath}
        selected={tip?.tile ?? -1}
        avatarUrl={context.snoovatar}
        onTap={onBoardTap}
        onSwipe={(d) => {
          unlockAudio();
          if (walking) walk?.slide(d);
        }}
        onFrame={onFrame}
        onRenderer={(r) => (rendererRef.current = r)}
        overlay={overlay}
        label={
          walking
            ? 'Maze: swipe or tap to walk'
            : 'Today’s maze with footprint heatmap. Tap a tile to inspect it.'
        }
      />

      {!walking && ticker && (
        <div className="ticker" key={ticker.t}>
          {ticker.text}
        </div>
      )}

      {walking && (
        <div className="walk-controls">
          <p className="muted small hint">
            {walking.layout.modifier === 'fog'
              ? 'Dust storm: you only see a few tiles around you. Swipe to run along corridors.'
              : 'Swipe to run along a corridor, tap a tile to walk there, or use the pad.'}
          </p>
          <div className="row center">
            <DPad onDir={(d) => walk?.step(d)} />
          </div>
          <div className="row center">
            <Btn kind="ghost" onClick={restartWalk}>
              Restart
            </Btn>
            {walking.mode === 'practice' && (
              <Btn kind="ghost" onClick={() => setScreen({ kind: 'home' })}>
                Quit practice
              </Btn>
            )}
          </div>
        </div>
      )}

      {screen.kind === 'result' && (
        <ResultPanel
          view={screen.view}
          onShare={screen.view.official ? () => void shareRun() : undefined}
          share={share}
          onPractice={() => beginPractice()}
          onHome={() => setScreen({ kind: 'home' })}
        />
      )}

      {fossilView && (
        <div className="panel">
          <h2 className="section-title">The fossil of {shortDay(fossilView.day)}</h2>
          <FossilStats f={fossilView} />
          <div className="row wrap center">
            <Btn onClick={() => beginPractice(fossilView)}>Practice on this fossil</Btn>
            {isT3(fossilView.postId) && fossilView.postId !== context.postId && (
              <Btn
                kind="secondary"
                onClick={() => isT3(fossilView.postId) && navigateToPost(fossilView.postId)}
              >
                Open its post
              </Btn>
            )}
            <Btn kind="ghost" onClick={() => setScreen({ kind: 'home' })}>
              Back
            </Btn>
          </div>
        </div>
      )}

      {screen.kind === 'home' && (
        <>
          <section className="cta-area">
            {!live ? (
              <div className="panel fossil-banner">
                <p>
                  🦴 This maze fossilized at midnight UTC. What you see is what the crowd left
                  behind.
                </p>
                {pastFossil && <FossilStats f={pastFossil} />}
                <div className="row wrap center">
                  <Btn onClick={() => void goToday()}>Walk today’s maze →</Btn>
                  {pastFossil && (
                    <Btn kind="secondary" onClick={() => beginPractice(pastFossil)}>
                      Practice this fossil
                    </Btn>
                  )}
                </div>
              </div>
            ) : run ? (
              <div className="panel my-run">
                <div className="my-run-main">
                  <div>
                    <span className="eyebrow">Your walk today</span>
                    <div className="big-num">
                      {fmt(run.score.total)} <small>pts</small>
                    </div>
                  </div>
                  <div className="my-run-side">
                    {run.rank !== null && <span className="rank-pill">#{run.rank}</span>}
                    {run.sealed.length > 0 && (
                      <span className="muted small">🧱 you sealed {run.sealed.length}</span>
                    )}
                  </div>
                </div>
                <div className="row wrap center">
                  <ShareButton share={share} onShare={() => void shareRun()} />
                  <Btn kind="secondary" onClick={() => beginPractice()}>
                    Practice walk
                  </Btn>
                </div>
                <p className="muted small center">
                  Come back tomorrow for a new maze. Tap any wall to see who sealed it.
                </p>
              </div>
            ) : (
              <div className="panel start-card">
                <p className="pitch">
                  One maze. Everyone walks it. <b>The crowd wears it down.</b>
                </p>
                <p className="muted small">{MODIFIER_INFO[state.layout.modifier].blurb}</p>
                <Btn onClick={() => void beginOfficial()} wide>
                  {state.me.started ? 'Resume your walk' : 'Walk today’s maze'}
                </Btn>
                <p className="muted small center">
                  One official walk per day. Your footsteps stay, and might seal a corridor for
                  everyone else.
                </p>
              </div>
            )}
          </section>

          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              { id: 'leaders', label: 'Leaders' },
              { id: 'fossils', label: 'Fossils' },
              { id: 'you', label: 'You' },
            ]}
          />
          {tab === 'leaders' && <Leaderboard me={state.me.username} refreshKey={lbKey} />}
          {tab === 'fossils' && <Archive onOpen={(d) => void openFossil(d)} />}
          {tab === 'you' && <Profile name={state.me.username} stats={state.me.stats} />}
          <Legend />
        </>
      )}

      {showTut && (
        <Tutorial
          onClose={() => {
            try {
              localStorage.setItem(TUT_KEY, '1');
            } catch {
              // ignore
            }
            setShowTut(false);
          }}
        />
      )}
    </div>
  );
};

const FossilStats = ({ f }: { f: FossilResponse }) => {
  const s = f.stats;
  return (
    <ul className="fossil-stats">
      <li>
        👣 <b>{fmt(s.players)}</b> explorers{s.ghosts > 0 ? ` (+${s.ghosts} demo ghosts)` : ''}
      </li>
      <li>
        🧱 <b>{s.sealedCount}</b> sealed · ⚡ <b>{s.crackedCount}</b> cracked
      </li>
      {s.bestRun && (
        <li>
          🏆 Top score: <b>{displayName(s.bestRun.name)}</b> · {fmt(s.bestRun.score)}
        </li>
      )}
      {s.rarestRun && (
        <li>
          🧭 Rarest path: <b>{displayName(s.rarestRun.name)}</b> · {s.rarestRun.fresh} fresh tiles
        </li>
      )}
      {s.topSealers[0] && (
        <li>
          🧱 Most walls sealed: <b>{displayName(s.topSealers[0].name)}</b> · {s.topSealers[0].count}
        </li>
      )}
    </ul>
  );
};

const Legend = () => (
  <details className="panel legend">
    <summary>How scoring works</summary>
    <ul>
      <li>
        <b>Footprints</b> show how many explorers crossed a tile today. When a tile has been walked
        by too many, it <b>collapses into a wall</b>, signed by whoever took the last step.
      </li>
      <li>
        If a collapse would cut the maze in two, the tile <b>cracks</b> instead: still walkable, but
        it costs 2 steps. The maze is always solvable.
      </li>
      <li>
        Score = 1000 + <b>Efficiency</b> (up to 300, for walking close to the shortest route) +{' '}
        <b>Rarity</b> (20 per untouched tile, less on worn ones) + <b>Relics</b> (100 each), all
        times the <b>Era bonus</b> (up to ×1.5 as the maze crumbles).
      </li>
      <li>
        Your walk uses the maze as it was when you started: a collapse mid-walk won’t trap you.
      </li>
      <li>
        Old walls crumble back into cracked floor after a few hours, so the maze breathes all day.
      </li>
    </ul>
  </details>
);
