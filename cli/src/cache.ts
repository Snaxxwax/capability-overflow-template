// Capability Overflow CLI - Immutable Cache
// Phase B: Local, immutable storage of verified bundles
// Source: Phase B PRD Section 8
// B.2: Transport-safe cache layout with separate artifact.bin

import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import type { InstallBundle, FilesystemMode, ArtifactTransport, PolicySnapshot, ExecutionConstraints } from '@capability-overflow/shared';

/**
 * Cache directory location.
 * Default: ~/.capability-overflow/cache
 */
function getCacheDir(): string {
    const cacheDir = process.env.CAP_CACHE_DIR || join(homedir(), '.capability-overflow', 'cache');
    if (!existsSync(cacheDir)) {
        mkdirSync(cacheDir, { recursive: true });
    }
    return cacheDir;
}

/**
 * Generate cache key from capability_id and artifact_digest.
 * Key: (capability_id, artifact_digest) → deterministic hash
 */
function cacheKey(capabilityId: string, artifactDigest: string): string {
    return createHash('sha256')
        .update(`${capabilityId}:${artifactDigest}`)
        .digest('hex')
        .slice(0, 16);
}

/**
 * Cache entry metadata (bundle.json).
 * Does NOT contain artifact bytes - those are in artifact.bin
 */
interface CacheEntry {
    capability: {
        id: string;
        name: string;
        version: string;
    };
    artifact: {
        digest: string;
        transport: ArtifactTransport;
        size_bytes: number;
        // source is NOT stored - artifact.bin has exact bytes
    };
    receipt: {
        capability_id: string;
        environment_hash: string;
        test_suite_hash: string;
        metrics_json: string;
        valid_until: string | null;
        signature: string;
    };
    policy: {
        constraints: ExecutionConstraints;
    };
    cached_at: string;
}

/**
 * Check if a bundle is already cached.
 */
export function isCached(capabilityId: string, artifactDigest: string): boolean {
    const key = cacheKey(capabilityId, artifactDigest);
    const bundlePath = join(getCacheDir(), `${key}.bundle.json`);
    const artifactPath = join(getCacheDir(), `${key}.artifact.bin`);
    return existsSync(bundlePath) && existsSync(artifactPath);
}

/**
 * Store a verified bundle in cache.
 * Layout:
 *   {key}.bundle.json - metadata (receipt, policy, capability info)
 *   {key}.artifact.bin - exact artifact bytes
 * 
 * Immutable: will not overwrite existing entries.
 */
export function cacheBundle(bundle: InstallBundle): void {
    const key = cacheKey(bundle.capability.id, bundle.artifact.digest);
    const bundlePath = join(getCacheDir(), `${key}.bundle.json`);
    const artifactPath = join(getCacheDir(), `${key}.artifact.bin`);

    // Immutable: refuse to overwrite
    if (existsSync(bundlePath) && existsSync(artifactPath)) {
        return;  // Already cached, no-op
    }

    // Decode artifact bytes from source
    const artifactBytes = Buffer.from(bundle.artifact.source, 'base64');

    // Verify size matches declared size
    if (bundle.artifact.size_bytes !== undefined && artifactBytes.length !== bundle.artifact.size_bytes) {
        throw new Error(`Artifact size mismatch: expected ${bundle.artifact.size_bytes}, got ${artifactBytes.length}`);
    }

    // Verify digest over exact bytes
    const computedDigest = `sha256:${createHash('sha256').update(artifactBytes).digest('hex')}`;
    if (computedDigest !== bundle.artifact.digest) {
        throw new Error(`Artifact digest mismatch: expected ${bundle.artifact.digest}, got ${computedDigest}`);
    }

    // Write artifact.bin (exact bytes)
    writeFileSync(artifactPath, artifactBytes);

    // Write bundle.json (metadata only, no source)
    const entry: CacheEntry = {
        capability: bundle.capability,
        artifact: {
            digest: bundle.artifact.digest,
            transport: bundle.artifact.transport,
            size_bytes: artifactBytes.length,
        },
        receipt: bundle.receipt,
        policy: bundle.policy,
        cached_at: new Date().toISOString(),
    };
    writeFileSync(bundlePath, JSON.stringify(entry, null, 2), 'utf8');
}

/**
 * Retrieve a cached bundle by capability_id and artifact_digest.
 * Reconstructs InstallBundle from bundle.json + artifact.bin
 */
