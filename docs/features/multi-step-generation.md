# Feature 1: Multi-Step AI Website Generation

## Overview

AI-Web-Builder 2.0 replaces the fire-and-forget generation flow with a durable, observable 6-step pipeline backed by PostgreSQL (`GenerationRun` and `GenerationEvent`) and live Server-Sent Events (SSE).

## 6-Step Pipeline

1. **Requirement Analysis (`requirement_analysis`)** — Extracts structured goals, target audience, sections, and style direction.
2. **Architecture & Planning (`architecture_plan`)** — Plans responsive layout, palette, typography, and component hierarchy.
3. **Component Generation (`component_generation`)** — Generates complete HTML5, Tailwind CSS v4, and interactive JavaScript (with primary + fallback model support).
4. **HTML/CSS/JS Validation (`validation`)** — Runs deterministic static structural and JS syntax balance checks without executing generated JS on the backend.
5. **Automatic Error Correction (`error_correction`)** — When validation reports issues, feeds the exact errors back to the AI for up to 2 repair attempts (recorded in `correctionLogs`). Skipped automatically if validation passes on the first attempt.
6. **Final Output & Preview (`final_output`)** — Persists a `Version` snapshot, updates `WebsiteProject.current_code` and `current_version_index`, logs an assistant `Conversation` message, and marks the run `completed`.

## Durability, Concurrency & Idempotency

- **PostgreSQL as Source of Truth:** Every step transition and emitted SSE event is persisted in `GenerationRun` and `GenerationEvent` with monotonically increasing `seq` numbers. The in-memory `generationBus` (`EventEmitter`) only delivers live notifications to connected SSE clients.
- **Pluggable Dispatcher:** `GenerationJobDispatcher` (`InProcessJobDispatcher` by default) decouples job triggering from `generationService.ts` so Redis/BullMQ can be swapped in later without rewriting orchestration logic.
- **Idempotency & Concurrency:**
  - `@@unique([userId, idempotencyKey])` prevents duplicate billing on retried HTTP calls.
  - Partial unique index `GenerationRun_one_active_per_project_idx` enforces at most one `pending` or `running` run per project at the database level.
- **Stale / Interrupted Run Recovery:** `recoverStaleRuns` marks timed-out `pending`/`running` runs as `failed` (`server_interrupted`) and refunds credits once on server startup or project recovery.

## Credit & Retry Billing Policy

- **Start:** Atomically deducts **5 credits** in the same transaction that creates `GenerationRun`.
- **Failure Refund:** `failAndRefundRun` atomically transitions `pending`/`running` → `failed` with `creditsRefunded = creditsCharged` (at most once). Completed runs can **never** be refunded.
- **User Retry (`POST /api/v2/generation/:runId/retry`):** Creates a **new** `GenerationRun` with `parentRunId` pointing to the failed run (preserving full failure history) and atomically charges **5 credits** for the new attempt (since the failed run's credits were already refunded).

## API & SSE Endpoints

- `POST /api/v2/generation/projects` — Create project + start v2 generation run (`202` / `200` if deduplicated).
- `POST /api/v2/generation/projects/:projectId/start` — Start v2 generation on an existing project.
- `GET /api/v2/generation/projects/:projectId/latest` — Fetch latest run (used for browser refresh recovery).
- `GET /api/v2/generation/:runId` — Fetch run status snapshot.
- `GET /api/v2/generation/:runId/stream` — SSE stream supporting `Last-Event-ID` and `?afterSeq=` replay plus 15s heartbeats.
- `POST /api/v2/generation/:runId/retry` — Retry a failed run.

## Generated-Code Security Policy

- Generated JavaScript is **never** executed on the backend.
- Static validation (`server/services/htmlValidator.ts`) rejects `eval()`, `new Function()`, `document.write()`, and unbalanced JS syntax while **preserving** permitted interactive `<script>` `addEventListener` code.
- Sanitization removes `<object>`, `<embed>`, `<applet>`, `<base>`, `<iframe>`, `<meta http-equiv="refresh">`, inline `on*` event-handler attributes, unsafe URL schemes (`javascript:`, `vbscript:`, `data:text/html`), and non-allowlisted external `<script src>` tags.
- **Remaining Preview Work (Feature 3):** Isolated preview origin with restrictive iframe sandbox permissions and Content Security Policy will be completed in Feature 3 (Responsive Preview).
