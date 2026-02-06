import type { InstallBundle } from '@capability-overflow/shared';
/**
 * Check if a bundle is already cached.
 */
export declare function isCached(capabilityId: string, artifactDigest: string): boolean;
/**
 * Store a verified bundle in cache.
 * Layout:
 *   {key}.bundle.json - metadata (receipt, policy, capability info)
 *   {key}.artifact.bin - exact artifact bytes
 *
 * Immutable: will not overwrite existing entries.
 */
export declare function cacheBundle(bundle: InstallBundle): void;
/**
 * Retrieve a cached bundle by capability_id and artifact_digest.
 * Reconstructs InstallBundle from bundle.json + artifact.bin
 */
export declare function getCachedBundle(capabilityId: string, artifactDigest: string): InstallBundle | null;
/**
 * Find cached bundle by capability name (for cap run).
 * Returns the most recent cache entry matching the name.
 */
export declare function findCachedByName(name: string): InstallBundle | null;
/**
 * List all cached bundles (metadata only, no artifact loading).
 */
export declare function listCachedBundles(): InstallBundle[];
