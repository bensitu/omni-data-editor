import { createService } from './application.ts';
import { connect } from './database.ts';

const pool = connect(process.env.DATABASE_URL);
const app = createService(
  pool,
  JSON.parse(process.env.ORDER_ACCESS_TOKENS ?? '[]'),
  true,
);
app.addHook('onClose', async () => {
  await pool.end();
});
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    void app.close();
  });
await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
});
