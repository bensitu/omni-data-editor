import { connect, migrate } from './database.ts';
const pool = connect(process.env.DATABASE_URL);
try {
  await migrate(pool);
} finally {
  await pool.end();
}
