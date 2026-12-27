<div align="center">

# odd-one-out

**Finds the one place that breaks a rule the rest of your code already keeps.**

[![CI](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/odd-one-out.svg)](https://www.npmjs.com/package/odd-one-out)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>Claude Code plugin · MCP server · GitHub Action · Node 18+ · Linux and Windows</sub>

[Quick Start](#quick-start) · [GitHub Action](#github-action) · [MCP](#mcp) · [Reference](docs/reference.md) · [Polish](README.pl.md)

![odd-one-out js . catching persistDraft on a notes page](https://raw.githubusercontent.com/wojnarowicz-dev/odd-one-out/master/docs/demo.svg)

</div>

## Quick Start

```
npx odd-one-out js .
```

Pure WASM, no native build. Node 18 or newer. Java, JavaScript, TypeScript, Maven `pom.xml`, and SQL migrations.

This page describes 0.5.0. npm still serves 0.4.0; until 0.5.0 is published, install the current code in your project with `npm install -D github:wojnarowicz-dev/odd-one-out` and the command above will use it.

A notes page defines `openEditor`, `closeEditor`, and `saveNote`. One leftover call remains:

```
# odd-one-out / js: a name called like a function, defined nowhere
root=.
pages with inline scripts=1  inline blocks=1  script files=1
rule=orphan  exclusions=12 (defaults)
ORPHANS=1

## [1] persistDraft  —  index.html:21

   WHAT IS INCONSISTENT
     Called like a function (1x on this page), but the page does not know it:
     no definition in its inline scripts, none of the loaded <script src> files exposes it,
     and it is not a built-in.
     The page defines 3 other names and those are all recognised.

   READY-MADE FIX (not applied)
     Remove the call or restore the definition. If it is a leftover from a removed
     function — delete line index.html:21.
     If this is deliberate, add next to it:  // odd-one-out: ok — reason

summary: actionable=1  explained=0  notApplicable=0  unreachable=0
```

`persistDraft` is called once and defined nowhere on that page. The other three names are recognised.

Java uses the same idea on call pairs:

```
npx odd-one-out java ./src/main/java
```

## GitHub Action

```yaml
name: Convention Deviation Audit
on: [pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: wojnarowicz-dev/odd-one-out@master
        with:
          detector: js
          path: .
          format: sarif
          sarif-file: odd-one-out.sarif
          fail-on-findings: true
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: odd-one-out.sarif
          category: odd-one-out
```

A baseline workflow that reports only what is new:

```yaml
name: odd-one-out
on:
  push:
  pull_request:
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/cache@v4
        with:
          path: .odd-one-out
          key: baseline-${{ runner.os }}-${{ github.sha }}
          restore-keys: |
            baseline-${{ runner.os }}-
      - run: npx odd-one-out js . --json .odd-one-out/js.json
```

Generate SARIF locally:

```bash
npx odd-one-out js . --format sarif
```

## MCP

`odd-one-out --mcp` starts a stdio server and exposes `odd_one_out_scan` to coding agents:

```json
{
  "mcpServers": {
    "odd-one-out": {
      "command": "npx",
      "args": ["-y", "odd-one-out", "--mcp"]
    }
  }
}
```

## Detectors

| command | looks for |
|---|---|
| `js` | a name called like a function that the page does not know |
| `java` | call pairs on the same receiver |
| `deps` | a shared layer that a few sites bypass |
| `sql` | `revoke` without `grant execute` in the same migration |
| `pom` | a dead `dependencyManagement` entry |

## Exit codes

| exit | meaning |
|---|---|
| 0 | ran, and nothing new is actionable |
| 1 | NEW deviations (with `--fail-on-state`: any at all) |
| 2 | nothing was actionable and something could not be read, or the command line was wrong |

## Reference

The full manual — detectors, muting, ranking, measurements, and limitations — lives in [docs/reference.md](docs/reference.md).

*Polish version: [README.pl.md](README.pl.md) · [docs/reference.pl.md](docs/reference.pl.md).*

Related MIT tools: [looks-clean](https://github.com/wojnarowicz-dev/looks-clean), [said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done), [supadrift](https://github.com/wojnarowicz-dev/supadrift). History: [CHANGELOG.md](CHANGELOG.md).
