import { Link, useLocation } from 'react-router-dom';
import { Radio, ShieldCheck, LogOut, User as UserIcon } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import type { WsStatus } from '../lib/useMatchStream';

interface NavbarProps {
  wsStatus?: WsStatus;
  compactScore?: string;
}

export function Navbar({ wsStatus, compactScore }: NavbarProps) {
  const location = useLocation();
  const { user, logout } = useAuth();

  const navItems = [
    { label: 'Matches', to: '/' },
    { label: 'Live Centre', to: '/matches/demo' },
    { label: 'Predict', to: '/matches/demo?tab=predict' },
    { label: 'Chat', to: '/matches/demo?tab=chat' },
    { label: 'Ask AI', to: '/matches/demo?tab=ask' }
  ];

  const isActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    const [path, query] = to.split('?');
    if (location.pathname !== path) return false;
    const params = new URLSearchParams(location.search);
    const activeTab = params.get('tab') || 'live';
    if (!query) return activeTab === 'live' || activeTab === 'scorecard';
    return query === `tab=${activeTab}`;
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#1E293B] bg-[#0B111E]/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 min-w-0">
          <Link to="/" className="flex items-center gap-2.5 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00E676] rounded-lg">
            <span className="w-8 h-8 rounded-lg bg-[#00E676] text-[#052E16] font-black text-sm flex items-center justify-center shadow-[0_0_18px_rgba(0,230,118,0.35)]">
              K
            </span>
            <span className="font-bold tracking-tight text-white text-base whitespace-nowrap">
              Krikbuzz <span className="text-[#00E676]">Live</span>
            </span>
          </Link>

          {compactScore && (
            <div className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-[#111827] border border-[#1E293B] text-xs font-mono tabular-nums text-slate-200 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-[#00E676] live-dot" />
              {compactScore}
            </div>
          )}
        </div>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`px-3 py-2 text-sm font-medium rounded-lg transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E676] ${
                  active
                    ? 'text-[#00E676] bg-[#00E676]/10'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {user?.role === 'admin' && (
            <Link
              to="/admin"
              className={`px-3 py-2 text-sm font-medium rounded-lg flex items-center gap-1.5 transition whitespace-nowrap ${
                location.pathname === '/admin'
                  ? 'text-[#FFB300] bg-[#FFB300]/10'
                  : 'text-[#FFB300]/90 hover:text-[#FFB300] hover:bg-[#FFB300]/5'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Admin
            </Link>
          )}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {wsStatus && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                wsStatus === 'connected'
                  ? 'border-[#00E676]/35 bg-[#00E676]/10 text-[#00E676]'
                  : wsStatus === 'offline'
                    ? 'border-[#FF3D57]/35 bg-[#FF3D57]/10 text-[#FF3D57]'
                    : 'border-[#FFB300]/35 bg-[#FFB300]/10 text-[#FFB300]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {wsStatus === 'connected' ? 'WS Connected' : wsStatus === 'offline' ? 'Offline Cache' : 'Syncing...'}
            </span>
          )}

          {user ? (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 pl-2 pr-3 py-1 rounded-full bg-[#111827] border border-[#1E293B]">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                    user.role === 'admin' ? 'bg-[#FFB300]/20 text-[#FFB300]' : 'bg-[#00E676]/20 text-[#00E676]'
                  }`}
                >
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="text-xs font-medium text-slate-200 max-w-[90px] truncate">{user.name}</span>
                <span
                  className={`hidden sm:inline text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded font-semibold ${
                    user.role === 'admin' ? 'bg-[#FFB300]/15 text-[#FFB300]' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Log out"
                aria-label="Log out"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00E676] text-[#052E16] text-xs sm:text-sm font-semibold hover:bg-[#00f07c] transition shadow-[0_0_16px_rgba(0,230,118,0.22)]"
            >
              <UserIcon className="w-3.5 h-3.5" />
              Sign In
            </Link>
          )}
        </div>
      </div>

      {/* Compact mobile nav rail */}
      <nav aria-label="Mobile" className="md:hidden flex items-center gap-1 px-3 pb-2 overflow-x-auto whitespace-nowrap">
        {navItems.map((item) => {
          const active = isActive(item.to);
          return (
            <Link
              key={item.label}
              to={item.to}
              className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                active
                  ? 'bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35'
                  : 'text-slate-400 border border-transparent hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
        {user?.role === 'admin' && (
          <Link
            to="/admin"
            className="px-3 py-1 rounded-full text-xs font-medium border border-[#FFB300]/35 bg-[#FFB300]/10 text-[#FFB300]"
          >
            Admin
          </Link>
        )}
      </nav>
    </header>
  );
}
