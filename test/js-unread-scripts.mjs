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
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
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

  const defaults = run(writeProject('defaults', {
    'page.html': `<!doctype html>
<html><body>
<script>
  const { drop: remove = fallback } = obj;
  remove();
</script>
</body></html>
`,
  }));
  assert.match(defaults.out, /ORPHANS=0/);
  assert.equal(defaults.status, 0);
  console.log('  PASS  a renamed destructure with a default counts as defined, exit 0');

  const parent = run(writeProject('parent', {
    'app.js': 'function known() {}\n',
    'pages/page.html': `<!doctype html>
<html><body>
<script src="../app.js"></script>
<script>
  missingName();
</script>
</body></html>
`,
  }));
  assert.match(parent.out, /ORPHANS=1/);
  assert.equal(parent.status, 1);
  console.log('  PASS  a parent-relative local script that was read still reports a missing name, exit 1');

  const jsonSrc = run(writeProject('json-src', {
    'data.json': '{"x":1}\n',
    'page.html': `<!doctype html>
<html><body>
<script type="application/json" src="data.json"></script>
<script>
  missingName();
</script>
</body></html>
`,
  }));
  assert.match(jsonSrc.out, /ORPHANS=1/);
  assert.equal(jsonSrc.status, 1);
  console.log('  PASS  a non-JavaScript script src does not hide a missing name, exit 1');

  const legacy = run(writeProject('legacy-mime', {
    'app.js': 'function fromLegacy() {}\n',
    'page.html': `<!doctype html>
<html><body>
<script type="application/x-javascript" src="app.js"></script>
<script>
  fromLegacy();
</script>
</body></html>
`,
  }));
  assert.match(legacy.out, /ORPHANS=0/);
  assert.equal(legacy.status, 0);
  console.log('  PASS  a legacy JavaScript MIME type still exposes names from the file, exit 0');

  const suffix = run(writeProject('suffix', {
    'aaa/app.js': 'function other() {}\n',
    'zzz/app.js': 'function needed() {}\n',
    'page.html': `<!doctype html>
<html><body>
<script src="/app.js"></script>
<script>
  needed();
</script>
</body></html>
`,
  }));
  assert.match(suffix.out, /ORPHANS=0/);
  assert.equal(suffix.status, 0);
  console.log('  PASS  a root-relative src keeps names from every matching file, exit 0');

  const dataType = run(writeProject('data-type', {
    'app.js': 'function fromData() {}\n',
    'page.html': `<!doctype html>
<html><body>
<script data-type="application/json" src="app.js"></script>
<script>
  fromData();
</script>
</body></html>
`,
  }));
  assert.match(dataType.out, /ORPHANS=0/);
  assert.equal(dataType.status, 0);
  console.log('  PASS  data-type is not treated as the script type, exit 0');

  const unquoted = run(writeProject('unquoted-type', {
    'data.json': '{"x":1}\n',
    'page.html': `<!doctype html>
<html><body>
<script type=application/json src="data.json"></script>
<script>
  missingName();
</script>
</body></html>
`,
  }));
  assert.match(unquoted.out, /ORPHANS=1/);
  assert.equal(unquoted.status, 1);
  console.log('  PASS  an unquoted non-JavaScript type does not hide a missing name, exit 1');

  const boundary = run(writeProject('suffix-boundary', {
    'aaa/app.js': 'function needed() {}\n',
    'notapp.js': 'function other() {}\n',
    'page.html': `<!doctype html>
<html><body>
<script src="/app.js"></script>
<script>
  other();
</script>
</body></html>
`,
  }));
  assert.match(boundary.out, /ORPHANS=1/);
  assert.equal(boundary.status, 1);
  console.log('  PASS  a suffix match requires a path boundary, exit 1');

  const afterQuote = run(writeProject('attr-after-quote', {
    'page.html': `<!doctype html>
<html><body>
<script type="text/javascript"src="https://cdn.example.com/lib.js"></script>
<script>
  fromCdn();
</script>
</body></html>
`,
  }));
  assert.match(afterQuote.out, /NOT JUDGED=1/);
  assert.match(afterQuote.out, /actionable=0/);
  assert.equal(afterQuote.status, 0);
  console.log('  PASS  a src after a closing quote still marks the page unread, exit 0');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
