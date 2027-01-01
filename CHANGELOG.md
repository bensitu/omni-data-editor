# Changelog

Notable project changes are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.1] - 2027-01-01

### Changed

- Align navigation, headings and toolbars across the table and asynchronous selection examples while retaining each integration's own controls.
- Update the TanStack Table example dependencies, the reference service rate limiter, and the build and lint tools.

### Fixed

- Require a new deletion decision when reconciliation finds a newer revision. Reuse a deletion identifier only for retries of the same revision.
- Normalize trailing slashes on explicitly configured receipt endpoints.
- Load the DataTables and Select themes and expand Tabulator rows to fit the inline editor.
- Explain the required release tag on manual npm runs and support distribution tag repair with trusted publishing.

### Security

- Resolve HTTP resource and receipt URLs in linear time to prevent excessive processing of long configuration strings.
- Keep receipt requests on the configured server when the resource URL contains only an origin.
- Limit health check traffic to the reference order service and share database readiness checks across concurrent requests.
- Update the development toolchain to patched versions of ws, minimatch and its glob matcher.

## [0.3.0] - 2026-12-17

### Added

- Order concurrent changes with server revisions, including versioned removals. Receive events when revisions are stale, contradictory or incomparable.
- Restore pending writes with `createReadyEditor`, an account-scoped recovery store and authoritative mutation receipts. Use `@omnidataeditor/recovery-indexeddb` for browser storage.
- Connect conditional writes and atomic or independent batches with `@omnidataeditor/persistence-http`. The repository includes an OpenAPI contract, a PostgreSQL order service and a local browser example.

### Changed

- Reconciliation requests can include the client mutation identifier and batch mode. Existing `createEditor` integrations retain in-memory behavior. Version comparison and persistent recovery are opt-in.

### Fixed

- With version comparison enabled, late responses and asynchronous host operations preserve the newest known entity or deletion.

## [0.2.0] - 2026-12-07

### Added

- Add the Bootstrap Table host for client-side records, typed identity, selection, batch updates and optional inline field anchors. Include dialog and inline order editing examples.
- Add a React order editor using TanStack Table and shadcn/ui with cross-page selection, canonical updates and selective retries.
- Add a resettable persistence recovery example covering concurrent changes, unknown update and create results, partial batch recovery and selective retries, with Chromium, Firefox and WebKit regression scenarios.

### Fixed

- Keep Bootstrap Table cells bound to their original record during a redraw and notify selection subscribers when a checked record is removed.
- Include the shadcn/ui license in the built React example.
- Check for packages that need first-publication credentials before uploading any release archives.

### Security

- Check production and development dependencies for high and critical advisories during verification and CI.
- Update the development toolchain to patched versions of minimatch, cross-spawn and Terser.

## [0.1.1] - 2026-10-29

### Fixed

- Ignore late mutation responses after authoritative reconciliation and preserve successful reflection when cancellation follows response settlement.
- Keep host identity mappings current during batch replacements and deliver external removals after unchanged updates.
- Preserve Escape cancellation on read-only native selection controls.

- Verify signed release archive provenance from the exact publication source and recover existing npm distribution tags.
- Wait for shared checks before documentation deployment and preserve active deployments.
- Resolve documentation toolchain advisories with scoped dependency updates and expose complete core and DOM exports from the editor entry point.
- Apply confirmed host updates in batches, avoid redundant identity rebuilds, and preserve adapter mappings when input validation fails.
- Restore Tabulator rows after replacement errors, report selection capability accurately, and distinguish windowed data from authoritative removal.
- Preserve numeric input spelling, interpolate validation parameters, and keep conflict actions keyboard accessible.
- Retain native forms after unknown save results, handle external dialog closure, and recover presentation cleanup.
- Close asynchronous searches on blur and support semantic equality for structured selection values.
- Preserve mutation diagnostics and unknown-result draft snapshots, isolate create reconciliation, and validate authoritative entity identities.
- Keep subscription delivery ordered under reentrant commands and recover from application accessor failures.
- Refresh unchanged registered values without conflicts, bound validation concurrency, and retain unaffected targets after remote deletion.
- Preserve sparse arrays and numeric paths in immutable field writers and reject primitive traversal.
- Keep multiple-entity draft values consistent with canonical results and conflict decisions.
- Support empty semantic values in built-in fields and validate select configuration.
- Publish and reflect authoritative create results, preserve batch response diagnostics, and renew mutation identifiers after definitive conflict decisions.
- Reuse derived draft data within each revision and index batch results by entity identity.
- Clarify recoverable submission failures and terminal session behavior while retaining legacy state types for compatibility.
- Validate form configuration, preserve host contents on presentation failures, and apply cleared native control values.
- Share batch predicate values, localize form messages, and handle asynchronous submission failures.
- Bound asynchronous option label retention, improve keyboard interaction, and constrain option and dialog layouts.
- Preserve external host notifications during asynchronous reflection, refresh DataTables identity and column mappings, and activate local pages or virtual rows before inline editing.

## [0.1.0] - 2026-10-27

### Added

- Initial public release of the nine-package TypeScript editing library.
- Headless entity creation, editing, removal and multiple-entity sessions with immutable drafts.
- Revision-scoped validation, Standard Schema integration, structured persistence and uncertain-result reconciliation.
- Explicit conflict resolution, canonical entity reflection and per-entity batch outcomes.
- Native dialog and inline presentations, semantic field renderers and an optional default theme.
- DataTables and Tabulator adapters with stable identity, selection and field anchors.
- Cancellable asynchronous selection with keyboard interaction and accessible control relationships.
- Interactive team directory, focused examples, usage guides and generated API documentation.
- Public repository metadata, package changelogs and provenance publication settings for all nine packages.
