import { env } from '../config/env.js';
import type { BallLike, InningsScorecard, MatchScoreboard } from './scorecard.js';

export function hasLlmKey(): boolean {
  return Boolean(env.geminiApiKey || env.groqApiKey || env.openRouterApiKey);
}

async function callLlm(prompt: string, maxTokens = 160, temperature = 0.2): Promise<string | null> {
  if (!hasLlmKey()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    if (env.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent?key=${env.geminiApiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature }
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
    }

    const endpoint = env.groqApiKey
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';
    const apiKey = env.groqApiKey || env.openRouterApiKey;
    const model = env.groqApiKey ? env.groqModel : env.openRouterModel;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature
      })
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Deterministic grounded commentary fallback strictly from ball data (M6a)
export function generateDeterministicCommentary(ball: BallLike): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel} WICKET! ${ball.bowler} removes ${ball.batter} (${ball.dismissal || 'out'}) — massive breakthrough.`;
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} Wide from ${ball.bowler} to ${ball.batter}; ${ball.totalRuns} extra run${ball.totalRuns === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel} No-ball by ${ball.bowler}; ${ball.batter} collects ${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'} with a free hit coming.`;
  }
  if (ball.runsBat === 6) {
    return `${overLabel} SIX! ${ball.batter} sends ${ball.bowler} sailing into the stands for a maximum.`;
  }
  if (ball.runsBat === 4) {
    return `${overLabel} FOUR! Crisp stroke by ${ball.batter} off ${ball.bowler} races away to the rope.`;
  }
  if (ball.runsBat === 3) {
    return `${overLabel} Great running — ${ball.batter} turns ${ball.bowler} into the gap for 3 runs.`;
  }
  if (ball.runsBat === 2) {
    return `${overLabel} ${ball.batter} tucks ${ball.bowler} nicely into space and comes back for 2.`;
  }
  if (ball.runsBat === 1) {
    return `${overLabel} ${ball.batter} pushes ${ball.bowler} safely for a single to keep the board ticking.`;
  }
  return `${overLabel} Dot ball. ${ball.bowler} keeps it tight and denies ${ball.batter} a run.`;
}

export async function generateBallCommentary(ball: BallLike): Promise<{ text: string; source: 'llm' | 'fallback' }> {
  const fallback = generateDeterministicCommentary(ball);
  if (!hasLlmKey()) return { text: fallback, source: 'fallback' };

  const factJson = {
    over: `${ball.over - 1}.${ball.ballInOver}`,
    bowler: ball.bowler,
    batter: ball.batter,
    runsBat: ball.runsBat,
    runsExtra: ball.runsExtra,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType ?? 'none',
    isWicket: ball.isWicket,
    dismissal: ball.dismissal ?? ''
  };
  const prompt = `Write EXACTLY ONE energetic cricket commentary sentence (max 22 words) using ONLY the JSON ball event below.
Strict rules:
- "${ball.bowler}" is the BOWLER who delivered the ball.
- "${ball.batter}" is the BATTER who faced and hit the ball.
- NEVER reverse bowler and batter roles.
- NEVER use the word "bowled" unless isWicket is true and dismissal says bowled.
- Do NOT invent stadium details, speeds, shot distances, scores, or facts not in JSON.
Event: ${JSON.stringify(factJson)}`;
  const llmText = await callLlm(prompt, 70, 0.35);
  if (!llmText) return { text: fallback, source: 'fallback' };
  const singleLine = llmText.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  if (!singleLine) return { text: fallback, source: 'fallback' };
  return { text: singleLine, source: 'llm' };
}

export async function generateInningsSummary(card: InningsScorecard): Promise<{ highlights: string[]; source: 'llm' | 'fallback' }> {
  const topBatter = [...card.batters].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const fallback = [
    `${card.battingTeam} posted ${card.runs}/${card.wickets} in ${card.overs} overs (CRR ${card.runRate}, extras ${card.extras}).`,
    topBatter
      ? `Top scorer: ${topBatter.name} made ${topBatter.runs} (${topBatter.balls}b, ${topBatter.fours}x4, ${topBatter.sixes}x6, SR ${topBatter.strikeRate}).`
      : `Powerplay yielded ${card.powerplayRuns} runs.`,
    topBowler
      ? `Pick of the bowlers: ${topBowler.name} finished with ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs (Econ ${topBowler.economy}).`
      : `Last 5 overs produced ${card.lastFiveOvers.runs}/${card.lastFiveOvers.wickets}.`
  ];

  if (!hasLlmKey()) return { highlights: fallback, source: 'fallback' };

  const facts = {
    battingTeam: card.battingTeam,
    bowlingTeam: card.bowlingTeam,
    score: `${card.runs}/${card.wickets}`,
    overs: card.overs,
    runRate: card.runRate,
    extras: card.extras,
    powerplayRuns: card.powerplayRuns,
    topBatter: topBatter ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls, fours: topBatter.fours, sixes: topBatter.sixes, sr: topBatter.strikeRate } : null,
    topBowler: topBowler ? { name: topBowler.name, wickets: topBowler.wickets, runsConceded: topBowler.runsConceded, overs: topBowler.overs, economy: topBowler.economy } : null
  };

  const prompt = `Summarize this completed cricket innings in EXACTLY 3 short bullet highlights using ONLY these numbers. Reply as a JSON array of 3 strings.\nFacts: ${JSON.stringify(facts)}`;
  const raw = await callLlm(prompt, 180, 0.2);
  if (raw) {
    try {
      const m = raw.match(/\[[\s\S]*\]/);
      if (m) {
        const arr = JSON.parse(m[0]);
        if (Array.isArray(arr) && arr.length === 3 && arr.every((s) => typeof s === 'string')) {
          return { highlights: arr.map((s) => s.trim()), source: 'llm' };
        }
      }
    } catch {
      // fall through to deterministic highlights
    }
  }
  return { highlights: fallback, source: 'fallback' };
}

