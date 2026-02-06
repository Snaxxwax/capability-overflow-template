// Capability Overflow Shared Types
// Source: 02_ARCHITECTURE.md, 04_MANIFEST_SCHEMA.json

export enum CapabilityStatus {
    PENDING = 'PENDING',
    SANDBOXING = 'SANDBOXING',
    VERIFIED = 'VERIFIED',
    REJECTED = 'REJECTED',
    QUARANTINED = 'QUARANTINED',
}

export enum FilesystemConstraint {
    READ_ONLY = 'read_only',
    NONE = 'none',
    TMP_ONLY = 'tmp_only',
}

export interface ManifestConstraints {
    network: boolean;
    filesystem: FilesystemConstraint;
    max_memory_mb: number;
    deterministic: boolean;
}

export interface Manifest {
    name: string;
    version: string;
    inputs: Record<string, unknown>;
    outputs: Record<string, unknown>;
    constraints: ManifestConstraints;
    tests_path: string;
}

export interface Capability {
    id: string;
    content_hash: string;
    manifest: Manifest;
    status: CapabilityStatus;
    created_at: Date;
}

// Execution metrics are stored as JSONB and are intentionally schema-light in MVP.
export interface ExecutionMetrics {
    cpu_time_ms?: number;
    memory_peak_mb?: number;
    determinism_runs?: number;
    adversarial_tests_passed?: number;
    [key: string]: unknown;
}

export interface Receipt {
    id: string;
    capability_id: string;
    environment_hash: string;
    test_suite_hash: string;
    metrics: ExecutionMetrics;
    signature: string;
    valid_until: Date | null;
}

// ============================================================
// Phase B: Spending / Resolution Runtime Types
// ============================================================

/**
 * Filesystem constraint modes.
 */
export type FilesystemMode = 'read_only' | 'none' | 'tmp_only';

/**
 * Execution constraints for /install request.
 */
export interface ExecutionConstraints {
    network: boolean;
    filesystem: FilesystemMode;
    max_memory_mb: number;
    deterministic: boolean;
}

/**
 * Install request schema.
 * ref: capability-name@version (semver range supported)
 */
export interface InstallRequest {
    ref: string;  // e.g., "csv-to-json@^1.0.0"
    constraints: ExecutionConstraints;
}

/**
 * Artifact transport types.
 * - inline_b64: Base64-encoded in JSON (temporary, for MVP)
 * - oci: OCI registry reference (oci://registry/name@digest)
 * - file: Local file path (file:///path/to/artifact)
 * - https: HTTPS URL (https://example.com/artifact.tar)
 */
export type ArtifactTransport = 'inline_b64' | 'oci' | 'file' | 'https';

/**
 * Artifact metadata in install bundle.
 * Digest is verified over EXACT bytes, not re-serialized JSON.
 */
export interface ArtifactInfo {
    digest: string;           // sha256:... (over exact artifact bytes)
    transport: ArtifactTransport;
    source: string;           // oci://... | file://... | https://... | base64 data
    size_bytes: number;       // Exact size for validation
}

/**
 * Receipt as delivered in install bundle.
 * metrics_json is the EXACT bytes stored - never re-serialized.
 */
export interface ReceiptBundle {
    capability_id: string;
    environment_hash: string;
    test_suite_hash: string;
    metrics_json: string;  // Opaque bytes, never parsed
    valid_until: string | null;
    signature: string;
}

/**
 * Policy snapshot in install bundle.
 */
export interface PolicySnapshot {
    constraints: ExecutionConstraints;
}

/**
 * Capability metadata in install bundle.
 */
export interface CapabilityInfo {
    id: string;
    name: string;
    version: string;
}

/**
 * Resolution trace for deterministic selection audit.
 * Explains why a particular version was selected.
 */
export interface ResolutionTrace {
    candidates: Array<{
        id: string;
        version: string;
        constraint_match: boolean;
        reason?: string;
    }>;
    selected_id: string;
    selection_reason: string;
    tie_breaker_used?: 'version' | 'issued_at';
}

/**
 * Immutable install bundle returned by /install.
 * Contains everything needed for offline verification and execution.
 */
export interface InstallBundle {
    capability: CapabilityInfo;
    artifact: ArtifactInfo;
    receipt: ReceiptBundle;
    policy: PolicySnapshot;
    resolution_trace?: ResolutionTrace;  // Optional audit trace
}

/**
 * Verification result from client-side verification.
 * Any failure = hard reject, no execution.
 */
export type VerificationResult =
    | { valid: true }
    | { valid: false; error_type: InstallErrorType; message: string };

/**
 * Install error types (typed, stable).
 */
export type InstallErrorType =
    | 'NOT_FOUND'           // Capability does not exist
    | 'NO_MATCH'            // No version satisfies ref
    | 'CONSTRAINT_VIOLATION'// Constraints incompatible
    | 'INVALID_STATE'       // Capability not VERIFIED
    | 'SIGNATURE_INVALID'   // Receipt signature mismatch
    | 'DIGEST_MISMATCH'     // Artifact digest mismatch
    | 'POLICY_VIOLATION'    // Policy compliance failure
    | 'EXPIRED';            // Receipt valid_until exceeded

/**
 * Install error response.
 */
export interface InstallError {
    error_type: InstallErrorType;
    message: string;
}

