import type { RunResult } from '../../shared/api';
import { ShareButton, type ShareState } from './ShareButton';
import { fmt } from './format';
import { Btn, CountUp } from './widgets';

export type ResultView = {
  official: boolean;
  result: Omit<RunResult, 'rank' | 'submittedAt' | 'day'> & { rank: number | null };
  players: number;
  relicTotal: number;
  username: string | null;
  note?: string | undefined;
};

export const ResultPanel = (props: {
  view: ResultView;
  onShare?: (() => void) | undefined;
  share?: ShareState;
  onPractice: () => void;
  onHome: () => void;
}) => {
  const { result: r, official } = props.view;
  const s = r.score;
  const detour = r.cost - r.minCost;
  const rows: { label: string; detail: string; value: number; sign: string }[] = [
    { label: 'Made it out', detail: 'base', value: s.base, sign: '' },
    {
      label: 'Efficiency',
      detail: detour <= 0 ? 'shortest route!' : `${r.cost} steps, best was ${r.minCost}`,
      value: s.efficiency,
      sign: '+',
    },
    {
      label: 'Rarity',
      detail: `${r.freshTiles} tiles nobody had walked`,
      value: s.rarity,
      sign: '+',
    },
    {
      label: 'Relics',
      detail: `${r.relics.length} of ${props.view.relicTotal}`,
      value: s.relics,
      sign: '+',
    },
  ];
  return (
    <div className="panel result" aria-live="polite">
      <div className="result-head">
        <span className="eyebrow">
          {official ? 'Official walk' : 'Practice walk · not counted'}
        </span>
        <div className="result-total">
          <CountUp value={s.total} ms={1400} delay={rows.length * 180} />
          <small>pts</small>
        </div>
        {official && r.rank !== null && (
          <div className="rank-line">
            #{r.rank} of {fmt(props.view.players)} explorers today
          </div>
        )}
      </div>
      <ul className="breakdown">
        {rows.map((row, k) => (
          <li key={row.label} style={{ animationDelay: `${k * 180}ms` }}>
            <span>
              {row.label}
              <small>{row.detail}</small>
            </span>
            <b>
              {row.sign}
              {fmt(row.value)}
            </b>
          </li>
        ))}
        <li style={{ animationDelay: `${rows.length * 180}ms` }} className="era">
          <span>
            Era bonus
            <small>the more the maze has crumbled, the more it pays</small>
          </span>
          <b>×{s.era.toFixed(2)}</b>
        </li>
      </ul>
      {official && (r.sealed.length > 0 || r.cracked.length > 0) && (
        <div className="sealed-callout">
          {r.sealed.length > 0 ? (
            <>
              🧱 Your footsteps{' '}
              <b>
                sealed {r.sealed.length} {r.sealed.length === 1 ? 'tile' : 'tiles'}
              </b>
              . They bear your name now, for everyone walking after you.
            </>
          ) : (
            <>
              ⚡ Your footsteps cracked {r.cracked.length} load-bearing{' '}
              {r.cracked.length === 1 ? 'tile' : 'tiles'}.
            </>
          )}
        </div>
      )}
      {props.view.note && <p className="muted small center">{props.view.note}</p>}
      <div className="row wrap center">
        {official && props.onShare && props.share && (
          <ShareButton share={props.share} onShare={props.onShare} />
        )}
        <Btn kind="secondary" onClick={props.onPractice}>
          Practice again
        </Btn>
        <Btn kind="ghost" onClick={props.onHome}>
          Back to the maze
        </Btn>
      </div>
    </div>
  );
};
