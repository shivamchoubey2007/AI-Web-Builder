import {
    forwardRef,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { GenerationRun, Project } from '../types';
import EditorPanel from './EditorPanel';
import LoaderSteps from './LoaderSteps';
import {
    computeEffectiveScale,
    VIEWPORT_PRESET_WIDTHS,
    type PreviewViewportState,
} from '@/lib/viewport';
import {
    createChannelToken,
    injectPreviewCsp,
    parseIframeMessage,
    stripInjectedPreviewArtifacts,
    type SelectedElementPayload,
} from '@/lib/previewSecurity';
import { buildSandboxedPreviewHtml } from '@/lib/iframeBridge';

export interface ProjectPreviewRef {
    getCode: () => Promise<string | undefined>;
}

interface ProjectPreviewProps {
    project: Project;
    isGenerating: boolean;
    device?: 'phone' | 'tablet' | 'desktop';
    viewport?: PreviewViewportState;
    showEditorPanel?: boolean;
    generationRun?: GenerationRun | null;
    onRetryGeneration?: () => void;
    isRetryingGeneration?: boolean;
    onScaleChange?: (scale: number) => void;
}

const DEFAULT_VIEWPORT: PreviewViewportState = {
    preset: 'desktop',
    customWidth: 1024,
    zoom: 1,
    fitToScreen: false,
};

function resolveViewport(
    viewport?: PreviewViewportState,
    legacyDevice?: 'phone' | 'tablet' | 'desktop'
): PreviewViewportState {
    if (viewport) return viewport;
    if (legacyDevice === 'phone') return { ...DEFAULT_VIEWPORT, preset: 'mobile-lg' };
    if (legacyDevice === 'tablet') return { ...DEFAULT_VIEWPORT, preset: 'tablet' };
    return DEFAULT_VIEWPORT;
}

const ProjectPreview = forwardRef<ProjectPreviewRef, ProjectPreviewProps>(
    (
        {
            project,
            isGenerating,
            device = 'desktop',
            viewport,
            showEditorPanel = true,
            generationRun = null,
            onRetryGeneration,
            isRetryingGeneration = false,
            onScaleChange,
        },
        ref
    ) => {
        const containerRef = useRef<HTMLDivElement>(null);
        const iframeRef = useRef<HTMLIFrameElement>(null);
        const channelToken = useMemo(() => createChannelToken(), []);

        const [selectedElement, setSelectedElement] = useState<SelectedElementPayload | null>(null);
        const [containerWidth, setContainerWidth] = useState<number>(1200);
        const [isIframeReady, setIsIframeReady] = useState(false);

        const pendingCodeResolvers = useRef<Map<string, (html: string | undefined) => void>>(new Map());
        const initialCodeRef = useRef<{ projectId: string; srcDoc: string } | null>(null);
        const lastSyncedCodeRef = useRef<string>('');

        const activeViewport = resolveViewport(viewport, device);
        const targetWidthPx =
            activeViewport.preset === 'custom'
                ? activeViewport.customWidth
                : VIEWPORT_PRESET_WIDTHS[activeViewport.preset];

        const effectiveScale = computeEffectiveScale(activeViewport, containerWidth);

        useEffect(() => {
            onScaleChange?.(effectiveScale);
        }, [effectiveScale, onScaleChange]);

        useEffect(() => {
            const el = containerRef.current;
            if (!el || typeof ResizeObserver === 'undefined') return;
            setContainerWidth(el.clientWidth || 1200);
            const observer = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    if (entry.contentRect.width > 0) {
                        setContainerWidth(entry.contentRect.width);
                    }
                }
            });
            observer.observe(el);
            return () => observer.disconnect();
        }, []);

        // Keep initial srcDoc stable per project to avoid unnecessary full reloads on live edits
        const srcDocHtml = useMemo(() => {
            if (!project.current_code) {
                initialCodeRef.current = null;
                return '';
            }
            if (initialCodeRef.current && initialCodeRef.current.projectId === project.id) {
                return initialCodeRef.current.srcDoc;
            }
            const built = buildSandboxedPreviewHtml(project.current_code, channelToken, showEditorPanel);
            initialCodeRef.current = { projectId: project.id, srcDoc: built };
            lastSyncedCodeRef.current = project.current_code;
            return built;
        }, [project.id, project.current_code, channelToken, showEditorPanel]);

        // Live HTML sync without full iframe reload
        useEffect(() => {
            if (!isIframeReady || !project.current_code) return;
            if (project.current_code === lastSyncedCodeRef.current) return;
            const win = iframeRef.current?.contentWindow;
            if (!win) return;

            lastSyncedCodeRef.current = project.current_code;
            win.postMessage(
                {
                    type: 'SYNC_HTML',
                    channelToken,
                    html: injectPreviewCsp(project.current_code),
                },
                '*'
            );
        }, [project.current_code, isIframeReady, channelToken]);

        useImperativeHandle(ref, () => ({
            getCode: () =>
                new Promise<string | undefined>((resolve) => {
                    const fallback = project.current_code
                        ? stripInjectedPreviewArtifacts(project.current_code)
                        : undefined;
                    const win = iframeRef.current?.contentWindow;
                    if (!win || !isIframeReady) {
                        resolve(fallback);
                        return;
                    }

                    const requestId = `code_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                    const timer = setTimeout(() => {
                        pendingCodeResolvers.current.delete(requestId);
                        resolve(fallback);
                    }, 500);

                    pendingCodeResolvers.current.set(requestId, (html) => {
                        clearTimeout(timer);
                        resolve(html ? stripInjectedPreviewArtifacts(html) : fallback);
                    });

                    win.postMessage(
                        {
                            type: 'REQUEST_CODE',
                            channelToken,
                            requestId,
                        },
                        '*'
                    );
                }),
        }));

        useEffect(() => {
            const resolvers = pendingCodeResolvers.current;
            const handleMessage = (event: MessageEvent) => {
                const msg = parseIframeMessage(event, iframeRef.current?.contentWindow, channelToken);
                if (!msg) return;

                switch (msg.type) {
                    case 'PREVIEW_READY':
                        setIsIframeReady(true);
                        break;
                    case 'ELEMENT_SELECTED':
                        setSelectedElement(msg.payload);
                        break;
                    case 'CLEAR_SELECTION':
                        setSelectedElement(null);
                        break;
                    case 'CODE_SNAPSHOT': {
                        const resolver = resolvers.get(msg.requestId);
                        if (resolver) {
                            resolvers.delete(msg.requestId);
                            resolver(msg.html);
                        }
                        break;
                    }
                }
            };

            window.addEventListener('message', handleMessage);
            return () => {
                window.removeEventListener('message', handleMessage);
                resolvers.clear();
            };
        }, [channelToken]);

        const handleUpdate = (updates: Record<string, unknown>) => {
            if (iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                    {
                        type: 'UPDATE_ELEMENT',
                        channelToken,
                        payload: updates,
                    },
                    '*'
                );
            }
        };

        const frameWidthStyle = targetWidthPx ? `${targetWidthPx}px` : '100%';

        return (
            <div
                ref={containerRef}
                className='relative h-full bg-gray-900 flex-1 rounded-xl overflow-auto max-md:ml-2 flex justify-center'
            >
                {project.current_code ? (
                    <>
                        <div
                            data-testid='preview-scale-wrapper'
                            style={{
                                width: frameWidthStyle,
                                height: '100%',
                                transform: effectiveScale === 1 ? undefined : `scale(${effectiveScale})`,
                                transformOrigin: 'top center',
                            }}
                            className='transition-transform duration-150 shrink-0'
                        >
                            <iframe
                                ref={iframeRef}
                                title='Website Preview'
                                sandbox='allow-scripts'
                                srcDoc={srcDocHtml}
                                style={{ width: frameWidthStyle }}
                                className='h-full bg-white border-0 mx-auto block'
                            />
                        </div>
                        {showEditorPanel && selectedElement && (
                            <EditorPanel
                                selectedElement={selectedElement}
                                onUpdate={handleUpdate}
                                onClose={() => {
                                    setSelectedElement(null);
                                    if (iframeRef.current?.contentWindow) {
                                        iframeRef.current.contentWindow.postMessage(
                                            { type: 'CLEAR_SELECTION_REQUEST', channelToken },
                                            '*'
                                        );
                                    }
                                }}
                            />
                        )}
                    </>
                ) : isGenerating || generationRun?.status === 'failed' ? (
                    <LoaderSteps
                        run={generationRun}
                        onRetry={onRetryGeneration}
                        isRetrying={isRetryingGeneration}
                    />
                ) : (
                    <div className='w-full h-full flex items-center justify-center bg-gray-950 text-gray-300'>
                        <div className='text-center p-6 max-w-md flex flex-col items-center gap-3'>
                            <div className='size-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center'>
                                <svg className='size-6' fill='none' viewBox='0 0 24 24' stroke='currentColor' strokeWidth={2}>
                                    <path strokeLinecap='round' strokeLinejoin='round' d='M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z' />
                                </svg>
                            </div>
                            <p className='text-lg font-medium text-white'>Website generation could not complete</p>
                            <p className='text-sm text-gray-400'>
                                The AI was unable to generate code for this prompt. You can enter a new request or ask for changes in the chat on the left.
                            </p>
                        </div>
                    </div>
                )}
            </div>
        );
    }
);

export default ProjectPreview;
