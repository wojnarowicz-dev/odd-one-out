#!/usr/bin/env node
// odd-one-out — a single entry point for every detector.
//
// Each detector is a separate module that reads process.argv on import. The
// dispatcher swaps argv and imports the right module — which keeps the
// detectors runnable on their own (`node src/sql.mjs ...`) as well as through
// this command.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { t } from './lang.mjs';
import { valueOf, flagAll as allValues, firstPositional } from './args.mjs';
import { errorMessage } from './errors.mjs';
import { readSnapshot } from './snapshot.mjs';
import { help } from './usage.mjs';
import { halt, handleFatal, installFatalHandler } from './fatal.mjs';

installFatalHandler();

/**
 * @typedef {import('./types.mjs').CommandSpec} CommandSpec
 */

const SRC = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(SRC, '..', 'bin');

/** @type {Record<string, CommandSpec>} */
const COMMANDS = {
  java: {
    module: 'oddone.mjs',
    arg: '<java-source-dir>',
    descKey: 'cmdJava',
    options: '--minsup 3 --minconf 0.6 --maxviol 4 --top 10 --only name1,name2',
  },
  deps: {
    module: 'deps.mjs',
    arg: '<java-source-dir>',
    descKey: 'cmdDeps',
    options: '--minvia 5 --maxodd 3 --top 10',
  },
  pom: {
    module: 'pom.mjs',
    arg: '--pom <pom.xml> --tree <deptree.txt> [...]',
    descKey: 'cmdPom',
    options: null,
  },
  sql: {
    module: 'sql.mjs',
    arg: '<migrations-dir>',
    descKey: 'cmdSql',
    options: '--minconv 3',
  },
  js: {
    module: 'js.mjs',
    arg: '<web-project-dir>',
    descKey: 'cmdJs',
    options: '--top 20 --include-tests',
  },
  diff: {
    module: null,
    arg: '<previous.json> <current.json>',
    descKey: 'cmdDiff',
    options: '--all (also show unchanged findings)',
  },
  rank: {
    module: null,
    arg: '<snapshot.json> [more.json...]',
    descKey: 'cmdRank',
    options: '--top 20  --age <repo-dir>  --stability  (both OFF by default)',
  },
  init: {
    module: null,
    arg: '[dir] [--dry-run] [--force]',
    descKey: 'cmdInit',
    options: '--dry-run --force',
  },
};

/**
 * @param {number} [code]
 * @returns {never}
 */
const usage = (code = 0) => help(COMMANDS, code);

const [cmd, ...rawRest] = process.argv.slice(2);
const quiet = rawRest.includes('--quiet') || rawRest.includes('-q');
const rest = rawRest.filter((a) => a !== '--quiet' && a !== '-q');

if (cmd === '--mcp' || cmd === 'mcp') {
  try {
    const { startMcpServer } = await import(pathToFileURL(path.join(SRC, 'mcp.mjs')).href);
    await new Promise((resolve) => {
      const rl = startMcpServer(process.stdin, process.stdout);
      rl.on('close', resolve);
    });
    process.exit(0);
  } catch (err) {
    handleFatal(err);
    halt(typeof process.exitCode === 'number' && process.exitCode !== 0 ? process.exitCode : 2);
  }
}
if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') usage(0);
if (cmd === '--version' || cmd === '-v') {
  const { createRequire } = await import('node:module');
  console.log(createRequire(import.meta.url)('../package.json').version);
  process.exit(0);
}
if (cmd === 'init') {
  try {
    const { runInit } = await import(pathToFileURL(path.join(SRC, 'init.mjs')).href);
    process.exit(runInit(rest));
  } catch (err) {
    handleFatal(err);
    halt(typeof process.exitCode === 'number' && process.exitCode !== 0 ? process.exitCode : 2);
  }
}
const spec = COMMANDS[cmd];
if (!spec) {
  console.error(t('unknownCommand', cmd));
  console.error('');
  usage(2);
}
if (rest.length === 0) {
  console.error(t('inputMissingArg', cmd + ' ' + spec.arg));
  halt(2);
}

