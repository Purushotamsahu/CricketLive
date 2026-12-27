import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, RotateCcw, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/api';
import type { MatchItem } from '../types';

export function AdminPage() {
  const { user } = useAuth();
  const [match, setMatch] = useState<MatchItem | null>(null);
  const [logs, setLogs] = useState<Array<{ ts: string; text: string; ok: boolean }>>([]);
  const [busy, setBusy] = useState(false);

  const load = () => {
    api
      .getMatch('demo')
      .then((m) => setMatch(m))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 2500);
    return () => window.clearInterval(t);
  }, []);

  const pushLog = (text: string, ok = true) => {
    setLogs((prev) => [{ ts: new Date().toLocaleTimeString(), text, ok }, ...prev.slice(0, 14)]);
  };

  const trigger = async (event: 'random' | 'four' | 'six' | 'wicket' | 'dot' | 'wide') => {
    setBusy(true);
    try {
      const res = await api.simulate('demo', event);
      pushLog(`POST /api/matches/demo/simulate (${event}) 200 OK | seq #${res.ball.seq} · ${res.ball.label}`, true);
      load();
    } catch (err) {
      pushLog((err as Error).message, false);
    } finally {
      setBusy(false);
    }
  };

  const toggleAuto = async () => {
    setBusy(true);
    try {
      const res = await api.toggleSimulator('demo');
      pushLog(`Auto-tick simulator turned ${res.running ? 'ON' : 'OFF'} (${res.intervalMs}ms)`, true);
      load();
    } catch (err) {
      pushLog((err as Error).message, false);
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      await api.resetMatch('demo');
      pushLog('Demo match reset cleanly to seq #0', true);
      load();
    } catch (err) {
      pushLog((err as Error).message, false);
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="min-h-screen flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4">
          <div className="glass-card rounded-2xl p-8 max-w-md text-center space-y-4 border-[#FFB300]/35">
            <ShieldAlert className="w-10 h-10 text-[#FFB300] mx-auto" />
            <h1 className="text-xl font-bold text-white">Admin Role Required</h1>
            <p className="text-xs text-slate-400">
              <code>POST /api/matches/:id/simulate</code> is strictly enforced on the server for admin accounts only.
            </p>
            <Link
              to="/auth"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#FFB300] text-[#1A1200] font-bold text-sm hover:opacity-90 transition"
            >
              Sign in as Admin
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar wsStatus="connected" />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="glass-card rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFB300]/15 border border-[#FFB300]/35 text-[#FFB300] text-[11px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" /> Admin Only · Role Verified
              </span>
              <h1 className="text-2xl font-extrabold text-white">Live Simulator · Match: demo</h1>
            </div>

            <button
              type="button"
              onClick={() => void reset()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#1E293B] bg-[#0D1422] text-xs font-semibold text-slate-300 hover:text-white hover:border-slate-500 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Match
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] p-4">
              <div className="text-xs text-slate-400">WS Clients</div>
              <div className="text-2xl font-extrabold text-white mt-1">{match?.wsClients ?? 0}</div>
            </div>
            <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] p-4">
              <div className="text-xs text-slate-400">Last Seq</div>
              <div className="text-2xl font-extrabold text-[#00E676] font-mono mt-1">#{match?.scoreboard.lastSeq ?? 0}</div>
            </div>
            <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] p-4">
              <div className="text-xs text-slate-400">Score</div>
              <div className="text-2xl font-extrabold text-white mt-1">
                {match ? `${match.scoreboard.runs}/${match.scoreboard.wickets}` : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] p-4">
              <div className="text-xs text-slate-400">Loop</div>
              <div className={`text-lg font-extrabold mt-1.5 flex items-center gap-2 ${match?.simulatorRunning ? 'text-[#00E676]' : 'text-slate-400'}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${match?.simulatorRunning ? 'bg-[#00E676] live-dot' : 'bg-slate-600'}`} />
                {match?.simulatorRunning ? 'Active' : 'Paused'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('random')}
              className="h-12 rounded-xl bg-[#00E676] text-[#052E16] font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#0ff085] transition shadow-[0_0_20px_rgba(0,230,118,0.25)] cursor-pointer"
            >
              <Play className="w-4 h-4" /> Trigger Ball
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('wicket')}
              className="h-12 rounded-xl bg-[#FF3D57] text-white font-bold text-sm hover:opacity-90 transition cursor-pointer"
            >
              Simulate Wicket
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('six')}
              className="h-12 rounded-xl bg-[#FFB300] text-[#1A1200] font-bold text-sm hover:opacity-90 transition cursor-pointer"
            >
              Simulate SIX
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger('four')}
              className="h-12 rounded-xl bg-[#0D1422] border border-[#00E676]/45 text-[#00E676] font-bold text-sm hover:bg-[#00E676]/10 transition cursor-pointer"
            >
              Simulate FOUR
            </button>
          </div>

          <div className="rounded-xl bg-[#0D1422] border border-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm">
              <Zap className="w-4 h-4 text-[#00E676]" />
              <span className="font-semibold text-white">Auto-Tick: Every {(match?.simulatorIntervalMs ?? 3000) / 1000}s</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${match?.simulatorRunning ? 'bg-[#00E676]/15 text-[#00E676]' : 'bg-slate-800 text-slate-400'}`}>
                {match?.simulatorRunning ? 'ON' : 'OFF'}
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleAuto()}
              className="px-4 py-1.5 rounded-lg border border-[#1E293B] bg-[#111827] text-xs font-semibold text-slate-200 hover:border-[#00E676] transition cursor-pointer"
            >
              Toggle Auto-Tick
            </button>
          </div>

          <div className="rounded-xl bg-[#070B12] border border-[#1E293B] p-4 space-y-2">
            <div className="text-xs font-mono text-slate-400">Live Event Log · Stream Output</div>
            {logs.length === 0 ? (
              <p className="text-xs font-mono text-slate-600">Trigger an action above to inspect API responses...</p>
            ) : (
              <ul className="space-y-1 text-xs font-mono">
                {logs.map((l, i) => (
                  <li key={i} className={l.ok ? 'text-[#00E676]' : 'text-[#FF6B81]'}>
                    [{l.ts}] {l.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
