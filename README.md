# dsh-plugin-doctor

Offline conformance checks for **DeepSeek Harness** plugins.

It validates what the host and the plugin market actually look at — the `dsh`
manifest, the cordis bundle patch, host and peer contracts, the plugin icon, and
the exact file set `npm publish` will ship — and it does it **before** a user
installs the plugin.

```console
$ node src/cli.js
dsh-plugin-doctor 0.1.0
target my-plugin@0.4.1  /home/me/my-plugin
host   DSH 0.2.0-rc.2 (runtime)
pack   files allowlist, 12 files

error dsh/bundle-patch-loads-package cordis.patch.yml
      cordis.patch.yml inserts "someone-elses-plugin" but never "my-plugin"
      hint: A bundle patch should insert its own package name so the loader imports this plugin.

warn  files/required-artifacts-shipped package.json
      client entry "lib/client.js" is missing from the published tarball
      hint: Add it (or its directory) to `files`.
      fixable: add "lib/client.js" to files (run with --fix)

✖ blocking problems found  1 error · 1 warning  (11ms, 43 rules)
```

No runtime dependencies, no network, no telemetry. Node ≥ 22.12.

---

## Why this exists

A DeepSeek Harness plugin is an npm package with a small contract on top: a
`dsh` section in `package.json`, a cordis patch layer, an optional browser half,
host packages declared as peers, and an `engines.dsh` requirement that the market
turns into a compatibility badge.

The plugin market already checks a package **after** it is installed: does the
patch parse, is the client entry resolvable, does the peer range match this
host. What nothing checked is the **publish side**:

- the working tree is complete, but `files` quietly drops `cordis.patch.yml`, so
  the plugin is perfect locally and broken for everyone else;
- `prepare` is used for the build, so a git or local install can arrive
  half-built;
- `@deepseek-ai/cordis` sits in `dependencies`, giving the plugin a second
  cordis instance that the host does not own;
- `engines.dsh` is missing, so the market can only show the plugin as *unknown*
  and hides it from the compatible-only filter.

Those failures are invisible until someone else installs the package. This tool
is the missing pre-flight.

It is deliberately the companion of the market's install-time check, not a
replacement for it: the market sees an installed profile, this sees a package
that has not been published yet.

## What it finds in real plugins

Run against the plugins installed on the author's machine, on DSH `0.2.0-rc.2`
(`dsh-plugin-doctor 0.1.0`, 43 rules):

| Plugin | Version | Errors | Warnings | Notable finding |
| --- | --- | --- | --- | --- |
| `dsh-pet` | 0.3.7 | 0 | 0 | none — the most carefully declared plugin in the sample |
| `dshmarket` | 1.66.18 | 0 | 2 | `scripts.prepare` runs for git/file installs; client half declares no `react` peer |
| `dsh-whale-widget` | 0.4.2 | 0 | 1 | no `engines.dsh`, so the catalog can only show compatibility as *unknown* |
| `dsh-fish-boot` | 0.1.9 | 0 | 0 | no `repository` / `homepage` / `bugs`, so its catalog card has no source link |
| `dsh-memory` | 0.1.0 | 0 | 1 | `license: "MIT"` declared, but no LICENSE file is bundled |

Zero errors across five real packages — including one that carries an explicit
`engines.dsh`, a `dsh.compatibility.dshReleases` table, and a full peer set.
That is the precision claim: a well-built plugin produces no noise, and the
findings on the others are actionable.

## Install

Run it from a clone, or use it in CI as a GitHub Action:

```bash
git clone https://github.com/X3304/dsh-plugin-doctor.git
cd dsh-plugin-doctor
node src/cli.js /path/to/your-plugin
```

There is no npm entry for this package: the `dsh-plugin-doctor` name on npm is
already taken by an unrelated project, and this repository is the canonical
source. See the GitHub Action below for the supported CI integration.

## Usage

```bash
node src/cli.js [directory] [options]
```

| Option | Effect |
| --- | --- |
| `--json` | machine-readable report on stdout (schema below) |
| `--format <pretty\|json\|github>` | output format |
| `--github` | GitHub Actions annotations |
| `--fix` | apply the safe rewrites marked `fixable` |
| `--strict` | exit non-zero on warnings too |
| `--host-version <v>` | check against a specific DSH version |
| `--ignore <selectors>` | skip rules: `manifest/links`, `engines/*`, repeatable |
| `--only <selectors>` | run only these rules |
| `--list-rules` | print all rule ids with default severity |
| `--max-issues <n>` | stop printing after n findings |
| `--quiet` | print only the summary line |
| `--no-color` | disable ANSI colour |

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | no blocking findings (warnings and info are advisory) |
| `1` | at least one error, or a warning when `--strict` is set |
| `2` | usage problem, or the target is not a readable package directory |

### Host detection

The version the checks calibrate against is resolved in this order:

1. `--host-version`
2. `DSH_HOST_VERSION`
3. `$DSH_HOME/dsh-runtimes/*/runtime.json` → `desktopVersion`
4. none — host-dependent rules are skipped, the rest still run

A detected value that does not parse is reported instead of being used, so a
broken marker can never make a check pass silently.

### Configuration

`package.json` may carry a `dshPluginDoctor` object, so a repo can pin its
policy in the file it already owns:

```json
{
  "dshPluginDoctor": {
    "ignore": ["manifest/links"],
    "severity": { "engines/host-mismatch": "warn" }
  }
}
```

