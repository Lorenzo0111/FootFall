/** Every Redis key the app uses, in one place. */
export const K = {
  meta: (d: string) => `day:${d}:meta`,
  grid: (d: string) => `day:${d}:grid`,
  wear: (d: string) => `day:${d}:wear`,
  sealed: (d: string) => `day:${d}:sealed`,
  sealers: (d: string) => `day:${d}:sealers`,
  starts: (d: string) => `day:${d}:start`,
  runs: (d: string) => `day:${d}:runs`,
  dayLb: (d: string) => `day:${d}:lb`,
  fossil: (d: string) => `day:${d}:fossil`,
  fossilComment: (d: string) => `day:${d}:fossil-comment`,
  postLock: (d: string) => `day:${d}:post-lock`,
  /** username → permalink of their share comment ('' while posting). */
  shared: (d: string) => `day:${d}:shared`,
  weekLb: (w: string) => `week:${w}:lb`,
  bestStreakLb: () => 'lb:best-streak',
  user: (name: string) => `user:${name}`,
  post: (postId: string) => `post:${postId}`,
  days: () => 'days',
} as const;

/** Realtime channel per day. Channel names must be simple identifiers. */
export const channelFor = (day: string): string => `footfall_${day.replace(/-/g, '_')}`;
