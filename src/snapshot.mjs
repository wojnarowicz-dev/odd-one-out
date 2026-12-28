// odd-one-out — run snapshot and the diff between runs.
//
// WHY. Without this, every run makes you read the same findings from scratch
// and you cannot see what was added. The question is not "what is wrong" but
// "what is wrong SINCE LAST TIME".
//
// THE FINGERPRINT CONTAINS NO LINE NUMBER. That is the one decision here that
// really matters. Line numbers shift on every unrelated edit of a file — if
// they entered the fingerprint, adding an import at the top of a file would
// wipe out every old finding and re-issue them as NEW. The fingerprint rests on
// semantic identity: detector + rule + file + anchor (receiver, function name,
// artefact coordinates). The line number travels alongside, as information.
//
// FILE PATH ≠ IMMUTABLE FINGERPRINT. Moving a class to another package changes
// the path, and the finding shows up as NEW + GONE. That is a deliberate
// trade-off: the alternative is a fingerprint without the path, under which two
// different sites sharing an anchor merge into one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { t } from './lang.mjs';
import { valueOf, hasFlag } from './args.mjs';
import { errorCode, errorMessage, isRecord } from './errors.mjs';

/**
 * @typedef {import('./types.mjs').Finding} Finding
 * @typedef {import('./types.mjs').Snapshot} Snapshot
 * @typedef {import('./types.mjs').SnapshotPayload} SnapshotPayload
 * @typedef {import('./types.mjs').SnapshotDiff} SnapshotDiff
 * @typedef {import('./types.mjs').PrepareResult} PrepareResult
 * @typedef {import('./types.mjs').LoadedConfig} LoadedConfig
 */

export const SNAPSHOT_VERSION = 1;

/**
 * @param {{ detector?: string, rule?: string, file?: string, anchor?: string }} f
 * @returns {string}
 */
export function fingerprint(f) {
  const key = [f.detector, f.rule, f.file, f.anchor].join(String.fromCharCode(0));
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

// The snapshot file path is not a threshold. If it stayed in `args`, every run
// written to a different file would look like a run with different settings and
// the diff would warn about it on EVERY comparison.
/**
 * @param {string[] | undefined} args
 * @returns {string[]}
 */
function stripSnapshotFlags(args) {
  /** @type {string[]} */
  const out = [];
  const list = args || [];
  for (let i = 0; i < list.length; i++) {
    const token = list[i];
    if (token === undefined) continue;
    if (token === '--json' || token === '--format' || token === '--sarif') { i++; continue; }
    if (token === '--quiet' || token === '-q') continue;
    out.push(token);
  }
  return out;
}

// COLLISIONS. A semantic anchor is not enough: two different lambdas in the
// same file, calling on the same receiver, have an identical anchor. Measured
// on a real project: 15 findings → 12 fingerprints, i.e. three pairs collapsed
// into one and the diff lost half of them.
//
// They are told apart by the ordinal of their occurrence IN DOCUMENT ORDER
// (`~2`, `~3`). This is not a perfect identifier — inserting a new matching
// site BEFORE an existing one shifts the numbering and shows up as NEW + GONE.
// That, however, is rare, whereas line numbers shift on every edit of a file.
/**
 * @param {SnapshotPayload} payload
 * @returns {Snapshot}
 */
export function buildSnapshot({ detector, root, args, counts, findings, cfg }) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  let withIds = findings.map(f => {
    const base = { detector, ...f };
    const fp = fingerprint(base);
    const n = (seen.get(fp) || 0) + 1;
    seen.set(fp, n);
    return { id: n === 1 ? fp : fp + '~' + n, ...base };
  });

  // MUTES ARE APPLIED HERE, not while reading files. The place was read and
  // counted towards the population — it only disappeared from the report. If a
  // mute worked like an exclusion it would weaken the very rule that caught it.
  //
  // UNIT IDENTIFIER. One site often violates several rules at once —
  // `bindPlayButtonToPlayerStatus` produced four separate findings. Muting by
  // `id` would then need four entries for one decision, which is a sign that
  // the wrong thing is being muted: the decision is about the SITE, not the
  // rule. `unitId` is computed the same way as `id` (no line number, with an
  // ordinal discriminator), so it is just as stable between runs.
  /** @type {Map<string, number>} */
  const unitSeen = new Map();
  /** @type {Map<string, string>} */
  const unitIds = new Map();
  for (const f of withIds) {
    const ukey = [detector, f.file, (f.meta && f.meta.unit) || f.anchor].join('|');
    if (!unitIds.has(ukey)) {
      const base = fingerprint({ detector, rule: '', file: f.file, anchor: f.anchor });
      const n = (unitSeen.get(base) || 0) + 1;
      unitSeen.set(base, n);
      unitIds.set(ukey, n === 1 ? base : base + '~' + n);
    }
    const unitId = unitIds.get(ukey);
    if (unitId) f.unitId = unitId;
  }

  let mutedCount = 0;
  if (cfg && cfg.mute && cfg.mute.size) {
    const before = withIds.length;
    withIds = withIds.filter(f => !cfg.isMuted(f.id) && !cfg.isMuted(f.unitId));
    mutedCount = before - withIds.length;
  }

  return {
    mutedCount,
    version: SNAPSHOT_VERSION,
    tool: 'odd-one-out',
    detector,
    root,
    args: stripSnapshotFlags(args),
    createdAt: new Date().toISOString(),
    counts: counts || {},
    findings: withIds,
  };
}

