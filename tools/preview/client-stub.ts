/**
 * Local stand-in for `@devvit/web/client`, used only by `pnpm preview`.
 */
const params = new URLSearchParams(location.search);

export const context = {
  postId: 't3_preview',
  username: params.get('user') ?? 'preview_player',
  userId: 't2_preview',
  subredditName: 'footfall_dev',
  snoovatar: undefined as string | undefined,
  postData: undefined,
};

const toastEl = () => {
  let el = document.getElementById('preview-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'preview-toast';
    el.style.cssText =
      'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#f4e4c8;color:#1f1510;padding:8px 14px;border-radius:8px;font:14px system-ui;z-index:99;transition:opacity .3s';
    document.body.appendChild(el);
  }
  return el;
};

export function showToast(t: string | { text: string }): void {
  const el = toastEl();
  el.textContent = typeof t === 'string' ? t : t.text;
  el.style.opacity = '1';
  setTimeout(() => (el.style.opacity = '0'), 2500);
}

export const navigateTo = (url: string) => console.log('[preview] navigateTo', url);
export const navigateToPost = (id: string) => showToast(`Would open post ${id}`);
export const showLoginPrompt = () => showToast('Would prompt login');
export const requestExpandedMode = (_e: Event, entry: string) => {
  location.href = `/${entry}.html${location.search}`;
};

const sources = new Map<string, EventSource>();
export const connectRealtime = <T>(o: { channel: string; onMessage: (m: T) => void }) => {
  const es = new EventSource(`/__realtime?channel=${encodeURIComponent(o.channel)}`);
  es.onmessage = (ev) => o.onMessage(JSON.parse(ev.data) as T);
  sources.set(o.channel, es);
  return { disconnect: async () => es.close() };
};
export const disconnectRealtime = (channel: string) => {
  sources.get(channel)?.close();
  sources.delete(channel);
};
