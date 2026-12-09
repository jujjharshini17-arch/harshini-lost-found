# Lost & Found Detective — Antigravity Implementation Roadmap

Use these prompts **one stage at a time**, in order, in the same Antigravity project/chat. Each prompt is self-contained enough to execute while relying on the existing project for prior stages. The source of truth is the supplied **MASTER PROMPT: LOST & FOUND DETECTIVE**. It defines the product vision, feature requirements, privacy constraints, preferred stack, edge cases, and final acceptance scenario.

## Rules for every stage

Paste this block before each stage prompt:

> **Project continuity rules:** First inspect the existing project, its framework, files, current behavior, package scripts, configuration, and prior implementation. If this is the first stage, plan and scaffold from the supplied master prompt. If files/features already exist, preserve them and extend the current architecture instead of replacing or re-scaffolding it. Do not delete working code, change established design patterns without need, or regress completed stages. Before editing, identify the files you intend to change and why. Implement the requested stage end to end, including UI, backend, persistence, validation, and failure states as applicable. Keep secrets server-side and use environment variables. Label any demo/mock fallback clearly; never present simulated AI, map, notification, or travel results as real. Run the stage's acceptance checks and relevant existing checks before finishing. Fix regressions introduced by your changes. Report changed files, behavior delivered, checks run and results, configuration needed, and known limitations. Do not claim a check passed unless you ran it. Keep the app runnable and update README/setup instructions when configuration changes. Do not implement features assigned to later stages unless a small interface or schema contract is needed to support the current stage.

### Stage 1 — Project setup, premium UI, authentication

**Prompt:**

Implement Stage 1 of Lost & Found Detective from the supplied master prompt: establish the app foundation, consistent premium responsive UI, and working authentication. Inspect the current project before changing it. Use the preferred React + Vite + JavaScript + Tailwind + React Router + Lucide frontend and Node.js + Express + MongoDB backend if the existing repo does not already make a compatible choice; preserve an existing compatible stack. Create maintainable client/server folder structures and shared UI primitives. Build the landing page, sign up/login, authenticated app shell, user dashboard shell, profile/settings shell, and navigation for the planned workflows. Implement secure signup/login, password hashing, session/token handling, auth middleware, logout, profile retrieval/update, role support (user/admin), input validation, and protected routes. Add MongoDB user schema/model and a clear local development/demo configuration that is explicitly labeled. Add `.env.example`, scripts, and README setup instructions. Do not put credentials in client code. Leave later dashboard metrics as honest empty states, not fake statistics.

**Files/components expected:** root README and environment example; client app/router/layout/theme; reusable button/input/card/form/alert/loading components; landing/auth/dashboard/profile pages; server app/routes/controllers/models/middleware/config/validation; user model and auth service.

**Acceptance checks:** app starts using documented commands; unauthenticated users can sign up, log in, log out, and access public landing/auth pages; invalid input and duplicate email are handled; passwords are stored as hashes; protected routes reject unauthenticated requests; profile can be read/updated; responsive navigation works; no secret is bundled to frontend; existing project features remain functional.

### Stage 2 — Database, lost/found reporting, image upload

**Prompt:**

Implement Stage 2: persistent lost/found reporting and dashboard/report history on the Stage 1 foundation. Add separate LostReport and FoundReport schemas with owner/finder IDs, normalized item/category/attributes, approximate public location and restricted precise coordinates where applicable, dates, status, image metadata, and audit timestamps. Add distinct lost and found forms with all master-prompt fields. For found reports, collect one or two private ownership clues in separately protected fields; never include them in public report serialization, list/search APIs, logs, or claimant-facing UI. Implement validated create, edit, list, detail, close/resolve APIs with authorization. Implement safe image upload (type/size checks, generated names, metadata persistence, configured storage adapter; local storage only as clearly documented development mode). Add report cards, dashboard counts derived from persisted data, active/completed report history, and empty/loading/error states. Suggest useful hidden details with a static safe prompt/helper UI if no AI is configured; do not pretend it is AI.

