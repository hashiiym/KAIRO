# KAIRO × Sarvam AI — Hackathon Build Log

**Project:** KAIRO Skill Coach  
**AI Companion:** KAI (`KAI-01`)  
**Track:** Sarvam AI Year-End Hackathon 2026 — Track 04 (Learn a New Skill)  
**Branch:** `feature/sarvam-skill-coach`  
**Verified Baseline Commit:** `2ec2d2d` (synchronized with `origin/main` `e8d37d4` + open PR `#16` `feature/kairo-smart-plans-and-echo`)  

---

## 1. Eligibility & Attribution Disclosure (Transparent Boundary)

KAIRO is an existing learning and productivity workstation expanded here for the hackathon. Pre-existing functionality **must not** be represented as built during the hackathon. Organizer confirmation regarding existing-project eligibility remains pending (`UNCONFIRMED — verify with Sarvam AI Year-End Hackathon organizers before submission`).

### Pre-Existing KAIRO Features (Before Hackathon Branch `feature/sarvam-skill-coach`)
- Core React + Vite + Supabase + Vercel workstation ([App.jsx](../../src/App.jsx))
- Task Desk, Single Tasks, Recurring Tasks, Sequential Task Plans & Deterministic Plan Analytics
- Calendar Desk (Month/Week/Day, `[C]` / `[S]` study badges, Google Calendar OAuth sync)
- Classroom (`CourseDesk.jsx`, YouTube caching), Syllabus Desk, and Module Google Drive PDF Notes
- Habit Desk (30/31-day matrix + mobile views + streaks)
- Unified Notes Desk (`[TEXT]` / `[ECHO]` labels) & Floating Quick Notes
- KAIRO Echo backend stubs (intentionally **disabled in hardware standby**: `VITE_ECHO_ENABLED=false`, `ECHO_ENABLED=false`)
- Spotify Mini-Player (prototype / policy gate `false`), Pomodoro Timer, Power Nap, Theme System (`american-retro`, `classic-mono`, `midnight-retro`)
- General-purpose `KAIRO AI` terminal (`Gemini 2.5 Flash` + `Groq Llama 3.3` via `/api/chat`)

### Hackathon-Specific Functionality (Built on `feature/sarvam-skill-coach`)
- **Phase 0:** Branch synchronization audit, approved `KAI-01` reference archival (`docs/hackathon/references/kai-01-reference.png`), Phase 6 React/SVG integration spec, and persistent build documentation.
- **Phase 1 — Sarvam AI Core (Verified in Mock Mode):**
  - Modular Sarvam AI V2 Chat Completions backend (`/api/skill-coach`, verified endpoint `https://api.sarvam.ai/v2/chat/completions`, `sarvam-105b`, `api-subscription-key` header)
  - Strict Supabase auth + concurrency-safe server credit ledger & protected reserve (`400` / `1,000` credits reserved for final testing/judging; `100` credit cap for Phase 1)
  - Deterministic zero-credit Mock Development Mode (`SARVAM_MOCK_MODE=true`) exercising identical normalization and error pipelines
  - Shared application-level chat store (`src/utils/chatStore.js`) decoupled for future Phase 6 floating `KAI-01` companion reuse
  - `SKILL COACH (SARVAM)` mode inside `ChatDesk.jsx` with English / Malayalam / mixed Manglish tutoring preferences and compact context builder
  - Editable Action Confirmation Cards replacing immediate AI task/topic writes (`Create Task` + `Schedule Topic` with idempotency protection and ambiguous date detection)
- **Phase 2 — Document Intelligence & Classroom Integration (Verified in Mock Mode):**
  - Official Sarvam Document AI v1 asynchronous parse flow (`POST https://api.sarvam.ai/doc-ai/v1/job/parse` + `GET .../status` + `GET .../results`, `output_format=json`, ₹0.50/page) + Sarvam 105B structured curriculum organizer (`/api/doc-ai/jobs`, `/api/doc-ai/organize`, `/api/doc-ai/import`)
  - Client & server `pdf-lib` PDF validation (`%PDF-`, max 3.5 MB, max 5 pages per request) with physical page-range slicing (`extractPdfPageRange`) so only selected pages upload
  - Per-user SHA-256 fingerprint cache (zero duplicate credits), 1 active job per user guard, raw PDF disposal after upload, additive migration (`20261225_sarvam_phase2_doc_ai.sql`) with private per-user extraction storage & idempotent import batches (`doc_import_batches`)
  - Native KAIRO `DocExtractionPreviewModal` (subject/module/topic editing, reorder/add/delete, duplicate classification skipping existing Classroom progress, UTF-8 CSV download, confirmed Classroom sync + direct `Open in Classroom` jump)
  - Document-aware bounded tutoring citations (`[Page N]`) inside `chatStore.js`
