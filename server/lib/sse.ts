import { Response } from 'express';

export interface SseStream {
    send: (event: string, data: unknown, id?: string | number) => void;
    close: () => void;
    isClosed: () => boolean;
}

/**
 * Reusable Server-Sent Events (SSE) helper for streaming v2 AI endpoints.
 */
export function createSseStream(res: Response): SseStream {
    let closed = false;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.on('close', () => {
        closed = true;
    });

    return {
        send(event: string, data: unknown, id?: string | number) {
            if (closed || res.writableEnded) return;
            const safeEvent = event.replace(/[\r\n]/g, '');
            if (id !== undefined) {
                const safeId = String(id).replace(/[\r\n]/g, '');
                res.write(`id: ${safeId}\n`);
            }
            res.write(`event: ${safeEvent}\n`);
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        },
        close() {
            if (closed || res.writableEnded) return;
            closed = true;
            res.end();
        },
        isClosed() {
            return closed || res.writableEnded;
        },
    };
}
