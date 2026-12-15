# Contributing

Thanks for taking the time to improve the doctor. This project is small on
purpose: zero runtime dependencies, no network access, one write path
(`package.json`, under `--fix`). Contributions are expected to keep it that way.

## Getting set up

```bash
git clone https://github.com/X3304/dsh-plugin-doctor.git
cd dsh-plugin-doctor
npm test          # node:test, no install step needed
npm run check     # run the doctor on the reference plugin
```

Node 22.12 or newer. There is no build step and no lockfile: the package has no
dependencies, so `npm install` would only create `node_modules` for nothing.

## Adding or changing a rule

1. **Pick the family whose id prefix describes the failure.** `manifest/*` is
   "can this be published", `dsh/*` is "will it load", `files/*` is "is it in the
   tarball", and so on. See the table in [RULES.md](RULES.md).
2. **Decide the severity honestly.**
   - `error` only when the plugin provably cannot install, boot, load or publish.
   - `warn` when a user will probably be bitten, or the plugin disappears from
     compatible hosts.
   - `info` for recommendations.
   If you cannot name the concrete failure the rule prevents, it is an `info`.
3. **Write it as a pure function of the context.** No `fetch`, no `process.cwd()`,
   no file writes. Everything the rule needs — the manifest, the walked file
   list, the simulated pack list, the detected host version — is already on
   `ctx`. Reading extra files through `ctx.read(relativePath)` is fine.
4. **Report the line when you have one.** For patch-file findings, the YAML
   reader attaches line numbers you can surface with `ctx.yamlLineOf(node)`.
5. **Never guess.** If a value cannot be parsed or modelled, report that instead
   of approximating a verdict. A false "pass" is worse than "unknown" — the whole
   tool is built on that trade.
6. **Add a test that breaks exactly one thing.** `test/rules.test.js` builds
   throwaway plugins with `cleanPlugin()` / `makePlugin()` and asserts the rule
   id appears. Keep the assertion specific enough that a change in another rule
   cannot satisfy it.
7. **Regenerate the reference page:**

   ```bash
   npm run docs:rules
   npm run check:docs
   ```

   `test/docs.test.js` fails when `RULES.md` is stale, so this is enforced.

## Changing a rule's severity

Severity is part of the public contract: teams put `--strict` in CI and pin
`severity` overrides in `package.json`. If a change makes previously passing
plugins fail, say so in the PR description and in `CHANGELOG.md`, because it is a
breaking change for them.

## Adding a fix

`--fix` may only apply rewrites that are provably safe and idempotent. Right now
both fixes rewrite `package.json` only. Do not add a fix that edits source files,
patch YAML, or anything inside `node_modules`: a wrong rewrite there breaks a
boot, while a wrong rewrite of the manifest is visible in review.

A fix is registered in `src/fixes.js` and referenced from the issue with
`fix: { id, description }`. Test that it applies once, does nothing the second
time, and re-runs cleanly.

## Changing the manifest contract

The rules encode what the host and the market read. If the harness changes that
contract, update:

- the affected rules,
- `schema/dsh-manifest.schema.json`,
- the reference plugin in `test/fixtures/good-plugin` if it exercises the field,
- `RULES.md` (regenerated).

Cite where the contract comes from in the PR — a shipped version of the market or
of the harness, or a manifest that actually fails.

## Adding a dependency

Please don't. The absence of dependencies is a feature: this tool judges what you
publish, so it must not add to what you publish, and it should run from a bare
`node` in a CI image. `semver.js`, `yaml.js` and `pack.js` exist for that reason.

If you believe a dependency is unavoidable, open an issue first and describe what
the built-in implementation gets wrong.

## Style

- ESM only, no TypeScript build step. Types live in `src/index.d.ts` and are
  maintained by hand.
- 2-space indent, single quotes, no semicolons, trailing commas — match the
  surrounding file.
- JSDoc on exported functions and on anything a reader would otherwise have to
  reverse-engineer. Comments explain *why*, not *what*.
- Keep `src/` free of ANSI colour: rendering belongs in `src/report.js`.

## Submitting

- One topic per pull request.
- `npm test` must pass, and `npm run check` must stay clean.
- Fill in the pull request template: what failed before, what the rule now
  reports, and which real plugin (or fixture) demonstrated it.

## Reporting a false positive

The most valuable bug report for this tool is a plugin that is correct and still
gets flagged. Please include the plugin name and version, the host version, the
rule id, and the relevant part of `--json` output. False positives are treated as
bugs with priority over missing rules.
