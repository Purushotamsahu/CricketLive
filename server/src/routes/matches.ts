import { Router } from 'express';
import { z } from 'zod';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { checkChatRateLimit, requireAdmin, requireAuth } from '../middleware/auth.js';
import { computeScoreboard, type BallLike } from '../services/scorecard.js';
import { getLeaderboard, isOverLocked } from '../services/predictions.js';
import { moderateChatMessage } from '../services/moderation.js';
import { askTheMatch } from '../services/ai.js';
import {
  advanceMatchByOneBall,
  isSimulatorRunning,
  resetDemoMatch,
  startSimulator,
  stopSimulator,
  type ForceEvent
} from '../services/simulator.js';
import { wsHub } from '../services/wsHub.js';
import { env } from '../config/env.js';

export const matchesRouter = Router();

// GET /api/matches
matchesRouter.get('/', async (_req, res) => {
  const matches = await Match.find().sort({ status: 1, updatedAt: -1 }).lean();
  const payload = await Promise.all(
    matches.map(async (m) => {
      const balls = (await Ball.find({ matchId: m.matchId }).sort({ seq: 1 }).lean()) as BallLike[];
      const scoreboard = computeScoreboard(balls, m.teamA.code, m.teamB.code, m.oversLimit);
      return {
        id: m.matchId,
        matchId: m.matchId,
        title: m.title,
        series: m.series,
        venue: m.venue,
        format: m.format,
        oversLimit: m.oversLimit,
        status: m.status,
        scheduledAt: m.scheduledAt,
        teamA: { code: m.teamA.code, name: m.teamA.name, color: m.teamA.color },
        teamB: { code: m.teamB.code, name: m.teamB.name, color: m.teamB.color },
        resultText: scoreboard.resultText || m.resultText || '',
        scoreboard,
        inningsSummaries: m.inningsSummaries || [],
        wsClients: wsHub.getClientCount(m.matchId)
      };
    })
  );
  res.json({ matches: payload });
});

// GET /api/matches/:id
matchesRouter.get('/:id', async (req, res) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const balls = (await Ball.find({ matchId: match.matchId }).sort({ seq: 1 }).lean()) as BallLike[];
  const scoreboard = computeScoreboard(balls, match.teamA.code, match.teamB.code, match.oversLimit);
  res.json({
    id: match.matchId,
    matchId: match.matchId,
    title: match.title,
    series: match.series,
    venue: match.venue,
    format: match.format,
    oversLimit: match.oversLimit,
    status: match.status,
    cycleNumber: match.cycleNumber,
    teamA: { code: match.teamA.code, name: match.teamA.name, color: match.teamA.color },
    teamB: { code: match.teamB.code, name: match.teamB.name, color: match.teamB.color },
    scoreboard,
    inningsSummaries: match.inningsSummaries || [],
    wsClients: wsHub.getClientCount(match.matchId),
    simulatorRunning: isSimulatorRunning(),
    simulatorIntervalMs: env.simulatorIntervalMs
  });
});

// GET /api/matches/:id/balls?since=<seq>
matchesRouter.get('/:id/balls', async (req, res) => {
  const matchId = String(req.params.id);
  const match = await Match.exists({ matchId });
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const sinceRaw = req.query.since;
  const since = sinceRaw !== undefined && sinceRaw !== '' ? Math.max(0, Number(sinceRaw) || 0) : 0;
  const balls = await Ball.find({ matchId, seq: { $gt: since } })
    .sort({ seq: 1 })
    .lean();
  res.json({ balls });
});

// POST /api/matches/:id/predictions
const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+'])
});

