import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';

export type RunsBucket = '0-5' | '6-10' | '11+';

export const BUCKETS: RunsBucket[] = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs: number): RunsBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: RunsBucket, actualRuns: number): {
  actualBucket: RunsBucket;
  points: number;
} {
  const actualBucket = bucketForRuns(actualRuns);
  if (predicted === actualBucket) return { actualBucket, points: 10 };
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actualBucket));
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}

export async function isOverLocked(matchId: string, innings: number, over: number): Promise<boolean> {
  // M4: Locked as soon as the over has started (at least one ball bowled in that over)
  const existing = await Ball.exists({ matchId, innings, over });
  return Boolean(existing);
}

export async function scoreCompletedOver(
  matchId: string,
  innings: number,
  over: number
): Promise<Array<{ userId: string; userName: string; bucket: RunsBucket; actualRuns: number; actualBucket: RunsBucket; points: number }>> {
  const overBalls = await Ball.find({ matchId, innings, over }).lean();
  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);

  const pending = await Prediction.find({ matchId, innings, over, scored: false });
  const results: Array<{
    userId: string;
    userName: string;
    bucket: RunsBucket;
    actualRuns: number;
    actualBucket: RunsBucket;
    points: number;
  }> = [];

  for (const pred of pending) {
    const { actualBucket, points } = scorePrediction(pred.bucket as RunsBucket, actualRuns);
    pred.actualRuns = actualRuns;
    pred.actualBucket = actualBucket;
    pred.points = points;
    pred.scored = true;
    await pred.save();
    results.push({
      userId: pred.userId.toString(),
      userName: pred.userName,
      bucket: pred.bucket as RunsBucket,
      actualRuns,
      actualBucket,
      points
    });
  }

  return results;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  points: number;
  predictions: number;
  exactHits: number;
  adjacentHits: number;
  accuracy: number;
  streak: number;
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const scoredPreds = await Prediction.find({ matchId, scored: true }).sort({ createdAt: 1 }).lean();
  const byUser = new Map<
    string,
    {
      userId: string;
      userName: string;
      points: number;
      predictions: number;
      exactHits: number;
      adjacentHits: number;
      streak: number;
    }
  >();

  for (const p of scoredPreds) {
    const uid = p.userId.toString();
    const cur = byUser.get(uid) ?? {
      userId: uid,
      userName: p.userName,
      points: 0,
      predictions: 0,
      exactHits: 0,
      adjacentHits: 0,
      streak: 0
    };
    cur.predictions += 1;
    cur.points += p.points ?? 0;
    if ((p.points ?? 0) === 10) {
      cur.exactHits += 1;
      cur.streak += 1;
    } else if ((p.points ?? 0) === 3) {
      cur.adjacentHits += 1;
      cur.streak += 1;
    } else {
      cur.streak = 0;
    }
    byUser.set(uid, cur);
  }

  return [...byUser.values()]
    .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.userName.localeCompare(b.userName))
    .map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
      accuracy: entry.predictions > 0 ? Math.round(((entry.exactHits + entry.adjacentHits) / entry.predictions) * 100) : 0
    }));
}
