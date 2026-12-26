'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Selects the appropriate workspace tools. Supabase policies still control data access.
const AttorneyView = createContext(false);
export const useAttorneyView = () => useContext(AttorneyView);

const AUTHORIZED_EMAILS = new Set([
  'garrick@gamesqlaw.com',
  'doug@gamesqlaw.com',
]);

function isAuthorizedEmail(email?: string | null) {
  return !!email && AUTHORIZED_EMAILS.has(email.toLowerCase());
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState<{ id: string; email?: string } | null>(null);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let mounted = true;
    let authChanged = false;

    const timeout = window.setTimeout(() => {
      if (!mounted) return;
      setLoading(false);
      setMessage('Session check timed out. You can sign in again below.');
    }, 4000);

    async function loadSession() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted || authChanged) return;
        if (error) {
          setViewer(null);
          setMessage(error.message);
        } else if (data.session && isAuthorizedEmail(data.session.user.email)) {
          setViewer(data.session.user);
        } else if (data.session) {
          setViewer(null);
          setMessage('This GAMESQ account is not authorized for Mission Control.');
          await supabase.auth.signOut();
        } else {
          setViewer(null);
        }
      } catch (error) {
        if (!mounted || authChanged) return;
        setViewer(null);
        setMessage(error instanceof Error ? error.message : 'Unable to check session.');
      } finally {
        if (mounted) {
          window.clearTimeout(timeout);
          setLoading(false);
        }
      }
    }

    loadSession();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      authChanged = true;
      if (session && isAuthorizedEmail(session.user.email)) {
        setViewer(session.user);
        setMessage('');
      } else {
        setViewer(null);
        if (session) {
          setMessage('This GAMESQ account is not authorized for Mission Control.');
          void supabase.auth.signOut();
        }
      }
      setLoading(false);
      window.clearTimeout(timeout);
    });

    return () => {
      mounted = false;
      window.clearTimeout(timeout);
      listener.subscription.unsubscribe();
    };
  }, []);

  async function signIn() {
    setMessage('');
    if (!isAuthorizedEmail(email)) {
      setMessage('Use an authorized GAMESQ email for Mission Control.');
      return;
    }
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage('Check your email for the sign-in link.');
  }

  async function signOut() {
    await supabase.auth.signOut();
    setViewer(null);
  }

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-white/70">Loading Mission Control…</div>;
  }

  if (!viewer) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 py-8">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white/5 p-6 shadow-glow backdrop-blur">
          <p className="text-sm uppercase tracking-[0.32em] text-gam-peach">GAMESQ, PLC</p>
          <h1 className="mt-2 text-3xl font-semibold text-white">Mission Control Sign-In</h1>
          <p className="mt-3 text-sm text-white/65">Use your authorized GAMESQ email to access Mission Control.</p>
          <div className="mt-5 space-y-3">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your.name@gamesqlaw.com"
              className="w-full rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-white outline-none placeholder:text-white/30"
            />
            <button onClick={signIn} className="w-full rounded-2xl bg-gam-orange px-4 py-3 text-sm font-semibold text-white transition hover:brightness-110">
              Email me a sign-in link
            </button>
            {message ? <p className="text-sm text-white/65">{message}</p> : null}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div>
      <div className="flex justify-end px-6 pt-4">
        <button onClick={signOut} className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs uppercase tracking-[0.18em] text-white/70">
          Sign out
        </button>
      </div>
      <AttorneyView.Provider key={viewer.id} value={viewer.email?.toLowerCase() === 'garrick@gamesqlaw.com'}>
        {children}
      </AttorneyView.Provider>
    </div>
  );
}
