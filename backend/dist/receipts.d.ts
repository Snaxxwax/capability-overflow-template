/**
 * Compute SHA256 hash of canonical JSON serialization.
 * Canonical = keys sorted lexicographically (deep), no whitespace, UTF-8.
 */
export declare function canonicalJsonHash(obj: Record<string, unknown>): string;
/**
 * Hash metrics as opaque bytes. Once metrics are captured, they are
 * never re-serialized - we hash the original JSON string directly.
 */
export declare function metricsToOpaqueHash(metricsJson: string): string;
/**
 * Build the canonical payload for HMAC signature.
 * Order: capability_id | environment_hash | test_suite_hash | metrics_hash | valid_until
 */
export declare function buildSignaturePayload(capabilityId: string, environmentHash: string, testSuiteHash: string, metricsHash: string, validUntil: Date | null): string;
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
export declare function signReceipt(params: SignReceiptParams): string;
/**
 * Verify a receipt signature.
 * Returns true if and only if the HMAC matches.
 * Uses object params to prevent positional argument mistakes.
 */
export declare function verifyReceipt(params: VerifyReceiptParams): boolean;
