import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Crown,
  Flame,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { ScoreboardBanner } from '../components/ScoreboardBanner';
import { BallBadge } from '../components/BallBadge';
import { useMatchStream } from '../lib/useMatchStream';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/api';
import type { AskResponse, UserPrediction } from '../types';

type TabKey = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const BUCKETS: Array<{ value: '0-5' | '6-10' | '11+'; title: string; subtitle: string }> = [
  { value: '0-5', title: '0–5 Runs', subtitle: 'Quiet over' },
  { value: '6-10', title: '6–10 Runs', subtitle: 'Steady over' },
  { value: '11+', title: '11+ Runs', subtitle: 'Big over' }
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function MatchCentrePage() {
  const { id = 'demo' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = (searchParams.get('tab') as TabKey) || 'live';
  const tab: TabKey = ['live', 'scorecard', 'predict', 'chat', 'ask'].includes(tabParam) ? tabParam : 'live';

  const { user } = useAuth();
  const {
    match,
    balls,
    chat,
    leaderboard,
    summaries,
    status,
    lastSeq,
    latencyMs,
    wsClients,
    loading,
    error,
    appendChat,
    wicketAlerts,
    toggleWicketAlerts
  } = useMatchStream(id);

  // --- Predictions state (M4) ---
  const [myPredictions, setMyPredictions] = useState<UserPrediction[]>([]);
  const [selectedBucket, setSelectedBucket] = useState<'0-5' | '6-10' | '11+' | null>(null);
  const [predSubmitting, setPredSubmitting] = useState(false);
  const [predFeedback, setPredFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // --- Fan chat state (M5) ---
  const [chatText, setChatText] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatRemaining, setChatRemaining] = useState(5);
  const [modAlert, setModAlert] = useState<{ kind: 'blocked' | 'rate' | 'err'; text: string } | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // --- Ask the Match AI state (M6b + Voice bonus) ---
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askHistory, setAskHistory] = useState<Array<{ q: string; res: AskResponse }>>([]);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // --- Scorecard innings toggle ---
  const [scorecardInn, setScorecardInn] = useState<number>(2);

  useEffect(() => {
    if (match?.scoreboard.currentInnings) {
      setScorecardInn(match.scoreboard.currentInnings);
    }
  }, [match?.scoreboard.currentInnings]);

  useEffect(() => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(id)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => undefined);
  }, [id, user, lastSeq]);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chat.length, tab]);

  const setTab = (next: TabKey) => {
    const p = new URLSearchParams(searchParams);
    if (next === 'live') p.delete('tab');
    else p.set('tab', next);
    setSearchParams(p, { replace: true });
  };

  const recentBalls = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq).slice(0, 60), [balls]);
  const sb = match?.scoreboard;
  const targetInnings = sb?.currentInnings ?? 1;
  const nextOver = sb?.nextPredictOver ?? 1;
  const existingForNextOver = myPredictions.find((p) => p.innings === targetInnings && p.over === nextOver);
  const overLocked = Boolean(sb?.startedOvers.includes(nextOver));
  const activeScorecard = sb?.innings.find((i) => i.innings === scorecardInn) || sb?.innings[sb.innings.length - 1];

  const submitPrediction = async (bucket: '0-5' | '6-10' | '11+') => {
    setSelectedBucket(bucket);
    if (!user) {
      setPredFeedback({ kind: 'err', text: 'Please sign in first to submit predictions.' });
      return;
    }
    setPredSubmitting(true);
    setPredFeedback(null);
    try {
      const res = await api.submitPrediction(id, targetInnings, nextOver, bucket);
      setMyPredictions((prev) => [res.prediction, ...prev.filter((p) => !(p.innings === targetInnings && p.over === nextOver))]);
      setPredFeedback({ kind: 'ok', text: `Locked! You predicted ${bucket} runs for Innings ${targetInnings}, Over ${nextOver}.` });
    } catch (err) {
      setPredFeedback({ kind: 'err', text: (err as Error).message });
    } finally {
      setPredSubmitting(false);
    }
  };

  const handleSendChat = async (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault();
    const text = (preset ?? chatText).trim();
    if (!text) return;
    if (!user) {
      setModAlert({ kind: 'err', text: 'Sign in to join the live fan chat.' });
      return;
    }
    setChatSending(true);
    setModAlert(null);
    try {
      const res = await api.sendChat(id, text);
      appendChat(res.message);
      setChatRemaining(res.remaining);
      if (!preset) setChatText('');
    } catch (err) {
      const eObj = err as Error & { status?: number };
      if (eObj.status === 422) {
        setModAlert({ kind: 'blocked', text: `Blocked by AI Moderator (HTTP 422) — ${eObj.message}` });
      } else if (eObj.status === 429) {
        setChatRemaining(0);
        setModAlert({ kind: 'rate', text: eObj.message });
      } else {
        setModAlert({ kind: 'err', text: eObj.message });
      }
    } finally {
      setChatSending(false);
    }
  };

  const handleAsk = async (preset?: string) => {
    const q = (preset ?? question).trim();
    if (!q) return;
    setAsking(true);
    if (!preset) setQuestion('');
    try {
      const res = await api.askMatch(id, q);
      setAskHistory((prev) => [...prev, { q, res }]);
    } catch (err) {
      setAskHistory((prev) => [
        ...prev,
        {
          q,
          res: {
            answer: (err as Error).message || 'Unable to query match data.',
            grounded: true,
            refused: true,
            source: 'db-computed',
            seqRange: { from: 0, to: lastSeq }
          }
        }
      ]);
    } finally {
      setAsking(false);
    }
  };

  const toggleVoiceAsk = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setQuestion('Who is the top scorer?');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        void handleAsk(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const compactScore = sb ? `${sb.battingTeam} ${sb.runs}/${sb.wickets} (${sb.overs} ov)` : undefined;

  const tabs: Array<{ key: TabKey; label: string; icon?: React.ReactNode }> = [
    { key: 'live', label: 'Ball-by-Ball' },
    { key: 'scorecard', label: 'Scorecard' },
    { key: 'predict', label: 'Predict', icon: <Trophy className="w-3.5 h-3.5" /> },
    { key: 'chat', label: 'Fan Chat', icon: <MessageSquare className="w-3.5 h-3.5" /> },
    { key: 'ask', label: 'Ask the Match AI', icon: <Sparkles className="w-3.5 h-3.5 text-[#FFB300]" /> }
  ];

  const topThree = leaderboard.slice(0, 3);
  const podiumOrder = [topThree[1], topThree[0], topThree[2]].filter(Boolean);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar wsStatus={status} compactScore={compactScore} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {loading && !match && (
          <div className="glass-card rounded-2xl p-6 animate-pulse space-y-4">
            <div className="h-8 w-56 bg-slate-800 rounded" />
            <div className="h-4 w-full bg-slate-800 rounded" />
            <div className="h-24 w-full bg-slate-800 rounded-xl" />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[#FFB300]/35 bg-[#FFB300]/10 px-4 py-3 text-xs sm:text-sm text-[#FDE68A] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {match && (
          <>
            <ScoreboardBanner
              match={match}
              wsStatus={status}
              lastSeq={lastSeq}
              latencyMs={latencyMs}
              wicketAlerts={wicketAlerts}
              onToggleWicketAlerts={() => void toggleWicketAlerts()}
            />

            {/* Tab Strip */}
            <div role="tablist" aria-label="Match centre views" className="flex items-center gap-2 border-b border-[#1E293B] overflow-x-auto whitespace-nowrap">
              {tabs.map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`inline-flex items-center gap-1.5 px-4 py-3 text-sm font-semibold border-b-2 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E676] ${
                      active
                        ? 'border-[#00E676] text-[#00E676]'
                        : 'border-transparent text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* ==================== PAGE 2: BALL-BY-BALL ==================== */}
            {tab === 'live' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-8 glass-card rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between">
                    <h2 className="font-bold text-white text-sm sm:text-base">Ball-by-Ball AI Commentary</h2>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">{balls.length} balls stored</span>
                  </div>

                  {recentBalls.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-400">
                      Waiting for the first delivery of the match...
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#1E293B]/70">
                      {recentBalls.map((b) => (
                        <li key={b.seq} className="px-5 py-4 flex items-start gap-4 hover:bg-white/[0.02] transition animate-ball-in">
                          <div className="w-12 shrink-0 text-right font-mono tabular-nums pt-0.5">
                            <div className="text-[11px] text-slate-500">#{b.seq}</div>
                            <div className="text-xs font-bold text-slate-200">{b.over - 1}.{b.ballInOver}</div>
                          </div>

                          <BallBadge label={b.label} isWicket={b.isWicket} runsBat={b.runsBat} />

                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-semibold text-white">
                                {b.bowler} to {b.batter}
                              </span>
                              <span className="text-xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                                {b.totalRuns} run{b.totalRuns === 1 ? '' : 's'}
                              </span>
                              {b.isWicket && (
                                <span className="text-xs px-2 py-0.5 rounded bg-[#FF3D57]/15 text-[#FF6B81] font-semibold">
                                  {b.dismissal || 'OUT'}
                                </span>
                              )}
                            </div>

                            <div className="inline-flex items-start gap-2 rounded-lg bg-[#FFB300]/[0.07] border border-[#FFB300]/20 px-3 py-1.5 text-xs text-slate-200 leading-relaxed max-w-full">
                              <Sparkles className="w-3.5 h-3.5 text-[#FFB300] shrink-0 mt-0.5" />
                              <span>
                                {b.commentary || (
                                  <span className="text-slate-400 italic">Generating grounded AI commentary...</span>
                                )}
                              </span>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Right Sidebar: Compact Batting + G2 AI Innings Highlights */}
                <aside className="lg:col-span-4 space-y-4">
                  <div className="glass-card rounded-2xl p-5 space-y-3">
                    <h3 className="font-bold text-sm text-white">Batting Summary</h3>
                    {activeScorecard && activeScorecard.batters.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs tabular-nums">
                          <thead>
                            <tr className="text-slate-500 border-b border-[#1E293B]">
                              <th className="text-left py-2 font-medium">Batter</th>
                              <th className="text-right py-2 font-medium">R</th>
                              <th className="text-right py-2 font-medium">B</th>
                              <th className="text-right py-2 font-medium">4/6</th>
                              <th className="text-right py-2 font-medium">SR</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1E293B]/60">
                            {activeScorecard.batters.slice(0, 6).map((bat) => (
                              <tr key={bat.name}>
                                <td className="py-2 pr-2 font-medium text-slate-100 whitespace-nowrap">
                                  {bat.name}
                                  {bat.onStrike && <span className="text-[#00E676]">*</span>}
                                </td>
                                <td className="py-2 text-right font-bold text-white">{bat.runs}</td>
                                <td className="py-2 text-right text-slate-400">{bat.balls}</td>
                                <td className="py-2 text-right text-slate-400">
                                  {bat.fours}/{bat.sixes}
                                </td>
                                <td className="py-2 text-right font-mono text-slate-300">{bat.strikeRate.toFixed(1)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No batting data recorded yet.</p>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab('scorecard')}
                      className="text-xs font-semibold text-[#00E676] hover:underline cursor-pointer"
                    >
                      View full scorecard →
                    </button>
                  </div>

                  {/* G2: AI Innings Highlights */}
                  <div className="glass-card rounded-2xl p-5 border-[#FFB300]/25 space-y-3">
                    <h3 className="font-bold text-sm text-[#FFB300] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4" /> AI Innings Highlights
                    </h3>
                    {summaries.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        3 grounded AI highlights are generated automatically when an innings finishes.
                      </p>
                    ) : (
                      summaries.map((sum) => (
                        <div key={sum.innings} className="space-y-2 pt-2 first:pt-0 border-t first:border-t-0 border-[#1E293B]">
                          <div className="text-xs font-semibold text-white">
                            Innings {sum.innings} · {sum.battingTeam} {sum.runs}/{sum.wickets} ({sum.overs} ov)
                          </div>
                          <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                            {sum.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        </div>
                      ))
                    )}
                  </div>
                </aside>
              </div>
            )}

            {/* ==================== SCORECARD TAB ==================== */}
            {tab === 'scorecard' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {(sb?.innings || []).map((inn) => (
                    <button
                      key={inn.innings}
                      type="button"
                      onClick={() => setScorecardInn(inn.innings)}
                      className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                        activeScorecard?.innings === inn.innings
                          ? 'border-[#00E676] bg-[#00E676]/15 text-[#00E676]'
                          : 'border-[#1E293B] bg-[#111827] text-slate-300 hover:text-white'
                      }`}
                    >
                      {inn.battingTeam} Innings {inn.innings} ({inn.runs}/{inn.wickets} · {inn.overs})
                    </button>
                  ))}
                </div>

                {activeScorecard ? (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 glass-card rounded-2xl p-5 space-y-4 overflow-x-auto">
                      <div className="flex items-center justify-between">
                        <h2 className="font-bold text-white">Batting · {activeScorecard.battingTeam}</h2>
                        <span className="text-xs font-mono text-slate-400">Extras: {activeScorecard.extras}</span>
                      </div>
                      <table className="w-full text-xs sm:text-sm tabular-nums">
                        <thead>
                          <tr className="text-slate-500 border-b border-[#1E293B]">
                            <th className="text-left py-2">Batter</th>
                            <th className="text-right py-2">R</th>
                            <th className="text-right py-2">B</th>
                            <th className="text-right py-2">4s</th>
                            <th className="text-right py-2">6s</th>
                            <th className="text-right py-2">SR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E293B]/60">
                          {activeScorecard.batters.map((bat) => (
                            <tr key={bat.name}>
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-white">
                                  {bat.name}
                                  {bat.onStrike && <span className="text-[#00E676]">*</span>}
                                </div>
                                <div className="text-[11px] text-slate-400">{bat.isOut ? bat.dismissal : 'not out'}</div>
                              </td>
                              <td className="py-2.5 text-right font-bold text-white">{bat.runs}</td>
                              <td className="py-2.5 text-right text-slate-400">{bat.balls}</td>
                              <td className="py-2.5 text-right text-slate-300">{bat.fours}</td>
                              <td className="py-2.5 text-right text-[#FFB300]">{bat.sixes}</td>
                              <td className="py-2.5 text-right font-mono text-slate-300">{bat.strikeRate.toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {activeScorecard.fallOfWickets.length > 0 && (
                        <div className="pt-3 border-t border-[#1E293B]">
                          <div className="text-xs font-semibold text-slate-400 mb-2">Fall of Wickets</div>
                          <div className="flex flex-wrap gap-2">
                            {activeScorecard.fallOfWickets.map((f) => (
                              <span key={f.wicketNumber} className="px-2.5 py-1 rounded-lg bg-[#0D1422] border border-[#1E293B] text-xs font-mono text-slate-300">
                                {f.wicketNumber}-{f.score} ({f.batter}, {f.overs})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-5 glass-card rounded-2xl p-5 space-y-4 overflow-x-auto">
                      <h2 className="font-bold text-white">Bowling · {activeScorecard.bowlingTeam}</h2>
                      <table className="w-full text-xs sm:text-sm tabular-nums">
                        <thead>
                          <tr className="text-slate-500 border-b border-[#1E293B]">
                            <th className="text-left py-2">Bowler</th>
                            <th className="text-right py-2">O</th>
                            <th className="text-right py-2">R</th>
                            <th className="text-right py-2">W</th>
                            <th className="text-right py-2">Econ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E293B]/60">
                          {activeScorecard.bowlers.map((bw) => (
                            <tr key={bw.name}>
                              <td className="py-2.5 pr-3 font-semibold text-white">{bw.name}</td>
                              <td className="py-2.5 text-right font-mono text-slate-300">{bw.overs}</td>
                              <td className="py-2.5 text-right text-slate-300">{bw.runsConceded}</td>
                              <td className="py-2.5 text-right font-bold text-[#FF6B81]">{bw.wickets}</td>
                              <td className="py-2.5 text-right font-mono text-slate-300">{bw.economy.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="glass-card rounded-2xl p-8 text-center text-sm text-slate-400">
                    No innings scorecard data yet.
                  </div>
                )}
              </div>
            )}

            {/* ==================== PAGE 3: PREDICTIONS & LEADERBOARD ==================== */}
            {tab === 'predict' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 space-y-5">
                  <section className="glass-card rounded-2xl p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-bold text-white">
                          Predict Over {nextOver} Runs <span className="text-slate-400 text-sm font-normal">(Innings {targetInnings})</span>
                        </h2>
                        <p className="text-xs text-slate-400 mt-1">
                          One prediction per fan per over. Locked automatically when the first ball is bowled.
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                          overLocked
                            ? 'bg-[#FF3D57]/15 border border-[#FF3D57]/35 text-[#FF6B81]'
                            : 'bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676]'
                        }`}
                      >
                        {overLocked ? <Lock className="w-3.5 h-3.5" /> : <span className="w-2 h-2 rounded-full bg-[#00E676] live-dot" />}
                        {overLocked ? 'LOCKED' : 'OPEN'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {BUCKETS.map((b) => {
                        const chosen = (existingForNextOver?.bucket || selectedBucket) === b.value;
                        return (
                          <button
                            key={b.value}
                            type="button"
                            disabled={predSubmitting || overLocked || Boolean(existingForNextOver)}
                            onClick={() => void submitPrediction(b.value)}
                            className={`relative rounded-xl p-5 border text-center transition cursor-pointer disabled:cursor-not-allowed ${
                              chosen
                                ? 'border-[#00E676] bg-[#00E676]/12 shadow-[0_0_24px_rgba(0,230,118,0.2)]'
                                : 'border-[#1E293B] bg-[#0D1422] hover:border-slate-500'
                            }`}
                          >
                            {chosen && (
                              <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-[#00E676] text-[#052E16] flex items-center justify-center">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </span>
                            )}
                            <div className="text-xl font-extrabold text-white tabular-nums">{b.title}</div>
                            <div className="text-xs text-slate-400 mt-1">{b.subtitle}</div>
                            <div className="text-xs font-semibold text-[#00E676] mt-3">Exact: +10 pts</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] px-4 py-2.5 text-center text-xs text-slate-300">
                      Scoring Rules: <strong className="text-[#00E676]">Exact Bucket +10 pts</strong> ·{' '}
                      <strong className="text-[#FFB300]">Adjacent Bucket +3 pts</strong> · Miss 0 pts
                    </div>

                    {!user && (
                      <p className="text-xs text-slate-400 text-center">
                        <Link to="/auth" className="text-[#00E676] font-semibold hover:underline">
                          Sign in
                        </Link>{' '}
                        to lock predictions and climb the live leaderboard.
                      </p>
                    )}

                    {predFeedback && (
                      <div
                        className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
                          predFeedback.kind === 'ok'
                            ? 'border-[#00E676]/35 bg-[#00E676]/10 text-[#00E676]'
                            : 'border-[#FF3D57]/35 bg-[#FF3D57]/10 text-[#FF6B81]'
                        }`}
                      >
                        {predFeedback.text}
                      </div>
                    )}
                  </section>

                  {/* Personal prediction history */}
                  <section className="glass-card rounded-2xl p-5 space-y-3 overflow-x-auto">
                    <h3 className="font-bold text-sm text-white">Your Over Predictions</h3>
                    {myPredictions.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        {user ? 'You have not submitted any predictions yet.' : 'Sign in to track your prediction history.'}
                      </p>
                    ) : (
                      <table className="w-full text-xs sm:text-sm tabular-nums">
                        <thead>
                          <tr className="text-slate-500 border-b border-[#1E293B]">
                            <th className="text-left py-2">Over</th>
                            <th className="text-left py-2">Predicted</th>
                            <th className="text-left py-2">Actual</th>
                            <th className="text-right py-2">Points</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E293B]/60">
                          {myPredictions.map((p) => (
                            <tr key={p.id}>
                              <td className="py-2.5 font-medium text-white">Inn {p.innings} · Over {p.over}</td>
                              <td className="py-2.5 font-mono text-slate-200">{p.bucket}</td>
                              <td className="py-2.5 text-slate-400">
                                {p.scored ? `${p.actualRuns} (${p.actualBucket})` : 'Pending...'}
                              </td>
                              <td className="py-2.5 text-right">
                                {!p.scored ? (
                                  <span className="text-slate-500 text-xs">Locked</span>
                                ) : p.points === 10 ? (
                                  <span className="px-2 py-0.5 rounded bg-[#00E676]/15 text-[#00E676] font-bold text-xs">+10 Exact</span>
                                ) : p.points === 3 ? (
                                  <span className="px-2 py-0.5 rounded bg-[#FFB300]/15 text-[#FFB300] font-bold text-xs">+3 Adjacent</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-[#FF3D57]/15 text-[#FF6B81] font-bold text-xs">0 pts</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>
                </div>

                {/* Live Leaderboard w/ Podium */}
                <aside className="lg:col-span-5 glass-card rounded-2xl p-6 space-y-6">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-lg text-white">Live Match Leaderboard</h2>
                    <span className="text-xs text-[#00E676] font-mono">● Realtime</span>
                  </div>

                  {podiumOrder.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 items-end pt-4 pb-2">
                      {podiumOrder.map((entry) => {
                        const isFirst = entry.rank === 1;
                        return (
                          <div
                            key={entry.userId}
                            className={`rounded-xl p-3 text-center border flex flex-col items-center gap-1.5 ${
                              isFirst
                                ? 'bg-[#FFB300]/12 border-[#FFB300]/45 pb-5 shadow-[0_0_24px_rgba(255,179,0,0.16)]'
                                : 'bg-[#0D1422] border-[#1E293B]'
                            }`}
                          >
                            {isFirst && <Crown className="w-5 h-5 text-[#FFB300]" />}
                            <div
                              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm ${
                                isFirst
                                  ? 'bg-[#FFB300]/25 text-[#FFB300] ring-2 ring-[#FFB300]'
                                  : entry.rank === 2
                                    ? 'bg-slate-600/40 text-slate-200 ring-1 ring-slate-400'
                                    : 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-400/50'
                              }`}
                            >
                              {entry.userName.charAt(0).toUpperCase()}
                            </div>
                            <span className="text-[11px] font-bold text-slate-400">#{entry.rank}</span>
                            <div className="text-xs font-bold text-white truncate max-w-full">{entry.userName}</div>
                            <div className={`text-xs font-extrabold tabular-nums ${isFirst ? 'text-[#FFB300]' : 'text-[#00E676]'}`}>
                              {entry.points} pts
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <ul className="divide-y divide-[#1E293B]/70">
                    {leaderboard.length === 0 ? (
                      <li className="py-6 text-center text-xs text-slate-500">No scored predictions yet.</li>
                    ) : (
                      leaderboard.slice(3).map((entry) => (
                        <li key={entry.userId} className="py-3 flex items-center justify-between gap-3 text-sm tabular-nums">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xs font-mono text-slate-500 w-6">#{entry.rank}</span>
                            <span className="font-semibold text-slate-100 truncate">{entry.userName}</span>
                            {entry.streak > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-xs text-[#FFB300]">
                                <Flame className="w-3.5 h-3.5" /> {entry.streak}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-xs text-slate-400">{entry.accuracy}% acc</span>
                            <span className="font-bold text-white font-mono">{entry.points} pts</span>
                          </div>
                        </li>
                      ))
                    )}
                  </ul>
                </aside>
              </div>
            )}

            {/* ==================== PAGE 4: FAN CHAT ==================== */}
            {tab === 'chat' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-8 glass-card rounded-2xl flex flex-col overflow-hidden min-h-[520px]">
                  <div className="px-5 py-4 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold text-white text-sm sm:text-base">{match.teamB.code} vs {match.teamA.code} Live Fan Room</h2>
                      <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                        <span className="inline-flex items-center gap-1 text-[#00E676]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00E676] live-dot" />
                          {wsClients} online
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#00E676]" /> AI Moderated · 5 msgs / 10s
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[420px]">
                    {chat.length === 0 ? (
                      <p className="text-center text-xs text-slate-500 py-10">No messages yet. Kick off the match banter!</p>
                    ) : (
                      chat.map((msg) => {
                        const isMine = user?.id === msg.userId;
                        return (
                          <div key={msg.id} className={`flex items-start gap-3 ${isMine ? 'justify-end' : ''}`}>
                            {!isMine && (
                              <span className="w-8 h-8 rounded-full bg-[#1E293B] text-slate-200 flex items-center justify-center text-xs font-bold shrink-0">
                                {msg.userName.charAt(0).toUpperCase()}
                              </span>
                            )}
                            <div
                              className={`max-w-md rounded-2xl px-4 py-2.5 text-sm space-y-1 ${
                                isMine
                                  ? 'bg-[#00E676]/15 border border-[#00E676]/35 text-slate-100 rounded-br-sm'
                                  : 'bg-[#0D1422] border border-[#1E293B] text-slate-200 rounded-tl-sm'
                              }`}
                            >
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="font-semibold text-white">{msg.userName}</span>
                                {msg.userRole === 'admin' && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FFB300]/15 text-[#FFB300] font-semibold">ADMIN</span>
                                )}
                                <span className="text-slate-500">
                                  {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              <p className="leading-relaxed break-words">{msg.text}</p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {modAlert && (
                    <div
                      role="alert"
                      className={`mx-4 mb-2 rounded-xl px-4 py-2.5 text-xs flex items-start gap-2 border ${
                        modAlert.kind === 'blocked'
                          ? 'bg-[#FF3D57]/12 border-[#FF3D57]/45 text-[#FF8A9B]'
                          : 'bg-[#FFB300]/12 border-[#FFB300]/45 text-[#FDE68A]'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{modAlert.text}</span>
                    </div>
                  )}

                  <form onSubmit={(e) => void handleSendChat(e)} className="border-t border-[#1E293B] bg-[#0D1422] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {['🔥', '6️⃣', '👏', '😱'].map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void handleSendChat(undefined, emoji)}
                            className="px-2.5 py-1 rounded-lg bg-[#111827] border border-[#1E293B] hover:border-slate-500 text-sm cursor-pointer transition"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                      <span className="text-xs font-mono text-slate-400">{chatRemaining}/5 msgs left</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={chatText}
                        onChange={(e) => setChatText(e.target.value)}
                        placeholder={user ? 'Say something about the match...' : 'Sign in to chat live...'}
                        maxLength={300}
                        className="flex-1 h-11 px-4 rounded-xl bg-[#111827] border border-[#263349] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00E676]"
                      />
                      <button
                        type="submit"
                        disabled={chatSending || !chatText.trim()}
                        className="h-11 px-5 rounded-xl bg-[#00E676] text-[#052E16] font-bold text-sm inline-flex items-center gap-1.5 hover:bg-[#0ff085] transition disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        Send
                      </button>
                    </div>
                  </form>
                </section>

                <aside className="lg:col-span-4 space-y-4">
                  <div className="glass-card rounded-2xl p-5 space-y-3">
                    <h3 className="font-bold text-sm text-white flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#00E676]" /> Top Predictors Online
                    </h3>
                    <ul className="space-y-2.5">
                      {leaderboard.slice(0, 3).map((e) => (
                        <li key={e.userId} className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-200">
                            {e.rank}. {e.userName}
                          </span>
                          <span className="font-mono font-bold text-[#FFB300]">+{e.points} pts</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-2xl p-5 border border-[#00E676]/30 bg-[#00E676]/[0.06] space-y-2.5">
                    <h3 className="font-bold text-sm text-[#00E676] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4" /> Anti-Spam & AI Shield Active
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      <li>✓ Real-time toxicity filter (HTTP 422)</li>
                      <li>✓ Sliding-window rate limit (5 msgs / 10s)</li>
                      <li>✓ Server-verified JWT sender identity</li>
                      <li>✓ Live WebSocket room fan-out</li>
                    </ul>
                  </div>
                </aside>
              </div>
            )}

            {/* ==================== PAGE 5: ASK THE MATCH AI ==================== */}
            {tab === 'ask' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-8 glass-card rounded-2xl flex flex-col overflow-hidden min-h-[520px]">
                  <div className="px-5 py-4 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] flex items-center justify-center">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="font-bold text-white text-sm sm:text-base">Ask the Match AI</h2>
                        <p className="text-xs text-slate-400">Strictly grounded in stored match deliveries — never invents stats</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#00E676]/12 border border-[#00E676]/35 text-[#00E676] text-xs font-medium">
                      ✓ Verified Ball DB
                    </span>
                  </div>

                  {/* Quick Prompt Chips */}
                  <div className="px-4 py-3 border-b border-[#1E293B] bg-[#0D1422] flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible">
                    {[
                      'Who is the top scorer?',
                      'What is the current run rate?',
                      'Most economical bowler?',
                      'Fall of wickets?',
                      "What will tomorrow's weather be?"
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleAsk(prompt)}
                        className="px-3 py-1.5 rounded-full bg-[#161F31] border border-[#263349] hover:border-[#00E676] hover:text-[#00E676] text-xs text-slate-200 transition cursor-pointer shrink-0"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 p-5 space-y-5 overflow-y-auto max-h-[420px]">
                    {askHistory.length === 0 ? (
                      <div className="py-10 text-center space-y-2">
                        <Sparkles className="w-8 h-8 text-[#00E676] mx-auto opacity-80" />
                        <p className="text-sm text-slate-300 font-medium">Ask anything about this match</p>
                        <p className="text-xs text-slate-500">
                          Try a quick chip above or tap the microphone for hands-free Voice “Ask the match”.
                        </p>
                      </div>
                    ) : (
                      askHistory.map((item, idx) => (
                        <div key={idx} className="space-y-3">
                          <div className="flex justify-end">
                            <div className="max-w-md px-4 py-2.5 rounded-2xl rounded-br-sm bg-[#1E293B] text-sm text-white">
                              {item.q}
                            </div>
                          </div>

                          <div className="flex items-start gap-3">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                                item.res.refused
                                  ? 'bg-[#FFB300]/15 text-[#FFB300]'
                                  : 'bg-[#00E676]/15 text-[#00E676]'
                              }`}
                            >
                              {item.res.refused ? <AlertTriangle className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                            </div>
                            <div
                              className={`flex-1 rounded-2xl rounded-tl-sm p-4 border space-y-2 ${
                                item.res.refused
                                  ? 'bg-[#FFB300]/[0.06] border-[#FFB300]/35'
                                  : 'bg-[#0D1422] border-[#00E676]/30'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span
                                  className={`px-2 py-0.5 rounded font-semibold ${
                                    item.res.refused
                                      ? 'bg-[#FFB300]/15 text-[#FFB300]'
                                      : 'bg-[#00E676]/15 text-[#00E676]'
                                  }`}
                                >
                                  {item.res.refused
                                    ? '🛡 Guardrail Refusal · Out of Match Scope'
                                    : `✓ Verified · Ball DB (Seq ${item.res.seqRange.from}–${item.res.seqRange.to})`}
                                </span>
                                <span className="font-mono text-slate-500">{item.res.source}</span>
                              </div>
                              <p className={`text-sm leading-relaxed ${item.res.refused ? 'text-[#FDE68A]' : 'text-slate-100'}`}>
                                {item.res.answer}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                    {asking && (
                      <div className="text-xs text-[#00E676] animate-pulse px-2">Querying verified match aggregates...</div>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAsk();
                    }}
                    className="border-t border-[#1E293B] bg-[#0D1422] p-3.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ask about top scorer, run rate, wickets, economy..."
                        className="flex-1 h-11 px-4 rounded-xl bg-[#111827] border border-[#263349] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00E676]"
                      />
                      <button
                        type="button"
                        onClick={toggleVoiceAsk}
                        title="Voice Ask the Match"
                        aria-label="Voice Ask the Match"
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition cursor-pointer ${
                          listening
                            ? 'bg-[#FF3D57] border-[#FF3D57] text-white animate-pulse'
                            : 'bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676] hover:bg-[#00E676]/25'
                        }`}
                      >
                        {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>
                      <button
                        type="submit"
                        disabled={asking || !question.trim()}
                        className="h-11 px-5 rounded-xl bg-[#00E676] text-[#052E16] font-bold text-sm hover:bg-[#0ff085] transition disabled:opacity-50 cursor-pointer"
                      >
                        Ask
                      </button>
                    </div>
                  </form>
                </section>

                <aside className="lg:col-span-4 space-y-4">
                  <div className="glass-card rounded-2xl p-5 space-y-3 text-xs">
                    <h3 className="font-bold text-sm text-white">Indexed Match Data</h3>
                    <div className="flex justify-between py-1.5 border-b border-[#1E293B]">
                      <span className="text-slate-400">Deliveries Stored</span>
                      <span className="font-mono font-bold text-white tabular-nums">{balls.length} balls</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#1E293B]">
                      <span className="text-slate-400">Last Sequence</span>
                      <span className="font-mono font-bold text-[#00E676] tabular-nums">#{lastSeq}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#1E293B]">
                      <span className="text-slate-400">Innings Indexed</span>
                      <span className="font-mono font-bold text-white">{sb?.innings.length ?? 0}</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-slate-400">Sync Status</span>
                      <span className="font-mono font-bold text-[#00E676]">{status}</span>
                    </div>
                  </div>

                  <div className="rounded-2xl p-5 border border-[#00E676]/28 bg-[#00E676]/[0.06] space-y-2.5 text-xs text-slate-300">
                    <h3 className="font-bold text-sm text-[#00E676]">Anti-Hallucination Guardrails</h3>
                    <p>1. Exact aggregates computed server-side from MongoDB deliveries before any LLM call.</p>
                    <p>2. Every number in an AI answer is post-verified against allowed match facts.</p>
                    <p>3. Out-of-scope questions trigger a deterministic refusal instead of guessing.</p>
                  </div>
                </aside>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