if (cmd === 'diff') {
  const { readSnapshot, printDiff } = await import(
    pathToFileURL(path.join(SRC, 'snapshot.mjs')).href);
  // --lang consumes the next token, the same way --top does in the rank command
  /** @type {string[]} */
  const files = [];
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === undefined) continue;
    if (token === '--lang') { i++; continue; }
    if (token.startsWith('--')) continue;
    files.push(token);
  }
  if (files.length !== 2 || files[0] === undefined || files[1] === undefined) {
    console.error(t('diffNeedsTwo'));
    halt(2);
  }
  const d = printDiff(readSnapshot(files[0]), readSnapshot(files[1]),
    { showUnchanged: rest.includes('--all') });
  // The exit code carries information for CI: 1 = there are new findings.
  process.exit(d.added.length ? 1 : 0);
}

if (cmd === 'rank') {
  /** @param {string} f */
  const mod = f => pathToFileURL(path.join(SRC, f)).href;
  const { printRanking } = await import(mod('rank.mjs'));
  // Flags that take a value consume the next token — without this, `--top 8`
  // puts "8" on the file list.
  const VALUE_FLAGS = new Set(['--top', '--age', '--lang']);
  /** @type {string[]} */
  const files = [];
  let top = 20;
  /** @type {string | null} */
  let ageDir = null;
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === undefined) continue;
    if (VALUE_FLAGS.has(token)) {
      const next = rest[i + 1];
      if (token === '--top' && next !== undefined) top = +next;
      if (token === '--age' && next !== undefined) ageDir = next;
      i++; continue;
    }
    if (token.startsWith('--')) continue;
    files.push(token);
  }
  if (files.length === 0) {
    console.error(t('rankNeedsOne'));
    halt(2);
  }
  await printRanking(files.map(readSnapshot), { top, ageDir, stability: rest.includes('--stability') });
  process.exit(0);
}

// INPUT VALIDATION — one place for every detector, before anything runs.
// Without it a non-existent path produces a raw ENOENT with a stack trace,
// which looks like the tool crashed when in fact somebody mistyped a path.
{
  /** @param {string} f */
  const mod = f => pathToFileURL(path.join(SRC, f)).href;
  const { requireDirectory, requireFile } = await import(mod('input.mjs'));

  if (cmd === 'pom') {
    requireFile(valueOf(rest, 'pom'), '--pom <pom.xml>');
    const trees = allValues(rest, 'tree');
    if (trees.length === 0) requireFile(null, '--tree <deptree.txt>');
    for (const tr of trees) requireFile(tr, '--tree');
  } else {
    requireDirectory(firstPositional(rest), spec.arg);
  }
}

const format = String(valueOf(rest, 'format', 'text') ?? 'text').toLowerCase();
const sarifFile = valueOf(rest, 'sarif');
if (format !== 'text' && format !== 'json' && format !== 'sarif' && format !== 'github') {
  console.error(t('unknownFormat', format, 'text, json, sarif, github'));
  halt(2);
}

