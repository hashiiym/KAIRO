<!-- KAIRO V2.0 | GitHub README | Keep docs/assets beside this file. -->
<div align="center">
  <img src="docs/assets/kairo-banner.png" alt="KAIRO V2.0 — Own your time. A retro-inspired personal workstation." width="100%" />

  <h1>KAIRO // V2.0</h1>
  <p><strong>One workspace. Every task. Every lecture. Every goal.</strong></p>
  <p>A retro-inspired, all-in-one learning and productivity environment built for curious minds.</p>

  <img alt="Version 2.0 development" src="https://img.shields.io/badge/VERSION-2.0%20DEV-F3701E?style=for-the-badge&labelColor=1B1B1B" />
  <img alt="React" src="https://img.shields.io/badge/React-Frontend-4B607F?style=for-the-badge&logo=react&logoColor=E8D8C9&labelColor=1B1B1B" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Cloud%20Sync-4B607F?style=for-the-badge&logo=supabase&logoColor=E8D8C9&labelColor=1B1B1B" />
  <img alt="YouTube" src="https://img.shields.io/badge/YouTube-Classroom-F3701E?style=for-the-badge&logo=youtube&logoColor=E8D8C9&labelColor=1B1B1B" />
  <img alt="Dual-engine AI" src="https://img.shields.io/badge/AI-Dual%20Engine-4B607F?style=for-the-badge&labelColor=1B1B1B" />

  <br />
  <a href="#01--the-workspace">Explore KAIRO</a> · <a href="#02--the-user-guide">User Guide</a> · <a href="#03--run-kairo-locally">Quick Start</a> · <a href="#07--functional-testing">Testing</a> · <a href="#09--contributing">Contribute</a>
</div>

---

```text
 KAIRO SYSTEM / V2.0
 ──────────────────────────────────────────────────────────
 [ PLAN ]       Organize tasks, deadlines and your calendar.
 [ LEARN ]      Turn a syllabus into a personal classroom.
 [ FOCUS ]      Protect your time with focus and rest tools.
 [ CONNECT ]    Ask your AI study coach for the next step.
 ──────────────────────────────────────────────────────────
 > OWN YOUR TIME.
```

## Why KAIRO?

Learning should not mean jumping between a dozen browser tabs, scattered notes, video playlists, to-do lists and calendars. KAIRO brings those workflows into a single desktop-inspired environment.

Originally developed as **RetroCal**, KAIRO V2.0 expands the original task manager into a personal learning workstation. It combines structured YouTube lectures, academic progress, study scheduling, daily planning and contextual AI — all wrapped in a bold retro interface inspired by early desktop operating systems.

**The goal is simple: spend less time organizing your tools and more time doing the work that matters.**

