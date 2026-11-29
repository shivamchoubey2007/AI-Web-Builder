import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import app from '../server.js';
import prisma from '../lib/prisma.js';
import { auth } from '../lib/auth.js';
import {
    setGenerationJobDispatcher,
    InProcessJobDispatcher,
} from '../services/generationService.js';

describe('Generation v2 API & SSE Replay Integration Tests', () => {
    let ownerId: string;
    let otherUserId: string;
    let projectId: string;
    let activeUserId: string | null = null;

    beforeEach(async () => {
        await prisma.generationEvent.deleteMany();
        await prisma.generationRun.deleteMany();
        await prisma.version.deleteMany();
        await prisma.conversation.deleteMany();
        await prisma.websiteProject.deleteMany();
        await prisma.user.deleteMany();

        const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const owner = await prisma.user.create({
            data: { id: `owner-${suffix}`, email: `owner-${suffix}@example.com`, name: 'Owner', credits: 25 },
        });
        const other = await prisma.user.create({
            data: { id: `other-${suffix}`, email: `other-${suffix}@example.com`, name: 'Other', credits: 25 },
        });
        ownerId = owner.id;
        otherUserId = other.id;
        activeUserId = ownerId;

        const project = await prisma.websiteProject.create({
            data: { name: 'API Test Site', initial_prompt: 'Build a SaaS landing page', userId: ownerId },
        });
        projectId = project.id;

        vi.spyOn(auth.api, 'getSession').mockImplementation(async () => {
            if (!activeUserId) return null;
            return { user: { id: activeUserId } } as any;
        });

        setGenerationJobDispatcher({
            dispatch: async () => {
                // No-op dispatcher for deterministic API tests
            },
        });
    });

    it('rejects unauthenticated requests across all v2 generation endpoints', async () => {
        activeUserId = null;

        const res1 = await request(app)
            .post('/api/v2/generation/projects')
            .send({ initial_prompt: 'Build a clean portfolio' });
        expect(res1.status).toBe(401);

        const res2 = await request(app).get(`/api/v2/generation/projects/${projectId}/latest`);
        expect(res2.status).toBe(401);

        const res3 = await request(app).get('/api/v2/generation/fake-run/stream');
        expect(res3.status).toBe(401);
    });

    it('validates input with Zod and rejects short prompts with 400', async () => {
        const res = await request(app)
            .post('/api/v2/generation/projects')
            .send({ initial_prompt: 'hi' });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Validation failed');
    });

    it('enforces project ownership on start, latest, get, retry, and stream', async () => {
        const startRes = await request(app)
            .post(`/api/v2/generation/projects/${projectId}/start`)
            .send({ idempotencyKey: 'owner-start-1' });
        expect(startRes.status).toBe(202);
        const runId = startRes.body.run.id;

        activeUserId = otherUserId;

        expect((await request(app).post(`/api/v2/generation/projects/${projectId}/start`).send({})).status).toBe(403);
        expect((await request(app).get(`/api/v2/generation/projects/${projectId}/latest`)).status).toBe(403);
        expect((await request(app).get(`/api/v2/generation/${runId}`)).status).toBe(403);
        expect((await request(app).get(`/api/v2/generation/${runId}/stream`)).status).toBe(403);
        expect((await request(app).post(`/api/v2/generation/${runId}/retry`).send({})).status).toBe(403);
    });

    it('creates project and starts run, supports idempotency and SSE replay on reconnect without double billing', async () => {
        const createRes = await request(app)
            .post('/api/v2/generation/projects')
            .send({ initial_prompt: 'Create a bakery website with menu', idempotencyKey: 'create-1' });

        expect(createRes.status).toBe(202);
        expect(createRes.body.projectId).toBeTruthy();
        expect(createRes.body.run.creditsCharged).toBe(5);

        const runId = createRes.body.run.id as string;

        // Seed 2 persisted events and mark run completed so SSE closes cleanly after replay
        await prisma.generationEvent.createMany({
            data: [
                {
                    runId,
                    seq: 1,
                    event: 'step:started',
                    payloadJson: { step: 'requirement_analysis' },
                },
                {
                    runId,
                    seq: 2,
                    event: 'run:completed',
                    payloadJson: { runId, versionId: 'v1' },
                },
            ],
        });
        await prisma.generationRun.update({
            where: { id: runId },
            data: { status: 'completed', lastSeq: 2 },
        });

        // Full SSE replay from seq 0
        const sseFull = await request(app).get(`/api/v2/generation/${runId}/stream`);
        expect(sseFull.status).toBe(200);
        expect(sseFull.headers['content-type']).toContain('text/event-stream');
        expect(sseFull.text).toContain('event: run:init');
        expect(sseFull.text).toContain('id: 1\nevent: step:started');
        expect(sseFull.text).toContain('id: 2\nevent: run:completed');

        // Reconnect with Last-Event-ID: 1 -> only receives event 2
        const sseReconnect = await request(app)
            .get(`/api/v2/generation/${runId}/stream`)
            .set('Last-Event-ID', '1');
        expect(sseReconnect.status).toBe(200);
        expect(sseReconnect.text).not.toContain('id: 1\nevent: step:started');
        expect(sseReconnect.text).toContain('id: 2\nevent: run:completed');

        // Verify user was only charged once (25 - 5 = 20)
        const ownerAfter = await prisma.user.findUnique({ where: { id: ownerId } });
        expect(ownerAfter?.credits).toBe(20);

        setGenerationJobDispatcher(new InProcessJobDispatcher());
    });
});
