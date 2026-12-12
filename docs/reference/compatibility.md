# Compatibility

## Browsers and runtime environments

The intended browser policy is current stable plus the previous two major releases in the Chromium, Firefox and Safari families. Native presentations require a browser with DOM, dialog, focus and cancellation APIs. Applications should verify their browser and assistive technology combinations, especially when using custom renderers or virtualized hosts.

Public packages use ESM exports. JavaScript entry points can be imported in server environments; constructing native controls requires a browser. Import theme CSS explicitly in client entry points. Core has no runtime dependencies and does not require browser libraries.

The repository uses Node 24 and the pnpm version recorded in package.json for development. Source deep imports, CommonJS entry points and global script bundles are outside the public interface.

The HTTP adapter uses Fetch, `Headers`, `AbortSignal.any` and `AbortSignal.timeout`. Persistent recovery uses `structuredClone`. The optional browser store needs IndexedDB read/write access. Importing these packages performs no network or storage operations. Existing synchronous factories continue to operate without the new adapters. See [persistent recovery](../guide/durable-recovery.md) for configuration and storage limits.

## Entity and host requirements

Supply a stable identity when connecting existing entities to hosts. Mutable class models need explicit immutable accessors. Do not mutate supplied baselines or nested field values. Hosts that mutate data in place should keep independent immutable editing entities.

Inline editing requires field anchor and focus capabilities. With reveal enabled, hosts can activate an offscreen row through the optional anchor activation method. The included adapters handle local pages and Tabulator virtual rows. Search filters and unloaded remote data remain responsibilities of the host application.

Applications provide server authorization, concurrency preconditions, idempotency and authoritative reconciliation. Abort signals isolate stale work; they do not imply that a dispatched mutation was rolled back. See [persistence](../guide/persistence.md) and [conflicts](../guide/conflicts.md).

## Table integrations

The Bootstrap Table adapter declares peers of `bootstrap-table ^1.28.0` and `jquery ^3.7.1 || ^4.0.0`. Bootstrap Table 1.28.0 with jQuery 3.7.1, 4.0.0 and 4.1.0 has been exercised in Chromium, Firefox and WebKit. The repository examples use Bootstrap 5.3.9 and jQuery 4.1.0. The adapter supports flat, locally loaded records and client-side pagination. Inline editing requires a visible, application-supplied field anchor. See the [Bootstrap Table guide](../guide/bootstrap-table.md).

The [React order table example](../guide/tanstack-shadcn.md) uses React and React DOM 18.3.1, TanStack Table 9.3.1 and shadcn/ui components with Tailwind CSS 4. React integrations can implement the public host contract in their own application. These example dependencies are independent of the editor packages.

## Package versions

All public packages use synchronized versions. During 0.x, public interfaces may change between minor releases. Use compatible versions of the editor, presentations, hosts, renderers and theme.

Documented public exports are the supported integration boundary. Source deep imports have no compatibility guarantee.
