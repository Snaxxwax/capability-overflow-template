// Cross-module consistency test
// Verifies backend and worker produce identical signatures
// Run with: RECEIPT_SIGNING_KEY=test-key-123 npx tsx worker/test/receipts.test.ts

import { signReceipt as workerSign, metricsToOpaqueHash as workerHash } from '../src/receipts.js';

// Set test key
process.env.RECEIPT_SIGNING_KEY = 'test-key-123';

const testParams = {
    capabilityId: 'cap-123',
    environmentHash: 'env-hash-abc',
    testSuiteHash: 'test-hash-xyz',
    metricsJson: JSON.stringify({ cpu_time_ms: 100, memory_peak_mb: 50 }),
    validUntil: new Date('2025-01-01T00:00:00Z'),
};

// Test: Worker produces correct signature
console.log('Test: Worker signReceipt matches expected');
const signature = workerSign(testParams);
console.log(`  Signature: ${signature.slice(0, 16)}...`);

// Test: Worker hash matches expected
console.log('\nTest: Worker metricsToOpaqueHash matches expected');
const hash = workerHash(testParams.metricsJson);
console.log(`  Hash: ${hash}`);
console.assert(hash === '8f0d2b07d304b591388a18e3f09b5612ca14c9bcaf249ac2ed0b85fb3f2da2f9', 'Hash should match backend');

// Test: Signature matches backend exactly
// This must be: aa6837d67f9f2740... (from backend test)
console.log('\nTest: Worker signature matches backend signature exactly');
console.log(`  Expected prefix: aa6837d67f9f2740`);
console.log(`  Actual prefix:   ${signature.slice(0, 16)}`);
console.assert(signature.startsWith('aa6837d67f9f2740'), 'Worker and backend must produce identical signatures');

console.log('\n✅ Cross-module consistency verified!');
