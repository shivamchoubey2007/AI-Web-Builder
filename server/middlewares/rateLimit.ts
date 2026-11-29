import { Request, Response, NextFunction } from 'express';

interface RateLimitOptions {
    windowMs: number;
    maxRequests: number;
}

/**
 * Simple in-memory per-user sliding-window rate limiter.
 */
export function createRateLimiter(options: RateLimitOptions) {
    const hits = new Map<string, number[]>();

    return (req: Request, res: Response, next: NextFunction): void => {
        if (process.env.NODE_ENV === 'test' && req.headers['x-enable-rate-limit'] !== 'true') {
            next();
            return;
        }

        const key = req.userId || req.ip || 'anonymous';
        const now = Date.now();
        const windowStart = now - options.windowMs;
        const recent = (hits.get(key) ?? []).filter((ts) => ts > windowStart);

        if (recent.length >= options.maxRequests) {
            const retryAfterSec = Math.ceil((recent[0] + options.windowMs - now) / 1000);
            res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
            res.status(429).json({
                message: 'Too many generation requests. Please wait before trying again.',
            });
            return;
        }

        recent.push(now);
        hits.set(key, recent);
        next();
    };
}
