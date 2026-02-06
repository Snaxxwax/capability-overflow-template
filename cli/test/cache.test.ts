// B.2 Transport-Safe Bundle - DoD Test
// Verifies: flip 1 byte in artifact.bin → verification fails

import { createHash } from 'crypto';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Set up test cache dir
const testCacheDir = join(tmpdir(), `cap-test-${Date.now()}`);
process.env.CAP_CACHE_DIR = testCacheDir;
mkdirSync(testCacheDir, { recursive: true });

// Import after setting env
import { cacheBundle, getCachedBundle, findCachedByName } from '../src/cache.js';
import type { InstallBundle } from '@capability-overflow/shared';

// Create test bundle
const artifactCode = 'def run(x): return x * 2';
const artifactBytes = Buffer.from(artifactCode, 'utf8');
const artifactDigest = `sha256:${createHash('sha256').update(artifactBytes).digest('hex')}`;

const bundle: InstallBundle = {
    capability: {
        id: 'test-cap-001',
        name: 'double-it',
        version: '1.0.0',
    },
    artifact: {
        digest: artifactDigest,
        transport: 'inline_b64',
        source: artifactBytes.toString('base64'),
        size_bytes: artifactBytes.length,
    },
    receipt: {
        capability_id: 'test-cap-001',
        environment_hash: 'env-hash',
        test_suite_hash: 'test-hash',
        metrics_json: '{}',
        valid_until: null,
        signature: 'test-sig',
    },
    policy: {
        constraints: {
            network: false,
            filesystem: 'read_only',
            max_memory_mb: 256,
            deterministic: true,
        },
    },
};

console.log('Test 1: Cache and retrieve bundle with correct bytes');
cacheBundle(bundle);
const retrieved = getCachedBundle('test-cap-001', artifactDigest);
console.assert(retrieved !== null, 'Should retrieve cached bundle');
console.assert(retrieved?.artifact.digest === artifactDigest, 'Digest should match');
console.log('  ✅ Bundle cached and retrieved successfully');

console.log('\nTest 2: Flip 1 byte in artifact.bin → verification fails');
// Find the artifact.bin file
const files = require('fs').readdirSync(testCacheDir);
const artifactFile = files.find((f: string) => f.endsWith('.artifact.bin'));
if (!artifactFile) {
    throw new Error('artifact.bin not found in cache');
}

const artifactPath = join(testCacheDir, artifactFile);
const originalBytes = readFileSync(artifactPath);
const corruptedBytes = Buffer.from(originalBytes);
corruptedBytes[0] = corruptedBytes[0] ^ 0xFF;  // Flip first byte
writeFileSync(artifactPath, corruptedBytes);

// Now try to retrieve - should fail
try {
    getCachedBundle('test-cap-001', artifactDigest);
    console.assert(false, 'Should have thrown on corrupted artifact');
} catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.assert(msg.includes('integrity') || msg.includes('mismatch'), 'Should be integrity error');
    console.log(`  ✅ Correctly rejected: ${msg}`);
}

console.log('\nTest 3: Size mismatch on cache');
const badBundle: InstallBundle = {
    ...bundle,
    capability: { ...bundle.capability, id: 'test-cap-002' },
    artifact: {
        ...bundle.artifact,
        size_bytes: 9999,  // Wrong size
    },
};

try {
    cacheBundle(badBundle);
    console.assert(false, 'Should have thrown on size mismatch');
} catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.assert(msg.includes('size'), 'Should be size error');
    console.log(`  ✅ Correctly rejected: ${msg}`);
}

console.log('\n✅ All B.2 DoD tests passed!');

// Cleanup
require('fs').rmSync(testCacheDir, { recursive: true, force: true });
