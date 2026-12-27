import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Ball, ChatMsg, InningsSummary, LeaderboardEntry, MatchItem } from '../types';

export type WsStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

interface UseMatchStreamResult {
  match: MatchItem | null;
  balls: Ball[];
  chat: ChatMsg[];
  leaderboard: LeaderboardEntry[];
  summaries: InningsSummary[];
  status: WsStatus;
  lastSeq: number;
  latencyMs: number | null;
  wsClients: number;
  loading: boolean;
  error: string | null;
  refreshSnapshot: () => Promise<void>;
  setLeaderboard: React.Dispatch<React.SetStateAction<LeaderboardEntry[]>>;
  appendChat: (msg: ChatMsg) => void;
  wicketAlerts: boolean;
  toggleWicketAlerts: () => Promise<void>;
}

const OFFLINE_CACHE_PREFIX = 'krikbuzz_scorecard_';

export function useMatchStream(matchId: string): UseMatchStreamResult {
  const [match, setMatch] = useState<MatchItem | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [status, setStatus] = useState<WsStatus>('connecting');
  const [lastSeq, setLastSeq] = useState(0);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [wsClients, setWsClients] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wicketAlerts, setWicketAlerts] = useState(
    () => typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('krikbuzz_wicket_alerts') === 'on'
  );

  const lastSeqRef = useRef(0);
  const wicketAlertsRef = useRef(wicketAlerts);
  wicketAlertsRef.current = wicketAlerts;

  const notifyWicket = useCallback((ball: Ball) => {
    if (!wicketAlertsRef.current || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const title = `WICKET! ${ball.batter} out (${ball.battingTeam})`;
    const body = `${ball.over - 1}.${ball.ballInOver} · ${ball.bowler} strikes (${ball.dismissal || 'out'})`;
    if (navigator.serviceWorker?.controller) {
      void navigator.serviceWorker.ready.then((reg) =>
        reg.showNotification(title, { body, icon: '/icon.svg', data: { url: `/matches/${ball.matchId}` } })
      );
    } else {
      new Notification(title, { body, icon: '/icon.svg' });
    }
  }, []);

  const toggleWicketAlerts = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    if (wicketAlerts) {
      setWicketAlerts(false);
      localStorage.setItem('krikbuzz_wicket_alerts', 'off');
      return;
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
      localStorage.setItem('krikbuzz_wicket_alerts', 'on');
    }
  }, [wicketAlerts]);

  const refreshMatchOnly = useCallback(async () => {
    try {
      const m = await api.getMatch(matchId);
      setMatch(m);
      setSummaries(m.inningsSummaries || []);
      setWsClients(m.wsClients ?? 0);
      localStorage.setItem(`${OFFLINE_CACHE_PREFIX}${matchId}`, JSON.stringify(m));
    } catch {
      const cached = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
      if (cached) {
        try {
          setMatch(JSON.parse(cached) as MatchItem);
        } catch {
          // ignore
        }
      }
    }
  }, [matchId]);

  const refreshSnapshot = useCallback(async () => {
    try {
      const [mRes, bRes, cRes, lRes] = await Promise.all([
        api.getMatch(matchId),
        api.getBalls(matchId, 0),
        api.getChat(matchId),
        api.getLeaderboard(matchId)
      ]);
      setMatch(mRes);
      setSummaries(mRes.inningsSummaries || []);
      setWsClients(mRes.wsClients ?? 0);
      setBalls(bRes.balls);
      setChat(cRes.messages);
      setLeaderboard(lRes.leaderboard);
      const maxSeq = bRes.balls.length > 0 ? bRes.balls[bRes.balls.length - 1].seq : 0;
      lastSeqRef.current = maxSeq;
      setLastSeq(maxSeq);
      localStorage.setItem(`${OFFLINE_CACHE_PREFIX}${matchId}`, JSON.stringify(mRes));
      setError(null);
    } catch (err) {
      const cached = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
      if (cached) {
        try {
          setMatch(JSON.parse(cached) as MatchItem);
          setStatus('offline');
          setError('Offline mode — showing last cached scorecard.');
          return;
        } catch {
          // fall through
        }
      }
      setError((err as Error).message || 'Could not load match data.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  const appendChat = useCallback((msg: ChatMsg) => {
    setChat((prev) => (prev.some((c) => c.id === msg.id) ? prev : [...prev.slice(-99), msg]));
  }, []);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    void refreshSnapshot();

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const since = lastSeqRef.current;
      const envWsBase = (import.meta.env.VITE_WS_BASE || '').replace(/\/+$/, '');
      const wsBase =
        envWsBase ||
        (window.location.hostname.endsWith('.vercel.app') ? 'wss://cricket-live-ifba.vercel.app' : '');
      const wsUrl = wsBase
        ? `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`
        : `${protocol}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        attempt = 0;
        setStatus('connected');
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const data = JSON.parse(event.data as string);
          if (data.type === 'connected') {
            if (typeof data.clients === 'number') setWsClients(data.clients);
            return;
          }
          if (data.type === 'match_reset') {
            lastSeqRef.current = 0;
            setLastSeq(0);
            setBalls([]);
            void refreshSnapshot();
            return;
          }
          if (data.type === 'ball') {
            const incoming = data as Ball;
            if (incoming.createdAt) {
              const delta = Date.now() - new Date(incoming.createdAt).getTime();
              if (delta >= 0 && delta < 30_000) setLatencyMs(delta);
            }
            if (incoming.seq > lastSeqRef.current) {
              lastSeqRef.current = incoming.seq;
              setLastSeq(incoming.seq);
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === incoming.seq)) return prev;
              const next = [...prev, incoming].sort((a, b) => a.seq - b.seq);
              return next;
            });
            if (incoming.isWicket) notifyWicket(incoming);
            void refreshMatchOnly();
            return;
          }
          if (data.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === data.seq
                  ? { ...b, commentary: data.commentary, commentaryStatus: 'ready', commentarySource: data.commentarySource }
                  : b
              )
            );
            return;
          }
          if (data.type === 'chat') {
            appendChat(data as ChatMsg);
            return;
          }
          if (data.type === 'leaderboard' && Array.isArray(data.leaderboard)) {
            setLeaderboard(data.leaderboard);
            return;
          }
          if (data.type === 'innings_summary' && data.summary) {
            setSummaries((prev) => {
              const filtered = prev.filter((s) => s.innings !== data.summary.innings);
              return [...filtered, data.summary as InningsSummary];
            });
          }
        } catch {
          // ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(5000, 600 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    // Wait briefly so initial snapshot populates lastSeq before opening WS replay stream
    const bootTimer = window.setTimeout(connect, 250);

    return () => {
      active = false;
      window.clearTimeout(bootTimer);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [matchId, refreshSnapshot, refreshMatchOnly, appendChat, notifyWicket]);

  return {
    match,
    balls,
    chat,
    leaderboard,
    summaries,
    status,
    lastSeq,
    latencyMs,
    wsClients,
    loading,
    error,
    refreshSnapshot,
    setLeaderboard,
    appendChat,
    wicketAlerts,
    toggleWicketAlerts
  };
}
