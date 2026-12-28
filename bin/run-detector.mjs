#!/usr/bin/env node
// Child-process entry: node:* imports only, then a dynamic load of the detector.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const moduleName = process.argv[2];
const rest = process.argv.slice(3);

/**
 * @param {unknown} err
 */
function report(err) {
  const msg = err instanceof Error ? err.message : String(err);
  const pkg = msg.match(/Cannot find package '([^']+)'/);
  const mod = msg.match(/Cannot find module '([^']+)'/);
  const missing = (err && typeof err === 'object' && 'code' in err
    && (/** @type {{ code?: unknown }} */ (err).code === 'ERR_MODULE_NOT_FOUND'
      || /** @type {{ code?: unknown }} */ (err).code === 'MODULE_NOT_FOUND'))
    || /Cannot find package '/.test(msg) || /Cannot find module '/.test(msg);
  if (missing) {
    const name = (pkg && pkg[1]) || (mod && mod[1]) || 'unknown';
    process.stderr.write('odd-one-out: missing dependency (' + name + '). Run: npm ci\n');
  } else {
    const first = (msg.split(/\r?\n/)[0] || 'unknown error').replace(/[^\x20-\x7E]/g, '?');
    process.stderr.write('odd-one-out: internal error: ' + first + '\n');
  }
  if (process.env.DEBUG === '1' || process.argv.includes('--debug')) {
    process.stderr.write((err instanceof Error && err.stack ? err.stack : String(err)) + '\n');
  }
  process.exitCode = 2;
}

if (!moduleName) {
  process.exitCode = 2;
} else {
  const detector = path.join(HERE, '..', 'src', moduleName);
  const argv0 = process.argv[0] ?? 'node';
  process.argv = [argv0, detector, ...rest];
  try {
    await import(pathToFileURL(detector).href);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err
      && /** @type {{ code?: unknown }} */ (err).code === 'OOO_HALT') {
      const haltCode = /** @type {{ exitCode?: unknown }} */ (err).exitCode;
      process.exitCode = typeof haltCode === 'number' ? haltCode : 2;
    } else {
      report(err);
    }
  }
}
