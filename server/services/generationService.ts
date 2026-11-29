import { EventEmitter } from 'events';
import type OpenAI from 'openai';
import prisma from '../lib/prisma.js';
import defaultOpenai from '../configs/openai.js';
import { validateAndSanitizeHtml } from './htmlValidator.js';
import type { FailureReason, GenerationRun, GenerationStep } from '../generated/prisma/client.js';

export const GENERATION_CREDIT_COST = 5;
export const MAX_CORRECTION_ATTEMPTS = 2;
export const DEFAULT_STALE_RUN_TIMEOUT_MS = 5 * 60 * 1000;

export type StepStateStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'failed';

export interface StepState {
    step: GenerationStep;
    label: string;
    status: StepStateStatus;
    summary?: string;
    error?: string;
    startedAt?: string;
    completedAt?: string;
    durationMs?: number;
}

export interface CorrectionLogEntry {
    attempt: number;
    errors: string[];
    resolved: boolean;
    timestamp: string;
}

export interface GenerationBusEvent {
    seq: number;
    event: string;
    data: Record<string, unknown>;
}

export interface GenerationJobDispatcher {
    dispatch(runId: string): Promise<void>;
}

export class AppError extends Error {
    constructor(
        public readonly statusCode: number,
        message: string,
        public readonly code?: string,
        public readonly meta?: Record<string, unknown>
    ) {
        super(message);
        this.name = 'AppError';
    }
}

export const STEP_DEFINITIONS: Array<{ step: GenerationStep; label: string }> = [
    { step: 'requirement_analysis', label: 'Requirement Analysis' },
    { step: 'architecture_plan', label: 'Architecture & Planning' },
    { step: 'component_generation', label: 'Component Generation' },
    { step: 'validation', label: 'HTML/CSS/JS Validation' },
    { step: 'error_correction', label: 'Automatic Error Correction' },
    { step: 'final_output', label: 'Final Output & Preview' },
];

export function createInitialSteps(): StepState[] {
    return STEP_DEFINITIONS.map((def) => ({
        step: def.step,
        label: def.label,
        status: 'pending',
    }));
}

/**
 * In-memory pub-sub strictly for delivering live SSE notifications.
 * PostgreSQL (GenerationRun + GenerationEvent) remains the source of truth.
 */
export const generationBus = new EventEmitter();
generationBus.setMaxListeners(100);

export class InProcessJobDispatcher implements GenerationJobDispatcher {
    async dispatch(runId: string): Promise<void> {
        setImmediate(() => {
            executeGenerationRun(runId).catch((err) => {
                console.error(`[generation] Unhandled error in run ${runId}:`, err);
            });
        });
    }
}

let activeDispatcher: GenerationJobDispatcher = new InProcessJobDispatcher();

export function setGenerationJobDispatcher(dispatcher: GenerationJobDispatcher): void {
    activeDispatcher = dispatcher;
}

const PRIMARY_MODEL = 'particle-ai/particle-1:free';
const FALLBACK_MODEL = 'nvidia/nemotron-3.5-lightning:free';

function extractHtmlFromResponse(response: any): string {
    const choice = response?.choices?.[0];
    if (!choice) return '';
    let raw: string = choice.message?.content || '';
    if (!raw && choice.message?.reasoning) {
        const reasoning: string = choice.message.reasoning;
        const match =
            reasoning.match(/<!DOCTYPE\s+html[\s\S]*?<\/html>/i) ||
            reasoning.match(/<html[\s\S]*?<\/html>/i);
        if (match) raw = match[0];
    }
    if (!raw) return '';
    const fenceMatch = raw.match(/```(?:html)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1].trim()) {
        raw = fenceMatch[1].trim();
    }
    const htmlMatch =
        raw.match(/<!DOCTYPE\s+html[\s\S]*?<\/html>/i) ||
        raw.match(/<html[\s\S]*?<\/html>/i);
    if (htmlMatch) return htmlMatch[0].trim();
    return raw.replace(/```[a-z]*\n?/gi, '').replace(/```$/g, '').trim();
}

function safeParseJson<T>(raw: string, fallback: T): T {
    try {
        const cleaned = raw
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/```\s*$/i, '')
            .trim();
        return JSON.parse(cleaned) as T;
    } catch {
        return fallback;
    }
}