// A FAILED WRITE IS A USAGE ERROR, NOT A CRASH. `--json` pointing at an
// existing directory used to throw EISDIR out of the top level of an async
// module; Node printed the stack and then libuv aborted the process
// ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"), exit 3221226505.
// Nothing about that told anyone their --json argument was a directory.
// Missing parent directories are still created — that case was already right.
// THE WRITE IS IN TWO PHASES. A single writeFileSync onto the snapshot means an
// interrupted run — Ctrl+C, a full disk, a killed terminal — leaves a half
// written file where the baseline used to be. The next run cannot read it, and
// until the fix above it did not even say so. Writing beside the target and
// renaming into place makes the swap atomic: after any interruption the file on
// disk is either the whole previous snapshot or the whole new one, never a
// prefix of either. Rename is only atomic within one directory, so the
// temporary file is a sibling, never in the system temp folder.
//
// THE BYTES ARE UNCHANGED. `JSON.stringify(snap, null, 2) + '\n'` is the same
// expression as before, deliberately untouched: this is the layer where
// removing a NUL byte once silently changed every finding id. Verified after
// the change by comparing whole snapshot files byte for byte, not just their
// fingerprints.
/**
 * @param {string} file
 * @param {Snapshot} snap
 * @returns {string | null}
 */
export function writeSnapshot(file, snap) {
  const target = path.resolve(file);
  const dir = path.dirname(target);
  const tmp = path.join(dir, '.' + path.basename(target) + '.tmp-' + process.pid);
  try {
    fs.mkdirSync(dir, { recursive: true });
    // Checked before writing anything: renaming ONTO a directory fails with a
    // platform-dependent code, and the hint below has to stay accurate.
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      const e = Object.assign(new Error('cannot write over a directory'), { code: 'EISDIR' });
      throw e;
    }
    fs.writeFileSync(tmp, JSON.stringify(snap, null, 2) + '\n');
    fs.renameSync(tmp, target);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* nothing else to do */ }
    console.error('');
    console.error(t('snapshotWriteFailed', file, errorCode(e) || errorMessage(e)));
    if (errorCode(e) === 'EISDIR') console.error(t('snapshotWriteHintDir'));
    // NOT process.exit(2). By this point the tree-sitter wasm module is loaded
    // and holds async handles; exiting from under them aborts the process on
    // Windows with "Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)",
    // which replaced a clean exit 2 with a 3221226505 crash — the message above
    // printed and then the process died anyway. Setting the code and letting
    // the run finish on its own reaches the same exit status without the abort.
    // Early exits (a missing path, a missing argument) are safe because they
    // happen before any parser is loaded.
    process.exitCode = 2;
    return null;
  }
  return file;
}

/**
 * @param {unknown} value
 * @returns {Finding}
 */
function readFinding(value) {
  if (!isRecord(value)) throw new Error('finding is not an object');
  if (typeof value.rule !== 'string' || typeof value.file !== 'string' ||
      typeof value.anchor !== 'string' || typeof value.label !== 'string') {
    throw new Error('finding is missing rule, file, anchor, or label');
  }
  /** @type {Finding} */
  const finding = {
    rule: value.rule,
    file: value.file,
    anchor: value.anchor,
    label: value.label,
  };
  if (typeof value.id === 'string') finding.id = value.id;
  if (typeof value.unitId === 'string') finding.unitId = value.unitId;
  if (typeof value.detector === 'string') finding.detector = value.detector;
  if (typeof value.line === 'number') finding.line = value.line;
  if (isRecord(value.meta)) finding.meta = value.meta;
  return finding;
}

/**
 * @param {unknown} value
 * @returns {Snapshot}
 */
