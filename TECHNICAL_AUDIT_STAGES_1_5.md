# Lost & Found Detective — Stages 1–5 Technical Audit

**Audit date:** 2026-12-09 (stabilization update)  
**Scope:** Existing Stages 1–5 only. Stage 6 was not started.

## Summary

The repository is a React/Vite + Express implementation with local JSON development storage and optional MongoDB persistence. This stabilization added a durable matching queue, server-side embedding/visual/geocoding providers, signature-checked uploads, rate limits, and more tests. Live MongoDB, Gemini, Maps, dependency installation, production build, and browser verification remain unverified because the required services, keys, and npm registry access are unavailable in this environment. **Stages 1–5 are not ready for Stage 6.**

The LangChain package family is compatible by declared major versions: `@langchain/google-genai` 2.x expects `@langchain/core` 1.x. The current manifest minimum for core was raised to `^1.1.43`, matching the integration's documented peer range; Zod was raised to `^3.25.76`. The integration brings `@google/generative-ai` transitively, so a second direct Gemini SDK is not required for the current LangChain-based model call. The separate official `@google/genai` SDK is not currently used. Dependency resolution and build compatibility remain unverified because npm registry DNS was unavailable and there is no lockfile.

## Working components

- React/Vite JavaScript frontend with landing, signup/login, dashboard, report, and search routes.
- Express endpoints for health, signup/login/profile, report CRUD, text search, visual-search placeholder, matches, and agent questions/status.
- Password hashing with bcrypt and JWT bearer authentication; ownership checks on report read/update.
- MongoDB models plus a development-only JSON fallback; production now fails closed when MongoDB is absent/unavailable.
- LangChain Google integration is dynamically imported when `GEMINI_API_KEY` exists. Model tool calls are matched against a fixed allowlist and invoked through corresponding registered tool schemas. Tool operations are read/analysis/question-only; no model tool can write reports, approve a claim, or change account state.
- Deterministic fallback runs without Gemini and after provider/tool errors. The scoring engine is separate from Gemini.
- Search supports token overlap, a small synonym map, edit-distance typo tolerance, and optional Gemini embeddings stored with reports. Semantic search still requires a valid configured key and has not been live-verified; vectors are compared in JavaScript rather than an Atlas vector index.
- Lost-to-found and found-to-lost pairing are both covered by pure Node tests and invoked through the same `rematch` path when a report is created/updated. Duplicate counterpart IDs collapse before matching; match pairs upsert by report IDs and have a unique Mongo index.
- Finder clues are excluded from API report serialization. Public report responses also omit user IDs and found-report image URLs; owners can access their own report images.
- Report dates and status changes are validated. Report status can only be `active` or `closed` through the user update endpoint.
- Async endpoint rejections are routed into Express error handling. Production requires a 32-character JWT secret and an explicit CORS origin configuration is available.
- Upload storage now uses server-generated filenames with extensions selected from the accepted image MIME types and serves `nosniff` headers.

## Dependency verification