async function callModelWithFallback(
    ai: OpenAI,
    messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
    maxTokens: number
): Promise<OpenAI.Chat.Completions.ChatCompletion> {
    try {
        return await ai.chat.completions.create({
            model: PRIMARY_MODEL,
            messages,
            max_tokens: maxTokens,
        });
    } catch (primaryErr) {
        try {
            return await ai.chat.completions.create({
                model: FALLBACK_MODEL,
                messages,
                max_tokens: maxTokens,
            });
        } catch (fallbackErr) {
            throw fallbackErr ?? primaryErr;
        }
    }
}

async function persistAndEmitEvent(
    runId: string,
    event: string,
    data: Record<string, unknown>
): Promise<GenerationBusEvent> {
    const persisted = await prisma.$transaction(async (tx) => {
        const updated = await tx.generationRun.update({
            where: { id: runId },
            data: {
                lastSeq: { increment: 1 },
                heartbeatAt: new Date(),
            },
            select: { lastSeq: true },
        });
        const ev = await tx.generationEvent.create({
            data: {
                runId,
                seq: updated.lastSeq,
                event,
                payloadJson: data as any,
            },
        });
        return { seq: ev.seq, event: ev.event, data };
    });

    generationBus.emit(runId, persisted);
    return persisted;
}

async function updateStepsInDb(
    runId: string,
    currentStep: GenerationStep,
    steps: StepState[],
    extraData?: Record<string, unknown>
): Promise<void> {
    await prisma.generationRun.update({
        where: { id: runId },
        data: {
            currentStep,
            stepsJson: steps as any,
            heartbeatAt: new Date(),
            ...(extraData ?? {}),
        },
    });
}

/**
 * Atomically marks an active run as failed and refunds its charged credits at most once.
 * Completed runs can never be refunded.
 */
export async function failAndRefundRun(
    runId: string,
    failureReason: FailureReason,
    errorMessage: string,
    steps?: StepState[]
): Promise<{ refunded: boolean; creditsRefunded: number }> {
    const result = await prisma.$transaction(async (tx) => {
        const run = await tx.generationRun.findUnique({ where: { id: runId } });
        if (!run || run.status === 'completed' || run.creditsRefunded > 0) {
            return { refunded: false, creditsRefunded: 0 };
        }

        const updated = await tx.generationRun.updateMany({
            where: {
                id: runId,
                status: { in: ['pending', 'running'] },
                creditsRefunded: 0,
            },
            data: {
                status: 'failed',
                failureReason,
                errorMessage,
                creditsRefunded: run.creditsCharged,
                completedAt: new Date(),
                heartbeatAt: new Date(),
                ...(steps ? { stepsJson: steps as any } : {}),
            },
        });

        if (updated.count === 0) {
            return { refunded: false, creditsRefunded: 0 };
        }

        if (run.creditsCharged > 0) {
            await tx.user.update({
                where: { id: run.userId },
                data: { credits: { increment: run.creditsCharged } },
            });
        }

        return { refunded: true, creditsRefunded: run.creditsCharged };
    });

    if (result.refunded) {
        await persistAndEmitEvent(runId, 'run:failed', {
            runId,
            failureReason,
            error: errorMessage,
            creditsRefunded: result.creditsRefunded,
            timestamp: new Date().toISOString(),
        });
    }

    return result;
}

/**
 * Recovers stale/interrupted pending or running runs whose heartbeat expired.
 */
export async function recoverStaleRuns(options?: {
    projectId?: string;
    staleTimeoutMs?: number;
}): Promise<number> {
    const timeoutMs = options?.staleTimeoutMs ?? DEFAULT_STALE_RUN_TIMEOUT_MS;
    const cutoff = new Date(Date.now() - timeoutMs);

    const staleRuns = await prisma.generationRun.findMany({
        where: {
            ...(options?.projectId ? { projectId: options.projectId } : {}),
            status: { in: ['pending', 'running'] },
            OR: [
                { heartbeatAt: { lt: cutoff } },
                { heartbeatAt: null, createdAt: { lt: cutoff } },
            ],
        },
        select: { id: true },
    });

    let recovered = 0;
    for (const stale of staleRuns) {
        const res = await failAndRefundRun(
            stale.id,
            'server_interrupted',
            'Generation was interrupted by a server restart or timeout. Your credits were refunded.'
        );
        if (res.refunded) recovered++;
    }
    return recovered;
}

