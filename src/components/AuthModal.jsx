import React, { useState } from 'react';
import RetroWindow from './RetroWindow';
import { storage } from '../utils/storage';
import { sound } from '../utils/audio';
import { CheckCircle2, Copy } from 'lucide-react';
import Modal from './ui/Modal';
import Tabs from './ui/Tabs';
import RetroButton from './ui/RetroButton';
import KairoLogo from './ui/KairoLogo';

export default function AuthModal({ isOpen, onClose, user, onUpdateUser }) {
  const [authMode, setAuthMode] = useState('profile');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const supabaseEnv = storage.getSupabaseEnvStatus();

  const handleLoginSubmit = (e) => {
    e.preventDefault();
    sound.playAdd();
    const newUser = {
      id: 'usr-' + Math.random().toString(36).substr(2, 6),
      email: email || 'operator@kairo.app',
      name: name || email.split('@')[0] || 'KAIRO Operator',
      isDemo: false,
      lastSync: new Date().toLocaleTimeString(),
    };
    storage.setUser(newUser);
    onUpdateUser(newUser);
    setAuthMode('profile');
  };

  const handleGoogleOAuth = () => {
    sound.playClick();
    const newUser = {
      id: 'google-usr-' + Math.random().toString(36).substr(2, 6),
      email: 'user.google@gmail.com',
      name: 'Google Sync User',
      isDemo: false,
      provider: 'google',
      lastSync: new Date().toLocaleTimeString(),
    };
    storage.setUser(newUser);
    onUpdateUser(newUser);
    setAuthMode('profile');
  };

  const handleResetToDemo = () => {
    sound.playClick();
    const demoUser = {
      id: 'demo-user-retro',
      email: 'operator@kairo.app',
      name: 'KAIRO Operator',
      isDemo: true,
      lastSync: new Date().toLocaleTimeString(),
    };
    storage.setUser(demoUser);
    onUpdateUser(demoUser);
    storage.resetToDemo();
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
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-lg">
      <RetroWindow title="ACCOUNT & CLOUD SYNC" subtitle="KAIRO AUTH" onClose={onClose} icon="🔒">
        <div className="space-y-4 font-mono text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--kairo-border-subtle)]">
            <KairoLogo size={26} variant="horizontal" />
            <Tabs
              size="sm"
              value={authMode}
              onChange={setAuthMode}
              items={[
                { id: 'profile', label: 'Account Status' },
                { id: 'login', label: 'Sign In' },
              ]}
            />
          </div>

          {authMode === 'profile' && (
            <div className="space-y-3">
              <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2.5">
                <div className="flex items-center justify-between border-b border-[var(--kairo-border-subtle)] pb-1.5">
                  <span className="font-pixel text-[11px] font-bold">OPERATOR PROFILE</span>
                  <span className="px-2 py-0.5 bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] rounded-[2px] text-[10px] font-bold">
                    {user.isDemo ? 'DEMO SESSION' : 'AUTHENTICATED'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">NAME</span>
                    <strong>{user.name}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">EMAIL</span>
                    <strong className="truncate block">{user.email}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">MULTI-TAB SYNC</span>
                    <span className="flex items-center gap-1 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--kairo-primary)]" /> Active
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--kairo-muted)] block text-[10px]">SUPABASE</span>
                    <span className="font-semibold">
                      {supabaseEnv.connected ? 'Connected (.env)' : 'Local Offline'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-pixel text-[10px] font-bold">ENV BACKEND (.env)</span>
                  <span className="px-1.5 py-0.5 text-[10px] border border-[var(--kairo-border-subtle)] rounded-[2px]">
                    {supabaseEnv.connected ? 'ACTIVE' : 'NOT SET'}
                  </span>
                </div>
                <div className="text-[11px] space-y-1 text-[var(--kairo-muted)]">
                  <div className="flex justify-between">
                    <span>VITE_SUPABASE_URL:</span>
                    <span>{supabaseEnv.hasUrl ? 'Configured' : 'Not set'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>VITE_SUPABASE_ANON_KEY:</span>
                    <span>{supabaseEnv.hasKey ? 'Configured' : 'Not set'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                <RetroButton variant="secondary" size="sm" onClick={copySqlSchema}>
                  <Copy className="w-3 h-3" />
                  <span>{copiedSql ? 'SQL Copied' : 'Copy SQL Schema'}</span>
                </RetroButton>

                <div className="flex items-center gap-2">
                  <RetroButton variant="secondary" size="sm" onClick={handleResetToDemo}>
                    Reset Demo
                  </RetroButton>
                  <RetroButton
                    variant="primary"
                    size="sm"
                    onClick={() => setAuthMode('login')}
                  >
                    Switch Account
                  </RetroButton>
                </div>
              </div>
            </div>
          )}

          {authMode === 'login' && (
            <div className="space-y-3">
              <RetroButton
                variant="secondary"
                size="md"
                onClick={handleGoogleOAuth}
                className="w-full"
              >
                <span className="font-pixel text-xs">G</span>
                <span>Continue with Google Demo Profile</span>
              </RetroButton>

              <div className="flex items-center gap-2 text-[10px] text-[var(--kairo-muted)]">
                <div className="flex-1 border-t border-[var(--kairo-border-subtle)]" />
                <span>OR LOCAL OPERATOR SIGN IN</span>
                <div className="flex-1 border-t border-[var(--kairo-border-subtle)]" />
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-2.5">
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Name (optional)</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="KAIRO Operator"
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="operator@kairo.app"
                    required
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full border border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-2 bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]"
                  />
                </div>
                <RetroButton type="submit" variant="accent" size="md" className="w-full">
                  Sign In to KAIRO
                </RetroButton>
              </form>
            </div>
          )}
        </div>
      </RetroWindow>
    </Modal>
  );
}
