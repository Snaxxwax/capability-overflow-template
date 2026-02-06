// Phase B Executor - Sandbox Execution Boundary
// Reuses hardened Docker execution from Phase A
// Source: Phase B PRD - Mandatory execution via sandbox

import { spawn } from 'child_process';
import { existsSync } from 'fs';
import type { ExecutionConstraints } from '@capability-overflow/shared';

// Resource ceilings (non-negotiable, same as Phase A)
const MAX_CPU_TIME_MS = 5000;
const MAX_STDOUT_BYTES = 1024 * 1024; // 1MB
const PIDS_LIMIT = 32;
const FIXED_TIME = '2020-01-01T00:00:00Z';
const FIXED_HASHSEED = '0';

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
 * Filesystem constraint to Docker args.
 */
function filesystemArgs(mode: string): string[] {
    switch (mode) {
        case 'read_only':
        case 'none':
            return ['--read-only'];
        case 'tmp_only':
            return ['--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m'];
        default:
            return [];
    }
}

/**
 * Wrap Python code with JSON stdin/stdout harness.
 */
function wrapCode(code: string): string {
    const escaped = code.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `
import sys, json
user_code = '''${escaped}'''
exec(compile(user_code, '<capability>', 'exec'))
if 'run' in dir():
    try:
        input_data = json.loads(sys.stdin.read() or '{}')
        result = run(input_data)
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({"error_type": "EXECUTION_ERROR", "message": str(e)}))
        sys.exit(1)
else:
    print(json.dumps({"error_type": "NO_ENTRYPOINT", "message": "No run() function found"}))
    sys.exit(1)
`;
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
export async function executeInSandbox(
    artifactCode: string,
    input: unknown,
    constraints: ExecutionConstraints,
    cassettePath?: string
): Promise<ExecutionResult> {
    const startTime = Date.now();

    return new Promise((resolve) => {
        const timeout = MAX_CPU_TIME_MS;
        const memoryLimit = `${constraints.max_memory_mb}m`;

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
        } else if (constraints.network) {
            // Network allowed but no cassette = FAIL (live calls forbidden)
            resolve({
                status: 'FAILED',
                exit_code: null,
                error: 'Network capability requires VCR cassette but none provided',
                metrics: { cpu_time_ms: 0, stdout_bytes: 0, truncated: false },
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
            ...(constraints.network ? [] : ['--network=none']),
            ...filesystemArgs(constraints.filesystem),
            ...envArgs,
            ...volumeArgs,
            '-i',
            'capability-sandbox:latest',
            'python', '-c', wrapCode(artifactCode),
        ];

        const child = spawn('docker', dockerArgs);
        let stdout = '';
        let stderr = '';
        let killed = false;
        let truncated = false;

        const timer = setTimeout(() => {
            killed = true;
            child.kill('SIGKILL');
        }, timeout);

        // Write input as JSON
        child.stdin.write(JSON.stringify(input));
        child.stdin.end();

        child.stdout.on('data', (data: Buffer) => {
            if (stdout.length < MAX_STDOUT_BYTES) {
                stdout += data.toString();
                if (stdout.length > MAX_STDOUT_BYTES) {
                    stdout = stdout.slice(0, MAX_STDOUT_BYTES);
                    truncated = true;
                }
            }
        });
        child.stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
        });

        child.on('close', (exitCode: number | null) => {
            clearTimeout(timer);
            const cpuTime = Date.now() - startTime;

            if (killed) {
                resolve({
                    status: 'TIMEOUT',
                    exit_code: exitCode,
                    error: 'Execution timeout exceeded',
                    metrics: { cpu_time_ms: cpuTime, stdout_bytes: stdout.length, truncated },
                });
                return;
            }

            if (truncated) {
                resolve({
                    status: 'RESOURCE_EXCEEDED',
                    exit_code: exitCode,
                    error: 'Stdout exceeded 1MB limit',
                    output: stdout,
                    stderr,
                    metrics: { cpu_time_ms: cpuTime, stdout_bytes: stdout.length, truncated: true },
                });
                return;
            }

            if (exitCode !== 0) {
                resolve({
                    status: 'FAILED',
                    exit_code: exitCode,
                    error: stderr || `Exit code ${exitCode}`,
                    output: stdout,
                    stderr,
                    metrics: { cpu_time_ms: cpuTime, stdout_bytes: stdout.length, truncated },
                });
                return;
            }

            resolve({
                status: 'SUCCESS',
                exit_code: 0,
                output: stdout.trim(),
                stderr: stderr || undefined,
                metrics: { cpu_time_ms: cpuTime, stdout_bytes: stdout.length, truncated },
            });
        });

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({
                status: 'FAILED',
                exit_code: null,
                error: `Spawn error: ${err.message}`,
                metrics: { cpu_time_ms: Date.now() - startTime, stdout_bytes: 0, truncated: false },
            });
        });
    });
}