export function getCachedBundle(capabilityId: string, artifactDigest: string): InstallBundle | null {
    const key = cacheKey(capabilityId, artifactDigest);
    const bundlePath = join(getCacheDir(), `${key}.bundle.json`);
    const artifactPath = join(getCacheDir(), `${key}.artifact.bin`);

    if (!existsSync(bundlePath) || !existsSync(artifactPath)) {
        return null;
    }

    const entry = JSON.parse(readFileSync(bundlePath, 'utf8')) as CacheEntry;
    const artifactBytes = readFileSync(artifactPath);

    // Verify digest over exact cached bytes (DoD: flip 1 byte → fail)
    const computedDigest = `sha256:${createHash('sha256').update(artifactBytes).digest('hex')}`;
    if (computedDigest !== entry.artifact.digest) {
        throw new Error(`Cache integrity violation: artifact.bin digest mismatch`);
    }

    return {
        capability: entry.capability,
        artifact: {
            digest: entry.artifact.digest,
            transport: entry.artifact.transport as 'inline_b64' | 'oci' | 'file' | 'https',
            source: artifactBytes.toString('base64'),
            size_bytes: entry.artifact.size_bytes,
        },
        receipt: entry.receipt,
        policy: entry.policy,
    };
}

/**
 * Find cached bundle by capability name (for cap run).
 * Returns the most recent cache entry matching the name.
 */
export function findCachedByName(name: string): InstallBundle | null {
    const cacheDir = getCacheDir();
    if (!existsSync(cacheDir)) {
        return null;
    }

    const files = readdirSync(cacheDir).filter(f => f.endsWith('.bundle.json'));
    let found: { entry: CacheEntry; artifactPath: string } | null = null;

    for (const file of files) {
        try {
            const bundlePath = join(cacheDir, file);
            const entry = JSON.parse(readFileSync(bundlePath, 'utf8')) as CacheEntry;
            if (entry.capability.name === name) {
                if (!found || entry.cached_at > found.entry.cached_at) {
                    const key = file.replace('.bundle.json', '');
                    found = { entry, artifactPath: join(cacheDir, `${key}.artifact.bin`) };
                }
            }
        } catch {
            // Skip corrupted cache entries
        }
    }

    if (!found || !existsSync(found.artifactPath)) {
        return null;
    }

    const artifactBytes = readFileSync(found.artifactPath);

    // Verify digest
    const computedDigest = `sha256:${createHash('sha256').update(artifactBytes).digest('hex')}`;
    if (computedDigest !== found.entry.artifact.digest) {
        throw new Error(`Cache integrity violation: artifact digest mismatch for ${name}`);
    }

    return {
        capability: found.entry.capability,
        artifact: {
            digest: found.entry.artifact.digest,
            transport: found.entry.artifact.transport as 'inline_b64' | 'oci' | 'file' | 'https',
            source: artifactBytes.toString('base64'),
            size_bytes: found.entry.artifact.size_bytes,
        },
        receipt: found.entry.receipt,
        policy: found.entry.policy,
    };
}

/**
 * List all cached bundles (metadata only, no artifact loading).
 */
export function listCachedBundles(): InstallBundle[] {
    const cacheDir = getCacheDir();
    if (!existsSync(cacheDir)) {
        return [];
    }

    const files = readdirSync(cacheDir).filter(f => f.endsWith('.bundle.json'));
    const bundles: InstallBundle[] = [];

    for (const file of files) {
        try {
            const bundlePath = join(cacheDir, file);
            const entry = JSON.parse(readFileSync(bundlePath, 'utf8')) as CacheEntry;
            const key = file.replace('.bundle.json', '');
            const artifactPath = join(cacheDir, `${key}.artifact.bin`);

            if (!existsSync(artifactPath)) {
                continue;
            }

            // For listing, we don't load full artifact - just metadata
            bundles.push({
                capability: entry.capability,
                artifact: {
                    digest: entry.artifact.digest,
                    transport: entry.artifact.transport as 'inline_b64' | 'oci' | 'file' | 'https',
                    source: '', // Empty - not loaded for list
                    size_bytes: entry.artifact.size_bytes,
                },
                receipt: entry.receipt,
                policy: entry.policy,
            });
        } catch {
            // Skip corrupted cache entries
        }
    }

    return bundles;
}