- **Phase 3 — Multilingual Voice Intelligence (Verified in Mock Mode):**
  - Verified Sarvam REST STT integration (`POST https://api.sarvam.ai/speech-to-text`, `saaras:v4`, `transcribe` & `codemix` modes preserving English, Malayalam & Manglish speech, max 20s recording window, configurable zero data retention on Sarvam Cloud)
  - Push-to-talk browser `MediaRecorder` hook (`src/hooks/useVoiceRecorder.js`) with live audio level bar, 20s auto-stop, codec negotiation (`WebM/Opus`, `MP4/M4A`, `OGG`, `WAV`), explicit permission handling, and guaranteed track & `objectUrl` cleanup on cancel/stop/unmount
  - Secure `POST /api/sarvam/stt` backend validating container magic headers & actual WAV/compressed audio duration server-side (ignoring untrusted client duration claims), audio SHA-256 deduplication, and shared `150`-credit Phase 3 budget accounting (`supabase/migrations/20261225_sarvam_phase3_stt.sql`)
- **Phase 4 — Intelligent Skill Coach, Quizzes & Evidence-Based Analytics (Verified in Mock Mode):**
  - Persistent per-user learning profiles (`skill_learning_profiles` + `intent: 'save_profile'`) and quiz attempt history (`skill_quiz_attempts` via additive `supabase/migrations/20261225_sarvam_phase4_coach.sql`, cumulative budget cap `500` credits preserving `400` protected reserve)
  - Bounded Sarvam 105B structured diagnostic quiz generation (`intent: 'generate_quiz'` returning validated MCQs + short-answer prompts in EN/ML/Manglish with optional `[Page N]` references) and `Quiz Me` trigger in `ChatDesk.jsx`
  - Deterministic MCQ & keyword short-answer scoring engine (`src/utils/skillCoachAnalytics.js`: `scoreDeterministicQuiz`) paired with `intent: 'evaluate_quiz'` bounded coaching feedback (zero live credits consumed by mock mode or pure MCQ runs)
  - Interactive `InteractiveQuizCard` in `ChatDesk.jsx` highlighting missed concepts (`WEAK CONCEPTS`), `Practice Weak Topic` targeted drills, and editable `+ Propose Revision Task` confirmation proposals (no silent database writes)
  - Deterministic, zero-AI-call `[ Progress ]` dashboard inside Skill Coach (`computeEvidenceBasedProgress`) summarizing real Classroom/Syllabus mastery (`LRN`/`REV`), quiz average, flagged weak concepts, and priority revision recommendations across desktop & `390px` mobile viewports
  - Editable voice transcript confirmation card inside `ChatDesk.jsx` (zero automatic Sarvam 105B submission until explicitly confirmed via **Send to KAI**; supports **Copy**, **Re-record**, **Cancel**)
  - Exposed local-only `kaiState` (`idle`, `recording`, `listening`, `transcribing`, `thinking`, `responding`, `success`, `error`) ready for Phase 6 floating `KAI-01` expressions without API calls
- **Phase 5 — Personalized Learning Plans & Actionable Study Scheduling (Verified in Mock Mode):**
  - Single bounded Sarvam 105B learning-plan structuring (`intent: 'generate_learning_plan'` returning ordered milestones across `Learn`, `Practise`, `Quiz`, `Revise`, `Project`, `Assessment` grounded to verified weak concepts and known Classroom/Syllabus items without inventing IDs)
  - Deterministic local calendar intelligence & scheduler (`src/utils/learningPlanScheduler.js`): assigns dates/times respecting daily minutes, weekends, deadlines, and detects conflicts against pending tasks, `[C]` Classroom dates, `[S]` Syllabus dates, and `[G]` Google Calendar events with zero AI calls on edits/reordering/pace adjustments
  - Native editable `LearningPlanPreviewCard.jsx` + `Plan My Learning` quick strip & natural-language routing in `ChatDesk.jsx` (explicit `Confirm & Schedule`, `Cancel` with zero writes, and connected post-confirm buttons `Open Task Plan`, `Explain Next`, `Quiz Milestone 1`, `Classroom`, `Review Progress`)
  - Unified integration with existing `task_series` + `tasks` (`createLearningPlanAtomically` + adaptive revision presets in `TaskPlansView.jsx`: prioritize weak concepts, reduce to 30m/day, shift unfinished +7d while preserving completed history and preventing duplicate derived study tasks)
  - Additive hardening & transactional migration (`supabase/migrations/20261225_sarvam_phase5_plans.sql`): `phase_5_limit=100` (cumulative `600` protecting `400`-credit reserve), `tasks.series_id`/`source_note_id` same-owner triggers, transactional `create_sarvam_learning_plan` RPC, HMAC answer-key signing (`evaluate_quiz` 403 on tamper), and revoked direct client `skill_quiz_attempts` inserts
  - Fixed a status polling re-render loop in `ChatDesk.jsx` where inline `onClose` caused repeated `GET /api/skill-coach` calls while open
