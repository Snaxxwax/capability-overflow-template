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
        // ONLY persist: content_hash, manifest, status (NO code)
        const [inserted] = await query<{ id: string }>(
            `INSERT INTO capabilities (content_hash, manifest, status)
       VALUES ($1, $2, 'PENDING')
       RETURNING id`,
            [contentHash, JSON.stringify(manifest)]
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
                removeOnFail: { count: 100 },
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
    app.post<{ Body: Receipt }>(
        '/verify-receipt',
        async (request: FastifyRequest<{ Body: Receipt }>, reply: FastifyReply) => {
            const {
                capability_id,
                environment_hash,
                test_suite_hash,
                metrics,
                valid_until,
                signature,
            } = request.body;

            const isValid = verifyReceipt(
                capability_id,
                environment_hash,
                test_suite_hash,
                metrics,
                valid_until ? new Date(valid_until) : null,
                signature
            );

            return reply.send({ valid: isValid });
        }
    );
}
