// odd-one-out — `init` writes a workflow, and only when asked.
//
// The command inspects a project and emits a GitHub Actions file. A dry run
// that still writes, or a write that silently replaces an existing workflow,
// would be worse than having no init at all. These checks run the CLI in a
// temporary directory so a failure cannot touch this repository.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const COMMAND = path.join(ROOT, 'commands', 'odd-one-out-init.md');
const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';
const WORKFLOW_REL = path.join('.github', 'workflows', 'odd-one-out.yml');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-init-'));

function run(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
  });
  return {
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    out: (r.stdout || '') + (r.stderr || ''),
  };
}

function makeProject(name) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'page.html'),
    '<script>function save() {} save();</script>\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'src', 'main', 'java'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main', 'java', 'App.java'),
    'class App {}\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'supabase', 'migrations'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'supabase', 'migrations', '0001_init.sql'),
    'select 1;\n', 'utf8');
  return dir;
}

function workflowPath(dir) {
  return path.join(dir, WORKFLOW_REL);
}

function assertPinnedWorkflow(yaml, label) {
  assert.match(yaml, /permissions:/, label + ': generated YAML must declare permissions');
  assert.match(yaml, /contents:\s*read/, label + ': generated YAML must keep contents: read');
  assert.ok(yaml.includes(CHECKOUT_SHA),
    label + ': generated YAML must pin actions/checkout to ' + CHECKOUT_SHA);
  assert.ok(yaml.includes(SETUP_NODE_SHA),
    label + ': generated YAML must pin actions/setup-node to ' + SETUP_NODE_SHA);
  assert.ok(yaml.includes('wojnarowicz-dev/odd-one-out@master'),
    label + ': generated YAML must run the pinned-checkout Action, not an unpinned package download');
  assert.equal(yaml.includes('npx '), false,
    label + ': generated YAML must not invoke npx');
  assert.equal(CHECKOUT_SHA.length, 40);
  assert.equal(SETUP_NODE_SHA.length, 40);
}

console.log('odd-one-out — init');

