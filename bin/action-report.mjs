#!/usr/bin/env node
// Thin entry: only node:* imports at top level.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

try {
  await import(pathToFileURL(path.join(HERE, '..', 'src', 'action-report.mjs')).href);
} catch (err) {
  if (err && typeof err === 'object' && 'code' in err
    && /** @type {{ code?: unknown }} */ (err).code === 'OOO_HALT') {
    const haltCode = /** @type {{ exitCode?: unknown }} */ (err).exitCode;
    process.exitCode = typeof haltCode === 'number' ? haltCode : 2;
  } else {
    const msg = err instanceof Error ? err.message : String(err);
    const first = msg.split(/\r?\n/)[0] || 'unknown error';
    process.stderr.write('odd-one-out: internal error: ' + first.replace(/[^\x20-\x7E]/g, '?') + '\n');
    if (process.env.DEBUG === '1' || process.argv.includes('--debug')) {
      process.stderr.write((err instanceof Error && err.stack ? err.stack : String(err)) + '\n');
    }
    process.exitCode = 2;
  }
}
