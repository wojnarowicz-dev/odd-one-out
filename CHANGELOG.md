# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

* `js` walks the syntax tree with an explicit stack and skips sources past a 2 MB size cap or an AST-node cap, so a 20,000-operand chain or thousands of nested `for` loops can no longer crash the scan with `RangeError: Maximum call stack size exceeded`.
* The CLI exits `2` with a one-line ASCII message when a parser package is missing (`Run: npm ci`) or an internal error escapes. Stack traces print only with `DEBUG=1` or `--debug`, so a broken install is not mistaken for findings (exit `1`). `--json` and `--sarif` leave stdout empty on exit `2`.
* `js` skips `test/`, `tests/`, `__tests__/`, `fixtures/`, `spec/`, `specs/`, `*.test.*`, and `*.spec.*` by default. `--include-tests` scans them. Names such as `latest.js` are not treated as tests.
* `sql <dir>` reads a single nested `**/supabase/migrations` or `**/migrations` folder when `<dir>` itself holds no `.sql` files. Several independent migration folders are listed and the run exits `2` instead of merging them. If nested SQL lives elsewhere, the exit-2 hint names that directory.
* Marketplace metadata uses the Feather `layers` icon, a pre-commit hook definition, and a README first screen with the zero-config command, a caught finding, and `uses: wojnarowicz-dev/odd-one-out@v0`.
* `odd-one-out init` writes the same `@v0` Action ref as the README. The pre-commit hook runs only when a commit touches `.html`, `.js`, or `.ts` inputs, including uppercase extensions.
* Optional `odd-one-out init` inspects a project and writes a least-privilege GitHub Actions workflow. `--dry-run` prints the workflow without writing. Claude Code `/odd-one-out-init` shows the preview and writes the file only after confirmation.
* Claude Code can install the repository as a plugin with `/plugin install wojnarowicz-dev/odd-one-out`.
* The plugin command and skill run the bundled CLI with `node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs"`.
* The plugin command runs `deps` on Java, JavaScript, and TypeScript, and after alignment re-scans with `--fail-on-state`.
* The skill keeps the bundled plugin CLI and, when `CLAUDE_PLUGIN_ROOT` is unset, falls back to `odd-one-out` or `node bin/odd-one-out.mjs`.
* The README and reference document `upload-sarif: true` with `security-events: write`.
* The Action step summary escapes HTML, backticks, backslashes, and pipes, and lists at most 50 findings.
* SARIF upload runs only when that step wrote a fresh SARIF file (`sarif-ready`).
* An empty `sarif-file` input no longer breaks the Action: the scan writes a temporary SARIF report, then deletes it.
* `format: json` keeps Action stdout as pure JSON, without workflow annotations.
* SARIF `helpUri` values point at detector and rule anchors in `docs/reference.md`.
* Workflow and documentation examples pin GitHub Actions to commit SHAs.
* SARIF 2.1.0 rules now carry `helpUri`, `help`, and GitHub code-scanning properties (`security-severity`, `tags`, `precision`).
* `--format github` prints GitHub workflow annotations. `--quiet` / `-q` hides the text report and keeps exit codes plus machine-readable output.
* The GitHub Action writes a Markdown summary to `$GITHUB_STEP_SUMMARY`, prints a short stdout summary instead of raw SARIF, annotates pull requests by default, and can upload SARIF when `upload-sarif` is `true`. Upload still runs when findings fail the scan step.
* Remaining Polish comments, test names, and fixture notes are in English.
  Polish documentation, `--lang pl` strings, and rule identifiers are unchanged.
* `--lang en` prints the `deps` heading in English, and the labels stored in
  snapshots and SARIF (`js`, `deps`, `pom`, `sql`) are English. Rule ids and
  fingerprints are unchanged, so a saved baseline still matches.
* `js` lists a call as not judged, and counts it as `notApplicable`, when the
  page loads a `<script src>` the scan never read. A CDN or a server-generated
  file may define any name, so those calls are no longer reported as orphans.
* `js` counts a destructured name and a default import as defined, so
  `const { save, drop: remove } = ...` and `import render, { list } from ...`
  are no longer reported as orphans. A renamed binding with a default, such as
  `drop: remove = fallback`, is included.
* `js` treats a `<script src>` as unread only when its `type` is absent, empty,
  `module`, or a JavaScript MIME type, including legacy types such as
  `application/x-javascript`. Quoted and unquoted `type` values are read,
  `data-type` is not treated as `type`, and an attribute after a closing quote
  is still found. A root-relative `src` keeps names from every scanned file
  whose path ends with that source at a path boundary.
* `deps` counts only a divergence as actionable. A layer with too few users and
  a migration in progress are still printed, but they are reported as
  `notApplicable`, stay out of the snapshot and SARIF, and no longer cause exit
  `1`. A baseline saved by an earlier version lists those entries as gone once.
  Those printed states still honour config mutes and `odd-one-out: ok`
  comments, and a hidden state is still named in the mute notice. The
  no-divergence sentence promises states below only when this run actually
  prints them.

## 0.5.0 — 2026-12-20

