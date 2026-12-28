---
description: Preview a hardened odd-one-out GitHub Actions workflow and write it after confirmation
argument-hint: [path]
allowed-tools: Bash, Read
---

Preview a least-privilege GitHub Actions workflow for this project. Do not download a package to start the CLI.

Target path: `$ARGUMENTS`. If that is empty, use `.`.

The workflow file is `<target>/.github/workflows/odd-one-out.yml`. When the target path is `.`, that is `.github/workflows/odd-one-out.yml`.

1. Run the bundled preview. Do not write any file in this step:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" init --dry-run
```

If the target path is not `.`, append that path after `--dry-run`.

2. Show the generated workflow preview to the user in full.
3. Ask the user to confirm before writing `<target>/.github/workflows/odd-one-out.yml`.
4. Write the file only after the user confirms:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/odd-one-out.mjs" init
```

If the target path is not `.`, append that path. If `<target>/.github/workflows/odd-one-out.yml` already exists, do not overwrite it unless the user asks to pass `--force`.
5. Report the path that was written, or that nothing was written if the user declined.
