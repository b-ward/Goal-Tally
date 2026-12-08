import { LogOut } from 'lucide-react';
import { GoalList } from './components/GoalList';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { Login } from './components/Login';

function AppContent() {
  const { user, loading, signOut, guestMode, leaveGuestMode, signInWithGoogle,
    authBusy, authError, accountReady, guestSaveError, retryGuestSave } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="relative">
          <div className="w-12 h-12 rounded-full absolute border-4 border-zinc-900"></div>
          <div className="w-12 h-12 rounded-full animate-spin absolute border-4 border-white border-t-transparent"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-slate-50 py-4 px-4 sm:px-6 font-sans selection:bg-zinc-800">
      <div className="max-w-md mx-auto relative">
        <header className="mb-5 relative z-10 flex items-center justify-between pt-2">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-lg font-bold tracking-tight text-white">
              Goal Tally
            </h1>
          </div>
          {(user || guestMode) && (
            <button 
              onClick={user ? signOut : leaveGuestMode}
              className="text-zinc-500 hover:text-white p-2 rounded-full hover:bg-zinc-900 transition-colors"
              title={user ? 'Sign Out' : 'Exit guest mode'}
            >
              <LogOut size={18} />
            </button>
          )}
        </header>

        <main className="relative z-10">
          {user && !accountReady ? (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center">
              {guestSaveError ? <>
                <h2 className="mb-2 text-lg font-semibold">Let’s finish saving your goals</h2>
                <p role="alert" className="text-sm text-red-300">{guestSaveError}</p>
                <p className="mt-3 text-sm text-zinc-400">Your guest data is still on this device. Retry to finish adding it to your account.</p>
                <button onClick={retryGuestSave} className="mt-4 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black">Try again</button>
              </> : <p role="status" className="text-sm text-zinc-300">Preparing your account and saving any guest goals…</p>}
            </section>
          ) : user || guestMode ? <>
            {!user && <section aria-label="Guest mode" className="mb-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
              <h2 className="text-sm font-semibold">You’re in guest mode</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">Your goals are saved on this device. Sign in to keep them in your account, sync across devices, and use archives. Clearing browser data removes guest goals.</p>
              <button type="button" onClick={signInWithGoogle} disabled={authBusy}
                className="mt-3 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                {authBusy ? 'Opening Google…' : 'Sign in & keep my goals'}
              </button>
            </section>}
            <GoalList key={user?.id ?? 'guest'} guest={!user} />
          </> : <Login />}
          {(user || guestMode) && authError && <p role="alert" className="mt-4 text-sm text-red-300">{authError}</p>}
        </main>
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
