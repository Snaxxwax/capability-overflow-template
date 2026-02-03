// Worker Database Client
// Source: 02_ARCHITECTURE.md
import pkg from 'pg';
const { Pool } = pkg;
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
});
export async function query(text, params) {
    const result = await pool.query(text, params);
    return result.rows;
}
export async function queryOne(text, params) {
    const rows = await query(text, params);
    return rows[0] ?? null;
}
export { pool };
