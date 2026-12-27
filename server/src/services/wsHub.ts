import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { connectMongo } from '../db/mongo.js';
import { Ball } from '../models/Ball.js';

interface ClientEntry {
  ws: WebSocket;
  matchId: string;
  replaying: boolean;
  buffer: Array<{ seq: number; raw: string }>;
  lastSentSeq: number;
}

const REDIS_CHANNEL = 'krikbuzz:broadcast';

export interface BroadcastPayload {
  type: 'ball' | 'commentary' | 'chat' | 'prediction_scored' | 'leaderboard' | 'innings_summary' | 'match_reset';
  matchId: string;
  seq?: number;
  [key: string]: unknown;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clientsByMatch = new Map<string, Set<ClientEntry>>();
  private redisPub: Redis | null = null;
  private redisSub: Redis | null = null;

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url || '/ws');
    });

    if (env.redisUrl) {
      this.initRedis();
    }

    // Heartbeat keep-alive so dead mobile connections drop cleanly
    const interval = setInterval(() => {
      if (!this.wss) return;
      for (const client of this.wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
          client.ping();
        }
      }
    }, 30_000);
    interval.unref?.();
    console.log(`[ws] WebSocket hub attached on /ws (instance=${env.instanceId})`);
  }

  private initRedis(): void {
    try {
      this.redisPub = new Redis(env.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
      this.redisSub = new Redis(env.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });

      Promise.all([this.redisPub.connect(), this.redisSub.connect()])
        .then(async () => {
          await this.redisSub?.subscribe(REDIS_CHANNEL);
          this.redisSub?.on('message', (_channel, message) => {
            try {
              const envelope = JSON.parse(message) as { origin: string; payload: BroadcastPayload };
              if (envelope.origin === env.instanceId) return; // already sent locally
              this.deliverLocal(envelope.payload);
            } catch {
              // ignore malformed pub/sub message
            }
          });
          console.log(`[redis] Pub/Sub connected at ${env.redisUrl}`);
        })
        .catch((err) => {
          console.warn('[redis] Unavailable, running in single-instance WS mode:', (err as Error).message);
          this.redisPub = null;
          this.redisSub = null;
        });
    } catch {
      this.redisPub = null;
      this.redisSub = null;
    }
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    const parsed = new URL(rawUrl, 'http://localhost');
    const matchId = parsed.searchParams.get('matchId') || 'demo';
    const sinceParam = parsed.searchParams.get('since');
    const sinceSeq = sinceParam !== null && sinceParam !== '' ? Math.max(0, Number(sinceParam) || 0) : null;

    const entry: ClientEntry = {
      ws,
      matchId,
      replaying: sinceSeq !== null,
      buffer: [],
      lastSentSeq: sinceSeq ?? 0
    };

    let set = this.clientsByMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(matchId, set);
    }
    set.add(entry);

    ws.on('close', () => {
      set?.delete(entry);
      if (set && set.size === 0) this.clientsByMatch.delete(matchId);
    });
    ws.on('error', () => {
      set?.delete(entry);
    });

    // If client passes ?since=<seq>, strictly replay every missed ball in ascending order BEFORE live ones
    if (sinceSeq !== null) {
      try {
        await connectMongo();
        const missed = await Ball.find({ matchId, seq: { $gt: sinceSeq } })
          .sort({ seq: 1 })
          .lean();

        for (const ball of missed) {
          if (ws.readyState !== WebSocket.OPEN) break;
          ws.send(JSON.stringify(formatBallMessage(ball)));
          entry.lastSentSeq = ball.seq;
        }

        // Flush any live balls buffered during replay without gaps or duplicates
        const buffered = entry.buffer.sort((a, b) => a.seq - b.seq);
        entry.buffer = [];
        for (const item of buffered) {
          if (item.seq > entry.lastSentSeq && ws.readyState === WebSocket.OPEN) {
            ws.send(item.raw);
            entry.lastSentSeq = item.seq;
          }
        }
      } catch (err) {
        console.error('[ws] Replay failed:', err);
      } finally {
        entry.replaying = false;
      }
    }

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'connected',
          matchId,
          replayedFrom: sinceSeq,
          lastSeq: entry.lastSentSeq,
          instanceId: env.instanceId,
          clients: this.getClientCount(matchId)
        })
      );
    }
  }

  broadcast(payload: BroadcastPayload): void {
    // Local immediate fan-out (<1ms in-process serialize once)
    this.deliverLocal(payload);

    // Optional G1 cross-instance fan-out via Redis Pub/Sub
    if (this.redisPub && this.redisPub.status === 'ready') {
      void this.redisPub.publish(
        REDIS_CHANNEL,
        JSON.stringify({ origin: env.instanceId, payload })
      );
    }
  }

  private deliverLocal(payload: BroadcastPayload): void {
    const clients = this.clientsByMatch.get(payload.matchId);
    if (!clients || clients.size === 0) return;

    const raw = JSON.stringify(payload);
    for (const entry of clients) {
      if (entry.ws.readyState !== WebSocket.OPEN) continue;

      if (payload.type === 'ball' && typeof payload.seq === 'number') {
        if (entry.replaying) {
          entry.buffer.push({ seq: payload.seq, raw });
          continue;
        }
        if (payload.seq <= entry.lastSentSeq) continue; // deduplicate
        entry.lastSentSeq = payload.seq;
      }

      entry.ws.send(raw);
    }
  }

  getClientCount(matchId?: string): number {
    if (matchId) return this.clientsByMatch.get(matchId)?.size ?? 0;
    let total = 0;
    for (const set of this.clientsByMatch.values()) total += set.size;
    return total;
  }

  close(): void {
    this.wss?.close();
    this.redisPub?.disconnect();
    this.redisSub?.disconnect();
  }
}

export function formatBallMessage(ball: Record<string, unknown> & { matchId: string; seq: number }): BroadcastPayload {
  return {
    type: 'ball',
    matchId: ball.matchId,
    seq: ball.seq,
    innings: ball.innings,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: ball.isLegal,
    runsBat: ball.runsBat,
    runsExtra: ball.runsExtra,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    dismissal: ball.dismissal,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    label: ball.label,
    commentary: ball.commentary || '',
    commentaryStatus: ball.commentaryStatus || 'pending',
    commentarySource: ball.commentarySource || 'pending',
    createdAt: ball.createdAt
  };
}

export const wsHub = new WsHub();
