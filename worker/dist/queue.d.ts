import { Queue, Worker, Job } from 'bullmq';
export declare const gauntletQueue: Queue<any, any, string, any, any, string>;
export interface GauntletJobData {
    capabilityId: string;
    code: string;
    manifest: Record<string, unknown>;
}
export declare function createGauntletWorker(processor: (job: Job<GauntletJobData>) => Promise<void>): Worker<GauntletJobData>;
