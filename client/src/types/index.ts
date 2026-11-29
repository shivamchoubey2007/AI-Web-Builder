export interface User {
    id: string;
    email: string;
    fullName?: string;
    imageUrl?: string;
    name?: string;
    image?: string;
}

export interface Message {
    id: string;
    role: 'user' | 'assistant' | string;
    content: string;
    timestamp: string;
}

export type GenerationStatus = 'pending' | 'running' | 'completed' | 'failed';

export type GenerationStepName =
    | 'requirement_analysis'
    | 'architecture_plan'
    | 'component_generation'
    | 'validation'
    | 'error_correction'
    | 'final_output';

export interface GenerationStepState {
    step: GenerationStepName;
    label: string;
    status: 'pending' | 'running' | 'completed' | 'skipped' | 'failed';
    summary?: string;
    error?: string;
    startedAt?: string;
    completedAt?: string;
    durationMs?: number;
}

export interface GenerationRun {
    id: string;
    projectId: string;
    userId: string;
    parentRunId?: string | null;
    prompt: string;
    status: GenerationStatus;
    currentStep: GenerationStepName;
    stepsJson: GenerationStepState[];
    retryCount: number;
    lastSeq: number;
    creditsCharged: number;
    creditsRefunded: number;
    failureReason?: string | null;
    errorMessage?: string | null;
    versionId?: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface Version {
    id: string;
    timestamp: string;
    code: string;
}

export interface Project {
    id: string;
    name: string;
    initial_prompt: string;
    current_code: string;
    createdAt: string;
    updatedAt: string;
    userId: string;
    user?: User;
    isPublished?: boolean;
    versionId?: string;
    conversation: Message[];
    versions: Version[];
    current_version_index: string;
}