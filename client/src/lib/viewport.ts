export type ViewportPreset = 'desktop' | 'tablet' | 'mobile-lg' | 'mobile-sm' | 'custom';

export interface PreviewViewportState {
    preset: ViewportPreset;
    customWidth: number;
    zoom: number;
    fitToScreen: boolean;
}

export const MIN_CUSTOM_WIDTH = 280;
export const MAX_CUSTOM_WIDTH = 1920;

export const VIEWPORT_PRESET_WIDTHS: Record<Exclude<ViewportPreset, 'custom'>, number | null> = {
    desktop: null,
    tablet: 768,
    'mobile-lg': 412,
    'mobile-sm': 375,
};

export const ZOOM_OPTIONS = [0.5, 0.75, 1, 1.25] as const;

export function clampCustomWidth(raw: number): number | null {
    if (!Number.isFinite(raw)) return null;
    if (raw < MIN_CUSTOM_WIDTH || raw > MAX_CUSTOM_WIDTH) return null;
    return Math.round(raw);
}

export function computeEffectiveScale(
    viewport: PreviewViewportState,
    containerWidth: number
): number {
    const targetWidth =
        viewport.preset === 'custom'
            ? viewport.customWidth
            : VIEWPORT_PRESET_WIDTHS[viewport.preset];

    if (viewport.fitToScreen && targetWidth && containerWidth > 0) {
        const available = Math.max(200, containerWidth - 32);
        return Math.min(1, Number((available / targetWidth).toFixed(3)));
    }
    return viewport.zoom;
}
