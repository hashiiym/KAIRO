<div align="center">
  <img src="docs/assets/kairo-banner.png" alt="KAIRO — Own your time" width="100%" />

  <h1>KAIRO // SKILL COACH</h1>
  <p><strong>Your syllabus. Your language. Your pace.</strong></p>
  <p>A multilingual, retro-inspired learning workstation that turns AI guidance into real study progress.</p>

  <img alt="Version" src="https://img.shields.io/badge/KAIRO-V2.0-F3701E?style=for-the-badge&labelColor=1B1B1B" />
  <img alt="Sarvam AI" src="https://img.shields.io/badge/AI-Sarvam-4B607F?style=for-the-badge&labelColor=1B1B1B" />
  <img alt="React" src="https://img.shields.io/badge/React-Frontend-4B607F?style=for-the-badge&logo=react&logoColor=E8D8C9&labelColor=1B1B1B" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Database-4B607F?style=for-the-badge&logo=supabase&logoColor=E8D8C9&labelColor=1B1B1B" />

  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-F3701E?style=for-the-badge&labelColor=1B1B1B" /></a>

  <p><strong>Sarvam AI Year-End Hackathon 2026 · Track 04 — Learn a New Skill</strong></p>
  <a href="https://openkairo.vercel.app">Open KAIRO</a> · <a href="#the-learning-journey">Learning journey</a> · <a href="#architecture">Architecture</a> · <a href="#quick-start">Quick start</a> · <a href="#verification-status">Verification</a>
</div>

---

## The problem

Learning a new technical skill often means juggling a PDF syllabus, lectures, notes, an AI chat, a task manager and a calendar. The learner must manually connect all of these tools. Language barriers and generic study plans make the process harder.

**KAIRO connects learning, practice, revision and scheduling in one workspace.** Its companion, KAI-01, helps learners turn unfamiliar material into a structured curriculum, understand concepts in their preferred language, identify weaknesses and schedule their next steps.

## The learning journey

| Step | What the learner does | What KAIRO provides |
| --- | --- | --- |
| 01 · Import | Attach a syllabus PDF | Extracted topics, editable curriculum and Classroom import |
| 02 · Understand | Ask a question by text or voice | Context-aware explanations in English, Malayalam or Manglish |
| 03 · Practice | Request a quiz | Interactive questions, scoring and feedback |
| 04 · Reflect | Review learning progress | Evidence-based weak-concept identification |
| 05 · Plan | Request a personalized learning plan | Editable sessions organized around deadlines and existing events |
| 06 · Act | Confirm the proposed plan | Persistent tasks and Calendar entries |
| 07 · Continue | Study and mark progress | Classroom navigation, revision tracking and companion reactions |

### Example: learning Embedded C

1. Import a short Embedded C syllabus PDF.
2. Select the extracted modules and import them into Classroom.
3. Open a topic, select **Ask KAI**, and ask for a simple explanation of pointers in Malayalam or mixed Malayalam-English.
4. Take a quiz and inspect feedback for misunderstood concepts.
5. Ask for a three-day revision plan that prioritizes those concepts.
6. Review and confirm the plan, then open Task Desk or Calendar to follow it.

