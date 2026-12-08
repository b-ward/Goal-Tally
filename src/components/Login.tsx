import { Target } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';

export function Login() {
  const { signInWithGoogle, startGuestMode, authBusy, authError } = useAuth();

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4">
      <div className="bg-zinc-900 border border-zinc-800 p-8 rounded-3xl w-full max-w-sm text-center shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-500 via-emerald-500 to-purple-500"></div>
        
        <div className="inline-flex items-center justify-center p-4 bg-black rounded-2xl mb-6 ring-1 ring-zinc-800">
          <Target size={40} className="text-white" />
        </div>
        
        <h2 className="text-2xl font-bold text-white mb-2">Welcome</h2>
        <p className="text-zinc-400 text-sm mb-8">Sign in to sync your goals securely and access them from anywhere.</p>
        
        <button
          onClick={signInWithGoogle}
          disabled={authBusy}
          className="w-full bg-white hover:bg-zinc-200 text-black font-semibold py-3.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-3 shadow-lg"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          {authBusy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <div className="mt-5 border-t border-zinc-800 pt-5">
          <button type="button" onClick={startGuestMode} disabled={authBusy}
            className="w-full rounded-xl border border-zinc-700 px-4 py-3 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50">
            Try without an account
          </button>
          <p className="mt-3 text-xs leading-relaxed text-zinc-400">Create goals and add tallies. Sign in later to keep them in your account.</p>
        </div>
        {authError && <p role="alert" className="mt-4 text-sm text-red-300">{authError}</p>}
      </div>
    </div>
  );
}
