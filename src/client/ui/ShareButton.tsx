import { navigateTo } from '@devvit/web/client';
import { Btn } from './widgets';

export type ShareState = { sharing: boolean; shared: boolean; commentUrl: string | null };

/** Comment permalinks come back relative ("/r/…/comments/…"); navigateTo wants a full URL. */
const absolute = (url: string) => (url.startsWith('/') ? `https://www.reddit.com${url}` : url);

/** "Share in comments" until the first success, then a link to the comment (or a disabled "Shared"). */
export const ShareButton = ({ share, onShare }: { share: ShareState; onShare: () => void }) => {
  if (share.shared) {
    const url = share.commentUrl;
    return url ? (
      <Btn kind="secondary" onClick={() => navigateTo(absolute(url))}>
        View your comment
      </Btn>
    ) : (
      <Btn disabled>Shared ✓</Btn>
    );
  }
  return (
    <Btn onClick={onShare} disabled={share.sharing}>
      {share.sharing ? 'Posting…' : 'Share in comments'}
    </Btn>
  );
};