* English `js` runs print `rule=orphan`. `sierota` stays accepted as an alias
  and remains the Polish default label. Snapshots store the canonical id
  `orphan`, so a saved 0.4.0 `js` baseline reports those findings as NEW once.
* Package version is 0.5.0.
* README is a short landing page: one-sentence problem, CI/npm/MIT badges,
  `npx odd-one-out js .`, a dark-terminal demo, the matching JS finding, the
  GitHub Action, and the MCP snippet. The full manual moved to
  `docs/reference.md` and `docs/reference.pl.md`.
* The help screen shows the JS/TS one-liner next to the Java scan.
* README opens with the one-line run, a real finding, a GitHub Actions snippet,
  and the exit-code table. Release notes live in this file.
* CI runs `npm test` on Node 18, 20 and 22, on Ubuntu and Windows.
* Pattern-stability subsets hash the path inside the scanned tree, so the same
  checkout produces the same `stabDesc` on every machine.
* A source file the process cannot open is named in the report. The run no
  longer dies with a stack trace, and the resilience check can stage that case
  on Unix as well as on Windows.
* An unreadable `--tree` file is refused with exit `2`. It is not treated as an
  empty dependency tree, which would invent dead `dependencyManagement` entries.
* The finding example and the exit-code table appear once, at the top of the
  README. `CHANGELOG.md` ships in the npm package.

## 0.4.0

**If you run `deps` in CI, read this line: it can now return `1`.** Every other
detector reads the previous run and reports what is NEW. `deps` wrote snapshots
and never read one, so a second run listed the same deviations as the first,
word for word — and the 0.3.0 note below said exactly that, apologising for it
on screen. It now takes the same path as the rest: `1` when a deviation
appeared that was not there last time, `0` for a state somebody has already
seen, `--fail-on-state` for anyone who wants the other contract. Measured on
117 classes of a real Java tree: first run 18 findings and exit `1`; second run
`NEW=0 GONE=0 CHANGED=0 unchanged=18`, no sections printed, exit `0`; `--all`
brings the full list back.

**The `deps` snapshot is no longer cut by `--top`.** It was built from the
first ten findings, so the baseline — and every diff taken against it —
depended on a display flag: two runs differing only in `--top` reported
different "new deviations" over untouched code. The file now holds everything
and `--top` limits the printout, which is what it is for.

Everything else is a gate rather than a feature:

* **A new layer runs every detector twice** and requires the second run to know
  about the first. Nothing measured that before: the golden suite compares the
  CONTENTS of a snapshot, and no layer ran a detector twice. Five detectors
  claimed the differential contract and four kept it, for a release.
* **The README gate now asks whether a path an example names is one the reader
  has.** Every command on this page is checked inside the repository, where
  `test/` exists; the package ships `bin`, `src`, `skills` and these two pages.
  `./src/main/java` names a directory in somebody else's project and is not a
  broken promise; a path that lives here and does not travel is.

## 0.3.0

**If you run this in CI, read this line: the exit codes moved.** `2` now means
*nothing was actionable AND something could not be read* — an empty directory,
a file that will not parse. All five detectors used to exit `0` there, each
printing a careful sentence saying there was nothing of its kind to read and
then telling the build the project was fine. If your job treats any non-zero
code as failure, nothing changes for you. If it distinguishes them, `2` is now
reachable on a run that previously returned `0`.

**And `deps` could not fail a build at all.** It ended without setting an exit
code, so it returned `0` whatever it found — twenty-one findings on the
material it was measured against, and a green build over every one. It now
returns `2` when nothing could be read and `1` under `--fail-on-state`. It
still cannot tell a NEW finding from an old one, because it writes snapshots
and never reads one, and it now says so on screen instead of leaving you to
guess.

**A file that will not parse does not make a run worthless.** The Java trees
this was measured on have two and three parse errors and still exit `1`,
because they reported six and three hundred and ninety-three real deviations.
`2` is for a run that concluded nothing.

Every run now carries a `summary` field, on screen and in the JSON:

```json
"summary": {
  "actionable": 6, "explained": 0, "notApplicable": 0, "unreachable": 2,
  "unreachableIs": { "aQuestionForAPerson": 0, "couldNotBeRead": 2 }
}
```

The five detectors do not all have four states. `sql` has all four because it
already counted the reasons it sets things aside; `java`, `js`, `pom` and
`deps` have no "looked at and set aside" category at all, so those numbers are
zero — because the category does not exist, not because nothing fell into it.

## 0.2.1

The npm description and keywords are checked against `src/scope.mjs`. A search
for `typescript` or `supabase` can find a tool that reads both.

## 0.2.0

**A function that returns `trigger` or `event_trigger` is not a deviation.**
PostgreSQL checks EXECUTE on a trigger function at `CREATE TRIGGER`, not when
the trigger fires. For them `revoke` with no matching `grant` is the correct
end state. The type is read from the whole migrations directory. When the
declaration is not in that directory the type is unknown and the finding stays.

**A finding already repaired by a later migration is shown in its own section
and no longer counted.** It is kept out of the snapshot as well, so `diff`
cannot count it as new.

Exit codes changed with this release, which is why it is 0.2.0 rather than
0.1.1.
