import { Pool } from 'pg';
declare const pool: Pool;
export declare function query<T>(text: string, params?: unknown[]): Promise<T[]>;
export declare function queryOne<T>(text: string, params?: unknown[]): Promise<T | null>;
export { pool };
