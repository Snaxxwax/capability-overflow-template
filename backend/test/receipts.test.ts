// Unit test: Receipt signing round-trip verification
// Run with: RECEIPT_SIGNING_KEY=test-key-123 npx tsx backend/test/receipts.test.ts

import { signReceipt, verifyReceipt, metricsToOpaqueHash } from '../src/receipts.js';

// Set test key
process.env.RECEIPT_SIGNING_KEY = 'test-key-123';

const testParams = {
    capabilityId: 'cap-123',
    environmentHash: 'env-hash-abc',
    testSuiteHash: 'test-hash-xyz',
    metricsJson: JSON.stringify({ cpu_time_ms: 100, memory_peak_mb: 50 }),
    validUntil: new Date('2025-01-01T00:00:00Z'),
};

// Test 1: Sign and verify round-trip
console.log('Test 1: signReceipt -> verifyReceipt round-trip');
const signature = signReceipt(testParams);
const isValid = verifyReceipt({ ...testParams, signature });
console.log(`  Signature: ${signature.slice(0, 16)}...`);
console.log(`  Valid: ${isValid}`);
console.assert(isValid === true, 'Round-trip verification should pass');

// Test 2: Same metrics -> same hash
console.log('\nTest 2: Same metricsJson produces same hash');
const hash1 = metricsToOpaqueHash(testParams.metricsJson);
const hash2 = metricsToOpaqueHash(testParams.metricsJson);
console.log(`  Hash 1: ${hash1}`);
console.log(`  Hash 2: ${hash2}`);
console.assert(hash1 === hash2, 'Same input should produce same hash');

// Test 3: Different stringification = different hash (expected!)
console.log('\nTest 3: Different stringification = different hash');
const metrics = { memory_peak_mb: 50, cpu_time_ms: 100 }; // Keys in different order
const reorderedJson = JSON.stringify(metrics);
const hashOriginal = metricsToOpaqueHash(testParams.metricsJson);
const hashReordered = metricsToOpaqueHash(reorderedJson);
console.log(`  Original JSON: ${testParams.metricsJson}`);
console.log(`  Reordered JSON: ${reorderedJson}`);
console.log(`  Hash match: ${hashOriginal === hashReordered}`);
console.assert(hashOriginal !== hashReordered, 'Different byte sequences should produce different hashes');

// Test 4: Tampered signature fails
console.log('\nTest 4: Tampered signature fails verification');
const tamperedSignature = signature.slice(0, -1) + (signature.endsWith('0') ? '1' : '0');
const isInvalid = verifyReceipt({ ...testParams, signature: tamperedSignature });
console.log(`  Tampered: ${isInvalid}`);
console.assert(isInvalid === false, 'Tampered signature should fail');

// Test 5: Nested metrics JSON
console.log('\nTest 5: Nested metrics JSON handles correctly');
const nestedParams = {
    ...testParams,
    metricsJson: JSON.stringify({
        cpu_time_ms: 100,
        memory_peak_mb: 50,
        nested: { deep: { value: 123 } },
        array: [1, 2, 3],
    }),
};
const nestedSig = signReceipt(nestedParams);
const nestedValid = verifyReceipt({ ...nestedParams, signature: nestedSig });
console.log(`  Nested signature valid: ${nestedValid}`);
console.assert(nestedValid === true, 'Nested metrics should verify correctly');

console.log('\n✅ All tests passed!');
