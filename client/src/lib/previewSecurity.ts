export const MAX_PREVIEW_HTML_BYTES = 2 * 1024 * 1024; // 2 MB

export const PREVIEW_CSP = [
    "default-src 'none'",
    "script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdn.tailwindcss.com https://unpkg.com https://cdnjs.cloudflare.com",
    "style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
    'font-src https://fonts.gstatic.com data:',
    "img-src 'self' data: blob: https://placehold.co https://images.unsplash.com https://saasly.prebuiltui.com",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

export interface SelectedElementPayload {
    tagName: string;
    className: string;
    text: string;
    domPath?: string;
    styles: {
        padding: string;
        margin: string;
        backgroundColor: string;
        color: string;
        fontSize: string;
    };
}

export type ValidatedIframeMessage =
    | { type: 'ELEMENT_SELECTED'; channelToken: string; payload: SelectedElementPayload }
    | { type: 'CLEAR_SELECTION'; channelToken: string }
    | { type: 'CODE_SNAPSHOT'; channelToken: string; requestId: string; html: string }
    | { type: 'PREVIEW_READY'; channelToken: string };

export function createChannelToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `ch_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

export function injectPreviewCsp(html: string): string {
    if (!html) return '';
    const cspMeta = `<meta id="ai-preview-csp" http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
    const withoutExistingCsp = html.replace(/<meta\b[^>]*id=["']ai-preview-csp["'][^>]*>/gi, '');
    if (/<head\b[^>]*>/i.test(withoutExistingCsp)) {
        return withoutExistingCsp.replace(/<head\b[^>]*>/i, (match) => `${match}\n${cspMeta}`);
    }
    return `${cspMeta}\n${withoutExistingCsp}`;
}

export function stripInjectedPreviewArtifacts(html: string): string {
    if (!html) return '';
    return html
        .replace(/<meta\b[^>]*id=["']ai-preview-csp["'][^>]*>\s*/gi, '')
        .replace(/<style\b[^>]*id=["']ai-preview-style["'][^>]*>[\s\S]*?<\/style>\s*/gi, '')
        .replace(/<script\b[^>]*id=["']ai-preview-script["'][^>]*>[\s\S]*?<\/script>\s*/gi, '')
        .replace(/\s*data-ai-selected=["'][^"']*["']/gi, '')
        .replace(/\bai-selected-element\b/g, '')
        .trim();
}

function isString(val: unknown): val is string {
    return typeof val === 'string';
}

export function parseIframeMessage(
    event: MessageEvent,
    expectedSource: Window | null | undefined,
    expectedChannelToken: string
): ValidatedIframeMessage | null {
    if (!expectedSource || event.source !== expectedSource) {
        return null;
    }

    // sandbox="allow-scripts" without allow-same-origin yields an opaque "null" origin
    if (event.origin !== 'null') {
        return null;
    }

    const data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return null;
    }

    if (data.channelToken !== expectedChannelToken) {
        return null;
    }

    switch (data.type) {
        case 'CLEAR_SELECTION':
            return { type: 'CLEAR_SELECTION', channelToken: expectedChannelToken };

        case 'PREVIEW_READY':
            return { type: 'PREVIEW_READY', channelToken: expectedChannelToken };

        case 'CODE_SNAPSHOT': {
            if (!isString(data.requestId) || !isString(data.html)) {
                return null;
            }
            if (data.html.length > MAX_PREVIEW_HTML_BYTES) {
                return null;
            }
            return {
                type: 'CODE_SNAPSHOT',
                channelToken: expectedChannelToken,
                requestId: data.requestId,
                html: data.html,
            };
        }

        case 'ELEMENT_SELECTED': {
            const payload = data.payload as Record<string, unknown> | undefined;
            if (!payload || typeof payload !== 'object') return null;
            const styles = payload.styles as Record<string, unknown> | undefined;
            if (!styles || typeof styles !== 'object') return null;

            if (
                !isString(payload.tagName) ||
                !isString(payload.className) ||
                !isString(payload.text) ||
                !isString(styles.padding) ||
                !isString(styles.margin) ||
                !isString(styles.backgroundColor) ||
                !isString(styles.color) ||
                !isString(styles.fontSize)
            ) {
                return null;
            }

            return {
                type: 'ELEMENT_SELECTED',
                channelToken: expectedChannelToken,
                payload: {
                    tagName: payload.tagName,
                    className: payload.className,
                    text: payload.text,
                    domPath: isString(payload.domPath) ? payload.domPath : undefined,
                    styles: {
                        padding: styles.padding,
                        margin: styles.margin,
                        backgroundColor: styles.backgroundColor,
                        color: styles.color,
                        fontSize: styles.fontSize,
                    },
                },
            };
        }

        default:
            return null;
    }
}
