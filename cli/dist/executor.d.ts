import type { ExecutionConstraints } from '@capability-overflow/shared';
/**
 * Execution result from Phase B runner.
 */
export interface ExecutionResult {
    status: 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'RESOURCE_EXCEEDED';
    output?: string;
    stderr?: string;
    exit_code: number | null;
    metrics: {
        cpu_time_ms: number;
        stdout_bytes: number;
        truncated: boolean;
    };
    error?: string;
}
/**
 * Execute artifact in hardened Docker sandbox.
 * This is the MANDATORY execution boundary for Phase B.
 *
 * Enforces:
 * - Memory limit (from constraints)
 * - CPU limit (1 core)
 * - PID limit (32)
 * - Timeout (5s)
 * - seccomp default
 * - no-new-privileges
 * - Filesystem constraints
 * - Network: none or VCR replay only
 * - Stdout cap (1MB)
 * - Deterministic: PYTHONHASHSEED=0, COFLOW_FIXED_TIME
 */
export declare function executeInSandbox(artifactCode: string, input: unknown, constraints: ExecutionConstraints, cassettePath?: string): Promise<ExecutionResult>;
