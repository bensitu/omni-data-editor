# Order service

A private Node 24 and PostgreSQL reference application for conditional writes, independent and atomic batches, and mutation receipts. It uses synthetic orders. A database and service are unnecessary for the public editor packages or static examples.

## Local use

Set `ORDER_DB_PASSWORD` to a random hexadecimal password and `ORDER_ACCESS_TOKENS` to a JSON array of accounts. Each entry requires `tenant`, `actor`, a unique `token` (at least 32 non-whitespace characters) and boolean `write`. Generate secrets outside the repository. For example, in PowerShell:

```powershell
$env:ORDER_DB_PASSWORD = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$accessToken = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:ORDER_ACCESS_TOKENS = ConvertTo-Json -InputObject @(@{tenant='shop';actor='operator';token=$accessToken;write=$true}) -Compress
docker compose up --build
```

The API listens at `http://127.0.0.1:3000`. `GET /health` checks database connectivity. All other routes require `Authorization: Bearer <token>`. The container runs migrations before starting. `docker compose down` preserves the database volume. Use a separate project and fresh credentials for isolated data.

For an existing PostgreSQL database set `DATABASE_URL`, run `pnpm --filter order-service migrate`, then `pnpm --filter order-service start`. For integration tests set `TEST_DATABASE_URL` to a disposable database with schema creation privileges and run `pnpm --filter order-service test`. Each test run uses its own schema.

## Deployment

Use separate database roles for migration and application access in managed environments. Restrict the application role to reads and writes on these tables. Terminate TLS, limit requests by account and restrict origins at the ingress. Use short-lived authentication at that boundary and rotate service tokens via a secret manager. The example permissions allow reading every order in a tenant, writing only for accounts with write access, and reading receipts only for the originating actor. Adapt this model to your own row and field permissions. Never ship a service secret in a frontend bundle.

Set `HOST` and `PORT` to change the default loopback listener. SIGTERM and SIGINT drain HTTP connections and close the pool. Ten pooled connections, a 10 second statement timeout, a 128 KiB body limit and a maximum of 100 changes per batch bound work. Choose limits appropriate to your database and enforce an overall request deadline upstream. Request logs omit bodies, credentials and order identifiers. Monitor failed responses, latency, lock contention and pending client recoveries. Check the operation identifier against `order_attempts`, then inspect the corresponding receipt and current order under the same account scope.

Back up and restore orders, deleted versions, attempts and receipts together. Stop writes before a restore. Reconcile outstanding requests before admitting traffic. The example retains identities and receipts indefinitely. Plan storage and retention for your environment. Before pruning payloads, retain a durable rejection record for expired identifiers to prevent late replay. Ensure that the supported retry and recovery interval fits inside the retention period. Never retry a write simply because receipt information has expired.
