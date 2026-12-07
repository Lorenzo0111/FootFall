import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Dir, Modifier } from '../../shared/core/tiles';
import { MODIFIER_INFO } from '../../shared/core/dates';
import { isMuted, setMuted, sfx, unlockAudio } from '../audio';

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export const Wordmark = ({ small = false }: { small?: boolean }) => (
  <div className={`wordmark ${small ? 'small' : ''}`} aria-label="Footfall">
    <span>F</span>
    <span>O</span>
    <span>O</span>
    <span>T</span>
    <span className="dot">·</span>
    <span>F</span>
    <span>A</span>
    <span>L</span>
    <span>L</span>
  </div>
);

export const ModifierChip = ({ modifier }: { modifier: Modifier }) => (
  <span className={`chip chip-${modifier}`} title={MODIFIER_INFO[modifier].blurb}>
    {MODIFIER_INFO[modifier].name}
  </span>
);

export const SoundToggle = () => {
  const [m, setM] = useState(isMuted());
  return (
    <button
      className="icon-btn"
      aria-label={m ? 'Unmute sounds' : 'Mute sounds'}
      onClick={() => {
        unlockAudio();
        setMuted(!m);
        setM(!m);
        if (m) sfx.ui();
      }}
    >
      {m ? (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
          <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
          <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
          <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
          <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
};

export const Btn = (props: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  wide?: boolean;
  label?: string;
}) => (
  <button
    className={`btn btn-${props.kind ?? 'primary'} ${props.wide ? 'wide' : ''}`}
    disabled={props.disabled}
    aria-label={props.label}
    onClick={() => {
      unlockAudio();
      sfx.ui();
      props.onClick?.();
    }}
  >
    {props.children}
  </button>
);

export const Tabs = <T extends string>(props: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) => (
  <div className="tabs" role="tablist">
    {props.options.map((o) => (
      <button
        key={o.id}
        role="tab"
        aria-selected={props.value === o.id}
        className={props.value === o.id ? 'active' : ''}
        onClick={() => {
          sfx.ui();
          props.onChange(o.id);
        }}
      >
        {o.label}
      </button>
    ))}
  </div>
);

/** Animated number that rolls up to its value. */
export const CountUp = ({ value, ms = 900, delay = 0, prefix = '' }: { value: number; ms?: number; delay?: number; prefix?: string }) => {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delay;
    const a = from.current;
    let lastTick = 0;
    const loop = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - start) / ms));
      const v = a + (value - a) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      if (k > 0 && k < 1 && t - lastTick > 70) {
        sfx.tick();
        lastTick = t;
      }
      if (k < 1) raf = requestAnimationFrame(loop);
      else from.current = value;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, delay]);
  return (
    <>
      {prefix}
      {fmt(shown)}
    </>
  );
};

const ARROW_PATH: Record<Dir, string> = {
  U: 'M12 6l6 8H6z',
  D: 'M12 18l6-8H6z',
  L: 'M6 12l8-6v12z',
  R: 'M18 12l-8-6v12z',
};

export const DPad = ({ onDir }: { onDir: (d: Dir) => void }) => {
  const btn = (d: Dir, label: string) => (
    <button
      className={`dpad-${d}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        unlockAudio();
        onDir(d);
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        <path d={ARROW_PATH[d]} fill="currentColor" />
      </svg>
    </button>
  );
  return (
    <div className="dpad">
      {btn('U', 'Step up')}
      {btn('L', 'Step left')}
      {btn('R', 'Step right')}
      {btn('D', 'Step down')}
    </div>
  );
};

export const timeAgo = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h}h ago`;
};

export const Countdown = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = 86_400_000 - (now % 86_400_000);
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return (
    <span className="mono">
      {h}:{String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
    </span>
  );
};