- **Phase 6 — KAI (`KAI-01`) Animated Companion (Verified in Mock Mode):**
  - Faithful SVG + CSS conversion of [kai-01-reference.png](references/kai-01-reference.png) inside `src/components/kai/KaiCompanionSvg.jsx` and `kaiAnimations.css` (metallic cream chassis, curved CRT scanlines & sheen, glowing mint-green eyes/mouth, orange bezel rivets, `KAI` vent nameplate, slate-blue antenna & side fins, hover thruster & green ground shadow ring)
  - 100% local animation/expression system driven by `kaiState` (`idle`, `curious`, `recording`, `listening`, `thinking`, `transcribing`, `responding`, `celebrate`/`success`, `focus`, `sleeping`, `error`), throttled cursor eye-tracking, idle resting after 45s, and full `@media (prefers-reduced-motion: reduce)` compliance — zero Sarvam API calls
  - Application-shell `KaiFloatingCompanion.jsx` with pointer-events drag + localStorage clamping, keyboard repositioning (`Arrow` keys), `Pause/Roam`, `Focus Mode`, `Home`, `Hide` (reopen via `View > KAI Companion`), autonomous desktop margin roaming that pauses when typing/modals open, and a compact desktop popover / mobile bottom-sheet sharing 100% of `useSharedKairoChat` with full `ChatDesk.jsx`
- **Phase 7 — Final Product Experience Polish (Verified in Mock Mode):**
  - Integrated live `KaiCompanionSvg` header expression inside `ChatDesk.jsx`, rendered rich inline formatting on quiz evaluation feedback, synced live server `sarvamStatus` cleanly on mount (`'syncing'` -> actual server mode without fake mock flashes), and added contextual **`Ask KAI`** lecture button to Classroom (`CourseDesk.jsx`) without modifying the approved YouTube player layout

---

## 2. Database Status & Migrations

- **Baseline Migration Verified (`20261223_smart_plans_notes_echo.sql`):** Verified live on Supabase (`tasks` extended columns, `task_series`, `notes`, `echo_devices`, `echo_device_credentials`, `echo_ingestions`, `syllabus`, `classroom`, `habits` reachable).
- **Pending Hackathon Migrations Execution Order (Review before applying to production Supabase):**
  1. `20261223_smart_plans_notes_echo.sql` (verified baseline: `tasks`, `task_series`, `notes`, Echo tables)
  2. `20261225_sarvam_skill_coach.sql` (`sarvam_usage_ledger`, `sarvam_budget_state`, `ai_action_executions`, atomic credit RPCs)
  3. `20261225_sarvam_phase2_doc_ai.sql` (`sarvam_document_jobs`, `doc_import_batches`)
  4. `20261225_sarvam_phase3_stt.sql` (`phase_3_limit`, STT budget accounting)
  5. `20261225_sarvam_phase4_coach.sql` (`phase_4_limit`, `skill_learning_profiles`, `skill_quiz_attempts`)
  6. `20261225_sarvam_phase5_plans.sql` (`phase_5_limit=100`, cumulative `600` protecting `400` reserve, `tasks` ownership triggers for `series_id` & `source_note_id`, atomic `create_sarvam_learning_plan` RPC, `skill_quiz_attempts` direct-insert lock & `integrity_verified`)
  7. `20261225_99_audit_corrective.sql` (Verified applied live: drops obsolete `finalize_sarvam_credits` overloads to resolve `PGRST203`, revokes `anon`/`authenticated` `EXECUTE` on credit RPCs, fixes `create_sarvam_learning_plan` `::date` cast, adds `doc_import_batches` cross-owner trigger)
