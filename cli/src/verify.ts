// Capability Overflow CLI - Client-Side Verification
// Phase B: Pure, local verification. Any failure = hard reject.
// Source: Phase B PRD Section 6

import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { ReceiptBundle, VerificationResult, ExecutionConstraints } from '@capability-overflow/shared';

/**
 * Get signing key from environment.
 * Same key must be used for signing (Phase A) and verification (Phase B).
 */
function getSigningKey(): Buffer {
    const key = process.env.RECEIPT_SIGNING_KEY;
    if (!key) {
        throw new Error('RECEIPT_SIGNING_KEY environment variable is required for verification');
    }
    return Buffer.from(key, 'utf8');
}

/**
 * Hash metrics_json to produce opaque hash.
 * CRITICAL: metrics_json is treated as opaque bytes, never re-serialized.
 */
function metricsToOpaqueHash(metricsJson: string): string {
    return createHash('sha256').update(metricsJson, 'utf8').digest('hex');
}

/**
 * Build signature payload exactly as Phase A does.
 * Must be byte-identical to backend/worker implementations.
 */
function buildSignaturePayload(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metricsHash: string,
    validUntil: Date | null
): string {
    return [
        capabilityId,
        environmentHash,
        testSuiteHash,
        metricsHash,
        validUntil ? validUntil.toISOString() : 'null',
    ].join(':');
}

/**
 * Verify receipt signature locally.
 * Returns true only if signature is valid.
 */
export function verifyReceiptSignature(receipt: ReceiptBundle): boolean {
    const key = getSigningKey();
    const metricsHash = metricsToOpaqueHash(receipt.metrics_json);

    const payload = buildSignaturePayload(
        receipt.capability_id,
        receipt.environment_hash,
        receipt.test_suite_hash,
        metricsHash,
        receipt.valid_until ? new Date(receipt.valid_until) : null
    );

    const expectedSignature = createHmac('sha256', key)
        .update(payload, 'utf8')
        .digest('hex');

    // Timing-safe comparison
    const sigBuffer = Buffer.from(receipt.signature, 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length) {
        return false;
    }

    return timingSafeEqual(sigBuffer, expectedBuffer);
}

/**
 * Verify artifact digest matches expected hash.
 */
export function verifyArtifactDigest(artifactDigest: string, expectedDigest: string): boolean {
    return artifactDigest === expectedDigest;
}

/**
 * Verify freshness (valid_until not expired).
 */
export function verifyFreshness(validUntil: string | null): boolean {
    if (validUntil === null) {
        return true;  // No expiration
    }
    const expiry = new Date(validUntil);
    return expiry > new Date();
}

/**
 * Verify policy compliance.
 * Local constraints must be ⊆ capability constraints.
 */
export function verifyPolicyCompliance(
    requested: ExecutionConstraints,
    capability: ExecutionConstraints
): boolean {
    // If requesting determinism, capability must be deterministic
    if (requested.deterministic && !capability.deterministic) {
        return false;
    }

    // If requesting no network, capability must not require network
    if (!requested.network && capability.network) {
        return false;
    }

    // Memory: capability must support at least requested amount
    if (capability.max_memory_mb < requested.max_memory_mb) {
        return false;
    }

    // Filesystem: requested mode must be compatible
    // TODO: implement proper filesystem mode hierarchy

    return true;
}

/**
 * Full verification of install bundle.
 * Order matters: signature → digest → policy → freshness
 * Any failure = hard reject.
 */
export function verifyInstallBundle(bundle: {
    artifact: { digest: string; source: string };
    receipt: ReceiptBundle;
    policy: { constraints: ExecutionConstraints };
}, requestedConstraints: ExecutionConstraints): VerificationResult {
    // 1. Verify receipt signature
    if (!verifyReceiptSignature(bundle.receipt)) {
        return {
            valid: false,
            error_type: 'SIGNATURE_INVALID',
            message: 'Receipt signature verification failed',
        };
    }

    // 2. Verify artifact digest
    // Compute digest from source and compare to declared digest
    const artifactBytes = Buffer.from(bundle.artifact.source, 'base64');
    const computedDigest = `sha256:${createHash('sha256').update(artifactBytes).digest('hex')}`;
    if (computedDigest !== bundle.artifact.digest) {
        return {
            valid: false,
            error_type: 'DIGEST_MISMATCH',
            message: `Artifact digest mismatch: expected ${bundle.artifact.digest}, got ${computedDigest}`,
        };
    }

    // 3. Verify policy compliance
    if (!verifyPolicyCompliance(requestedConstraints, bundle.policy.constraints)) {
        return {
            valid: false,
            error_type: 'POLICY_VIOLATION',
            message: 'Requested constraints are incompatible with capability constraints',
        };
    }

    // 4. Verify freshness
    if (!verifyFreshness(bundle.receipt.valid_until)) {
        return {
            valid: false,
            error_type: 'EXPIRED',
            message: `Receipt expired at ${bundle.receipt.valid_until}`,
        };
    }

    return { valid: true };
}
