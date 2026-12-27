export interface BallLike {
  seq: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsBat: number;
  runsExtra: number;
  totalRuns: number;
  extraType?: string;
  isWicket: boolean;
  dismissal?: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  label: string;
  commentary?: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string;
  onStrike: boolean;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  overs: string;
  batter: string;
  dismissal: string;
}

export interface InningsScorecard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  powerplayRuns: number;
  lastFiveOvers: { runs: number; wickets: number; overs: number };
  batters: BatterStat[];
  bowlers: BowlerStat[];
  fallOfWickets: FallOfWicket[];
  currentOverBalls: BallLike[];
  overTotals: Array<{ over: number; runs: number; wickets: number; legalBalls: number; complete: boolean }>;
}

export interface MatchScoreboard {
  innings: InningsScorecard[];
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  winProbability: { teamA: number; teamB: number };
  activeStriker: BatterStat | null;
  activeNonStriker: BatterStat | null;
  activeBowler: BowlerStat | null;
  lastBall: BallLike | null;
  lastSeq: number;
  nextPredictOver: number;
  startedOvers: number[]; // overs in currentInnings that already have >=1 ball
  resultText: string;
  isCompleted: boolean;
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function buildInningsScorecard(balls: BallLike[], inningsNum: number): InningsScorecard {
  const inningsBalls = [...balls].filter((b) => b.innings === inningsNum).sort((a, b) => a.seq - b.seq);
  const first = inningsBalls[0];
  const last = inningsBalls[inningsBalls.length - 1];

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let powerplayRuns = 0;

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<number, { over: number; runs: number; wickets: number; legalBalls: number }>();

  const ensureBatter = (name: string): BatterStat => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: '',
        onStrike: false
      };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0
      };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  for (const ball of inningsBalls) {
    runs += ball.totalRuns;
    extras += ball.runsExtra;
    if (ball.over <= 6) powerplayRuns += ball.totalRuns;

    if (ball.isLegal) {
      legalBalls += 1;
    }

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBat;
    if (ball.runsBat === 4) batter.fours += 1;
    if (ball.runsBat === 6) batter.sixes += 1;

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noBalls += 1;
    const chargedToBowler = ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.totalRuns;
    bowler.runsConceded += chargedToBowler;

    const ovEntry = overMap.get(ball.over) ?? { over: ball.over, runs: 0, wickets: 0, legalBalls: 0 };
    ovEntry.runs += ball.totalRuns;
    if (ball.isLegal) ovEntry.legalBalls += 1;

    if (ball.isWicket) {
      wickets += 1;
      ovEntry.wickets += 1;
      batter.isOut = true;
      batter.dismissal = ball.dismissal || 'out';
      if (!(ball.dismissal || '').toLowerCase().includes('run out')) {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: ball.batter,
        dismissal: batter.dismissal
      });
    }

    overMap.set(ball.over, ovEntry);
  }

  for (const b of batterMap.values()) {
    b.strikeRate = b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0;
    b.onStrike = Boolean(last && b.name === last.batter && !b.isOut);
  }

  for (const bw of bowlerMap.values()) {
    bw.overs = formatOvers(bw.legalBalls);
    bw.economy = bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0;
  }

  const overTotals = [...overMap.values()]
    .sort((a, b) => a.over - b.over)
    .map((o) => ({ ...o, complete: o.legalBalls >= 6 }));

  const currentOverNum = last ? last.over : 1;
  const currentOverBalls = inningsBalls.filter((b) => b.over === currentOverNum);

  const lastFiveBalls = inningsBalls.slice(-30);
  const lastFiveLegal = lastFiveBalls.filter((b) => b.isLegal).length;
  const lastFiveOvers = {
    runs: lastFiveBalls.reduce((sum, b) => sum + b.totalRuns, 0),
    wickets: lastFiveBalls.reduce((sum, b) => sum + (b.isWicket ? 1 : 0), 0),
    overs: Number((lastFiveLegal / 6).toFixed(1))
  };

  return {
    innings: inningsNum,
    battingTeam: first?.battingTeam || '',
    bowlingTeam: first?.bowlingTeam || '',
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    extras,
    powerplayRuns,
    lastFiveOvers,
    batters: [...batterMap.values()],
    bowlers: [...bowlerMap.values()],
    fallOfWickets,
    currentOverBalls,
    overTotals
  };
}

