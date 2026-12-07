import type {
  ArchiveResponse,
  FossilResponse,
  LeaderboardResponse,
  LeaderboardScope,
  ShareResponse,
  SplashResponse,
  StartResponse,
  StateResponse,
  SubmitRequest,
  SubmitResponse,
} from '../shared/api';

export class ApiError extends Error {}

const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : `Request failed (${res.status})`;
    throw new ApiError(msg);
  }
  return body as T;
};

export const api = {
  state: () => call<StateResponse>('/api/state'),
  splash: () => call<SplashResponse>('/api/splash'),
  start: () => call<StartResponse>('/api/run/start', { method: 'POST', body: '{}' }),
  submit: (req: SubmitRequest) =>
    call<SubmitResponse>('/api/run/submit', { method: 'POST', body: JSON.stringify(req) }),
  leaderboard: (scope: LeaderboardScope) =>
    call<LeaderboardResponse>(`/api/leaderboard?scope=${scope}`),
  fossil: (day: string) => call<FossilResponse>(`/api/fossil/${day}`),
  archive: () => call<ArchiveResponse>('/api/archive'),
  today: () => call<{ postId: string | null }>('/api/today'),
  share: () => call<ShareResponse>('/api/share', { method: 'POST', body: '{}' }),
};
