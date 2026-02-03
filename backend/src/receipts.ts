// Receipt Signing and Verification
// Source: 07_RECEIPTS.md

import { createHmac, createHash } from 'crypto';
import type { ExecutionMetrics } from '@capability-overflow/shared';

const SIGNING_KEY_VAR = 'RECEIPT_SIGNING_KEY';

/**
 * Get the HMAC signing key from environment.
 * Throws if not configured.
 */
function getSigningKey(): string {
    const key = process.env[SIGNING_KEY_VAR];
    if (!key) {
        throw new Error(`${SIGNING_KEY_VAR} environment variable is not set`);
    }
    return key;
}

/**
 * Compute SHA256 hash of canonical JSON serialization.
 * Canonical = keys sorted lexicographically, no whitespace, UTF-8.
 */
export function canonicalJsonHash(obj: Record<string, unknown>): string {
    const canonical = JSON.stringify(obj, Object.keys(obj).sort());
    return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Build the canonical payload for HMAC signature.
 * Order: capability_id | environment_hash | test_suite_hash | metrics_hash | valid_until
 */
export function buildSignaturePayload(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metrics: ExecutionMetrics,
    validUntil: Date | null
): string {
    const metricsHash = canonicalJsonHash(metrics as Record<string, unknown>);
    const validUntilStr = validUntil ? validUntil.toISOString() : 'NULL';
    return `${capabilityId}|${environmentHash}|${testSuiteHash}|${metricsHash}|${validUntilStr}`;
}

/**
 * Sign a receipt payload using HMAC-SHA256.
 */
export function signReceipt(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metrics: ExecutionMetrics,
    validUntil: Date | null
): string {
    const payload = buildSignaturePayload(
        capabilityId,
        environmentHash,
        testSuiteHash,
        metrics,
        validUntil
    );
    const key = getSigningKey();
    return createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

/**
 * Verify a receipt signature.
 * Returns true if and only if the HMAC matches.
 */
export function verifyReceipt(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metrics: ExecutionMetrics,
    validUntil: Date | null,
    signature: string
): boolean {
    const expectedSignature = signReceipt(
        capabilityId,
        environmentHash,
        testSuiteHash,
        metrics,
        validUntil
    );
    // Timing-safe comparison
    if (expectedSignature.length !== signature.length) {
        return false;
    }
    let result = 0;
    for (let i = 0; i < expectedSignature.length; i++) {
        result |= expectedSignature.charCodeAt(i) ^ signature.charCodeAt(i);
    }
    return result === 0;
}
