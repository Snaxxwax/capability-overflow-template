// CLI Verification Test
// Tests client-side verification logic
// Run with: RECEIPT_SIGNING_KEY=test-key-123 npx tsx cli/test/verify.test.ts

import { verifyReceiptSignature, verifyInstallBundle } from '../src/verify.js';
import type { ReceiptBundle, InstallBundle, ExecutionConstraints } from '@capability-overflow/shared';
import { createHash, createHmac } from 'crypto';

// Set test signing key
process.env.RECEIPT_SIGNING_KEY = 'test-key-123';

// Helper to create valid receipt
function createValidReceipt(): ReceiptBundle {
    const metricsJson = '{"cpu_time_ms":100,"memory_peak_mb":50}';
    const metricsHash = createHash('sha256').update(metricsJson, 'utf8').digest('hex');

    const payload = [
        'test-cap-id',
        'env-hash',
        'test-hash',
        metricsHash,
        'null',
    ].join(':');

    const signature = createHmac('sha256', Buffer.from('test-key-123', 'utf8'))
        .update(payload, 'utf8')
        .digest('hex');

    return {
        capability_id: 'test-cap-id',
        environment_hash: 'env-hash',
        test_suite_hash: 'test-hash',
        metrics_json: metricsJson,
        valid_until: null,
        signature,
    };
}

// Test 1: Valid receipt verifies
console.log('Test 1: Valid receipt signature verifies');
const validReceipt = createValidReceipt();
const isValid = verifyReceiptSignature(validReceipt);
console.log(`  Valid: ${isValid}`);
console.assert(isValid === true, 'Valid receipt should verify');

// Test 2: Tampered receipt fails
console.log('\nTest 2: Tampered receipt fails verification');
const tamperedReceipt: ReceiptBundle = {
    ...validReceipt,
    signature: validReceipt.signature.slice(0, -1) + '0',
};
const isTampered = verifyReceiptSignature(tamperedReceipt);
console.log(`  Tampered valid: ${isTampered}`);
console.assert(isTampered === false, 'Tampered receipt should fail');

// Test 3: Modified metrics fails
console.log('\nTest 3: Modified metrics_json fails verification');
const modifiedReceipt: ReceiptBundle = {
    ...validReceipt,
    metrics_json: '{"cpu_time_ms":200,"memory_peak_mb":50}',  // Changed cpu_time
};
const isModified = verifyReceiptSignature(modifiedReceipt);
console.log(`  Modified valid: ${isModified}`);
console.assert(isModified === false, 'Modified metrics should fail');

// Test 4: Full bundle verification
console.log('\nTest 4: Full install bundle verification');
const code = 'print("hello")';
const codeDigest = `sha256:${createHash('sha256').update(code).digest('hex')}`;

const bundle: InstallBundle = {
    capability: {
        id: 'test-cap-id',
        name: 'test-cap',
        version: '1.0.0',
    },
    artifact: {
        digest: codeDigest,
        transport: 'inline',
        source: Buffer.from(code).toString('base64'),
    },
    receipt: validReceipt,
    policy: {
        constraints: {
            network: false,
            filesystem: 'read_only',
            max_memory_mb: 256,
            deterministic: true,
        },
    },
};

const constraints: ExecutionConstraints = {
    network: false,
    filesystem: 'read_only',
    max_memory_mb: 256,
    deterministic: true,
};

const bundleResult = verifyInstallBundle(bundle, constraints);
console.log(`  Bundle valid: ${bundleResult.valid}`);
if (!bundleResult.valid) {
    console.log(`  Error: ${bundleResult.error_type} - ${bundleResult.message}`);
}
console.assert(bundleResult.valid === true, 'Valid bundle should verify');

// Test 5: Digest mismatch detected
console.log('\nTest 5: Artifact digest mismatch detected');
const badBundle: InstallBundle = {
    ...bundle,
    artifact: {
        ...bundle.artifact,
        digest: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
    },
};
const digestResult = verifyInstallBundle(badBundle, constraints);
console.log(`  Bad digest valid: ${digestResult.valid}`);
if (!digestResult.valid) {
    console.log(`  Error: ${digestResult.error_type}`);
}
console.assert(digestResult.valid === false, 'Bad digest should fail');
console.assert(!digestResult.valid && digestResult.error_type === 'DIGEST_MISMATCH', 'Should be DIGEST_MISMATCH');

// Test 6: Expired receipt rejected
console.log('\nTest 6: Expired receipt rejected');
// Create expired receipt (need to re-sign with expired date)
const expiredDate = new Date('2020-01-01T00:00:00Z');
const expiredPayload = [
    'test-cap-id',
    'env-hash',
    'test-hash',
    createHash('sha256').update(validReceipt.metrics_json, 'utf8').digest('hex'),
    expiredDate.toISOString(),
].join(':');
const expiredSig = createHmac('sha256', Buffer.from('test-key-123', 'utf8'))
    .update(expiredPayload, 'utf8')
    .digest('hex');

const expiredBundle: InstallBundle = {
    ...bundle,
    receipt: {
        ...validReceipt,
        valid_until: expiredDate.toISOString(),
        signature: expiredSig,
    },
};
const expiredResult = verifyInstallBundle(expiredBundle, constraints);
console.log(`  Expired valid: ${expiredResult.valid}`);
if (!expiredResult.valid) {
    console.log(`  Error: ${expiredResult.error_type}`);
}
console.assert(expiredResult.valid === false, 'Expired should fail');
console.assert(!expiredResult.valid && expiredResult.error_type === 'EXPIRED', 'Should be EXPIRED');

console.log('\n✅ All CLI verification tests passed!');
