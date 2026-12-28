#!/usr/bin/env node
// Help text lives in src/usage.mjs. This stub stays node:* only so a broken
// install cannot fail during static ESM linking of the bin folder.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

try {
  await import(pathToFileURL(path.join(HERE, '..', 'src', 'usage.mjs')).href);
} catch (err) {
  process.stderr.write('odd-one-out: internal error: loading help\n');
  if (process.env.DEBUG === '1' || process.argv.includes('--debug')) {
    process.stderr.write((err instanceof Error && err.stack ? err.stack : String(err)) + '\n');
  }
  process.exitCode = 2;
}
