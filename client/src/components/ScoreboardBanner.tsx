import { Bell, BellOff, Wifi } from 'lucide-react';
import type { MatchItem } from '../types';
import type { WsStatus } from '../lib/useMatchStream';
import { BallBadge } from './BallBadge';

interface ScoreboardBannerProps {
  match: MatchItem;
  wsStatus: WsStatus;
  lastSeq: number;
  latencyMs: number | null;
  wicketAlerts: boolean;
  onToggleWicketAlerts: () => void;
}

export function ScoreboardBanner({
  match,
  wsStatus,
  lastSeq,
  latencyMs,
  wicketAlerts,
  onToggleWicketAlerts
}: ScoreboardBannerProps) {
  const sb = match.scoreboard;
  const activeInn = sb.innings[sb.innings.length - 1];
  const currentOverBalls = activeInn?.currentOverBalls || [];

  return (
    <section
      aria-label="Live Scoreboard"
      className="glass-card rounded-2xl p-4 sm:p-6 space-y-4 shadow-xl"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-medium text-slate-200">{match.title}</span>
            <span>·</span>
            <span>{match.venue}</span>
            {match.status === 'live' && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#00E676]/15 border border-[#00E676]/35 text-[#00E676] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00E676] live-dot" />
                LIVE
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white">
              {sb.battingTeam} {sb.runs}/{sb.wickets}
            </h1>
            <span className="px-2.5 py-1 rounded-lg bg-[#0D1422] border border-[#1E293B] text-xs font-mono tabular-nums text-slate-200">
              {sb.overs} overs
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#0D1422] border border-[#1E293B] text-xs font-mono tabular-nums text-slate-300">
              CRR {sb.runRate.toFixed(2)}
            </span>
            {sb.requiredRunRate !== null && !sb.isCompleted && (
              <span className="px-2.5 py-1 rounded-lg bg-[#FFB300]/10 border border-[#FFB300]/30 text-xs font-mono tabular-nums text-[#FFB300]">
                RRR {sb.requiredRunRate.toFixed(2)}
              </span>
            )}
            {activeInn && (
              <span className="px-2.5 py-1 rounded-lg bg-[#0D1422] border border-[#1E293B] text-xs font-mono tabular-nums text-slate-400">
                Last {activeInn.lastFiveOvers.overs} ov: {activeInn.lastFiveOvers.runs}/{activeInn.lastFiveOvers.wickets}
              </span>
            )}
          </div>

          {sb.target !== null && !sb.isCompleted && (
            <p className="text-xs sm:text-sm text-slate-300 tabular-nums">
              Target <strong className="text-white">{sb.target}</strong> · {sb.battingTeam} need{' '}
              <strong className="text-[#00E676]">{sb.runsNeeded}</strong> off{' '}
              <strong className="text-white">{sb.ballsRemaining}</strong> balls
            </p>
          )}
          {sb.resultText && (
            <p className="text-sm font-semibold text-[#00E676]">{sb.resultText}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleWicketAlerts}
            title="Enable browser push notifications for wickets"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer ${
              wicketAlerts
                ? 'border-[#FFB300]/40 bg-[#FFB300]/15 text-[#FFB300]'
                : 'border-[#1E293B] bg-[#0D1422] text-slate-300 hover:text-white'
            }`}
          >
            {wicketAlerts ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{wicketAlerts ? 'Wicket Alerts ON' : 'Wicket Alerts'}</span>
          </button>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono tabular-nums border ${
              wsStatus === 'connected'
                ? 'border-[#00E676]/35 bg-[#00E676]/10 text-[#00E676]'
                : wsStatus === 'offline'
                  ? 'border-[#FF3D57]/35 bg-[#FF3D57]/10 text-[#FF3D57]'
                  : 'border-[#FFB300]/35 bg-[#FFB300]/10 text-[#FFB300]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            {wsStatus === 'connected'
              ? `Synced #${lastSeq}${latencyMs !== null ? ` · ${latencyMs}ms` : ''}`
              : wsStatus === 'offline'
                ? 'Offline'
                : 'Reconnecting'}
          </span>
        </div>
      </div>

      {/* Active Batters & Bowler strip */}
      {(sb.activeStriker || sb.activeNonStriker || sb.activeBowler) && (
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          {sb.activeStriker && (
            <span className="px-3 py-1.5 rounded-lg bg-[#0D1422] border border-[#00E676]/30 text-slate-200">
              <strong className="text-[#00E676]">{sb.activeStriker.name}*</strong>{' '}
              <span className="font-mono">{sb.activeStriker.runs} ({sb.activeStriker.balls})</span>
            </span>
          )}
          {sb.activeNonStriker && (
            <span className="px-3 py-1.5 rounded-lg bg-[#0D1422] border border-[#1E293B] text-slate-300">
              <strong>{sb.activeNonStriker.name}</strong>{' '}
              <span className="font-mono">{sb.activeNonStriker.runs} ({sb.activeNonStriker.balls})</span>
            </span>
          )}
          {sb.activeBowler && (
            <span className="px-3 py-1.5 rounded-lg bg-[#0D1422] border border-[#1E293B] text-slate-300">
              <strong className="text-[#FFB300]">{sb.activeBowler.name}</strong>{' '}
              <span className="font-mono">
                {sb.activeBowler.wickets}-{sb.activeBowler.runsConceded} ({sb.activeBowler.overs})
              </span>
            </span>
          )}
        </div>
      )}

      {/* This Over Tracker */}
      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#1E293B]">
        <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">This Over</span>
        <div className="flex items-center gap-2 overflow-x-auto py-0.5">
          {currentOverBalls.length === 0 ? (
            <span className="text-xs text-slate-500">Waiting for next delivery...</span>
          ) : (
            currentOverBalls.map((b) => (
              <BallBadge key={b.seq} label={b.label} isWicket={b.isWicket} runsBat={b.runsBat} size="sm" />
            ))
          )}
        </div>
      </div>
    </section>
  );
}
