/**
 * Local stand-in for `@devvit/web/server`, used only by `pnpm preview`.
 * In-memory Redis (with WATCH/MULTI/EXEC), a fake Reddit client, realtime over
 * Server-Sent Events. Lets the real API routes run without a Reddit login.
 */
type Listener = (channel: string, msg: unknown) => void;
const listeners = new Set<Listener>();
export const onRealtime = (fn: Listener) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

type Ctx = {
  postId: string | undefined;
  postData: Record<string, unknown> | undefined;
  username: string | undefined;
  userId: string | undefined;
  subredditName: string;
  snoovatar: string | undefined;
};
export const context: Ctx = {
  postId: 't3_preview',
  postData: undefined,
  username: 'preview_player',
  userId: 't2_preview',
  subredditName: 'footfall_dev',
  snoovatar: undefined,
};

// ── Redis ───────────────────────────────────────────────────────────────────

const strings = new Map<string, string>();
const hashes = new Map<string, Map<string, string>>();
const zsets = new Map<string, Map<string, number>>();

const h = (k: string) => {
  let m = hashes.get(k);
  if (!m) hashes.set(k, (m = new Map()));
  return m;
};
const z = (k: string) => {
  let m = zsets.get(k);
  if (!m) zsets.set(k, (m = new Map()));
  return m;
};
const sorted = (k: string) =>
  [...z(k).entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));

const ops = {
  get: async (k: string) => strings.get(k),
  set: async (k: string, v: string, o?: { nx?: boolean }) => {
    if (o?.nx && strings.has(k)) return '';
    strings.set(k, v);
    return 'OK';
  },
  exists: async (...keys: string[]) =>
    keys.filter((k) => strings.has(k) || hashes.has(k) || zsets.has(k)).length,
  del: async (...keys: string[]) => {
    for (const k of keys) {
      strings.delete(k);
      hashes.delete(k);
      zsets.delete(k);
    }
  },
  incrBy: async (k: string, n: number) => {
    const v = Number(strings.get(k) ?? 0) + n;
    strings.set(k, String(v));
    return v;
  },
  hGet: async (k: string, f: string) => hashes.get(k)?.get(f),
  hSet: async (k: string, fv: Record<string, string>) => {
    const m = h(k);
    for (const [f, v] of Object.entries(fv)) m.set(f, v);
    return Object.keys(fv).length;
  },
  hSetNX: async (k: string, f: string, v: string) => {
    const m = h(k);
    if (m.has(f)) return 0;
    m.set(f, v);
    return 1;
  },
  hGetAll: async (k: string) => Object.fromEntries(hashes.get(k) ?? []),
  hDel: async (k: string, fs: string[]) => {
    let n = 0;
    for (const f of fs) if (hashes.get(k)?.delete(f)) n++;
    return n;
  },
  hIncrBy: async (k: string, f: string, n: number) => {
    const m = h(k);
    const v = Number(m.get(f) ?? 0) + n;
    m.set(f, String(v));
    return v;
  },
  zAdd: async (k: string, ...members: { member: string; score: number }[]) => {
    for (const m of members) z(k).set(m.member, m.score);
    return members.length;
  },
  zIncrBy: async (k: string, member: string, n: number) => {
    const v = (z(k).get(member) ?? 0) + n;
    z(k).set(member, v);
    return v;
  },
  zScore: async (k: string, member: string) => zsets.get(k)?.get(member),
  zCard: async (k: string) => zsets.get(k)?.size ?? 0,
  zRank: async (k: string, member: string) => {
    const i = sorted(k).findIndex(([m]) => m === member);
    return i < 0 ? undefined : i;
  },
  zRange: async (k: string, start: number, stop: number, o?: { reverse?: boolean }) => {
    let all = sorted(k);
    if (o?.reverse) all = all.reverse();
    return all.slice(start, stop + 1).map(([member, score]) => ({ member, score }));
  },
};

type Op = () => Promise<unknown>;
const makeTx = () => {
  let queue: Op[] | null = null;
  const tx: Record<string, unknown> = {
    multi: async () => {
      queue = [];
    },
    exec: async () => {
      const q = queue ?? [];
      queue = null;
      const out: unknown[] = [];
      for (const op of q) out.push(await op());
      return out;
    },
    discard: async () => {
      queue = null;
    },
    unwatch: async () => tx,
  };
  for (const [name, fn] of Object.entries(ops)) {
    tx[name] = async (...args: unknown[]) => {
      if (queue) queue.push(() => (fn as (...a: unknown[]) => Promise<unknown>)(...args));
      else await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      return tx;
    };
  }
  return tx;
};

export const redis = { ...ops, watch: async (..._keys: string[]) => makeTx() };

// ── Reddit, realtime, settings ──────────────────────────────────────────────

let postN = 0;
export const reddit = {
  getCurrentUsername: async () => context.username,
  submitCustomPost: async (o: { title: string; postData?: Record<string, unknown> }) => {
    const id = `t3_preview${++postN}`;
    console.log(`[preview] post created ${id}: ${o.title}`);
    return { id, permalink: `/r/${context.subredditName}/comments/${id}` };
  },
  submitComment: async (o: { id: string; text: string; runAs?: string }) => {
    console.log(`[preview] comment on ${o.id} as ${o.runAs}:\n${o.text}\n`);
    return {
      id: 't1_preview',
      permalink: '/r/footfall_dev/comments/preview/c',
      distinguish: async () => undefined,
    };
  },
  setUserFlair: async (o: { username: string; text?: string }) =>
    console.log(`[preview] flair u/${o.username}: ${o.text}`),
};

export const realtime = {
  send: async (channel: string, msg: unknown) => {
    for (const l of listeners) l(channel, msg);
  },
};

export const settings = { get: async () => undefined };
export const scheduler = { runJob: async () => 'job' };
export const createServer = () => {
  throw new Error('not used in preview');
};
export const getServerPort = () => 0;
