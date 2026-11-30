# AI-Web-Builder 2.0 — Feature Status Tracker

Updated: 2026-11-30 on branch `feature/ai-web-builder-2`

| # | Feature | Status | Backend | Frontend | Database | Tests | Security | Completion |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **v2 Foundation (Auth, Credits, Stripe, Isolated DB, Test Harness)** | Complete and verified | Express v5 + Better Auth + Stripe + Zod + SSE | React 19 + Vite 8 + Tailwind v4 | PostgreSQL (`5434`) + 5 Prisma migrations | 7 server smoke + 1 client smoke | Isolated test DB, zero client vulns | 100% |
| **1** | **Multi-Step AI Generation** | Complete and verified | `generationService.ts`, `htmlValidator.ts`, `/api/v2/generation/*` | `LoaderSteps.tsx`, `Projects.tsx`, `Home.tsx` | `GenerationRun`, `GenerationEvent`, partial unique index | 17 server + 2 client tests | Atomic credits, once-only refund, static JS/HTML checks | 100% |
| **2** | **AI Code Editor** | Not implemented | — | `EditorPanel.tsx` (basic v1 click-edit only) | Reuses `Version`, `Conversation` | — | Needs diff preview & XSS-safe patch | 15% (v1 only) |
| **3** | **Responsive Preview** | Complete and verified | — | `ProjectPreview.tsx`, `PreviewToolbar.tsx`, `previewSecurity.ts`, `iframeBridge.ts` | — | 7 client unit/component tests | `sandbox="allow-scripts"` (no `allow-same-origin`), strict CSP, `event.source` + `channelToken` | 100% |
| **4** | **Design System Generation** | Not implemented | — | — | Needs `DesignSystem` | — | CSS variable sanitization | 0% |
| **5** | **GitHub Integration** | Not implemented | — | — | Needs `IntegrationConnection`, `ProjectRepoLink` | — | AES-256-GCM OAuth token encryption, CSRF `state` | 0% |
| **6** | **One-Click Deployment (Vercel)** | Not implemented | — | — | Needs `Deployment` | — | Encrypted Vercel token, RBAC | 0% |
| **7** | **Version History** | Partially implemented | v1 `rollbackToVersion` only | Basic rollback button in `Sidebar.tsx` | `Version` (needs `label`, `parentVersionId`, `metadataJson`, `source`) | — | Ownership check | 25% (v1 only) |
| **8** | **Usage Analytics** | Not implemented | — | — | Needs `AiUsageLog` | — | Strict `userId` scoping | 0% |
| **9** | **Automated Testing (Generated Sites)** | Not implemented | — | — | Needs `TestReport` | — | Sandboxed DOM runner | 0% |
| **10** | **Security Scanner** | Not implemented | — | — | Needs `SecurityReport` | — | Static analysis, secret redaction | 0% |
| **11** | **SEO & Accessibility Audit** | Not implemented | — | — | Needs `AuditReport` | — | Auth + ownership check | 0% |
| **12** | **Team Collaboration** | Not implemented | — | — | Needs `Workspace`, `WorkspaceMember`, `WorkspaceInvite`, `ProjectComment` | — | RBAC middleware (`owner`/`editor`/`viewer`) | 0% |
