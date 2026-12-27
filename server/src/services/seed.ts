import bcrypt from 'bcryptjs';
import { Match } from '../models/Match.js';
import { User } from '../models/User.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { generateDeterministicCommentary } from './ai.js';

const IND_LINEUP = [
  'R. Sharma',
  'Y. Jaiswal',
  'V. Kohli',
  'S. Yadav',
  'H. Pandya',
  'R. Pant',
  'R. Jadeja',
  'A. Patel',
  'J. Bumrah',
  'A. Singh',
  'K. Yadav'
];
const IND_BOWLERS = ['J. Bumrah', 'A. Singh', 'H. Pandya', 'K. Yadav', 'R. Jadeja', 'A. Patel'];

const AUS_LINEUP = [
  'T. Head',
  'D. Warner',
  'M. Marsh',
  'G. Maxwell',
  'M. Stoinis',
  'T. David',
  'M. Wade',
  'P. Cummins',
  'M. Starc',
  'A. Zampa',
  'J. Hazlewood'
];
const AUS_BOWLERS = ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell', 'M. Stoinis'];

export async function seedDatabase(): Promise<void> {
  // 1) Seed demo admin and sample fans so evaluation & walkthrough work immediately
  const adminEmail = 'admin@krikbuzz.live';
  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      email: adminEmail,
      passwordHash: await bcrypt.hash('admin123', 10),
      name: 'Match Admin',
      role: 'admin'
    });
  }

  const seedFans = [
    { email: 'rohan@krikbuzz.live', name: 'Rohan K.' },
    { email: 'aarav@krikbuzz.live', name: 'Aarav S.' },
    { email: 'maya@krikbuzz.live', name: 'Maya P.' },
    { email: 'priya@krikbuzz.live', name: 'Priya M.' },
    { email: 'vikram@krikbuzz.live', name: 'Vikram S.' }
  ];

  const fanDocs = [];
  for (const f of seedFans) {
    let doc = await User.findOne({ email: f.email });
    if (!doc) {
      doc = await User.create({
        email: f.email,
        passwordHash: await bcrypt.hash('fan1234', 10),
        name: f.name,
        role: 'fan'
      });
    }
    fanDocs.push(doc);
  }

  // 2) Ensure always-live 'demo' match exists
  let demo = await Match.findOne({ matchId: 'demo' });
  if (!demo) {
    demo = await Match.create({
      matchId: 'demo',
      title: 'IND vs AUS · T20 Live Demo',
      series: 'Super 8s · Live Match Centre',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T20',
      oversLimit: 20,
      status: 'live',
      teamA: { code: 'AUS', name: 'Australia', color: '#FFB300', lineup: AUS_LINEUP, bowlers: AUS_BOWLERS },
      teamB: { code: 'IND', name: 'India', color: '#00E676', lineup: IND_LINEUP, bowlers: IND_BOWLERS },
      inningsSummaries: []
    });
  }

  // Pre-seed a realistic live match state (1st innings finished at 168/6, 2nd innings live at 4.2 overs) only if empty
  const demoBallCount = await Ball.countDocuments({ matchId: 'demo' });
  if (demoBallCount === 0) {
    const balls: Array<Record<string, unknown>> = [];
    let seq = 0;

    // Fast-forward scripted realistic 1st innings (AUS 168/6 in 20 overs)
    const inn1Outcomes = [
      1, 0, 4, 0, 2, 1, 0, 6, 1, 0, 4, 0, 2, 1, 0, 1, 4, 2, 0, 1,
      4, 0, 1, 0, 2, 6, 1, 0, 1, 2, 0, 4, 1, 1, 0, 2, 1, 0, 4, 1,
      2, 0, 1, 4, 0, 1, 2, 0, 1, 1, 4, 0, 2, 1, 0, 1, 0, 6, 1, 2,
      1, 0, 4, 1, 0, 2, 1, 0, 1, 4, 0, 1, 2, 0, 6, 1, 0, 1, 2, 1,
      0, 4, 1, 0, 2, 1, 4, 0, 1, 2, 1, 0, 6, 1, 0, 2, 4, 1, 0, 1,
      2, 0, 1, 4, 1, 0, 2, 1, 0, 6, 1, 0, 4, 1, 2, 0, 1, 1, 4, 2
    ];
    const wicketIndices = new Set([15, 38, 63, 88, 102, 117]);

    let s = AUS_LINEUP[0];
    let ns = AUS_LINEUP[1];
    let nextIdx = 2;

    for (let i = 0; i < 120; i++) {
      seq += 1;
      const over = Math.floor(i / 6) + 1;
      const ballInOver = (i % 6) + 1;
      const bowler = IND_BOWLERS[(over - 1) % IND_BOWLERS.length];
      const isWicket = wicketIndices.has(i);
      const runsBat = isWicket ? 0 : inn1Outcomes[i];
      const label = isWicket ? 'W' : String(runsBat);
      const b = {
        matchId: 'demo',
        seq,
        innings: 1,
        battingTeam: 'AUS',
        bowlingTeam: 'IND',
        over,
        ballInOver,
        isLegal: true,
        runsBat,
        runsExtra: 0,
        totalRuns: runsBat,
        extraType: 'none',
        isWicket,
        dismissal: isWicket ? `c fielder b ${bowler}` : '',
        batter: s,
        nonStriker: ns,
        bowler,
        label,
        commentary: '',
        commentaryStatus: 'ready',
        commentarySource: 'fallback'
      };
      b.commentary = generateDeterministicCommentary(b);
      balls.push(b);

      if (isWicket) {
        s = AUS_LINEUP[nextIdx] || 'Batter';
        nextIdx += 1;
      } else if (runsBat % 2 === 1) {
        [s, ns] = [ns, s];
      }
      if (ballInOver === 6) {
        [s, ns] = [ns, s];
      }
    }

    // 2nd innings already underway (IND chasing — 4.2 overs live!)
    const inn2Outcomes = [4, 1, 0, 2, 6, 1, 0, 4, 1, 2, 0, 1, 6, 0, 1, 4, 0, 2, 1, 0, 4, 2, 1, 6, 4, 1];
    s = IND_LINEUP[0];
    ns = IND_LINEUP[1];
    nextIdx = 2;
    for (let i = 0; i < inn2Outcomes.length; i++) {
      seq += 1;
      const over = Math.floor(i / 6) + 1;
      const ballInOver = (i % 6) + 1;
      const bowler = AUS_BOWLERS[(over - 1) % AUS_BOWLERS.length];
      const isWicket = i === 13;
      const runsBat = isWicket ? 0 : inn2Outcomes[i];
      const b = {
        matchId: 'demo',
        seq,
        innings: 2,
        battingTeam: 'IND',
        bowlingTeam: 'AUS',
        over,
        ballInOver,
        isLegal: true,
        runsBat,
        runsExtra: 0,
        totalRuns: runsBat,
        extraType: 'none',
        isWicket,
        dismissal: isWicket ? `c keeper b ${bowler}` : '',
        batter: s,
        nonStriker: ns,
        bowler,
        label: isWicket ? 'W' : String(runsBat),
        commentary: '',
        commentaryStatus: 'ready',
        commentarySource: 'fallback'
      };
      b.commentary = generateDeterministicCommentary(b);
      balls.push(b);

      if (isWicket) {
        s = IND_LINEUP[nextIdx] || 'Batter';
        nextIdx += 1;
      } else if (runsBat % 2 === 1) {
        [s, ns] = [ns, s];
      }
      if (ballInOver === 6) [s, ns] = [ns, s];
    }

    await Ball.insertMany(balls);

    const inn1Runs = balls.filter((b) => b.innings === 1).reduce((acc, b) => acc + Number(b.totalRuns), 0);
    await Match.updateOne(
      { matchId: 'demo' },
      {
        $set: {
          lastSeq: seq,
          inningsSummaries: [
            {
              innings: 1,
              battingTeam: 'AUS',
              runs: inn1Runs,
              wickets: 6,
              overs: '20.0',
              highlights: [
                `AUS posted ${inn1Runs}/6 in 20.0 overs after a steady powerplay and late surge.`,
                `IND struck 6 times across the innings to keep the chase within reach.`,
                `Target set at ${inn1Runs + 1} for IND — follow live ball-by-ball updates below.`
              ],
              generatedBy: 'fallback',
              createdAt: new Date()
            }
          ]
        }
      }
    );

    // Seed leaderboard sample scored predictions for overs 1..4 of 2nd innings
    const predSeed = [
      { fan: fanDocs[0], overs: [ { over: 1, bucket: '11+', actual: 14, pts: 10 }, { over: 2, bucket: '6-10', actual: 8, pts: 10 }, { over: 3, bucket: '6-10', actual: 11, pts: 3 } ] },
      { fan: fanDocs[1], overs: [ { over: 1, bucket: '6-10', actual: 14, pts: 3 }, { over: 2, bucket: '6-10', actual: 8, pts: 10 }, { over: 3, bucket: '11+', actual: 11, pts: 10 } ] },
      { fan: fanDocs[2], overs: [ { over: 1, bucket: '11+', actual: 14, pts: 10 }, { over: 2, bucket: '0-5', actual: 8, pts: 3 }, { over: 3, bucket: '6-10', actual: 11, pts: 3 } ] },
      { fan: fanDocs[3], overs: [ { over: 1, bucket: '0-5', actual: 14, pts: 0 }, { over: 2, bucket: '6-10', actual: 8, pts: 10 }, { over: 3, bucket: '11+', actual: 11, pts: 10 } ] },
      { fan: fanDocs[4], overs: [ { over: 1, bucket: '6-10', actual: 14, pts: 3 }, { over: 2, bucket: '11+', actual: 8, pts: 3 }, { over: 3, bucket: '0-5', actual: 11, pts: 0 } ] }
    ];

    for (const row of predSeed) {
      for (const o of row.overs) {
        const actualBucket = o.actual <= 5 ? '0-5' : o.actual <= 10 ? '6-10' : '11+';
        await Prediction.updateOne(
          { matchId: 'demo', innings: 2, over: o.over, userId: row.fan._id },
          {
            $setOnInsert: {
              userName: row.fan.name,
              bucket: o.bucket,
              actualRuns: o.actual,
              actualBucket,
              points: o.pts,
              scored: true
            }
          },
          { upsert: true }
        );
      }
    }
  }

  // 3) Seed upcoming and completed fixture cards for Matches Home page
  const extras = [
    {
      matchId: 'eng-sa-t20',
      title: 'ENG vs SA · 3rd T20I',
      series: 'Bilateral Series',
      venue: "Lord's Cricket Ground, London",
      format: 'T20',
      oversLimit: 20,
      status: 'upcoming',
      scheduledAt: new Date(Date.now() + 3 * 3600_000),
      teamA: { code: 'ENG', name: 'England', color: '#38BDF8', lineup: ['P. Salt', 'J. Buttler'], bowlers: ['J. Archer'] },
      teamB: { code: 'SA', name: 'South Africa', color: '#00E676', lineup: ['Q. de Kock', 'A. Markram'], bowlers: ['K. Rabada'] }
    },
    {
      matchId: 'rcb-kkr-ipl',
      title: 'RCB vs KKR · T20 Classic',
      series: 'Premier T20 League',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      format: 'T20',
      oversLimit: 20,
      status: 'completed',
      resultText: 'RCB won by 5 wkts (18.4 ov)',
      teamA: { code: 'KKR', name: 'Kolkata', color: '#A855F7', lineup: ['S. Narine'], bowlers: ['V. Chakravarthy'] },
      teamB: { code: 'RCB', name: 'Bengaluru', color: '#FF3D57', lineup: ['V. Kohli'], bowlers: ['M. Siraj'] }
    }
  ];

  for (const m of extras) {
    await Match.updateOne({ matchId: m.matchId }, { $setOnInsert: m }, { upsert: true });
  }
}