export function computeScoreboard(
  balls: BallLike[],
  teamACode: string,
  teamBCode: string,
  oversLimit = 20
): MatchScoreboard {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  if (sorted.length === 0) {
    return {
      innings: [],
      currentInnings: 1,
      battingTeam: teamACode,
      bowlingTeam: teamBCode,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      target: null,
      runsNeeded: null,
      ballsRemaining: oversLimit * 6,
      requiredRunRate: null,
      winProbability: { teamA: 50, teamB: 50 },
      activeStriker: null,
      activeNonStriker: null,
      activeBowler: null,
      lastBall: null,
      lastSeq: 0,
      nextPredictOver: 1,
      startedOvers: [],
      resultText: '',
      isCompleted: false
    };
  }

  const inningsNums = [...new Set(sorted.map((b) => b.innings))].sort((a, b) => a - b);
  const inningsCards = inningsNums.map((n) => buildInningsScorecard(sorted, n));
  const firstInnings = inningsCards.find((i) => i.innings === 1) ?? null;
  const active = inningsCards[inningsCards.length - 1];
  const lastBall = sorted[sorted.length - 1];
  const maxLegalBalls = oversLimit * 6;

  let target: number | null = null;
  let runsNeeded: number | null = null;
  let ballsRemaining: number | null = maxLegalBalls - active.legalBalls;
  let requiredRunRate: number | null = null;
  let resultText = '';
  let isCompleted = false;

  if (active.innings === 2 && firstInnings) {
    target = firstInnings.runs + 1;
    runsNeeded = Math.max(0, target - active.runs);
    ballsRemaining = Math.max(0, maxLegalBalls - active.legalBalls);
    requiredRunRate = ballsRemaining > 0 ? calcRunRate(runsNeeded, ballsRemaining) : 0;

    if (active.runs >= target) {
      isCompleted = true;
      const wktsLeft = Math.max(0, 10 - active.wickets);
      resultText = `${active.battingTeam} won by ${wktsLeft} wkt${wktsLeft === 1 ? '' : 's'}`;
    } else if (active.wickets >= 10 || active.legalBalls >= maxLegalBalls) {
      isCompleted = true;
      if (active.runs === firstInnings.runs) {
        resultText = 'Match tied';
      } else {
        const margin = firstInnings.runs - active.runs;
        resultText = `${firstInnings.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  // Smooth deterministic win probability model
  let probA = 50;
  if (active.innings === 1) {
    const projected = active.legalBalls > 0 ? (active.runs / active.legalBalls) * maxLegalBalls : 165;
    const wicketsPenalty = active.wickets * 4;
    const scoreIndex = projected - wicketsPenalty - 160;
    const battingWin = Math.max(15, Math.min(85, Math.round(50 + scoreIndex * 0.6)));
    probA = active.battingTeam === teamACode ? battingWin : 100 - battingWin;
  } else if (target !== null && ballsRemaining !== null && runsNeeded !== null) {
    if (isCompleted) {
      if (active.runs >= target) {
        probA = active.battingTeam === teamACode ? 100 : 0;
      } else if (active.runs === (firstInnings?.runs ?? 0)) {
        probA = 50;
      } else {
        probA = active.battingTeam === teamACode ? 0 : 100;
      }
    } else {
      const rrr = requiredRunRate ?? 0;
      const crr = active.runRate || 7;
      const wktsInHand = 10 - active.wickets;
      const raw = 50 + (crr - rrr) * 7 + (wktsInHand - 5) * 4;
      const chaseWin = Math.max(5, Math.min(95, Math.round(raw)));
      probA = active.battingTeam === teamACode ? chaseWin : 100 - chaseWin;
    }
  }

  const startedOvers = active.overTotals.map((o) => o.over);
  const completedFullOvers = Math.floor(active.legalBalls / 6);
  const nextPredictOver = Math.min(oversLimit, completedFullOvers + (active.legalBalls % 6 === 0 && active.legalBalls > 0 ? 1 : 2));
  // Ensure the open over is always strictly unstarted
  const effectiveNextPredictOver = startedOvers.includes(nextPredictOver)
    ? Math.min(oversLimit, Math.max(...startedOvers, 0) + 1)
    : nextPredictOver;

  const activeStriker = active.batters.find((b) => b.name === lastBall.batter && !b.isOut) ?? null;
  const activeNonStriker = active.batters.find((b) => b.name === lastBall.nonStriker && !b.isOut) ?? null;
  const activeBowler = active.bowlers.find((b) => b.name === lastBall.bowler) ?? null;

  return {
    innings: inningsCards,
    currentInnings: active.innings,
    battingTeam: active.battingTeam,
    bowlingTeam: active.bowlingTeam,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    winProbability: { teamA: probA, teamB: 100 - probA },
    activeStriker,
    activeNonStriker,
    activeBowler,
    lastBall,
    lastSeq: lastBall.seq,
    nextPredictOver: effectiveNextPredictOver,
    startedOvers,
    resultText,
    isCompleted
  };
}
