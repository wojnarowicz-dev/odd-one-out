// odd-one-out — optional `init`: inspect a project, write a CI workflow.
//
// WHY THIS IS OPTIONAL AND NEVER RUNS ON INSTALL. A scan reads files. Init
// writes one. Doing that from `npm install` would surprise every consumer, so
// the command exists only when somebody types it.
//
// THE INSPECT STEP IS READ-ONLY. Layout detection walks the tree and records
// which detectors have something they can actually read. It does not create
// `.github/` and it does not touch an existing workflow. `--dry-run` stops
// after printing the YAML. A write happens only after that, and only when the
// destination is missing or `--force` was given.
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';
import { loadConfig } from './config.mjs';

export const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
export const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';
export const WORKFLOW_REL = path.join('.github', 'workflows', 'odd-one-out.yml');

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', 'target', 'out',
  '.odd-one-out', 'vendor', '.next', '.nuxt', '.cache',
]);

// These are the extensions the detectors themselves collect. `.jsx` / `.tsx`
// and `package.json` are not among them, so counting those would emit a scan
// that exits 2.
const JS_HTML = /\.html?$/i;
const JS_SCRIPT = /\.(js|mjs|cjs|ts|mts)$/i;
const WALK_FILE_CAP = 8000;
const WALK_DEPTH_CAP = 12;
const PREFERRED_SQL = ['supabase/migrations', 'migrations', 'db/migrations'];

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

function walk(root, visit, state, cfg, dir = root, depth = 0) {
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
    if (cfg.isExcluded(full)) continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(root, visit, state, cfg, full, depth + 1);
      continue;
    }
    if (!entry.isFile()) continue;
    state.files++;
    visit(full, entry.name);
  }
}

function relDir(root, file) {
  const rel = toPosix(path.relative(root, path.dirname(file)));
  return rel === '' ? '.' : rel;
}

function underJavaSrc(root, file) {
  const rel = toPosix(path.relative(root, file));
  return rel === 'src/main/java' || rel.startsWith('src/main/java/');
}

/** Read-only layout detection for the detectors this build ships. */
export function inspectProject(root) {
  const cfg = loadConfig([], root);
  const found = {
    js: false,
    jsScripts: false,
    java: false,
    javaInSrc: false,
    sqlDirs: new Set(),
    pom: false,
  };

  walk(root, (full, name) => {
    if (JS_HTML.test(name) || JS_SCRIPT.test(name)) found.js = true;
    if (JS_SCRIPT.test(name)) found.jsScripts = true;
    if (name.endsWith('.java')) {
      found.java = true;
      if (underJavaSrc(root, full)) found.javaInSrc = true;
    }
    // The SQL detector reads only top-level `.sql` files in the directory it
    // is given, so the parent of each readable file is the scan path.
    if (name.endsWith('.sql')) found.sqlDirs.add(relDir(root, full));
    if (name === 'pom.xml') found.pom = true;
  }, { files: 0 }, cfg);

  const sqlDir = pickSqlDir(found.sqlDirs);
  const detectors = [];
  if (found.js) detectors.push('js');
  if (found.java) detectors.push('java');
  if (found.java || found.jsScripts) detectors.push('deps');
  if (sqlDir) detectors.push('sql');

  return {
    js: found.js,
    jsScripts: found.jsScripts,
    java: found.java,
    sql: Boolean(sqlDir),
    pom: found.pom,
    javaDir: found.javaInSrc ? 'src/main/java' : '.',
    sqlDir: sqlDir || '.',
    detectors,
  };
}

function pickSqlDir(sqlDirs) {
  if (sqlDirs.size === 0) return null;
  for (const preferred of PREFERRED_SQL) {
    if (sqlDirs.has(preferred)) return preferred;
  }
  if (sqlDirs.has('.')) return '.';
  return [...sqlDirs].sort()[0];
}

function scanSteps(layout) {
  const steps = [];
  const add = (detector, scanPath) => {
    steps.push('      - uses: wojnarowicz-dev/odd-one-out@master');
    steps.push('        with:');
    steps.push('          detector: ' + detector);
    steps.push('          path: ' + scanPath);
  };
  if (layout.detectors.includes('js')) add('js', '.');
  if (layout.detectors.includes('java')) add('java', layout.javaDir);
  if (layout.detectors.includes('deps')) {
    add('deps', layout.java && !layout.jsScripts ? layout.javaDir : '.');
  }
  if (layout.detectors.includes('sql')) add('sql', layout.sqlDir);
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

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/** Refuse a write that would follow a symlink out of the project. */
function symlinkOnWritePath(root) {
  const parts = ['.github', 'workflows', 'odd-one-out.yml'];
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) return null;
    if (st.isSymbolicLink()) return cur;
  }
  return null;
}

function destinationExists(dest) {
  return lstatOrNull(dest) !== null;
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

  const linked = symlinkOnWritePath(root);
  if (linked) {
    console.error(t('initSymlink', toPosix(path.relative(root, linked) || linked)));
    return 2;
  }

  if (destinationExists(dest) && !parsed.force) {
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

  console.log(t('initDetected', layout.detectors.length ? layout.detectors.join(', ') : t('initDetectedNone')));
  console.log(t('initWrote', '.github/workflows/odd-one-out.yml'));
  return 0;
}
