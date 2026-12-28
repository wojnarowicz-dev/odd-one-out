---
name: odd-one-out
description: Use during code review, an audit, a pre-release check, after adding similar call sites, SQL GRANT/REVOKE migrations, or pom.xml edits, and when asked whether anything stands out, was forgotten, or is inconsistent. Finds convention deviations in this repository — N times this way, once differently — across Java, Maven pom.xml, SQL/Supabase migrations, and JavaScript/TypeScript pages.
---

# odd-one-out

Find places that break a convention this repository already keeps. Never edit
files. Return a paste-ready fix. The tool needs a population to compare against;
skip single-function bug hunts.

## When to run

- code review, an audit, a check before a release
- "does anything here stand out", "did I forget something", "check consistency"
- new code next to a family of similar places
- a new SQL migration that grants or revokes privileges
- a `pom.xml` change

## CLI

When this skill is loaded as a Claude Code plugin, run the bundled CLI:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" js    <web-project-dir>
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" java  <java-source-dir>
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" deps  <java-js-ts-source-dir>
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" sql   <migrations-dir>
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" pom   --pom <pom.xml> --tree <deptree.txt>
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" rank  .odd-one-out/java.json .odd-one-out/sql.json
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" --mcp
```

When this skill is copied into Cursor, Codex, or Gemini CLI, `CLAUDE_PLUGIN_ROOT` is unset. Then run the same arguments with the installed binary, or from a clone of this repository:

```bash
odd-one-out js    <web-project-dir>
node bin/odd-one-out.mjs js    <web-project-dir>
```

Use `odd-one-out` after a global install. Use `node bin/odd-one-out.mjs` inside the clone. From another project, clone this repository and point `node` at that clone's `bin/odd-one-out.mjs`.

`--lang en` is the default. English `js` output prints `rule=orphan`.

Always pass `--json <file>`. A later run shows only NEW and CHANGED findings.
`--all` prints the full list.

Exit codes: `0` nothing new actionable, `1` NEW deviations, `2` nothing readable
or bad usage.

### pom

```bash
mvn -o -B dependency:tree > deptree.txt
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" pom --pom pom.xml --tree deptree.txt
```

If `CLAUDE_PLUGIN_ROOT` is unset, run `odd-one-out pom --pom pom.xml --tree deptree.txt` or `node bin/odd-one-out.mjs pom --pom pom.xml --tree deptree.txt`.

The tree must match the same `pom.xml` revision and profile set. `mvn -P X`
disables `activeByDefault` profiles; a mismatched profile list produces false
findings. If Maven cannot run, skip `pom`.

## SARIF

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" js . --format sarif
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" js . --sarif odd-one-out.sarif
```

If `CLAUDE_PLUGIN_ROOT` is unset, use `odd-one-out` or `node bin/odd-one-out.mjs` with the same arguments.

## MCP

Claude Code plugin:

```json
{
  "mcpServers": {
    "odd-one-out": {
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs", "--mcp"]
    }
  }
}
```

When `CLAUDE_PLUGIN_ROOT` is unset, start the installed binary:

```json
{
  "mcpServers": {
    "odd-one-out": {
      "command": "odd-one-out",
      "args": ["--mcp"]
    }
  }
}
```

Tool: `odd_one_out_scan` with `detector` (`js`, `java`, `sql`, or `deps`) and
`path`. Optional `format`: `json` (default), `sarif`, or `text`.

## Verification

1. Run the matching detector with `--lang en`.
2. For `js`, confirm the header contains `rule=orphan`.
3. Confirm exit `0`, `1`, or `2` as above.
4. After any requested alignment, re-run with `--fail-on-state` and confirm exit `0`. A second `--json` run can exit `0` while unchanged leftovers remain.
5. For SARIF, confirm `"version": "2.1.0"` and `runs[0].results`.
6. For MCP, `initialize` then `tools/list` must expose `odd_one_out_scan`.
7. Before calling a finding a bug, check whether the missing call lives one level up (caller, try-with-resources, another lifecycle hook).
8. Never apply a fix unless the user asks.

## Reading findings

```
## [2] setOnReady -> setOnError   sup=8/10 conf=80% odd=2
```

- `sup=8/10` — 10 sites call `setOnReady`, 8 of them also call `setOnError`.
- `conf=80%` — the strength of the convention.
- `odd=2` — how many sites deviate. `odd=1` with a high `sup` is the strongest signal.
- `Type#method` — the receiver type; `?` means the type could not be resolved.

Only `DIVERGENCE` is a finding. Do not present `MIGRATION`, `TOO_LITTLE`, or
`TO_CHECK` as bugs. An empty result is valid. The `pom` detector splits **DEAD**
(absent from the tree and declared nowhere) versus **TO_CHECK** (absent from the
tree but declared — usually a mismatched tree revision).

Mute a deliberate finding with a comment on the line or the line above:

```
// odd-one-out: ok — reason
```

A mute does not remove the site from the population; it only disappears from the
report. `.odd-one-out.json` (keyed by `unitId`) is for bulk mutes.

For review, always narrow `java` with `--only` to the family the user cares
about: unfiltered discovery fills the top of the ranking with mechanical
co-occurrences. Prefer `--scope file`. Leave `--aliases` and `--age` off.

Filter duplicates: the same site can surface under several rules. Mind the
receiver: a name-based rule can put two different types with similarly named
methods into one rule.

Merge several snapshots with `rank`. The score is ordinal, not a probability.
Do not apply fixes automatically.
