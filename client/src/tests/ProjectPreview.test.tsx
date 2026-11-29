import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import ProjectPreview, { type ProjectPreviewRef } from '@/components/ProjectPreview';
import type { Project } from '@/types';

afterEach(() => {
    cleanup();
});

const sampleProject: Project = {
    id: 'proj-preview-1',
    name: 'Responsive Test',
    initial_prompt: 'Build a responsive hero',
    current_code:
        '<!DOCTYPE html><html><head><title>Test</title></head><body><h1>Hero Title</h1></body></html>',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    userId: 'user-1',
    conversation: [],
    versions: [],
    current_version_index: '',
};

describe('ProjectPreview (Feature 3)', () => {
    it('renders sandboxed iframe with allow-scripts only (no allow-same-origin) and applies viewport width & zoom', () => {
        const { rerender } = render(
            <ProjectPreview
                project={sampleProject}
                isGenerating={false}
                viewport={{ preset: 'tablet', customWidth: 1024, zoom: 0.75, fitToScreen: false }}
            />
        );

        const iframe = screen.getByTitle('Website Preview') as HTMLIFrameElement;
        expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
        expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
        expect(iframe.style.width).toBe('768px');

        const wrapper = screen.getByTestId('preview-scale-wrapper');
        expect(wrapper.style.transform).toBe('scale(0.75)');

        rerender(
            <ProjectPreview
                project={sampleProject}
                isGenerating={false}
                viewport={{ preset: 'mobile-sm', customWidth: 1024, zoom: 1, fitToScreen: false }}
            />
        );
        expect(iframe.style.width).toBe('375px');

        rerender(
            <ProjectPreview
                project={sampleProject}
                isGenerating={false}
                viewport={{ preset: 'custom', customWidth: 900, zoom: 1.25, fitToScreen: false }}
            />
        );
        expect(iframe.style.width).toBe('900px');
        expect(wrapper.style.transform).toBe('scale(1.25)');
    });

    it('rejects forged postMessage sources and handles authenticated element selection + live SYNC_HTML', async () => {
        const ref = createRef<ProjectPreviewRef>();
        const { rerender } = render(
            <ProjectPreview
                ref={ref}
                project={sampleProject}
                isGenerating={false}
                viewport={{ preset: 'desktop', customWidth: 1024, zoom: 1, fitToScreen: false }}
            />
        );

        const iframe = screen.getByTitle('Website Preview') as HTMLIFrameElement;
        const srcDocBefore = iframe.getAttribute('srcdoc') ?? '';
        const tokenMatch = srcDocBefore.match(/var CHANNEL_TOKEN = "([^"]+)"/);
        expect(tokenMatch).toBeTruthy();
        const channelToken = tokenMatch![1];

        const fakeWindow = {} as Window;
        Object.defineProperty(iframe, 'contentWindow', {
            value: fakeWindow,
            configurable: true,
        });
        const postMessageSpy = vi.fn();
        (fakeWindow as unknown as { postMessage: typeof postMessageSpy }).postMessage = postMessageSpy;

        // 1. Mark iframe ready
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    source: fakeWindow,
                    origin: 'null',
                    data: { type: 'PREVIEW_READY', channelToken },
                })
            );
        });

        // 2. Forged source must be ignored
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    source: window,
                    origin: 'null',
                    data: {
                        type: 'ELEMENT_SELECTED',
                        channelToken,
                        payload: {
                            tagName: 'H1',
                            className: '',
                            text: 'Forged',
                            styles: { padding: '0px', margin: '0px', backgroundColor: '#000', color: '#fff', fontSize: '16px' },
                        },
                    },
                })
            );
        });
        expect(screen.queryByText('Edit Element')).toBeNull();

        // 3. Valid ELEMENT_SELECTED opens EditorPanel and sends UPDATE_ELEMENT
        act(() => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    source: fakeWindow,
                    origin: 'null',
                    data: {
                        type: 'ELEMENT_SELECTED',
                        channelToken,
                        payload: {
                            tagName: 'H1',
                            className: 'text-2xl',
                            text: 'Hero Title',
                            domPath: '0',
                            styles: {
                                padding: '0px',
                                margin: '0px',
                                backgroundColor: 'rgba(0, 0, 0, 0)',
                                color: '#ffffff',
                                fontSize: '24px',
                            },
                        },
                    },
                })
            );
        });
        expect(screen.getByText('Edit Element')).toBeTruthy();

        const textarea = screen.getByDisplayValue('Hero Title');
        fireEvent.change(textarea, { target: { value: 'Updated Hero' } });
        expect(postMessageSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'UPDATE_ELEMENT',
                channelToken,
                payload: { text: 'Updated Hero' },
            }),
            '*'
        );

        // 4. Live HTML update sends SYNC_HTML without changing srcDoc
        const updatedProject: Project = {
            ...sampleProject,
            current_code:
                '<!DOCTYPE html><html><head><title>Test</title></head><body><h1>New Hero</h1></body></html>',
        };
        rerender(
            <ProjectPreview
                ref={ref}
                project={updatedProject}
                isGenerating={false}
                viewport={{ preset: 'desktop', customWidth: 1024, zoom: 1, fitToScreen: false }}
            />
        );
        expect(iframe.getAttribute('srcdoc')).toBe(srcDocBefore);
        expect(postMessageSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'SYNC_HTML',
                channelToken,
            }),
            '*'
        );

        // 5. getCode() strips injected preview artifacts cleanly
        const code = await ref.current?.getCode();
        expect(code).toContain('<h1>New Hero</h1>');
        expect(code).not.toContain('ai-preview-csp');
        expect(code).not.toContain('ai-preview-script');
    });
});
