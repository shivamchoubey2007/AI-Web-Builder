import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PreviewToolbar from '@/components/PreviewToolbar';
import {
    clampCustomWidth,
    computeEffectiveScale,
    type PreviewViewportState,
} from '@/lib/viewport';

const defaultViewport: PreviewViewportState = {
    preset: 'desktop',
    customWidth: 1024,
    zoom: 1,
    fitToScreen: false,
};

describe('PreviewToolbar & viewport math', () => {
    it('validates custom widths between 280px and 1920px', () => {
        expect(clampCustomWidth(279)).toBeNull();
        expect(clampCustomWidth(1921)).toBeNull();
        expect(clampCustomWidth(NaN)).toBeNull();
        expect(clampCustomWidth(375)).toBe(375);
        expect(clampCustomWidth(1440)).toBe(1440);
    });

    it('computes fit-to-screen scale accurately when enabled', () => {
        const scale = computeEffectiveScale(
            { preset: 'tablet', customWidth: 1024, zoom: 1, fitToScreen: true },
            532
        );
        // available = 500, target = 768 -> ~0.651
        expect(scale).toBeCloseTo(0.651, 2);
    });

    it('switches presets, rejects invalid custom widths, and toggles fit-to-screen', () => {
        const onChange = vi.fn();
        render(<PreviewToolbar viewport={defaultViewport} onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: 'Mobile 375px' }));
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ preset: 'mobile-sm' }));

        fireEvent.click(screen.getByRole('button', { name: 'Mobile 412px' }));
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ preset: 'mobile-lg' }));

        fireEvent.click(screen.getByRole('button', { name: 'Tablet 768px' }));
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ preset: 'tablet' }));

        const customInput = screen.getByLabelText('Custom viewport width');
        fireEvent.change(customInput, { target: { value: '100' } });
        expect(screen.getByRole('alert')).toBeTruthy();

        fireEvent.change(customInput, { target: { value: '900' } });
        expect(onChange).toHaveBeenCalledWith(
            expect.objectContaining({ preset: 'custom', customWidth: 900 })
        );

        fireEvent.click(screen.getByRole('button', { name: 'Fit to screen' }));
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ fitToScreen: true }));
    });
});
