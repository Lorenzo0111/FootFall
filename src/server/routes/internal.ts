import { Hono } from 'hono';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { dayKey } from '../../shared/core/dates';
import { buildDemoArchive, rollover } from '../core/rollover';
import { runGhosts } from '../core/runs';
import { getGhostsPerHour } from '../core/settings';

export const internal = new Hono();

const postUrl = (postId: string) =>
  `https://reddit.com/r/${context.subredditName}/comments/${postId.replace(/^t3_/, '')}`;

// ── Triggers ────────────────────────────────────────────────────────────────

internal.post('/triggers/on-app-install', async (c) => {
  try {
    const { postId } = await rollover();
    return c.json<TriggerResponse>({
      status: 'success',
      message: `Footfall installed; today's post ${postId}`,
    });
  } catch (e) {
    console.error('Footfall install failed', e);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to create the first maze' },
      400
    );
  }
});

internal.post('/triggers/on-app-upgrade', async (c) => {
  try {
    await rollover();
  } catch (e) {
    console.error('Footfall upgrade rollover failed', e);
  }
  return c.json<TriggerResponse>({ status: 'success', message: 'ok' });
});

// ── Scheduler ───────────────────────────────────────────────────────────────

internal.post('/scheduler/daily-rollover', async (c) => {
  try {
    const r = await rollover();
    console.log(`Footfall rollover → ${r.day} (${r.postId})`);
  } catch (e) {
    console.error('Footfall rollover failed', e);
  }
  return c.json({ status: 'ok' });
});

/** Optional demo trickle: a few labelled ghosts every 15 minutes, so a tiny demo sub stays alive. */
internal.post('/scheduler/ghost-trickle', async (c) => {
  try {
    const perHour = await getGhostsPerHour();
    if (perHour > 0) {
      const exact = perHour / 4;
      const n = Math.floor(exact) + (Math.random() < exact % 1 ? 1 : 0);
      if (n > 0) await runGhosts(dayKey(), n);
    }
  } catch (e) {
    console.error('Footfall ghost trickle failed', e);
  }
  return c.json({ status: 'ok' });
});

// ── Moderator menu ──────────────────────────────────────────────────────────

internal.post('/menu/post-today', async (c) => {
  try {
    const { postId } = await rollover();
    if (!postId)
      return c.json<UiResponse>({
        showToast: 'Today’s maze is being created, try again in a moment.',
      });
    return c.json<UiResponse>({ navigateTo: postUrl(postId) });
  } catch (e) {
    console.error(e);
    return c.json<UiResponse>({ showToast: 'Could not create today’s maze' }, 400);
  }
});

internal.post('/menu/ghosts', async (c) =>
  c.json<UiResponse>({
    showForm: {
      name: 'ghostsForm',
      form: {
        title: 'Summon demo ghosts',
        description:
          'Ghosts are bots that walk today’s maze and wear it down, so a small community can see the mechanic. ' +
          'They are labelled as ghosts everywhere and never appear on leaderboards.',
        fields: [{ name: 'count', label: 'How many ghosts?', type: 'number', defaultValue: 10 }],
        acceptLabel: 'Summon',
      },
    },
  })
);

internal.post('/form/ghosts', async (c) => {
  try {
    const { count } = await c.req.json<{ count?: number }>();
    const r = await runGhosts(dayKey(), typeof count === 'number' ? count : 10);
    return c.json<UiResponse>({
      showToast: `👻 Ghosts walked. ${r.sealed} sealed, ${r.cracked} cracked.`,
    });
  } catch (e) {
    console.error(e);
    return c.json<UiResponse>({ showToast: 'Ghosts got lost, try again.' }, 400);
  }
});

internal.post('/menu/archive', async (c) =>
  c.json<UiResponse>({
    showForm: {
      name: 'archiveForm',
      form: {
        title: 'Build demo archive',
        description:
          'Simulates past days with labelled ghosts so the fossil archive is not empty. Existing days are kept.',
        fields: [
          { name: 'days', label: 'Days back (max 14)', type: 'number', defaultValue: 5 },
          { name: 'ghosts', label: 'Ghosts per day', type: 'number', defaultValue: 40 },
        ],
        acceptLabel: 'Build',
      },
    },
  })
);

internal.post('/form/archive', async (c) => {
  try {
    const { days, ghosts } = await c.req.json<{ days?: number; ghosts?: number }>();
    const made = await buildDemoArchive(
      typeof days === 'number' ? days : 5,
      Math.max(1, Math.min(300, typeof ghosts === 'number' ? ghosts : 40))
    );
    return c.json<UiResponse>({
      showToast: made.length ? `🦴 Fossils added: ${made.join(', ')}` : 'Archive already full.',
    });
  } catch (e) {
    console.error(e);
    return c.json<UiResponse>({ showToast: 'Could not build the archive' }, 400);
  }
});
