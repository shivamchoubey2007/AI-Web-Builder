import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma.js';
import { createSseStream } from '../lib/sse.js';
import {
    AppError,
    generationBus,
    GenerationBusEvent,
    recoverStaleRuns,
    retryGenerationRun,
    startGenerationRun,
} from '../services/generationService.js';

export const createAndStartSchema = z.object({
    initial_prompt: z.string().trim().min(5, 'Prompt must be at least 5 characters').max(4000),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const startRunSchema = z.object({
    prompt: z.string().trim().min(5, 'Prompt must be at least 5 characters').max(4000).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const retryRunSchema = z.object({
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

function handleControllerError(res: Response, error: unknown): void {
    if (error instanceof AppError) {
        res.status(error.statusCode).json({
            message: error.message,
            code: error.code,
            ...(error.meta ?? {}),
        });
        return;
    }
    console.error('[generationController]', (error as Error)?.message ?? error);
    res.status(500).json({ message: 'Internal server error' });
}

/**
 * POST /api/v2/generation/projects
 * Creates a WebsiteProject and starts a durable 6-step GenerationRun.
 */
export const createProjectAndStartGeneration = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const { initial_prompt, idempotencyKey } = req.body as z.infer<typeof createAndStartSchema>;

        const project = await prisma.$transaction(async (tx) => {
            const created = await tx.websiteProject.create({
                data: {
                    name:
                        initial_prompt.length > 50
                            ? `${initial_prompt.substring(0, 47)}...`
                            : initial_prompt,
                    initial_prompt,
                    userId,
                },
            });

            await tx.user.update({
                where: { id: userId },
                data: { totalCreation: { increment: 1 } },
            });

            await tx.conversation.create({
                data: {
                    role: 'user',
                    content: initial_prompt,
                    projectId: created.id,
                },
            });

            return created;
        });

        try {
            const { run, deduplicated } = await startGenerationRun({
                projectId: project.id,
                userId,
                prompt: initial_prompt,
                idempotencyKey,
            });
            res.status(deduplicated ? 200 : 202).json({
                projectId: project.id,
                run,
                deduplicated,
            });
        } catch (startErr) {
            // Clean up empty project if credit check failed before run creation
            if (startErr instanceof AppError && startErr.code === 'INSUFFICIENT_CREDITS') {
                await prisma.websiteProject.delete({ where: { id: project.id } }).catch(() => {});
                await prisma.user
                    .update({ where: { id: userId }, data: { totalCreation: { decrement: 1 } } })
                    .catch(() => {});
            }
            throw startErr;
        }
    } catch (error) {
        handleControllerError(res, error);
    }
};

/**
 * POST /api/v2/generation/projects/:projectId/start
 */
export const startProjectGeneration = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const projectId = String(req.params.projectId);
        const { prompt, idempotencyKey } = (req.body ?? {}) as z.infer<typeof startRunSchema>;

        const { run, deduplicated } = await startGenerationRun({
            projectId,
            userId,
            prompt,
            idempotencyKey,
        });

        res.status(deduplicated ? 200 : 202).json({ run, deduplicated });
    } catch (error) {
        handleControllerError(res, error);
    }
};

/**
 * GET /api/v2/generation/:runId
 */
export const getGenerationRun = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const runId = String(req.params.runId);
        const run = await prisma.generationRun.findUnique({ where: { id: runId } });
        if (!run) {
            res.status(404).json({ message: 'Generation run not found' });
            return;
        }
        if (run.userId !== userId) {
            res.status(403).json({ message: 'Forbidden' });
            return;
        }

        res.json({ run });
    } catch (error) {
        handleControllerError(res, error);
    }
};

/**
 * GET /api/v2/generation/projects/:projectId/latest
 */
export const getLatestProjectGeneration = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const projectId = String(req.params.projectId);
        const project = await prisma.websiteProject.findUnique({ where: { id: projectId } });
        if (!project) {
            res.status(404).json({ message: 'Project not found' });
            return;
        }
        if (project.userId !== userId) {
            res.status(403).json({ message: 'Forbidden' });
            return;
        }

        await recoverStaleRuns({ projectId });

        const run = await prisma.generationRun.findFirst({
            where: { projectId, userId },
            orderBy: { createdAt: 'desc' },
        });

        res.json({ run });
    } catch (error) {
        handleControllerError(res, error);
    }
};

/**
 * POST /api/v2/generation/:runId/retry
 */
export const retryProjectGeneration = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const runId = String(req.params.runId);
        const { idempotencyKey } = (req.body ?? {}) as z.infer<typeof retryRunSchema>;

        const { run, deduplicated } = await retryGenerationRun({
            runId,
            userId,
            idempotencyKey,
        });

        res.status(deduplicated ? 200 : 202).json({ run, deduplicated });
    } catch (error) {
        handleControllerError(res, error);
    }
};

/**
 * GET /api/v2/generation/:runId/stream
 * Replays missed persisted GenerationEvents after `Last-Event-ID` / `?afterSeq=`,
 * then streams live updates via generationBus with 15s heartbeats.
 */
export const streamGenerationEvents = async (req: Request, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const runId = String(req.params.runId);
        const run = await prisma.generationRun.findUnique({ where: { id: runId } });
        if (!run) {
            res.status(404).json({ message: 'Generation run not found' });
            return;
        }
        if (run.userId !== userId) {
            res.status(403).json({ message: 'Forbidden' });
            return;
        }

        const rawAfter =
            (req.headers['last-event-id'] as string | undefined) ??
            (req.query.afterSeq as string | undefined);
        const afterSeq = rawAfter ? Math.max(0, Number.parseInt(rawAfter, 10) || 0) : 0;

        const stream = createSseStream(res);
        stream.send('run:init', { run });

        const missedEvents = await prisma.generationEvent.findMany({
            where: { runId, seq: { gt: afterSeq } },
            orderBy: { seq: 'asc' },
        });

        let lastSentSeq = afterSeq;
        for (const ev of missedEvents) {
            stream.send(ev.event, { ...(ev.payloadJson as Record<string, unknown>), seq: ev.seq }, ev.seq);
            lastSentSeq = Math.max(lastSentSeq, ev.seq);
        }

        const latestRun = await prisma.generationRun.findUnique({ where: { id: runId } });
        if (latestRun?.status === 'completed' || latestRun?.status === 'failed') {
            stream.close();
            return;
        }

        let heartbeatTimer: NodeJS.Timeout | undefined;
        const onEvent = (busEvent: GenerationBusEvent) => {
            if (busEvent.seq <= lastSentSeq || stream.isClosed()) return;
            lastSentSeq = busEvent.seq;
            stream.send(busEvent.event, { ...busEvent.data, seq: busEvent.seq }, busEvent.seq);

            if (busEvent.event === 'run:completed' || busEvent.event === 'run:failed') {
                cleanup();
                stream.close();
            }
        };

        const cleanup = () => {
            if (heartbeatTimer) {
                clearInterval(heartbeatTimer);
                heartbeatTimer = undefined;
            }
            generationBus.off(runId, onEvent);
        };

        generationBus.on(runId, onEvent);
        heartbeatTimer = setInterval(() => {
            if (stream.isClosed()) {
                cleanup();
                return;
            }
            stream.send('heartbeat', { timestamp: new Date().toISOString() });
        }, 15_000);

        req.on('close', () => {
            cleanup();
            stream.close();
        });
    } catch (error) {
        if (!res.headersSent) {
            handleControllerError(res, error);
        }
    }
};