**Files/components expected:** report models and validators; report/image routes/controllers/services; storage adapter; LostReportForm, FoundReportForm, image uploader, report cards/detail/history, dashboard metrics; README/env updates.

**Acceptance checks:** lost and found reports persist and reload; each form validates required fields and accepts optional/multiple images as appropriate; private details are stored separately and inaccessible through public endpoints; users can only change their own reports; dashboard counts/statuses reflect database state; close/resolved reports cannot be newly claimed; upload rejects disallowed file types/oversized files; preexisting auth still works.

### Stage 3 — Progressive, semantic and visual search

**Prompt:**

Implement Stage 3: unified progressive search over active, public-safe lost/found reports, plus visual search. Search should debounce while typing and combine normalized keyword search, category/attribute filters, synonym mapping (e.g. purse/wallet, mobile/phone, bottle/flask), typo tolerance, and semantic/vector ranking when configured. Implement a provider interface for embeddings and vision; use a real configured provider only when credentials/model/index are available. Clearly label lexical/demo fallback and never claim it is vector or image AI. Add upload-an-image search that extracts category/color/visual traits through a configured vision service, compares image embeddings when available, and ranks similar results without claiming identity from color alone. Return approximate locations only. Add search page with progressive query feedback, filters, image upload, result cards, relevance reasons, pagination, and empty/provider-failure states. If needed, persist searchable normalized metadata and embedding fields in a migration-safe manner.

**Files/components expected:** search API/service/provider adapters/synonym config; optional embedding/index setup docs; SearchPage, SearchBar, filters, VisualSearchUpload, result card/list and status states.

**Acceptance checks:** query results update without submit button; successive descriptive terms narrow/rerank plausibly; synonyms and common typos retrieve relevant records; filters combine with text; image upload validation works and configured visual search uses provider outputs; provider outage returns clearly labeled fallback/error; hidden clues, precise coordinates, contacts, and private media are never included; Stage 1–2 workflows remain intact.

### Stage 4 — Bidirectional matching and deterministic explainable scoring

**Prompt:**

Implement Stage 4: one shared bidirectional matching engine. On lost report create/update, compare against active found reports; on found report create/update, compare against active lost reports. Make matching reliable and repeatable (durable queue/outbox or documented retryable job mechanism; avoid fire-and-forget-only work). Compare category/attributes, text similarity, optional image similarity, location distance, and temporal compatibility. Compute final scores in deterministic code with configurable weights (starting image 35%, text 30%, location 20%, time 15%), normalize when a signal is unavailable, and document the method. Reject or strongly penalize impossible time ordering. Never let an LLM invent scores. Persist component scores, overall confidence, matched/conflicting/missing characteristics, and status. Deduplicate match pairs and re-evaluate when source reports change. Add match list/details with component indicators and concise explanations; allow rejection feedback but keep it distinct from verified outcomes.

**Files/components expected:** matching models/service/worker/queue config and retry path; score configuration; report event integration; match APIs; match list/detail/comparison and feedback controls.

**Acceptance checks:** both report-creation directions find the counterpart when the counterpart is created later; score is reproducible for same inputs; missing image signal does not distort the normalized score; impossible dates cannot appear as ordinary valid matches; explanations match persisted features/scores; duplicate jobs do not duplicate pairs or notifications; resolved/inactive reports do not receive new matches; prior search and reporting still work.

### Stage 5 — Multi-agent orchestration and dynamic questions

**Prompt:**

Implement Stage 5: modular AI-assisted orchestration, not one giant prompt. Define bounded agents/services for report analysis, detective questions, and match investigation, coordinated by a central orchestrator. Expose typed, allowlisted tools: `search_matches`, `compare_images`, `analyze_description`, `calculate_similarity`, `ask_question`, `request_more_details`, and `detect_duplicate_reports`. The orchestrator chooses a next action from structured state: low-confidence/incomplete report requests useful details; strong candidate can start verification only through the verification workflow (do not bypass Stage 6 safeguards). Persist agent task status, inputs/outputs needed for audit without secrets, provider/model metadata, and failure/retry state. Use Gemini only via server-side configuration and structured output/tool calls when configured; otherwise provide transparent deterministic rules fallback. Do not expose chain-of-thought, hidden prompts, secrets, or finder clues. Add an interactive follow-up panel that asks targeted missing-field questions and lets users review/edit answers before report update.

