# Order persistence

The [OpenAPI description](./openapi.yaml) specifies the JSON representations. Run the [reference service](../../reference/server/README.md) or implement the same protocol in another language. Keep credentials, access checks and business validation on the server. In this example keys are strings, quantities are positive integers, and each order has a monotonically increasing revision including its deletion. Responses use `Cache-Control: no-store`.

## Write identity

Send a UUID `Idempotency-Key` for the logical change and a UUID `X-Operation-Id` for each execution. Scope them by authenticated tenant, actor and resource. In a transaction serialize on the mutation identity. Bind the normalized action, target, preconditions, mode and values using a collision-resistant fingerprint. Reuse with a different fingerprint returns 409. Read a matching successful receipt before evaluating new preconditions. Change and receipt commit together. Preserve the normalized order and generated key for an identical replay.

`POST /api/orders` accepts reference, quantity and status. `PATCH /api/orders/{id}` takes a `changes` object. `DELETE` returns the removal version. For updates and deletions send the last strong ETag as `If-Match`, for example `"7"`. Perform a single conditional database write. A missing condition returns 428, a mismatch 412 with a conflict and, when available, the current order. See [HTTP conditional requests](https://www.rfc-editor.org/rfc/rfc9110#section-13.1.1).

A validation refusal returns 422 with field issues. A forbidden action returns 403. Authentication, invalid input, timeouts, unexpected status or response shape and server errors require verification if dispatch may have occurred. Correct credentials or input before continuing. Never assume a disconnected client caused a rollback.

## Multiple records

`POST /api/orders/batch` takes at most 100 unique IDs per call. For example:

```json
{
  "atomicity": "non-atomic",
  "items": [
    { "id": "O-101", "revision": 2, "changes": { "quantity": 10 } },
    { "id": "O-102", "revision": 7, "changes": { "status": "approved" } }
  ]
}
```

Return the same atomicity and one `{ key, outcome }` for each requested ID. Atomic mode binds the entire sorted set and uses one transaction. On failure return the rejection and `batch-rolled-back` issues for the other records. Independent updates bind each target separately. Retrying an unchanged subset uses the original logical ID and a fresh execution ID. A new edit uses a new logical ID. A malformed batch leaves the dispatched targets uncertain.

## Receipts and current state

Use `GET /api/mutations/{id}` with the logical ID. Omit `key` for a create, set it to the original order ID for a single or independent change, or use `key=*` for an atomic batch. The key scope must match the original request. A receipt contains the historical outcome and the current record, authoritative deletion or unknown state for each target. Refresh the view from the current data even when the write produced a different version.

Missing evidence returns `unknown`. A bound identifier without a successful receipt for the target returns `pending`. Both require further verification. To abandon remaining writes explicitly, an authorized client can `POST /api/mutations/{id}/close` with the same selector. This closes **all remaining targets** under the ID under the same database lock, including requests still in transit. Existing receipts remain readable. Only then can the server confirm `not-committed` for an outstanding target. A new submission after closure requires a fresh logical ID. Polling and page initialization never close a mutation automatically.

If the supplied selector does not belong to an existing mutation, lookup and closure return `unknown` and leave that mutation unchanged. Use the same selector that identifies the original write.

The transaction uses [one PostgreSQL client](https://node-postgres.com/features/transactions) throughout. Deployments with finite receipt retention must reject expired identifiers even after removing the payload. Absence of a database row, an inaccessible order and expiration are insufficient evidence of a failed write.
