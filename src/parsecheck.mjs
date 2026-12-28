// odd-one-out — a diagnostic: does the Java grammar parse these files cleanly?
//
// Not wired into the CLI; run it directly when a detector reports parse errors
// and you want to see where they are:
//     node src/parsecheck.mjs Foo.java Bar.java
//
// It goes through the shared parser (src/parser.mjs). It used to load the wasm
// grammar from a path relative to the CURRENT WORKING DIRECTORY — the exact
// defect already fixed in parser.mjs, left behind here in the one file nothing
// imports. Two places doing the same thing, one fixed and one not, is the very
// deviation this tool looks for.
import fs from 'node:fs';
import { javaParser } from './parser.mjs';
import { readSource, wasUnreadable } from './input.mjs';

const p = await javaParser();
let unread = 0;

for (const f of process.argv.slice(2)) {
  const src = readSource(f);
  if (wasUnreadable(f)) {
    console.log('=== ' + f.split(/[\\/]/).pop() + '  unreadable');
    unread++;
    continue;
  }
  const t = p.parse(src);
  /** @type {import('web-tree-sitter').Node[]} */
  const errs = [];
  /**
   * @param {import('web-tree-sitter').Node | null} n
   */
  const w = n => {
    if (!n) return;
    if (n.type === 'ERROR' || n.isMissing) errs.push(n);
    for (let i = 0; i < n.childCount; i++) w(n.child(i));
  };
  if (!t) {
    console.log('=== ' + f.split(/[\\/]/).pop() + '  errors=1');
    continue;
  }
  w(t.rootNode);
  console.log('=== ' + f.split(/[\\/]/).pop() + '  errors=' + errs.length);
  for (const e of errs.slice(0, 3)) {
    console.log('  line ' + (e.startPosition.row + 1) + ' [' + (e.isMissing ? 'MISSING ' + e.type : 'ERROR') + ']');
    console.log('    ' + src.slice(e.startIndex, Math.min(e.endIndex, e.startIndex + 120)).replace(/\n/g, ' | '));
  }
}

// NOT process.exit(2). The wasm parser is already loaded and holds handles;
// forcing exit under them can abort on Windows. Setting the code lets the
// process finish with status 2, which is the same contract snapshot.mjs uses.
if (unread) process.exitCode = 2;