**Files/components expected:** orchestration interfaces/router, agent services, tool implementations, provider adapter, task persistence/retry, follow-up UI and API; env/readme updates.

**Acceptance checks:** tools are selected only from allowlist and validate arguments; missing data leads to relevant question(s); returned user-visible explanation is concise and contains no private clues/internal reasoning; Gemini-disabled behavior is clearly labeled and functional; provider errors do not corrupt reports; agent never produces authoritative match scores or approves a claim; earlier stages remain functional.

### Stage 6 — Secret ownership verification and fraud controls

**Prompt:**

Implement Stage 6: secure claimant verification using separately stored private finder clues and deterministic evidence comparison. Create verification records, question/answer attempts, limited attempt policy, trust/risk signals, claim state, audit events, and admin-review escalation. The backend must select questions based on private clues without returning expected answers. Claimants must never receive finder-only fields, restricted photos, hidden media, or clue-bearing logs/errors. Prefer deterministic normalized string/choice comparison and exact evidence checks; an AI may help phrase questions or flag ambiguity but cannot by itself prove ownership. Limit attempts per claimant and match/item, rate-limit, lock/escalate repeated failures, handle ambiguous answers with human review, and prevent competing claims from bypassing limits. Only passed verification enables secure in-platform contact and handover eligibility. Add a verification chat UI with safe prompts and status. Add fraud indicators and admin review queue; do not accuse users or automatically ban based only on a model prediction.

**Files/components expected:** verification schemas/services/routes/policies; audit/rate limit support; fraud signal service; VerificationChat/status UI; admin review queue foundation; authorization tests/checks.

**Acceptance checks:** correct clue responses pass according to policy; wrong answers fail and consume attempts; repeated attempts lock/escalate; response payloads and errors never reveal expected answers; another claimant cannot reset item-wide controls; only successful verification enables contact/handover; human-review state is available; no AI output alone approves; private field authorization is verified against actual API responses.

### Stage 7 — Proactive notifications and feedback loop

**Prompt:**

Implement Stage 7: persistent private in-app notifications and optional configured email delivery. Trigger notifications from durable events for new potential match, verification request/result, handover proposal/confirmation, report updates, and recovery. Notify both relevant parties without including private clues, exact locations, or unnecessary personal data. Add read/unread state, list, mark-read, preference controls, and delivery retry/idempotency. Email should be disabled until a provider is configured and must have a clearly reported delivery state. Integrate verified match feedback: rejection may include optional reasons and update ranking only through a bounded, documented mechanism; keep unverified feedback separate from confirmed recovery outcomes. Provide notification UI and dashboard unread indicator. Do not create fake notifications in production.

**Files/components expected:** notification model/service/worker/provider adapter; event hooks; notification APIs; inbox/dropdown, preferences, unread badge; feedback storage/ranking integration; env/readme.

**Acceptance checks:** relevant users see one notification per event; retry does not duplicate; preferences and read state persist; notification payload excludes secret clues/exact coordinates; missing email configuration leaves in-app delivery working with honest status; rejected match is feedback, not proof of mismatch; confirmed recovery metrics use verified outcome only.

### Stage 8 — Privacy-safe maps and smart handover

**Prompt:**

Implement Stage 8: interactive map, aggregated hotspot view, and mutually approved handover recommendations. Add map/directions/places provider interfaces with server-side keys. Public map/search APIs expose only approximate locations; precise coordinates are restricted to authorized server-side matching/recommendation and explicit user consent. Show report markers, candidate areas, public recovery points, and aggregated hotspots with minimum-count privacy thresholds. For verified matches, request each participant's approximate location/transport/preference with consent; obtain real candidate public places and route/travel time from configured provider, rank the best 2–3 by both parties' times, accessibility/safety attributes, preferences, and opening hours. If provider unavailable, clearly label demo candidates and do not imply real routing. Let both parties approve a proposal and time; no courier booking or address disclosure without explicit opt-in. Generate secure one-time handover codes and require both users to confirm exchange before recovered status. Store code hashes, expiry, and attempt limits.

