import { createContext, useContext, useEffect, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { guestStore } from './guestStore';
import { importGuestData } from './importGuestData';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  guestMode: boolean;
  startGuestMode: () => void;
  leaveGuestMode: () => void;
  authError: string;
  authBusy: boolean;
  accountReady: boolean;
  guestSaveError: string;
  retryGuestSave: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [guestMode, setGuestMode] = useState(() => {
    try { return guestStore.read()?.active ?? false; } catch { return false; }
  });
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [readyAccount, setReadyAccount] = useState('');
  const [guestSaveError, setGuestSaveError] = useState('');
  const [saveAttempt, setSaveAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;
    const applySession = (session: Session | null) => {
      if (!active) return;
      setSession(session);
      setUser(session?.user || null);
      setLoading(false);
      setAuthBusy(false);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventReceived = true;
      applySession(session);
    });
    void supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (active && !authEventReceived) {
        if (error) setAuthError('Could not restore your sign-in. Please try again.');
        applySession(session);
      }
    }).catch(() => {
      if (active && !authEventReceived) {
        setAuthError('Could not restore your sign-in. Please try again.');
        setLoading(false);
      }
    });

    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const userId = user?.id;
  useEffect(() => {
    let active = true;
    setGuestSaveError('');
    if (!userId) { setReadyAccount(''); return; }
    void (async () => {
      try {
        await importGuestData(supabase, userId);
        if (active) { setReadyAccount(userId); setGuestMode(false); }
      } catch (error) {
        console.error('Error saving guest goals:', error);
        if (active) setGuestSaveError(error instanceof Error ? error.message : 'Could not save your guest goals. Try again.');
      }
    })();
    return () => { active = false; };
  }, [userId, saveAttempt]);

  const startGuestMode = () => {
    setAuthError('');
    try {
      guestStore.start();
      window.location.hash = '';
      setGuestMode(true);
    } catch (error) {
      setAuthError(error instanceof Error && error.message.startsWith('Sign in to finish')
        ? error.message : 'Guest mode needs browser storage on this device. Allow storage or sign in with Google.');
    }
  };

  const leaveGuestMode = () => {
    try {
      guestStore.pause();
      setGuestMode(false);
      setAuthError('');
      window.location.hash = '';
    } catch {
      setAuthError('Could not save your guest session. Please try again.');
    }
  };

  const signInWithGoogle = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (error) {
      console.error('Error signing in:', error);
      setAuthError('Could not start Google sign-in. Your guest goals are still saved on this device. Please try again.');
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    try {
      guestStore.pause();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setGuestMode(false);
      setAuthError('');
    } catch {
      setAuthError('Could not sign out. Please try again.');
    }
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut, signInWithGoogle,
      guestMode, startGuestMode, leaveGuestMode, authError, authBusy,
      accountReady: !!userId && readyAccount === userId, guestSaveError,
      retryGuestSave: () => setSaveAttempt(value => value + 1),
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