- **Retention & Privacy Disclosure:** Sarvam Document AI retains job request/response payloads for a standard 8-day compliance window (configurable in Sarvam Dashboard); KAIRO stores only extracted text, organized curriculum JSON, fingerprint hashes, and job metadata per authenticated user (`DELETE /api/doc-ai/jobs?jobId=...` removes stored text immediately), never retaining permanent raw PDFs.

---

## 3. Approved Character Reference (`KAI-01`) — Phase 6 Plan

- **Preserved Asset:** `docs/hackathon/references/kai-01-reference.png`
- **Design Invariants (Do Not Redesign):**
  - Rounded metallic cream shell (`#E8D8C9` highlights to shaded rim) with dark outer bezel
  - Deep curved CRT face with subtle horizontal scanlines and specular glass arc
  - Glowing mint-green eyes and pill mouth expression layer
  - Dual orange accent rivets, centered `KAI` wordmark above vent slit, slate-blue antenna + glowing sensor node, slate-blue side fins and curved lower hover thruster + green ground shadow ring
- **Phase 6 React/SVG Strategy (Not Implemented Yet in Phase 0–1):**
  - Convert geometry into `<KaiCompanionSvg expression={...} eyeOffset={...} />` using pure SVG layers driven by local `requestAnimationFrame` / pointer coordinates and `prefers-reduced-motion` media queries.
  - Connect expressions (`idle`, `listening`, `thinking`, `speaking`, `celebrate`, `error`, `rest`) directly to `useSharedKairoChat` store state with zero Sarvam API calls for animation.

---

## 4. Sarvam Official API Verification & Credit Math (From `docs.sarvam.ai`)

| Capability | Verified Endpoint / Model | Auth & Pricing Reference |
| :--- | :--- | :--- |
| Chat Completions (Phase 1) | `POST https://api.sarvam.ai/v2/chat/completions` · Model: `sarvam-105b` (128K ctx) | `api-subscription-key` · ₹10 / 1M input tokens, ₹25 / 1M output tokens |
| Speech-to-Text (Phase 3 Verified API) | `POST https://api.sarvam.ai/speech-to-text` · Model: `saaras:v4` (23 langs + `transcribe`/`codemix`) | `api-subscription-key` · ~₹0.49 / min (`0`-day retention supported in Sarvam Settings) |
| Document AI (Phase 2 Planned) | Parse / Extract | ₹0.50 / page (Parse), ₹1.00–₹2.50 / page (Extract) |

---

## 5. Verification Log

