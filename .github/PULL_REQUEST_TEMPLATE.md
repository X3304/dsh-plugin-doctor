## What changed

<!-- One or two sentences. Say which rule, fix or output path changed. -->

## Why

<!-- The failure this prevents, or the false positive it removes. -->

## Checklist

- [ ] `npm test` passes
- [ ] `npm run check` stays clean
- [ ] `npm run check:docs` passes (or I regenerated with `npm run docs:rules`)
- [ ] New or changed rules have a test that breaks exactly that one thing
- [ ] No new runtime dependencies
- [ ] Severity changes are called out below, because they can fail previously passing plugins

## Severity changes

<!-- List any rule whose default severity moved, and why. "none" is a fine answer. -->

## Evidence

<!-- A manifest fragment, a real plugin that hits this, or the host/market contract it comes from. -->
