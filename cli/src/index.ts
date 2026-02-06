#!/usr/bin/env node
// Capability Overflow CLI - Phase B Spending Runtime
// Source: Phase B PRD Section 7

import { Command } from 'commander';
import { verifyInstallBundle } from './verify.js';
import { cacheBundle, findCachedByName, isCached, listCachedBundles } from './cache.js';
import type { InstallBundle, ExecutionConstraints } from '@capability-overflow/shared';

const program = new Command();

program
    .name('cap')
    .description('Capability Overflow CLI - Phase B Spending Runtime')
    .version('0.1.0');

/**
 * Parse ref into name and version.
 */
function parseRef(ref: string): { name: string; version: string } {
    const atIndex = ref.lastIndexOf('@');
    if (atIndex <= 0) {
        return { name: ref, version: '*' };
    }
    return {
        name: ref.slice(0, atIndex),
        version: ref.slice(atIndex + 1),
    };
}

/**
 * Fetch install bundle from registry.
 */
async function fetchBundle(ref: string, constraints: ExecutionConstraints): Promise<InstallBundle> {
    const registryUrl = process.env.CAP_REGISTRY_URL || 'http://localhost:3000';

    const response = await fetch(`${registryUrl}/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref, constraints }),
    });

    if (!response.ok) {
        const error = await response.json() as { error_type: string; message: string };
        throw new Error(`Install failed: ${error.error_type} - ${error.message}`);
    }

    return response.json() as Promise<InstallBundle>;
}

// ===== cap install =====
program
    .command('install <ref>')
    .description('Install a capability (fetch, verify, cache)')
    .option('--no-network', 'Require capability with network=false')
    .option('--deterministic', 'Require deterministic capability')
    .option('--max-memory <mb>', 'Maximum memory in MB', '256')
    .option('--filesystem <mode>', 'Filesystem mode: read_only | none | tmp_only', 'read_only')
    .action(async (ref: string, options: {
        network: boolean;
        deterministic: boolean;
        maxMemory: string;
        filesystem: string;
    }) => {
        try {
            const constraints: ExecutionConstraints = {
                network: options.network,
                filesystem: options.filesystem as 'read_only' | 'none' | 'tmp_only',
                max_memory_mb: parseInt(options.maxMemory, 10),
                deterministic: options.deterministic || false,
            };

            // Fetch bundle from registry
            const bundle = await fetchBundle(ref, constraints);

            // Check if already cached
            if (isCached(bundle.capability.id, bundle.artifact.digest)) {
                console.log(JSON.stringify({
                    status: 'ALREADY_CACHED',
                    capability: bundle.capability,
                }));
                return;
            }

            // Verify bundle locally (Phase B invariant: pure, local verification)
            const result = verifyInstallBundle(bundle, constraints);
            if (!result.valid) {
                console.log(JSON.stringify({
                    status: 'VERIFICATION_FAILED',
                    error_type: result.error_type,
                    message: result.message,
                }));
                process.exit(1);
            }

            // Cache verified bundle
            cacheBundle(bundle);

            console.log(JSON.stringify({
                status: 'INSTALLED',
                capability: bundle.capability,
                artifact_digest: bundle.artifact.digest,
            }));
        } catch (error) {
            console.log(JSON.stringify({
                status: 'ERROR',
                message: error instanceof Error ? error.message : String(error),
            }));
            process.exit(1);
        }
    });

// ===== cap run =====
program
    .command('run <ref>')
    .description('Execute a cached capability in sandbox')
    .option('--input <json>', 'Input JSON', '{}')
    .option('--cassette <path>', 'VCR cassette path (required if network=true)')
    .action(async (ref: string, options: { input: string; cassette?: string }) => {
        try {
            const { name } = parseRef(ref);

            // Find cached bundle
            const bundle = findCachedByName(name);
            if (!bundle) {
                console.log(JSON.stringify({
                    status: 'NOT_CACHED',
                    error_type: 'NOT_INSTALLED',
                    message: `Capability '${name}' is not installed. Run 'cap install ${ref}' first.`,
                }));
                process.exit(1);
            }

            // Re-verify before execution (Phase B invariant: receipt must verify before execution)
            const constraints: ExecutionConstraints = bundle.policy.constraints;
            const result = verifyInstallBundle(bundle, constraints);
            if (!result.valid) {
                console.log(JSON.stringify({
                    status: 'VERIFICATION_FAILED',
                    error_type: result.error_type,
                    message: result.message,
                }));
                process.exit(1);
            }

            // Parse input
            let input: unknown;
            try {
                input = JSON.parse(options.input);
            } catch {
                console.log(JSON.stringify({
                    status: 'INVALID_INPUT',
                    error_type: 'INVALID_INPUT',
                    message: 'Input must be valid JSON',
                }));
                process.exit(1);
            }

            // Decode artifact
            const artifactCode = Buffer.from(bundle.artifact.source, 'base64').toString('utf8');

            // Import executor (lazy to avoid circular deps)
            const { executeInSandbox } = await import('./executor.js');

            // Execute in hardened sandbox (MANDATORY execution boundary)
            // Enforces: memory, pids, timeout, seccomp, filesystem, VCR, stdout cap
            const execResult = await executeInSandbox(
                artifactCode,
                input,
                constraints,
                options.cassette
            );

            if (execResult.status === 'SUCCESS') {
                console.log(JSON.stringify({
                    status: 'SUCCESS',
                    output: execResult.output,
                    metrics: execResult.metrics,
                }));
            } else {
                console.log(JSON.stringify({
                    status: execResult.status,
                    error_type: execResult.status,
                    message: execResult.error,
                    exit_code: execResult.exit_code,
                    stderr: execResult.stderr,
                    metrics: execResult.metrics,
                }));
                process.exit(1);
            }
        } catch (error) {
            console.log(JSON.stringify({
                status: 'ERROR',
                error_type: 'INTERNAL_ERROR',
                message: error instanceof Error ? error.message : String(error),
            }));
            process.exit(1);
        }
    });

// ===== cap status =====
program
    .command('status <id>')
    .description('Display capability status from cache')
    .action(async (id: string) => {
        try {
            const bundles = listCachedBundles();
            const bundle = bundles.find(b => b.capability.id === id || b.capability.name === id);

            if (!bundle) {
                console.log(JSON.stringify({
                    status: 'NOT_FOUND',
                    message: `Capability '${id}' not found in cache`,
                }));
                process.exit(1);
            }

            // Check receipt validity
            const constraints: ExecutionConstraints = bundle.policy.constraints;
            const result = verifyInstallBundle(bundle, constraints);

            console.log(JSON.stringify({
                status: result.valid ? 'VERIFIED' : 'INVALID',
                capability: bundle.capability,
                receipt: {
                    environment_hash: bundle.receipt.environment_hash,
                    test_suite_hash: bundle.receipt.test_suite_hash,
                    valid_until: bundle.receipt.valid_until,
                    signature: bundle.receipt.signature.slice(0, 16) + '...',
                },
                verification: result.valid ? 'PASSED' : result,
            }));
        } catch (error) {
            console.log(JSON.stringify({
                status: 'ERROR',
                message: error instanceof Error ? error.message : String(error),
            }));
            process.exit(1);
        }
    });

// ===== cap list =====
program
    .command('list')
    .description('List all cached capabilities')
    .action(async () => {
        try {
            const bundles = listCachedBundles();
            console.log(JSON.stringify({
                status: 'OK',
                count: bundles.length,
                capabilities: bundles.map(b => ({
                    id: b.capability.id,
                    name: b.capability.name,
                    version: b.capability.version,
                    digest: b.artifact.digest,
                })),
            }));
        } catch (error) {
            console.log(JSON.stringify({
                status: 'ERROR',
                message: error instanceof Error ? error.message : String(error),
            }));
            process.exit(1);
        }
    });

program.parse();
