# Changelog

All notable changes to `dsh-plugin-doctor` are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The report schema has its own version (`schemaVersion`); it changes only when the
shape of the JSON report breaks.

## [0.1.0] — 2026-12-14

First release. Extracted from the checks the author ran by hand on the plugins
installed in a real DSH profile (`0.2.0-rc.2`).

### Added

- CLI `dsh-plugin-doctor [directory]` with pretty, JSON and GitHub Actions output.
- 43 rules across nine families: `manifest` (9), `dsh` (11), `exports` (5),
  `peers` (4), `engines` (3), `compat` (2), `icon` (3), `package` (1), `files` (5).
- `npm pack` simulation: reconstructs the published file list from `files`,
  always-included npm files and globs, and reports runtime artifacts that the
  working tree has but the tarball will not.
- Host version detection through `--host-version`, `DSH_HOST_VERSION` and
  `$DSH_HOME/dsh-runtimes/*/runtime.json`.
- Prerelease-aware semver range evaluation (`^`, `~`, `>=`, `<`, `||`, hyphen
  ranges, partial versions) with node-semver's prerelease gating, plus the
  "host past the declared release line" direction used for warnings.
- Block-YAML reader for cordis patch files that reports unsupported constructs
  (anchors, aliases, merge keys, block scalars, tab indentation) with line
  numbers instead of guessing.
- `--fix` for two provably safe rewrites: add `"./package.json"` to `exports`,
  add a missing runtime artifact to `files`.
- `dshPluginDoctor` config block in `package.json` (`ignore`, `severity`).
- Machine-readable report with `schemaVersion: 1` and
  `schema/report.schema.json`; the manifest contract is documented in
  `schema/dsh-manifest.schema.json`.
- Library API (`doctor()`, `runRules()`, `createContext()`, `applyFixes()` and
  the helpers), typed in `src/index.d.ts`.
- Reference plugin in `test/fixtures/good-plugin` (host half, client half,
  bundle patch, icon, compatibility table) used by the tests and by
  `npm run check`.
- `RULES.md` generated from the rule registry, with a test that fails when it is
  stale.
- Composite GitHub Action (`action.yml`) and a CI workflow that runs the tests on
  Node 22 and 24 and dogfoods the doctor on the reference plugin.
- Zero runtime dependencies. 65 tests using the built-in `node:test` runner.

### Notes

- `npm test` goes through `scripts/run-tests.mjs`, which passes the isolation
  flag for the running Node line (`--test-isolation=none` on Node 24+,
  `--experimental-test-isolation=none` on Node 22) and an explicit file list, so
  the suite runs in one process on every supported version. CI covers Node 22
  and 24.
- `package.json` is read with a leading UTF-8 BOM stripped, and the BOM is
  reported as `manifest/bom` (info). A manifest written by a Windows shell still
  produces a report instead of a fatal.
- `scripts.prepare` is reported as a warning rather than an error: npm does not
  run it for registry consumers, but it does run for git and local-file installs.
  `preinstall`, `install` and `postinstall` remain errors because they run on a
  registry install and are blocked as unapproved scripts.
- The doctor does not replace the market's install-time check and does not boot a
  plugin. See "What this tool does not do" in the README.

[0.1.0]: https://github.com/X3304/dsh-plugin-doctor/releases/tag/v0.1.0
