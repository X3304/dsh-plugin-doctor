# Security policy

## Supported versions

The latest published minor of `dsh-plugin-doctor` receives fixes.

| Version | Supported |
| --- | --- |
| 0.1.x | yes |

## Reporting a vulnerability

Please report privately through GitHub's [security advisory form](https://github.com/X3304/dsh-plugin-doctor/security/advisories/new) rather than a public issue.

Include the version, the Node version, what an attacker controls, and a minimal
input that reproduces the problem. A package directory plus the exact command line
is usually enough.

Expect an initial reply within a few days. If the report is confirmed, the fix and
advisory are coordinated before any public detail is published.

## What the tool does with your files

The tool is a **read-only analyser** except for `--fix`:

- It reads `package.json`, walks the package directory, and reads the files the
  manifest points at (patch YAML, icon, entry points).
- It does **not** execute the plugin, install dependencies, or run `npm`.
  `--fix` rewrites `package.json` only, and only the two rewrites described in
  [CONTRIBUTING.md](CONTRIBUTING.md); every other path is read-only.
- `scripts.prepare` and other lifecycle scripts are reported, never run.
- It makes no network requests. Host detection reads local environment variables
  and the DSH runtime marker on disk.
- Symlinks are walked with a cycle guard, and an `icon` or `dsh.bundle.patch`
  path that escapes the package directory is reported, not followed.

## Threat model

In scope:

- Input that crashes the tool instead of producing a report (a malformed
  manifest, patch file, or export map should produce an `internal error` finding
  or a `fatal`, never an unhandled exception).
- Input that makes the tool follow or read paths outside the target directory
  (`../` escapes, symlinks, absolute paths in the manifest).
- Input that makes the tool write outside `package.json` under `--fix`.
- Denial of service on a normal-sized package: pathological nesting, enormous
  files, or a directory that makes the walk non-terminating.

Out of scope:

- A malicious **plugin** doing harm when the *harness* loads it. That is the
  harness's sandbox, not this tool; the doctor only inspects the package.
- A malicious registry, catalog or CI environment.
- Findings being incomplete. The tool reports what it can verify and marks the
  rest as unknown; a missed finding is a correctness bug, not a vulnerability.
