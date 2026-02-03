import type { Manifest, ExecutionMetrics } from '@capability-overflow/shared';
export interface SandboxResult {
    status: 'success' | 'failed' | 'error';
    passed: boolean;
    failureReason?: string;
    error?: string;
    metrics: ExecutionMetrics;
}
/**
 * Run capability in Docker sandbox.
 * Executes all Gauntlet phases (2, 3, 4).
 */
export declare function runInSandbox(code: string, manifest: Manifest): Promise<SandboxResult>;
