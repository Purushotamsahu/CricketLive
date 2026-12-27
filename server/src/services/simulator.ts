import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { computeScoreboard, type BallLike } from './scorecard.js';
import { formatBallMessage, wsHub } from './wsHub.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';
import { getLeaderboard, scoreCompletedOver } from './predictions.js';
import { env } from '../config/env.js';

export type ForceEvent = 'random' | 'four' | 'six' | 'wicket' | 'dot' | 'wide';

interface SimulationState {
  timer: NodeJS.Timeout | null;
  running: boolean;
  advancing: Set<string>;
}

const state: SimulationState = {
  timer: null,
  running: false,
  advancing: new Set()
};

function pickOutcome(force: ForceEvent): {
  runsBat: number;
  runsExtra: number;
  extraType: 'none' | 'wide' | 'noball';
  isLegal: boolean;
  isWicket: boolean;
  dismissal: string;
  label: string;
} {
  if (force === 'four') {
    return { runsBat: 4, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '4' };
  }
  if (force === 'six') {
    return { runsBat: 6, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '6' };
  }
  if (force === 'wicket') {
    return { runsBat: 0, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: true, dismissal: 'c deep mid-wicket b bowler', label: 'W' };
  }
  if (force === 'dot') {
    return { runsBat: 0, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '0' };
  }
  if (force === 'wide') {
    return { runsBat: 0, runsExtra: 1, extraType: 'wide', isLegal: false, isWicket: false, dismissal: '', label: 'Wd' };
  }

  const r = Math.random();
  if (r < 0.24) return { runsBat: 0, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '0' };
  if (r < 0.56) return { runsBat: 1, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '1' };
  if (r < 0.70) return { runsBat: 2, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '2' };
  if (r < 0.73) return { runsBat: 3, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '3' };
  if (r < 0.85) return { runsBat: 4, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '4' };
  if (r < 0.91) return { runsBat: 6, runsExtra: 0, extraType: 'none', isLegal: true, isWicket: false, dismissal: '', label: '6' };
  if (r < 0.955) {
    const dismissals = ['b bowled', 'lbw', 'c cover', 'c behind', 'c long-on'];
    return {
      runsBat: 0,
      runsExtra: 0,
      extraType: 'none',
      isLegal: true,
      isWicket: true,
      dismissal: dismissals[Math.floor(Math.random() * dismissals.length)],
      label: 'W'
    };
  }
  if (r < 0.985) {
    return { runsBat: 0, runsExtra: 1, extraType: 'wide', isLegal: false, isWicket: false, dismissal: '', label: 'Wd' };
  }
  return { runsBat: 1, runsExtra: 1, extraType: 'noball', isLegal: false, isWicket: false, dismissal: '', label: 'Nb' };
}