export interface StartGenerationInput {
    projectId: string;
    userId: string;
    prompt?: string;
    idempotencyKey?: string;
    parentRunId?: string;
    skipDispatch?: boolean;
}

export async function startGenerationRun(
    input: StartGenerationInput
): Promise<{ run: GenerationRun; deduplicated: boolean }> {
    await recoverStaleRuns({ projectId: input.projectId });

    let createdResult: { run: GenerationRun; deduplicated: boolean };

    try {
        createdResult = await prisma.$transaction(async (tx) => {
            const project = await tx.websiteProject.findUnique({
                where: { id: input.projectId },
            });
            if (!project) {
                throw new AppError(404, 'Project not found', 'PROJECT_NOT_FOUND');
            }
            if (project.userId !== input.userId) {
                throw new AppError(403, 'Forbidden', 'FORBIDDEN');
            }

            if (input.idempotencyKey) {
                const existing = await tx.generationRun.findUnique({
                    where: {
                        userId_idempotencyKey: {
                            userId: input.userId,
                            idempotencyKey: input.idempotencyKey,
                        },
                    },
                });
                if (existing) {
                    return { run: existing, deduplicated: true };
                }
            }

            const activeRun = await tx.generationRun.findFirst({
                where: {
                    projectId: input.projectId,
                    status: { in: ['pending', 'running'] },
                },
            });
            if (activeRun) {
                throw new AppError(
                    409,
                    'A generation run is already active for this project',
                    'RUN_ALREADY_ACTIVE',
                    { activeRunId: activeRun.id }
                );
            }

            const creditUpdate = await tx.user.updateMany({
                where: {
                    id: input.userId,
                    credits: { gte: GENERATION_CREDIT_COST },
                },
                data: {
                    credits: { decrement: GENERATION_CREDIT_COST },
                },
            });

            if (creditUpdate.count === 0) {
                throw new AppError(
                    403,
                    'Insufficient credits to start generation',
                    'INSUFFICIENT_CREDITS'
                );
            }

            const effectivePrompt = (input.prompt?.trim() || project.initial_prompt).trim();
            const steps = createInitialSteps();

            const run = await tx.generationRun.create({
                data: {
                    projectId: input.projectId,
                    userId: input.userId,
                    parentRunId: input.parentRunId ?? null,
                    idempotencyKey: input.idempotencyKey ?? null,
                    prompt: effectivePrompt,
                    status: 'pending',
                    currentStep: 'requirement_analysis',
                    stepsJson: steps as any,
                    creditsCharged: GENERATION_CREDIT_COST,
                    heartbeatAt: new Date(),
                },
            });

            return { run, deduplicated: false };
        });
    } catch (err: any) {
        // Handle PostgreSQL partial unique index / unique constraint race conditions
        if (err?.code === 'P2002') {
            if (input.idempotencyKey) {
                const existing = await prisma.generationRun.findUnique({
                    where: {
                        userId_idempotencyKey: {
                            userId: input.userId,
                            idempotencyKey: input.idempotencyKey,
                        },
                    },
                });
                if (existing) return { run: existing, deduplicated: true };
            }
            const active = await prisma.generationRun.findFirst({
                where: {
                    projectId: input.projectId,
                    status: { in: ['pending', 'running'] },
                },
            });
            throw new AppError(
                409,
                'A generation run is already active for this project',
                'RUN_ALREADY_ACTIVE',
                active ? { activeRunId: active.id } : undefined
            );
        }
        throw err;
    }

    if (!createdResult.deduplicated && !input.skipDispatch) {
        await activeDispatcher.dispatch(createdResult.run.id);
    }

    return createdResult;
}

