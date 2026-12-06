# KAIRO (V2.0) — Own your time.

A retro minimalist personal productivity and learning workstation combining task management, a multi-view calendar (`Month` / `Week` / `Day`), a fetch-once YouTube Classroom player, an academic syllabus tracker, focus & nap utilities, and a dual-engine **Gemini 2.5 Flash + Groq Llama 3.3 AI Coach**.

---

## ⚡ Tech Stack

- **Frontend**: React 19, Vite 8, Tailwind CSS v4, Lucide Icons
- **Design System**: Tokenized themes (**American Retro** default, **Classic Monochrome**, **Midnight Retro**) with **Comfortable** & **Compact** workspace density modes
- **Typography**: `Press Start 2P` / `Silkscreen` headings, `IBM Plex Mono` workstation controls & metadata, `IBM Plex Sans` for long-form AI responses
- **AI Core (`api/chat.js`)**: Dual-engine `@google/genai` (`gemini-2.5-flash`) + `groq-sdk` (`llama-3.3-70b-versatile`) with 6-turn memory, automatic failover, and `create_task` / `schedule_topic` function calling
- **Classroom Video Engine (`api/youtube.js`)**: YouTube Data API v3 fetch-once lecture lookup cached in `video_id` & `alt_video_ids`
- **Backend & Real-Time Sync**: Supabase (PostgreSQL + Auth + Realtime) + LocalStorage + HTML5 `BroadcastChannel`
- **Calendar**: Google Calendar REST API v3 (OAuth 2.0) & iCal (`.ics`) Parser
- **Audio & Alerts**: Web Audio API procedural 8-bit synthesizer & Browser Notification API

---

## ✨ Key Features

1. **Resizable Workspace (`35:65` Split)** — Task Desk & Calendar Desk side-by-side with a draggable divider, plus focused `Tasks`, `Calendar`, `Classroom`, and `Syllabus` tabs.
2. **Classroom Player & Lobby (`src/CourseDesk.jsx`)** — Subject cards with Learned/Revised progress bars, `[ Resume Class ]` to first unlearned topic, 30:70 lecture split (collapsible drawer on mobile), fetch-once YouTube caching, `< Prev` / `Next >`, `Swap Video`, `Complete & Next`, manual URL binding, and `Auto-Schedule` with live preview.
3. **Calendar Sync & `[CLASS]` Events (`src/components/CalendarDesk.jsx`)** — Scheduled study topics appear directly on calendar dates prioritized above low-priority tasks and link straight to the exact Classroom topic, plus a `+N more` complete daily event modal.
4. **KAIRO AI Terminal (`src/ChatDesk.jsx`)** — Carbon-black terminal with Gemini/Groq engine switcher, safe Markdown + clickable link rendering, multiline composer, retry on error, and live task/topic scheduling actions.
5. **Focus Pomodoro & Power Nap** — Draggable Focus Pomodoro flip clock with ambient White/Rain noise and a distraction-free Power Nap countdown alarm.

---

## 🚀 Getting Started

```bash
npm install
cp .env.example .env
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/) in your browser.

```bash
npm run build
npm run lint
```

---

## ⚙️ Environment Variables (`.env`)

```env
# Supabase Cloud Database & Auth
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6...

# Google Calendar API (OAuth 2.0)
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=AIzaSy...

# Server-Side AI & Classroom Lecture APIs
GEMINI_API_KEY=AIzaSy...
GROQ_API_KEY=gsk_...
YOUTUBE_API_KEY=AIzaSy...
```

---

## 🗄️ Supabase PostgreSQL Database Schema

Run the following SQL in your Supabase SQL Editor to set up the `tasks` and `syllabus` tables with Row Level Security:

```sql
-- ==========================================
-- 1. TASKS TABLE (with User Isolation & RLS)
-- ==========================================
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
);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can insert own tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can update own tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can delete own tasks" ON public.tasks;

CREATE POLICY "Users can select own tasks" ON public.tasks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own tasks" ON public.tasks FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own tasks" ON public.tasks FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own tasks" ON public.tasks FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON public.tasks (user_id);
ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;

-- =============================================
-- 2. SYLLABUS TABLE (Academic Tracker & Classroom with RLS)
-- =============================================
CREATE TABLE IF NOT EXISTS public.syllabus (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  module_name TEXT NOT NULL,
  topic TEXT NOT NULL,
  is_learned BOOLEAN DEFAULT FALSE,
  is_revised BOOLEAN DEFAULT FALSE,
  video_id TEXT,
  alt_video_ids TEXT[],
  scheduled_date DATE,
  sort_order INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.syllabus ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can select own syllabus" ON public.syllabus;
DROP POLICY IF EXISTS "Users can insert own syllabus" ON public.syllabus;
DROP POLICY IF EXISTS "Users can update own syllabus" ON public.syllabus;
DROP POLICY IF EXISTS "Users can delete own syllabus" ON public.syllabus;

CREATE POLICY "Users can select own syllabus" ON public.syllabus FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own syllabus" ON public.syllabus FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own syllabus" ON public.syllabus FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own syllabus" ON public.syllabus FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_syllabus_user_id ON public.syllabus (user_id);
ALTER PUBLICATION supabase_realtime ADD TABLE public.syllabus;
```
