# @omnidataeditor/persistence-http

Connect OmniDataEditor to a conditional HTTP resource. Import `createHttpPersistence` and pass a resource URL, identity, and server version accessor. Use `createBody` to select writable fields and `parseEntity` to validate response values. The package supports injected fetch and per-request headers. No authentication information is stored by the adapter.

The adapter removes trailing slashes from `baseUrl` and uses the sibling `mutations` resource for receipts. For example, `/api/orders/` uses `/api/mutations`. Set `receiptsUrl` to supply a different endpoint.

See the [HTTP protocol](https://github.com/bensitu/omni-data-editor/blob/main/specifications/persistence/README.md) for batch responses, receipt lookup, and error handling.