if (format === 'sarif' || format === 'json' || format === 'github' || sarifFile) {
  const { buildSarif, notesFromDetectorStdout } = await import(pathToFileURL(path.join(SRC, 'sarif.mjs')).href);
  /** @type {string[]} */
  const cleaned = [];
  /** @type {string | null} */
  let userJson = null;
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === undefined) continue;
    if (token === '--format' || token === '--sarif') { i++; continue; }
    if (token === '--json') {
      const next = rest[i + 1];
      userJson = next === undefined ? null : next;
      i++;
      continue;
    }
    cleaned.push(token);
  }
  const detectorModule = spec.module;
  if (!detectorModule) {
    console.error(t('unknownCommand', cmd));
    halt(2);
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-fmt-'));
  const snapPath = userJson ? path.resolve(userJson) : path.join(tmpDir, 'snap.json');
  /** @param {string} p */
  const fileHash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  let beforeHash = null;
  try {
    if (fs.existsSync(snapPath) && fs.statSync(snapPath).isFile()) {
      beforeHash = fileHash(snapPath);
    }
  } catch { beforeHash = null; }

  let child;
  let snap = null;
  let readError = null;
  let stale = false;
  try {
    child = spawnSync(process.execPath, [path.join(BIN, 'run-detector.mjs'), detectorModule, ...cleaned, '--json', snapPath], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (!child.error && !child.signal && child.status !== 2) {
      try {
        if (fs.existsSync(snapPath) && fs.statSync(snapPath).isFile()) {
          const raw = fs.readFileSync(snapPath);
          const afterHash = crypto.createHash('sha256').update(raw).digest('hex');
          // createdAt changes on every successful rewrite, so an unchanged hash
          // means the detector never replaced the previous snapshot.
          if (beforeHash && afterHash === beforeHash) {
            stale = true;
          } else {
            snap = readSnapshot(snapPath);
          }
        }
      } catch (readErr) {
        readError = readErr;
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (readError) {
    console.error(t('snapshotReadError', snapPath, errorMessage(readError)));
    halt(2);
  }
  if (stale) {
    if (child && child.stderr) process.stderr.write(child.stderr);
    console.error(t('snapshotStaleError', snapPath));
    halt(2);
  }

  if (child.error || child.signal || child.status === 2 || !snap) {
    if (child.error) console.error(child.error.message);
    else if (child.signal) console.error(t('detectorSignalError', child.signal));
    else if (child.stderr) process.stderr.write(child.stderr);
    else if (child.stdout) process.stderr.write(child.stdout);
    halt(child.status === 2 || child.error || child.signal || !snap ? 2 : (child.status ?? 2));
  }

  if (child.stderr) process.stderr.write(child.stderr);

  const sarifDoc = (format === 'sarif' || format === 'github' || sarifFile)
    ? buildSarif(snap, { baseDir: process.cwd(), notifications: notesFromDetectorStdout(child.stdout) })
    : null;
  if (sarifFile && sarifDoc) {
    try {
      fs.mkdirSync(path.dirname(path.resolve(sarifFile)), { recursive: true });
      fs.writeFileSync(path.resolve(sarifFile), JSON.stringify(sarifDoc, null, 2) + '\n', 'utf8');
    } catch (writeErr) {
      console.error(t('sarifWriteError', sarifFile, errorMessage(writeErr)));
      halt(2);
    }
  }
  let out = '';
  if (format === 'sarif' && sarifDoc) {
    out = JSON.stringify(sarifDoc, null, 2) + '\n';
  } else if (format === 'json') {
    out = JSON.stringify(snap, null, 2) + '\n';
  } else if (format === 'github' && sarifDoc) {
    const { formatGithubAnnotations } = await import(pathToFileURL(path.join(SRC, 'github.mjs')).href);
    out = formatGithubAnnotations(sarifDoc);
  } else if (!userJson) {
    // Injected --json would add a saved-run line for a temp file that is already gone.
    const textRun = spawnSync(process.execPath, [path.join(BIN, 'run-detector.mjs'), detectorModule, ...cleaned], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    out = quiet ? '' : (textRun.stdout || '');
  } else {
    out = quiet ? '' : (child.stdout || '');
  }
  const exitCode = child.status ?? 0;
  process.stdout.write(out, () => process.exit(exitCode));
  await new Promise(() => {});
}

// The detectors read process.argv.slice(2) — we swap it so they behave as if
// they had been started directly.
if (quiet) {
  const quietModule = spec.module;
  if (!quietModule) {
    console.error(t('unknownCommand', cmd));
    halt(2);
  }
  const textRun = spawnSync(process.execPath, [path.join(BIN, 'run-detector.mjs'), quietModule, ...rest], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (textRun.stderr) process.stderr.write(textRun.stderr);
  const quietStatus = textRun.status ?? 2;
  if (quietStatus === 2) halt(2);
  process.exit(quietStatus);
}
const runModule = spec.module;
if (!runModule) {
  console.error(t('unknownCommand', cmd));
  halt(2);
}
const argv0 = process.argv[0] ?? 'node';
process.argv = [argv0, path.join(SRC, runModule), ...rest];
try {
  await import(pathToFileURL(path.join(SRC, runModule)).href);
} catch (err) {
  handleFatal(err);
}
