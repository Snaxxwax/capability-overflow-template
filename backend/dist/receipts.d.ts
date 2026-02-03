import type { ExecutionMetrics } from '@capability-overflow/shared';
/**
 * Compute SHA256 hash of canonical JSON serialization.
 * Canonical = keys sorted lexicographically, no whitespace, UTF-8.
 */
export declare function canonicalJsonHash(obj: Record<string, unknown>): string;
/**
 * Build the canonical payload for HMAC signature.
 * Order: capability_id | environment_hash | test_suite_hash | metrics_hash | valid_until
 */
export declare function buildSignaturePayload(capabilityId: string, environmentHash: string, testSuiteHash: string, metrics: ExecutionMetrics, validUntil: Date | null): string;
/**
 * Sign a receipt payload using HMAC-SHA256.
 */
export declare function signReceipt(capabilityId: string, environmentHash: string, testSuiteHash: string, metrics: ExecutionMetrics, validUntil: Date | null): string;
/**
 * Verify a receipt signature.
 * Returns true if and only if the HMAC matches.
 */
export declare function verifyReceipt(capabilityId: string, environmentHash: string, testSuiteHash: string, metrics: ExecutionMetrics, validUntil: Date | null, signature: string): boolean;
