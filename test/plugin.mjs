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
assert.equal(
  manifest.description,
  'Finds the one place that breaks a rule the rest of your code already keeps.',
  'plugin.json description must match the Claude Code plugin directory listing',
);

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
assert.match(command, /node "\$\{CLAUDE_PLUGIN_ROOT\}\//,
  'the slash command must run the bundled CLI from CLAUDE_PLUGIN_ROOT');
assert.equal(command.includes('npx '), false,
  'commands/odd-one-out.md must not invoke npx');
assert.match(command, /bin\/odd-one-out\.mjs/,
  'the slash command must use the package.json bin entry');
assert.match(command, /exit code/i, 'the slash command must tell Claude to inspect the exit code');
assert.match(command, /deps <path>/, 'the slash command must include the deps detector');
assert.match(command, /Shared-layer bypasses in Java, JavaScript, and TypeScript/,
  'the slash command must run deps on JavaScript and TypeScript as well as Java');
assert.match(command, /--fail-on-state/,
  'after alignment the slash command must re-scan with --fail-on-state so leftover findings still fail');

const commandFront = command.match(/^---\n([\s\S]*?)\n---/);
assert.ok(commandFront, 'commands/odd-one-out.md must start with YAML front matter');
assert.match(commandFront[1], /^description: .+$/m,
  'command description must be a single YAML string');
