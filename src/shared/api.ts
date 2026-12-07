import type { ScoreBreakdown } from './core/run';
import type { Layout } from './core/tiles';

export type { ScoreBreakdown } from './core/run';
export type { Layout, Modifier } from './core/tiles';

export type SealInfo = { by: string; at: number; ghost?: boolean };

export type TileEventMsg = {
  i: number;
  kind: 'sealed' | 'cracked' | 'eroded';
  by: string;
  at: number;
};

export type UserStats = {
  streak: number;
  best: number;
  runs: number;
  sealed: number;
  relics: number;
  title: string;
};

export type RunResult = {
  day: string;
  score: ScoreBreakdown;
  cost: number;
  minCost: number;
  path: number[];
  relics: number[];
  freshTiles: number;
  sealed: number[];
  cracked: number[];
  rank: number | null;
  submittedAt: number;
};

export type DayView = {
  day: string;
  today: string;
  status: 'live' | 'fossil';
  layout: Layout;
  grid: string;
  wear: number[];
  version: number;
  players: number;
  ghosts: number;
  threshold: number;
  sealed: Record<string, SealInfo>;
  channel: string;
};

export type StateResponse = DayView & {
  todayPostId: string | null;
  me: {
    username: string | null;
    stats: UserStats | null;
    run: RunResult | null;
    started: boolean;
  };
};

export type SplashResponse = {
  day: string;
  status: 'live' | 'fossil';
  layout: Layout;
  grid: string;
  wear: number[];
  players: number;
  ghosts: number;
  threshold: number;
  sealedCount: number;
  myScore: number | null;
  myRank: number | null;
  streak: number;
};

export type StartResponse = {
  grid: string;
  wear: number[];
  minCost: number;
  stepLimit: number;
  startedAt: number;
  sealedFraction: number;
};

export type SubmitRequest = { moves: string; durationMs: number };

export type LiveUpdate = {
  type: 'update';
  day: string;
  version: number;
  grid: string;
  wear: number[];
  players: number;
  ghosts: number;
  threshold: number;
  events: TileEventMsg[];
  sealed: Record<string, SealInfo>;
};

export type SubmitResponse = { result: RunResult; update: LiveUpdate; stats: UserStats };

export type LeaderboardScope = 'day' | 'week' | 'streak';
export type LeaderboardEntry = { rank: number; name: string; score: number };
export type LeaderboardResponse = {
  scope: LeaderboardScope;
  label: string;
  entries: LeaderboardEntry[];
  me: LeaderboardEntry | null;
};

export type FossilStats = {
  players: number;
  ghosts: number;
  sealedCount: number;
  crackedCount: number;
  topSealers: { name: string; count: number }[];
  bestRun: { name: string; score: number } | null;
  rarestRun: { name: string; rarity: number; fresh: number } | null;
  hottest: { i: number; wear: number }[];
};

export type FossilResponse = {
  day: string;
  layout: Layout;
  grid: string;
  wear: number[];
  sealed: Record<string, SealInfo>;
  stats: FossilStats;
  postId: string | null;
};

export type ArchiveEntry = {
  day: string;
  modifier: Layout['modifier'];
  players: number;
  sealed: number;
  postId: string | null;
  grid: string;
  wear: number[];
};
export type ArchiveResponse = { days: ArchiveEntry[] };

export type ShareResponse = { ok: boolean; message: string; commentUrl?: string };

export type ErrorResponse = { status: 'error'; message: string };
