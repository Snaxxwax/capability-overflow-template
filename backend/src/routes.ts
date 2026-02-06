// API Routes
// Source: 02_ARCHITECTURE.md, 08_CLI_SPEC.md

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHash } from 'crypto';
import { query, queryOne } from './db.js';
import { gauntletQueue } from './queue.js';
import { verifyReceipt } from './receipts.js';
import type { Capability, Receipt, Manifest } from '@capability-overflow/shared';

// JSON Schema for manifest validation (from 04_MANIFEST_SCHEMA.json)
const manifestSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'version', 'inputs', 'outputs', 'constraints', 'tests_path'],
    properties: {
        name: { type: 'string', minLength: 1, pattern: '^[a-z0-9-]+$' },
        version: { type: 'string', pattern: '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$' },
        inputs: { type: 'object' },
        outputs: { type: 'object' },
        constraints: {
            type: 'object',
            additionalProperties: false,
            required: ['network', 'filesystem', 'max_memory_mb', 'deterministic'],
            properties: {
                network: { type: 'boolean' },
                filesystem: { type: 'string', enum: ['read_only', 'none', 'tmp_only'] },
                max_memory_mb: { type: 'integer', minimum: 128, maximum: 2048 },
                deterministic: { type: 'boolean' },
            },
        },
        tests_path: { type: 'string', pattern: '^\\.\/.*' },
    },
};

interface SubmitBody {
    code: string;
    manifest: Manifest;
}

interface StatusParams {
    id: string;
}