assert.doesNotMatch(commandFront[1], /^description:\s*\[/m,
  'command description must not be a YAML list');

const skillPath = path.join(ROOT, 'skills', 'odd-one-out', 'SKILL.md');
assert.ok(fs.existsSync(skillPath), 'skills/odd-one-out/SKILL.md must exist');
const skill = fs.readFileSync(skillPath, 'utf8');
assert.match(skill, /node "\$\{CLAUDE_PLUGIN_ROOT\}\//,
  'the skill must run the bundled CLI from CLAUDE_PLUGIN_ROOT');
assert.equal(skill.includes('npx '), false, 'the skill must not invoke npx');
assert.match(skill, /deps\s+<java-js-ts-source-dir>/,
  'the skill must point deps at Java, JavaScript, and TypeScript sources');
assert.match(skill, /--fail-on-state/,
  'the skill must re-scan with --fail-on-state after alignment');
assert.match(skill, /CLAUDE_PLUGIN_ROOT`? is unset/,
  'the skill must say how to start the CLI when CLAUDE_PLUGIN_ROOT is unset');
assert.match(skill, /node bin\/odd-one-out\.mjs/,
  'the portable skill must run the clone CLI without npx');
assert.match(skill, /"command": "odd-one-out"/,
  'the portable MCP config must start the installed binary without npx');
const skillFront = skill.match(/^---\n([\s\S]*?)\n---/);
assert.ok(skillFront, 'SKILL.md must start with YAML front matter');
assert.match(skillFront[1], /^description: .+$/m,
  'skill description must be a single YAML string');

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
assert.match(readme, /\/plugin install wojnarowicz-dev\/odd-one-out/,
  'README.md must show the Claude Code install command');
assert.doesNotMatch(readme, /README\.pl\.md|docs\/[^)\s]*\.pl\.md/,
  'English README.md must not link to Polish documentation');

const contributing = fs.readFileSync(path.join(ROOT, 'CONTRIBUTING.md'), 'utf8');
assert.match(contributing, /npm ci && npm test/,
  'CONTRIBUTING.md must give the one-line command that reproduces CI');

assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')), 'LICENSE must exist in the repository root');

const gitattributesPath = path.join(ROOT, '.gitattributes');
if (fs.existsSync(gitattributesPath)) {
  const gitattributes = fs.readFileSync(gitattributesPath, 'utf8');
  assert.doesNotMatch(gitattributes, /export-ignore|export-subst|(^|\s)filter(=|\s|$)/m,
    '.gitattributes must not use export-ignore, export-subst, or filter');
}

function proseOutsideCode(markdown) {
  const lines = markdown.split(/\r?\n/);
  const prose = [];
  let inCode = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (!inCode) prose.push(line);
  }
  return prose.join('\n');
}

const readmeProse = proseOutsideCode(readme);
const readmeWords = readmeProse.split(/\s+/).filter((word) => /[A-Za-z0-9]/.test(word));
assert.ok(readmeWords.length >= 40, 'README.md must have at least 40 words outside code blocks');

function fencedBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const blocks = [];
  let buf = null;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (buf) { blocks.push(buf.join('\n')); buf = null; }
      else buf = [];
      continue;
    }
    if (buf) buf.push(line);
  }
  return blocks;
}

const exampleBlocks = fencedBlocks(readme)
  .filter((block) => /npx odd-one-out|node bin\/odd-one-out\.mjs/.test(block));
assert.ok(exampleBlocks.length >= 3, 'README.md must include at least 3 working CLI examples');
assert.match(readme, /npx odd-one-out js \./, 'README.md must show the zero-config command');
assert.match(readme, /persistDraft/, 'README.md must show a caught inconsistency');
assert.match(readme, /uses: wojnarowicz-dev\/odd-one-out@v0/,
  'README.md must show the Marketplace Action snippet');

const requiredKeywords = [
  'cli', 'static-analysis', 'code-quality', 'github-action', 'claude-code',
  'developer-tools', 'mit', 'design-system', 'css', 'ui-audit', 'frontend',
];
for (const keyword of requiredKeywords) {
  assert.ok(pkg.keywords.includes(keyword), `package.json keywords must include ${keyword}`);
}
assert.equal(pkg.keywords.length, new Set(pkg.keywords).size, 'package.json keywords must be unique');

const actionYml = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
assert.match(actionYml, /using:\s*'composite'|using:\s*'node24'/,
  'action.yml must use composite or node24');
assert.doesNotMatch(actionYml, /using:\s*'node20'/, 'action.yml must not use retired node20');
assert.match(actionYml, /icon:\s*'layers'/);
assert.match(actionYml, /color:\s*'purple'/);
const actionName = /^name:\s*'([^']+)'/m.exec(actionYml);
assert.ok(actionName, 'action.yml must declare a quoted name');
assert.notEqual(actionName[1].toLowerCase(), 'code quality');
assert.notEqual(actionName[1].toLowerCase(), 'code review');
assert.notEqual(actionName[1].toLowerCase(), 'continuous integration');
assert.notEqual(actionName[1].toLowerCase(), 'security');
assert.notEqual(actionName[1].toLowerCase(), 'testing');
assert.notEqual(actionName[1].toLowerCase(), 'utilities');
const actionDescription = /^description:\s*"([^"]+)"/m.exec(actionYml);
assert.ok(actionDescription, 'action.yml must declare a quoted description');
assert.ok(actionDescription[1].length < 125, 'action.yml description must be shorter than 125 characters');

const hooksPath = path.join(ROOT, '.pre-commit-hooks.yaml');
assert.ok(fs.existsSync(hooksPath), '.pre-commit-hooks.yaml must exist');
const hooks = fs.readFileSync(hooksPath, 'utf8');
assert.match(hooks, /^- id: odd-one-out$/m);
assert.match(hooks, /^\s+entry: odd-one-out/m);
assert.match(hooks, /^\s+language: node$/m);
assert.match(hooks, /^\s+files: \(\?i\)\\.\(html\?\|js\|mjs\|cjs\|ts\|mts\)\$$/m,
  'the pre-commit hook must match js detector inputs regardless of extension case');

for (const file of ['commands/odd-one-out.md', 'commands/odd-one-out-init.md', 'skills/odd-one-out/SKILL.md']) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  assert.match(text, /node "\$\{CLAUDE_PLUGIN_ROOT\}\//, `${file} must run the bundled CLI`);
  assert.equal(text.includes('npx'), false, `${file} must not mention npx`);
}

console.log('  PASS  plugin.json is valid, version matches package.json, required fields are set');
console.log('  PASS  commands/odd-one-out.md runs the bundled CLI and does not invoke npx');
console.log('  PASS  README.md and CONTRIBUTING.md document install and local CI');
console.log('  PASS  Marketplace metadata, pre-commit hook, and README first screen match the listing contract');
