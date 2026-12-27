import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000';
const WS_BASE = BASE.replace(/^http/, 'ws');

async function req<T>(path: string, opts: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

async function main() {
  console.log(`Running contract + 50-client WS load test against ${BASE}...`);

  // 1) Health check
  const health = await req<{ status: string }>('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  console.log('✓ GET /api/health');

  // 2) Auth signup + login + role enforcement
  const testEmail = `fan_${Date.now()}@test.local`;
  const signup = await req<{ token: string; user: { role: string } }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: testEmail, password: 'password123', name: 'Load Tester', role: 'admin' })
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.role, 'fan', 'Server must ignore client-supplied role');
  const fanToken = signup.data.token;
  console.log('✓ POST /api/auth/signup (role enforced as fan)');

  const adminLogin = await req<{ token: string; user: { role: string } }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' })
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;
  console.log('✓ POST /api/auth/login (admin)');

  // Fan cannot call simulate -> 403
  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` }
  });
  assert.equal(fanSim.status, 403);
  console.log('✓ POST /api/matches/demo/simulate enforces admin role (403 for fan)');

  // 3) Matches & balls replay REST contract
  const matches = await req<{ matches: Array<{ matchId: string; scoreboard: { currentInnings: number; nextPredictOver: number; lastSeq: number } }> }>('/api/matches');
  assert.equal(matches.status, 200);
  const demo = matches.data.matches.find((m) => m.matchId === 'demo');
  assert.ok(demo, 'demo match must exist');
  const startSeq = demo.scoreboard.lastSeq;
  console.log(`✓ GET /api/matches (demo lastSeq=${startSeq})`);

  const sinceSeq = Math.max(0, startSeq - 5);
  const ballsRes = await req<{ balls: Array<{ seq: number }> }>(`/api/matches/demo/balls?since=${sinceSeq}`);
  assert.equal(ballsRes.status, 200);
  assert.ok(ballsRes.data.balls.every((b) => b.seq > sinceSeq));
  console.log(`✓ GET /api/matches/demo/balls?since=${sinceSeq} (${ballsRes.data.balls.length} balls)`);

  // 4) Prediction creation + duplicate prevention (409)
  const predOver = Math.min(20, demo.scoreboard.nextPredictOver + 1);
  const pred1 = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: demo.scoreboard.currentInnings, over: predOver, bucket: '6-10' })
  });
  assert.equal(pred1.status, 201);
  const pred2 = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: demo.scoreboard.currentInnings, over: predOver, bucket: '11+' })
  });
  assert.equal(pred2.status, 409);
  console.log('✓ POST /api/matches/demo/predictions (no double predictions -> 409)');

  // 5) Leaderboard
  const lb = await req<{ leaderboard: unknown[] }>('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaderboard));
  console.log('✓ GET /api/matches/demo/leaderboard');

  // 6) Chat AI Moderation (422) + valid post
  const badChat = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'You are a stupid idiot' })
  });
  assert.equal(badChat.status, 422);
  console.log('✓ POST /api/matches/demo/chat AI moderation blocks abuse (HTTP 422)');

  const goodChat = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'What a match!!' })
  });
  assert.equal(goodChat.status, 201);
  console.log('✓ POST /api/matches/demo/chat allows clean message');

  // 7) Ask the Match grounded Q&A + refusal
  const askGood = await req<{ answer: string; refused: boolean }>('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' })
  });
  assert.equal(askGood.status, 200);
  assert.equal(askGood.data.refused, false);
  assert.ok(askGood.data.answer.length > 5);

  const askRefuse = await req<{ answer: string; refused: boolean }>('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the weather tomorrow in Mumbai?' })
  });
  assert.equal(askRefuse.status, 200);
  assert.equal(askRefuse.data.refused, true);
  console.log('✓ POST /api/matches/demo/ask grounded answer & refusal guardrail');

  // 8) 50-CLIENT CONCURRENT WS FAN-OUT (<1s) + RECONNECT REPLAY TEST
  const CLIENT_COUNT = 50;
  const sockets: WebSocket[] = [];
  const receivedAt = new Map<number, number>();
  const latestBefore = (await req<{ scoreboard: { lastSeq: number } }>('/api/matches/demo')).data.scoreboard.lastSeq;

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${latestBefore}`);
        sockets.push(ws);
        ws.on('open', () => resolve());
        ws.on('error', reject);
        ws.on('message', (buf) => {
          const msg = JSON.parse(buf.toString()) as { type: string; seq?: number };
          if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq === latestBefore + 1) {
            if (!receivedAt.has(idx)) receivedAt.set(idx, Date.now());
          }
        });
      });
    })
  );

  // Trigger 1 admin ball and time fan-out to ALL 50 clients
  const t0 = Date.now();
  const sim = await req<{ ball: { seq: number } }>('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ event: 'four' })
  });
  assert.equal(sim.status, 200);
  const expectedSeq = sim.data.ball.seq;

  // Poll up to 1500ms for all 50 sockets to receive expectedSeq
  const deadline = Date.now() + 1500;
  while (receivedAt.size < CLIENT_COUNT && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }

  sockets.forEach((s) => s.close());

  const maxLatencyMs = Math.max(...[...receivedAt.values()].map((ts) => ts - t0));
  console.log(`✓ 50-client WS fan-out: ${receivedAt.size}/${CLIENT_COUNT} received seq #${expectedSeq} in max ${maxLatencyMs}ms`);
  assert.equal(receivedAt.size, CLIENT_COUNT, 'All 50 clients must receive the live ball');
  assert.ok(maxLatencyMs < 1000, `Expected <1000ms fan-out, got ${maxLatencyMs}ms`);

  // 9) Reconnect Replay test (?since=expectedSeq-3 must deliver exact missed seqs in order)
  const replaySince = Math.max(0, expectedSeq - 3);
  const replayedSeqs: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${replaySince}`);
    ws.on('error', reject);
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        replayedSeqs.push(msg.seq);
      }
      if (msg.type === 'connected') {
        ws.close();
        resolve();
      }
    });
  });

  const expectedReplay = [replaySince + 1, replaySince + 2, expectedSeq].filter((n) => n > 0 && n <= expectedSeq);
  assert.deepEqual(replayedSeqs, expectedReplay, `Replay must deliver exact missed balls in order`);
  console.log(`✓ WS reconnect replay (?since=${replaySince}) delivered [${replayedSeqs.join(', ')}] in exact order`);

  console.log('\nALL CONTRACT + 50-CLIENT LOAD + REPLAY TESTS PASSED ✅');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
