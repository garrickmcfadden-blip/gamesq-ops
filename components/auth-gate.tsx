'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import Image from 'next/image';
import { SignInLandscape } from './sign-in-landscape';
import { supabase } from '@/lib/supabase';
import { clearReviewBookmark } from '@/lib/bookmark-storage';

// Selects the appropriate workspace tools. Supabase policies still control data access.
const SignOut = createContext<() => void>(()=>{});
export const useSignOut = () => useContext(SignOut);
const AttorneyId = createContext('');
export const useAttorneyId = () => useContext(AttorneyId);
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

  useEffect(() => {
    if (!loading && viewer?.email?.toLowerCase() !== 'garrick@gamesqlaw.com') clearReviewBookmark();
  }, [viewer, loading]);

  async function signOut() {
    clearReviewBookmark();
    await supabase.auth.signOut();
    setViewer(null);
  }

  if (loading) return <div className="signin" role="status">Opening Mission Control…</div>;

  if (!viewer) return (
    <main className="signin entry">
      <div className="entry-cover">
        <SignInLandscape />
        <div className="entry-brand">
          <span className="workspace-logo"><Image src="/Lettermark-RGB.png" alt="" width={84} height={84} priority/></span>
          GAMESQ, PLC
        </div>
        <p className="entry-motto">Good People<br/><em>Hire Lawyers.</em></p>
      </div>
      <div className="entry-gate">
        <form onSubmit={e=>{e.preventDefault();void signIn();}}>
          <div className="entry-label">Team sign-in</div>
          <h1>Mission Control<span className="sr-only"> Sign-In</span></h1>
          <p>Enter your firm email to receive a sign-in link.</p>
          <label htmlFor="team-email">Work email</label>
          <input id="team-email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required
            value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@gamesqlaw.com"/>
          <button type="submit">
            Email me a sign-in link
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12h16m-7-7 7 7-7 7"/>
            </svg>
          </button>
          {message&&<p role="status">{message}</p>}
        </form>
      </div>
    </main>
  );

  return (
    <SignOut.Provider value={signOut}>
      <AttorneyView.Provider key={viewer.id} value={viewer.email?.toLowerCase() === 'garrick@gamesqlaw.com'}>
        <AttorneyId.Provider value={viewer.email?.toLowerCase() === 'garrick@gamesqlaw.com' ? viewer.id : ''}>
          {children}
        </AttorneyId.Provider>
      </AttorneyView.Provider>
    </SignOut.Provider>
  );
}
