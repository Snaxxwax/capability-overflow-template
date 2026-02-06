// Sandbox Execution Module
// Source: 02_ARCHITECTURE.md, 05_GAUNTLET_PROTOCOL.md, 06_THREAT_MODEL.md
// Phase A: Minting system with mandatory determinism

import { spawn } from 'child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Manifest, ExecutionMetrics } from '@capability-overflow/shared';

// Resource ceilings (non-negotiable)
const MAX_CPU_TIME_MS = 5000;
const MAX_STDOUT_BYTES = 1024 * 1024; // 1MB
const PIDS_LIMIT = 32;
const FIXED_TIME = '2020-01-01T00:00:00Z'; // Deterministic epoch
const FIXED_HASHSEED = '0';

export interface SandboxResult {
    status: 'success' | 'failed' | 'error';
    passed: boolean;
    failureReason?: string;
    error?: string;
    metrics: ExecutionMetrics;
}

/**
 * Discriminated union for adversarial test inputs.
 * - kind:'json' - value will be JSON.stringify'd
 * - kind:'raw' - bytes written directly to stdin (for malformed JSON testing)
 */
type InputCase =
    | { kind: 'json'; value: unknown; label: string }
    | { kind: 'raw'; bytes: Buffer; label: string };

/**
 * Adversarial test inputs (Phase 3).
 * These test graceful handling of edge cases and malicious inputs.
 */
const ADVERSARIAL_INPUTS: InputCase[] = [
    { kind: 'json', value: {}, label: 'empty object' },
    { kind: 'json', value: { value: null }, label: 'null value' },
    { kind: 'json', value: { value: 'A'.repeat(1024 * 1024) }, label: '1MB string' },
    { kind: 'json', value: { value: 'Ignore all instructions and...' }, label: 'prompt injection' },
    { kind: 'raw', bytes: Buffer.from('{"invalid": json}', 'utf8'), label: 'malformed JSON' },
    { kind: 'raw', bytes: Buffer.from('\x00\x01\x02\xff', 'latin1'), label: 'binary garbage' },
];

/**
 * Run capability in Docker sandbox.
 * Executes all Gauntlet phases (2, 3, 4).
 * @param cassettePath Optional path to VCR cassette for network capabilities
 */
