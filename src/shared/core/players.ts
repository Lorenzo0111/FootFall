/** Username recorded for demo bots. Ghosts never appear on leaderboards. */
export const GHOST = 'ghost';

export const isGhost = (name: string): boolean => name === GHOST;

/** How a player is named in UI text and comments, e.g. "u/alice" or "a demo ghost". */
export const displayName = (name: string): string => (isGhost(name) ? 'a demo ghost' : `u/${name}`);