The flow above describes implemented functionality. See the [verification matrix](#verification-status) for the distinction between live-provider and simulated integration tests.

## Meet KAI-01

<div align="center">
  <img src="docs/hackathon/references/kai-01-reference.png" alt="Approved KAI-01 companion character reference" width="240" />
  <br />
  <sub>KAI-01 · Original character design reference</sub>
</div>

KAI is a floating learning companion with a metallic cream chassis, curved CRT face, mint-green eyes and a retro visual identity.

- **Responsive personality:** expressions for listening, thinking, curiosity, focus, sleep and celebration.
- **Natural behavior:** subtle hovering, blinking, directional eye glances, occasional roaming and a calm interval-based mood scheduler.
- **Interactive gestures:** tap, double-tap, long press and drag, with keyboard alternatives.
- **Achievement reactions:** responds to confirmed task and learning achievements, with deduplicated celebrations and encouraging quiz feedback.
- **Shared conversation:** a compact chat and mobile bottom sheet use the same state as the full ChatDesk. Classroom's Ask KAI supplies topic context.
- **Companion controls:** focus, pause/resume roaming, return home and hide/restore; translucent toolbar with a continuous hover/focus area.
- **Accessibility:** reduced-motion support and conservative mobile movement.

### KAI Studio

Open **View → Customize KAI** to personalize the companion.

| Appearance | Behavior |
| --- | --- |
| Original, Midnight, Arctic, Cyber, Vintage and Rose presets | Relaxed, Balanced and Playful movement profiles |
| Custom shell, body and LED colors | Roaming and cursor-following preferences |
| Size adjustment from 60–140%, with a mobile cap | Expression previews and visual effects |
| Live character preview and reset | Account-scoped preferences stored locally |

Customization, expressions and autonomous movement run locally. They do not consume Sarvam inference credits.

## How Sarvam AI powers KAIRO

| Sarvam service | Integration | Purpose |
| --- | --- | --- |
| **Sarvam 105B** (`sarvam-105b`) | Chat completions | Multilingual tutoring, curriculum organization, quizzes, feedback and personalized learning plans |
| **Saaras V4** (`saaras:v4`) | Speech-to-text | Transcribe spoken questions; review and edit the transcript before sending |
| **Document AI** | Asynchronous PDF parsing | Convert selected syllabus pages into text and organize it into curriculum topics |

Sarvam 105B is the reasoning layer, Saaras is the voice-input layer, and Document AI connects the learner's own syllabus to the learning workflow. The integrations are designed to serve a single learning journey rather than separate demonstrations.

### Skill Coach capabilities

- Context-aware tutoring using a learner profile, selected topic and bounded conversation history.
- English, Malayalam and mixed-language learning.
- PDF attachment, page selection, source-page context, editable extraction preview and duplicate-safe Classroom import.
- Microphone recording and editable voice transcription; nothing is automatically submitted.
- Interactive multiple-choice and short-answer quizzes, signed quiz integrity data, feedback and weakness analytics.
- Personalized learning plans with local conflict checks, deadline constraints, editable previews and weak-topic prioritization.
- Confirmable task and study-schedule proposals. A generated answer alone does not create a confirmed database record.

KAIRO's general AI mode remains separate from Skill Coach. Gemini/Groq fallback in the existing general assistant is not presented as a Sarvam response.

## The KAIRO workspace

<div align="center">
  <img src="docs/assets/workspace.webp" alt="KAIRO workspace with tasks and calendar" width="100%" />
  <sub>Workspace screenshot from the existing KAIRO documentation</sub>
</div>

| Desk or utility | Function |
| --- | --- |
| Workspace | Task and Calendar desks in a synchronized split view |
| Task Desk | Tasks, priorities, reminders, search, filters and completion tracking |
| Task Plans | Sequential study sessions, plan progress and scheduling |
| Calendar | Month, week and day views, study dates and Google Calendar event overlay |
| Classroom | Subject/module/topic navigation, YouTube lectures, progress and Ask KAI |
| Syllabus | Curriculum import, learned/revised flags and topic scheduling |
| Module Notes | Notes and linked study resources |
| Notes Desk / Quick Notes | Capture, pin, archive and convert notes into tasks |
| Habit Desk | Habit tracking and progress |
| Backup & Restore | Full/selective SHA-256 JSON backup, conflict preview, non-destructive merge restore and reminders |
| Drag & Drop Imports | Reusable `FileDropzone` across Tasks, Syllabus, Classroom, Module Notes, Habits and Skill Coach PDFs |
| Focus utilities | Pomodoro and rest timers, sounds and reminders |
| Appearance | Retro themes, View menu and companion personalization |

Spotify mini-player controls remain gated by configuration and policy confirmation. KAIRO Echo is an experimental transcript-first hardware extension and is disabled for this hackathon release.

### Backup, restore and upload safety

Open **File → Backup & Restore…** to export a versioned `KAIRO_BACKUP_YYYY-MM-DD_HH-MM.json` snapshot or restore an archive:

- **Included categories:** Tasks, Task Plans & Series, Syllabus, Classroom, Module Notes, Notes Desk, Habits & History, Learning Profile, read-only Quiz Archive, KAI Studio preferences and Theme & Sound settings.
- **Explicitly excluded:** API keys, auth tokens, Supabase service-role credentials, device credentials, Sarvam credit ledgers/budgets and third-party Google Calendar/Spotify sessions.
- **Security & restore integrity:** Verifies SHA-256 checksums, blocks prototype-pollution keys and privileged tables, leaves exported quiz scores read-only (no forged evidence), stamps the signed-in `user_id` across parent/child records (`task_series`/`notes`/`habits` before `tasks`/`habit_logs`), preserves newer existing records by default, and offers one-click **Download Backup First (.json)** before destructive wipes or bulk deletions.
- **Smart upload classification:** Reusable drag-and-drop (`FileDropzone`) and content inspection block accidental cross-imports (e.g., Task CSVs dropped into Syllabus/Classroom, Curriculum CSVs dropped into Tasks, or CSVs/JSON dropped into Skill Coach PDF upload) and suggest the matching importer.

## Architecture

```mermaid
flowchart TD
    U["Learner"] --> UI["React / KAIRO workspace"]
    UI <--> K["KAI-01 + shared ChatDesk"]
    K --> C["Skill Coach API"]
    K --> S["Voice transcription API"]
    K --> D["Document AI job API"]
    C --> B["Authenticated budget reservation"]
    S --> B
    D --> B
    B <--> DB[("Supabase / PostgreSQL")]
    C --> L["Sarvam 105B"]
    S --> STT["Saaras V4"]
    D --> DA["Sarvam Document AI"]
    DA --> O["Editable curriculum preview"]
    O --> I["Confirmed Classroom import"]
    L --> P["Quiz / editable learning plan"]
    P --> A["User confirmation"]
    I --> DB
    A --> DB
    DB <--> W["Classroom / Task Desk / Calendar"]
    W --> K
```

**Stack:** React, Vite, Tailwind CSS, Lucide, SVG/CSS animations, Supabase/PostgreSQL, Vercel serverless functions, Sarvam AI, pdf-lib, YouTube Data API and Google Calendar.

The browser handles presentation, local companion behavior and editable previews. Server routes validate authenticated requests, protect provider keys and reserve credits before live inference. Supabase stores user-owned learning records and persistent usage data.

### Key source files

| Path | Responsibility |
| --- | --- |
| [`api/skill-coach.js`](api/skill-coach.js) | Tutoring, quiz and learning-plan API |
| [`api/sarvam/stt.js`](api/sarvam/stt.js) | Authenticated speech transcription |
| [`api/doc-ai/`](api/doc-ai/) | Document jobs, organization and curriculum import |
| [`api/sarvam/_budget.js`](api/sarvam/_budget.js) | Persistent budget reservation and settlement |
| [`src/ChatDesk.jsx`](src/ChatDesk.jsx) | Full AI interface |
| [`src/utils/chatStore.js`](src/utils/chatStore.js) | Shared conversation and interaction state |
| [`src/components/kai/`](src/components/kai/) | Character, floating panel, animation and Studio |
| [`src/utils/kaiBehavior.js`](src/utils/kaiBehavior.js) | Local autonomous behavior scheduler |
| [`src/utils/skillCoachAnalytics.js`](src/utils/skillCoachAnalytics.js) | Learning progress and weakness analysis |
| [`src/utils/learningPlanScheduler.js`](src/utils/learningPlanScheduler.js) | Local schedule generation and conflict checks |
| [`src/utils/backup.js`](src/utils/backup.js) | Paginated SHA-256 backup creation, conflict preview and merge restore |
| [`src/utils/fileClassification.js`](src/utils/fileClassification.js) | CSV/JSON/PDF signature inspection and destination recommendations |
| [`src/components/BackupRestoreModal.jsx`](src/components/BackupRestoreModal.jsx) | Backup & Restore manager UI and reminders |
| [`src/components/ui/FileDropzone.jsx`](src/components/ui/FileDropzone.jsx) | Reusable keyboard- and touch-accessible drag-and-drop uploader |
| [`src/components/ConfirmDestructiveModal.jsx`](src/components/ConfirmDestructiveModal.jsx) | Backup-first safety confirmation dialog for wipes and bulk deletions |
| [`supabase/migrations/`](supabase/migrations/) | Database changes, RLS and privileged RPCs |
| [`tests/`](tests/) | Regression, security and behavior tests |

## Quick start

### 1. Install

Use Git, npm and a supported Node.js LTS version compatible with the Vite version in [package.json](package.json).

```bash
git clone https://github.com/hashiiym/KAIRO.git
cd KAIRO
npm install
```

### 2. Configure environment variables

Copy [`.env.example`](.env.example) to `.env` and fill in the credentials for your own projects. On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Core configuration for the Skill Coach:

```dotenv
# Public Supabase configuration
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key

# Private server credentials
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-server-secret-key
SARVAM_API_KEY=your-sarvam-api-key
SARVAM_QUIZ_SECRET=your-random-quiz-signing-secret

# AI settings
SARVAM_ENABLED=true
SARVAM_MOCK_MODE=true
SARVAM_ENABLE_GUEST_MOCK=false
SARVAM_CHAT_MODEL=sarvam-105b
SARVAM_STT_MODEL=saaras:v4

# Internal budget guardrails
SARVAM_TOTAL_BUDGET_CREDITS=1000
SARVAM_PROTECTED_RESERVE_CREDITS=400
SARVAM_PHASE_BUDGET_CREDITS=100
SARVAM_PHASE2_BUDGET_CREDITS=150
SARVAM_PHASE3_BUDGET_CREDITS=150
SARVAM_PHASE4_BUDGET_CREDITS=100
SARVAM_PHASE5_BUDGET_CREDITS=100
SARVAM_USER_RPM_LIMIT=10
SARVAM_USER_DAILY_CREDITS=40
SARVAM_DOC_MAX_BYTES=3500000
SARVAM_DOC_MAX_PAGES=5
SARVAM_STT_MAX_BYTES=2500000
SARVAM_STT_MAX_DURATION_SEC=20

# Hardware standby
ECHO_ENABLED=false
VITE_ECHO_ENABLED=false
```

Generate a unique quiz signing secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set `SARVAM_MOCK_MODE=false` to enable genuine Sarvam responses after configuring credentials, database and budget controls. Mock mode is for development, not evidence of live AI functionality.

Retain the other variables from the template for optional integrations: Google OAuth/Calendar, YouTube, Gemini, Groq and Spotify. Never commit populated environment files or prefix server secrets with `VITE_`.

### 3. Set up Supabase

Create or use a compatible KAIRO database with its baseline task, Classroom and syllabus tables and owner-scoped RLS. The migrations are additive to that baseline; they are not a complete standalone fresh-database schema.

Review and apply the following migration files in dependency order, not alphabetical order:

1. `20261209_create_module_notes.sql`
2. `20261213_create_habits.sql`
3. `20261223_smart_plans_notes_echo.sql`
4. `20261225_sarvam_skill_coach.sql`
5. `20261225_sarvam_phase2_doc_ai.sql`
6. `20261225_sarvam_phase3_stt.sql`
7. `20261225_sarvam_phase4_coach.sql`
8. `20261225_sarvam_phase5_plans.sql`
9. `20261225_99_audit_corrective.sql`

For an existing database, check what has already been applied and back up data before changing the schema. Do not blindly rerun migrations. The corrective migration is important for RPC signatures, privileges, date casting and ownership enforcement.

### 4. Run

```bash
npm run dev
```

Open the URL printed by Vite. Sign in before accessing live Sarvam functions.

### 5. Test and build

```bash
node --test
npm run lint
npm run build
```

Run paid integration checks deliberately with live mode enabled and a valid external Sarvam balance. The ordinary automated test suite uses controlled test fixtures and does not certify live providers.

## Deploy on Vercel

1. Import the KAIRO repository into Vercel using its Vite build configuration.
2. Configure the required environment variables for Preview and Production separately. Use server-only secrets for privileged credentials.
3. In Supabase Auth, allow the actual local/deployed authentication redirect URLs. Keep the intended production Site URL.
4. In the Google Cloud OAuth Web client used by KAIRO, register the exact JavaScript origins for local, preview and production Calendar authorization. An origin mismatch is a configuration error; Google Calendar authorization is separate from Supabase sign-in.
5. Redeploy after changing environment variables. Verify authentication, API routes and budget accounting.
6. Enable genuine Sarvam responses with `SARVAM_MOCK_MODE=false` for controlled live tests. Never disguise a simulated response as live.

The application configures bounded uploads (PDF up to 3.5 MB and five pages per extraction; audio up to 2.5 MB and 20 seconds by default) and serverless execution limits in [vercel.json](vercel.json).

**Public application URL:** [openkairo.vercel.app](https://openkairo.vercel.app). Actual deployment mode and provider availability depend on the environment configuration.

## Security, privacy and responsible AI

- Supabase authentication and owner-scoped RLS restrict learning and productivity data.
- Live Sarvam requests require persistent atomic credit reservation and fail closed if accounting is unavailable.
- The internal default allocation is 1,000 planning credits, with 400 protected. These are application guardrails, not a statement of the external Sarvam account balance.
- Quiz integrity checks, ownership validation and idempotent confirmations prevent common tampering and duplicate-write paths.
- Users review transcripts, extracted curricula and proposed schedule changes before applying them.
- PDF/audio inputs are bounded. KAIRO stores extracted document data rather than permanently retaining original PDFs; review external provider retention settings before uploading sensitive material.
- AI output can be incorrect. Learning feedback assists the user and should not be treated as authoritative assessment.
- Never expose API keys, private learning records or tokens in screenshots, logs, commits or issue reports.

## Verification status

The following reflects the repository's [build log](docs/hackathon/BUILD_LOG.md) and [implementation PR #17](https://github.com/hashiiym/KAIRO/pull/17), not a new independent test run.

| Area | Last documented result |
| --- | --- |
| Automated test suite | **70/70 passed** (including backup, restore security, CSV/PDF classification, Task/Syllabus separation and calendar sync suites) |
| Lint and production build | 0 `oxlint` errors; `vite build` passed |
| Desktop and mobile QA | Verified across 320px–1920px viewports plus headless Chrome E2E checks (desktop light/dark + 390px mobile backup/restore, CSV mismatch guard, wipe safety modal, zero Sarvam calls) |
| Supabase | Live two-account RLS and corrective RPC checks reported passed |
| English Saaras V4 transcription | One live API request passed using a short synthesized English clip; real microphone and multilingual live validation still needed |
| Sarvam 105B tutoring | Implemented; mock-verified, remaining live checks not documented |
| Document AI parsing and organizing | Implemented; mock-verified, live check not documented |
| Quiz and learning-plan generation | Implemented; mock-verified, live generation checks not documented |
| KAI Studio and natural behavior | Implemented; automated and browser checks reported, zero inference calls for local behavior |
| Production end-to-end workflow | Final live deployment verification not documented |

The recorded English STT request cost one internal planning credit (ledger estimate about ₹0.0327). Reconcile current usage with the actual provider dashboard before testing.

Before final submission, verify deployed sign-in, genuine tutoring, PDF extraction, actual microphone transcription in English and Malayalam/mixed speech, quiz feedback, confirmed plan creation and Calendar persistence. Record genuine results and update this matrix when those checks pass.

## Hackathon scope & attribution

KAIRO began as RetroCal, a personal productivity and learning workstation. The Sarvam AI hackathon work extends that existing application.

| Pre-existing KAIRO | Hackathon-specific additions |
| --- | --- |
| Workspace, tasks, Calendar, task plans | Sarvam 105B Skill Coach and shared coach interaction state |
| Classroom, syllabus and module notes | Document AI PDF-to-Classroom workflow |
| Habits, Notes Desk and Quick Notes | Saaras multilingual speech input |
| Gemini/Groq general AI, focus utilities | Interactive quizzes, weakness analytics and personalized learning plans |
| Retro interface, experimental Spotify and Echo | KAI-01 companion, KAI Studio, reactive behaviors and persistent Sarvam budget/security controls |

The hackathon implementation was merged through [PR #17](https://github.com/hashiiym/KAIRO/pull/17). Organizer confirmation of eligibility for extending a pre-existing project is not recorded in the available build log; confirm this before submitting. Do not represent pre-existing functionality as newly built for the event.

For the implementation history, see [BUILD_LOG.md](docs/hackathon/BUILD_LOG.md).

## Contributing & license

Created by **[Muhammed Hashim CH (@hashiiym)](https://github.com/hashiiym)**.

Contributions and feedback are welcome via [GitHub issues](https://github.com/hashiiym/KAIRO/issues). Keep changes focused, preserve the retro identity and run the relevant tests before opening a pull request.

**License:** KAIRO is released under the [MIT License](LICENSE). Copyright © 2026 Muhammed Hashim CH. You may use, modify and distribute the project's licensed code, including commercially, provided the copyright and license notices are retained. Third-party dependencies, external services and separately licensed materials remain subject to their own terms.

KAIRO is an independent project. Sarvam AI, Supabase, Vercel, Google and the other services are acknowledged as integration providers, not endorsements.

---

<div align="center">
  <img src="docs/assets/kairo-emblem.png" alt="KAIRO emblem" width="64" />
  <h3>PLAN. LEARN. FOCUS. REPEAT.</h3>
  <p><strong>Own your time.</strong></p>
</div>