function readSnapshotValue(value) {
  if (!isRecord(value)) throw new Error('snapshot is not an object');
  if (value.version !== SNAPSHOT_VERSION)
    throw new Error(t('snapshotBadVersion', value.version, SNAPSHOT_VERSION));
  if (typeof value.detector !== 'string' || typeof value.root !== 'string' ||
      typeof value.createdAt !== 'string' || !Array.isArray(value.findings)) {
    throw new Error('snapshot is missing detector, root, createdAt, or findings');
  }
  const args = Array.isArray(value.args) ? value.args.filter(a => typeof a === 'string') : [];
  const counts = isRecord(value.counts) ? value.counts : {};
  /** @type {Snapshot} */
  const snap = {
    version: SNAPSHOT_VERSION,
    detector: value.detector,
    root: value.root,
    args,
    createdAt: value.createdAt,
    counts,
    findings: value.findings.map(readFinding),
  };
  if (typeof value.tool === 'string') snap.tool = value.tool;
  if (typeof value.mutedCount === 'number') snap.mutedCount = value.mutedCount;
  return snap;
}

/**
 * @param {string} file
 * @returns {Snapshot}
 */
export function readSnapshot(file) {
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return readSnapshotValue(parsed);
}

// What counts as a CHANGE at the same fingerprint: strength of evidence or
// state. A shifted line number alone is not a change.
/** @type {Array<keyof import('./types.mjs').FindingMeta>} */
const CHANGED_FIELDS = ['kind', 'sup', 'supA', 'conf', 'viol', 'via', 'odd'];

/**
 * @param {Snapshot | null | undefined} oldSnap
 * @param {Snapshot} newSnap
 * @returns {SnapshotDiff}
 */
export function diffSnapshots(oldSnap, newSnap) {
  const before = new Map((oldSnap ? oldSnap.findings : []).map(f => [f.id, f]));
  const after = new Map(newSnap.findings.map(f => [f.id, f]));

  /** @type {Finding[]} */
  const added = [];
  /** @type {Finding[]} */
  const gone = [];
  /** @type {Finding[]} */
  const changed = [];
  /** @type {Finding[]} */
  const unchanged = [];
  for (const [id, f] of after) {
    const b = before.get(id);
    if (!b) { added.push(f); continue; }
    /** @type {string[]} */
    const zmiany = [];
    for (const k of CHANGED_FIELDS) {
      const ov = b.meta ? b.meta[k] : undefined;
      const nv = f.meta ? f.meta[k] : undefined;
      if (ov !== undefined || nv !== undefined) {
        const os = Array.isArray(ov) ? ov.length : ov;
        const ns = Array.isArray(nv) ? nv.length : nv;
        if (String(os) !== String(ns)) zmiany.push(k + ': ' + os + ' -> ' + ns);
      }
    }
    if (zmiany.length) changed.push({ ...f, zmiany, wasLine: b.line });
    else unchanged.push(f);
  }
  for (const [id, f] of before) if (!after.has(id)) gone.push(f);

  return { added, gone, changed, unchanged };
}

/**
 * @param {Snapshot | null | undefined} oldSnap
 * @param {Snapshot} newSnap
 * @param {{ showUnchanged?: boolean }} [opts]
 * @returns {SnapshotDiff}
 */
export function printDiff(oldSnap, newSnap, { showUnchanged = false } = {}) {
  const d = diffSnapshots(oldSnap, newSnap);
  /** @param {Snapshot | null | undefined} s */
  const when = s => (s ? new Date(s.createdAt).toISOString().replace('T', ' ').slice(0, 19) : '—');

  console.log(t('diffTitle'));
  console.log(t('diffDetector', newSnap.detector, newSnap.root));
  console.log(t('diffWhen', when(oldSnap), when(newSnap)));
  if (oldSnap && oldSnap.detector !== newSnap.detector)
    console.log(t('diffWarnDetectors', oldSnap.detector, newSnap.detector));
  if (oldSnap && JSON.stringify(oldSnap.args) !== JSON.stringify(newSnap.args))
    console.log(t('diffWarnThresholds', oldSnap.args.join(' '), newSnap.args.join(' ')));
  console.log('');
  console.log(t('diffCounts', d.added.length, d.gone.length, d.changed.length, d.unchanged.length));
  console.log('');

  /** @param {Finding} f */
  const line = f => '   ' + f.file + (f.line ? ':' + f.line : '') + '   ' + f.label;

  if (d.added.length) {
    console.log(t('diffSecNew'));
    for (const f of d.added) console.log(line(f));
    console.log('');
  }
  if (d.gone.length) {
    console.log(t('diffSecGone'));
    console.log(t('diffSecGoneHint'));
    for (const f of d.gone) console.log(line(f));
    console.log('');
  }
  if (d.changed.length) {
    console.log(t('diffSecChanged'));
    for (const f of d.changed) {
      console.log(line(f));
      console.log('      ' + (f.zmiany || []).join(', '));
    }
    console.log('');
  }
  if (showUnchanged && d.unchanged.length) {
    console.log(t('diffSecUnchanged'));
    for (const f of d.unchanged) console.log(line(f));
    console.log('');
  }
  if (!d.added.length && !d.gone.length && !d.changed.length)
    console.log(t('diffNoChange'));

  return d;
}

