// Worker Queue Configuration
// Source: 02_ARCHITECTURE.md (Redis + BullMQ)
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUEUE_NAME = 'gauntlet';
const connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
export const gauntletQueue = new Queue(QUEUE_NAME, { connection });
export function createGauntletWorker(processor) {
    return new Worker(QUEUE_NAME, processor, { connection });
}
