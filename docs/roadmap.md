# AI-Web-Builder 2.0 — Development Roadmap (3-Day Batches)

## Completed
- **Phase 0 (`d1ba1f2`):** Branch `feature/ai-web-builder-2`, isolated Docker PostgreSQL (`5434`), Vitest + Supertest, Zod middleware, SSE utility.
- **Feature 1 (`3c8fd20`):** Durable 6-step AI generation pipeline, `GenerationRun` + `GenerationEvent`, static HTML/JS validator, SSE replay, retry lineage.
- **Feature 3 (`f9c016a`):** Sandboxed responsive preview (`375px`, `412px`, `768px`, `100%`, custom `280–1920px`, zoom, fit-to-screen), strict CSP, `postMessage` validation, live `SYNC_HTML`.
- **Quality & Security Hardening (current batch):** Removed unused `sooner` package (0 client vulnerabilities), fixed `allow-same-origin` on thumbnail iframes in `Community.tsx` and `MyProjects.tsx`, fixed `Preview.tsx` auth guard, resolved all 25 ESLint errors and 6 warnings.

---

## Batch 1 (Days 1–3): Design System, Version History 2.0 & Usage Analytics

### Day 1 — Feature 4: Design System Generation
- **Deliverables:** `DesignSystem` Prisma model + migration, `GET/PUT /api/v2/projects/:projectId/design-system`, `POST .../generate`, `DesignSystemPanel.tsx` with live CSS variable sync into `ProjectPreview`.
- **Dependencies:** Feature 1, Feature 3.
- **Testing:** Schema validation, CSS value sanitization, persistence, component tests.
- **Commit:** `feat(v2): implement design system generation and theme studio`

### Day 2 — Feature 7: Version History 2.0
- **Deliverables:** Extend `Version` (`label`, `parentVersionId`, `source`, `metadataJson`), `GET /api/v2/projects/:projectId/versions`, `GET .../diff`, `POST .../restore` (non-destructive new head snapshot), `VersionHistoryDrawer.tsx` with diff viewer.
- **Dependencies:** Feature 1.
- **Testing:** Snapshot creation, diff accuracy, non-destructive restore, ownership checks.
- **Commit:** `feat(v2): implement version history snapshots, diffing, and restore`

### Day 3 — Feature 8: Usage Analytics
- **Deliverables:** `AiUsageLog` Prisma model + migration, usage instrumentation in `generationService.ts`, `GET /api/v2/analytics/usage`, `UsageAnalytics.tsx` dashboard.
- **Dependencies:** Feature 1.
- **Testing:** Token/credit/duration logging, aggregation accuracy, user isolation.
- **Commit:** `feat(v2): implement AI usage analytics and cost tracking`

---

## Batch 2 (Days 4–6): AI Code Editor & Quality Auditors

### Day 4 — Feature 2: AI Code Editor
- **Deliverables:** `POST /api/v2/projects/:projectId/ai-edit` (SSE streaming context-aware component edit/regeneration), split-pane code editor + natural-language bar + diff **Approve / Reject** workflow.
- **Dependencies:** Features 1, 3, 4, 7.
- **Testing:** Targeted selector edit, approve vs. reject persistence, streaming error recovery.
- **Commit:** `feat(v2): implement streaming AI code editor with diff approval`

### Day 5 — Feature 10 & Feature 11: Security Scanner + SEO/Accessibility Audit
- **Deliverables:** `SecurityReport` and `AuditReport` models + migrations, static secret/unsafe-code/CDN scanner (`POST .../security/scan`), SEO/a11y/perf analyzer + AI auto-fix (`POST .../audit`, `POST .../audit/fix`), `AuditPanels.tsx`.
- **Dependencies:** Features 1, 3.
- **Testing:** Secret/XSS pattern detection, missing meta/alt/landmark scoring, report persistence.
- **Commit:** `feat(v2): implement security scanner and SEO/accessibility auditor`

### Day 6 — Feature 9: Automated Testing for Generated Sites
- **Deliverables:** `TestReport` model + migration, `POST /api/v2/projects/:projectId/tests/run` (sandboxed DOM/HTML/interactive assertion runner), `TestRunnerPanel.tsx`.
- **Dependencies:** Features 1, 2.
- **Testing:** Valid vs. broken generated site detection, report persistence, sandbox safety.
- **Commit:** `feat(v2): implement automated generated-site test runner`

---

## Batch 3 (Days 7–9): GitHub, Vercel Deployment & Team Collaboration

### Day 7 — Feature 5: GitHub Integration
- **Deliverables:** `IntegrationConnection` & `ProjectRepoLink` models, AES-256-GCM token encryption, GitHub OAuth (`connect`/`callback` with CSRF `state`), `POST /api/v2/projects/:projectId/github/export`, `GitHubExportModal.tsx`.
- **Dependencies:** Features 1, 7.
- **Testing:** Mocked GitHub API repo creation, commit/push, token encryption/decryption.
- **Commit:** `feat(v2): implement GitHub OAuth and repository export`

### Day 8 — Feature 6: One-Click Vercel Deployment
- **Deliverables:** `Deployment` model, Vercel token/OAuth connection, `POST /api/v2/projects/:projectId/deploy`, `GET .../deployments/:id` (status, build logs, live URL), `DeployModal.tsx`.
- **Dependencies:** Features 1, 5.
- **Testing:** Mocked Vercel API deployment lifecycle, status/log persistence, ownership checks.
- **Commit:** `feat(v2): implement one-click Vercel deployment`

### Day 9 — Feature 12: Team Collaboration
- **Deliverables:** `Workspace`, `WorkspaceMember`, `WorkspaceInvite`, `ProjectComment` models, RBAC middleware (`owner`/`editor`/`viewer`), invite acceptance, element-pinned comments, live presence/optimistic locking.
- **Dependencies:** Features 1, 6, 7.
- **Testing:** RBAC permission matrix, expiring invite tokens, comment lifecycle, concurrent edit conflict handling.
- **Commit:** `feat(v2): implement team workspaces, RBAC, and collaboration`