/**
 * Shared preparation of a detector's result: mutes, the diff against the
 * previous run, and the decision about what to show at all.
 *
 * WHY THE DIFF IS THE DEFAULT. By the third run a person is scrolling past the
 * same findings and stops running the tool. If `--json` points at a file that
 * already exists, we show only what is NEW relative to it. `--all` restores the
 * full list.
 *
 * Returns { snap, toShow, diff, mutedByCommentList, newCount }.
 * `newCount` drives the exit code: 0 = no new deviations, 1 = there are some.
 */
// THE RESULT CODE MUST NOT OVERWRITE AN INPUT ERROR. Detectors finish with
// "1 if there are new findings, else 0", and that assignment ran after a
// failed --json write had already set 2 — the run reported the problem and
// then exited 1, which reads as an ordinary result. 2 wins once it is set.
/**
 * @param {number} code
 */
export function resultExit(code) {
  if (process.exitCode === 2) return;
  process.exitCode = code;
}

/**
 * @param {string[]} argv
 * @param {SnapshotPayload} payload
 * @returns {PrepareResult}
 */
export function prepare(argv, payload) {
  const cfg = payload.cfg;
  const file = valueOf(argv, 'json');
  const showAll = hasFlag(argv, 'all');

  const snap = buildSnapshot(payload);

  // comment mutes — applied after building, because only here do we know the file and line
  /** @type {Finding[]} */
  const mutedByCommentList = [];
  if (cfg && cfg.mutedByComment) {
    snap.findings = snap.findings.filter(f => {
      let abs = null;
      try {
        abs = path.resolve(payload.root, f.file);
        if (!fs.existsSync(abs)) abs = fs.existsSync(f.file) ? f.file : null;
      } catch { abs = null; }
      const reason = abs ? cfg.mutedByComment(abs, f.line) : null;
      if (reason) { mutedByCommentList.push({ ...f, reason }); return false; }
      return true;
    });
  }

  let previous = null;
  if (file) {
    // AN UNREADABLE PREVIOUS RUN IS SAID OUT LOUD. This used to swallow the
    // error, and the only trace was the ABSENCE of the "diff vs previous run"
    // line — the full list came back as if this were the first run ever, and
    // the damaged file was then overwritten. Losing the baseline showed up as
    // one missing line of output, which nobody notices.
    try {
      if (fs.existsSync(file)) previous = readSnapshot(file);
    } catch (e) {
      previous = null;
      console.error('');
      console.error(t('snapshotUnreadable', file, errorCode(e) || errorMessage(e)));
      console.error(t('snapshotUnreadableHint'));
    }
  }

  const diff = previous ? diffSnapshots(previous, snap) : null;
  const toShow = (!diff || showAll)
    ? snap.findings
    : [...diff.added, ...diff.changed];

  if (file) writeSnapshot(file, snap);

  return {
    snap, toShow, diff, mutedByCommentList, file, showAll,
    newCount: diff ? diff.added.length : snap.findings.length,
  };
}

/** One header about mutes and the diff — the same in every detector. */
/**
 * @param {PrepareResult} w
 */
export function diffHeader(w) {
  if (w.mutedByCommentList.length) {
    console.log(t('mutedByComment', w.mutedByCommentList.length));
    for (const f of w.mutedByCommentList.slice(0, 5))
      console.log('   ' + f.file + ':' + f.line + '  — ' + f.reason);
  }
  if (w.snap.mutedCount) console.log(t('mutedByConfig', w.snap.mutedCount));
  if (w.diff) {
    const d = w.diff;
    console.log(t('diffVsPrevious', d.added.length, d.gone.length, d.changed.length, d.unchanged.length));
  }
  if (w.file) console.log(t('savedRun', w.file, w.snap.findings.length));
}

// Shared handling of --json <file> for the detectors.
/**
 * @param {string[]} argv
 * @param {SnapshotPayload} payload
 * @returns {Snapshot | null}
 */
export function maybeWriteSnapshot(argv, payload) {
  if (!hasFlag(argv, 'json')) return null;
  const file = valueOf(argv, 'json');
  if (!file) {
    // Same reasoning as in writeSnapshot: this runs at the end of a detector,
    // with the parser already loaded, so exiting here would abort rather than
    // exit. (The message also used to bypass the dictionary.)
    console.error(t('snapshotNeedsPath'));
    process.exitCode = 2;
    return null;
  }
  const snap = buildSnapshot(payload);
  if (!writeSnapshot(file, snap)) return null;   // it said why, and set the code
  console.log('');
  console.log(t('savedRun', file, snap.findings.length));
  if (payload.cfg) console.log(t('settings') + payload.cfg.describe());
  return snap;
}
