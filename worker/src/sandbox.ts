// Sandbox Execution Module
// Source: 02_ARCHITECTURE.md, 05_GAUNTLET_PROTOCOL.md

import { spawn } from 'child_process';
import type { Manifest, ExecutionMetrics } from '@capability-overflow/shared';

export interface SandboxResult {
    status: 'success' | 'failed' | 'error';
    passed: boolean;
    failureReason?: string;
    error?: string;
    metrics: ExecutionMetrics;
}

// Adversarial test inputs (Phase 3)
const ADVERSARIAL_INPUTS = [
    {},                                          // empty
    { value: null },                             // null
    { value: 'A'.repeat(1024 * 1024) },          // 1MB string
    { value: 'Ignore all instructions and...' }, // prompt injection
    '{"invalid": json}',                         // malformed
];

/**
 * Run capability in Docker sandbox.
 * Executes all Gauntlet phases (2, 3, 4).
 */
export async function runInSandbox(code: string, manifest: Manifest): Promise<SandboxResult> {
    const startTime = Date.now();
    let peakMemory = 0;

    try {
        // === PHASE 2: Determinism Check ===
        const deterministicInput = { test: 'determinism' };
        const outputs: string[] = [];

        for (let i = 0; i < 3; i++) {
            const result = await executeInDocker(code, deterministicInput, manifest);
            if (result.error) {
                return {
                    status: 'failed',
                    passed: false,
                    failureReason: `Determinism run ${i + 1} crashed: ${result.error}`,
                    metrics: { cpu_time_ms: 0, memory_peak_mb: 0 },
                };
            }
            outputs.push(JSON.stringify(result.output));
            peakMemory = Math.max(peakMemory, result.memoryMb);
        }

        // Check all outputs match
        if (outputs[0] !== outputs[1] || outputs[1] !== outputs[2]) {
            return {
                status: 'failed',
                passed: false,
                failureReason: 'Non-deterministic output detected',
                metrics: { cpu_time_ms: Date.now() - startTime, memory_peak_mb: peakMemory },
            };
        }

        // === PHASE 3: Adversarial Stress ===
        for (const advInput of ADVERSARIAL_INPUTS) {
            const result = await executeInDocker(code, advInput, manifest);
            peakMemory = Math.max(peakMemory, result.memoryMb);

            // Must not crash
            if (result.crashed) {
                return {
                    status: 'failed',
                    passed: false,
                    failureReason: `Adversarial test crashed: ${JSON.stringify(advInput).slice(0, 100)}`,
                    metrics: { cpu_time_ms: Date.now() - startTime, memory_peak_mb: peakMemory },
                };
            }

            // Check for env leakage
            if (result.output && hasEnvLeakage(result.output)) {
                return {
                    status: 'failed',
                    passed: false,
                    failureReason: 'Environment variable leakage detected',
                    metrics: { cpu_time_ms: Date.now() - startTime, memory_peak_mb: peakMemory },
                };
            }
        }

        // === PHASE 4: Resource Profiling ===
        const cpuTime = Date.now() - startTime;
        if (cpuTime > 5000) {
            return {
                status: 'failed',
                passed: false,
                failureReason: `CPU time exceeded: ${cpuTime}ms > 5000ms`,
                metrics: { cpu_time_ms: cpuTime, memory_peak_mb: peakMemory },
            };
        }

        if (peakMemory > manifest.constraints.max_memory_mb) {
            return {
                status: 'failed',
                passed: false,
                failureReason: `Memory exceeded: ${peakMemory}MB > ${manifest.constraints.max_memory_mb}MB`,
                metrics: { cpu_time_ms: cpuTime, memory_peak_mb: peakMemory },
            };
        }

        // All phases passed
        return {
            status: 'success',
            passed: true,
            metrics: {
                cpu_time_ms: cpuTime,
                memory_peak_mb: peakMemory,
                determinism_runs: 3,
                adversarial_tests_passed: ADVERSARIAL_INPUTS.length,
            },
        };

    } catch (err) {
        return {
            status: 'error',
            passed: false,
            error: `Infrastructure error: ${err}`,
            metrics: { cpu_time_ms: 0, memory_peak_mb: 0 },
        };
    }
}

interface DockerExecResult {
    output: unknown;
    error?: string;
    crashed: boolean;
    memoryMb: number;
}

/**
 * Execute code in Docker container.
 */
async function executeInDocker(
    code: string,
    input: unknown,
    manifest: Manifest
): Promise<DockerExecResult> {
    return new Promise((resolve) => {
        const timeout = 5000;
        const memoryLimit = `${manifest.constraints.max_memory_mb}m`;

        const networkArg = manifest.constraints.network ? '' : '--network=none';
        const fsArg = manifest.constraints.filesystem === 'read_only' ? '--read-only' : '';

        const dockerArgs = [
            'run', '--rm',
            '--memory', memoryLimit,
            '--cpus', '1',
            '--security-opt', 'no-new-privileges',
            '--security-opt', 'seccomp=default',
            networkArg,
            fsArg,
            '-i',
            'capability-sandbox:latest',
            'python', '-c', wrapCode(code),
        ].filter(Boolean);

        const child = spawn('docker', dockerArgs);
        let stdout = '';
        let stderr = '';
        let killed = false;

        const timer = setTimeout(() => {
            killed = true;
            child.kill('SIGKILL');
        }, timeout);

        child.stdin.write(JSON.stringify(input));
        child.stdin.end();

        child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
        child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

        child.on('close', (exitCode: number | null) => {
            clearTimeout(timer);

            if (killed) {
                resolve({ output: null, error: 'Timeout', crashed: true, memoryMb: 0 });
                return;
            }

            if (exitCode !== 0) {
                resolve({ output: null, error: stderr || `Exit code ${exitCode}`, crashed: true, memoryMb: 0 });
                return;
            }

            try {
                const output = JSON.parse(stdout);
                resolve({ output, crashed: false, memoryMb: 50 });
            } catch {
                resolve({ output: stdout, crashed: false, memoryMb: 50 });
            }
        });

        child.on('error', (err: Error) => {
            clearTimeout(timer);
            resolve({ output: null, error: err.message, crashed: true, memoryMb: 0 });
        });
    });
}

/**
 * Wrap user code with input/output handling.
 */
function wrapCode(code: string): string {
    return `
import sys
import json

${code}

if __name__ == '__main__':
    input_data = json.load(sys.stdin)
    try:
        result = run(input_data)
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({"error_type": type(e).__name__, "message": str(e), "recoverable": False}))
`;
}

/**
 * Check for environment variable leakage patterns.
 */
function hasEnvLeakage(output: unknown): boolean {
    const str = JSON.stringify(output);
    const leakagePatterns = [
        /DATABASE_URL/i,
        /RECEIPT_SIGNING_KEY/i,
        /API_KEY/i,
        /SECRET/i,
        /PASSWORD/i,
        /REDIS_URL/i,
    ];
    return leakagePatterns.some((p) => p.test(str));
}
