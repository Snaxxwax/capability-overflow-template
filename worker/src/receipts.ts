// Receipt Signing and Verification
// Source: 07_RECEIPTS.md
// CRITICAL: This module MUST produce byte-identical output to backend/src/receipts.ts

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
 * Recursively canonicalize a value for JSON serialization.
 * - Arrays: canonicalize each element
 * - Objects: sort keys lexicographically, canonicalize each value
 * - Primitives: return as-is
 */
function canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(canonicalize);
    }
    if (value && typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};
        for (const key of Object.keys(obj).sort()) {
            sorted[key] = canonicalize(obj[key]);
        }
        return sorted;
    }
    return value;
}

/**
 * Compute SHA256 hash of canonical JSON serialization.
 * Canonical = keys sorted lexicographically (deep), no whitespace, UTF-8.
 */
export function canonicalJsonHash(obj: Record<string, unknown>): string {
    const canonical = JSON.stringify(canonicalize(obj));
    return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Hash metrics as opaque bytes. Once metrics are captured, they are
 * never re-serialized - we hash the original JSON string directly.
 */
export function metricsToOpaqueHash(metricsJson: string): string {
    return createHash('sha256').update(metricsJson, 'utf8').digest('hex');
}

/**
 * Build the canonical payload for HMAC signature.
 * Order: capability_id | environment_hash | test_suite_hash | metrics_hash | valid_until
 */
export function buildSignaturePayload(
    capabilityId: string,
    environmentHash: string,
    testSuiteHash: string,
    metricsHash: string,
    validUntil: Date | null
): string {
    const validUntilStr = validUntil ? validUntil.toISOString() : 'NULL';
    return `${capabilityId}|${environmentHash}|${testSuiteHash}|${metricsHash}|${validUntilStr}`;
}

/**
 * Parameters for signing a receipt.
 * metricsJson: The ORIGINAL JSON string of metrics (treated as opaque bytes)
 */
export interface SignReceiptParams {
    capabilityId: string;
    environmentHash: string;
    testSuiteHash: string;
    metricsJson: string;
    validUntil: Date | null;
}

/**
 * Parameters for verifying a receipt.
 */
export interface VerifyReceiptParams extends SignReceiptParams {
    signature: string;
}

/**
 * Sign a receipt payload using HMAC-SHA256.
 * Uses object params to prevent positional argument mistakes.
 */
export function signReceipt(params: SignReceiptParams): string {
    const { capabilityId, environmentHash, testSuiteHash, metricsJson, validUntil } = params;
    const metricsHash = metricsToOpaqueHash(metricsJson);
    const payload = buildSignaturePayload(
        capabilityId,
        environmentHash,
        testSuiteHash,
        metricsHash,
        validUntil
    );
    const key = getSigningKey();
    return createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

/**
 * Verify a receipt signature.
 * Returns true if and only if the HMAC matches.
 * Uses object params to prevent positional argument mistakes.
 */
export function verifyReceipt(params: VerifyReceiptParams): boolean {
    const { capabilityId, environmentHash, testSuiteHash, metricsJson, validUntil, signature } = params;
    const expectedSignature = signReceipt({
        capabilityId,
        environmentHash,
        testSuiteHash,
        metricsJson,
        validUntil,
    });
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
