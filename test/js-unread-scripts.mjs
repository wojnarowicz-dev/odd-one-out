// odd-one-out — js: names on a page whose scripts were not all read.
//
// A page that loads a CDN or a server-generated script may get any name from
// it. Reporting every such call as an orphan is noise. Those calls are listed
// as not judged and counted as notApplicable. A page whose scripts were all
// found still reports a missing name. Destructured names and default imports
// count as defined.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'odd-one-out.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-js-unread-'));

function writeProject(name, files) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}

function run(dir) {
  const r = spawnSync(process.execPath, [CLI, 'js', dir, '--lang', 'en'], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout || '' };
}

console.log('odd-one-out — js unread scripts');
try {
  const cdn = run(writeProject('cdn', {
    'page.html': `<!doctype html>
<html><body>
<script src="https://cdn.example.com/lib.js"></script>
<script>
  fromCdn();
</script>
</body></html>
`,
  }));
  assert.match(cdn.out, /NOT JUDGED=1/);
  assert.match(cdn.out, /actionable=0/);
  assert.match(cdn.out, /notApplicable=1/);
  assert.equal(cdn.status, 0);
  console.log('  PASS  a CDN script leaves the call not judged, exit 0');

  const local = run(writeProject('local', {
    'app.js': 'function known() {}\n',
    'page.html': `<!doctype html>
<html><body>
<script src="app.js"></script>
<script>
  missingName();
</script>
</body></html>
`,
  }));
  assert.match(local.out, /ORPHANS=1/);
  assert.equal(local.status, 1);
  console.log('  PASS  a local script that was read still reports a missing name, exit 1');

  const inline = run(writeProject('inline', {
    'page.html': `<!doctype html>
<html><body>
<script>
  missingName();
</script>
</body></html>
`,
  }));
  assert.match(inline.out, /ORPHANS=1/);
  assert.equal(inline.status, 1);
  console.log('  PASS  an inline-only page still reports a missing name, exit 1');

  const bindings = run(writeProject('bindings', {
    'page.html': `<!doctype html>
<html><body>
<script>
  const { save, drop: remove } = api;
  import render, { list } from './mod.js';
  save();
  remove();
  render();
  list();
</script>
</body></html>
`,
  }));
  assert.match(bindings.out, /ORPHANS=0/);
  assert.equal(bindings.status, 0);
  console.log('  PASS  destructured names and a default import count as defined, exit 0');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
