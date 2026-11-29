import { describe, it, expect, beforeEach, vi } from 'vitest';
import type OpenAI from 'openai';
import prisma from '../lib/prisma.js';
import {
    startGenerationRun,
    executeGenerationRun,
    retryGenerationRun,
    recoverStaleRuns,
    failAndRefundRun,
    GENERATION_CREDIT_COST,
    AppError,
} from '../services/generationService.js';

const VALID_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Generated</title>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
</head>
<body class="bg-slate-900 text-white">
  <main><h1>Hello World</h1></main>
  <script>document.querySelector('h1')?.addEventListener('click', () => {});</script>
</body>
</html>`;

const INVALID_JS_HTML = VALID_HTML.replace(
    "document.querySelector('h1')?.addEventListener('click', () => {});",
    "document.querySelector('h1')?.addEventListener('click', () => {"
);

function createMockAi(sequence: Array<string | Error>): OpenAI {
    let idx = 0;
    return {
        chat: {
            completions: {
                create: vi.fn(async () => {
                    const next = sequence[Math.min(idx++, sequence.length - 1)];
                    if (next instanceof Error) throw next;
                    return {
                        choices: [{ message: { content: next } }],
                    };
                }),
            },
        },
    } as unknown as OpenAI;
}

describe('GenerationService (Feature 1)', () => {
    let userId: string;
    let projectId: string;

    beforeEach(async () => {
        await prisma.generationEvent.deleteMany();
        await prisma.generationRun.deleteMany();
        await prisma.version.deleteMany();
        await prisma.conversation.deleteMany();
        await prisma.websiteProject.deleteMany();
        await prisma.user.deleteMany();

        const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const user = await prisma.user.create({
            data: {
                id: `user-${suffix}`,
                email: `test-${suffix}@example.com`,
                name: 'Test User',
                credits: 20,
            },
        });
        userId = user.id;

        const project = await prisma.websiteProject.create({
            data: {
                name: 'Test Portfolio',
                initial_prompt: 'Build a modern developer portfolio',
                userId,
            },
        });
        projectId = project.id;
    });

    it('runs all 6 pipeline stages successfully and persists Version + GenerationEvents', async () => {
        const mockAi = createMockAi([
            JSON.stringify({ goal: 'Portfolio', sections: ['Hero', 'Projects'] }),
            JSON.stringify({ layout: 'Single page', palette: 'Dark indigo' }),
            VALID_HTML,
        ]);

        const { run, deduplicated } = await startGenerationRun({
            projectId,
            userId,
            idempotencyKey: 'idem-1',
            skipDispatch: true,
        });
        expect(deduplicated).toBe(false);
        expect(run.creditsCharged).toBe(GENERATION_CREDIT_COST);

        const userAfterStart = await prisma.user.findUnique({ where: { id: userId } });
        expect(userAfterStart?.credits).toBe(15);

        const finished = await executeGenerationRun(run.id, mockAi);
        expect(finished?.status).toBe('completed');
        expect(finished?.versionId).toBeTruthy();
        expect(finished?.creditsRefunded).toBe(0);

        const steps = finished?.stepsJson as Array<{ step: string; status: string }>;
        expect(steps.find((s) => s.step === 'requirement_analysis')?.status).toBe('completed');
        expect(steps.find((s) => s.step === 'architecture_plan')?.status).toBe('completed');
        expect(steps.find((s) => s.step === 'component_generation')?.status).toBe('completed');
        expect(steps.find((s) => s.step === 'validation')?.status).toBe('completed');
        expect(steps.find((s) => s.step === 'error_correction')?.status).toBe('skipped');
        expect(steps.find((s) => s.step === 'final_output')?.status).toBe('completed');

        const updatedProject = await prisma.websiteProject.findUnique({ where: { id: projectId } });
        expect(updatedProject?.current_code).toContain('<h1>Hello World</h1>');

        const events = await prisma.generationEvent.findMany({
            where: { runId: run.id },
            orderBy: { seq: 'asc' },
        });
        expect(events.length).toBeGreaterThanOrEqual(12);
        expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
        expect(events[events.length - 1].event).toBe('run:completed');

        // Completed run cannot be refunded
        const refundAttempt = await failAndRefundRun(run.id, 'internal_error', 'Should not refund');
        expect(refundAttempt.refunded).toBe(false);
    });

    it('detects invalid output and succeeds via automatic error correction', async () => {
        const mockAi = createMockAi([
            JSON.stringify({ goal: 'Portfolio' }),
            JSON.stringify({ layout: 'Single page' }),
            INVALID_JS_HTML,
            VALID_HTML,
        ]);

        const { run } = await startGenerationRun({ projectId, userId, skipDispatch: true });
        const finished = await executeGenerationRun(run.id, mockAi);

        expect(finished?.status).toBe('completed');
        expect(finished?.retryCount).toBe(1);
        const steps = finished?.stepsJson as Array<{ step: string; status: string }>;
        expect(steps.find((s) => s.step === 'error_correction')?.status).toBe('completed');
    });

    it('fails and refunds credits exactly once when max correction attempts are exceeded', async () => {
        const mockAi = createMockAi([
            JSON.stringify({ goal: 'Portfolio' }),
            JSON.stringify({ layout: 'Single page' }),
            INVALID_JS_HTML,
            INVALID_JS_HTML,
            INVALID_JS_HTML,
        ]);

        const { run } = await startGenerationRun({ projectId, userId, skipDispatch: true });
        const finished = await executeGenerationRun(run.id, mockAi);

        expect(finished?.status).toBe('failed');
        expect(finished?.failureReason).toBe('max_retries_exceeded');
        expect(finished?.creditsRefunded).toBe(GENERATION_CREDIT_COST);

        // Second refund attempt is a no-op
        const secondRefund = await failAndRefundRun(run.id, 'max_retries_exceeded', 'Duplicate');
        expect(secondRefund.refunded).toBe(false);

        const userAfter = await prisma.user.findUnique({ where: { id: userId } });
        expect(userAfter?.credits).toBe(20);
    });

    it('handles AI provider failure and refunds credits once', async () => {
        const mockAi = createMockAi([new Error('OpenRouter 503')]);

        const { run } = await startGenerationRun({ projectId, userId, skipDispatch: true });
        const finished = await executeGenerationRun(run.id, mockAi);

        expect(finished?.status).toBe('failed');
        expect(finished?.failureReason).toBe('provider_error');
        expect(finished?.creditsRefunded).toBe(GENERATION_CREDIT_COST);

        const userAfter = await prisma.user.findUnique({ where: { id: userId } });
        expect(userAfter?.credits).toBe(20);
    });

    it('enforces idempotency, prevents concurrent runs, and blocks insufficient credits', async () => {
        const first = await startGenerationRun({
            projectId,
            userId,
            idempotencyKey: 'same-key',
            skipDispatch: true,
        });
        expect(first.deduplicated).toBe(false);

        // Same idempotencyKey returns existing run without extra charge
        const dup = await startGenerationRun({
            projectId,
            userId,
            idempotencyKey: 'same-key',
            skipDispatch: true,
        });
        expect(dup.deduplicated).toBe(true);
        expect(dup.run.id).toBe(first.run.id);

        // Different key while active is rejected (409)
        await expect(
            startGenerationRun({
                projectId,
                userId,
                idempotencyKey: 'other-key',
                skipDispatch: true,
            })
        ).rejects.toMatchObject({ statusCode: 409 });

        const userAfter = await prisma.user.findUnique({ where: { id: userId } });
        expect(userAfter?.credits).toBe(15);

        // Mark user credits to 2 and test insufficient credits on a second project
        await prisma.user.update({ where: { id: userId }, data: { credits: 2 } });
        const p2 = await prisma.websiteProject.create({
            data: { name: 'P2', initial_prompt: 'Landing page', userId },
        });
        await expect(
            startGenerationRun({ projectId: p2.id, userId, skipDispatch: true })
        ).rejects.toBeInstanceOf(AppError);
    });

    it('creates linked retry run with parentRunId and charges credits for the new attempt', async () => {
        const mockAiFail = createMockAi([new Error('Network timeout')]);
        const { run: failedRun } = await startGenerationRun({ projectId, userId, skipDispatch: true });
        await executeGenerationRun(failedRun.id, mockAiFail);

        // Refunded back to 20
        expect((await prisma.user.findUnique({ where: { id: userId } }))?.credits).toBe(20);

        const { run: retryRun } = await retryGenerationRun({
            runId: failedRun.id,
            userId,
            skipDispatch: true,
        });
        expect(retryRun.parentRunId).toBe(failedRun.id);
        expect((await prisma.user.findUnique({ where: { id: userId } }))?.credits).toBe(15);
    });

    it('recovers stale/interrupted runs and refunds credits once', async () => {
        const { run } = await startGenerationRun({ projectId, userId, skipDispatch: true });
        await prisma.generationRun.update({
            where: { id: run.id },
            data: {
                status: 'running',
                heartbeatAt: new Date(Date.now() - 10 * 60 * 1000),
            },
        });

        const recovered = await recoverStaleRuns({ projectId, staleTimeoutMs: 60_000 });
        expect(recovered).toBe(1);

        const updated = await prisma.generationRun.findUnique({ where: { id: run.id } });
        expect(updated?.status).toBe('failed');
        expect(updated?.failureReason).toBe('server_interrupted');
        expect(updated?.creditsRefunded).toBe(GENERATION_CREDIT_COST);
        expect((await prisma.user.findUnique({ where: { id: userId } }))?.credits).toBe(20);
    });
});