try {
  {
    const dir = makeProject('dry-run');
    const dest = workflowPath(dir);
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, '--dry-run must exit 0, got ' + r.status + '\n' + r.out);
    assert.equal(fs.existsSync(dest), false, '--dry-run must not write ' + WORKFLOW_REL);
    assert.equal(fs.existsSync(path.join(dir, '.github')), false,
      '--dry-run must not create .github');
    assertPinnedWorkflow(r.stdout, '--dry-run');
    console.log('  PASS  --dry-run prints pinned YAML and writes nothing');
  }

  {
    const dir = makeProject('fresh');
    const dest = workflowPath(dir);
    const r = run(['init', '--lang', 'en'], dir);
    assert.equal(r.status, 0, 'fresh init must exit 0, got ' + r.status + '\n' + r.out);
    assert.ok(fs.existsSync(dest), 'fresh init must write ' + dest);
    const yaml = fs.readFileSync(dest, 'utf8');
    assertPinnedWorkflow(yaml, 'fresh write');
    assert.match(yaml, /js\b/, 'a project with HTML/JS must scan js');
    console.log('  PASS  fresh init writes the workflow in a temp directory');
  }

  {
    const dir = makeProject('refuse');
    const dest = workflowPath(dir);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const sentinel = 'name: keep-me\n';
    fs.writeFileSync(dest, sentinel, 'utf8');
    const r = run(['init', '--lang', 'en'], dir);
    assert.notEqual(r.status, 0, 'init must refuse to overwrite without --force');
    assert.equal(fs.readFileSync(dest, 'utf8'), sentinel,
      'refused init must leave the existing workflow unchanged');
    assert.match(r.out, /--force/,
      'the refusal must tell the user that --force overwrites');
    console.log('  PASS  existing workflow is refused without --force');
  }

  {
    const dir = makeProject('force');
    const dest = workflowPath(dir);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, 'name: replace-me\n', 'utf8');
    const r = run(['init', '--force', '--lang', 'en'], dir);
    assert.equal(r.status, 0, '--force must exit 0, got ' + r.status + '\n' + r.out);
    const yaml = fs.readFileSync(dest, 'utf8');
    assert.notEqual(yaml, 'name: replace-me\n', '--force must overwrite the existing workflow');
    assertPinnedWorkflow(yaml, '--force');
    console.log('  PASS  --force overwrites the existing workflow');
  }

  {
    assert.ok(fs.existsSync(COMMAND), 'commands/odd-one-out-init.md must exist');
    const command = fs.readFileSync(COMMAND, 'utf8');
    assert.ok(command.trim().length > 0, 'commands/odd-one-out-init.md must be non-empty');
    assert.match(command,
      /node "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/odd-one-out\.mjs" init --dry-run/,
      'the slash command must preview with the bundled CLI');
    assert.equal(command.includes('npx'), false,
      'commands/odd-one-out-init.md must not mention npx');
    assert.match(command, /confirm/i,
      'the slash command must write the workflow only after the user confirms');
    assert.match(command, /<target>\/\.github\/workflows\/odd-one-out\.yml/,
      'the slash command must name the workflow under the chosen target path');
    console.log('  PASS  commands/odd-one-out-init.md runs the bundled CLI with zero npx');
  }

  {
    const dir = path.join(TMP, 'html-only');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'page.html'),
      '<script>function save() {} save();</script>\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/);
    assert.doesNotMatch(r.stdout, /detector: deps/,
      'HTML-only projects must not get a deps scan');
    console.log('  PASS  HTML-only layout scans js and skips deps');
  }

  {
    const dir = path.join(TMP, 'jsx-only');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'App.jsx'), 'export default function App() {}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'package.json'), '{}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /detector: js/,
      '.jsx and package.json are not read by the js detector');
    assert.doesNotMatch(r.stdout, /detector: deps/);
    console.log('  PASS  unread JS inputs do not enable js or deps');
  }

  {
    const dir = path.join(TMP, 'empty-java');
    fs.mkdirSync(path.join(dir, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'page.html'), '<p>ok</p>\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /detector: java/,
      'an empty src/main/java must not enable the java scan');
    console.log('  PASS  empty Java source directory does not enable java');
  }

  {
    const dir = path.join(TMP, 'nested-sql');
    fs.mkdirSync(path.join(dir, 'db', 'migrate'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'db', 'migrate', '001.sql'), 'select 1;\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: sql/);
    assert.match(r.stdout, /path: db\/migrate/);
    console.log('  PASS  nested SQL is scanned in the directory that holds the files');
  }

  {
    const dir = path.join(TMP, 'empty-sql');
    fs.mkdirSync(path.join(dir, 'supabase', 'migrations'), { recursive: true });
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /detector: sql/,
      'an empty migrations directory must not enable sql');
    console.log('  PASS  empty migrations directory does not enable sql');
  }

  {
    const dir = path.join(TMP, 'java-tests-only');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'AppTest.java'), 'class AppTest {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /detector: java/,
      'default-excluded *Test.java files must not enable java');
    console.log('  PASS  default Java test excludes are honoured');
  }

  {
    const dir = path.join(TMP, 'symlink-write');
    const outside = path.join(TMP, 'outside-github');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(dir, 'page.html'), '<p>ok</p>\n', 'utf8');
    let linked = false;
    try {
      fs.symlinkSync(outside, path.join(dir, '.github'));
      linked = true;
    } catch (err) {
      console.log('  SKIP  symlink write refusal (' + (err && err.code ? err.code : err) + ')');
    }
    if (linked) {
      const r = run(['init', '--lang', 'en'], dir);
      assert.notEqual(r.status, 0, 'init must refuse to write through a symlinked .github');
      assert.equal(fs.existsSync(path.join(outside, 'workflows', 'odd-one-out.yml')), false,
        'init must not create a workflow outside the project');
      console.log('  PASS  write refuses a symlinked .github directory');
    }
  }

  {
    const parent = path.join(TMP, 'build');
    const dir = path.join(parent, 'ancestor-build');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'page.html'),
      '<script>function save() {} save();</script>\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'an ancestor directory named build must not hide readable sources');
    console.log('  PASS  ancestor build directory does not exclude the project');
  }

  {
    const dir = path.join(TMP, 'relative-exclude');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ exclude: ['secret.js'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'secret.js'), 'function hidden() {}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'page.html'),
      '<script>function save() {} save();</script>\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'a relative custom exclude must not hide other readable sources');
    const only = path.join(TMP, 'relative-exclude-only');
    fs.mkdirSync(only, { recursive: true });
    fs.writeFileSync(path.join(only, '.odd-one-out.json'),
      JSON.stringify({ exclude: ['secret.js'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(only, 'secret.js'), 'function hidden() {}\n', 'utf8');
    const skipped = run(['init', '--dry-run', '--lang', 'en'], only);
    assert.equal(skipped.status, 0, skipped.out);
    assert.doesNotMatch(skipped.stdout, /detector: js/,
      'a relative custom exclude must hide the file the CI scan will skip');
    assert.doesNotMatch(skipped.stdout, /detector: deps/);
    console.log('  PASS  relative custom excludes match detector paths');
  }

  {
    const dir = path.join(TMP, 'scan-dir-config');
    fs.mkdirSync(path.join(dir, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'main', 'java', 'AppTest.java'),
      'class AppTest {}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src', 'main', 'java', '.odd-one-out.json'),
      JSON.stringify({ excludeDefaults: false }) + '\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: java/,
      'java must load .odd-one-out.json from the scan directory first');
    assert.match(r.stdout, /path: src\/main\/java/);
    console.log('  PASS  scan-directory config is honoured for java');
  }

  {
    const dir = path.join(TMP, 'defaults-off-dist');
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ excludeDefaults: false }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'dist', 'app.js'), 'function boot() {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'excludeDefaults: false must let init see sources under dist');
    assert.match(r.stdout, /detector: deps/);
    console.log('  PASS  excludeDefaults false reads sources under dist');
  }

  {
    const dir = path.join(TMP, 'deep-source');
    let nest = dir;
    for (let i = 0; i < 13; i++) nest = path.join(nest, 'd' + i);
    fs.mkdirSync(nest, { recursive: true });
    fs.writeFileSync(path.join(nest, 'page.html'),
      '<script>function save() {} save();</script>\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'sources deeper than twelve directories must still enable js');
    console.log('  PASS  walk has no depth cap that hides readable sources');
  }

  {
    const dir = path.join(TMP, 'github-file');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'page.html'), '<p>ok</p>\n', 'utf8');
    fs.writeFileSync(path.join(dir, '.github'), 'not a directory\n', 'utf8');
    const r = run(['init', '--lang', 'en'], dir);
    assert.equal(r.status, 2, 'a file at .github must exit 2, got ' + r.status + '\n' + r.out);
    assert.match(r.out, /Could not write/,
      'a blocked destination must report a write failure');
    assert.equal(r.out.includes('    at '), false,
      'a blocked destination must not crash with an uncaught stack');
    console.log('  PASS  .github as a file exits 2 without crashing');
  }

  {
    const dir = path.join(TMP, 'node-modules-only');
    fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'index.js'),
      'function hidden() {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.stdout, /detector: js/,
      'default-excluded node_modules sources must not enable js');
    assert.doesNotMatch(r.stdout, /detector: deps/);
    console.log('  PASS  default excludes skip node_modules sources');
  }

  {
    const dir = path.join(TMP, 'node-modules-defaults-off');
    fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ excludeDefaults: false }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'index.js'),
      'function boot() {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'excludeDefaults: false must let init see sources under node_modules');
    console.log('  PASS  excludeDefaults false reads sources under node_modules');
  }

  {
    const dir = path.join(TMP, 'src-star-exclude');
    fs.mkdirSync(path.join(dir, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ exclude: ['src/*'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src', 'main', 'java', 'App.java'),
      'class App {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: java/,
      'java starting at src/main/java must still see sources when src/* is excluded');
    assert.match(r.stdout, /path: src\/main\/java/);
    console.log('  PASS  src/* exclude does not hide a src/main/java scan');
  }

  {
    const dir = path.join(TMP, 'db-star-exclude');
    fs.mkdirSync(path.join(dir, 'db', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ exclude: ['db/*'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'db', 'migrations', '001.sql'),
      'select 1;\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: sql/,
      'sql reads top-level files in db/migrations even when db/* is excluded');
    assert.match(r.stdout, /path: db\/migrations/);
    console.log('  PASS  db/* exclude does not hide nested SQL files');
  }

  {
    const dir = path.join(TMP, 'nested-sql-config');
    fs.mkdirSync(path.join(dir, 'generated', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'generated', 'migrations', '.odd-one-out.json'),
      JSON.stringify({ excludeDefaults: false }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'generated', 'migrations', '001.sql'),
      'select 1;\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: sql/,
      'a scan-directory config under a default-excluded tree must still enable sql');
    assert.match(r.stdout, /path: generated\/migrations/);
    console.log('  PASS  nested SQL config under generated is honoured');
  }

  {
    const dir = path.join(TMP, 'sql-real-name');
    fs.mkdirSync(path.join(dir, 'hidden'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.odd-one-out.json'),
      JSON.stringify({ exclude: ['hidden', '**/x.sql'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'hidden', '001.sql'), 'select 1;\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: sql/,
      'sql discovery must use the real migration file name, not a placeholder');
    assert.match(r.stdout, /path: hidden/);
    console.log('  PASS  SQL discovery uses real file names under an excluded directory');
  }

  {
    const dir = path.join(TMP, 'java-src-js');
    fs.mkdirSync(path.join(dir, 'src', 'main', 'java', 'web'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'main', 'java', '.odd-one-out.json'),
      JSON.stringify({ exclude: ['src/main/java/web'] }) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'src', 'main', 'java', 'web', 'app.js'),
      'function boot() {}\n', 'utf8');
    const r = run(['init', '--dry-run', '--lang', 'en'], dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: js/,
      'a root js scan must still see sources that only the java scan config excludes');
    console.log('  PASS  java scan excludes do not hide a root js source');
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
