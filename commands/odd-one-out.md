---
description: Scan the project for convention deviations
argument-hint: [path]
allowed-tools: Bash, Read, Grep, Glob
---

Scan the current project for places that break a convention the rest of the same code already keeps. The CLI never edits files; it prints findings and a ready-made fix.

Target path: `$ARGUMENTS`. If that is empty, use `.`.

1. Pick the matching detector for the files under that path:
   - JavaScript or TypeScript pages: `npx odd-one-out js <path>`
   - Java sources: `npx odd-one-out java <path>`
   - Shared-layer bypasses in Java: `npx odd-one-out deps <path>`
   - SQL migrations: `npx odd-one-out sql <path>`
   - Maven `pom.xml`: write `mvn -o -B dependency:tree` to a tree file, then `npx odd-one-out pom --pom <pom.xml> --tree <deptree.txt>`
2. If `npx` is unavailable, run the same arguments with the local CLI: `node bin/odd-one-out.mjs` from a clone, or the installed `odd-one-out` binary.
3. Always pass `--lang en`. Prefer `--json .odd-one-out/<detector>.json` so a later run reports only NEW findings.
4. Run the command. Read every finding and the process exit code:
   - `0` — ran, and nothing new is actionable
   - `1` — NEW deviations
   - `2` — nothing readable, or the command line was wrong
5. Report each finding with file, line, and the printed ready-made fix. Do not present `MIGRATION`, `TOO_LITTLE`, or `TO_CHECK` as bugs.
6. If the user asked to align the project, apply only the printed leftover-inconsistency fixes, leave deliberate exceptions marked `odd-one-out: ok`, then re-run the same command and confirm the exit code.
