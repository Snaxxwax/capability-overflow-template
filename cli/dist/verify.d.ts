import type { ReceiptBundle, VerificationResult, ExecutionConstraints } from '@capability-overflow/shared';
/**
 * Verify receipt signature locally.
 * Returns true only if signature is valid.
 */
export declare function verifyReceiptSignature(receipt: ReceiptBundle): boolean;
/**
 * Verify artifact digest matches expected hash.
 */
export declare function verifyArtifactDigest(artifactDigest: string, expectedDigest: string): boolean;
/**
 * Verify freshness (valid_until not expired).
 */
export declare function verifyFreshness(validUntil: string | null): boolean;
/**
 * Verify policy compliance.
 * Local constraints must be ⊆ capability constraints.
 */
export declare function verifyPolicyCompliance(requested: ExecutionConstraints, capability: ExecutionConstraints): boolean;
/**
 * Full verification of install bundle.
 * Order matters: signature → digest → policy → freshness
 * Any failure = hard reject.
 */
export declare function verifyInstallBundle(bundle: {
    artifact: {
        digest: string;
        source: string;
    };
    receipt: ReceiptBundle;
    policy: {
        constraints: ExecutionConstraints;
    };
}, requestedConstraints: ExecutionConstraints): VerificationResult;
