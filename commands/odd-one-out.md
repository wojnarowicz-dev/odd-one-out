---
description: Scan the project for convention deviations
argument-hint: [path]
allowed-tools: Bash, Read, Grep, Glob
---

Scan the current project for places that break a convention the rest of the same code already keeps. The CLI never edits files; it prints findings and a ready-made fix.

Target path: `$ARGUMENTS`. If that is empty, use `.`.

Run the bundled CLI from the plugin root. Do not download a package to start it.

1. Pick the matching detector for the files under that path:
   - JavaScript or TypeScript pages: `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" js <path>`
   - Java sources: `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" java <path>`
   - Shared-layer bypasses in Java, JavaScript, and TypeScript: `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" deps <path>`
   - SQL migrations: `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" sql <path>`
   - Maven `pom.xml`: write `mvn -o -B dependency:tree` to a tree file, then `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" pom --pom <pom.xml> --tree <deptree.txt>`
2. Always pass `--lang en`. Prefer `--json .odd-one-out/<detector>.json` so a later run reports only NEW findings.
3. Run the command. Read every finding and the process exit code:
   - `0` — ran, and nothing new is actionable
   - `1` — NEW deviations
   - `2` — nothing readable, or the command line was wrong
4. Report each finding with file, line, and the printed ready-made fix. Do not present `MIGRATION`, `TOO_LITTLE`, or `TO_CHECK` as bugs.
5. If the user asked to align the project, apply only the printed leftover-inconsistency fixes, leave deliberate exceptions marked `odd-one-out: ok`, then re-run the same detector with `--fail-on-state` and without relying on the `--json` snapshot. Confirm exit `0` and that no actionable findings remain. A second `--json` run can exit `0` while unchanged leftovers are still present.
