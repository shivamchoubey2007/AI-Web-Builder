import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import LoaderSteps from '@/components/LoaderSteps';
import type { GenerationRun } from '@/types';

const baseRun: GenerationRun = {
    id: 'run-1',
    projectId: 'proj-1',
    userId: 'user-1',
    prompt: 'Build a SaaS landing page',
    status: 'running',
    currentStep: 'component_generation',
    stepsJson: [
        { step: 'requirement_analysis', label: 'Requirement Analysis', status: 'completed', durationMs: 800 },
        { step: 'architecture_plan', label: 'Architecture & Planning', status: 'completed', durationMs: 1100 },
        { step: 'component_generation', label: 'Component Generation', status: 'running' },
        { step: 'validation', label: 'HTML/CSS/JS Validation', status: 'pending' },
        { step: 'error_correction', label: 'Automatic Error Correction', status: 'pending' },
        { step: 'final_output', label: 'Final Output & Preview', status: 'pending' },
    ],
    retryCount: 0,
    lastSeq: 5,
    creditsCharged: 5,
    creditsRefunded: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
};

describe('LoaderSteps 6-step pipeline UI', () => {
    it('renders all 6 pipeline stages with live status', () => {
        render(<LoaderSteps run={baseRun} />);
        expect(screen.getByText('Building Your Website')).toBeTruthy();
        expect(screen.getByText('1. Requirement Analysis')).toBeTruthy();
        expect(screen.getByText('3. Component Generation')).toBeTruthy();
        expect(screen.getByText('6. Final Output & Preview')).toBeTruthy();
    });

    it('renders failure notice, credit refund message, and retry button when run fails', () => {
        const onRetry = vi.fn();
        const failedRun: GenerationRun = {
            ...baseRun,
            status: 'failed',
            creditsRefunded: 5,
            errorMessage: 'AI provider failed during component generation.',
        };

        render(<LoaderSteps run={failedRun} onRetry={onRetry} />);
        expect(screen.getByText('Generation Failed')).toBeTruthy();
        expect(screen.getByText(/5 credits were automatically refunded/)).toBeTruthy();

        const retryBtn = screen.getByRole('button', { name: /Retry Generation/i });
        fireEvent.click(retryBtn);
        expect(onRetry).toHaveBeenCalledOnce();
    });
});
