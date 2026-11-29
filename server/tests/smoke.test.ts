import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import app from '../server.js';
import prisma from '../lib/prisma.js';
import { validateRequest } from '../middlewares/validate.js';
import { createSseStream } from '../lib/sse.js';
import type { Request, Response } from 'express';

describe('AI-Web-Builder Phase 0 Server Smoke Tests', () => {
    it('uses the isolated test database (never production)', () => {
        const dbUrl = process.env.DATABASE_URL ?? '';
        expect(dbUrl).toContain('127.0.0.1:5434');
        expect(dbUrl).toContain('ai_web_builder_test');
        expect(dbUrl).not.toContain('neon.tech');
    });

    it('GET / returns 200 Server is Live!', async () => {
        const res = await request(app).get('/');
        expect(res.status).toBe(200);
        expect(res.text).toBe('Server is Live!');
    });

    it('rejects unauthenticated access to protected user & project routes', async () => {
        const creditsRes = await request(app).get('/api/user/credits');
        expect(creditsRes.status).toBe(401);

        const createRes = await request(app)
            .post('/api/user/project')
            .send({ initial_prompt: 'Test site' });
        expect(createRes.status).toBe(401);

        const previewRes = await request(app).get('/api/project/preview/nonexistent');
        expect(previewRes.status).toBe(401);
    });

    it('GET /api/project/published queries isolated Postgres cleanly', async () => {
        const res = await request(app).get('/api/project/published');
        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('projects');
        expect(Array.isArray(res.body.projects)).toBe(true);

        const count = await prisma.websiteProject.count();
        expect(typeof count).toBe('number');
    });
});

describe('Phase 0 Utilities: Zod validateRequest & SSE stream', () => {
    it('validateRequest returns 400 with structured issues on invalid payload', () => {
        const schema = z.object({ prompt: z.string().min(3) });
        const middleware = validateRequest(schema, 'body');

        const req = { body: { prompt: 'a' } } as Request;
        const json = vi.fn();
        const status = vi.fn(() => ({ json }));
        const res = { status } as unknown as Response;
        const next = vi.fn();

        middleware(req, res, next);
        expect(status).toHaveBeenCalledWith(400);
        expect(json).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Validation failed',
                errors: expect.arrayContaining([
                    expect.objectContaining({ path: 'prompt' }),
                ]),
            })
        );
        expect(next).not.toHaveBeenCalled();
    });

    it('validateRequest passes parsed data and calls next on valid payload', () => {
        const schema = z.object({ prompt: z.string().trim().min(3) });
        const middleware = validateRequest(schema, 'body');

        const req = { body: { prompt: '  hello world  ' } } as Request;
        const res = {} as Response;
        const next = vi.fn();

        middleware(req, res, next);
        expect(req.body).toEqual({ prompt: 'hello world' });
        expect(next).toHaveBeenCalledOnce();
    });

    it('createSseStream writes formatted SSE events and closes cleanly', () => {
        const writes: string[] = [];
        const res = {
            writableEnded: false,
            setHeader: vi.fn(),
            flushHeaders: vi.fn(),
            on: vi.fn(),
            write: vi.fn((chunk: string) => {
                writes.push(chunk);
                return true;
            }),
            end: vi.fn(() => {
                (res as { writableEnded: boolean }).writableEnded = true;
            }),
        } as unknown as Response;

        const stream = createSseStream(res);
        stream.send('step', { name: 'analysis', status: 'done' });
        expect(writes.join('')).toContain('event: step\n');
        expect(writes.join('')).toContain('data: {"name":"analysis","status":"done"}\n\n');

        stream.close();
        expect(stream.isClosed()).toBe(true);
    });
});
