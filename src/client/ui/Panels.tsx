import { useEffect, useRef, useState } from 'react';
import type {
  ArchiveEntry,
  LeaderboardResponse,
  LeaderboardScope,
  UserStats,
} from '../../shared/api';
import { MODIFIER_INFO, shortDay } from '../../shared/core/dates';
import { generateDay } from '../../shared/core/maze';
import { displayName, isGhost } from '../../shared/core/players';
import { api } from '../api';
import { BoardRenderer } from '../render/board';
import { fmt } from './format';
import { Tabs } from './widgets';

const who = (name: string) => (isGhost(name) ? '👻 demo ghost' : displayName(name));

export const Leaderboard = ({ me, refreshKey }: { me: string | null; refreshKey: number }) => {
  const [scope, setScope] = useState<LeaderboardScope>('day');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api
      .leaderboard(scope)
      .then((d) => {
        if (!live) return;
        setData(d);
        setErr(null);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [scope, refreshKey]);
  const unit = scope === 'streak' ? 'days' : 'pts';
  return (
    <div className="panel">
      <Tabs
        value={scope}
        onChange={setScope}
        options={[
          { id: 'day', label: 'Today' },
          { id: 'week', label: 'Week' },
          { id: 'streak', label: 'Streaks' },
        ]}
      />
      {err && <p className="muted">{err}</p>}
      {data && data.entries.length === 0 && (
        <p className="muted center">No footprints yet. Be the first to walk.</p>
      )}
      {data && data.entries.length > 0 && (
        <ol className="lb">
          {data.entries.map((e) => (
            <li key={e.name} className={e.name === me ? 'me' : ''}>
              <span className={`rank r${e.rank}`}>{e.rank}</span>
              <span className="name">{who(e.name)}</span>
              <span className="score">
                {fmt(e.score)} <small>{unit}</small>
              </span>
            </li>
          ))}
          {data.me && !data.entries.some((e) => e.name === data.me?.name) && (
            <li className="me detached">
              <span className="rank">{data.me.rank}</span>
              <span className="name">{who(data.me.name)}</span>
              <span className="score">
                {fmt(data.me.score)} <small>{unit}</small>
              </span>
            </li>
          )}
        </ol>
      )}
    </div>
  );
};

/** Tiny static render of a fossil, for archive rows. */
const MiniFossil = ({ entry }: { entry: ArchiveEntry }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { layout } = generateDay(entry.day);
    const r = new BoardRenderer(c);
    r.resize(64);
    r.setData(layout, entry.grid, entry.wear, Math.max(3, ...entry.wear));
    r.draw(performance.now());
  }, [entry]);
  return <canvas ref={ref} className="mini" aria-hidden />;
};

export const Archive = ({ onOpen }: { onOpen: (day: string) => void }) => {
  const [days, setDays] = useState<ArchiveEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api
      .archive()
      .then((r) => setDays(r.days))
      .catch((e: Error) => setErr(e.message));
  }, []);
  return (
    <div className="panel">
      <p className="muted small">
        Every midnight (UTC) the maze fossilizes. Revisit any of them in practice.
      </p>
      {err && <p className="muted">{err}</p>}
      {days && days.length === 0 && (
        <p className="muted center">No fossils yet. Come back tomorrow!</p>
      )}
      <ul className="archive">
        {days?.map((d) => (
          <li key={d.day}>
            <button onClick={() => onOpen(d.day)}>
              <MiniFossil entry={d} />
              <span className="a-main">
                <strong>{shortDay(d.day)}</strong>
                <span className="muted small">{MODIFIER_INFO[d.modifier].name}</span>
              </span>
              <span className="a-stats small">
                <span>👣 {fmt(d.players)}</span>
                <span>🧱 {d.sealed}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const Profile = ({ name, stats }: { name: string | null; stats: UserStats | null }) => {
  if (!name || !stats)
    return <div className="panel muted center">Log in to keep a streak and earn a title.</div>;
  return (
    <div className="panel">
      <div className="profile-head">
        <span className="title-badge">{stats.title}</span>
        <span className="muted">u/{name}</span>
      </div>
      <div className="stat-grid">
        <div>
          <strong>🔥 {stats.streak}</strong>
          <span>day streak</span>
        </div>
        <div>
          <strong>{stats.best}</strong>
          <span>best streak</span>
        </div>
        <div>
          <strong>{stats.runs}</strong>
          <span>mazes walked</span>
        </div>
        <div>
          <strong>🧱 {stats.sealed}</strong>
          <span>walls you sealed</span>
        </div>
        <div>
          <strong>🏺 {stats.relics}</strong>
          <span>relics found</span>
        </div>
      </div>
      <p className="muted small">
        Titles: <b>Pathfinder</b> (3-day streak) · <b>Relic Hunter</b> (10 relics) ·{' '}
        <b>Wallmaker</b> (10 walls sealed). Miss a day? One free shield per week keeps your streak
        alive.
      </p>
    </div>
  );
};