| Check | Status | Notes |
| :--- | :--- | :--- |
| Phase 0 Baseline & Repo Sync | Passed | Synced `origin/main` (`e8d37d4`) -> `2ec2d2d`, branched `feature/sarvam-skill-coach`, preserved `docs/hackathon/references/kai-01-reference.png` |
| Phase 1 Sarvam Unit & Security Tests (`tests/sarvamPhase1.test.mjs`) | Passed (6/6) | Verified V2 endpoint/headers, history caps, mock 0-credit path, simulated timeouts/429/402/401, concurrent reserve lock, failed refund, zero Gemini/Groq substitution |
| Existing Study/Calendar Regression Tests (`tests/*.test.mjs`) | Passed (18/18) | `[C]`/`[S]` calendar badges, classroom/syllabus scheduling & study task completion sync |
| Lint & Production Build | Passed | `oxlint` 0 errors; `vite build` succeeded |
| Phase 1 Local Browser Smoke & Responsive | Passed | Verified English & Malayalam tutoring (`SARVAM_MOCK_MODE=true`), Cancel writes 0 tasks, Confirm creates 1 task synced to Task Desk & Calendar, mobile `390px` zero overflow |
| Phase 1 Live Sarvam API Test | Pending User Approval | Do not run paid requests automatically (`0` live Sarvam credits consumed) |
| Phase 2 Doc AI Unit & Security Tests (`tests/sarvamPhase2.test.mjs`) | Passed (4/4) | Verified PDF magic bytes/size/5-page cap, `pdf-lib` page-range slicing, ownership 403/401, 1-active-job 409, polling, fingerprint cache, duplicate detection, UTF-8 CSV compatibility, idempotent import & protected reserve |
| Phase 2 Local Browser Verification (`cdp_verify_sarvam_phase2.mjs`) | Passed | 7-page PDF -> page-range narrow (1-2p) -> extraction preview -> Classroom import -> `Open in Classroom` -> Page 1 doc-aware Q&A -> mobile `390px` zero overflow (`0` runtime errors, `0` failed requests) |
| Phase 2 Live Document AI + Organize Test | Pending User Approval | Awaits user approval + `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` for DB-backed live session (`0` live Sarvam credits consumed) |
| Phase 3 STT Unit & Security Tests (`tests/sarvamPhase3.test.mjs`) | Passed | Audio header/duration validation, `saaras:v4` endpoint/headers, auth 401, duplicate clip dedup, budget reserve, mock EN/ML/Manglish + 5 simulated errors |
| Phase 3 Local Browser Voice Smoke (`cdp_verify_sarvam_phase3.mjs`) | Passed | Mic permission error UI, start/cancel track cleanup, editable EN & `ml-IN` transcript review without auto-submit, Send to KAI -> task confirmation, mobile `390px` zero overflow |
| Phase 3 Live Saaras v4 Audio Test | Pending User Approval | Awaits user approval for 1 EN + 1 ML short recording (`0` live Sarvam credits consumed) |
| Phase 4 Quiz, Analytics & Weak-Concept Tests (`tests/sarvamPhase4.test.mjs`) | Passed (5/5) | Verified deterministic MCQ/short-answer scoring, evidence-based mastery & weakness analytics, strict JSON quiz normalization, 0-credit EN/ML/Manglish mock quizzes, 401 auth & 402 budget reserve (`36/36` suite total pass) |
| Phase 4 Local Browser E2E Verification (`cdp_verify_sarvam_phase4.mjs`) | Passed | Verified `Quiz Me`, deliberate 2/3 (`67%`) submission, `WEAK CONCEPTS` highlight, `+ Propose Revision Task` -> `Confirm`, `Progress (1 weak)` evidence dashboard, `390px` mobile zero overflow (`0` runtime errors, `0` failed HTTP requests) |
| Phase 4 Live Sarvam 105B Quiz Generation Test | Pending User Approval | Awaits user approval (`~1–2` credits on `sarvam-105b`, `0` live Sarvam credits consumed so far) |
| Phase 5 Learning Plan Unit & Security Tests (`tests/sarvamPhase5.test.mjs`) | Passed (5/5) | Verified weekend exclusion, multi-source calendar conflict detection (`tasks`, `[C]`, `[S]`, `[G]`), deadline feasibility, atomic task-series mapping without duplicate study tasks, adaptive weak-concept rescheduling preserving completed history, Quiz HMAC tamper 403 rejection, 0-credit mock mode, 401 auth & 402 budget reserve (`41/41` suite total pass) |
| Phase 5 Local Browser E2E Verification (`cdp_verify_sarvam_phase5.mjs`) | Passed | Verified `Plan My Learning`, deadline warning, local title/pace edits with `0` API calls, natural-language plan `Cancel` (no DB writes), `Confirm & Schedule` -> `Open Task Plan` -> `SEQUENTIAL PLAN` + Calendar sync, `Prioritize weak concepts first` reschedule, `390px` mobile zero overflow (`0` runtime errors, `0` failed requests) |
| Phase 5 Live Sarvam 105B Learning Plan Test | Pending User Approval | Awaits user approval (~1–3 credits; total minimal live test across Phases 1–5 estimated ~6–12 credits out of 600 spendable budget; `0` live Sarvam credits consumed so far) |
| Post-Correction Live Supabase DB & Two-Account RLS Audit (`20261225_99_audit_corrective.sql`) | Passed (0 Credits) | Verified `PGRST203` overload resolved (HTTP `204`), `anon`/`authenticated` `42501` blocked on credit RPCs, `create_sarvam_learning_plan` atomic 2-task sync, `doc_import_batches` `42501` owner trigger, unconditional `503` live budget fail-closed guard, two-account RLS isolation (`0` rows leaked), `41/41` tests + `oxlint` 0 errors + `vite build`, and zero changes to existing user rows |
| Live Mode Switch Fix & 1st Live `saaras:v4` STT Test | Passed (`1` Credit / ₹0.0327 INR) | Fixed Vite `loadedByVite` env shadowing across `.env` reloads, parsed multipart `Content-Type` headers, scoped STT & Doc AI caches by `mode`, cleared stale transcripts on mic start, synced live `sarvam_budget_state` & `finalize()` confirmed credits from Postgres. Verified `POST /api/sarvam/stt` live request (`Kairo live speech test delta four eight two complete.` -> `"Carro Live Speech Test Delta 4 A 2 Complete"`, `en-IN`, `4s`), DB ledger `completed`, UI displaying `sarvam-105b · LIVE` & `Phase Budget Left: 599` |
| Phase 6 & 7 — KAI-01 Companion & Unified UX E2E (`cdp_verify_sarvam_phase6_7.mjs`) | Passed (`0` Credits) | Verified `KaiCompanionSvg` + `KaiFloatingCompanion` zero-API-call idle/move, pointer/keyboard repositioning, compact shared chat <-> full `ChatDesk` state handoff, `CourseDesk` `Ask KAI` CTA, `View > KAI Companion` toggle, `390px` mobile bottom sheet (`overflowX: 0`), `41/41` unit tests, `oxlint` 0 errors & `vite build` pass. Remaining live tests (`sarvam-105b` EN/ML chat, doc-ai parse/organize, quiz, learning plan) deferred to Vercel Preview deployment |
| Phase 8 QA, Bundle Split & Architecture Audit (`tests/sarvamPhase6_7.test.mjs`, `cdp_verify_phase8_qa.mjs`) | Passed (`0` Credits) | Split `vendor-react`, `vendor-supabase`, `vendor-pdf`, `vendor-icons`, `vendor-date`, and lazy-loaded `CourseDesk`, `HabitDesk`, `ChatDesk` (main `index` bundle trimmed `1,025.44 kB` -> `402.39 kB`, 0 warnings); fixed instant viewport resize clamping & mobile->desktop snap in `KaiFloatingCompanion`; passed `45/45` Node tests, `oxlint` (`0` errors on `96` files), `dist/` secret scan (`0` leaked server secrets), full 7-viewport (`320`–`1920px`) & dark/light regression sweep, all existing KAIRO desks (`ECHO_ENABLED=false`), and mock E2E learning workflow (`0` exceptions, `0` failed requests). Confirmed 10 Vercel serverless functions (`<= 12` limit) and chronological fresh-install SQL order (`20261209`..`20261225_99_audit_corrective.sql`). Organizer extension eligibility unconfirmed; promoted only to Vercel Preview (`SARVAM_MOCK_MODE=true`), NOT `main`/prod |
| Phase 7 Refinement — KAI Studio & Companion Personalization (`tests/kaiStudio.test.mjs`, `cdp_verify_kai_studio.mjs`) | Passed (`0` Credits) | Added `View -> Customize KAI` studio modal (`KaiStudioModal.jsx`), `kaiPreferences.js` versioned account-scoped store, 6 presets (`Original`, `Midnight`, `Arctic`, `Cyber`, `Vintage`, `Rose`), independent swatch+picker colors with authentic 3-stop metallic gradients, `60%–140%` size scaling (mobile-capped at `110%`), 8 local expression previews, 3 local movement personalities (`Relaxed`, `Balanced`, `Playful`), hover-bridge frosted toolbar (`320ms` delayed hide + focus support), synced `ChatDesk` mascot colors, `50/50` Node unit tests, `oxlint` `0` errors (`99` files), `vite build` clean (`KaiStudioModal` lazy chunk `17.05 kB`), and full Chrome E2E verification (`0` Sarvam calls, `0` runtime errors, `0` failed requests) |
| Phase 7 Final Refinement — KAI-01 Reactive Personality & Behavior (`tests/kaiBehavior.test.mjs`, `cdp_verify_kai_behavior.mjs`) | Passed (`0` Credits) | Added local event-driven mood & gesture engine (`kaiBehavior.js`), 11 mood states (`idle`, `curious`, `playful`, `relaxed`, `happy`, `sleepy`, `focused`, `listening`, `thinking`, `celebrating`, `error`) + warm `encouraging` quiz feedback, fin flap & settle/wiggle animations (`kaiAnimations.css`), directional eye glances on clicks, pointer/touch tap vs double-tap vs long-press vs drag-tilt discrimination, deduplicated achievement celebrations for task/study/classroom/quiz/plan milestones (ignoring hydration & failed DB writes), visibilitychange timer pause, hover-bar leave auto-hide fix (`140ms`), `55/55` unit tests, `oxlint` `0` errors (`101` files), and `vite build` clean (`0` Sarvam calls) |
