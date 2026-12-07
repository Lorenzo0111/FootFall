import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal in-memory stand-in for the few Redis calls ensureDailyPost makes.
const store = vi.hoisted(() => ({
  strings: new Map<string, string>(),
  hashes: new Map<string, Record<string, string>>(),
  ttl: new Map<string, number>(),
}));
const submitCustomPost = vi.hoisted(() => vi.fn<(opts: unknown) => Promise<{ id: string }>>());

vi.mock('@devvit/web/server', () => ({
  redis: {
    hGet: async (k: string, f: string) => store.hashes.get(k)?.[f],
    hSet: async (k: string, v: Record<string, string>) => {
      store.hashes.set(k, { ...store.hashes.get(k), ...v });
      return Object.keys(v).length;
    },
    set: async (k: string, v: string) => {
      store.strings.set(k, v);
      return 'OK';
    },
    incrBy: async (k: string, n: number) => {
      const v = Number(store.strings.get(k) ?? 0) + n;
      store.strings.set(k, String(v));
      return v;
    },
    expire: async (k: string, s: number) => {
      store.ttl.set(k, s);
    },
    del: async (...keys: string[]) => {
      for (const k of keys) {
        store.strings.delete(k);
        store.hashes.delete(k);
        store.ttl.delete(k);
      }
    },
  },
  reddit: { submitCustomPost },
}));
vi.mock('./day', () => ({ ensureDay: async () => {}, loadDay: async () => null }));

const { ensureDailyPost } = await import('./rollover');
const { K } = await import('./keys');

const DAY = '2026-12-07';

describe('ensureDailyPost', () => {
  beforeEach(() => {
    store.strings.clear();
    store.hashes.clear();
    store.ttl.clear();
    submitCustomPost.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('creates the post once and puts a TTL on the lock', async () => {
    submitCustomPost.mockResolvedValue({ id: 't3_abc' });
    expect(await ensureDailyPost(DAY)).toBe('t3_abc');
    expect(await ensureDailyPost(DAY)).toBe('t3_abc');
    expect(submitCustomPost).toHaveBeenCalledTimes(1);
    expect(store.ttl.get(K.postLock(DAY))).toBe(60);
    expect(store.strings.get(K.post('t3_abc'))).toBe(DAY);
  });

  it('releases the lock when post creation fails, so the next call can retry', async () => {
    submitCustomPost.mockRejectedValueOnce(new Error('reddit down'));
    await expect(ensureDailyPost(DAY)).rejects.toThrow('reddit down');
    expect(store.strings.has(K.postLock(DAY))).toBe(false);

    submitCustomPost.mockResolvedValueOnce({ id: 't3_retry' });
    expect(await ensureDailyPost(DAY)).toBe('t3_retry');
  });

  it('returns null while another call holds the lock', async () => {
    store.strings.set(K.postLock(DAY), '1');
    expect(await ensureDailyPost(DAY)).toBeNull();
    expect(submitCustomPost).not.toHaveBeenCalled();
  });
});
