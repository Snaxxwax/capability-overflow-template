// Worker Queue Configuration
// Source: 02_ARCHITECTURE.md (Redis + BullMQ)

import { Queue, Worker, Job } from 'bullmq';
import { Redis } from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUEUE_NAME = 'gauntlet';

const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

export const gauntletQueue = new Queue(QUEUE_NAME, { connection });

export interface GauntletJobData {
    capabilityId: string;
    code: string; // Code passed via job data (transient, not persisted)
    manifest: Record<string, unknown>;
}

export function createGauntletWorker(
    processor: (job: Job<GauntletJobData>) => Promise<void>
): Worker<GauntletJobData> {
    return new Worker<GauntletJobData>(QUEUE_NAME, processor, { connection });
}