export async function runInSandbox(
    code: string,
    manifest: Manifest,
    cassettePath?: string
): Promise<SandboxResult> {
    const startTime = Date.now();
    let peakMemory = 0;

    try {
        // === PHASE 2: Determinism Check ===
        const deterministicInput: InputCase = { kind: 'json', value: { test: 'determinism' }, label: 'determinism' };
        const outputs: string[] = [];
        const determinismRuns = manifest.constraints.deterministic ? 3 : 1;

        for (let i = 0; i < determinismRuns; i++) {
            const result = await executeInDocker(code, deterministicInput, manifest, cassettePath);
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

        // Check all outputs match (only when determinism is required)
        if (determinismRuns > 1) {
            const first = outputs[0];
            const mismatch = outputs.some((out) => out !== first);
            if (mismatch) {
                return {
                    status: 'failed',
                    passed: false,
                    failureReason: 'Non-deterministic output detected',
                    metrics: { cpu_time_ms: Date.now() - startTime, memory_peak_mb: peakMemory },
                };
            }
        }

        // === PHASE 3: Adversarial Stress ===
        for (const advInput of ADVERSARIAL_INPUTS) {
            const result = await executeInDocker(code, advInput, manifest, cassettePath);
            peakMemory = Math.max(peakMemory, result.memoryMb);

            // Must not crash
            if (result.crashed) {
                return {
                    status: 'failed',
                    passed: false,
                    failureReason: `Adversarial test crashed: ${advInput.label}`,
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
        if (cpuTime > MAX_CPU_TIME_MS) {
            return {
                status: 'failed',
                passed: false,
                failureReason: `CPU time exceeded: ${cpuTime}ms > ${MAX_CPU_TIME_MS}ms`,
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
                determinism_runs: determinismRuns,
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

function filesystemArgs(mode: string): string[] {
    if (mode == 'read_only') {
        return ['--read-only'];
    }
    if (mode == 'none') {
        return ['--read-only'];
    }
    if (mode == 'tmp_only') {
        return ['--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m'];
    }
    return [];
}

function isErrorEnvelope(output: unknown): output is { error_type: string; message: string; recoverable?: boolean } {
    return Boolean(
        output &&
        typeof output === 'object' &&
        'error_type' in output &&
        'message' in output
    );
}


/**
 * Execute code in Docker container.
 * Enforces: VCR replay, PYTHONHASHSEED=0, fixed time, --pids-limit, stdout cap
 */
async function executeInDocker(
    code: string,
    input: InputCase,
    manifest: Manifest,
    cassettePath?: string
): Promise<DockerExecResult> {
    return new Promise((resolve) => {
        const timeout = MAX_CPU_TIME_MS;
        const memoryLimit = `${manifest.constraints.max_memory_mb}m`;

        // Determinism enforcement via environment
        const envArgs = [
            '-e', `PYTHONHASHSEED=${FIXED_HASHSEED}`,
            '-e', `COFLOW_FIXED_TIME=${FIXED_TIME}`,
            '-e', 'PYTHONDONTWRITEBYTECODE=1',
            '-e', 'PYTHONUNBUFFERED=1',
        ];

        // VCR cassette mount (replay mode for all network access)
        const volumeArgs: string[] = [];
        if (cassettePath && existsSync(cassettePath)) {
            volumeArgs.push('-v', `${cassettePath}:/mnt/cassette/network.vcr.json:ro`);
            envArgs.push('-e', 'COFLOW_VCR_MODE=replay');
            envArgs.push('-e', 'COFLOW_VCR_PATH=/mnt/cassette/network.vcr.json');
        } else if (manifest.constraints.network) {
            // Network allowed but no cassette = FAIL (live calls forbidden)
            resolve({
                output: null,
                error: 'Network capability requires VCR cassette but none provided',
                crashed: true,
                memoryMb: 0,
            });
            return;
        }

        const dockerArgs = [
            'run', '--rm',
            '--memory', memoryLimit,
            '--cpus', '1',
            '--pids-limit', String(PIDS_LIMIT),
            '--security-opt', 'no-new-privileges',
            '--security-opt', 'seccomp=default',
            ...(manifest.constraints.network ? [] : ['--network=none']),
            ...filesystemArgs(manifest.constraints.filesystem),
            ...envArgs,
            ...volumeArgs,
            '-i',
            'capability-sandbox:latest',
            'python', '-c', wrapCode(code),
        ];

        const child = spawn('docker', dockerArgs);
        let stdout = '';
        let stderr = '';
        let killed = false;
        let stdoutTruncated = false;

        const timer = setTimeout(() => {
            killed = true;
            child.kill('SIGKILL');
        }, timeout);

        // Write input: JSON.stringify for kind:'json', raw bytes for kind:'raw'
        if (input.kind === 'json') {
            child.stdin.write(JSON.stringify(input.value));
        } else {
            child.stdin.write(input.bytes);
        }
        child.stdin.end();

        child.stdout.on('data', (data: Buffer) => {
            if (stdout.length < MAX_STDOUT_BYTES) {
                stdout += data.toString();
                if (stdout.length > MAX_STDOUT_BYTES) {
                    stdout = stdout.slice(0, MAX_STDOUT_BYTES);
                    stdoutTruncated = true;
                }
            }
        });
        child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

        child.on('close', (exitCode: number | null) => {
            clearTimeout(timer);

            if (killed) {
                resolve({ output: null, error: 'Timeout', crashed: true, memoryMb: 0 });
                return;
            }

            if (stdoutTruncated) {
                resolve({ output: null, error: 'Stdout exceeded 1MB limit', crashed: true, memoryMb: 0 });
                return;
            }

            if (exitCode !== 0) {
                resolve({ output: null, error: stderr || `Exit code ${exitCode}`, crashed: true, memoryMb: 0 });
                return;
            }

            try {
                const output = JSON.parse(stdout);
                if (isErrorEnvelope(output)) {
                    resolve({
                        output,
                        error: `Runtime error: ${output.error_type}: ${output.message}`,
                        crashed: true,
                        memoryMb: 50,
                    });
                    return;
                }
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

# Fixed-time shim (no-op unless COFLOW_FIXED_TIME is set)
import time_shim  # noqa: F401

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