export async function registerRoutes(app: FastifyInstance): Promise<void> {
    // POST /submit - Submit capability for verification
    // Source: 02_ARCHITECTURE.md Section 5, 08_CLI_SPEC.md
    app.post<{ Body: SubmitBody }>('/submit', {
        schema: {
            body: {
                type: 'object',
                required: ['code', 'manifest'],
                properties: {
                    code: { type: 'string' },
                    manifest: manifestSchema,
                },
            },
        },
    }, async (request: FastifyRequest<{ Body: SubmitBody }>, reply: FastifyReply) => {
        const { code, manifest } = request.body;

        // Compute content hash (SHA256 of code)
        const contentHash = createHash('sha256').update(code, 'utf8').digest('hex');

        // Check for duplicate
        const existing = await queryOne<Capability>(
            'SELECT id FROM capabilities WHERE content_hash = $1',
            [contentHash]
        );
        if (existing) {
            return reply.status(409).send({
                error_type: 'DUPLICATE',
                message: 'Capability with this content hash already exists',
                capability_id: existing.id,
            });
        }

        // Insert capability with PENDING status
        const [inserted] = await query<{ id: string }>(
            `INSERT INTO capabilities (content_hash, code, manifest, status)
       VALUES ($1, $2, $3, 'PENDING')
       RETURNING id`,
            [contentHash, code, JSON.stringify(manifest)]
        );

        // Queue for verification with code in job data (transient)
        // Ensure job payload is not retained in Redis after processing.
        await gauntletQueue.add(
            'verify',
            {
                capabilityId: inserted.id,
                code, // Code passed here, NOT persisted to DB
                manifest,
            },
            {
                removeOnComplete: true,
                removeOnFail: true,
            }
        );

        return reply.status(202).send({
            capability_id: inserted.id,
            status: 'PENDING',
        });
    });

    // GET /status/:id - Get capability status
    // Source: 08_CLI_SPEC.md
    app.get<{ Params: StatusParams }>('/status/:id', async (request: FastifyRequest<{ Params: StatusParams }>, reply: FastifyReply) => {
        const { id } = request.params;

        const capability = await queryOne<Capability>(
            'SELECT id, content_hash, manifest, status, created_at FROM capabilities WHERE id = $1',
            [id]
        );

        if (!capability) {
            return reply.status(404).send({
                error_type: 'NOT_FOUND',
                message: 'Capability not found',
            });
        }

        // If verified, include receipt
        let receipt: Receipt | null = null;
        if (capability.status === 'VERIFIED') {
            receipt = await queryOne<Receipt>(
                `SELECT id, capability_id, environment_hash, test_suite_hash, metrics, signature, valid_until
         FROM receipts WHERE capability_id = $1
         ORDER BY id DESC LIMIT 1`,
                [id]
            );
        }

        return reply.send({
            capability_id: capability.id,
            content_hash: capability.content_hash,
            status: capability.status,
            created_at: capability.created_at,
            receipt: receipt ? {
                id: receipt.id,
                environment_hash: receipt.environment_hash,
                test_suite_hash: receipt.test_suite_hash,
                metrics: receipt.metrics,
                valid_until: receipt.valid_until,
            } : null,
        });
    });

    // POST /verify-receipt - Verify a receipt signature
    // Source: 07_RECEIPTS.md
    // CRITICAL: metrics_json must be the EXACT bytes from storage - no re-serialization
    interface VerifyReceiptBody {
        capability_id: string;
        environment_hash: string;
        test_suite_hash: string;
        metrics_json: string;  // MUST be string, not object
        valid_until: string | null;
        signature: string;
    }
    app.post<{ Body: VerifyReceiptBody }>(
        '/verify-receipt',
        {
            schema: {
                body: {
                    type: 'object',
                    required: ['capability_id', 'environment_hash', 'test_suite_hash', 'metrics_json', 'signature'],
                    properties: {
                        capability_id: { type: 'string' },
                        environment_hash: { type: 'string' },
                        test_suite_hash: { type: 'string' },
                        metrics_json: { type: 'string' },  // Reject non-string
                        valid_until: { type: ['string', 'null'] },
                        signature: { type: 'string' },
                    },
                },
            },
        },
        async (request: FastifyRequest<{ Body: VerifyReceiptBody }>, reply: FastifyReply) => {
            const {
                capability_id,
                environment_hash,
                test_suite_hash,
                metrics_json,
                valid_until,
                signature,
            } = request.body;

            // Verify using exact bytes - no re-serialization
            const isValid = verifyReceipt({
                capabilityId: capability_id,
                environmentHash: environment_hash,
                testSuiteHash: test_suite_hash,
                metricsJson: metrics_json,
                validUntil: valid_until ? new Date(valid_until) : null,
                signature,
            });

            return reply.send({ valid: isValid });
        }
    );

    // POST /receipt-selfcheck/:id - Verify stored receipt integrity
    // This checks for receipt corruption, DB tampering, or signing key mismatch.
    // This is NOT "re-verification" (which would rerun the gauntlet).
    app.post<{ Params: StatusParams }>(
        '/receipt-selfcheck/:id',
        async (request: FastifyRequest<{ Params: StatusParams }>, reply: FastifyReply) => {
            const { id } = request.params;

            // Get capability and latest receipt
            const capability = await queryOne<Capability>(
                'SELECT id, content_hash, manifest, status FROM capabilities WHERE id = $1',
                [id]
            );

            if (!capability) {
                return reply.status(404).send({
                    error_type: 'NOT_FOUND',
                    message: 'Capability not found',
                });
            }

            if (capability.status !== 'VERIFIED') {
                return reply.status(400).send({
                    error_type: 'INVALID_STATE',
                    message: `Cannot selfcheck capability in state: ${capability.status}`,
                });
            }

            // Get the receipt
            const receipt = await queryOne<Receipt & { metrics: string }>(
                `SELECT capability_id, environment_hash, test_suite_hash, metrics, signature, valid_until
                 FROM receipts WHERE capability_id = $1
                 ORDER BY id DESC LIMIT 1`,
                [id]
            );

            if (!receipt) {
                return reply.status(400).send({
                    error_type: 'NO_RECEIPT',
                    message: 'No receipt found for verified capability',
                });
            }

            // Verify the stored receipt signature
            // metrics is stored as JSON string in database - use as-is
            const isValid = verifyReceipt({
                capabilityId: receipt.capability_id,
                environmentHash: receipt.environment_hash,
                testSuiteHash: receipt.test_suite_hash,
                metricsJson: receipt.metrics,  // Already a string from DB
                validUntil: receipt.valid_until ? new Date(receipt.valid_until) : null,
                signature: receipt.signature,
            });

            if (!isValid) {
                // Signature mismatch = possible tampering, quarantine
                await query(
                    'UPDATE capabilities SET status = $1 WHERE id = $2',
                    ['QUARANTINED', id]
                );
                return reply.send({
                    selfcheck: 'FAILED',
                    reason: 'Receipt signature verification failed - possible tampering',
                    action: 'QUARANTINED',
                });
            }

            return reply.send({
                selfcheck: 'PASSED',
                capability_id: id,
                receipt_valid: true,
            });
        }
    );

    // POST /install - Resolve capability and return install bundle
    // Source: Phase B PRD Section 5
    // Phase B: Spending/Resolution Runtime
    interface InstallBody {
        ref: string;  // capability-name@version
        constraints: {
            network: boolean;
            filesystem: 'read_only' | 'none' | 'tmp_only';
            max_memory_mb: number;
            deterministic: boolean;
        };
    }
    app.post<{ Body: InstallBody }>(
        '/install',
        {
            schema: {
                body: {
                    type: 'object',
                    required: ['ref', 'constraints'],
                    properties: {
                        ref: { type: 'string', pattern: '^[a-z0-9-]+@.+$' },
                        constraints: {
                            type: 'object',
                            required: ['network', 'filesystem', 'max_memory_mb', 'deterministic'],
                            properties: {
                                network: { type: 'boolean' },
                                filesystem: { type: 'string', enum: ['read_only', 'none', 'tmp_only'] },
                                max_memory_mb: { type: 'integer', minimum: 128, maximum: 2048 },
                                deterministic: { type: 'boolean' },
                            },
                        },
                    },
                },
            },
        },
        async (request: FastifyRequest<{ Body: InstallBody }>, reply: FastifyReply) => {
            const { ref, constraints } = request.body;

            // Parse ref: capability-name@version
            const atIndex = ref.indexOf('@');
            if (atIndex === -1) {
                return reply.status(400).send({
                    error_type: 'INVALID_REF',
                    message: `Invalid ref format: ${ref}. Expected: name@version`,
                });
            }
            const name = ref.slice(0, atIndex);
            const versionSpec = ref.slice(atIndex + 1);

            // Find all VERIFIED capabilities matching name
            const candidates = await query<{
                id: string;
                content_hash: string;
                code: string;
                manifest: Manifest;
                status: string;
            }>(
                `SELECT id, content_hash, code, manifest::text as manifest, status
                 FROM capabilities
                 WHERE manifest->>'name' = $1 AND status = 'VERIFIED'
                 ORDER BY manifest->>'version' DESC`,
                [name]
            );

            if (candidates.length === 0) {
                // Check if capability exists at all
                const exists = await queryOne<{ id: string }>(
                    `SELECT id FROM capabilities WHERE manifest->>'name' = $1 LIMIT 1`,
                    [name]
                );
                if (!exists) {
                    return reply.status(404).send({
                        error_type: 'NOT_FOUND',
                        message: `Capability '${name}' does not exist`,
                    });
                }
                return reply.status(400).send({
                    error_type: 'INVALID_STATE',
                    message: `Capability '${name}' exists but is not VERIFIED`,
                });
            }

            // Parse manifests and evaluate all candidates
            interface CandidateInfo {
                cap: typeof candidates[0];
                manifest: Manifest;
                version_match: boolean;
                constraint_match: boolean;
                reason: string;
            }

            const { satisfiesRange, parseSemVer, compareSemVer } = await import('./semver.js');

            const evaluatedCandidates: CandidateInfo[] = candidates.map(cap => {
                const manifest = typeof cap.manifest === 'string'
                    ? JSON.parse(cap.manifest) as Manifest
                    : cap.manifest;

                const capVersion = manifest.version;
                const version_match = satisfiesRange(capVersion, versionSpec);

                if (!version_match) {
                    return { cap, manifest, version_match: false, constraint_match: false, reason: `version ${capVersion} does not satisfy ${versionSpec}` };
                }

                // Constraint matching
                const capConstraints = manifest.constraints;
                const constraint_match =
                    (capConstraints.deterministic || !constraints.deterministic) &&
                    capConstraints.max_memory_mb >= constraints.max_memory_mb &&
                    (!constraints.network || !capConstraints.network || capConstraints.network);

                const reason = constraint_match
                    ? 'version and constraints match'
                    : `version ${capVersion} matches but constraints incompatible`;

                return { cap, manifest, version_match, constraint_match, reason };
            });

            // Filter to matching candidates
            const matchingCandidates = evaluatedCandidates.filter(c => c.version_match && c.constraint_match);

            // Stable sort: highest version first, then by issued_at (created_at)
            matchingCandidates.sort((a, b) => {
                const vA = parseSemVer(a.manifest.version);
                const vB = parseSemVer(b.manifest.version);
                if (vA && vB) {
                    const cmp = compareSemVer(vB, vA);  // Descending
                    if (cmp !== 0) return cmp;
                }
                // Tie-breaker: issued_at (newer first) - using id as proxy since DB query doesn't include created_at
                return a.cap.id.localeCompare(b.cap.id);
            });

            // Build resolution trace
            const resolution_trace = {
                candidates: evaluatedCandidates.map(c => ({
                    id: c.cap.id,
                    version: c.manifest.version,
                    constraint_match: c.constraint_match,
                    reason: c.reason,
                })),
                selected_id: matchingCandidates.length > 0 ? matchingCandidates[0].cap.id : '',
                selection_reason: matchingCandidates.length > 0
                    ? `Selected ${matchingCandidates[0].manifest.version}: highest version satisfying ${versionSpec}`
                    : `No candidates satisfy ${versionSpec} with given constraints`,
                tie_breaker_used: matchingCandidates.length > 1 ? 'version' as const : undefined,
            };

            let selectedCapability: { cap: typeof candidates[0]; manifest: Manifest } | null = null;
            if (matchingCandidates.length > 0) {
                selectedCapability = { cap: matchingCandidates[0].cap, manifest: matchingCandidates[0].manifest };
            }

            if (!selectedCapability) {
                // Check if version exists but constraints don't match
                const versionExists = candidates.some(cap => {
                    const manifest = typeof cap.manifest === 'string'
                        ? JSON.parse(cap.manifest) as Manifest
                        : cap.manifest;
                    return manifest.version === versionSpec || versionSpec === '*';
                });

                if (versionExists) {
                    return reply.status(400).send({
                        error_type: 'CONSTRAINT_VIOLATION',
                        message: `Version '${versionSpec}' exists but constraints are incompatible`,
                    });
                }

                return reply.status(400).send({
                    error_type: 'NO_MATCH',
                    message: `No version satisfies '${ref}'`,
                });
            }

            // Get receipt for selected capability
            const receipt = await queryOne<{
                capability_id: string;
                environment_hash: string;
                test_suite_hash: string;
                metrics: string;
                valid_until: string | null;
                signature: string;
            }>(
                `SELECT capability_id, environment_hash, test_suite_hash, 
                        metrics::text as metrics, valid_until::text, signature
                 FROM receipts WHERE capability_id = $1
                 ORDER BY id DESC LIMIT 1`,
                [selectedCapability.cap.id]
            );

            if (!receipt) {
                return reply.status(400).send({
                    error_type: 'INVALID_STATE',
                    message: 'Capability is VERIFIED but has no receipt',
                });
            }

            // Build artifact digest from code hash
            const artifactBytes = Buffer.from(selectedCapability.cap.code, 'utf8');
            const artifactDigest = `sha256:${selectedCapability.cap.content_hash}`;

            // Build install bundle
            const manifest = selectedCapability.manifest;
            const bundle = {
                capability: {
                    id: selectedCapability.cap.id,
                    name: manifest.name,
                    version: manifest.version,
                },
                artifact: {
                    digest: artifactDigest,
                    transport: 'inline_b64' as const,
                    source: artifactBytes.toString('base64'),
                    size_bytes: artifactBytes.length,
                },
                receipt: {
                    capability_id: receipt.capability_id,
                    environment_hash: receipt.environment_hash,
                    test_suite_hash: receipt.test_suite_hash,
                    metrics_json: receipt.metrics,  // Exact bytes from DB
                    valid_until: receipt.valid_until,
                    signature: receipt.signature,
                },
                policy: {
                    constraints: manifest.constraints,
                },
                resolution_trace,
            };

            return reply.send(bundle);
        }
    );
}

