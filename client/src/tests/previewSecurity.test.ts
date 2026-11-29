import { describe, it, expect } from 'vitest';
import {
    PREVIEW_CSP,
    MAX_PREVIEW_HTML_BYTES,
    injectPreviewCsp,
    stripInjectedPreviewArtifacts,
    parseIframeMessage,
} from '@/lib/previewSecurity';

describe('previewSecurity', () => {
    it('defines a restrictive CSP without unrestricted img-src https: and with object/base/form/connect locked down', () => {
        expect(PREVIEW_CSP).toContain("default-src 'none'");
        expect(PREVIEW_CSP).toContain("object-src 'none'");
        expect(PREVIEW_CSP).toContain("base-uri 'none'");
        expect(PREVIEW_CSP).toContain("form-action 'none'");
        expect(PREVIEW_CSP).toContain("connect-src 'none'");
        expect(PREVIEW_CSP).not.toMatch(/img-src[^;]*\bhttps:\s/);
    });

    it('injects CSP meta tag into <head> and strips all preview artifacts cleanly', () => {
        const raw = '<!DOCTYPE html><html><head><title>Hi</title></head><body><h1 class="ai-selected-element" data-ai-selected="true">Hello</h1></body></html>';
        const withCsp = injectPreviewCsp(raw);
        expect(withCsp).toContain('id="ai-preview-csp"');
        expect(withCsp).toContain('http-equiv="Content-Security-Policy"');

        const withAllInjected = withCsp.replace(
            '</body>',
            '<style id="ai-preview-style">.x{}</style><script id="ai-preview-script">console.log(1)</script></body>'
        );
        const cleaned = stripInjectedPreviewArtifacts(withAllInjected);
        expect(cleaned).not.toContain('ai-preview-csp');
        expect(cleaned).not.toContain('ai-preview-style');
        expect(cleaned).not.toContain('ai-preview-script');
        expect(cleaned).not.toContain('ai-selected-element');
        expect(cleaned).not.toContain('data-ai-selected');
        expect(cleaned).toContain('<h1 class="">Hello</h1>');
    });

    it('validates event.source, opaque origin "null", channelToken, and payload schema', () => {
        const fakeIframeWin = {} as Window;
        const otherWin = {} as Window;
        const token = 'tok-123';

        // Valid ELEMENT_SELECTED
        const validEvent = {
            source: fakeIframeWin,
            origin: 'null',
            data: {
                type: 'ELEMENT_SELECTED',
                channelToken: token,
                payload: {
                    tagName: 'H1',
                    className: 'text-xl',
                    text: 'Title',
                    styles: {
                        padding: '0px',
                        margin: '0px',
                        backgroundColor: 'transparent',
                        color: 'rgb(255, 255, 255)',
                        fontSize: '24px',
                    },
                },
            },
        } as unknown as MessageEvent;
        expect(parseIframeMessage(validEvent, fakeIframeWin, token)?.type).toBe('ELEMENT_SELECTED');

        // Reject wrong source
        expect(parseIframeMessage({ ...validEvent, source: otherWin } as MessageEvent, fakeIframeWin, token)).toBeNull();

        // Reject non-opaque origin
        expect(parseIframeMessage({ ...validEvent, origin: 'https://evil.com' } as MessageEvent, fakeIframeWin, token)).toBeNull();

        // Reject mismatched channelToken
        expect(
            parseIframeMessage(
                { ...validEvent, data: { ...validEvent.data, channelToken: 'wrong' } } as MessageEvent,
                fakeIframeWin,
                token
            )
        ).toBeNull();

        // Reject unknown message type
        expect(
            parseIframeMessage(
                { ...validEvent, data: { type: 'ADMIN_ACTION', channelToken: token } } as MessageEvent,
                fakeIframeWin,
                token
            )
        ).toBeNull();

        // Reject oversized CODE_SNAPSHOT
        expect(
            parseIframeMessage(
                {
                    source: fakeIframeWin,
                    origin: 'null',
                    data: {
                        type: 'CODE_SNAPSHOT',
                        channelToken: token,
                        requestId: 'req-1',
                        html: 'x'.repeat(MAX_PREVIEW_HTML_BYTES + 1),
                    },
                } as unknown as MessageEvent,
                fakeIframeWin,
                token
            )
        ).toBeNull();
    });
});
