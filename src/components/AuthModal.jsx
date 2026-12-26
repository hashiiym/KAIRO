import React, { useEffect, useState } from 'react';
import RetroWindow from './RetroWindow';
import { storage, supabase, signInWithGoogle, signOut } from '../utils/storage';
import { sound } from '../utils/audio';
import { CheckCircle2, Copy, LogIn, LogOut, ShieldAlert } from 'lucide-react';
import Modal from './ui/Modal';
import Tabs from './ui/Tabs';
import RetroButton from './ui/RetroButton';
import KairoLogo from './ui/KairoLogo';

export default function AuthModal({
  isOpen,
  onClose,
  user,
  onUpdateUser,
  promptReason = '',
}) {
  const isAuthenticated = Boolean(user && !user.isDemo && user.id && user.id !== 'guest-demo');
  const [authMode, setAuthMode] = useState(() => (isAuthenticated ? 'profile' : 'login'));
  const [authFlow, setAuthFlow] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const supabaseEnv = storage.getSupabaseEnvStatus();

  useEffect(() => {
    if (!isOpen) return;
    setAuthError('');
    setAuthNotice('');
    setAuthMode(isAuthenticated && !promptReason ? 'profile' : 'login');
  }, [isOpen, isAuthenticated, promptReason]);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!supabase) {
      setAuthError('Supabase authentication is not configured in environment variables.');
      return;
    }
    setBusy(true);
    setAuthError('');
    setAuthNotice('');
    sound.playClick();

    try {
      if (authFlow === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: name.trim() ? { full_name: name.trim() } : undefined,
          },
        });
        if (error) throw error;
        if (data?.user && data?.session) {
          sound.playComplete();
          onClose?.();
        } else {
          sound.playAdd();
          setAuthNotice('Verification email sent. Confirm your email address, then sign in.');
          setAuthFlow('signin');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data?.user) {
          sound.playComplete();
          onClose?.();
        }
      }
    } catch (err) {
      sound.playDelete();
      setAuthError(err?.message || 'Authentication failed. Check your credentials and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleOAuth = async () => {
    sound.playClick();
    setAuthError('');
    setAuthNotice('');
    if (!supabase) {
      setAuthError('Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) throw error;
    } catch (err) {
      setBusy(false);
      setAuthError(err?.message || 'Unable to start Google OAuth sign-in.');
    }
  };

  const handleSignOutClick = async () => {
    sound.playClick();
    setBusy(true);
    setAuthError('');
    try {
      await signOut();
      const guestUser = storage.getUser();
      onUpdateUser?.(guestUser);
      setAuthMode('login');
      setAuthNotice('Signed out cleanly. Switched to read-only guest demo mode.');
    } catch (err) {
      setAuthError(err?.message || 'Sign out failed.');
    } finally {
      setBusy(false);
    }
  };

  const copySqlSchema = () => {
    sound.playClick();
    const sql = `-- KAIRO Multi-Device Supabase PostgreSQL Schema with User RLS
CREATE TABLE IF NOT EXISTS public.tasks (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  completed BOOLEAN DEFAULT FALSE,
  date DATE NOT NULL,
  time TEXT,
  priority TEXT DEFAULT 'MEDIUM',
  tag TEXT DEFAULT 'WORK',
  notes TEXT,
  reminder TEXT DEFAULT 'none',
  "createdAt" BIGINT NOT NULL
);`;
    navigator.clipboard.writeText(sql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg" fullScreenMobile>
      <RetroWindow title="ACCOUNT & CLOUD SYNC" subtitle="KAIRO AUTH" onClose={onClose} icon="🔒">
        <div className="space-y-4 font-mono text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--kairo-border-subtle)]">
            <KairoLogo size={26} variant="horizontal" />
            <Tabs
              size="sm"
              value={authMode}
              onChange={setAuthMode}
              items={[
                { id: 'login', label: isAuthenticated ? 'Switch / OAuth' : 'Sign In' },
                { id: 'profile', label: 'Account Status' },
              ]}
            />
          </div>

          {promptReason && !isAuthenticated && (
            <div
              role="alert"
              className="border border-[var(--kairo-border-strong)] bg-[#F3701E]/15 text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] p-2.5 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-[#F3701E] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Sign in required to {promptReason}</div>
                <div className="text-[11px] text-[var(--kairo-muted)] mt-0.5">
                  Guests can explore KAIRO&apos;s sample workspace in read-only mode. Sign in to create, edit, upload, sync, or run AI tools.
                </div>
              </div>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="border border-[var(--kairo-danger)] bg-[#FDECEC] text-[var(--kairo-danger)] rounded-[var(--kairo-radius)] p-2.5 text-[11px] font-semibold"
            >
              {authError}
            </div>
          )}

          {authNotice && (
            <div
              role="status"
              className="border border-[var(--kairo-border-strong)] bg-[var(--kairo-elevated)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] p-2.5 text-[11px]"
            >
              {authNotice}
            </div>
          )}

          {authMode === 'profile' && (
            <div className="space-y-3">
              <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2.5">
                <div className="flex items-center justify-between border-b border-[var(--kairo-border-subtle)] pb-1.5">
                  <span className="font-pixel text-[11px] font-bold">ACCOUNT PROFILE</span>
                  <span
                    className={`px-2 py-0.5 rounded-[2px] text-[10px] font-bold ${
                      isAuthenticated
                        ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)]'
                        : 'bg-[#F3701E] text-[#1B1B1B]'
                    }`}
                  >
                    {isAuthenticated ? 'AUTHENTICATED' : 'GUEST READ-ONLY'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">NAME</span>
                    <strong>{user?.name || 'Guest (Read-Only Demo)'}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">EMAIL</span>
                    <strong className="truncate block">{user?.email || 'Not signed in'}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">CLOUD SYNC</span>
                    <span className="flex items-center gap-1 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--kairo-primary)]" />{' '}
                      {isAuthenticated ? 'Active (RLS Isolated)' : 'Sign in required'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">SUPABASE</span>
                    <span className="font-semibold">
                      {supabaseEnv.connected ? 'Connected' : 'Not Configured'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                <RetroButton variant="secondary" size="sm" onClick={copySqlSchema}>
                  <Copy className="w-3 h-3" />
                  <span>{copiedSql ? 'SQL Copied' : 'Copy SQL Schema'}</span>
                </RetroButton>

                <div className="flex items-center gap-2">
                  {isAuthenticated ? (
                    <RetroButton
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={handleSignOutClick}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </RetroButton>
                  ) : (
                    <RetroButton
                      variant="accent"
                      size="sm"
                      onClick={() => setAuthMode('login')}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign In</span>
                    </RetroButton>
                  )}
                </div>
              </div>
            </div>
          )}

          {authMode === 'login' && (
            <div className="space-y-3">
              <RetroButton
                variant="primary"
                size="md"
                disabled={busy || !supabaseEnv.connected}
                onClick={handleGoogleOAuth}
                className="w-full"
              >
                <span className="font-pixel text-xs">G</span>
                <span>Continue with Google</span>
              </RetroButton>

              <div className="flex items-center gap-2 text-[10px] text-[var(--kairo-muted)]">
                <div className="flex-1 border-t border-[var(--kairo-border-subtle)]" />
                <span>OR EMAIL &amp; PASSWORD</span>
                <div className="flex-1 border-t border-[var(--kairo-border-subtle)]" />
              </div>

              <form onSubmit={handlePasswordSubmit} className="space-y-2.5">
                {authFlow === 'signup' && (
                  <div>
                    <label className="block font-semibold mb-1 text-[11px]">Display Name</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Student Name"
                      className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    required
                    className="w-full min-h-[40px] md:min-h-0 border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  />
                </div>
                <RetroButton
                  type="submit"
                  variant="accent"
                  size="md"
                  disabled={busy || !supabaseEnv.connected}
                  className="w-full"
                >
                  {busy
                    ? 'Authenticating…'
                    : authFlow === 'signup'
                      ? 'Create Account'
                      : 'Sign In to KAIRO'}
                </RetroButton>
              </form>

              <div className="flex items-center justify-between text-[11px] pt-1">
                <span className="text-[var(--kairo-muted)]">
                  {authFlow === 'signin' ? 'New to KAIRO?' : 'Already have an account?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthFlow((curr) => (curr === 'signin' ? 'signup' : 'signin'));
                    setAuthError('');
                  }}
                  className="underline font-semibold text-[var(--kairo-fg)] cursor-pointer"
                >
                  {authFlow === 'signin' ? 'Create an account' : 'Sign in instead'}
                </button>
              </div>
            </div>
          )}
        </div>
      </RetroWindow>
    </Modal>
  );
}
