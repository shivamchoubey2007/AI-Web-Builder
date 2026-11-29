import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';

type RequestPart = 'body' | 'query' | 'params';

/**
 * Reusable Zod validation middleware for v2 endpoints.
 * Validates the target part of `req`; assigns parsed `body` directly and
 * stores parsed `query`/`params` on `res.locals.validated[part]` (Express 5 safe).
 */
export function validateRequest<T>(schema: ZodSchema<T>, part: RequestPart = 'body') {
    return (req: Request, res: Response, next: NextFunction): void => {
        const result = schema.safeParse(req[part]);
        if (!result.success) {
            res.status(400).json({
                message: 'Validation failed',
                errors: formatZodError(result.error),
            });
            return;
        }
        if (part === 'body') {
            req.body = result.data;
        } else {
            res.locals.validated = {
                ...(res.locals.validated as Record<string, unknown> | undefined),
                [part]: result.data,
            };
        }
        next();
    };
}

export function formatZodError(error: ZodError): Array<{ path: string; message: string }> {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }));
}
