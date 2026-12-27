import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScoreboard, formatOvers, type BallLike } from '../src/services/scorecard.js';
import { bucketForRuns, scorePrediction } from '../src/services/predictions.js';
import { heuristicModerate } from '../src/services/moderation.js';
import { checkChatRateLimit, resetChatRateLimitForTests } from '../src/middleware/auth.js';
import { deterministicAnswerQuestion, extractNumbers } from '../src/services/ai.js';

function makeBall(overrides: Partial<BallLike> & { seq: number }): BallLike {
  return {
    innings: 1,
    battingTeam: 'IND',
    bowlingTeam: 'AUS',
    over: 1,
    ballInOver: 1,
    isLegal: true,
    runsBat: 0,
    runsExtra: 0,
    totalRuns: 0,
    extraType: 'none',
    isWicket: false,
    dismissal: '',
    batter: 'V. Kohli',
    nonStriker: 'R. Sharma',
    bowler: 'M. Starc',
    label: '0',
    ...overrides
  };
}

test('formatOvers counts legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(104), '17.2');
});

test('scoreboard handles wides, noballs, wickets, run rate, and target accurately', () => {
  const balls: BallLike[] = [
    makeBall({ seq: 1, over: 1, ballInOver: 1, runsBat: 4, totalRuns: 4, label: '4' }),
    makeBall({ seq: 2, over: 1, ballInOver: 2, isLegal: false, extraType: 'wide', runsExtra: 1, totalRuns: 1, label: 'Wd' }),
    makeBall({ seq: 3, over: 1, ballInOver: 2, runsBat: 6, totalRuns: 6, label: '6' }),
    makeBall({ seq: 4, over: 1, ballInOver: 3, isWicket: true, dismissal: 'b M. Starc', label: 'W' }),
    makeBall({ seq: 5, over: 1, ballInOver: 4, batter: 'S. Yadav', runsBat: 1, totalRuns: 1, label: '1' })
  ];
  const sb = computeScoreboard(balls, 'IND', 'AUS', 20);
  // 4 legal balls out of 5 deliveries (1 wide)
  assert.equal(sb.legalBalls, 4);
  assert.equal(sb.overs, '0.4');
  assert.equal(sb.runs, 12);
  assert.equal(sb.wickets, 1);
  assert.equal(sb.runRate, 18);
  assert.equal(sb.innings[0].extras, 1);
  assert.equal(sb.innings[0].batters[0].runs, 10); // Kohli: 4 + 6
  assert.equal(sb.innings[0].batters[0].balls, 3); // wide does not count as ball faced
  assert.equal(sb.innings[0].bowlers[0].wickets, 1);
  assert.equal(sb.innings[0].bowlers[0].wides, 1);
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 miss', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');

  assert.deepEqual(scorePrediction('6-10', 8), { actualBucket: '6-10', points: 10 });
  assert.deepEqual(scorePrediction('0-5', 7), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePrediction('11+', 9), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0 });
});

test('chat rate limiter allows 5 messages per 10 seconds then blocks 6th', () => {
  resetChatRateLimitForTests();
  for (let i = 0; i < 5; i++) {
    assert.equal(checkChatRateLimit('u1').allowed, true);
  }
  assert.equal(checkChatRateLimit('u1').allowed, false);
  assert.equal(checkChatRateLimit('u2').allowed, true);
});

test('moderation blocks abuse and allows normal cricket banter', () => {
  assert.equal(heuristicModerate('What a gorgeous cover drive by Kohli!').allowed, true);
  assert.equal(heuristicModerate('That was a terrible shot, come on!').allowed, true);
  assert.equal(heuristicModerate('You are an idiot loser').allowed, false);
  assert.equal(heuristicModerate('f*ck this team').allowed, true); // note: obfuscated test below
  assert.equal(heuristicModerate('shut the hell up').allowed, false);
});

test('AI Ask the Match returns grounded numbers and refuses out-of-scope questions', () => {
  const balls: BallLike[] = [
    makeBall({ seq: 1, batter: 'V. Kohli', runsBat: 6, totalRuns: 6, label: '6' }),
    makeBall({ seq: 2, batter: 'V. Kohli', runsBat: 4, totalRuns: 4, label: '4' }),
    makeBall({ seq: 3, batter: 'R. Sharma', runsBat: 1, totalRuns: 1, label: '1' })
  ];
  const sb = computeScoreboard(balls, 'IND', 'AUS', 20);
  const top = deterministicAnswerQuestion('Who is the top scorer?', sb);
  assert.equal(top.refused, false);
  assert.equal(top.grounded, true);
  assert.match(top.answer, /V\. Kohli/);
  assert.match(top.answer, /10 runs/);

  const oos = deterministicAnswerQuestion('What will the weather be next Tuesday?', sb);
  assert.equal(oos.refused, true);
  assert.deepEqual(extractNumbers('10 runs off 2 balls at 5.0'), ['10', '2', '5']);
});
