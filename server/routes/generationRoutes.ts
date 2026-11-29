import express from 'express';
import { protect } from '../middlewares/auth.js';
import { validateRequest } from '../middlewares/validate.js';
import { createRateLimiter } from '../middlewares/rateLimit.js';
import {
    createAndStartSchema,
    createProjectAndStartGeneration,
    getGenerationRun,
    getLatestProjectGeneration,
    retryProjectGeneration,
    retryRunSchema,
    startProjectGeneration,
    startRunSchema,
    streamGenerationEvents,
} from '../controllers/generationController.js';

const generationRouter = express.Router();

const generationRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
});

generationRouter.post(
    '/projects',
    protect,
    generationRateLimiter,
    validateRequest(createAndStartSchema, 'body'),
    createProjectAndStartGeneration
);

generationRouter.post(
    '/projects/:projectId/start',
    protect,
    generationRateLimiter,
    validateRequest(startRunSchema, 'body'),
    startProjectGeneration
);

generationRouter.get('/projects/:projectId/latest', protect, getLatestProjectGeneration);
generationRouter.get('/:runId', protect, getGenerationRun);
generationRouter.get('/:runId/stream', protect, streamGenerationEvents);

generationRouter.post(
    '/:runId/retry',
    protect,
    generationRateLimiter,
    validateRequest(retryRunSchema, 'body'),
    retryProjectGeneration
);

export default generationRouter;
