import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Activity, CalendarClock, CheckCircle2, Radio, Sparkles, Users } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { BallBadge } from '../components/BallBadge';
import { api } from '../lib/api';
import type { MatchItem } from '../types';

export function MatchesHomePage() {
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      api
        .getMatches()
        .then((res) => {
          if (!active) return;
          setMatches(Array.isArray(res.matches) ? res.matches : []);
          setError(null);
        })
        .catch((err) => {
          if (!active) return;
          setError((err as Error).message || 'Could not load matches.');
        })
        .finally(() => active && setLoading(false));
    };
    load();
    const t = window.setInterval(load, 4000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, []);

  const hero = matches.find((m) => m.matchId === 'demo') || matches[0];
  const others = matches.filter((m) => m.matchId !== hero?.matchId);
  const heroInn1 = hero?.scoreboard.innings.find((i) => i.innings === 1);
  const heroActive = hero?.scoreboard.innings[hero.scoreboard.innings.length - 1];

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar wsStatus={error ? 'offline' : undefined} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {loading && (
          <div className="glass-card rounded-2xl p-8 animate-pulse space-y-4">
            <div className="h-5 w-40 bg-slate-800 rounded" />
            <div className="h-10 w-72 bg-slate-800 rounded" />
            <div className="h-3 w-full bg-slate-800 rounded-full" />
          </div>
        )}

        {!loading && error && (
          <div className="glass-card rounded-2xl p-6 border-[#FF3D57]/40 bg-[#FF3D57]/5 text-sm text-[#FF8A9B]">
            {error} — Ensure the backend API & MongoDB are running.
          </div>
        )}

        {hero && (
          <section aria-label="Featured Live Match" className="glass-card rounded-2xl p-6 sm:p-8 emerald-glow relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#00E676]/10 blur-3xl pointer-events-none" />
            <div className="relative space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-300">
                  <span className="font-semibold text-white">{hero.title}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">{hero.venue}</span>
                </div>
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF3D57]/15 border border-[#FF3D57]/40 text-xs font-semibold text-[#FF6B81]">
                  <span className="w-2 h-2 rounded-full bg-[#FF3D57] live-dot" />
                  LIVE · DEMO
                </span>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                <div className="flex flex-wrap items-center gap-6 sm:gap-10">
                  <div className="flex items-center gap-4">
                    <div
                      className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center font-black text-base border border-white/10"
                      style={{ background: 'rgba(0,230,118,0.14)', color: '#00E676' }}
                    >
                      {hero.scoreboard.battingTeam}
                    </div>
                    <div>
                      <div className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight text-white">
                        {hero.scoreboard.battingTeam} {hero.scoreboard.runs}/{hero.scoreboard.wickets}
                      </div>
                      <div className="text-xs sm:text-sm text-slate-400 font-mono tabular-nums">
                        ({hero.scoreboard.overs} ov) · CRR {hero.scoreboard.runRate.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {heroInn1 && hero.scoreboard.currentInnings === 2 && (
                    <div className="border-l border-[#1E293B] pl-6">
                      <div className="text-lg font-bold text-slate-200 tabular-nums">
                        {heroInn1.battingTeam} {heroInn1.runs}/{heroInn1.wickets}
                      </div>
                      <div className="text-xs text-slate-400 font-mono">({heroInn1.overs} ov)</div>
                    </div>
                  )}
                </div>

                <Link
                  to={`/matches/${hero.matchId}`}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#00E676] text-[#052E16] font-bold text-sm hover:bg-[#0ff085] transition shadow-[0_0_24px_rgba(0,230,118,0.3)] shrink-0"
                >
                  Open Live Match Centre
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              {hero.scoreboard.target !== null && !hero.scoreboard.isCompleted && (
                <p className="text-sm text-slate-200 tabular-nums">
                  Target <strong>{hero.scoreboard.target}</strong> · {hero.scoreboard.battingTeam} need{' '}
                  <strong className="text-[#00E676]">{hero.scoreboard.runsNeeded}</strong> runs off{' '}
                  <strong>{hero.scoreboard.ballsRemaining}</strong> balls (RRR {hero.scoreboard.requiredRunRate?.toFixed(2)})
                </p>
              )}

              {/* Win probability bar */}
              <div className="space-y-2 max-w-2xl">
                <div className="flex justify-between text-xs font-semibold tabular-nums">
                  <span className="text-[#00E676]">
                    {hero.teamB.code} {hero.scoreboard.winProbability.teamB}%
                  </span>
                  <span className="text-slate-400">Live Win Probability</span>
                  <span className="text-[#FFB300]">
                    {hero.teamA.code} {hero.scoreboard.winProbability.teamA}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#0D1422] border border-[#1E293B] overflow-hidden flex">
                  <div
                    className="h-full bg-[#00E676] transition-all duration-500"
                    style={{ width: `${hero.scoreboard.winProbability.teamB}%` }}
                  />
                  <div
                    className="h-full bg-[#FFB300] transition-all duration-500"
                    style={{ width: `${hero.scoreboard.winProbability.teamA}%` }}
                  />
                </div>
              </div>

              {/* This over balls */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#1E293B]">
                <span className="text-xs font-medium text-slate-400 mr-1">This Over</span>
                {(heroActive?.currentOverBalls || []).map((b) => (
                  <BallBadge key={b.seq} label={b.label} isWicket={b.isWicket} runsBat={b.runsBat} size="sm" />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Other Fixtures Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Live & Upcoming Matches</h2>
            <span className="text-xs text-slate-400">{matches.length} fixtures</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {others.map((m) => (
              <div key={m.matchId} className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-slate-600 transition">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-white">{m.title}</span>
                    {m.status === 'live' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00E676]/15 text-[#00E676] text-[11px] font-semibold">
                        <Radio className="w-3 h-3" /> LIVE
                      </span>
                    ) : m.status === 'upcoming' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFB300]/15 text-[#FFB300] text-[11px] font-semibold">
                        <CalendarClock className="w-3 h-3" /> Upcoming
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Completed
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-400">{m.venue}</p>

                  <div className="flex items-center justify-between pt-2 border-t border-[#1E293B]">
                    <span className="font-bold text-slate-100">{m.teamA.code}</span>
                    <span className="text-xs text-slate-500">vs</span>
                    <span className="font-bold text-slate-100">{m.teamB.code}</span>
                  </div>

                  {m.resultText && <p className="text-xs font-medium text-[#00E676]">{m.resultText}</p>}
                </div>

                <Link
                  to={`/matches/${m.matchId}`}
                  className="text-xs font-semibold text-slate-300 hover:text-[#00E676] inline-flex items-center gap-1 transition"
                >
                  Open match room <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}

            {/* Quick Feature Highlight Card */}
            <Link
              to="/matches/demo?tab=predict"
              className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4 border-[#00E676]/25 hover:border-[#00E676]/50 transition"
            >
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00E676]">
                  <Sparkles className="w-3.5 h-3.5" /> Interactive Match Centre
                </span>
                <h3 className="font-bold text-white">Predict Every Over & Ask the Match AI</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Lock your runs bucket (0–5, 6–10, 11+) before each over for +10/+3 points, chat live with AI moderation, or ask grounded stats questions using your voice.
                </p>
              </div>
              <span className="text-xs font-semibold text-[#00E676] inline-flex items-center gap-1">
                Play live now <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          </div>
        </section>

        {/* Bottom Live Stats Strip */}
        <footer className="flex flex-wrap items-center justify-center gap-6 py-4 border-t border-[#1E293B] text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#00E676]" />
            <strong className="text-slate-200 tabular-nums">{hero?.wsClients ?? 0}</strong> viewer{hero?.wsClients === 1 ? '' : 's'} in match room
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#FFB300]" />
            &lt;1s WebSocket sync + seq replay
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#00E676]" />
            Grounded AI commentary & moderation active
          </span>
        </footer>
      </main>
    </div>
  );
}
