<div align="center">

# odd-one-out

**Finds the one place that breaks a rule the rest of your code already keeps.**

[![CI](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/odd-one-out.svg)](https://www.npmjs.com/package/odd-one-out)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>Claude Code plugin · MCP server · GitHub Action · Node 18+ · Linux and Windows</sub>

[Quick Start](#quick-start) · [GitHub Action](#github-action) · [MCP](#mcp) · [Reference](docs/reference.md)

![odd-one-out js . catching persistDraft on a notes page](https://raw.githubusercontent.com/wojnarowicz-dev/odd-one-out/master/docs/demo.svg)

</div>

Five detectors: `js` finds a name called like a function that the page does not know, `java` compares call pairs on the same receiver, `deps` finds a shared layer that a few sites bypass, `sql` finds a `revoke` without `grant execute` in the same migration, and `pom` finds a dead `dependencyManagement` entry.

## Quick Start

```
npx odd-one-out js .
```

Pure WASM, no native build. Node 18 or newer. Java, JavaScript, TypeScript, Maven `pom.xml`, and SQL migrations.

This page describes 0.5.0. npm still serves 0.4.0; until 0.5.0 is published, install the current code in your project with `npm install -D github:wojnarowicz-dev/odd-one-out` and the command above will use it.

`persistDraft` is called once and defined nowhere on that page. The other three names are recognised.

Java uses the same idea on call pairs:

```
npx odd-one-out java ./src/main/java
```

## GitHub Action

```yaml
name: Convention Deviation Audit
on: [pull_request]

permissions: {}

jobs:
  audit:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
      - uses: wojnarowicz-dev/odd-one-out@master
```

<details>
<summary>Code Scanning (upload SARIF)</summary>

`upload-sarif: true` needs `security-events: write`. The Action uploads only when the scan wrote a fresh SARIF file.

```yaml
name: Convention Deviation Audit
on: [pull_request]

permissions: {}

jobs:
  audit:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
      - uses: wojnarowicz-dev/odd-one-out@master
        with:
          upload-sarif: true
```

</details>

<details>
<summary>Baseline workflow (report only new deviations)</summary>

This workflow compares the checkout against the pull request base commit on `pull_request`, or against the previous commit on `push`. It records that commit as the baseline first, then scans the current checkout against the snapshot, so the job reports only new deviations.

```yaml
name: odd-one-out
on:
  push:
  pull_request:
permissions: {}
jobs:
  scan:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
          fetch-depth: 0
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
        with:
          node-version: 22
      - name: Record the baseline snapshot
        env:
          BASE: ${{ github.event.pull_request.base.sha || github.event.before }}
          FETCH_TOKEN: ${{ github.token }}
        run: |
          base="$BASE"
          if [ -z "$base" ] || [ "$base" = "0000000000000000000000000000000000000000" ]; then
            echo "No baseline commit is available; the current scan will treat every finding as new."
            exit 0
          fi
          if ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
            git -c "http.${GITHUB_SERVER_URL}/.extraheader=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$FETCH_TOKEN" | base64 -w0)" fetch --no-tags origin "$base" || true
          fi
          if ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
            echo "Baseline commit $base is not available; the current scan will treat every finding as new."
            exit 0
          fi
          git worktree remove --force "$RUNNER_TEMP/odd-one-out-base" >/dev/null 2>&1 || true
          git worktree prune
          git worktree add "$RUNNER_TEMP/odd-one-out-base" "$base"
          set +e
          (
            cd "$RUNNER_TEMP/odd-one-out-base"
            npx --prefix "$GITHUB_WORKSPACE" odd-one-out js . --json "$GITHUB_WORKSPACE/.odd-one-out/js.json"
          )
          status=$?
          set -e
          # 0 = clean baseline, 1 = baseline findings, 2 = nothing readable to record
          if [ "$status" -ne 0 ] && [ "$status" -ne 1 ] && [ "$status" -ne 2 ]; then
            exit "$status"
          fi
      - run: npx odd-one-out js . --json .odd-one-out/js.json
```

</details>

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

Related MIT tools: [looks-clean](https://github.com/wojnarowicz-dev/looks-clean), [said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done), [supadrift](https://github.com/wojnarowicz-dev/supadrift). History: [CHANGELOG.md](CHANGELOG.md).
