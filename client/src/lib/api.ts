import type { AskResponse, Ball, ChatMsg, LeaderboardEntry, MatchItem, User, UserPrediction } from '../types';

const TOKEN_KEY = 'krikbuzz_token';
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {})
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const err = new Error(
      `API returned non-JSON response (${res.status}). Check backend URL / proxy configuration.`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`) as Error & {
      status?: number;
      data?: unknown;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

export const api = {
  health: () => request<{ status: string; wsClients?: number }>('/api/health'),
  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name })
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  me: () => request<{ user: User }>('/api/auth/me'),
  getMatches: () => request<{ matches: MatchItem[] }>('/api/matches'),
  getMatch: (id: string) => request<MatchItem>(`/api/matches/${id}`),
  getBalls: (id: string, since = 0) => request<{ balls: Ball[] }>(`/api/matches/${id}/balls?since=${since}`),
  submitPrediction: (id: string, innings: number, over: number, bucket: '0-5' | '6-10' | '11+') =>
    request<{ prediction: UserPrediction }>(`/api/matches/${id}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket })
    }),
  getMyPredictions: (id: string) => request<{ predictions: UserPrediction[] }>(`/api/matches/${id}/predictions/me`),
  getLeaderboard: (id: string) => request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${id}/leaderboard`),
  getChat: (id: string) => request<{ messages: ChatMsg[] }>(`/api/matches/${id}/chat`),
  sendChat: (id: string, text: string) =>
    request<{ message: ChatMsg; remaining: number }>(`/api/matches/${id}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text })
    }),
  askMatch: (id: string, question: string) =>
    request<AskResponse>(`/api/matches/${id}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question })
    }),
  simulate: (id: string, event: 'random' | 'four' | 'six' | 'wicket' | 'dot' | 'wide' = 'random') =>
    request<{ ball: Ball; wsClients: number }>(`/api/matches/${id}/simulate`, {
      method: 'POST',
      body: JSON.stringify({ event })
    }),
  toggleSimulator: (id: string) =>
    request<{ running: boolean; intervalMs: number }>(`/api/matches/${id}/simulator/toggle`, {
      method: 'POST'
    }),
  resetMatch: (id: string) =>
    request<{ status: string }>(`/api/matches/${id}/reset`, {
      method: 'POST'
    })
};