## CI

A composite GitHub Action is included:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npm ci && npm run build   # publish the artifacts the plugin needs
- uses: X3304/dsh-plugin-doctor@v0.1.0
  with:
    args: . --strict
```

The action annotates the pull request with `::error` / `::warning` lines, so a
`files` allowlist that drops the patch fails review instead of failing users.

Any other CI works too:

```bash
node src/cli.js . --json > doctor.json
```

## What the JSON report looks like

```json
{
  "$schema": "https://raw.githubusercontent.com/X3304/dsh-plugin-doctor/main/schema/report.schema.json",
  "schemaVersion": 1,
  "tool": { "name": "dsh-plugin-doctor", "version": "0.1.0" },
  "target": { "directory": "/home/me/my-plugin", "name": "my-plugin", "version": "0.4.1", "hasManifest": true, "manifestError": null },
  "host": { "version": "0.2.0-rc.2", "source": "runtime" },
  "pack": { "mode": "files", "fileCount": 12 },
  "summary": { "errors": 0, "warnings": 1, "infos": 3, "total": 4, "ok": true },
  "issues": [
    {
      "rule": "engines/dsh-declared",
      "severity": "warn",
      "message": "no DSH requirement declared (`engines.dsh` or any `@deepseek-ai/dsh-*` peer)",
      "file": "package.json",
      "line": null,
      "hint": "Add \"engines\": { \"dsh\": \">=0.2.0-rc.1 <0.3.0-0\" } matching the release line you tested against.",
      "fix": null
    }
  ]
}
```

The shape is described by [`schema/report.schema.json`](schema/report.schema.json)
and changes only with `schemaVersion`. The `dsh` manifest contract the checks
are derived from is documented separately in
[`schema/dsh-manifest.schema.json`](schema/dsh-manifest.schema.json).

## Library API

```js
import { doctor } from 'dsh-plugin-doctor'

const { ok, report } = doctor('./my-plugin')
if (!ok) {
  for (const issue of report.issues.filter((i) => i.severity === 'error')) {
    console.error(`${issue.rule}: ${issue.message}`)
  }
}
```

Also exported: `createContext`, `runRules`, `applyFixes`, `rules`, `ruleIds`,
`resolveHostVersion`, `buildReport`, `renderPretty`, `renderJson`,
`renderGithub`, and the `semver` / `yaml` / `pack` helpers the rules are built
from. See [`src/index.d.ts`](src/index.d.ts).

## Rules

All 43 rules are documented in [RULES.md](RULES.md), generated from the registry
so the reference cannot drift from the code.

| Family | Count | Question it answers |
| --- | --- | --- |
| `manifest` | 9 | Can this package be published and listed at all? |
| `dsh` | 11 | Will the host recognise, patch and mount it? |
| `exports` | 5 | Do its entry points resolve after install? |
| `peers` | 4 | Does it share the host's cordis / React instance? |
| `engines` | 3 | Which DSH versions does it claim to support? |
| `compat` | 2 | Does its own evidence contradict the running host? |
| `icon` | 3 | Is the plugin card icon readable and within budget? |
| `package` | 1 | What does an install cost? |
| `files` | 5 | Is every runtime artifact inside the tarball? |

## Design notes

- **Zero runtime dependencies.** The tool that judges your publish must not add
  to what you publish. That is why it carries its own small semver implementation
  and its own block-YAML reader.
- **Unknown is not "pass".** A range or a YAML construct the reader cannot model
  is reported as unparseable instead of being approximated into a green check.
- **The only write is `package.json`, only under `--fix`.** Fixes are limited to
  rewrites that are provably safe (add `"./package.json"` to exports, add a
  runtime artifact to `files`). Nothing touches source files or patch YAML.
- **Deterministic output.** Findings are sorted by severity, file, line and rule,
  so CI diffs stay readable.

## What this tool does not do

Being explicit about the boundary is part of the contract:

- It does not replace the market's install-time check. It cannot see a resolved
  profile, so it cannot tell you which version of `@deepseek-ai/dsh-session` is
  actually installed. The market's preflight and this tool answer different
  questions.
- It does not boot the plugin. `--host-version` compares declared ranges against
  a version you supply or the runtime marker reports; it does not load code.
- It does not validate every YAML feature. Anchors, aliases, merge keys and
  multi-line block scalars are reported as unsupported rather than guessed at.
- It does not audit a remote registry. Registry-wide statistics over the
  community catalog are not implemented; the tool works offline on a directory you
  point it at.

## Development

```bash
npm test                 # 65 tests, no dependencies
npm run check            # run the doctor on its own reference plugin
npm run docs:rules       # regenerate RULES.md from the registry
npm run check:docs       # fail if RULES.md is stale
```

The reference plugin in [`test/fixtures/good-plugin`](test/fixtures/good-plugin)
is a complete working plugin (host half, client half, bundle patch, icon,
compatibility table) and doubles as the worked example in [RULES.md](RULES.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rule-authoring workflow.

## Compatibility

- Node `>= 22.12.0` (the floor the DSH runtime ships)
- Plugin manifests targeting the DSH `0.2.x` line (`engines.dsh` ranges and
  `dsh.compatibility.dshReleases` tables are evaluated with prereleases included,
  the way the market's discovery check does)

## License

[MIT](LICENSE)