- `@langchain/google-genai: ^2.1.0` and `@langchain/core: ^1.1.43` are aligned. LangChain's current 2.1.x package metadata declares a core 1.1.x peer dependency; the integration documents `bindTools` and `tool_calls` use. See [LangChain Gemini reference](https://reference.langchain.com/javascript/langchain-google-genai) and [package metadata for 2.1.30](https://app.unpkg.com/%40langchain/google-genai%402.1.30/files/package.json).
- `zod` is now `^3.25.76`, compatible with the current LangChain core Zod peer range. `@langchain/core` and the provider should remain on one compatible core instance.
- The integration depends on Google's `@google/generative-ai` SDK. No direct `@google/genai` dependency is needed for this implementation. If migrating to Google's newer standalone SDK, do that deliberately with a compatible LangChain provider rather than adding both SDKs without a use case. See [Google Gen AI JS SDK](https://googleapis.github.io/js-genai/).
- Node engine is declared as `>=20`; the audit environment used Node `v24.21.0`.
- The Vite React plugin's previous `latest` range was pinned to the Vite 6 compatible `^4.3.4` line to reduce uncontrolled version drift.
- No `package-lock.json` exists. Exact transitive versions and a clean install cannot be reproduced until the lockfile is generated in a network-enabled environment.
- Other direct dependencies correspond to current imports. Map, Cloudinary, Socket.IO, FCM, email, vector search, and a dedicated test framework are not present; these are unimplemented/later-stage integrations, not accidental missing imports in current routes.

## AI agent verification

- `bindTools()` is called with locally created tools; the returned first `tool_call` must have a name in `toolNames`, and the name must resolve to a registered tool before invocation. The tool's Zod schema validates arguments.
- Search tool scope is bound server-side to the opposite report kind, so Gemini cannot ask it to search an arbitrary report direction. Search output excludes hidden clues and user identifiers.
- Model calls are not executed as arbitrary functions and there are no write/claim approval operations in the tool registry.
- Gemini absence, import/model errors, missing tool calls, and invalid tool names fall back to deterministic rules. The returned per-report `mode` records the path actually used.
- **Incomplete:** the orchestration is a single bounded tool-selection step, not a multi-step agent loop. The `compare_images` agent tool remains a placeholder, while report enrichment and visual search use a separate optional Gemini fingerprint path. `analyze_description` only normalizes whitespace; duplicate detection is a coarse candidate list; tool execution result is not fed back to Gemini for a second decision.
- **Potential status mismatch:** `/api/agent/status` reports configured mode when a key is present even if later provider calls fail; report-level results correctly expose fallback mode.

## Matching engine

- Confidence scores are calculated by `server/scoring.js` in JavaScript. Gemini cannot supply the final score.
- Text uses Jaccard token overlap and a small synonym map. Location uses textual overlap, not coordinates/geocoding. Time proximity decays exponentially over 14 days.
- Invalid dates or a found timestamp before the lost timestamp force score 0. Text can use optional semantic embeddings; image uses visible-trait fingerprint similarity; location uses rounded geocoded distance when available and text overlap otherwise. Provider paths are not live-verified.
- Signal weights for text/location/time can be set with environment variables and are normalized by total available weight.
- Pair upserts prevent repeated report creation from creating duplicate pairs; a unique Mongo index also protects normal concurrent upserts.
- Both event directions are connected to `rematch`. Active opposite reports are searched; closed source reports do not create new matches.
- **Incomplete:** no true database/API bidirectional integration test has run. Similarity provider signals require configured credentials. Persistent Mongo job processing is implemented, but service execution is unverified. Low-confidence match records are retained and the UI does not explain them well.

## Backend, database, and security findings

- Mongo schemas exist for users, reports, matches, and agent tasks. Mongo mode is selected only after a successful connection. Development JSON persistence is not concurrency-safe and is unsuitable for production.
- The Mongo match endpoint previously compared ObjectIds to strings and hid valid matches; ID comparisons now normalize with `String(...)`.
- Input validation covers signup and report creation; report patch now validates dates and status. Invalid Mongo ObjectId route parameters can still surface as a generic server error.
- Async route failures are forwarded to the error handler. Duplicate email races may still return a generic server error rather than a clean conflict response.
- Production fails closed if JWT secret is missing/short or MongoDB is missing/unavailable. Local development still has a known weak fallback secret; the README warns against deployment without `.env` setup.
- CORS is restricted to `CORS_ORIGIN` (default local Vite origin). Signup/login have in-process rate limits but no distributed limiter or account lockout exists; multi-instance deployment needs a shared limiter.
- Public search exposes reporter-entered location text. The UI asks for a broad location only implicitly and the server cannot guarantee that users did not enter a home address. Add structured approximate locations/geocoding and an explicit public-location policy before public launch.
- Upload MIME is checked from the request header and file extension is generated safely, but file signatures are not inspected; use content sniffing/malware scanning and private object storage for production. Invalid MIME files can be silently skipped by Multer's current filter.
- Uploads are stored locally; signature, MIME, extension, and size are validated. Found-item images are not exposed through public image delivery. Lost-item images can be served only for active lost reports. Upload storage is still local and not malware-scanned.
- JWTs are stored in browser `localStorage`, so an XSS issue could expose bearer tokens. Use a hardened CSP and consider secure, HttpOnly cookie sessions for production.
- No email verification, password reset, profile preference management, account lockout, audit trail, admin operations, or user data retention/deletion workflow is implemented.

## Frontend audit

- Implemented route pages: Landing, Login, Signup, Dashboard, Lost/Found report, and Search. Basic route guards work through the stored token.
- Report submission supports images, item attributes and private clue entry for found reports. Private clue responses are not serialized to the client.
- Search updates while typing, filters lost/found, and has a visual upload control. Visual upload performs Gemini fingerprint comparison when configured; without a key it reports the limitation. This provider path has not been browser/live tested.
- The dashboard's report and match counts use persisted API results. The match cards are informational; they do not navigate to a match detail page.
- **Incomplete:** no match details, profile page, notifications page, verification chat, map/handover, or admin dashboard routes; several nav destinations are absent or placeholders. Semantic/visual search requires provider keys. No route-level frontend rendering test or browser automation was available.
- The date control now tolerates being cleared while editing, and backend rejects invalid dates.

## Fixes made during audit

1. Added three `node:test` cases for synonym matching, temporal rejection, and deterministic bounded scoring.
2. Enforced impossible found-before-lost ordering with zero score.
3. Made match writes idempotent and declared a unique Mongo match-pair index; closed reports are not rematched.
4. Bound agent search to the opposite report kind and preserved allowlisted invocation.
5. Removed reporter IDs and found-photo URLs from public report responses; fixed Mongo ObjectId/string match ownership checks.
6. Added production startup checks for JWT secret and MongoDB, plus CORS origin configuration.
7. Added async-route error forwarding, report patch date/status validation, safer upload extensions and `nosniff` response headers.
8. Updated LangChain/Zod version floors, pinned the Vite React plugin line, declared Node >=20, and replaced the retired Gemini 2.5 Flash default with configurable `gemini-3.5-flash`.

## Checks run

- `npm test`: **passed**, 4 tests, 0 failures (synonym search, temporal rejection, deterministic scoring, both match submission orders and duplicate pair collapse).
- `node --check` for server and Vite/Tailwind/PostCSS JavaScript configs: **passed**.
- `npm install --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=10000`: **could not complete**; registry lookup failed with `ENOTFOUND registry.npmjs.org`.
- `npm run build`: **could not run** because dependencies are not installed (`vite` not found). This is an environment/network limitation, not a passed build.
- No integration or frontend test suite existed before this audit. Bidirectional matching, Mongo persistence, Gemini live calls, and browser route rendering remain unverified dynamically.

## Required follow-up before Stage 6 / public deployment

- In a network-enabled environment, install dependencies, generate and commit `package-lock.json`, run `npm ci`, then run build and API/integration tests.
- Add end-to-end tests using a disposable MongoDB (or injected repository) for auth ownership, report create in both orders, match pair idempotency, private clue/image serialization, upload errors, close/resolved reports, and Gemini tool allowlist/fallback.
- Add request rate limiting, image signature validation/scanning, cleanup of orphan uploads, pagination, and public-location coarsening.
- Add model-backed image/text embeddings and a real geo distance provider only when configured; keep their score contributions disabled until calibrated and tested.

## Stabilization update

### Completed code changes

- Added a revision-keyed persistent matching queue. Mongo mode uses unique `jobKey` records, atomic job leases, retry delay/backoff, six-attempt terminal failure state, and a 30-second reconciliation sweep. The worker upserts match pairs, so a crash after match persistence but before job completion is idempotent. Report creation and edits enqueue revisions; closed reports mark old matches inactive.
- Added a MongoDB integration test gated on `MONGODB_TEST_URI`. It creates a random isolated database, tests user/report CRUD, lost/found records, match upsert idempotency, queue processing, then drops only that isolated test database.
- Added an opt-in Gemini integration test gated on `GEMINI_API_KEY`, plus pure allowlist-policy tests. The integration invokes a real LangChain/Gemini tool call when enabled.
- Added optional LangChain Gemini text embeddings for report and query text, local cosine ranking, multimodal visible-trait fingerprints for report photos and visual search, and JavaScript visual similarity scoring. Images do not establish object identity. All provider calls are best-effort and fall back to lexical/text-only scoring when unavailable.
- Added optional Google Geocoding API support for user-supplied broad areas. Coordinates are rounded to two decimal places and removed from public serialization. Haversine distance contributes only when both reports have geocoded locations; otherwise textual location similarity is used.
- Added in-process rate limits to signup, login, report creation, text search, and visual search. Added 5 MB and five-image caps, MIME allowlist, generated file extensions, byte-signature checks, and `nosniff` headers. Public report input rejects common street addresses, room/unit numbers, and high-precision coordinates. Found photos are withheld publicly.
- Dashboard polls for completed background matches; report submission now tells the user matching is queued.
- Corrected the example score weights and added `GEMINI_EMBEDDING_MODEL` and `GOOGLE_MAPS_API_KEY` configuration entries.

### Verification actually performed

- `npm test`: **7 passed, 0 failed, 2 skipped**. The seven passing tests cover synonym/typo overlap, temporal rejection, deterministic scoring, both pairing orders, duplicate pair collapse, semantic/visual/geographic score math, allowlist policy, location validation, and image signatures. The Mongo and live Gemini integration tests skipped because their opt-in environment variables are absent.
- `node --check` passed for the backend, worker, providers, test files, and Vite/Tailwind/PostCSS configuration.
- MongoDB availability probe: **not available**; no MongoDB service and `127.0.0.1:27017` did not accept a connection. No `.env` or `MONGODB_TEST_URI` is configured. Therefore Mongo connection/CRUD was **not verified**.
- Gemini: **not verified**; no `.env` and no `GEMINI_API_KEY`. LangChain tool-call integration test skipped. Provider implementation is present, but successful live tool selection, embeddings, image analysis, fallback against an actual provider failure, and model compatibility are not confirmed here.
- Google Maps: **not verified**; no `GOOGLE_MAPS_API_KEY`. Geocoding behavior only has pure local distance-score tests.
- `npm install --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=10000`: **failed** with `ENOTFOUND registry.npmjs.org`. `node_modules` and `package-lock.json` are absent.
- `npm run build`: **failed to start** because `vite` is not installed. No frontend production bundle was built.
- Browser checks: **not run** because the frontend dependencies could not be installed or served. Page rendering, navigation, forms, API connections, and control behavior remain unverified in a browser.

### Remaining blockers and readiness

- Provide working npm registry access, then install, generate the lockfile, run `npm ci`, and complete the Vite production build.
- Provide a disposable `MONGODB_TEST_URI` and run the Mongo integration test; then exercise the API end to end with actual Mongo persistence.
- Provide a valid Gemini API key/model access and run the live tool-call test plus embedding/visual-analysis tests. Confirm the selected model and embedding model are enabled for that account.
- Provide a Maps key with Geocoding API enabled and test real broad-area geocoding; otherwise geographic ranking remains textual.
- Start the built app and API, then run browser checks on landing, auth, dashboard, reports, search, progressive filters, visual search, and background match refresh.
- In-process rate limits are not shared between server replicas. Local uploads and JSON persistence remain development-only. File signatures do not replace malware scanning or full decoder validation.

**Readiness decision: NOT READY for Stage 6.** Code-level stabilization and local unit tests are complete, but the required DB, Gemini, build, and browser integration checks have not passed. Reassess only after the listed blockers are resolved and the gated tests/build/browser checks actually run successfully.

## Stage 1–5 Integration Readiness Checklist (2026-12-09)

This section supersedes the earlier stabilization status where results differ. No Stage 6 work was started.

### Environment and credentials

Copy `.env.example` to `.env` in the repository root and configure:

- `PORT` (optional; defaults to 4000).
- `MONGODB_URI` (required for persistent production data; development can fall back to local JSON). Use a MongoDB database URI with database name and URL-encoded credentials when needed.
- `JWT_SECRET` (required in production; at least 32 characters of cryptographically random material). Do not commit `.env`.
- `GEMINI_API_KEY` (optional for deterministic operation; required for live tool selection, embeddings, and image fingerprints).
- `GEMINI_MODEL` (defaults to `gemini-3.5-flash`; must be available to the configured Google AI account).
- `GEMINI_EMBEDDING_MODEL` (defaults to `gemini-embedding-001`; must be available to that account).
- `GOOGLE_MAPS_API_KEY` (optional; needed for Google Geocoding API calls). Enable Geocoding API and restrict the key to the server environment/API.
- `CORS_ORIGIN` (the exact frontend origin, e.g. `http://localhost:5173`).
- `MATCH_WEIGHT_IMAGE`, `MATCH_WEIGHT_TEXT`, `MATCH_WEIGHT_LOCATION`, `MATCH_WEIGHT_TIME` (optional scoring weights; defaults are in `.env.example`).
- `VITE_DEMO_MODE` (frontend setting; `.env.example` sets `true`; verify API mode before production use).
- `MONGODB_TEST_URI` (test-only, not in `.env.example`; point it to a disposable MongoDB instance/user with database create/drop permissions. The test generates and drops its own isolated `lfd_audit_<random>` database; never point it at a production URI/account).

No database URI, Gemini API key, Maps key, or local `.env` was configured during this checklist. The host environment variable name scan found none of these credential names. No credential values were printed or persisted in this report.

### Exact service setup

1. **MongoDB:** Start a local MongoDB service or create a MongoDB Atlas cluster. Create a database user limited to the app database; allow network access only from the intended host. Put the URI in `MONGODB_URI`. For database integration tests, separately set `MONGODB_TEST_URI` to a disposable test cluster/user that permits creating and dropping databases. Run `npm test`; the Mongo test must report pass, not skip. Start the server and confirm `/api/health` reports active Mongo mode; then verify create/read/update and match/job persistence.
2. **Gemini:** Create a Google AI API key in the Google AI developer console, restrict it where supported, and keep it server-side in `GEMINI_API_KEY`. Set `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` to models enabled for that key. Run `npm test`; the LangChain tool-selection test must pass. Then test report enrichment, embeddings, image fingerprinting, malformed/provider-failure fallback, and verify JavaScript still computes final confidence scores. Gemini calls have not been verified in this run.
3. **Maps:** Enable billing as required by Google and enable Geocoding API for a restricted server key. Set `GOOGLE_MAPS_API_KEY`. Submit two reports using broad public areas and verify geocoding and distance influence while checking public API output contains no coordinates. Maps integration has not been verified in this run.
4. **Local setup:** Use Node.js >=20.19.0 and npm. Run `npm install --ignore-scripts --no-audit --no-fund`, configure `.env`, then use `npm run dev` for local frontend/API or `npm run build` for production frontend output. For a lockfile-based CI install, check that the generated `package-lock.json` is present and then run `npm ci`.

### Checklist results

- **Dependency installation — PASSED:** npm registry access became available for installation. `npm install --ignore-scripts --no-audit --no-fund` installed 294 packages. Multer was updated to `^2.5.0` for current upstream upload fixes; Mongoose to `^9.13.3` and Zod to `^4.6.7` to resolve reported advisories. Node engine floor was raised to `>=20.19.0` for Mongoose 9, and Mongoose update options were migrated. These changes are reflected in `package.json` and the lockfile.
- **Production frontend build — PASSED:** `npm run build` completed with Vite 6.4.6, 1,590 modules transformed, exit code 0.
- **Automated suite — PASSED WITH SKIPS:** final `npm test`: 9 tests, 7 passed, 0 failed, 2 skipped. Passing tests cover deterministic scoring, both match pairing orders, duplicate collapse in the pure pairing test, semantic/visual/geographic score math, agent allowlist policy, and upload signature/location validators. The Mongo integration and live Gemini tool-call tests skipped because `MONGODB_TEST_URI` and `GEMINI_API_KEY` are absent. There is no complete authenticated API workflow integration test in the suite.
- **Dependency audit — BLOCKED ON REGISTRY:** an earlier audit after the dependency updates reported zero vulnerabilities. A fresh `npm audit --audit-level=moderate` on 2026-12-09 failed before receiving audit data with `ENOTFOUND registry.npmjs.org`; current status cannot be freshly verified.
- **MongoDB setup/persistence/CRUD/jobs — BLOCKED:** no Mongo service accepted the local probe; no test URI is set. Mongo CRUD, durable queue leasing/retries, and persisted duplicate protection are not integration-verified.
- **Gemini and Maps — BLOCKED:** keys are not configured. Real model compatibility/tool selection, provider fallback behavior, embeddings/image analysis, geocoding, and map-distance scoring remain unverified.
- **HTTP workflow/auth/reports/matches/search — BLOCKED:** a local dev server started in JSON fallback mode, but the test process could not connect to `localhost:4000` (sandbox connection denied, then timed out after local-network escalation). No API workflow results are claimed. The requested lost-first/found-first, persisted duplicate, authenticated search, and report privacy checks need rerunning in an environment where the test runner can reach the app.
- **Browser rendering/navigation/forms — BLOCKED:** UI automation was stopped by the desktop Computer Use Escape signal; browser pages and interaction behavior were not verified. The production build is not a substitute for browser checks.
- **Notifications — NOT IMPLEMENTED:** there is no notification endpoint/model or delivery integration in Stages 1–5. This is a Stage 7 capability, so notification receipt cannot pass the requested workflow at this stage.
- **Security/privacy/upload — PARTIALLY VERIFIED:** automated tests pass for approximate-location rejection and JPEG/PNG/WebP signature validation; code inspection confirms auth guards, rate limits, private found clues, omitted public reporter IDs/found photos, and ownership checks. Live endpoint authorization, rate-limit behavior, public serialization, multipart rejection, and private image URL protections were not exercised because local HTTP access was blocked. In-process rate limits, local disk storage, no malware scanner, and browser `localStorage` bearer tokens remain launch risks.

### Readiness decision

**NOT READY for Stage 6.** The production build and seven local tests pass, but critical external integration checks (MongoDB and Gemini), Maps verification, live API workflow, browser workflow, and notification receipt are not complete. Do not proceed to Stage 6 until MongoDB/Gemini integration tests and the full browser/API checks pass. Maps can be treated as an explicitly disabled optional integration only if the product requirements accept text-only geographic scoring; notifications are not part of Stages 1–5 and require their later planned stage.

## Final Stage 1–5 Verification Update (2026-12-09)

No Stage 6 work was started and notifications remain unimplemented.

### Backend startup and shutdown

- `server/index.js` imports `dotenv/config` before reading `PORT`, `JWT_SECRET`, `MONGODB_URI`, and provider keys. `.env.example` documents the settings. The environment-variable name scan found no configured `MONGODB_URI`, `MONGODB_TEST_URI`, `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `JWT_SECRET`, `PORT`, or `NODE_ENV` in this session; values were not printed.
- `PORT` defaults to 4000. The app calls `app.listen(port, ...)` without a host argument (Node binds its default unspecified address); Vite is configured by `npm run dev:client` with `--host 0.0.0.0`. The API health route is `/api/health`.
- Backend startup was observed at ports 4317 and 4000, with `Using local JSON persistence (development mode)` and `API listening on http://localhost:<port>`. Vite reported ready at `http://localhost:5173/`.
- Root cause of previous local test process connection failure: not a port/config mismatch. The sandbox denies or isolates loopback connections between command/browser processes. A PowerShell health request to `127.0.0.1:4317` failed with socket access forbidden; an elevated probe timed out. Chrome to `localhost:5173` showed `ERR_CONNECTION_TIMED_OUT`; the in-app browser also timed out. Thus, startup logs passed, but an HTTP response from health did not.
- Added `closeDb()` in `server/db.js` and SIGINT/SIGTERM handling in `server/index.js` to stop the job worker timer, close the HTTP server, and disconnect Mongoose. Syntax checks passed. No catchable shutdown-signal test was completed; child-process signal termination did not provide evidence that the handler ran. Graceful-close logs and connection teardown therefore remain **unverified**. Express error middleware is present; its live HTTP response behavior is likewise unverified.

### Integration configuration and results

- Mongo production needs `MONGODB_URI`; development falls back to JSON if missing/unavailable. Mongo integration tests need `MONGODB_TEST_URI`, pointed at a disposable instance/user with database create/drop rights. URI credentials belong inside the URI and should be URL-encoded. No Mongo URI/service was available. Mongo connection, collection/index initialization, lost/found CRUD, persistent queue, lease recovery, retries, and restart survival are **BLOCKED / SKIPPED**, not passed.
- Gemini provider needs `GEMINI_API_KEY`; `GEMINI_MODEL` defaults to `gemini-3.5-flash`, and `GEMINI_EMBEDDING_MODEL` defaults to `gemini-embedding-001`. The real LangChain tool-selection test is gated on the key. No key/model was configured; the integration test skipped. Embedding, visual fingerprints, live tool selection, and provider-failure fallback are **BLOCKED**. Local allowlist and deterministic scoring tests passed, but these do not verify a real Gemini response.
- Google geocoding requires `GOOGLE_MAPS_API_KEY`; no key was available, so geocoding and coordinate privacy through live endpoint serialization are unverified.

### Matching, browser, and privacy workflow

- Final `npm test`: **9 total; 7 passed, 0 failed, 2 skipped**. The skipped cases are MongoDB CRUD/match/job integration and live Gemini tool selection. The passing pure matching test exercises lost-first and found-first pairing and duplicate collapse at the pairing layer; it does not prove two-user API match visibility or database idempotency.
- The requested full sequences (A) lost then matching found, and (B) found then matching lost, including both users’ records, API duplicate prevention, durable jobs across restart, and retries were **not run** because localhost is unreachable from the test/browser surfaces and Mongo is absent.
- Browser attempt: application process reported Vite ready, but opening `http://localhost:5173` in Chrome produced `ERR_CONNECTION_TIMED_OUT`; browser automation did not receive an Escape interruption. No registration/login, report submission, search, match, report detail, responsive-layout, or console-error assertions were possible. The UI has no dedicated match-detail route per prior code audit.
- Follow-up from the user’s screenshot: `npm run dev` again logged Vite ready at `http://localhost:5173/` and API ready at port 4000, but the existing Chrome tab still showed `ERR_CONNECTION_REFUSED`. The temporary dev command was stopped after this confirmation. This establishes a mismatch between the server-ready log and browser reachability; the exact cause (listener binding, Windows firewall/proxy, or execution-environment isolation) is not proven. No browser workflow is claimed.
- Security unit checks passed for allowed image signatures and approximate-location validation. Code inspection finds request rate limits, ownership checks, private found clues, public omission of reporter IDs and found photos, and upload size/type/signature checks. Endpoint behavior (unauthorized report reads, location precision rejection, MIME/size/signature errors, rate limiting, and private URL protection) remains untested over HTTP. No malware scanning is implemented.
- Notifications: **NOT IMPLEMENTED** in Stages 1–5. No receipt claim is made.

### Fresh build, tests, and dependency audit

- `npm test`: **7 passed, 0 failed, 2 skipped** (details above).
- `npm run build`: **PASSED**, Vite 6.4.6 transformed 1,590 modules and exited 0.
- `node --check server/index.js`, `server/db.js`, and `server/jobs.js`: **PASSED** after shutdown cleanup change.
- Fresh `npm audit --audit-level=moderate`: **PASSED**, `found 0 vulnerabilities`.

### Final decision

**NOT READY for Stage 6.** Dependency installation, production build, the seven non-provider tests, syntax checks, and the fresh audit pass. Critical live API/browser checks remain blocked by sandbox loopback isolation. MongoDB and Gemini integrations are unconfigured and their two integration tests are skipped; Maps is unconfigured; persistent worker retry/restart behavior and graceful shutdown are not verified end to end. Notifications remain outside Stages 1–5 and are not implemented. Reassess only after these required integrations can run in an environment with reachable local services and disposable Mongo/Gemini credentials.

## Stage 6 — AI Secret Ownership Verification (2026-12-09)

Stage 6 code is implemented without a UI redesign. No Stage 7 work or notification implementation was started.

### Implementation

- Found-report validation now requires 2–5 non-empty private clues. Existing public report serialization strips `hiddenClues`; match detail and claim responses use sanitized serializers.
- Added Mongo models and JSON persistence collections for `claims`, `verificationQuestions`, `verificationAttempts`, and `verificationAuditLogs`. Mongo startup awaits model/index initialization. Claims have a unique `(matchId, claimantUserId)` index; questions have a unique `(claimId, index)` index. The local JSON adapter uses an atomic-in-process duplicate check.
- Added authenticated API routes: `GET /api/matches/:matchId`, `POST /api/matches/:matchId/claims`, `GET /api/claims`, `GET /api/claims/:claimId`, `POST /api/claims/:claimId/answer`, `GET /api/admin/claims`, and `POST /api/admin/claims/:claimId/review`.
- Only the owner of the active lost report can start a claim for a potential lost/found match. Only the claimant can submit answers. Claim details are private to the claimant/finder; unrelated users receive not-found responses. Admin review routes use the existing admin-role middleware.
- The question workflow stores only a safe question and clue index in the question record; the clue remains on the private found report. Gemini can draft generic questions from the clue, and a conservative direct-word/synonym filter falls back to a generic question if wording may expose a clue. Questions are issued one at a time.
- Answer checking first uses deterministic normalized phrase/token comparisons. Ambiguous phrasing can be interpreted by Gemini, but JavaScript applies a confidence threshold of 0.82 and only then maps the interpretation to supported/contradicted. Invalid/provider-failure/low-confidence results require manual review; Gemini cannot directly approve a claim. Without Gemini, uncertain answers fail closed to manual review.
- A question permits at most three failed attempts, after which the claim is locked. A per-claim answer lease prevents simultaneous answers from processing the same question. Locked/rejected/verified claims cannot be restarted for the same claimant and match. Claim events and outcomes are recorded in the audit collection.
- Manual review is available through admin-only APIs and an admin-only frontend review page. Only that admin surface receives the stored clues. Claimants never receive clues; the frontend shows progress, attempts remaining, result state, claim history, and a generic prompt.
- Added match detail and claim history pages and dashboard links. Existing visual design and components are retained.

### Verification results

- `npm test`: **19 total; 16 passed, 0 failed, 3 skipped**. New local tests cover deterministic correct/incorrect interpretation, three-attempt lockout policy, JavaScript confidence threshold, start/view authorization helpers, claimant/finder serialization privacy, clue-word/synonym sanitization, deterministic no-Gemini fallback, fail-closed uncertain answers, and claim/question/attempt/audit persistence across a JSON adapter reload. The existing match-scoring and upload/security unit tests pass.
- Skipped checks: Mongo integration (now extended for claim uniqueness, claim/question/attempt/audit persistence through Mongo reconnect, and matching-job retry) because `MONGODB_TEST_URI` is absent; Gemini tool selection and natural-language ownership interpretation/question-generation checks because `GEMINI_API_KEY` is absent.
- `npm run build`: **PASSED**, Vite 6.4.6 transformed 1,590 modules and exited 0, including the new routes/pages.
- `node --check` for backend, ownership service, DB module, and test files: **PASSED**.
- HTTP route-level acceptance tests and browser testing: **BLOCKED / NOT RUN**. The prior environment showed `ERR_CONNECTION_REFUSED` for Chrome at `localhost:5173` even while Vite reported ready; the API also could not be reached from the test process. Therefore registration-to-claim completion, unauthorized HTTP responses, private clue exposure over live APIs, admin review submission, and responsive/browser console behavior are not claimed as passed.
- `npm audit --audit-level=moderate`: **BLOCKED** on this Stage 6 run because the registry request failed with `ENOTFOUND registry.npmjs.org`. No dependency versions changed for Stage 6. The previous fresh audit on 2026-12-09 found zero vulnerabilities.
- External Google Gemini question generation and interpretation were not live-verified. Mongo persistence and unique-index behavior were not live-verified. The UI production build does not prove route behavior in a browser.

### Stage 6 readiness decision

**IMPLEMENTED, NOT VERIFIED READY. Do not begin Stage 7.** Local unit tests, JSON fallback persistence, syntax checks, and frontend production build pass. Stage 6 acceptance remains incomplete until the Mongo integration test and Gemini integration test pass with dedicated credentials, and HTTP/browser workflow checks prove correct-owner completion, lockout, authorization, persistence, manual review, and clue privacy through the actual APIs/UI.

## Stage 6 Code-Review Audit (2026-12-09, Read-Only)

**Scope:** Independent code review of Stage 6 against `IMPLEMENTATION_ROADMAP.md`, tracing frontend (`src/App.jsx`, `src/api.js`), API/auth (`server/index.js`), ownership logic (`server/ownership.js`), persistence (`server/db.js`), adjacent modules (`server/matching.js`, `server/jobs.js`, `server/orchestrator.js`, `server/ai.js`), and tests (`tests/ownership.test.js`, `tests/provider-integration.test.js`). No application, test, or config files were modified during this audit, and no Stage 7 work was started.

**Baseline test execution observed:** `npm test` ran 19 tests: **16 passed, 0 failed, 3 skipped** (`MongoDB report, match upsert, and job CRUD integration`, `Gemini model performs a LangChain tool-selection call`, and `Gemini interprets a natural-language ownership answer without returning the clue`).

### Requirement-by-requirement assessment

| # | Requirement | Status | Highest Severity |
| --- | --- | --- | --- |
| 1 | Found reports support 2–5 private ownership clues | **PARTIAL** | Low |
| 2 | Private clues never appear in public APIs, search results, match cards, or claimant responses | **PARTIAL** | High |
| 3 | Only authenticated, authorized users can access claim and verification operations | **FAIL** | High |
| 4 | Verification presents one question at a time | **PARTIAL** | Medium |
| 5 | Each question has a strict maximum of three attempts | **FAIL** | High |
| 6 | Lockout cannot be bypassed by refreshing, creating another request, or manipulating the frontend | **FAIL** | High |
| 7 | Gemini only interprets answers; JavaScript enforces the final verification decision | **PARTIAL** | Medium |
| 8 | Manual admin review is restricted to authorized administrators | **PARTIAL** | Medium |
| 9 | Claim history and audit records persist correctly | **PARTIAL** | Medium |
| 10 | Claimants and finders cannot access each other's private information or stored clues | **PARTIAL** | Low |

---

#### 1. Found reports support 2–5 private ownership clues — **PARTIAL**
- **Trace:** `ReportPage` (`src/App.jsx:12`) displays the `hiddenClues` `<textarea required>` only for `kind === 'found'`. `POST /api/reports` (`server/index.js:25`) splits `hiddenClues` on `\n`, trims whitespace, drops empty lines, and rejects `< 2` or `> 5` clues with HTTP `400`. Clues persist in `reports.hiddenClues` (`server/db.js:10`). `POST /api/matches/:matchId/claims` (`server/index.js:47`) rejects found reports that lack 2–5 clues with HTTP `409`.
- **Findings:**
  - **Low (`src/App.jsx:12`):** The frontend only checks HTML `required`, not that 2–5 non-empty lines were entered, so invalid clue counts fail only after server upload.
  - **Low (`server/index.js:25-26`):** `hiddenClues` is validated on the combined 1000-char string without checking minimum non-stopword content per clue; a clue made solely of stopwords causes `compareOwnershipAnswer` (`server/ownership.js:25`) to always return `uncertain`. `PATCH /api/reports/:id` omits `hiddenClues` (protecting against mid-claim tampering, though typos cannot be corrected).
- **Test coverage:** Insufficient. No test exercises `POST /api/reports` with 0, 1, 2, 5, or 6 clues.
- **Recommended fixes:** Add API tests for `POST /api/reports` clue bounds (0/1/2/5/6), validate per-clue meaningful token presence, and add client-side 2–5 line validation in `ReportPage`.

#### 2. Private clues never appear in public APIs, search results, match cards, or claimant responses — **PARTIAL**
- **Trace:** `publicReport` (`server/index.js:14`) strips `hiddenClues, userId, locationGeo, visualFingerprint, textEmbedding` across `GET/POST/PATCH /api/reports`, `GET /api/search`, `POST /api/search/visual`, `GET /api/matches`, and `GET /api/matches/:matchId` (`server/index.js:24-30, 41`). `server/ai.js:6` and `server/orchestrator.js:12, 23` exclude `hiddenClues` from embeddings and agent tools. `serializeOwnershipClaim` (`server/ownership.js:36-38`) includes `privateClues` only when `adminView` is `true`, and `claimPayload` (`server/index.js:33-39`) sets `adminView = false` on all claimant/finder routes (`server/index.js:53, 55, 56, 74, 80, 83, 87`).
- **Findings:**
  - **High — Weak AI question-leak sanitizer (`server/ownership.js:4, 7, 9-14`):** `leaksHint` compares exact unstemmed lowercase words (`clueTerms.has(token)`) and 8 small hardcoded `hintGroups`. Plurals, inflections, and uncovered synonyms slip through: e.g., clue `"3 gold stars"` vs question `"What stars are on it?"` (`'stars' !== 'star'`), `"cracked screen"` vs `"Where is the crack?"`, or `"initials A.J."` vs `"What letters are inside?"`. If Gemini emits an inflected or synonymous clue word, `sanitizeOwnershipQuestion` accepts and stores it in `verificationQuestions.question`.
  - **Medium — Live API and Gemini paths unverified (`tests/provider-integration.test.js:64-74`):** Live HTTP serialization across `/api/search`, `/api/matches`, `/api/matches/:matchId`, `/api/claims/:claimId`, and live Gemini question generation have not run.
- **Test coverage:** Partial. `tests/ownership.test.js:43-52, 63-68` tests `serializeOwnershipClaim` and `sanitizeOwnershipQuestion` in isolation, but not HTTP endpoints or inflected-word leakage.
- **Recommended fixes:** Add stemming/prefix normalization and expanded synonym matching (or strict template-only questions) in `leaksHint`, add regression tests for plurals/inflections, and verify all HTTP endpoints return zero clue leakage.

#### 3. Only authenticated, authorized users can access claim and verification operations — **FAIL**
- **Trace:** `auth` (`server/index.js:10`) guards all `/api/matches/:matchId`, `/api/claims*`, and `/api/admin/claims*` routes. `GET /api/matches/:matchId` (`server/index.js:41`) restricts access to `lost.userId` or `found.userId`. `POST /api/matches/:matchId/claims` (`server/index.js:45-46`) uses `canStartOwnershipClaim` (`server/ownership.js:34`) requiring `lost.userId === req.user.id`, `found.userId !== req.user.id`, and active reports. `GET /api/claims` and `GET /api/claims/:claimId` (`server/index.js:55-56`) enforce `canViewOwnershipClaim` (`server/ownership.js:35`). `POST /api/claims/:claimId/answer` (`server/index.js:59`) restricts answering to `claim.claimantUserId`.
- **Findings:**
  - **High — `POST /api/claims/:claimId/answer` does not re-check match/report status (`server/index.js:57-89`):** While `claim.status === 'verification_in_progress'` is checked, `/answer` never checks whether `match.status === 'potential'`, `lost.status === 'active'`, `found.status === 'active'`, or whether another claimant already `verified` the same `foundId`. If a finder closes the found report (`PATCH /api/reports/:id` -> `closed`), `updateMatchesForReport` (`server/db.js:43`) updates `matches.status` to `'inactive-report'`, yet an open claim can still be answered and transition to `'verified'`.
  - **Medium — Unhandled Mongoose `CastError` returns HTTP 500 (`server/db.js:34`, `server/index.js:102`):** `findById` passes `req.params.matchId` and `req.params.claimId` directly to `models[k].findById(id)` without checking `mongoose.isValidObjectId(id)`. Malformed IDs throw `CastError` and return HTTP `500` in Mongo mode.
  - **Medium — Stale JWT identity/role (`server/index.js:10-11`):** `auth` trusts the 7-day JWT payload without verifying the user still exists or retains their role in DB.
- **Test coverage:** Insufficient. `tests/ownership.test.js:36-42` tests pure functions `canStartOwnershipClaim` and `canViewOwnershipClaim`; zero HTTP route authorization tests exist (`401`/`403`/`404`).
- **Recommended fixes:** Re-verify `match.status === 'potential'`, `lost.status === 'active'`, `found.status === 'active'`, and absence of another `verified` claim for `foundId` inside `POST /api/claims/:claimId/answer`; validate ObjectId format in `findById` or map `CastError` to `404`; add HTTP authorization tests.

#### 4. Verification presents one question at a time — **PARTIAL**
- **Trace:** `POST /api/matches/:matchId/claims` (`server/index.js:50-51`) creates only `index: 0` in `verificationQuestions` and sets `claims.currentQuestionId`. `POST /api/claims/:claimId/answer` (`server/index.js:82-86`) creates `index + 1` only after `judgment.kind === 'supported'` and `question.index + 1 < claim.questionCount`. `ClaimVerificationPage` (`src/App.jsx:17`) displays only the question matching `claim.currentQuestionIndex`.
- **Findings:**
  - **Medium — Non-atomic multi-step state transitions (`server/index.js:48-52, 82-86`):** At claim start, if `insert('verificationQuestions')` or `update('claims')` fails after `createClaimIfAbsent` (`line 48`), the claim is stranded in `status: 'pending'` with no `currentQuestionId` and cannot be restarted (`409`). During answer progression, `verificationQuestions` is updated to `'verified'` (`line 82`) before inserting the next question (`line 84`) and updating `currentQuestionId` (`line 85`); a failure at `lines 84–85` leaves the claim in `verification_in_progress` pointing to a closed (`verified`) question (`409` on every retry).
  - **Low — Stale "Start verification" button on `MatchDetailsPage` (`server/index.js:41`, `src/App.jsx:15`):** `GET /api/matches/:matchId` computes `canStartClaim` without checking if a claim already exists for `(matchId, req.user.id)`. Revisiting `/matches/:matchId` still shows "Start verification", which fails with HTTP `409`.
- **Test coverage:** Insufficient. Multi-question progression (`index 0 -> supported -> index 1 -> verified`) is untested across API routes and UI.
- **Recommended fixes:** Wrap claim/question creation transitions safely (or recover incomplete `pending`/advanced states), return `existingClaimId` / accurate `canStartClaim` in `GET /api/matches/:matchId`, and add multi-question API integration tests.

#### 5. Each question has a strict maximum of three attempts — **FAIL**
- **Trace:** `POST /api/claims/:claimId/answer` (`server/index.js:65-80`) checks `(question.attemptCount || 0) >= 3` (`423`), increments `attemptCount`, and uses `failedAttemptDisposition(attemptCount)` (`server/ownership.js:32`, `>= 3 -> 'locked'`) when `judgment.kind === 'contradicted'`.
- **Findings:**
  - **High — Deterministic verification bypass via keyword stuffing & negation (`server/ownership.js:24-30`, `server/index.js:58`):** `compareOwnershipAnswer` accepts `an.includes(cn)` or `overlap = c.filter(x => a.includes(x)).length / Math.max(c.length, 1) >= 0.68` on answers up to 500 characters. An attacker can stuff dozens of common colors, objects, and locations into a single 500-char submission to hit `overlap >= 0.68` and pass deterministically without knowing the clue. Negated phrases (e.g., `"not red star sticker"`) also satisfy `an.includes(cn)` as `'supported'`.
  - **Medium — Single-word wrong guesses escalate to manual review instead of consuming an attempt (`server/ownership.js:29`, `server/index.js:70-74`):** `compareOwnershipAnswer` requires `a.length >= 2` to return `'contradicted'`. A 1-word wrong guess (e.g., `"blue"`) returns `'uncertain'`, which without Gemini immediately moves the claim to `manual_review_required` on attempt 1 rather than counting as a failed attempt (`incorrect`).
  - **Medium — Admin verify skips remaining unasked clues (`server/index.js:94-96`):** `POST /api/admin/claims/:claimId/review` with `decision: 'verify'` immediately sets the entire claim to `'verified'` even if later clues were never answered.
- **Test coverage:** Insufficient. `tests/ownership.test.js:19-29` unit-tests `failedAttemptDisposition` and 3 inputs to `compareOwnershipAnswer`, but never exercises the HTTP 3-attempt sequence (`1 -> 2 -> 3 -> 423 locked`) or adversarial answer inputs.
- **Recommended fixes:** Penalize unrelated extra tokens (or require precision as well as recall) and detect negations in `compareOwnershipAnswer`; classify 1-word non-overlapping answers against multi-term clues as `'contradicted'`; add HTTP tests for attempts 1–3 and adversarial keyword-stuffing inputs.

#### 6. Lockout cannot be bypassed by refreshing, creating another request, or manipulating the frontend — **FAIL**
- **Trace:** `claims.status = 'locked'` and `verificationQuestions.attemptCount` persist in DB (`server/db.js:14-15, 36-37`). `POST /api/claims/:claimId/answer` enforces `claim.status === 'locked'` (`423`) and `attemptCount >= 3` (`423`) server-side (`server/index.js:60, 65`). Concurrent `/answer` submissions are serialized per claim via `acquireClaimAnswer` / `releaseClaimAnswer` (`server/db.js:30-31`). Duplicate claims for the same `(matchId, claimantUserId)` are blocked by `createClaimIfAbsent` (`server/db.js:32`) and unique index `{matchId: 1, claimantUserId: 1}` (`server/db.js:20`).
- **Findings:**
  - **High — Lockout bypass via creating a second lost report (`server/db.js:20, 32`, `server/index.js:42-48`):** Uniqueness and lockout checks are scoped to `(matchId, claimantUserId)` rather than `(foundId, claimantUserId)`. A user whose claim on `match-1` (`lost-1` <-> `found-1`) is `locked` or `rejected` can submit a second lost report (`lost-2`) matching `found-1`, generating `match-2`, and immediately start a brand-new claim with 3 fresh attempts per question.
  - **High — Missing item-wide / competing-claim fraud controls (`IMPLEMENTATION_ROADMAP.md:65`):** No limit or escalation exists on total failed/locked claims targeting the same `foundId` across multiple accounts, nor are fraud signals persisted.
  - **Medium — IP-based in-memory rate limiting (`server/index.js:15, 42, 57`):** `rateLimit` tracks `req.ip` rather than `req.user.id` and resets on server restart.
- **Test coverage:** Partial. `tests/ownership.test.js:82` checks `createClaimIfAbsent` for duplicate `(matchId, claimantUserId)` in JSON mode, but concurrent answer locking, HTTP `423`/`409` enforcement, and second-report bypass are untested.
- **Recommended fixes:** Enforce a `(foundId, claimantUserId)` restriction blocking new claims when the claimant already has a `locked`, `rejected`, or active claim on that `foundId`; add per-`foundId` failed-claim rate/cooldown escalation; key rate limits by `req.user.id`; add HTTP concurrency and bypass tests.

#### 7. Gemini only interprets answers; JavaScript enforces the final verification decision — **PARTIAL**
- **Trace:** `interpretOwnershipAnswer` (`server/ownership.js:40-51`) runs `compareOwnershipAnswer` first and calls `ChatGoogleGenerativeAI` with `.withStructuredOutput(z.object({interpretation: z.enum(['supports','contradicts','uncertain']), confidence: z.number().min(0).max(1)}))` only when deterministic evaluation is `'uncertain'` and `GEMINI_API_KEY` is configured. `applyInterpretationPolicy` (`server/ownership.js:33`) enforces `confidence >= 0.82` in JavaScript; invalid/low-confidence/error outputs fail closed to `'uncertain'`. Gemini has no tools or DB access; `server/index.js:66-87` performs all state updates in JavaScript.
- **Findings:**
  - **Medium — Live Gemini structured-output call unverified (`tests/provider-integration.test.js:64-74`):** Because `GEMINI_API_KEY` was not configured, live `@langchain/google-genai` compatibility with `gemini-3.5-flash` `.withStructuredOutput(...)` and resilience against prompt-injection strings in `claimantAnswer` (`server/ownership.js:47`) remain unverified.
- **Test coverage:** Partial. `applyInterpretationPolicy` and missing-key fallback are unit-tested (`tests/ownership.test.js:30-35, 58-62`); live Gemini test is skipped.
- **Recommended fixes:** Run `tests/provider-integration.test.js` with `GEMINI_API_KEY` configured and add an adversarial prompt-injection test case.

#### 8. Manual admin review is restricted to authorized administrators — **PARTIAL**
- **Trace:** `GET /api/admin/claims` and `POST /api/admin/claims/:claimId/review` (`server/index.js:90-99`) require `auth` and `admin` (`req.user?.role !== 'admin' -> 403`, `line 11`). `POST /api/auth/signup` hardcodes `role: 'user'` (`line 20`) and `PATCH /api/auth/profile` updates only `name` (`line 23`). `AdminClaimReviewPage` (`src/App.jsx:3, 18`) is guarded by `session.token && session.user?.role === "admin"`.
- **Findings:**
  - **Medium — Stale JWT admin role (`server/index.js:10-11`):** `admin` middleware checks `req.user.role` from the 7-day JWT without querying the database, so demoting/removing an admin does not revoke access until token expiry.
  - **Low — Self-review not blocked & sparse admin UI context (`server/index.js:91-99`, `src/App.jsx:18`):** An admin who is also the claimant or finder is not prevented from reviewing their own claim. `AdminClaimReviewPage` renders `privateClues` and `attempts` without showing the item title, question text, or `auditLogs` (even though `claimPayload` returns them). No admin user creation/seeding procedure is documented.
- **Test coverage:** Missing. Zero tests exercise `/api/admin/claims`, `/api/admin/claims/:claimId/review`, or `401`/`403` non-admin rejection.
- **Recommended fixes:** Re-verify user role against DB in `admin` middleware, disallow self-review (`claimantUserId`/`finderUserId !== req.user.id`), add HTTP `401`/`403`/`200` admin review tests, and document admin provisioning for verification.

#### 9. Claim history and audit records persist correctly — **PARTIAL**
- **Trace:** `server/db.js:5, 14-17, 20-21` defines `claims`, `verificationQuestions`, `verificationAttempts`, and `verificationAuditLogs` for both Mongoose and JSON fallback, with unique indexes on `claims(matchId, claimantUserId)` and `verificationQuestions(claimId, index)`. `server/index.js:49, 52, 65, 69, 73, 78, 83, 86, 97` inserts audit log entries across lifecycle events. `GET /api/claims` and `GET /api/claims/:claimId` (`server/index.js:55-56`) power `ClaimHistoryPage` and `ClaimVerificationPage` (`src/App.jsx:16-17`).
- **Findings:**
  - **Medium — Mongoose schema missing `updatedAt` on `verificationQuestions` (`server/db.js:15`):** `server/index.js:67, 71, 78, 82` passes `updatedAt` when updating `verificationQuestions`, which Mongoose strict mode drops because `updatedAt` is not declared on `schemas.verificationQuestions`.
  - **Medium — Non-atomic JSON writes (`server/db.js:44`):** `save(k)` writes directly to `${k}.json` without temp-file rename or write serialization, risking partial writes under concurrent dev requests.
  - **Low — Audit detail gap (`server/index.js:69`):** `answer_recorded` logs `mode` and `interpretation` but omits `judgment.reason` (e.g., `deterministic_match` vs `provider_failure` vs confidence threshold).
- **Test coverage:** Partial. JSON reload persistence of raw DB records passes (`tests/ownership.test.js:69-85`); MongoDB persistence (`tests/provider-integration.test.js:21-33`) is **SKIPPED**; HTTP `GET /api/claims` and end-to-end audit log emission are untested.
- **Recommended fixes:** Add `updatedAt: Date` to `schemas.verificationQuestions`, run the Mongo integration test against `MONGODB_TEST_URI`, serialize/atomicize JSON `save`, and add API persistence tests for claim history and audit logs.

#### 10. Claimants and finders cannot access each other's private information or stored clues — **PARTIAL**
- **Trace:** `publicReport` (`server/index.js:14`) strips `userId`, `hiddenClues`, `locationGeo`, `visualFingerprint`, `textEmbedding`, and deletes `images` on `found` reports. `serializeOwnershipClaim` (`server/ownership.js:36-38`) omits `privateClues` unless `adminView === true`, omits `reviewReason`, and redacts `attempts` (`[]`) when the viewer is the finder (`!claimant && !adminView`). No user contact/email/handover endpoint exists.
- **Findings:**
  - **Low — Finder UI on `/claims/:claimId` (`src/App.jsx:16-17`):** `ClaimHistoryPage` lists claims for both claimants and finders, and links to `/claims/:claimId` (`ClaimVerificationPage`). When a finder opens an in-progress claim, the UI renders claimant copy (`"Answer from memory..."`) and an answer box, though `POST /api/claims/:claimId/answer` correctly rejects the finder with HTTP `404` (`server/index.js:59`).
  - **Low — Unauthenticated lost-report images (`server/index.js:19`):** `GET /uploads/:filename` serves active lost-report images publicly (consistent with Stage 2/5 design; found images remain blocked).
- **Test coverage:** Partial (weak test assertion). `tests/ownership.test.js:43-52` checks finder redaction with `attempts: []` passed in as input, so it never verifies that non-empty `attempts` are actually stripped for the finder. No HTTP privacy tests run across claimant, finder, and third-party accounts.
- **Recommended fixes:** Update `tests/ownership.test.js` to pass non-empty `attempts` and assert `finder.attempts` is `[]`; add HTTP privacy tests across claimant/finder/unrelated users; render a read-only status view for finders on `ClaimVerificationPage`.

---

### Audit Verdict: Is Stage 6 ready for live API and browser verification?

**NO — Stage 6 is NOT ready for acceptance sign-off on live API and browser verification.** While live environment probes (MongoDB/Gemini connectivity) can be run at any time to surface runtime behavior, **three requirements failed code review (`#3`, `#5`, `#6`) and one additional High-severity clue-leak risk (`#2`) was identified**:

1. **Fix `POST /api/claims/:claimId/answer` lifecycle checks (`server/index.js:57-89`):** Require `match.status === 'potential'`, `lost.status === 'active'`, `found.status === 'active'`, and no competing `verified` claim on `foundId`; handle invalid Mongo ObjectIds cleanly instead of returning HTTP `500` (`server/db.js:34`).
2. **Fix `compareOwnershipAnswer` bypasses (`server/ownership.js:24-31`):** Block 500-char keyword-stuffing and negated answers (`not ...`), and classify 1-word non-overlapping guesses against multi-word clues as `'contradicted'` instead of escalating immediately to manual review.
3. **Close lockout bypass across reports (`server/db.js:20, 32`, `server/index.js:42-48`):** Enforce claim/lockout uniqueness per `(foundId, claimantUserId)` (not only `matchId`), add per-item (`foundId`) failed-claim limits/escalation, and rate-limit by `req.user.id`.
4. **Harden clue-leak sanitization (`server/ownership.js:4, 7`):** Normalize plurals/inflections and expand synonym coverage in `leaksHint` before Gemini-generated questions are persisted.
5. **Add HTTP-level Stage 6 automated tests and run skipped Mongo/Gemini checks** before proceeding to live browser acceptance and before starting Stage 7.

## Stage 6 Security Remediation — 2026-12-09

Remediation fixes were implemented for all six audit findings without starting Stage 7, without adding notifications, and without redesigning the UI.

### 1. Private Clue Leakage Protection — **PASS (local/HTTP)** / **NOT VERIFIED (live Gemini)**
- **Original issue:** `leaksHint` (`server/ownership.js`) only compared exact unstemmed lowercase tokens and 8 small hint groups, letting plurals/inflections (`stars`/`star`, `cracked`/`crack`) and variations (`engraving`/`engraved`, `crimson`/`red`) pass `sanitizeOwnershipQuestion`.
- **Files modified:** `server/ownership.js`, `tests/ownership.test.js`.
- **Fix implemented:** Added irregular/regular token stemming (`stemToken`), 5-character prefix & edit-distance-1 similarity (`tokensRelated`), and expanded `hintGroups` (covering marks, attachments, zippers, compartments, initials/engravings, colors, item parts, symbols, damage, and numeric counts). Separated broad `hintGroups` (leak prevention) from `compareSynonymGroups` (answer comparison).
- **Test added:** `question sanitizer removes direct, plural, inflected, and synonymous hints` plus full HTTP response leakage assertions on `/api/reports`, `/api/search`, `/api/matches`, `/api/matches/:matchId`, `/api/matches/:matchId/claims`, and `/api/claims/:claimId` in `tests/ownership.test.js`.
- **Test result:** **PASS** (`npm test`: 18 passed, 0 failed; HTTP & sanitizer tests pass).
- **Remaining limitations:** Live Gemini question generation (`tests/provider-integration.test.js`) remains **SKIPPED / NOT VERIFIED** because `GEMINI_API_KEY` is not configured.

### 2. Claim Authorization and Eligibility — **PASS (local/HTTP)** / **NOT VERIFIED (live Mongo)**
- **Original issue:** `POST /api/claims/:claimId/answer` never re-checked that `match.status === 'potential'`, `lost`/`found` reports remained `active`, or that no competing `verified` claim existed for `foundId`. Invalid IDs caused Mongoose `CastError` HTTP `500` in Mongo mode, and `auth` trusted stale JWT payloads.
- **Files modified:** `server/db.js`, `server/index.js`, `tests/ownership.test.js`.
- **Fix implemented:** Re-verified user existence in `auth` (`server/index.js`), validated record IDs via `isValidRecordId`/`validParamId` returning `400` and handling `CastError` as `400`, blocked starting/answering when `match`, `lost`, or `found` are inactive or another claimant already verified `foundId` (`409`), and enabled user-keyed rate limits (`byUser: true`) on report/claim/answer endpoints.
- **Test added:** HTTP authorization tests (`401` unauthenticated, `403` finder claim start, `404` stranger match/claim access, `400` invalid ID, `409` competing claimant blocked after verification) in `tests/ownership.test.js`.
- **Test result:** **PASS** (HTTP workflow test passed).
- **Remaining limitations:** Live MongoDB `ObjectId` casting and index enforcement remain **NOT VERIFIED** (`MONGODB_TEST_URI` absent). In-memory `rateLimit` still resets on server restart and does not share across multiple server instances.

### 3. Answer-Comparison Hardening — **PASS (deterministic/HTTP)** / **NOT VERIFIED (live Gemini)**
- **Original issue:** `compareOwnershipAnswer` accepted 500-char keyword stuffing and negated statements (`"no red star sticker"`), accepted high recall regardless of precision, and escalated 1-word wrong guesses (`a.length < 2`) straight to `manual_review_required` instead of consuming an attempt.
- **Files modified:** `server/ownership.js`, `tests/ownership.test.js`.
- **Fix implemented:** Added negation-window detection (`hasNegatedMatch`), conflicting color/number checks (`colorsCompatible`, `clueNumbers`), contradictory multi-guess detection, precision (`>= 0.35`) and length caps, `matched.length >= 2` requirement (blocking single-keyword auto-approval), and true-synonym-only `compareSynonymGroups` so non-matching 1-word or long irrelevant guesses return `contradicted` and consume attempts.
- **Test added:** `adversarial answer comparisons reject stuffing, negation, short/long wrong guesses` plus HTTP 3-attempt short-answer sequence in `tests/ownership.test.js`.
- **Test result:** **PASS** (unit and HTTP tests pass).
- **Remaining limitations:** Live Gemini natural-language interpretation (`tests/provider-integration.test.js`) remains **SKIPPED / NOT VERIFIED** (`GEMINI_API_KEY` absent).

### 4. Item-Wide Lockout Bypass Protection — **PASS (local/HTTP)** / **NOT VERIFIED (live Mongo)**
- **Original issue:** Claim uniqueness/lockout was keyed only on `(matchId, claimantUserId)`, allowing a locked claimant to submit a second lost report for the same `foundId` and receive a fresh 3-attempt budget; no item-wide failed-claim cap existed.
- **Files modified:** `server/db.js`, `server/index.js`, `tests/ownership.test.js`.
- **Fix implemented:** Scoped `createClaimIfAbsent` and added a sparse/partial unique Mongo index to enforce one claim per `(foundId, claimantUserId)`, added an item-wide cap (`>= 3` locked/rejected claims on `foundId` returns `423`), prevented duplicate verified claims via admin review (`409`), and left unrelated `foundId` items unaffected.
- **Test added:** Duplicate `(foundId, claimantUserId)` reload test and HTTP test verifying a locked claimant creating a second lost report receives `canStartClaim: false` / `409` while still able to verify an unrelated found item (`found2`).
- **Test result:** **PASS**.
- **Remaining limitations:** MongoDB unique index enforcement on `(foundId, claimantUserId)` is **NOT VERIFIED** live without `MONGODB_TEST_URI`.

### 5. Verification State Consistency & Concurrency — **PASS (local/HTTP)** / **NOT VERIFIED (live browser)**
- **Original issue:** Non-atomic transitions could strand claims in `pending` or point to an already-verified question; revisiting `/matches/:matchId` still displayed "Start verification" after a claim already existed.
- **Files modified:** `server/db.js`, `server/index.js`, `src/App.jsx`, `tests/ownership.test.js`.
- **Fix implemented:** Added `updatedAt` to `schemas.verificationQuestions`, serialized atomic JSON `save(k)`, rolled back `pending` claims on start error, inserted `nextQuestion` before marking the current question `verified`, blocked re-answering non-open questions (`409`), returned `existingClaim` / `itemAlreadyVerified` in `GET /api/matches/:matchId`, updated `MatchDetailsPage` to link to existing claims, added client-side 2–5 clue validation in `ReportPage`, and added read-only finder status rendering in `ClaimVerificationPage`.
- **Test added:** Multi-question progression (`index 0 -> 1 -> verified`), post-verification re-answer rejection (`409`), `existingClaim` match-detail response, and simultaneous `/answer` `Promise.all` race test (`200` + `409`) in `tests/ownership.test.js`.
- **Test result:** **PASS** (API/concurrency tests pass; `npm run build` passes).
- **Remaining limitations:** Live browser rendering/interaction checks for `MatchDetailsPage`, `ClaimVerificationPage`, and `ReportPage` remain **NOT VERIFIED** in a live browser session.

### 6. Admin and Privacy Protections — **PASS (local/HTTP)** / **NOT VERIFIED (live Mongo/browser)**
- **Original issue:** `admin` middleware trusted stale 7-day JWT roles, self-review by an admin was not blocked (and `/api/admin/claims` could leak `privateClues` if the admin was the claimant), and serializer tests passed `attempts: []` instead of testing actual attempt redaction.
- **Files modified:** `server/ownership.js`, `server/index.js`, `tests/ownership.test.js`.
- **Fix implemented:** Re-validated `user.role === 'admin'` from DB on every admin request, filtered self-claims out of `GET /api/admin/claims`, blocked self-review (`403`) and duplicate item verification (`409`) in `POST /api/admin/claims/:claimId/review`, and added `viewerRole` (`claimant`/`finder`/`admin`) to `serializeOwnershipClaim` while keeping `attempts: []` for finders and omitting `privateClues` from all non-admin views.
- **Test added:** Serializer test with non-empty `attempts` confirming finder redaction (`[]`), plus HTTP tests for non-admin `403`, admin self-claim omission/403, independent admin review + audit logs, and immediate `403` rejection after DB role demotion.
- **Test result:** **PASS**.
- **Remaining limitations:** Live Mongo persistence and live browser testing of `/admin/claims` remain **NOT VERIFIED**.

### Remediation Verification Summary & Verdict

- `npm test`: **21 total; 18 passed, 0 failed, 3 skipped** (MongoDB integration and both Gemini tests skipped because `MONGODB_TEST_URI` and `GEMINI_API_KEY` are absent).
- `npm run build`: **PASSED** (Vite 6.4.6 transformed 1,590 modules).
- `node --check` on `server/ownership.js`, `server/db.js`, `server/index.js`, and `tests/ownership.test.js`: **PASSED**.

**Verdict: READY FOR LIVE ACCEPTANCE TESTING (JSON mode / code-level security); NOT YET SIGN-OFF VERIFIED FOR PRODUCTION.**
All identified Stage 6 code-level security defects are remediated and verified by automated unit, adversarial, and HTTP tests against the Express app. Proceed to live acceptance testing once `.env` is configured with `MONGODB_URI` / `MONGODB_TEST_URI` and `GEMINI_API_KEY` so the 3 skipped integration tests and live browser workflows can execute end to end. Do not begin Stage 7 until those live acceptance checks pass.