matchesRouter.post('/:id/predictions', requireAuth, async (req, res) => {
  const matchId = String(req.params.id);
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide innings (1|2), over (>=1), and bucket ("0-5"|"6-10"|"11+").' });
    return;
  }

  const { innings, over, bucket } = parsed.data;
  if (over > match.oversLimit) {
    res.status(400).json({ error: `Over must be between 1 and ${match.oversLimit}.` });
    return;
  }

  // M4: Lock when over starts (any ball bowled in that innings+over)
  const locked = await isOverLocked(matchId, innings, over);
  if (locked) {
    res.status(409).json({ error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.` });
    return;
  }

  try {
    const created = await Prediction.create({
      matchId,
      userId: req.user!.id,
      userName: req.user!.name,
      innings,
      over,
      bucket
    });
    res.status(201).json({
      prediction: {
        id: created._id.toString(),
        matchId,
        innings,
        over,
        bucket,
        scored: false
      }
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      res.status(409).json({ error: 'You have already submitted a prediction for this over.' });
      return;
    }
    throw err;
  }
});

// GET /api/matches/:id/predictions/me
matchesRouter.get('/:id/predictions/me', requireAuth, async (req, res) => {
  const preds = await Prediction.find({ matchId: req.params.id, userId: req.user!.id })
    .sort({ innings: -1, over: -1 })
    .lean();
  res.json({
    predictions: preds.map((p) => ({
      id: p._id.toString(),
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      actualRuns: p.actualRuns,
      actualBucket: p.actualBucket,
      points: p.points,
      scored: p.scored,
      createdAt: p.createdAt
    }))
  });
});

// GET /api/matches/:id/leaderboard
matchesRouter.get('/:id/leaderboard', async (req, res) => {
  const match = await Match.exists({ matchId: req.params.id });
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const leaderboard = await getLeaderboard(req.params.id);
  res.json({ leaderboard });
});

// GET /api/matches/:id/chat
matchesRouter.get('/:id/chat', async (req, res) => {
  const messages = await ChatMessage.find({ matchId: req.params.id })
    .sort({ createdAt: -1 })
    .limit(60)
    .lean();
  res.json({
    messages: messages.reverse().map((m) => ({
      id: m._id.toString(),
      matchId: m.matchId,
      userId: m.userId.toString(),
      userName: m.userName,
      userRole: m.userRole,
      text: m.text,
      createdAt: m.createdAt
    }))
  });
});

// POST /api/matches/:id/chat
const chatSchema = z.object({
  text: z.string().trim().min(1).max(300)
});

matchesRouter.post('/:id/chat', requireAuth, async (req, res) => {
  const matchId = String(req.params.id);
  const match = await Match.exists({ matchId });
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }

  // Rate limit: 5 messages / 10 seconds per user
  const limit = checkChatRateLimit(req.user!.id);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.`,
      retryAfterMs: limit.retryAfterMs
    });
    return;
  }

  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Chat message must be 1–300 characters.' });
    return;
  }

  // AI Moderation -> HTTP 422 on abusive text
  const mod = await moderateChatMessage(parsed.data.text);
  if (!mod.allowed) {
    res.status(422).json({
      error: mod.reason,
      blocked: true,
      moderationSource: mod.source
    });
    return;
  }

  const saved = await ChatMessage.create({
    matchId,
    userId: req.user!.id,
    userName: req.user!.name,
    userRole: req.user!.role,
    text: parsed.data.text
  });

  const payload = {
    type: 'chat' as const,
    matchId,
    id: saved._id.toString(),
    userId: req.user!.id,
    userName: req.user!.name,
    userRole: req.user!.role,
    text: saved.text,
    createdAt: saved.createdAt
  };

  wsHub.broadcast(payload);
  res.status(201).json({ message: payload, remaining: limit.remaining });
});

// POST /api/matches/:id/ask
const askSchema = z.object({
  question: z.string().trim().min(2).max(300)
});

matchesRouter.post('/:id/ask', async (req, res) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid question (2–300 chars).' });
    return;
  }

  const balls = (await Ball.find({ matchId: match.matchId }).sort({ seq: 1 }).lean()) as BallLike[];
  const scoreboard = computeScoreboard(balls, match.teamA.code, match.teamB.code, match.oversLimit);
  const result = await askTheMatch(parsed.data.question, scoreboard);
  res.json(result);
});

// POST /api/matches/:id/simulate (ADMIN ONLY)
const simSchema = z
  .object({
    event: z.enum(['random', 'four', 'six', 'wicket', 'dot', 'wide']).optional()
  })
  .optional();

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const matchId = String(req.params.id);
  const parsed = simSchema.safeParse(req.body);
  const event: ForceEvent = parsed.success && parsed.data?.event ? parsed.data.event : 'random';
  const ball = await advanceMatchByOneBall(matchId, event);
  if (!ball) {
    res.status(404).json({ error: 'Match not found, busy, or already completed.' });
    return;
  }
  res.json({ ball, wsClients: wsHub.getClientCount(matchId) });
});

// POST /api/matches/:id/simulator/toggle (ADMIN ONLY)
matchesRouter.post('/:id/simulator/toggle', requireAuth, requireAdmin, (_req, res) => {
  if (isSimulatorRunning()) {
    stopSimulator();
  } else {
    startSimulator();
  }
  res.json({ running: isSimulatorRunning(), intervalMs: env.simulatorIntervalMs });
});

// POST /api/matches/:id/reset (ADMIN ONLY)
matchesRouter.post('/:id/reset', requireAuth, requireAdmin, async (req, res) => {
  const matchId = String(req.params.id);
  const match = await Match.exists({ matchId });
  if (!match) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  await resetDemoMatch(matchId);
  res.json({ status: 'reset', matchId });
});
