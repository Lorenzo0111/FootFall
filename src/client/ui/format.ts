/** Plain formatting helpers shared by UI components (kept out of .tsx so Fast Refresh stays happy). */

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export const timeAgo = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h}h ago`;
};
