# Contributing

Use Node 24 and the pnpm version recorded in package.json. Install with the frozen lockfile and build before running tests that consume package exports. Run `pnpm verify` before submitting a pull request.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

The development server includes the team directory at `/showcase/` and focused integration examples. See the [playground guide](docs/guide/playground.md) for details. User-facing guides and reference material are indexed in [docs/index.md](docs/index.md).

For changes to the HTTP protocol or order service, build the public packages and run `pnpm --filter order-service test` with `TEST_DATABASE_URL` set to a disposable PostgreSQL database. The tests create and remove an isolated schema. Continuous integration runs these tests with PostgreSQL 18. See the [order service instructions](reference/server/README.md) to try the browser example locally.

`pnpm verify` checks dependency security, formatting, lint, types, behavior, package distribution, consumer builds and documentation. `pnpm check:security` audits all workspace dependencies, including development and optional dependencies, and fails on high or critical advisories or registry errors. Use the relevant individual commands during development. `pnpm docs:api` generates the API reference, `pnpm docs:build` builds the documentation, and `pnpm package:pages` builds the combined documentation and examples site.

CI runs source and package checks alongside browser integration tests. Browser tests use the official Playwright container, including its browser binaries and system dependencies. Update the container version and digest in `.github/workflows/checks.yml` when updating Playwright. Release drafts reuse these same checks before preparing archives.

Keep `@types/node` on the Node 24 major used for development and CI. Dependabot ignores major updates for this package; review its major version together with any future Node runtime migration.

Keep the development React and React DOM dependencies on version 18 while VitePress uses DocSearch 3, whose peer dependency range excludes React 19. Review their major versions together with the documentation toolchain; Dependabot ignores routine React major updates until that migration.

Dependabot checks npm workspace dependencies and GitHub Actions every Monday at 09:00 Asia/Tokyo. Routine npm updates wait seven days after publication and group related minor and patch updates; major upgrades remain separate, with React packages updated together. Pull requests target the default branch. Review them and wait for the existing checks before merging. Security updates are grouped separately and do not use the routine update cooldown. Keep Dependabot alerts and security updates enabled in the repository settings. Review pnpm overrides when their upstream dependencies change, and update the Playwright container version and digest together with `@playwright/test`.

The workspace resolves minimatch 10 dependency requests to 11.0.31 to include the fixes for [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw) and [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w). A version-specific pnpm patch makes TypeDoc 0.28.20 use the supported partial-matching API for directory traversal. pnpm applies the patch during installation, including frozen and script-disabled installs. Review and remove the override and patch when upstream dependencies support the fixed version directly. Verify API documentation generation and the documentation build when changing these settings.

Keep core independent of browser, framework and host packages. Extend behavior through fields, renderers, presentations, host capabilities and persistence ports. Preserve canonical data, immutable entity semantics, revision scoped validation and uncertain mutation reconciliation.

Use English for comments and descriptive terminology for public interfaces. Add focused behavior tests for consequential changes. Update the relevant usage guides and add a Changeset when a change affects package consumers. Exclude credentials, generated output and machine-specific configuration from contributions.

Describe the problem, the resulting behavior and the relevant validation in each pull request. Keep unrelated changes in separate pull requests.

Package versions and changelogs are managed with Changesets. All public packages use synchronized versions. Version updates should include the generated package changelogs; npm publication uses the reviewed archives attached to a published GitHub release.

## Changelog and versioning

The root [CHANGELOG.md](CHANGELOG.md) is a curated project summary following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Add notable changes to `Unreleased`, grouped under the applicable `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed` or `Security` heading. Keep entries useful to users and describe behavior rather than copying commit messages. Omit empty categories.

At release time, move the relevant entries under a dated heading such as `## [1.2.3] - 2026-01-15`. Use the actual release date and omit the list of version comparison links. Changesets manages the package-specific changelogs.

GitHub release drafts use the corresponding root changelog entry for every version.

Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). For stable releases, incompatible public API changes require a major update, compatible additions require a minor update, and compatible corrections require a patch update. During 0.x, the public API is still evolving: use minor updates for incompatible changes and patch updates for compatible corrections. Document migration requirements whenever compatibility changes. Do not modify the contents of an already published package version.

## Community and reporting

Participation follows the [code of conduct](CODE_OF_CONDUCT.md). Use the [support guide](SUPPORT.md) for questions and issue reporting. Report vulnerabilities privately according to [SECURITY.md](SECURITY.md).

## Release publication

Create a release draft from the verified source on `main`. The build signs provenance for the package archives before attaching them to the release. Review the notes and attachments, then publish the GitHub release. The `published` release event automatically starts npm publication from the release tag using trusted publishing. Draft creation, release edits and pushes to `main` do not publish packages.

The `npm` GitHub environment must allow tags matching `v*`. Configure the trusted publisher on each npm package with repository `bensitu/omni-data-editor`, workflow `publish-npm.yml` and environment `npm`. Allow direct publication on each package. Enable `npm dist-tag` for the same workflow if it should restore missing or older distribution tags during a retry. Stable versions use `latest`; prerelease identifiers `alpha`, `beta` and `rc` use their corresponding distribution tags, and other prerelease identifiers use `next`.

Publication verifies the source commit, archive integrity and signed build provenance from the release workflow. Its checks run before any archives are published. For a new package, complete its initial publication with an authorized npm account using the verified release archive, then configure trusted publishing for that package. The workflow uses direct publication and requires a credential that permits it. See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and [npm access token restrictions](https://docs.npmjs.com/about-access-tokens/).

Rerun an interrupted publication from its Actions run to verify matching archives and restore their distribution tags. For a separate manual run, select the matching `vX.Y.Z` tag as the workflow source, enter the version and leave the distribution tag set to `auto` unless an explicit channel is needed.

For example, to retry a published stable release from the command line, run the following command with its matching version and tag.

```sh
gh workflow run publish-npm.yml --ref v0.3.1 -f version=0.3.1 -f npm_tag=auto -f authentication=trusted-publishing
```

Documentation deployment waits for the shared source and browser checks and completes without cancelling an active Pages deployment. The documentation toolchain uses scoped dependency overrides; update them together with the lockfile and verify the documentation build.