export interface AskMatchResult {
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: 'db-computed' | 'llm-verified';
  seqRange: { from: number; to: number };
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|forecast|ticket|price|bet|odds|dream11|fantasy|salary|net worth|wife|girlfriend|age|height|birth|bio|career|world cup 2011|ipl 2020|next match|tomorrow|next week|next tuesday|predict the winner|who will win next|prime minister|president|stock|crypto|bitcoin)\b/i
];

export function extractNumbers(text: string): string[] {
  return [...text.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => Number(m[0]).toString());
}

export function buildMatchFacts(scoreboard: MatchScoreboard): {
  summary: Record<string, unknown>;
  allowedNumbers: Set<string>;
} {
  const allowed = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '10', '20']);
  const addNum = (n: number | null | undefined) => {
    if (typeof n === 'number' && Number.isFinite(n)) {
      allowed.add(Number(n).toString());
      allowed.add(Number(n.toFixed(1)).toString());
      allowed.add(Number(n.toFixed(2)).toString());
      allowed.add(Math.floor(n).toString());
    }
  };

  addNum(scoreboard.runs);
  addNum(scoreboard.wickets);
  addNum(scoreboard.legalBalls);
  addNum(scoreboard.runRate);
  addNum(scoreboard.target);
  addNum(scoreboard.runsNeeded);
  addNum(scoreboard.ballsRemaining);
  addNum(scoreboard.requiredRunRate);
  addNum(scoreboard.lastSeq);
  addNum(scoreboard.currentInnings);

  const inningsSummary = scoreboard.innings.map((inn) => {
    addNum(inn.innings);
    addNum(inn.runs);
    addNum(inn.wickets);
    addNum(inn.legalBalls);
    addNum(inn.runRate);
    addNum(inn.extras);
    addNum(inn.powerplayRuns);
    addNum(inn.lastFiveOvers.runs);
    addNum(inn.lastFiveOvers.wickets);
    addNum(inn.lastFiveOvers.overs);
    inn.overs.split('.').forEach((part) => addNum(Number(part)));
    inn.batters.forEach((b) => {
      addNum(b.runs);
      addNum(b.balls);
      addNum(b.fours);
      addNum(b.sixes);
      addNum(b.strikeRate);
    });
    inn.bowlers.forEach((bw) => {
      addNum(bw.wickets);
      addNum(bw.runsConceded);
      addNum(bw.economy);
      addNum(bw.wides);
      addNum(bw.noBalls);
      bw.overs.split('.').forEach((part) => addNum(Number(part)));
    });
    inn.fallOfWickets.forEach((f) => {
      addNum(f.wicketNumber);
      addNum(f.score);
      f.overs.split('.').forEach((part) => addNum(Number(part)));
    });
    return {
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      score: `${inn.runs}/${inn.wickets}`,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      powerplayRuns: inn.powerplayRuns,
      lastFiveOvers: inn.lastFiveOvers,
      batters: inn.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        isOut: b.isOut,
        dismissal: b.dismissal
      })),
      bowlers: inn.bowlers.map((bw) => ({
        name: bw.name,
        overs: bw.overs,
        runsConceded: bw.runsConceded,
        wickets: bw.wickets,
        economy: bw.economy
      })),
      fallOfWickets: inn.fallOfWickets
    };
  });

  return {
    summary: {
      currentInnings: scoreboard.currentInnings,
      battingTeam: scoreboard.battingTeam,
      bowlingTeam: scoreboard.bowlingTeam,
      score: `${scoreboard.runs}/${scoreboard.wickets}`,
      overs: scoreboard.overs,
      runRate: scoreboard.runRate,
      target: scoreboard.target,
      runsNeeded: scoreboard.runsNeeded,
      ballsRemaining: scoreboard.ballsRemaining,
      requiredRunRate: scoreboard.requiredRunRate,
      resultText: scoreboard.resultText,
      ballsIndexed: scoreboard.lastSeq,
      innings: inningsSummary
    },
    allowedNumbers: allowed
  };
}

