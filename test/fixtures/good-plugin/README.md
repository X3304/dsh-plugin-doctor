# dsh-doctor-example

A minimal but complete reference plugin for **DeepSeek Harness**, used by
[dsh-plugin-doctor](../..) as its test fixture and as the worked example in the
rule documentation. It is not published to npm.

It demonstrates every surface a plugin can have:

| Surface | Where |
| --- | --- |
| Bundle patch (profile layer) | `cordis.patch.yml`, declared by `dsh.bundle.patch` |
| Host half | `lib/index.js`, reached through `exports["."]` |
| Web client half | `lib/client.js`, reached through `exports["./client"]` |
| Settings + slots | `dsh.client.inject: ["slots"]` |
| Plugin card icon | `assets/icon.svg` |
| Host requirement | `engines.dsh` |
| Per-release evidence | `dsh.compatibility.dshReleases` |

## Install

```bash
dsh plugin --profile desktop add "file:/absolute/path/to/test/fixtures/good-plugin"
```

## What the doctor says

```console
$ dsh-plugin-doctor test/fixtures/good-plugin --strict
dsh-plugin-doctor 0.1.0
target dsh-doctor-example@0.1.0  …/test/fixtures/good-plugin
host   DSH 0.2.0-rc.2 (runtime)
pack   files allowlist, 6 files

✔ installable  no findings  (3ms, 34 rules)
```

## License

MIT
