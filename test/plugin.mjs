// odd-one-out — Claude Code plugin manifest and slash command.
//
// `/plugin install wojnarowicz-dev/odd-one-out` loads `.claude-plugin/plugin.json`
// and the files it points at. A missing field, a version that drifted from
// package.json, or an empty command file would install a plugin that does
// nothing useful. This test reads those files from disk and checks the
// contract a Claude Code user actually gets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const MANIFEST = path.join(ROOT, '.claude-plugin', 'plugin.json');
const COMMAND = path.join(ROOT, 'commands', 'odd-one-out.md');
const PKG = path.join(ROOT, 'package.json');

console.log('odd-one-out — Claude Code plugin');

assert.ok(fs.existsSync(MANIFEST), '.claude-plugin/plugin.json must exist');
const raw = fs.readFileSync(MANIFEST, 'utf8');
let manifest;
try {
  manifest = JSON.parse(raw);
} catch (err) {
  assert.fail('.claude-plugin/plugin.json is not valid JSON: ' + err.message);
}
assert.equal(typeof manifest, 'object');
assert.ok(manifest && !Array.isArray(manifest), 'plugin.json must be a JSON object');

const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));

assert.equal(manifest.name, 'odd-one-out', 'plugin name must be odd-one-out');
assert.equal(typeof manifest.version, 'string');
assert.ok(manifest.version.trim().length > 0, 'version must be non-empty');
assert.equal(manifest.version, pkg.version, 'plugin.json version must match package.json');

assert.equal(typeof manifest.description, 'string');
assert.ok(manifest.description.trim().length > 0, 'description must be non-empty');

assert.equal(typeof manifest.author, 'object');
assert.ok(manifest.author && !Array.isArray(manifest.author), 'author must be an object');
assert.equal(manifest.author.name, 'Aleksander Wojnarowicz');

assert.equal(manifest.license, 'MIT');

assert.equal(typeof manifest.repository, 'string');
assert.ok(manifest.repository.trim().length > 0, 'repository must be non-empty');
assert.match(manifest.repository, /github\.com\/wojnarowicz-dev\/odd-one-out/);

assert.ok(Array.isArray(manifest.keywords), 'keywords must be an array');
assert.ok(manifest.keywords.length > 0, 'keywords must be non-empty');
for (const keyword of manifest.keywords) {
  assert.equal(typeof keyword, 'string');
  assert.ok(keyword.trim().length > 0, 'each keyword must be non-empty');
}

assert.ok(fs.existsSync(COMMAND), 'commands/odd-one-out.md must exist');
const command = fs.readFileSync(COMMAND, 'utf8');
assert.ok(command.trim().length > 0, 'commands/odd-one-out.md must be non-empty');
assert.match(command, /npx odd-one-out/, 'the slash command must tell Claude to run the CLI');
assert.match(command, /exit code/i, 'the slash command must tell Claude to inspect the exit code');

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
assert.match(readme, /\/plugin install wojnarowicz-dev\/odd-one-out/,
  'README.md must show the Claude Code install command');
assert.doesNotMatch(readme, /README\.pl\.md|docs\/[^)\s]*\.pl\.md/,
  'English README.md must not link to Polish documentation');

const contributing = fs.readFileSync(path.join(ROOT, 'CONTRIBUTING.md'), 'utf8');
assert.match(contributing, /npm ci && npm test/,
  'CONTRIBUTING.md must give the one-line command that reproduces CI');

console.log('  PASS  plugin.json is valid, version matches package.json, required fields are set');
console.log('  PASS  commands/odd-one-out.md exists and is non-empty');
console.log('  PASS  README.md and CONTRIBUTING.md document install and local CI');
