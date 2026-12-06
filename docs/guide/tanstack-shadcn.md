# TanStack Table and shadcn/ui

The <a :href="withBase('/examples/tanstack-shadcn/')" target="_self">order editor example</a> integrates React 18, TanStack Table v9 and shadcn/ui with the native OmniDataEditor dialog. In a local checkout, run `pnpm build` and `pnpm dev`, then open `/tanstack-shadcn/`.

<script setup>
import { withBase } from 'vitepress'
</script>

## Edit records across pages

1. Select **North warehouse**, go to the next page and select **Central office**. The toolbar counts both orders. **Select this page** applies to the current page.
2. Sort by **Reference** or filter by `North`. Choose **Refuse one change** in **Next save**, then **Edit selected**. Enter a whole number for **Quantity** and save.
3. The dialog identifies the order that still needs attention. Save again to retry it. Clear the filter to see both revised orders. Each revision advances once.
4. Use **Edit** in a row to open that order directly. **Add order** returns a new order ID. **Remove selected** is available for a single selection. **Reload orders** fetches the in-memory service's current records. Reloading the entire page starts a fresh dataset.

## Connect application state

The application owns the confirmed orders and selection. TanStack owns the sort, filter and pagination state. shadcn/ui supplies the table and its controls. The editor owns the draft and calls the application's persistence ports. A successful save gives the host the complete record returned by the service, including its revision and any assigned ID.

The example uses `useSyncExternalStore` to read a stable snapshot of confirmed orders. Pass its data and selection to `useTable` and supply a stable `getRowId`. Encoding the type as well as the business ID keeps a numeric key distinct from its string representation. Open a row with `editor.edit(row.original)`. For bulk edits, resolve every selected ID against the loaded orders so records on other pages and outside the current filter are included.

`OrderTable.connect()` implements the public `HostConnection<Order>` contract in the example. Its reflection methods create a new snapshot for each confirmed write or group of updates. They migrate selection when a key changes and remove deleted keys. Reload compares server revisions and sends external change notifications to the active editor. Rendering and selection updates do not call persistence.

Create the editor and attach its connection in a React effect. Dispose that editor in the effect cleanup. The example runs under `StrictMode` and ignores callbacks from a disposed connection. The dialog restores focus to its opener. If a saved edit removes that row from the current view, focus returns to **Add order**.

## Source and dependencies

The example source in `examples/tanstack-shadcn/` includes the state connection, order table and client stylesheet. The shared service in `examples/shared/orders.ts` implements the same validation, revision checks and simulated outcomes used by the Bootstrap Table examples. Applications can substitute their own persistence ports.

The example uses the upstream Table, Button and Checkbox components from [shadcn/ui](https://github.com/shadcn-ui/ui/tree/0e5b2e621a9ee4cf6a604bbe6c5c0d5b70561eb4/apps/v4/registry/new-york-v4/ui). Their MIT license is included in `examples/tanstack-shadcn/ui/LICENSE.md` and linked from the built example. Tailwind scans the React example and builds its stylesheet locally. React, TanStack, Radix and Tailwind are example dependencies. For the table APIs, see the [TanStack Table v9 migration guide](https://tanstack.com/table/latest/docs/framework/react/guide/migrating).
