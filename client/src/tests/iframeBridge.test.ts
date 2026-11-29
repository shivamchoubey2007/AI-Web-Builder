import { describe, it, expect } from 'vitest';
import { buildIframeBridgeScript, buildSandboxedPreviewHtml } from '@/lib/iframeBridge';

describe('iframeBridge', () => {
    it('injects CSP, channelToken, and bridge script into preview HTML', () => {
        const raw = '<!DOCTYPE html><html><head><title>Demo</title></head><body><h1>Hi</h1></body></html>';
        const out = buildSandboxedPreviewHtml(raw, 'tok-abc', true);

        expect(out).toContain('id="ai-preview-csp"');
        expect(out).toContain('id="ai-preview-style"');
        expect(out).toContain('id="ai-preview-script"');
        expect(out).toContain('"tok-abc"');
        expect(out).toContain('SYNC_HTML');
        expect(out).toContain('REQUEST_CODE');
    });

    it('includes event.source === window.parent validation inside the bridge script', () => {
        const script = buildIframeBridgeScript('tok-xyz', false);
        expect(script).toContain('event.source !== window.parent');
        expect(script).toContain('var EDITABLE = false;');
    });
});
