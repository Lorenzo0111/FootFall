import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import type { Dir, Layout } from '../../shared/core/tiles';
import { BoardRenderer, type GhostWalker } from '../render/board';
import type { Walk } from '../walk';

export type BoardProps = {
  layout: Layout;
  grid: string;
  wear: readonly number[];
  threshold: number;
  walk?: Walk | null;
  ghosts?: GhostWalker[];
  pathLine?: readonly number[] | undefined;
  selected?: number;
  avatarUrl?: string | undefined;
  maxSize?: number;
  showHeat?: boolean;
  onTap?: (tile: number, at: { x: number; y: number }) => void;
  onSwipe?: (dir: Dir) => void;
  onFrame?: (now: number) => void;
  onRenderer?: (r: BoardRenderer | null) => void;
  className?: string;
  label?: string;
  overlay?: ReactNode;
};

const EMPTY: readonly number[] = [];

export const Board = (props: BoardProps) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rRef = useRef<BoardRenderer | null>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => {
    propsRef.current = props;
  });

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const r = new BoardRenderer(canvas);
    rRef.current = r;
    r.onFrame = (now) => {
      const p = propsRef.current;
      p.onFrame?.(now);
      r.walk = p.walk ? p.walk.view() : null;
    };
    const fit = () => {
      const max = propsRef.current.maxSize ?? 560;
      r.resize(Math.min(max, wrap.clientWidth));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    r.start();
    propsRef.current.onRenderer?.(r);
    return () => {
      ro.disconnect();
      r.stop();
      rRef.current = null;
      propsRef.current.onRenderer?.(null);
    };
  }, []);

  useEffect(() => {
    const r = rRef.current;
    if (!r) return;
    r.setData(props.layout, props.grid, props.wear, props.threshold);
    r.ghosts = props.ghosts ?? [];
    r.pathLine = props.pathLine ?? EMPTY;
    r.selected = props.selected ?? -1;
    r.showHeat = props.showHeat ?? true;
  }, [
    props.layout,
    props.grid,
    props.wear,
    props.threshold,
    props.ghosts,
    props.pathLine,
    props.selected,
    props.showHeat,
  ]);

  useEffect(() => {
    const r = rRef.current;
    if (!r) return;
    if (!props.avatarUrl) {
      r.avatar = null;
      return;
    }
    const img = new Image();
    img.src = props.avatarUrl;
    r.avatar = img;
  }, [props.avatarUrl]);

  // Pointer input: short tap → tile, drag → swipe direction.
  const down = useRef<{ x: number; y: number; id: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 22 && props.onSwipe) {
      props.onSwipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy > 0 ? 'D' : 'U');
      return;
    }
    const r = rRef.current;
    if (!r || !props.onTap) return;
    const tile = r.tileAt(e.clientX, e.clientY);
    if (tile < 0) return;
    const c = r.tileCenter(tile);
    props.onTap(tile, c);
  };

  return (
    <div ref={wrapRef} className={`board ${props.className ?? ''}`}>
      <div className="board-inner">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={props.label ?? 'Maze board'}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (down.current = null)}
        />
        {props.overlay}
      </div>
    </div>
  );
};
