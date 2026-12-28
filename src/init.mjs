// odd-one-out — optional `init`: inspect a project, write a CI workflow.
//
// WHY THIS IS OPTIONAL AND NEVER RUNS ON INSTALL. A scan reads files. Init
// writes one. Doing that from `npm install` would surprise every consumer, so
// the command exists only when somebody types it.
//
// THE INSPECT STEP IS READ-ONLY. Layout detection walks the tree and records
// which detectors have something to read. It does not create `.github/` and
// it does not touch an existing workflow. `--dry-run` stops after printing
// the YAML. A write happens only after that, and only when the destination
// is missing or `--force` was given.
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';

export const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
export const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';
export const WORKFLOW_REL = path.join('.github', 'workflows', 'odd-one-out.yml');

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', 'target', 'out',
  '.odd-one-out', 'vendor', '.next', '.nuxt', '.cache',
]);

const JS_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.html']);
const WALK_FILE_CAP = 8000;
const WALK_DEPTH_CAP = 12;

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function parseArgs(argv) {
  let dryRun = false;
  let force = false;
  let dir = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') { dryRun = true; continue; }
    if (a === '--force') { force = true; continue; }
    if (a === '--lang') { i++; continue; }
    if (a.startsWith('--')) return { error: t('initUnknownFlag', a) };
    if (dir) return { error: t('initTooManyArgs') };
    dir = a;
  }
  return { dryRun, force, dir: dir || '.' };
}

function walk(root, visit, state, dir = root, depth = 0) {
  if (depth > WALK_DEPTH_CAP || state.files >= WALK_FILE_CAP) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (state.files >= WALK_FILE_CAP) return;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(root, visit, state, full, depth + 1);
      continue;
    }
    if (!entry.isFile()) continue;
    state.files++;
    visit(full, entry.name);
  }
}

/** Read-only layout detection for the detectors this build ships. */
export function inspectProject(root) {
  const found = {
    js: false,
    java: false,
    sql: false,
    pom: false,
    javaDir: null,
    sqlDir: null,
  };

  const preferredJava = path.join(root, 'src', 'main', 'java');
  if (fs.existsSync(preferredJava) && fs.statSync(preferredJava).isDirectory()) {
    found.javaDir = 'src/main/java';
  }
  const preferredSql = [
    path.join('supabase', 'migrations'),
    'migrations',
    path.join('db', 'migrations'),
  ];
  for (const rel of preferredSql) {
    const full = path.join(root, rel);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      found.sqlDir = toPosix(rel);
      break;
    }
  }

  walk(root, (full, name) => {
    const ext = path.extname(name).toLowerCase();
    if (JS_EXT.has(ext) || name === 'package.json') found.js = true;
    if (ext === '.java') {
      found.java = true;
      if (!found.javaDir) found.javaDir = '.';
    }
    if (ext === '.sql') {
      found.sql = true;
      if (!found.sqlDir) found.sqlDir = '.';
    }
    if (name === 'pom.xml') found.pom = true;
  }, { files: 0 });

  if (found.javaDir === 'src/main/java') found.java = true;
  if (found.sqlDir && found.sqlDir !== '.') found.sql = true;

  const detectors = [];
  if (found.js) detectors.push('js');
  if (found.java) detectors.push('java');
  if (found.java || found.js) detectors.push('deps');
  if (found.sql) detectors.push('sql');
  if (detectors.length === 0) detectors.push('js');

  return {
    js: found.js,
    java: found.java,
    sql: found.sql,
    pom: found.pom,
    javaDir: found.javaDir || '.',
    sqlDir: found.sqlDir || '.',
    detectors,
  };
}

function scanSteps(layout) {
  const steps = [];
  if (layout.detectors.includes('js')) {
    steps.push('      - name: Scan JavaScript and TypeScript');
    steps.push('        run: npx --yes odd-one-out js .');
  }
  if (layout.detectors.includes('java')) {
    steps.push('      - name: Scan Java call pairs');
    steps.push('        run: npx --yes odd-one-out java ' + layout.javaDir);
  }
  if (layout.detectors.includes('deps')) {
    const depsPath = layout.java && !layout.js ? layout.javaDir : '.';
    steps.push('      - name: Scan shared-layer bypasses');
    steps.push('        run: npx --yes odd-one-out deps ' + depsPath);
  }
  if (layout.detectors.includes('sql')) {
    steps.push('      - name: Scan SQL migrations');
    steps.push('        run: npx --yes odd-one-out sql ' + layout.sqlDir);
  }
  return steps;
}

/** Hardened workflow text. Paths inside the YAML always use `/`. */
export function renderWorkflow(layout) {
  const lines = [
    '# Generated by odd-one-out init.',
    'name: odd-one-out',
    '',
    'on:',
    '  pull_request:',
    '  push:',
    '',
    'permissions: {}',
    '',
    'jobs:',
    '  audit:',
    '    name: odd-one-out',
    '    runs-on: ubuntu-24.04',
    '    permissions:',
    '      contents: read',
    '    steps:',
    '      - uses: actions/checkout@' + CHECKOUT_SHA + ' # v6.1.0',
    '        with:',
    '          persist-credentials: false',
    '      - uses: actions/setup-node@' + SETUP_NODE_SHA + ' # v6.5.0',
    '        with:',
    '          node-version: 22',
    ...scanSteps(layout),
    '',
  ];
  return lines.join('\n');
}

function requireProjectDir(dirArg) {
  const root = path.resolve(dirArg);
  let st;
  try {
    st = fs.statSync(root);
  } catch (e) {
    if (e.code === 'ENOENT') {
      console.error(t('inputNoSuchPath', dirArg));
      console.error(t('inputHintPath'));
      return null;
    }
    console.error(t('inputUnreadable', dirArg, e.code));
    console.error(t('inputHintPath'));
    return null;
  }
  if (!st.isDirectory()) {
    console.error(t('inputNotDir', dirArg));
    console.error(t('inputHintDir'));
    return null;
  }
  return root;
}

/**
 * Run `odd-one-out init`. Returns the process exit code.
 * `--dry-run` prints YAML to stdout and writes nothing.
 */
export function runInit(argv) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(parsed.error);
    return 2;
  }

  const root = requireProjectDir(parsed.dir);
  if (!root) return 2;

  const layout = inspectProject(root);
  const yaml = renderWorkflow(layout);
  const dest = path.join(root, WORKFLOW_REL);

  if (parsed.dryRun) {
    process.stdout.write(yaml);
    return 0;
  }

  if (fs.existsSync(dest) && !parsed.force) {
    console.error(t('initExists', '.github/workflows/odd-one-out.yml'));
    console.error(t('initExistsHint'));
    return 2;
  }

  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, yaml, 'utf8');
  } catch (e) {
    console.error(t('initWriteFailed', dest, e && e.message ? e.message : String(e)));
    return 2;
  }

  console.log(t('initDetected', layout.detectors.join(', ')));
  console.log(t('initWrote', '.github/workflows/odd-one-out.yml'));
  return 0;
}