export async function retryGenerationRun(input: {
    runId: string;
    userId: string;
    idempotencyKey?: string;
    skipDispatch?: boolean;
}): Promise<{ run: GenerationRun; deduplicated: boolean }> {
    const failedRun = await prisma.generationRun.findUnique({
        where: { id: input.runId },
    });
    if (!failedRun) {
        throw new AppError(404, 'Generation run not found', 'RUN_NOT_FOUND');
    }
    if (failedRun.userId !== input.userId) {
        throw new AppError(403, 'Forbidden', 'FORBIDDEN');
    }
    if (failedRun.status === 'pending' || failedRun.status === 'running') {
        throw new AppError(409, 'Generation run is still in progress', 'RUN_STILL_ACTIVE');
    }
    if (failedRun.status === 'completed') {
        throw new AppError(400, 'Completed runs cannot be retried', 'RUN_ALREADY_COMPLETED');
    }

    return startGenerationRun({
        projectId: failedRun.projectId,
        userId: input.userId,
        prompt: failedRun.prompt,
        parentRunId: failedRun.id,
        idempotencyKey: input.idempotencyKey,
        skipDispatch: input.skipDispatch,
    });
}

export async function executeGenerationRun(
    runId: string,
    aiClient: OpenAI = defaultOpenai
): Promise<GenerationRun | null> {
    const claimed = await prisma.generationRun.updateMany({
        where: { id: runId, status: 'pending' },
        data: {
            status: 'running',
            startedAt: new Date(),
            heartbeatAt: new Date(),
        },
    });
    if (claimed.count === 0) {
        return prisma.generationRun.findUnique({ where: { id: runId } });
    }

    const run = await prisma.generationRun.findUnique({ where: { id: runId } });
    if (!run) return null;

    const steps: StepState[] = Array.isArray(run.stepsJson) && run.stepsJson.length > 0
        ? (run.stepsJson as unknown as StepState[])
        : createInitialSteps();

    const markStepStart = async (stepName: GenerationStep) => {
        const idx = steps.findIndex((s) => s.step === stepName);
        if (idx !== -1) {
            steps[idx] = { ...steps[idx], status: 'running', startedAt: new Date().toISOString() };
        }
        await updateStepsInDb(runId, stepName, steps);
        await persistAndEmitEvent(runId, 'step:started', {
            runId,
            step: stepName,
            label: steps[idx]?.label ?? stepName,
            timestamp: new Date().toISOString(),
        });
    };

    const markStepDone = async (
        stepName: GenerationStep,
        summary: string,
        status: 'completed' | 'skipped' = 'completed',
        extraData?: Record<string, unknown>
    ) => {
        const idx = steps.findIndex((s) => s.step === stepName);
        const now = new Date();
        let durationMs = 0;
        if (idx !== -1) {
            const started = steps[idx].startedAt ? new Date(steps[idx].startedAt!).getTime() : now.getTime();
            durationMs = Math.max(0, now.getTime() - started);
            steps[idx] = {
                ...steps[idx],
                status,
                summary,
                completedAt: now.toISOString(),
                durationMs,
            };
        }
        await updateStepsInDb(runId, stepName, steps, extraData);
        await persistAndEmitEvent(runId, 'step:completed', {
            runId,
            step: stepName,
            status,
            summary,
            durationMs,
            timestamp: now.toISOString(),
        });
    };

    const failStep = async (
        stepName: GenerationStep,
        reason: FailureReason,
        message: string
    ) => {
        const idx = steps.findIndex((s) => s.step === stepName);
        if (idx !== -1) {
            steps[idx] = {
                ...steps[idx],
                status: 'failed',
                error: message,
                completedAt: new Date().toISOString(),
            };
        }
        await persistAndEmitEvent(runId, 'step:failed', {
            runId,
            step: stepName,
            error: message,
            willRetry: false,
            timestamp: new Date().toISOString(),
        });
        await failAndRefundRun(runId, reason, message, steps);
    };

    try {
        // STEP 1: Requirement Analysis
        await markStepStart('requirement_analysis');
        let analysis: Record<string, unknown> = {
            goal: run.prompt,
            audience: 'General web visitors',
            sections: ['Hero', 'Features', 'Showcase', 'CTA', 'Footer'],
            styleDirection: 'Modern, responsive Tailwind UI',
        };
        try {
            const analysisRes = await callModelWithFallback(
                aiClient,
                [
                    {
                        role: 'system',
                        content:
                            'Analyze the website request and return ONLY valid JSON with keys: goal, audience, sections (string[]), styleDirection, interactiveFeatures (string[]).',
                    },
                    { role: 'user', content: run.prompt },
                ],
                1000
            );
            const rawAnalysis = analysisRes.choices?.[0]?.message?.content ?? '';
            analysis = safeParseJson(rawAnalysis, analysis);
        } catch (err: any) {
            await failStep(
                'requirement_analysis',
                'provider_error',
                'AI provider failed during requirement analysis. Please try again.'
            );
            return prisma.generationRun.findUnique({ where: { id: runId } });
        }
        await markStepDone('requirement_analysis', 'Extracted requirements and sections', 'completed', {
            analysisJson: analysis as any,
        });

        // STEP 2: Architecture & Website Planning
        await markStepStart('architecture_plan');
        let plan: Record<string, unknown> = {
            layout: 'Single-page responsive layout with sticky navbar and footer',
            palette: 'Indigo/Slate modern dark or light contrast',
            components: analysis.sections ?? ['Hero', 'Features', 'Footer'],
        };
        try {
            const planRes = await callModelWithFallback(
                aiClient,
                [
                    {
                        role: 'system',
                        content:
                            'Create a concise website architecture plan. Return ONLY valid JSON with keys: layout, palette, typography, components (string[]), interactions (string[]).',
                    },
                    {
                        role: 'user',
                        content: `Prompt: ${run.prompt}\nAnalysis: ${JSON.stringify(analysis)}`,
                    },
                ],
                1200
            );
            const rawPlan = planRes.choices?.[0]?.message?.content ?? '';
            plan = safeParseJson(rawPlan, plan);
        } catch {
            await failStep(
                'architecture_plan',
                'provider_error',
                'AI provider failed during architecture planning. Please try again.'
            );
            return prisma.generationRun.findUnique({ where: { id: runId } });
        }
        await markStepDone('architecture_plan', 'Planned layout, palette, and components', 'completed', {
            planJson: plan as any,
        });

        // STEP 3: Component Generation
        await markStepStart('component_generation');
        const codeGenSystemPrompt = `You are an expert web developer. Create a complete, production-ready, single-page website based on the requirements and architecture plan.
CRITICAL REQUIREMENTS:
- Output valid HTML ONLY (<!DOCTYPE html> ... </html>).
- Include <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script> in <head>.
- Use Tailwind CSS classes for responsive layout and modern styling.
- Put interactive JavaScript inside a <script> tag before </body> using addEventListener (do NOT use eval, new Function, document.write, or inline on* HTML attributes).
- Do NOT include markdown fences or explanations.`;

        let generatedHtml = '';
        try {
            const codeRes = await callModelWithFallback(
                aiClient,
                [
                    { role: 'system', content: codeGenSystemPrompt },
                    {
                        role: 'user',
                        content: `User Prompt: ${run.prompt}\nAnalysis: ${JSON.stringify(analysis)}\nPlan: ${JSON.stringify(plan)}`,
                    },
                ],
                16000
            );
            generatedHtml = extractHtmlFromResponse(codeRes);
        } catch {
            await failStep(
                'component_generation',
                'provider_error',
                'AI provider failed during component generation. Please try again.'
            );
            return prisma.generationRun.findUnique({ where: { id: runId } });
        }

        if (!generatedHtml) {
            await failStep(
                'component_generation',
                'invalid_output',
                'AI model returned empty or non-HTML output.'
            );
            return prisma.generationRun.findUnique({ where: { id: runId } });
        }
        await markStepDone('component_generation', 'Generated HTML, Tailwind UI, and interactive scripts');

        // STEP 4: Static HTML/CSS/JS Validation
        await markStepStart('validation');
        let validation = validateAndSanitizeHtml(generatedHtml);
        await markStepDone(
            'validation',
            validation.valid
                ? 'Static validation passed'
                : `Found ${validation.errors.length} validation issue(s)`,
            'completed',
            { validationJson: validation as any }
        );

        // STEP 5: Automatic Error Correction (if needed)
        const correctionLogs: CorrectionLogEntry[] = [];
        let retryCount = 0;

        if (!validation.valid) {
            await markStepStart('error_correction');
            let currentHtml = generatedHtml;

            for (let attempt = 1; attempt <= MAX_CORRECTION_ATTEMPTS; attempt++) {
                retryCount = attempt;
                await persistAndEmitEvent(runId, 'step:failed', {
                    runId,
                    step: 'error_correction',
                    attempt,
                    errors: validation.errors,
                    willRetry: true,
                    timestamp: new Date().toISOString(),
                });

                try {
                    const fixRes = await callModelWithFallback(
                        aiClient,
                        [
                            {
                                role: 'system',
                                content:
                                    'Fix all listed HTML/CSS/JS validation errors in the provided website code. Return ONLY complete valid HTML (<!DOCTYPE html> ... </html>) without markdown fences.',
                            },
                            {
                                role: 'user',
                                content: `Validation Errors:\n${validation.errors.join('\n')}\n\nCurrent HTML:\n${currentHtml}`,
                            },
                        ],
                        16000
                    );
                    const repaired = extractHtmlFromResponse(fixRes);
                    if (repaired) {
                        currentHtml = repaired;
                        validation = validateAndSanitizeHtml(currentHtml);
                    }
                } catch {
                    // Record failed attempt and continue if attempts remain
                }

                correctionLogs.push({
                    attempt,
                    errors: [...validation.errors],
                    resolved: validation.valid,
                    timestamp: new Date().toISOString(),
                });

                if (validation.valid) break;
            }

            if (!validation.valid) {
                await prisma.generationRun.update({
                    where: { id: runId },
                    data: {
                        retryCount,
                        correctionLogs: correctionLogs as any,
                        validationJson: validation as any,
                    },
                });
                await failStep(
                    'error_correction',
                    'max_retries_exceeded',
                    `Generated code failed validation after ${MAX_CORRECTION_ATTEMPTS} correction attempt(s).`
                );
                return prisma.generationRun.findUnique({ where: { id: runId } });
            }

            await markStepDone(
                'error_correction',
                `Resolved validation errors in ${retryCount} attempt(s)`,
                'completed',
                {
                    retryCount,
                    correctionLogs: correctionLogs as any,
                    validationJson: validation as any,
                }
            );
        } else {
            await markStepStart('error_correction');
            await markStepDone('error_correction', 'No corrections needed', 'skipped');
        }

        // STEP 6: Final Output & Version Persistence
        await markStepStart('final_output');
        const finalHtml = validation.sanitizedHtml;

        const savedVersion = await prisma.$transaction(async (tx) => {
            const version = await tx.version.create({
                data: {
                    code: finalHtml,
                    description: 'Multi-step AI generation',
                    projectId: run.projectId,
                },
            });

            await tx.websiteProject.update({
                where: { id: run.projectId },
                data: {
                    current_code: finalHtml,
                    current_version_index: version.id,
                },
            });

            await tx.conversation.create({
                data: {
                    role: 'assistant',
                    content: 'Your website has been generated through the 6-step AI pipeline and is ready to preview.',
                    projectId: run.projectId,
                },
            });

            return version;
        });

        await markStepDone('final_output', 'Saved version and published preview', 'completed', {
            status: 'completed',
            versionId: savedVersion.id,
            completedAt: new Date(),
        });

        await persistAndEmitEvent(runId, 'run:completed', {
            runId,
            projectId: run.projectId,
            versionId: savedVersion.id,
            current_code: finalHtml,
            timestamp: new Date().toISOString(),
        });

        return prisma.generationRun.findUnique({ where: { id: runId } });
    } catch (err: any) {
        console.error(`[generation] Unexpected failure in run ${runId}:`, err?.message ?? err);
        await failAndRefundRun(
            runId,
            'internal_error',
            'An unexpected error occurred during generation. Your credits were refunded.',
            steps
        );
        return prisma.generationRun.findUnique({ where: { id: runId } });
    }
}
