export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export interface Ball {
  matchId: string;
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
  extraType: 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
  isWicket: boolean;
  dismissal: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  label: string;
  commentary: string;
  commentaryStatus: 'pending' | 'ready';
  commentarySource?: string;
  createdAt?: string;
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
  fallOfWickets: Array<{ wicketNumber: number; score: number; overs: string; batter: string; dismissal: string }>;
  currentOverBalls: Ball[];
  overTotals: Array<{ over: number; runs: number; wickets: number; legalBalls: number; complete: boolean }>;
}

export interface InningsSummary {
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  highlights: string[];
  generatedBy?: string;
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
  lastBall: Ball | null;
  lastSeq: number;
  nextPredictOver: number;
  startedOvers: number[];
  resultText: string;
  isCompleted: boolean;
}

export interface MatchItem {
  id: string;
  matchId: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  oversLimit: number;
  status: 'live' | 'upcoming' | 'completed';
  scheduledAt?: string | null;
  teamA: { code: string; name: string; color: string };
  teamB: { code: string; name: string; color: string };
  resultText?: string;
  scoreboard: MatchScoreboard;
  inningsSummaries: InningsSummary[];
  wsClients?: number;
  simulatorRunning?: boolean;
  simulatorIntervalMs?: number;
  cycleNumber?: number;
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

export interface UserPrediction {
  id: string;
  innings: number;
  over: number;
  bucket: '0-5' | '6-10' | '11+';
  actualRuns: number | null;
  actualBucket: '0-5' | '6-10' | '11+' | null;
  points: number | null;
  scored: boolean;
}

export interface ChatMsg {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: 'fan' | 'admin';
  text: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: string;
  seqRange: { from: number; to: number };
}