export function deterministicAnswerQuestion(question: string, scoreboard: MatchScoreboard): AskMatchResult {
  const q = question.trim().toLowerCase();
  const seqRange = { from: scoreboard.lastSeq > 0 ? 1 : 0, to: scoreboard.lastSeq };

  if (scoreboard.lastSeq === 0) {
    return {
      answer: 'No deliveries have been bowled in this match yet, so I cannot answer stats questions right now.',
      grounded: true,
      refused: true,
      source: 'db-computed',
      seqRange
    };
  }

  for (const pat of OUT_OF_SCOPE_PATTERNS) {
    if (pat.test(q)) {
      return {
        answer: `I can only answer questions using recorded deliveries and stats from this match (seq 1–${scoreboard.lastSeq}). I don't have data to answer outside this match.`,
        grounded: true,
        refused: true,
        source: 'db-computed',
        seqRange
      };
    }
  }

  const allBatters = scoreboard.innings.flatMap((i) => i.batters.map((b) => ({ ...b, team: i.battingTeam, innings: i.innings })));
  const allBowlers = scoreboard.innings.flatMap((i) => i.bowlers.map((bw) => ({ ...bw, team: i.bowlingTeam, innings: i.innings })));
  const activeInn = scoreboard.innings[scoreboard.innings.length - 1];

  // Top scorer / most runs
  if (/(top|highest|leading|most)\s*(run|runs|scorer|batter|batsman)/.test(q) || /who scored the most/.test(q)) {
    const top = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    if (top) {
      return {
        answer: `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (SR ${top.strikeRate}, ${top.fours} fours, ${top.sixes} sixes).`,
        grounded: true,
        refused: false,
        source: 'db-computed',
        seqRange
      };
    }
  }

  // Most wickets / best bowler
  if (/(top|best|leading|most)\s*(wicket|wickets|wicket-taker|bowler)/.test(q) || /who took the most/.test(q)) {
    const top = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
    if (top) {
      return {
        answer: `${top.name} (${top.team}) leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runsConceded} runs in ${top.overs} overs (economy ${top.economy}).`,
        grounded: true,
        refused: false,
        source: 'db-computed',
        seqRange
      };
    }
  }

  // Economy / most economical
  if (/econom(y|ical)/.test(q)) {
    const eligible = allBowlers.filter((b) => b.legalBalls > 0);
    const best = [...eligible].sort((a, b) => a.economy - b.economy || b.legalBalls - a.legalBalls)[0];
    if (best) {
      return {
        answer: `${best.name} (${best.team}) is the most economical bowler with an economy rate of ${best.economy} (${best.wickets}/${best.runsConceded} in ${best.overs} overs).`,
        grounded: true,
        refused: false,
        source: 'db-computed',
        seqRange
      };
    }
  }

  // Strike rate
  if (/strike\s*rate|\bsr\b/.test(q)) {
    const eligible = allBatters.filter((b) => b.balls >= 3);
    const best = [...(eligible.length ? eligible : allBatters)].sort((a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs)[0];
    if (best) {
      return {
        answer: `${best.name} (${best.team}) has the highest strike rate at ${best.strikeRate} (${best.runs} off ${best.balls} balls, ${best.fours} fours, ${best.sixes} sixes).`,
        grounded: true,
        refused: false,
        source: 'db-computed',
        seqRange
      };
    }
  }

  // Specific player lookup
  const matchedBatter = allBatters.find((b) => {
    const lastName = b.name.split(' ').pop()?.toLowerCase() ?? '';
    return lastName.length >= 3 && q.includes(lastName);
  });
  if (matchedBatter) {
    const status = matchedBatter.isOut ? `out (${matchedBatter.dismissal})` : 'not out';
    return {
      answer: `${matchedBatter.name} (${matchedBatter.team}, innings ${matchedBatter.innings}) has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}) — ${status}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  const matchedBowler = allBowlers.find((b) => {
    const lastName = b.name.split(' ').pop()?.toLowerCase() ?? '';
    return lastName.length >= 3 && q.includes(lastName);
  });
  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} (${matchedBowler.team}, innings ${matchedBowler.innings}) has bowled ${matchedBowler.overs} overs, conceding ${matchedBowler.runsConceded} runs for ${matchedBowler.wickets} wicket${matchedBowler.wickets === 1 ? '' : 's'} (economy ${matchedBowler.economy}).`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Sixes / fours
  if (/six(es)?|6s/.test(q)) {
    const top = [...allBatters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0];
    const total = allBatters.reduce((sum, b) => sum + b.sixes, 0);
    return {
      answer: `There have been ${total} sixes in the match so far. ${top.name} (${top.team}) has hit the most with ${top.sixes} six${top.sixes === 1 ? '' : 'es'}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  if (/four(s)?|4s/.test(q)) {
    const top = [...allBatters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0];
    const total = allBatters.reduce((sum, b) => sum + b.fours, 0);
    return {
      answer: `There have been ${total} fours in the match so far. ${top.name} (${top.team}) has hit the most with ${top.fours} four${top.fours === 1 ? '' : 's'}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Powerplay / last 5 overs
  if (/powerplay/.test(q)) {
    return {
      answer: `In the current innings, ${activeInn.battingTeam} scored ${activeInn.powerplayRuns} runs during the powerplay (overs 1–6).`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  if (/last\s*(5|five)\s*over/.test(q)) {
    return {
      answer: `Over the last ${activeInn.lastFiveOvers.overs} overs, ${activeInn.battingTeam} scored ${activeInn.lastFiveOvers.runs} runs for ${activeInn.lastFiveOvers.wickets} wicket${activeInn.lastFiveOvers.wickets === 1 ? '' : 's'}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Fall of wickets
  if (/fall of wicket|fow|wicket(s)? fall|who got out/.test(q)) {
    if (activeInn.fallOfWickets.length === 0) {
      return {
        answer: `${activeInn.battingTeam} have not lost any wickets in the current innings (${activeInn.runs}/0 in ${activeInn.overs} overs).`,
        grounded: true,
        refused: false,
        source: 'db-computed',
        seqRange
      };
    }
    const list = activeInn.fallOfWickets.map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`).join(', ');
    return {
      answer: `Fall of wickets for ${activeInn.battingTeam}: ${list}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Extras
  if (/extra/.test(q)) {
    return {
      answer: `${activeInn.battingTeam} have received ${activeInn.extras} extra run${activeInn.extras === 1 ? '' : 's'} in innings ${activeInn.innings}.`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Score / run rate / target / summary
  if (/(score|status|summary|run\s*rate|crr|rrr|target|need|overs|how many runs)/.test(q)) {
    const base = `${scoreboard.battingTeam} are ${scoreboard.runs}/${scoreboard.wickets} in ${scoreboard.overs} overs (CRR ${scoreboard.runRate}).`;
    const chase =
      scoreboard.target !== null && !scoreboard.isCompleted
        ? ` Target is ${scoreboard.target}; they need ${scoreboard.runsNeeded} runs off ${scoreboard.ballsRemaining} balls (RRR ${scoreboard.requiredRunRate}).`
        : scoreboard.resultText
          ? ` ${scoreboard.resultText}.`
          : '';
    return {
      answer: `${base}${chase}`,
      grounded: true,
      refused: false,
      source: 'db-computed',
      seqRange
    };
  }

  // Default guardrail refusal for anything not answerable from stored match data
  return {
    answer: `I can only answer questions supported by this match's stored ball-by-ball data (seq 1–${scoreboard.lastSeq}), such as scores, top scorers, bowlers, strike rates, powerplay, fall of wickets, and run rates. I don't have data to answer that question.`,
    grounded: true,
    refused: true,
    source: 'db-computed',
    seqRange
  };
}

export async function askTheMatch(question: string, scoreboard: MatchScoreboard): Promise<AskMatchResult> {
  const deterministic = deterministicAnswerQuestion(question, scoreboard);
  if (deterministic.refused || !hasLlmKey() || scoreboard.lastSeq === 0) {
    return deterministic;
  }

  const { summary, allowedNumbers } = buildMatchFacts(scoreboard);
  const prompt = `You are a strictly grounded live cricket analyst. Answer the user's question in 1–2 concise sentences using ONLY the JSON match data below.
Rules:
1. NEVER invent, guess, or recall any number, player, or event not in JSON.
2. If the question cannot be answered purely from JSON, reply with exact text: "CANNOT_ANSWER".
Question: ${JSON.stringify(question)}
Data: ${JSON.stringify(summary)}`;

  const llmText = await callLlm(prompt, 140, 0);
  if (!llmText || llmText.includes('CANNOT_ANSWER')) {
    return deterministic;
  }

  // Post-generation hallucination guard: verify every number appears in our allowed DB facts
  const numsInReply = extractNumbers(llmText);
  const hasInventedNumber = numsInReply.some((n) => !allowedNumbers.has(n));
  if (hasInventedNumber) {
    return deterministic;
  }

  return {
    answer: llmText.replace(/\s+/g, ' ').trim(),
    grounded: true,
    refused: false,
    source: 'llm-verified',
    seqRange: deterministic.seqRange
  };
}
