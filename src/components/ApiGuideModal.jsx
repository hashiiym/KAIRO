import React, { useState } from 'react';
import RetroWindow from './RetroWindow';
import { sound } from '../utils/audio';
import { Cpu, Copy, Shield, Database, Calendar, Bell, Radio, Sparkles, Tv } from 'lucide-react';
import Modal from './ui/Modal';
import RetroButton from './ui/RetroButton';

const API_LIST = [
  {
    id: 'auth',
    name: '1. User Authentication API',
    provider: 'Supabase Auth',
    icon: <Shield className="w-4 h-4" />,
    purpose:
      'User registration, login, JWT token generation, session refresh, and Google OAuth 2.0 sign-in across desktop & mobile.',
    endpoints: [
      { method: 'POST', path: '/auth/v1/signup', desc: 'Create user with email/password' },
      { method: 'GET', path: '/auth/v1/authorize?provider=google', desc: 'Google OAuth 2.0 flow' },
    ],
    envVars: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
  },
  {
    id: 'realtime',
    name: '2. Real-Time Cloud Database API',
    provider: 'Supabase PostgreSQL & Realtime',
    icon: <Database className="w-4 h-4" />,
    purpose:
      'Bi-directional cloud persistence for tasks, syllabus topics, cached YouTube lecture IDs, and scheduled study dates.',
    endpoints: [
      { method: 'GET', path: '/rest/v1/tasks?select=*', desc: 'Fetch tasks for user' },
      { method: 'GET', path: '/rest/v1/syllabus?select=*', desc: 'Fetch syllabus & classroom data' },
    ],
    envVars: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
  },
  {
    id: 'gcal',
    name: '3. Google Calendar REST API v3',
    provider: 'Google Cloud Platform',
    icon: <Calendar className="w-4 h-4" />,
    purpose:
      'Fetches upcoming Google Calendar events to overlay alongside KAIRO tasks and scheduled [CLASS] topics.',
    endpoints: [
      {
        method: 'GET',
        path: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
        desc: 'List scheduled calendar events',
      },
    ],
    envVars: ['VITE_GOOGLE_CLIENT_ID', 'VITE_GOOGLE_API_KEY'],
  },
  {
    id: 'youtube',
    name: '4. YouTube Data API v3',
    provider: 'Google Cloud / Vercel Serverless (/api/youtube)',
    icon: <Tv className="w-4 h-4" />,
    purpose:
      'Fetch-once lecture search per syllabus topic, cached permanently in video_id and alt_video_ids.',
    endpoints: [{ method: 'POST', path: '/api/youtube', desc: 'Lookup top 3 lecture videos' }],
    envVars: ['YOUTUBE_API_KEY'],
  },
  {
    id: 'ai',
    name: '5. Dual-Engine AI Coach',
    provider: 'Gemini 2.5 Flash + Groq Llama 3.3 (/api/chat)',
    icon: <Sparkles className="w-4 h-4" />,
    purpose:
      'Multi-turn study coach with automatic failover and tool calling for create_task and schedule_topic.',
    endpoints: [{ method: 'POST', path: '/api/chat', desc: 'Dual-engine LLM & tool dispatch' }],
    envVars: ['GEMINI_API_KEY', 'GROQ_API_KEY'],
  },
  {
    id: 'browser',
    name: '6. Notifications & Web Audio',
    provider: 'W3C Browser Native APIs',
    icon: <Bell className="w-4 h-4" />,
    purpose:
      'Desktop task reminders, Focus Pomodoro alerts, Power Nap alarm, and procedural 8-bit sound effects.',
    endpoints: [
      { method: 'JS', path: 'Notification.requestPermission()', desc: 'Desktop notifications' },
      { method: 'JS', path: 'AudioContext.createOscillator()', desc: 'Procedural retro audio' },
    ],
    envVars: ['None (Browser Native)'],
  },
];

export default function ApiGuideModal({ isOpen, onClose }) {
  const [copiedEnv, setCopiedEnv] = useState(false);

  const envContent = `# KAIRO V2.0 — Environment Variables (.env)

# 1. Supabase Cloud Database & Auth
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6...

# 2. Google Calendar API (OAuth 2.0)
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=AIzaSy...

# 3. Server-Side AI & Classroom Lecture APIs
GEMINI_API_KEY=AIzaSy...
GROQ_API_KEY=gsk_...
YOUTUBE_API_KEY=AIzaSy...
`;

  const copyEnv = () => {
    sound.playClick();
    navigator.clipboard.writeText(envContent);
    setCopiedEnv(true);
    setTimeout(() => setCopiedEnv(false), 2000);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-2xl">
      <RetroWindow
        title="SYSTEM ARCHITECTURE & APIS"
        subtitle="KAIRO V2.0"
        onClose={onClose}
        icon="⚡"
      >
        <div className="space-y-4 font-mono text-xs max-h-[72vh] overflow-y-auto pr-1">
          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)]">
            <div className="font-pixel text-[11px] font-bold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[var(--kairo-primary)]" />
              <span>KAIRO PRODUCTION API ARCHITECTURE</span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--kairo-muted)] leading-relaxed">
              Summary of client and serverless integrations powering cloud sync, calendar overlay,
              Classroom video caching, and dual-engine AI.
            </p>
          </div>

          <div className="space-y-3">
            {API_LIST.map((api) => (
              <div
                key={api.id}
                className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2"
              >
                <div className="flex items-center justify-between border-b border-[var(--kairo-border-subtle)] pb-1.5 flex-wrap gap-1">
                  <div className="flex items-center gap-1.5 font-pixel text-xs font-bold">
                    {api.icon}
                    <span>{api.name}</span>
                  </div>
                  <span className="text-[10px] bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] px-1.5 py-0.5 rounded-[2px]">
                    {api.provider}
                  </span>
                </div>

                <p className="text-[11px] text-[var(--kairo-fg)] leading-relaxed">{api.purpose}</p>

                <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] bg-[var(--kairo-surface)] divide-y divide-[var(--kairo-border-subtle)]">
                  {api.endpoints.map((ep, i) => (
                    <div
                      key={i}
                      className="px-2.5 py-1.5 text-[10px] flex items-center justify-between gap-2"
                    >
                      <span className="font-bold px-1.5 py-0.5 bg-[var(--kairo-elevated)] border border-[var(--kairo-border-subtle)] rounded-[2px]">
                        {ep.method}
                      </span>
                      <span className="flex-1 truncate text-[var(--kairo-fg)]">{ep.path}</span>
                      <span className="text-[var(--kairo-muted)] hidden sm:inline shrink-0">
                        {ep.desc}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="text-[10px] text-[var(--kairo-muted)]">
                  <strong>Env:</strong> {api.envVars.join(', ')}
                </div>
              </div>
            ))}
          </div>

          <div className="border border-[var(--kairo-border-subtle)] rounded-[var(--kairo-radius)] p-3 bg-[var(--kairo-elevated)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-pixel text-[10px] font-bold">.ENV TEMPLATE</span>
              <RetroButton variant="secondary" size="xs" onClick={copyEnv}>
                <Copy className="w-3 h-3" />
                <span>{copiedEnv ? 'Copied!' : 'Copy .env'}</span>
              </RetroButton>
            </div>
            <pre className="p-2.5 border border-[var(--kairo-border-strong)] bg-[var(--kairo-term-bg)] text-[var(--kairo-term-fg)] rounded-[var(--kairo-radius)] text-[10px] overflow-x-auto whitespace-pre">
              {envContent}
            </pre>
          </div>

          <div className="flex justify-end">
            <RetroButton variant="primary" size="sm" onClick={onClose}>
              Close
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
