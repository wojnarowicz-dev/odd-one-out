#!/usr/bin/env node
// Thin entry: only node:* imports at top level. A missing package then fails
// inside try/catch instead of Node's default exit 1 with a raw stack.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * @param {unknown} err
 * @returns {string}
 */
function missingName(err) {
  const msg = err instanceof Error ? err.message : String(err);
  const pkg = msg.match(/Cannot find package '([^']+)'/);
  if (pkg && pkg[1]) return pkg[1];
  const mod = msg.match(/Cannot find module '([^']+)'/);
  if (mod && mod[1]) return mod[1];
  return 'unknown';
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isMissing(err) {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = /** @type {{ code?: unknown }} */ (err).code;
    if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /Cannot find package '/.test(msg) || /Cannot find module '/.test(msg);
}

/**
 * @param {unknown} err
 */
function report(err) {
  if (isMissing(err)) {
    process.stderr.write('odd-one-out: missing dependency (' + missingName(err) + '). Run: npm ci\n');
  } else {
    const raw = err instanceof Error ? (err.message.split(/\r?\n/)[0] || 'unknown error') : String(err);
    const ascii = raw.replace(/[^\x20-\x7E]/g, '?');
    process.stderr.write('odd-one-out: internal error: ' + ascii + '\n');
  }
  if (process.env.DEBUG === '1' || process.argv.includes('--debug')) {
    process.stderr.write((err instanceof Error && err.stack ? err.stack : String(err)) + '\n');
  }
  process.exitCode = 2;
}

try {
  await import(pathToFileURL(path.join(HERE, '..', 'src', 'cli.mjs')).href);
} catch (err) {
  if (err && typeof err === 'object' && 'code' in err
    && /** @type {{ code?: unknown }} */ (err).code === 'OOO_HALT') {
    const haltCode = /** @type {{ exitCode?: unknown }} */ (err).exitCode;
    process.exitCode = typeof haltCode === 'number' ? haltCode : 2;
  } else {
    report(err);
  }
}