KAIRO is designed as a community-oriented, self-hostable project. An explicit open-source license must still be added before the repository can be represented as formally open source; see [License](#10--license--credits).

> [!IMPORTANT]
> **Branch & Hackathon Extension Status (`feature/sarvam-skill-coach`):**
> KAIRO V2.0 (Workspace, Task Desk, Calendar Desk, Classroom, Syllabus, Module Notes, Habit Desk, Notes Desk, Quick Notes, Spotify Mini-Player prototype, Pomodoro/Nap utilities) was built **prior to the Sarvam AI Year-End Hackathon 2026**.
> On branch `feature/sarvam-skill-coach`, KAIRO extends into **KAIRO Skill Coach (Companion `KAI-01`)** for Track 04 (*Learn a New Skill*).
> **Eligibility note:** Organizer rules regarding extending an existing personal project for Hackathon submission have **not yet been formally confirmed**; see [Hackathon Disclosure & Verification Matrix](#075--kairo--sarvam-ai-skill-coach-hackathon-extension) before treating hackathon eligibility as confirmed.
> **KAIRO Echo hardware endpoints** (`POST /api/echo/transcribe`, `/api/echo/devices`) remain **disabled by default** (`ECHO_ENABLED=false`, `VITE_ECHO_ENABLED=false`).

## 01 / The Workspace

<div align="center">
  <img src="docs/assets/workspace.webp" alt="KAIRO workspace showing task desk, calendar, compact menus and retro cream and slate-blue styling" width="100%" />
  <sub>V2.0 development screenshot · Workspace / Task Desk / Calendar Desk</sub>
</div>

| Desk | What it does |
| :--- | :--- |
| **Workspace** | Tasks and calendar together in a synchronized split view. |
| **Task Desk** | Create, edit, complete, search, filter and organize tasks. |
| **Calendar Desk** | Month, week and day views with tasks, classes and Google Calendar events. |
| **Syllabus Desk** | Track subject, module and topic-level learning and revision progress. |
| **Classroom** | Discover or attach YouTube lectures, navigate topics and resume learning. |
| **KAIRO AI** | Context-aware study coach, lecture links, planning and task/schedule actions. |
| **Focus utilities** | Pomodoro work/break sessions, Nap mode, sounds and reminders. |
| **Appearance** | Retro theme and available density/preferences through the View menu. |

### A design language with character

The interface takes inspiration from vintage Macintosh-style windows and early computer terminals: pixel headings, monospace controls, crisp borders, tactile shadows, subtle desktop texture and a restrained colour system.

| Vintage Cream | Slate Blue | Retro Orange | Carbon Black |
| :---: | :---: | :---: | :---: |
| `#E8D8C9` | `#4B607F` | `#F3701E` | `#1B1B1B` |

The orange accent signals meaningful actions; slate blue establishes hierarchy; warm neutral surfaces keep the workspace calm. Classic monochrome styling remains part of the project's design heritage.

## 02 / The User Guide

### 02.1 — Start here

1. Open the deployed instance supplied by the maintainer, or run KAIRO locally using the instructions below.
2. Select **Sign In** and authenticate with Google if cloud-backed features are configured.
3. Use the current-view dropdown beside **+ New Task** and **KAIRO AI** to switch between desks.
4. Use **File** for import/export and data operations; use **View** for desk navigation, timers, appearance and system preferences.
5. Start by creating a task or importing your syllabus. Cloud synchronization depends on a configured Supabase project and an authenticated session.

### 02.2 — Task Desk / Plan your day

- Select **+ New Task**, enter a title, due date, time, priority and category/tag; fill optional notes and reminders when available.
- Use **All**, **Today**, **Upcoming** and **Overdue** to switch task filters. Search by title, tag or notes and refine results through the tag menu.
- Mark a task complete using its checkbox. Edit or delete tasks using the available task actions. The progress display summarizes completion.
- Use File or the task actions menu for CSV import and JSON export. Download the application's own template when available; check the column headers before importing.
- Back up your data before using any wipe/reset option. These actions can permanently delete records.

<details>
<summary><strong>Example task workflow</strong></summary>

Create `Revise memory management`, set a study date and time, choose `HIGH`, and add a study tag. Open Calendar to view it on the scheduled day, then return to Task Desk and complete it after studying.

</details>

### 02.3 — Calendar Desk / Make time visible

- Open **Calendar** or **Workspace** and choose **Month**, **Week** or **Day**.
- Navigate using the previous/next controls, or select **Today**.
- Use **Google Sync** and authorize the calendar connection when prompted. External events are overlaid alongside local tasks; they are not necessarily editable or pushed back to Google.
- Scheduled syllabus topics appear as **[CLASS]** events. High-priority tasks and classes should remain visible ahead of low-priority items.
- Select a class event to open its exact topic in Classroom. Use the task or event detail controls to inspect truncated titles.

Google account sign-in and authorization to access a calendar may be separate operations. A demo event or cached event is not proof that a live calendar connection is active.

### 02.4 — Syllabus Desk / Turn a syllabus into a roadmap

KAIRO organizes academic work as **Subject → Module → Topic**.

1. Open **Syllabus** and use the existing entry/import controls to add your curriculum.
2. For bulk import, use the syllabus CSV template or the format required by the current importer.
3. Mark topics **[LRN]** (learned) and **[REV]** (revised) independently. Both are stored as separate progress flags.
4. Review subject progress and switch to Classroom when you are ready to study.
5. Export a backup before major changes or replacing a syllabus.

A conceptual syllabus CSV example is shown below. Confirm the actual importer headers and requirements first; this is not a verified drop-in import template.

```csv
subject,module_name,topic
Operating Systems,Memory Management,Multi-Level Paging
Operating Systems,Memory Management,Page Replacement Algorithms
Database Systems,Transactions,ACID Properties
```

### 02.5 — Classroom / Your personal lecture environment

<div align="center">
  <img src="docs/assets/classroom.webp" alt="KAIRO Classroom development view with topic outline, lecture area, video controls and an API permission error" width="100%" />
  <sub>V2.0 development screenshot · Actual error state shown; live playback is not yet certified.</sub>
</div>

Classroom is the heart of KAIRO. Your syllabus becomes a structured lecture library, with course progress and navigation built around YouTube's embedded player.

**From the course lobby:**

1. Select **Classroom** from the view dropdown.
2. Choose a subject card. Each course shows learned and revised progress and the next unlearned topic.
3. Click **Resume Class** to open the first unlearned topic, or select a specific topic from the module outline.
4. KAIRO checks for a cached `video_id`. If none exists, the auto-fetch flow requests matching engineering lectures from its YouTube search endpoint.
5. Press Play inside the embedded YouTube player. Playback depends on video availability, embedding permissions and network/browser support.

| Player control | Purpose |
| :--- | :--- |
| **Prev / Next** | Move through the ordered course topics. |
| **Complete & Next** | Mark the active topic learned and advance. |
| **Swap Video** | Cycle through cached alternative lecture IDs, when available. |
| **Video Settings → Paste YouTube URL** | Override the selected lecture with a valid `youtube.com/watch?v=...` or `youtu.be/...` link. |
| **Retry Auto-Fetch** | Retry lecture search when no video is loaded. |
| **[LRN] / [REV]** | Track learning and revision status in the topic outline. |
| **Auto-Schedule** | Assign dates to the remaining course topics. |
| **Lobby** | Return to the course collection. |

**Fetch-once caching:** a successful search stores the selected YouTube ID and alternative IDs in the syllabus record. Revisiting a cached topic should reuse those IDs rather than consume another search request. This is metadata caching, not downloading or hosting YouTube videos. A manual override or swap updates the saved selection.

If automatic discovery fails, use **Paste YouTube URL**. For basic playback testing, try Google's IFrame sample video:

```text
https://www.youtube.com/watch?v=M7lc1UVf-VE
```

The YouTube Data API key is needed for **search**, not for ordinary embedding of a valid video ID. Manual playback may therefore still work when automatic search fails.

### 02.6 — Auto-Schedule / Turn topics into classes

1. Open a subject in Classroom and select **Auto-Schedule**.
2. Choose a start date (default: today) and topics per day (default: two).
3. Review your dates where the interface offers a preview. The scheduling operation assigns dates to unlearned topics in their `sort_order`.
4. Open Calendar and select the newly scheduled **[CLASS]** event.
5. Change or clear an individual date using its topic-row scheduling control.

For example, five unlearned topics scheduled two per day starting on Monday would occupy Monday (two), Tuesday (two) and Wednesday (one). The scheduled date belongs to the syllabus record; it should not create a duplicate task. Check existing dates before running auto-schedule again, because it may overwrite the previous plan.

### 02.7 — KAIRO AI / Your contextual study coach

Open **KAIRO AI** beside New Task. Select the preferred engine in the terminal header:

| Engine | V2 configured model (per development specification) |
| :--- | :--- |
| Gemini | `gemini-2.5-flash` |
| Groq | `llama-3.3-70b-versatile` |

These are the project's configured IDs, not a guarantee of continued provider availability. The backend is designed to fall back to the other engine on eligible API failures, returning provider metadata such as `usedProvider` and `fallbackTriggered`.

**Try these prompts:**

```text
> How much of my syllabus have I completed?
> Which Operating Systems topic should I learn next?
> Share the cached lecture link for Multi-Level Paging.
> Create a high-priority task to revise databases tomorrow at 6 PM.
> Schedule Page Replacement Algorithms for next Monday.
> Help me plan my next seven days of study.
```

The AI receives compact context: pending tasks in the next seven days, per-subject learned/revised counts and a limited selection of upcoming topics with scheduled dates and cached video links. Recent messages are included for multi-turn conversation; it is not unlimited or durable AI memory. The exact history length should follow the implementation.

Supported tool actions:

- `create_task` — creates a task with title, date, time, priority and tag.
- `schedule_topic` — sets the scheduled date for a matching syllabus topic.

A generated response is not proof of a database write. Verify task creation in Task Desk and scheduling in Calendar or Classroom. Do not send secrets or sensitive personal information to the AI; conversation and selected task/syllabus context may be transmitted to the configured providers.

### 02.8 — Focus, rest and personalization

Open **View** to access the available utilities without cluttering the global toolbar.

- **Pomodoro:** start, pause, resume or reset a focus session. The original defaults are 25 minutes of work, 5 minutes of short break and 15 minutes of long break; customize them where supported.
- **Nap mode:** start a rest timer and return to the workspace afterward.
- **Sound:** enable or mute retro audio effects.
- **Notifications:** grant browser permission if you want reminders. Delivery while the app is closed depends on the actual browser and service-worker implementation.
- **Appearance:** switch between available themes and density options if implemented. Preferences should persist locally.

### 02.9 — A complete study session

```text
IMPORT SYLLABUS → AUTO-SCHEDULE → OPEN [CLASS] → WATCH LECTURE
      → COMPLETE & NEXT → REVISE → CHECK PROGRESS → PLAN WITH AI
```

KAIRO's value comes from connecting these steps rather than using each desk in isolation.

## 03 / Run KAIRO locally

### Requirements

- Git, a Node.js version compatible with the checked-out Vite release (prefer a supported LTS), and npm.
- A modern browser and internet access for YouTube and cloud integrations.
- A Supabase project for authenticated cloud data.
- Google Cloud and AI provider credentials for optional integrations.

### Clone and install

```bash
git clone https://github.com/hashiiym/retrocal.git
cd retrocal
# Check out the branch/tag containing the V2 implementation before continuing.
git branch -a
npm install
```

The repository may retain the original `retrocal` name even though the application is branded KAIRO. At the time this guide was assembled, the V2 feature branch was not available on the remote; publish or check out the actual V2 branch before using this guide to run V2. If a compatible lockfile is committed, `npm ci` is an alternative for reproducible installs.

### Environment setup

Copy the checked-out branch's `.env.example` to `.env` (or the local env file specified by that branch), then configure the values below. On Windows PowerShell, use `Copy-Item .env.example .env` if the template exists.

```dotenv
# Public browser configuration (protect data using RLS)
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
VITE_GOOGLE_CLIENT_ID=your-oauth-client-id.apps.googleusercontent.com
VITE_GOOGLE_API_KEY=your-restricted-browser-api-key

# Private server configuration — never prefix with VITE_
GEMINI_API_KEY=your-gemini-key
GROQ_API_KEY=your-groq-key
YOUTUBE_API_KEY=your-youtube-data-api-key

# Optional Spotify Mini-Player (OAuth 2.0 PKCE — live controls disabled by default)
VITE_SPOTIFY_CLIENT_ID=your-spotify-client-id
VITE_SPOTIFY_REDIRECT_URI=http://127.0.0.1:5173/spotify-callback
VITE_SPOTIFY_POLICY_CONFIRMED=false
```

The `VITE_` names above come from the repository's V1 `.env.example`; the three server variables are from the V2 specification. Confirm that the current branch uses these names. Never expose server secrets or a Supabase service-role key to the frontend, commit a populated `.env`, or paste credentials into issue reports.

### Start the development environment

```bash
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). Use the configured local serverless middleware or Vercel's development environment to exercise `/api/youtube` and `/api/chat`:

```bash
npx vercel dev
```

Vite alone can serve the interface, but it will only handle serverless routes if the project explicitly configures middleware or a proxy. The V1 repository includes middleware for `/api/chat`; verify that the V2 checkout also supports `/api/youtube` locally. Use the terminal's actual URL, not an assumed port.

### Build and lint

```bash
npm run lint
npm run build
npm run lint
```

`npm run preview` previews the frontend build; it is not a substitute for running production serverless functions. The commands above are present in the original repository's `package.json`; confirm them in the V2 branch.

## 04 / Configure services

| Service | Configuration | Why |
| :--- | :--- | :--- |
| [Supabase](https://supabase.com/dashboard) | Project URL, public anon key, tables, RLS, Auth | User-specific tasks and syllabus data |
| [Google Cloud Console](https://console.cloud.google.com/) | OAuth consent, authorized origins/redirects and Calendar API | Google sign-in/calendar access |
| [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) | Enable the API in the correct project; create a server-restricted key where practical | Lecture search |
| [Google AI Studio](https://aistudio.google.com/) | Gemini API key and model access | Primary AI engine |
| [Groq Console](https://console.groq.com/) | Groq API key and model access | Secondary AI engine |
| [Vercel](https://vercel.com/) | Project and environment variables | Hosting and serverless endpoints |

### Supabase data model

Use the repository's migration/setup instructions first. The V1 README provides the original table definitions and user-isolation policies. The V2 syllabus model extends those records with cached video metadata and a scheduled date.

| Table | Fields |
| :--- | :--- |
| `tasks` | `id`, `user_id`, `title`, `completed`, `date`, `time`, `priority`, `tag`, `notes`, `reminder`, `createdAt` (V1 baseline) |
| `syllabus` | `id`, `user_id`, `subject`, `module_name`, `topic`, `is_learned`, `is_revised`, `created_at` (V1 baseline) |
| `syllabus` V2 additions | `video_id` (text), `alt_video_ids` (text array), `sort_order` (integer), `scheduled_date` (date) |

For an existing V1 database, the following is an **illustrative additive migration** matching the supplied V2 spec. Check the actual branch migrations and back up the database before running it. Do not run it blindly against a fresh database or overwrite existing order values.

```sql
alter table public.syllabus
  add column if not exists video_id text,
  add column if not exists alt_video_ids text[] default '{}',
  add column if not exists sort_order integer,
  add column if not exists scheduled_date date;
```

Ensure existing topics have meaningful ordering values using the project's import/migration logic before auto-scheduling. Do not assign arbitrary ordering to existing modules/topics.

Enable Row Level Security on both tables. Authenticated select/delete policies must restrict rows to `auth.uid() = user_id`; insert policies require `WITH CHECK`, and update policies require both `USING` and `WITH CHECK`. Configure Supabase Realtime publication if the application uses it. Never weaken these policies to fix a UI or synchronization problem.

### Google authentication and Calendar

Configure Google as an authentication provider in Supabase Auth, using the correct Google OAuth client and the Supabase callback URL. Add the actual local and deployed URLs to the appropriate allowed redirect/origin settings. Configure the Google Calendar API and request only the scopes the app requires. If the Google OAuth consent screen is in testing mode, add permitted test users as necessary. Treat the Google OAuth client secret as private.

### YouTube automatic discovery

Enable YouTube Data API v3 in the Google Cloud project that owns `YOUTUBE_API_KEY`. Configure key restrictions for the server environment rather than relying on browser referrer restrictions for a server-side request. Keep the key out of frontend code. Use `type=video` and prefer `videoEmbeddable=true` in search, but note that playback can still fail for restricted, removed or unavailable videos.

### AI configuration

Configure both provider keys on the server, confirm that the configured models exist and are accessible for your account, and verify that both support the project's tools. Missing access to either provider reduces failover reliability. Tool execution should be validated and scoped to the current authenticated user; avoid duplicate writes when retrying or switching engines.

## 05 / Architecture & technology

```mermaid
flowchart TD
    U[User] --> R[React / KAIRO Workspace]
    R --> T[Task and Calendar Desks]
    R --> S[Syllabus and Classroom]
    R --> C[AI Terminal]
    T <--> DB[(Supabase tasks and syllabus)]
    S <--> DB
    T --> GC[Google Calendar]
    S -->|Uncached topic| Y[api/youtube.js]
    Y --> YT[YouTube Data API v3]
    S -->|Cached or selected video ID| P[YouTube IFrame Player]
    C --> A[api/chat.js]
    A --> G[Gemini]
    A --> L[Groq]
    G -.->|Provider fallback| L
    L -.->|Provider fallback| G
    A -->|Structured action result| R
```

The V2 design uses the same syllabus records for progress, video selection and scheduled classes. The Calendar reads those dates, while AI actions flow through the application to update user-owned data. This is an architectural overview, not a security audit.

<div align="center">
  <img alt="React" src="https://img.shields.io/badge/React-1B1B1B?style=flat-square&logo=react&logoColor=E8D8C9" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-1B1B1B?style=flat-square&logo=vite&logoColor=E8D8C9" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-1B1B1B?style=flat-square&logo=tailwindcss&logoColor=E8D8C9" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-1B1B1B?style=flat-square&logo=supabase&logoColor=E8D8C9" />
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-1B1B1B?style=flat-square&logo=vercel&logoColor=E8D8C9" />
  <img alt="Google Gemini" src="https://img.shields.io/badge/Gemini-4B607F?style=flat-square&logo=googlegemini&logoColor=E8D8C9" />
  <img alt="Groq" src="https://img.shields.io/badge/Groq-4B607F?style=flat-square" />
  <img alt="YouTube" src="https://img.shields.io/badge/YouTube-F3701E?style=flat-square&logo=youtube&logoColor=1B1B1B" />
</div>

**Frontend:** React, Vite, Tailwind CSS, Lucide icons and CSS design tokens. **Data:** Supabase/PostgreSQL, authentication and realtime sync where configured. **AI:** `@google/genai`, `groq-sdk`, structured tool calls. **Video:** YouTube Data API v3 search and IFrame embedding. **Utilities:** browser notifications, Web Audio and local persistence as supported by the implementation.

### Architecture, Pre-Existing vs. Hackathon Breakdown & File Map

#### Pre-Existing KAIRO Features vs. Sarvam AI Hackathon Additions

| Feature Area | Origin | Current Verification Status |
| :--- | :--- | :--- |
| **Workspace, Task Desk & Task Plans** | Pre-hackathon KAIRO | Verified locally & with Supabase RLS (`tasks`, `task_series`) |
| **Calendar Desk, `[C]` / `[S]` / `[G]` Sync** | Pre-hackathon KAIRO | Verified locally & tested (45-test suite covers calendar projection & writes) |
| **Classroom, Syllabus & Module Notes** | Pre-hackathon KAIRO | Decoupled `classroom`/`syllabus` + `module_notes`; live YouTube Data API search still depends on `YOUTUBE_API_KEY` |
| **Habit Desk, Notes Desk & Quick Notes** | Pre-hackathon KAIRO | Verified locally (`habits`, `habit_logs`, `notes`) |
| **Spotify Mini-Player (`View → Music`)** | Pre-hackathon KAIRO | Prototype UI enabled by default; live API controls gated on `VITE_SPOTIFY_POLICY_CONFIRMED=true` |
| **KAIRO Echo Backend (`/api/echo/*`)** | Pre-hackathon KAIRO | **Disabled** (`ECHO_ENABLED=false`, `VITE_ECHO_ENABLED=false`) until hardware readiness |
| **Skill Coach Core (`api/skill-coach.js`, `chatStore.js`)** | Hackathon (Phase 1) | Unit-tested & UI-verified (`SARVAM_MOCK_MODE=true`); live `sarvam-105b` Preview test pending |
| **Document AI Syllabus Extractor (`api/doc-ai/*`, `pdfClient.js`)** | Hackathon (Phase 2) | Unit-tested & UI-verified in mock mode (PDF validation, <=5p slicing, duplicate guard); live Parse Preview test pending |
| **Multilingual Voice (`api/sarvam/stt.js`, `useVoiceRecorder.js`)** | Hackathon (Phase 3) | **Live-verified** with 1 real English clip on `saaras:v4` (`1` credit / `₹0.0327` INR in `sarvam_usage_ledger`); ML/codemix live test pending |
| **Interactive Quizzes & Weakness Analytics (`skillCoachAnalytics.js`)** | Hackathon (Phase 4) | Unit-tested (HMAC answer key, deterministic scoring) & UI-verified in mock mode; live `sarvam-105b` quiz test pending |
| **Personalized Learning Plans (`learningPlanScheduler.js`)** | Hackathon (Phase 5) | Unit-tested & UI-verified (conflict checks, atomic `create_sarvam_learning_plan` RPC verified in DB audit); live `sarvam-105b` test pending |
| **KAI-01 Animated Companion (`src/components/kai/*`)** | Hackathon (Phase 6–7) | 100% local SVG + CSS (`KaiCompanionSvg`, `KaiFloatingCompanion`), `prefers-reduced-motion`, shared `chatStore`, 0 API calls for animation |

### Project map (`feature/sarvam-skill-coach`)

```text
retrocal/                     # repository name; application brand is KAIRO
├── api/                      # 10 Vercel serverless endpoints (<=12 Hobby limit; _* are helpers)
│   ├── chat.js               # Legacy Gemini / Groq terminal endpoint
│   ├── skill-coach.js        # Sarvam 105B tutor, quiz & learning-plan endpoint
│   ├── youtube.js            # Classroom lecture discovery endpoint
│   ├── doc-ai/{jobs,organize,import}.js  # Async Document AI & idempotent Classroom import
│   ├── sarvam/stt.js         # Authenticated Saaras Speech-to-Text multipart endpoint
│   ├── echo/{devices,transcribe}.js      # Hardware standby (disabled when ECHO_ENABLED=false)
│   └── notes/analyze.js      # On-demand note extraction
├── src/
│   ├── App.jsx               # Shell, shared chatStore mount, lazy desk code-splitting
│   ├── ChatDesk.jsx          # Unified KAIRO AI & Sarvam Skill Coach terminal
│   ├── CourseDesk.jsx        # Decoupled Classroom lobby & YouTube player (+ Ask KAI)
│   ├── components/kai/       # KAI-01 SVG companion, floating roamer & compact shared panel
│   ├── utils/                # chatStore, learningPlanScheduler, skillCoachAnalytics, pdfClient
│   └── ...                   # TaskDesk, CalendarDesk, SyllabusDesk, HabitDesk, NotesDesk
├── supabase/migrations/      # Strict execution order documented in Section 04 / 07.5
└── tests/                    # Node test suites (45 unit & security tests)
```

### Vercel Serverless Limits & Environment Matrix

- **Function count:** `10` HTTP endpoints inside `api/` (helper modules prefixed with `_` are not deployed as standalone functions), compatible with Vercel Hobby's 12-function cap.
- **Timeouts (`vercel.json`):** `25s–30s` `maxDuration` configured on `/api/skill-coach`, `/api/doc-ai/*`, `/api/sarvam/stt`, `/api/echo/transcribe`, and `/api/notes/analyze`.
- **Payload bounds:** Client/server caps enforce `<= 3.5 MB` (max 5 pages per extraction via `pdf-lib` client slicer) and `<= 2.5 MB` audio (`<= 20s`) to stay well inside Vercel's 4.5 MB request body ceiling.
- **Supabase Migration Execution Order (Important for Fresh Installs):**
  Because `20261225_99_audit_corrective.sql` and `20261225_sarvam_phase2..5.sql` sort alphabetically *before* `20261225_sarvam_skill_coach.sql`, apply migrations **strictly in dependency order**:
  1. `20261209_create_module_notes.sql`
  2. `20261213_create_habits.sql`
  3. `20261223_smart_plans_notes_echo.sql`
  4. `20261225_sarvam_skill_coach.sql` *(base budget, ledger, learning profile, chat state tables)*
  5. `20261225_sarvam_phase2_doc_ai.sql`
  6. `20261225_sarvam_phase3_stt.sql`
  7. `20261225_sarvam_phase4_coach.sql`
  8. `20261225_sarvam_phase5_plans.sql`
  9. `20261225_99_audit_corrective.sql` *(canonical 9-arg RPCs, role REVOKEs, owner triggers)*

### API contracts (V2 specification)

| Endpoint | Request | Expected behavior |
| :--- | :--- | :--- |
| `POST /api/youtube` | `{ subject, topic }` | Return up to three lecture candidates containing `videoId`, `title`, `channelTitle`; handle missing keys and service errors. |
| `POST /api/chat` | `{ messages, contextData, preferredProvider }` | Return a conversational reply and/or structured supported action, with provider/fallback metadata. |

These endpoints must not expose private credentials or raw stack traces. Exact response envelopes should be verified against the checked-out source.

## 06 / Deploy on Vercel

1. Push the tested V2 branch to GitHub and import the repository into Vercel.
2. Select the branch you intend to deploy and the project's Vite configuration. The build command is normally `npm run build` and the output directory is normally `dist`; confirm your checkout.
3. Configure the environment variables for the desired Vercel environments (Development, Preview, Production). Keep secrets server-side.
4. Configure the actual Vercel domain in the Google OAuth and Supabase redirect settings. Restrict API keys to their intended use.
5. Deploy a preview first, then run the functional checks below before promoting it to production.

A Vercel preview deployment is useful for catching serverless routing, OAuth and environment differences that may not appear under a frontend-only local server.

## 07 / Functional testing

### Isolated Classroom test lab

This documentation bundle includes `public/kairo-classroom-demo.html`, an optional standalone test page. It uses real YouTube embeds and can call the same-origin KAIRO search endpoint. Its local demo cache/progress is separate from production Supabase records.

Place the file in `public/`, start the local development server, and navigate to `/kairo-classroom-demo.html` on the server's actual origin. Do not open it directly from the filesystem. Use an API-capable local server when testing auto-fetch. The demo has not been certified through live playback in the current environment.

### Release checklist

Mark a check only after observing the real result, not merely a rendered UI or a success message.

- [ ] Google sign-in, sign-out and session restoration.
- [ ] Task creation, editing, completion, filtering, import/export and persistence after refresh.
- [ ] Month/week/day calendar navigation and live Google Calendar authorization/sync.
- [ ] Syllabus import, learned/revised progress and ownership isolation across users.
- [ ] Known YouTube video plays in the embedded player; manual URL override works.
- [ ] Uncached lecture search returns real results; cached revisit avoids another search.
- [ ] Alternative video switching, previous/next and Complete & Next persist correctly.
- [ ] Auto-scheduling, manual date changes/clearing and exact-topic Calendar navigation.
- [ ] Gemini and Groq respond independently; failover reports the actual engine.
- [ ] AI task creation and topic scheduling persist exactly once; links open safely.
- [ ] Pomodoro, Nap, sound and permitted notifications behave correctly.
- [ ] Desktop/mobile layout, keyboard navigation, theme persistence and production build.

### Troubleshooting

| Symptom | What to check |
| :--- | :--- |
| `Permission denied on the service.` | Inspect `/api/youtube` response and server logs. Verify API enablement, key project, server restrictions, quota and credentials. The exact current root cause is not confirmed. |
| Manual URL plays but auto-fetch fails | Focus on Data API search configuration; playback does not require the search key. |
| Video loads but cannot be played | Try a known embeddable video. Check video availability, embedding restrictions, network/browser settings and iframe policy. |
| Player error 153 | Serve the page via HTTP(S) and check the embed's client/referrer identification. |
| `/api/youtube` returns 404 or HTML | Confirm the V2 API file exists and the local server is configured to handle serverless routes. |
| No persistence after refresh | Verify the active user, Supabase config, RLS, the table schema and actual write responses. |
| Google Calendar appears disconnected | Check Calendar authorization, API enablement, scopes and redirect/origin configuration. |
| AI reports rate limit or access error | Verify keys, model access, usage limits and the other provider's configuration. |
| Blank or broken UI after updates | Check browser console, installed dependencies and the frontend build output. |
| Spotify shows `Live Controls Disabled (Prototype)` | Expected by default until Spotify Developer Policy compatibility with YouTube Classroom is confirmed (`VITE_SPOTIFY_POLICY_CONFIRMED=true`). Use the **Open Spotify** launcher. |
| Spotify shows `Open Spotify and start playing a song.` (`404`) | No active Spotify Connect device is running. Start playback inside an official Spotify app on desktop, web, or mobile first. |
| Spotify `403` / Premium error | Remote Web API playback controls (`/me/player/*`) require an active **Spotify Premium** subscription and, in Spotify Development Mode, an allowlisted test user in the Spotify Developer Dashboard. |
| Spotify `429` rate limit | Polling pauses automatically for the `Retry-After` window before resuming. |

### Optional Spotify Mini-Player (V2.1)

KAIRO includes a floating, draggable retro `MUSIC` utility accessible via **View → Music**.

- **Policy Gate (Default Disabled / Prototype Mode):** Because Spotify's Developer Policy prohibits creating a service integrated with streams or content from another service (such as KAIRO's embedded YouTube Classroom) and restricts commercial/multi-user Streaming SDAs without prior approval, live Spotify Web API playback controls are **disabled by default** (`VITE_SPOTIFY_POLICY_CONFIRMED=false`). Out of the box, the widget opens as a clearly labelled draggable UI prototype with an external **Open Spotify** launcher.
- **OAuth 2.0 PKCE Setup (when policy-permitted):**
  1. Create an app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and register the standardized `/spotify-callback` redirect URI (local dev: `http://127.0.0.1:5173/spotify-callback`; Vercel production: `https://openkairo.vercel.app/spotify-callback`).
  2. Set `VITE_SPOTIFY_CLIENT_ID`, `VITE_SPOTIFY_REDIRECT_URI` (in `.env.local` for local dev and Vercel Environment Variables for production, followed by a redeploy), and (only after confirming Spotify Developer Policy compliance for your deployment) `VITE_SPOTIFY_POLICY_CONFIRMED=true`. Never expose any Spotify client secret in frontend code.
  3. Only three scopes are requested: `user-read-playback-state`, `user-read-currently-playing`, `user-modify-playback-state`.
- **Development-Mode Limitations:** Apps in Spotify Development Mode require **Spotify Premium** for playback commands and are limited to explicitly allowlisted dashboard users until approved for Extended Quota Mode. Separation of playback devices does not exempt an app from Spotify Developer Policy restrictions.

### Smart Task Scheduling, Plan Analytics & Notes Desk (V2.2)

- **Smart Task Modal (`Single Task`, `Recurring`, `Task Plan`):**
  - **Single Task** preserves the standard task creation and editing workflow.
  - **Recurring Tasks** schedule repeating activities (daily, selected weekdays, weekly, monthly with short-month/leap-year clamping, every N days/weeks, or custom) with an editable preview (bounded to 120 occurrences).
  - **Task Plans** divide long-term roadmaps into sequential milestones across preferred weekdays/intervals with deadline feasibility warnings, conflict alerts, and editable previews.
- **Plan Management & Deterministic Analytics:** Open **Tasks → Task Plans** to track active/completed/archived plans, apply scoped edits (`This occurrence only`, `This & future`, `All unfinished`), preview **Smart Rescheduling** (keep, single, shift remaining, or redistribute before deadline) preserving completed history, and inspect deterministic SVGs (planned vs. actual curve, weekly completions, on-time rate) with optional on-demand AI insights.
- **Unified Notes Desk & Floating Quick Notes:** Access **Notes Desk** from the Workspace selector (with `[TEXT]` and `[ECHO]` badges, pinning, archiving, debounced auto-save, offline draft preservation, manual Convert to Task, and optional AI action extraction via `POST /api/notes/analyze`) and toggle **View → Quick Notes** for a draggable desktop window / mobile bottom sheet synced to the same `notes` table.

### 07.5 / KAIRO × Sarvam AI Skill Coach (Hackathon Extension)

- **Default Safe Mock Mode (`SARVAM_MOCK_MODE=true`):** Keeps development, automated tests, and initial Vercel Preview deployments at **0 live credits**. Switching to live mode requires setting `SARVAM_MOCK_MODE=false` alongside server-only `SARVAM_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SARVAM_QUIZ_SECRET`.
- **Fail-Closed Budget Protection:** Live Sarvam requests always require authenticated Supabase sessions (`401` otherwise) and persistent atomic Postgres credit reservation (`reserve_sarvam_credits` / `finalize_sarvam_credits`), preserving the **400-credit protected reserve** out of the 1,000-credit allocation (`599` spendable remaining after `1` live STT test) and failing closed (`503`) if persistent accounting is unavailable.
- **Bundle & Performance Optimization:** Secondary desks (`CourseDesk`, `HabitDesk`, `NotesDesk`), `ChatDesk`, `pdf-lib` (`vendor-pdf`, loaded on demand only when attaching PDFs), `supabase`, `react`, `date-fns`, and `lucide-react` are split cleanly in `vite.config.js` (`index` main entry reduced from `1,025.44 kB` to `402.39 kB` / `102.95 kB` gzip).

### KAIRO Echo — Transcript-First Voice Hardware Backend (Hardware Standby)

KAIRO prepares a transcript-first ingestion API for the upcoming ESP32-C3 + INMP441 portable recorder without permanently storing MP3/WAV audio in Supabase.

- **Default Standby State:** KAIRO Echo hardware endpoints (`POST /api/echo/transcribe`, `/api/echo/devices`) and pairing actions are **disabled by default** (`VITE_ECHO_ENABLED=false`, `ECHO_ENABLED=false`) until physical hardware is ready. Manual Notes Desk, Quick Notes, and Task Plans work independently without Echo.
- **Database Setup:** Apply `supabase/migrations/20261223_smart_plans_notes_echo.sql` in the Supabase SQL Editor before using cloud Task Plans, Notes Desk, or Echo Device pairing. Never expose `SUPABASE_SERVICE_ROLE_KEY` in frontend code or `VITE_*` variables.
- **Server Environment Variables:** Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, and optionally `GROQ_ECHO_MODEL=whisper-large-v3-turbo`, `ECHO_MAX_BYTES=3500000` (under Vercel's 4.5 MB request body ceiling), `ECHO_MAX_DURATION_SEC=65`, `ECHO_MAX_REQUESTS_PER_MIN=15`. Set `VITE_ECHO_ENABLED=true` and `ECHO_ENABLED=true` when connecting hardware.
- **Groq Retention & Limits:** Audio buffers are held strictly in volatile memory during transcription (`POST /api/echo/transcribe` using `whisper-large-v3-turbo`, preserving English, Malayalam, and mixed speech) and discarded immediately once the verified `notes` row is stored in Supabase. Review Groq Cloud API data-retention settings in the Groq Console; free-tier inference enforces ~25 MB file limits and RPM/RPD quotas.
- **Audio Contract (ESP32 Firmware):** Upload 16 kHz, 16-bit, Mono PCM WAV (<= 60s recommended) via `POST /api/echo/transcribe` with `Authorization: Bearer kairo_echo_<token>` and a stable `x-capture-id` (or multipart `capture_id` + `file` fields). Devices only delete local MicroSD WAV files upon HTTP `200`/`201` with `"status": "saved"`. See **Notes Desk → Echo Devices** for credential rotation, revocation, live API docs, and the built-in browser WAV upload simulator (physical ESP32 hardware has not been tested in this release).

### Project status / roadmap

| Milestone | Status in the supplied V2 development context |
| :--- | :--- |
| Retro rebranding and simplified navigation | Visible in local screenshots |
| Task, calendar and course/AI interfaces | Visible in development screenshots or documented specification |
| YouTube lecture discovery | Permission error observed; needs live validation |
| Embedded playback, cloud persistence and AI fallback | End-to-end verification pending |
| Public V2 branch/release and license | Confirm publication and add an explicit license |

Future contributions are welcome around reliability, accessibility, responsive layouts, study workflows and documentation. Proposed ideas should not be advertised as shipped until implemented and tested.

## 08 / Privacy, security & responsible use

- Sign in only to a trusted KAIRO instance; self-hosters control their own configuration and data handling.
- Keep Supabase RLS enabled and never place provider secrets or service-role keys in browser bundles.
- Validate AI tool arguments and user ownership before mutations; verify returned action results and prevent duplicate writes during fallback.
- Treat AI output as assistance rather than authoritative academic information. Context may be sent to Gemini or Groq when used.
- YouTube and Google Calendar are external services with their own policies. KAIRO embeds videos and caches IDs; it does not grant rights to download or redistribute third-party lectures.
- Use browser notification and calendar permissions deliberately; export your data before destructive actions.
- Do not include private task records, API keys, tokens or account screenshots when filing public issues.

## 09 / Contributing

KAIRO is being developed with a community-minded approach. Contributions can include bug reports, accessibility improvements, UI polish, documentation, reliable video integration and new learning workflows.

1. Check [existing issues](https://github.com/hashiiym/retrocal/issues) before opening a new one.
2. Fork the repository (if permitted), clone it and start from the appropriate development branch.
3. Create a focused branch, such as `fix/classroom-playback` or `docs/user-guide`.
4. Make small changes, preserve the retro identity and avoid unrelated rewrites.
5. Run lint/build and manually test the affected workflow. Include screenshots for UI changes and redacted logs for API errors.
6. Open a pull request describing the problem, changes, verification steps and any remaining limitations.

```bash
git switch -c fix/classroom-playback
# Make your changes and test them.
npm run lint
npm run build
git add .
git commit -m "fix: improve classroom playback"
git push -u origin fix/classroom-playback
```

A useful bug report includes the branch/commit, browser, steps to reproduce, expected vs. actual behavior and sanitized diagnostics.

## 10 / License & credits

**Created by [Muhammed Hashim CH (@hashiiym)](https://github.com/hashiiym).**

The project was conceived as a personal productivity and academic learning environment and is evolving from RetroCal into KAIRO.

**License status:** No `LICENSE` or `LICENSE.md` was found in the published main branch when this guide was assembled. Check the V2 checkout and choose an explicit OSI-approved license (for example, MIT) if you own the relevant rights and want to permit open-source reuse. Do not assume a public repository alone grants permission to modify or redistribute its contents. Add the license file and update this section when decided.

Built with and grateful to the React, Vite, Supabase and broader developer communities, and the services that power video, calendar and AI integrations. KAIRO is an independent project and is not affiliated with or endorsed by those providers.

---

<div align="center">
  <img src="docs/assets/kairo-emblem.png" alt="KAIRO pixel emblem" width="72" />
  <h3>PLAN. LEARN. FOCUS. REPEAT.</h3>
  <p><strong>Own your time.</strong></p>
  <p>If KAIRO helps you build a better learning routine, consider starring the repository and sharing your feedback.</p>
  <sub>END OF TRANSMISSION // KAIRO V2.0</sub>
</div>
