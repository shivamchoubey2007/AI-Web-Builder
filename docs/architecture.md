# AI-Web-Builder 2.0 — Architecture, API & Database Reference

## Tech Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7, Better Auth React, Axios, Sonner, Vitest + Testing Library.
- **Backend:** Node.js, Express v5, TypeScript (`tsx`), Prisma v7 (`@prisma/adapter-pg`), Better Auth, OpenAI SDK (OpenRouter), Stripe SDK v23, Zod, Vitest + Supertest.
- **Database:** PostgreSQL (Production: Neon; Local Dev/Test 2.0: isolated Docker `postgres:16-alpine` on `127.0.0.1:5434`).

## Environment Variables
- Production `.env` files are never committed.
- Local isolated 2.0 files (gitignored via `.env.*`):
  - `server/.env.development` → `127.0.0.1:5434/ai_web_builder_dev`
  - `server/.env.test` → `127.0.0.1:5434/ai_web_builder_test`
- Required keys: `PORT`, `DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `TRUSTED_ORIGINS`, `AI_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

## Testing Instructions
```bash
# Server (loads server/.env.test automatically)
cd server && npx tsc --noEmit && npm test

# Client
cd client && npx eslint . && npx tsc -b --noEmit && npm test && npm run build
```

## Changelog (feature/ai-web-builder-2)
- `d1ba1f2` — Phase 0: Isolated DB setup, Vitest + Supertest, Zod & SSE utilities.
- `3c8fd20` — Feature 1: Durable 6-step AI generation pipeline with `GenerationRun`, `GenerationEvent`, static validation, and SSE replay.
- `f9c016a` — Feature 3: Sandboxed responsive preview (`allow-scripts` only), strict CSP, `postMessage` validation, and viewport/zoom controls.
- Current commit — Phase 4/8 quality & security hardening: removed unused `sooner` dependency (0 client vulns), removed `allow-same-origin` from thumbnail iframes, fixed `Preview.tsx` auth guard, resolved all client ESLint errors/warnings, and added project documentation.

## Known Issues
- `server` `npm audit` reports 3 high advisories in `effect` (transitive dev/CLI dependency of `@prisma/config` / `prisma@7.10.1`); fixing requires downgrading Prisma to v6 (`--force`), so it is tracked rather than force-downgraded.
- `client/vite.config.ts` emits a non-blocking Vite `__dirname` CJS/ESM config-loader warning during `vite build`.
- Features 2, 4–12 remain on the 3-batch roadmap in `docs/roadmap.md`.
