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
