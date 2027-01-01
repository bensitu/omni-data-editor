# @omnidataeditor/core

## 0.3.1

### Patch Changes

- Return a conflict when deletion reconciliation finds a newer revision. Keep deletion retry identifiers specific to the requested revision.

## 0.3.0

### Minor Changes

- Compare server revisions, prevent stale host updates and restore outstanding writes with a transactional recovery store and receipt service.

## 0.2.0

This package follows the synchronized OmniDataEditor 0.2.0 release.

## 0.1.1

### Patch Changes

- Ignore stale mutation responses after authoritative resolution and reflect successes settled immediately before cancellation.

- Validate calendar dates and local date-time components without implicit timezone conversion.

- Prefer optional host bulk reflection after committing all successful batch results.

- Isolate uncertain creates, validate reconciliation and mutation results, reflect late success, and confirm authoritative deletions.
- Order reentrant notifications, recover from application accessor failures, and cache stable snapshots between notifications.
- Rebase unchanged registered values, bound entity validation concurrency, skip hidden field validators, and preserve unaffected batch targets.
- Preserve numeric and sparse array paths and report unavailable cryptographic support explicitly.

- Keep batch drafts consistent with actual candidates and reuse derived draft data within each revision.
- Accept empty built-in field values, validate select configuration, and clarify terminal session behavior while retaining legacy state types for compatibility.
- Publish authoritative create results, retain batch response diagnostics, and renew mutation identifiers after definitive conflict decisions.

## 0.1.0

### Minor Changes

- Add immutable entity drafts, revision-scoped validation, structured persistence, conflict handling and explicit batch outcomes.