function getActivePairs(
  balls: BallLike[],
  lineup: string[],
  bowlers: string[],
  innings: number
): { striker: string; nonStriker: string; bowler: string; over: number; nextLegalBallInOver: number; legalBallsInInnings: number } {
  const innBalls = balls.filter((b) => b.innings === innings).sort((a, b) => a.seq - b.seq);
  const legalCount = innBalls.filter((b) => b.isLegal).length;
  const over = Math.floor(legalCount / 6) + 1;
  const nextLegalBallInOver = (legalCount % 6) + 1;
  const bowler = bowlers[(over - 1) % bowlers.length] || 'Bowler';

  if (innBalls.length === 0) {
    return {
      striker: lineup[0] || 'Batter 1',
      nonStriker: lineup[1] || 'Batter 2',
      bowler,
      over,
      nextLegalBallInOver,
      legalBallsInInnings: legalCount
    };
  }

  let striker = lineup[0] || 'Batter 1';
  let nonStriker = lineup[1] || 'Batter 2';
  let nextBatterIdx = 2;

  for (const b of innBalls) {
    striker = b.batter;
    nonStriker = b.nonStriker;
    if (b.isWicket) {
      striker = lineup[nextBatterIdx] || `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
    } else if (b.runsBat % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const prev = innBalls[innBalls.length - 1];
  // Rotate strike at the start of a new over
  if (prev.isLegal && legalCount > 0 && legalCount % 6 === 0) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  return { striker, nonStriker, bowler, over, nextLegalBallInOver, legalBallsInInnings: legalCount };
}

export async function advanceMatchByOneBall(matchId: string, force: ForceEvent = 'random') {
  if (state.advancing.has(matchId)) {
    return null;
  }
  state.advancing.add(matchId);

  try {
    const match = await Match.findOne({ matchId });
    if (!match) return null;

    const existingBalls = (await Ball.find({ matchId }).sort({ seq: 1 }).lean()) as BallLike[];
    const board = computeScoreboard(existingBalls, match.teamA.code, match.teamB.code, match.oversLimit);

    // Loop forever when demo match finishes!
    if (board.isCompleted) {
      if (matchId === 'demo') {
        await resetDemoMatch(matchId);
        return advanceMatchByOneBall(matchId, force);
      }
      return null;
    }

    let currentInnings = board.currentInnings;
    const firstInn = board.innings.find((i) => i.innings === 1);
    const maxLegal = match.oversLimit * 6;

    // Switch to 2nd innings when 1st innings ends
    if (currentInnings === 1 && firstInn && (firstInn.wickets >= 10 || firstInn.legalBalls >= maxLegal)) {
      currentInnings = 2;
      match.status = 'live';
    }

    const isTeamABatting = currentInnings === 1;
    const batting = isTeamABatting ? match.teamA : match.teamB;
    const bowling = isTeamABatting ? match.teamB : match.teamA;

    const { striker, nonStriker, bowler, over, nextLegalBallInOver } = getActivePairs(
      existingBalls,
      batting.lineup,
      bowling.bowlers,
      currentInnings
    );

    const outcome = pickOutcome(force);
    const dismissalText = outcome.isWicket
      ? outcome.dismissal.replace('bowler', bowler).replace('b bowler', `b ${bowler}`)
      : '';
    const finalDismissal = outcome.isWicket
      ? dismissalText.includes('b ')
        ? dismissalText
        : `${dismissalText} b ${bowler}`
      : '';

    const seq = existingBalls.length > 0 ? existingBalls[existingBalls.length - 1].seq + 1 : 1;
    const totalRuns = outcome.runsBat + outcome.runsExtra;

    const created = await Ball.create({
      matchId,
      seq,
      innings: currentInnings,
      battingTeam: batting.code,
      bowlingTeam: bowling.code,
      over,
      ballInOver: nextLegalBallInOver,
      isLegal: outcome.isLegal,
      runsBat: outcome.runsBat,
      runsExtra: outcome.runsExtra,
      totalRuns,
      extraType: outcome.extraType,
      isWicket: outcome.isWicket,
      dismissal: finalDismissal,
      batter: striker,
      nonStriker,
      bowler,
      label: outcome.label,
      commentary: '',
      commentaryStatus: 'pending',
      commentarySource: 'pending'
    });

    match.lastSeq = seq;
    match.status = 'live';
    await match.save();

    const ballObj = created.toObject();

    // 1) IMMEDIATELY broadcast ball to all WS fans (<10ms; AI NEVER blocks live feed!)
    wsHub.broadcast(formatBallMessage(ballObj as Record<string, unknown> & { matchId: string; seq: number }));

    // 2) Fire async AI commentary generation in background & push update when ready
    void generateBallCommentary(ballObj).then(async ({ text, source }) => {
      try {
        await Ball.updateOne(
          { _id: created._id },
          { $set: { commentary: text, commentaryStatus: 'ready', commentarySource: source } }
        );
        wsHub.broadcast({
          type: 'commentary',
          matchId,
          seq,
          commentary: text,
          commentaryStatus: 'ready',
          commentarySource: source
        });
      } catch (err) {
        console.error('[ai] Failed to save commentary:', err);
      }
    });

    // 3) Check if over just completed -> score predictions & push updated leaderboard
    const updatedBalls = [...existingBalls, ballObj as BallLike];
    const overJustFinished = outcome.isLegal && nextLegalBallInOver === 6;
    if (overJustFinished) {
      void scoreCompletedOver(matchId, currentInnings, over).then(async (scored) => {
        if (scored.length > 0) {
          const leaderboard = await getLeaderboard(matchId);
          wsHub.broadcast({
            type: 'prediction_scored',
            matchId,
            innings: currentInnings,
            over,
            results: scored
          });
          wsHub.broadcast({
            type: 'leaderboard',
            matchId,
            leaderboard
          });
        }
      });
    }

    // 4) Check if innings or match just completed -> generate G2 AI Innings Summary (3 highlights)
    const updatedBoard = computeScoreboard(updatedBalls, match.teamA.code, match.teamB.code, match.oversLimit);
    const updatedInn = updatedBoard.innings.find((i) => i.innings === currentInnings);
    const inningsEnded =
      updatedInn &&
      (updatedInn.wickets >= 10 || updatedInn.legalBalls >= maxLegal || (currentInnings === 2 && updatedBoard.isCompleted));

    if (inningsEnded && updatedInn && !match.inningsSummaries.some((s) => s.innings === currentInnings)) {
      void generateInningsSummary(updatedInn).then(async ({ highlights, source }) => {
        try {
          const summaryDoc = {
            innings: updatedInn.innings,
            battingTeam: updatedInn.battingTeam,
            runs: updatedInn.runs,
            wickets: updatedInn.wickets,
            overs: updatedInn.overs,
            highlights,
            generatedBy: source,
            createdAt: new Date()
          };
          await Match.updateOne({ matchId }, { $push: { inningsSummaries: summaryDoc } });
          wsHub.broadcast({
            type: 'innings_summary',
            matchId,
            summary: summaryDoc
          });
        } catch (err) {
          console.error('[ai] Failed to save innings summary:', err);
        }
      });
    }

    if (updatedBoard.isCompleted && matchId !== 'demo') {
      await Match.updateOne(
        { matchId },
        { $set: { status: 'completed', resultText: updatedBoard.resultText } }
      );
    }

    return ballObj;
  } finally {
    state.advancing.delete(matchId);
  }
}

export async function resetDemoMatch(matchId = 'demo'): Promise<void> {
  await Ball.deleteMany({ matchId });
  await Match.updateOne(
    { matchId },
    {
      $set: { lastSeq: 0, status: 'live', resultText: '', inningsSummaries: [] },
      $inc: { cycleNumber: 1 }
    }
  );
  wsHub.broadcast({ type: 'match_reset', matchId, seq: 0 });
}

export function startSimulator(): void {
  if (state.running) return;
  state.running = true;
  state.timer = setInterval(() => {
    void advanceMatchByOneBall('demo', 'random').catch((err) => {
      console.error('[simulator] tick error:', err);
    });
  }, env.simulatorIntervalMs);
  state.timer.unref?.();
  console.log(`[simulator] Started always-live 'demo' match (interval=${env.simulatorIntervalMs}ms)`);
}

export function stopSimulator(): void {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  state.running = false;
}

export function isSimulatorRunning(): boolean {
  return state.running;
}
