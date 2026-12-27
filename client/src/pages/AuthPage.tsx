import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../lib/AuthContext';

export function AuthPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { login, signup } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = mode === 'login' ? await login(email, password) : await signup(email, password, name);
      navigate(user.role === 'admin' ? '/admin' : '/matches/demo');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (role: 'fan' | 'admin') => {
    setMode('login');
    setError(null);
    if (role === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('admin123');
    } else {
      setEmail('rohan@krikbuzz.live');
      setPassword('fan1234');
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-12 relative overflow-hidden">
        <div className="w-96 h-96 rounded-full bg-[#00E676]/12 blur-3xl absolute pointer-events-none" />

        <div className="relative w-full max-w-md glass-card rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-[#00E676] text-[#052E16] font-black text-xl flex items-center justify-center mx-auto shadow-[0_0_24px_rgba(0,230,118,0.35)]">
              K
            </div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">Krikbuzz Live</h1>
            <p className="text-xs text-slate-400">Sign in to predict overs, chat live, and follow every ball.</p>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0D1422] border border-[#1E293B]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'login' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                mode === 'signup' ? 'bg-[#1E293B] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300" htmlFor="name">
                  Display Name
                </label>
                <input
                  id="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Virat Fan"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0D1422] border border-[#263349] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00E676]"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300" htmlFor="email">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0D1422] border border-[#263349] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00E676]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={mode === 'signup' ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0D1422] border border-[#263349] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00E676]"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-[#FF3D57]/40 bg-[#FF3D57]/10 px-3.5 py-2.5 text-xs text-[#FF8A9B]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => fillDemo('fan')}
                className="py-2 rounded-lg border border-[#1E293B] bg-[#0D1422] text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white transition cursor-pointer"
              >
                Fan Access Demo
              </button>
              <button
                type="button"
                onClick={() => fillDemo('admin')}
                className="py-2 rounded-lg border border-[#FFB300]/35 bg-[#FFB300]/10 text-xs font-medium text-[#FFB300] hover:bg-[#FFB300]/20 transition cursor-pointer"
              >
                Admin Demo
              </button>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-xl bg-[#00E676] text-[#052E16] font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#0ff085] transition shadow-[0_0_20px_rgba(0,230,118,0.28)] disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Authenticating...' : 'Enter Match Centre'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#00E676]" />
            JWT Bearer Auth · Server-enforced roles
          </p>
        </div>
      </main>
    </div>
  );
}
