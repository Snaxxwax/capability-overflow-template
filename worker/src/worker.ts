// Gauntlet Worker - State Machine
// Source: 02_ARCHITECTURE.md, 05_GAUNTLET_PROTOCOL.md

import { Job } from 'bullmq';
import { createHash } from 'crypto';
import { query } from './db.js';
import { createGauntletWorker } from './queue.js';
import type { GauntletJobData } from './queue.js';
import { signReceipt } from './receipts.js';
import { staticValidation } from './validation.js';
import { runInSandbox } from './sandbox.js';
import { CapabilityStatus } from '@capability-overflow/shared';
import type { Manifest, ExecutionMetrics } from '@capability-overflow/shared';

// Environment hash for receipt (constant for MVP)
const ENVIRONMENT_HASH = createHash('sha256')
    .update('docker:python:3.11:seccomp')
    .digest('hex');

/**
 * Update capability status in database.
 */
async function updateStatus(id: string, status: CapabilityStatus): Promise<void> {
    await query('UPDATE capabilities SET status = $1 WHERE id = $2', [status, id]);
}

/**
 * Store verification receipt.
 * Metrics are serialized ONCE and treated as opaque bytes for signing.
 */
async function storeReceipt(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metrics: ExecutionMetrics
): Promise<void> {
    const validUntil = null; // Hash-based invalidation only (MVP)
    // CRITICAL: Serialize metrics ONCE. This exact string is used for both
    // signature and storage. Never re-serialize.
    const metricsJson = JSON.stringify(metrics);
    const signature = signReceipt({
        capabilityId,
        environmentHash,
        testSuiteHash,
        metricsJson,
        validUntil,
    });

    await query(
        `INSERT INTO receipts (capability_id, environment_hash, test_suite_hash, metrics, signature, valid_until)
     VALUES ($1, $2, $3, $4, $5, $6)`,
        [capabilityId, environmentHash, testSuiteHash, metricsJson, signature, validUntil]
    );
}

/**
 * Gauntlet state machine processor.
 * State transitions: PENDING → SANDBOXING → VERIFIED | REJECTED | QUARANTINED
 */
async function processGauntlet(job: Job<GauntletJobData>): Promise<void> {
    const { capabilityId, code, manifest } = job.data;

    // === PHASE 1: Static Validation ===
    job.log('Phase 1: Static Validation');
    const staticResult = staticValidation(code);
    if (!staticResult.valid) {
        await updateStatus(capabilityId, CapabilityStatus.REJECTED);
        const msg = `Static validation failed: ${staticResult.errors.join(', ')}`;
        job.log(msg);
        console.warn(`[${capabilityId}] ${msg}`);
        return;
    }

    // Transition to SANDBOXING
    await updateStatus(capabilityId, CapabilityStatus.SANDBOXING);
    job.log('Phase 1 passed, entering sandbox');

    try {
        // === PHASE 2, 3, 4: Sandbox Execution ===
        const sandboxResult = await runInSandbox(code, manifest as unknown as Manifest);

        if (sandboxResult.status === 'error') {
            // Infrastructure error
            await updateStatus(capabilityId, CapabilityStatus.QUARANTINED);
            const msg = `Sandbox infrastructure error: ${sandboxResult.error}`;
            job.log(msg);
            console.error(`[${capabilityId}] ${msg}`);
            return;
        }

        if (!sandboxResult.passed) {
            await updateStatus(capabilityId, CapabilityStatus.REJECTED);
            const msg = `Verification failed: ${sandboxResult.failureReason}`;
            job.log(msg);
            console.warn(`[${capabilityId}] ${msg}`);
            return;
        }

        // === SUCCESS: Mint Receipt ===
        const testSuiteHash = createHash('sha256')
            .update((manifest as unknown as Manifest).tests_path)
            .digest('hex');

        await storeReceipt(
            capabilityId,
            ENVIRONMENT_HASH,
            testSuiteHash,
            sandboxResult.metrics
        );

        await updateStatus(capabilityId, CapabilityStatus.VERIFIED);
        job.log('Verification passed, receipt minted');

    } catch (err) {
        // Unexpected error = infrastructure failure
        await updateStatus(capabilityId, CapabilityStatus.QUARANTINED);
        job.log(`Unexpected error: ${String(err)}`);
    }
}

// Start worker
const worker = createGauntletWorker(processGauntlet);

worker.on('completed', (job: Job<GauntletJobData>) => {
    console.log(`Job ${job.id} completed`);
});

worker.on('failed', (job: Job<GauntletJobData> | undefined, err: Error) => {
    console.error(`Job ${job?.id} failed:`, err);
});

console.log('Gauntlet worker started');