**Files/components expected:** map/places/directions adapters; restricted location service; handover model/workflow/API; approval and OTP services; map UI, recommendation cards, route comparison, scheduling, confirmation UI; env/readme.

**Acceptance checks:** public responses never expose precise locations; hotspot counts are aggregated and thresholded; configured routes show actual provider-derived travel information; fallback is labeled; each participant can approve/reject; both must approve same location/time; OTP is one-time, expires, and is not stored in plaintext; both confirmations required for recovered state; unauthorized/unverified users cannot access handover/contact.

### Stage 9 — Admin dashboard, analytics, edge cases

**Prompt:**

Implement Stage 9: complete role-protected admin operations and product edge-case handling. Admins can review users, active/resolved reports, matches, possible duplicate groups, suspicious claims, verification disputes, and handovers; take audited moderation actions with reason. Add analytics based only on persisted events/outcomes: reports by category/approximate area, matching funnel, pending claims, confirmed recoveries, and review queue. Do not use fake counts. Duplicate detection should group candidates for review, preserve distinct reports/owners, and never auto-merge solely by visual resemblance. Address all master-prompt edge cases: competing matches/claimants, incomplete reports, no/blurry images, moved items, delayed finding, verification failure, unavailable finder, distant users, rejected meeting point, duplicates, AI/maps outage, resolved reports. Add useful empty/error/retry/escalation states and audit trails. Keep exact location and private clues restricted in admin views to the minimum permission needed, and audit sensitive access.

**Files/components expected:** admin APIs/authorization/audit; analytics aggregation service; admin dashboard/tables/detail/review workflows; duplicate candidate model or grouping; edge-case handling across existing pages.

**Acceptance checks:** non-admin access is rejected; admin actions require reason and are auditable; analytics reconcile with persisted records and verified recovery only; duplicate grouping does not merge records; all listed edge cases have an explicit workflow/state; sensitive fields are access-controlled; all earlier user workflows continue working.

### Stage 10 — Full integration, security, deployment readiness

**Prompt:**

Implement Stage 10: finish integration of the complete Lost & Found Detective workflow and prepare the existing project for local/demo deployment. Do not replace the app with a new scaffold. Review all previous-stage files, fix integration gaps, loading/error states, authorization boundaries, accessibility, responsive layouts, and setup documentation. Add/run automated integration and API checks for the full acceptance scenario: Student A reports black leather backpack + photo; Student B later reports found backpack + photo/private sticker and scratch clues; automatic bidirectional matching persists deterministic component scores and notifies both; claimant answers correctly; contact becomes available; real configured map provider returns up to three public handover candidates with travel estimates (or an explicitly labeled demo fallback); both approve; time is scheduled; one-time code is issued and both confirm; report is recovered. Repeat with incorrect verification answers and confirm no contact or handover approval. Test no-image and unavailable-provider paths, duplicate event retry, permissions and private data leakage. Add security checks for auth, validation, upload handling, rate limits, secrets, and sensitive fields. Add production build/start instructions, `.env.example` completeness, database/index setup, and deployment checklist. Never fabricate passing results or real provider functionality.

**Files/components expected:** tests/integration fixtures and scripts, fixes to existing modules, complete README/setup, environment example, deployment checklist and any required index configuration.

**Acceptance checks:** run the documented checks and report exact pass/fail results; full positive and negative end-to-end scenarios work; hidden clues and precise location are inaccessible through unauthorized endpoints/UI; provider fallback labels are explicit; production build succeeds; fresh local setup is reproducible using README; no feature from Stages 1–9 regresses.

## Suggested execution routine

1. Paste the **Project continuity rules** block and Stage 1 prompt into Antigravity.
2. Review the summary and run the acceptance checks before moving on.
3. Continue with Stages 2–10 in order in the same project.
4. Keep the master prompt available as the requirements source; each stage narrows the work to a reviewable increment.
