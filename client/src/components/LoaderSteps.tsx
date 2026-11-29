import { useEffect, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    Circle,
    Layout,
    Loader2,
    RotateCcw,
    ScanLine,
    SkipForward,
    Triangle,
} from 'lucide-react';
import type { GenerationRun, GenerationStepState } from '../types';

interface LoaderStepsProps {
    run?: GenerationRun | null;
    onRetry?: () => void;
    isRetrying?: boolean;
}

const LEGACY_STEPS = [
    { icon: ScanLine, label: 'Analyzing your request...' },
    { icon: Layout, label: 'Generating layout & structure...' },
    { icon: Triangle, label: 'Assembling UI components...' },
    { icon: Circle, label: 'Finalizing your website...' },
];

function StepStatusIcon({ status }: { status: GenerationStepState['status'] }) {
    switch (status) {
        case 'completed':
            return <CheckCircle2 className='size-5 text-emerald-400 shrink-0' />;
        case 'running':
            return <Loader2 className='size-5 text-indigo-400 animate-spin shrink-0' />;
        case 'skipped':
            return <SkipForward className='size-5 text-slate-400 shrink-0' />;
        case 'failed':
            return <AlertCircle className='size-5 text-rose-400 shrink-0' />;
        default:
            return <Circle className='size-5 text-slate-600 shrink-0' />;
    }
}

const LoaderSteps = ({ run, onRetry, isRetrying = false }: LoaderStepsProps) => {
    const [current, setCurrent] = useState(0);

    useEffect(() => {
        if (run) return;
        const interval = setInterval(() => {
            setCurrent((s) => (s + 1) % LEGACY_STEPS.length);
        }, 45000);
        return () => clearInterval(interval);
    }, [run]);

    if (run && Array.isArray(run.stepsJson) && run.stepsJson.length > 0) {
        const isFailed = run.status === 'failed';
        return (
            <div className='w-full h-full flex items-center justify-center bg-gray-950 p-6 overflow-y-auto'>
                <div className='w-full max-w-lg rounded-2xl border border-gray-800 bg-gray-900/90 p-6 shadow-xl'>
                    <div className='flex items-center justify-between mb-4'>
                        <div>
                            <h3 className='text-base font-semibold text-white'>
                                {isFailed ? 'Generation Failed' : 'Building Your Website'}
                            </h3>
                            <p className='text-xs text-gray-400 mt-0.5'>
                                6-Step AI Pipeline {run.retryCount > 0 ? `• Auto-corrections: ${run.retryCount}` : ''}
                            </p>
                        </div>
                        <span
                            className={`text-xs px-2.5 py-1 rounded-full font-medium capitalize ${
                                isFailed
                                    ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                    : run.status === 'completed'
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                            }`}
                        >
                            {run.status}
                        </span>
                    </div>

                    <div className='space-y-3'>
                        {run.stepsJson.map((step, idx) => (
                            <div
                                key={step.step}
                                className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                                    step.status === 'running'
                                        ? 'border-indigo-500/50 bg-indigo-950/30'
                                        : step.status === 'failed'
                                          ? 'border-rose-500/40 bg-rose-950/20'
                                          : 'border-gray-800 bg-gray-950/60'
                                }`}
                            >
                                <div className='mt-0.5'>
                                    <StepStatusIcon status={step.status} />
                                </div>
                                <div className='flex-1 min-w-0'>
                                    <div className='flex items-center justify-between gap-2'>
                                        <p className='text-sm font-medium text-gray-100'>
                                            {idx + 1}. {step.label}
                                        </p>
                                        {typeof step.durationMs === 'number' && step.status !== 'pending' && (
                                            <span className='text-[11px] text-gray-500 shrink-0'>
                                                {(step.durationMs / 1000).toFixed(1)}s
                                            </span>
                                        )}
                                    </div>
                                    {step.summary && (
                                        <p className='text-xs text-gray-400 mt-0.5 truncate'>{step.summary}</p>
                                    )}
                                    {step.error && (
                                        <p className='text-xs text-rose-300 mt-0.5'>{step.error}</p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {isFailed && (
                        <div className='mt-5 rounded-xl border border-rose-500/30 bg-rose-950/30 p-3.5'>
                            <p className='text-xs text-rose-200'>
                                {run.errorMessage || 'Generation failed before completion.'}
                            </p>
                            {run.creditsRefunded > 0 && (
                                <p className='text-xs text-emerald-300 mt-1'>
                                    {run.creditsRefunded} credits were automatically refunded to your account.
                                </p>
                            )}
                            {onRetry && (
                                <button
                                    type='button'
                                    onClick={onRetry}
                                    disabled={isRetrying}
                                    className='mt-3 inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer'
                                >
                                    {isRetrying ? (
                                        <Loader2 className='size-3.5 animate-spin' />
                                    ) : (
                                        <RotateCcw className='size-3.5' />
                                    )}
                                    Retry Generation (5 credits)
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        );
    }

    const Icon = LEGACY_STEPS[current].icon;

    return (
        <div className='w-full h-full flex items-center justify-center bg-gray-950'>
            <div className='flex flex-col items-center gap-6'>
                <div className='relative size-20 flex items-center justify-center'>
                    <div className='absolute inset-0 rounded-full bg-indigo-500/20 animate-ping' />
                    <div className='relative size-16 rounded-full bg-indigo-600/30 flex items-center justify-center'>
                        <Icon className='size-8 text-white opacity-90 animate-bounce' />
                    </div>
                </div>
                <p key={current} className='text-lg font-medium text-white transition-opacity duration-500'>
                    {LEGACY_STEPS[current].label}
                </p>
                <p className='text-sm text-gray-400'>This may take around 2 to 3 minutes</p>
            </div>
        </div>
    );
};

export default LoaderSteps;
