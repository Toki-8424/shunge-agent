'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { join, resolve } = require('node:path');
const JSZip = require('jszip');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const root = resolve(__dirname, '..');
const files = {
  '': 'choices.js choices.test.js actions.js actions.test.js config.js model.js material.js material.test.js projects.js feishu.js feishu.test.js gateway.js gateway.test.js runtime.js runtime.test.js outbox.js outbox.test.js tools.js tools.test.js identity.md package.json package-lock.json README.md CHANGELOG.md projects.test.js model.test.js config.test.js integration.test.js smoke.js 验收与运行.md security.test.js',
  admin: 'index.js index.test.js API.md',
  eval: 'index.js index.test.js adapter.js adapter.test.js deployment.js policy.example.json API.md DEPLOY.md',
  release: 'index.js index.test.js API.md',
  design: 'API.md index.js document.js art.js render.js qa.js export.js design.test.js vector.js pixels.js freeform.test.js effects.test.js import-svg.js import-svg.test.js',
  editor: 'API.md index.js app.js app.html app.css editor.test.js',
  ledger: 'API.md index.js index.test.js gateway.js service.js service.test.js',
  memory: 'API.md index.js memory.test.js skills.js skills.test.js vision.js benchmark.js benchmark.test.js',
  search: 'API.md index.js transport.js catalog.js search.test.js index.test.js',
  store: 'API.md index.js schema.sql recovery.js guards.js store.test.js',
};
const allowed = new Set(Object.entries(files).flatMap(([folder, names]) => names.split(' ').map(name => folder ? `${folder}/${name}` : name)));
allowed.add('review-fixture.js');
const teamFiles = 'group-brain.js group-context.js group-input.js group-ocr.js group-ocr.m group-vision.js style-catalog.js style-runtime.js style-session.js team-binding.js team-queue.js team-tools.js design/style.js'.split(' ');
const teamTests = 'group-brain group-input group-ocr group-vision runtime-context runtime-team style-catalog style-runtime style-session team-binding team-integration team-projects team-queue team-roster team-tools design/style'.split(' ');
for (const name of teamFiles) allowed.add(name);
for (const name of teamTests) allowed.add(`${name}.test.js`);
const required = ['package.json', 'package-lock.json', 'gateway.js', 'runtime.js', 'outbox.js', 'actions.js', 'tools.js', 'model.js', 'identity.md', 'config.js',
  'projects.js', 'material.js', 'feishu.js', ...teamFiles, ...Object.keys(files).filter(Boolean).map(k => `${k}/index.js`)];
const blocked = [
  /-----BEGIN (?:RSA |OPENSSH |EC |DSA |ENCRYPTED )?PRIVATE KEY-----|(?:ghp_|github_pat_|sk-|xox[baprs]-)[a-zA-Z0-9_-]{16,}/i,
  /(?:appSecret|password|api[_-]?key|authorization|token|secret)\s*["']?\s*[:=]\s*["'][^"'\n]{8,}["']/i,
  /(?:[\w+.-]+):\/\/[^\s/]+:[^\s/]+@|\/(?:Users|home)\/[^/\s]+\/|\b(?:ou|oc|on)_[0-9a-f]{20,}/i,
  /(?:^|\D)1[3-9]\d{9}(?!\d)|(?:^|\D)\d{17}[\dX](?!\d)/,
];

function check(ok, code, file) {
  if (!ok) throw Object.assign(new Error(code), { code, file: allowed.has(file) ? file : undefined });
}

function auditFile(name, data) {
  check(allowed.has(name), 'NOT_ALLOWLISTED');
  check(Buffer.isBuffer(data) && data.length > 0 && data.length <= 2 ** 21 && !data.includes(0), 'NON_SOURCE', name);
  let text;
  try { text = new TextDecoder('utf8', { fatal: true }).decode(data); }
  catch { check(false, 'NON_SOURCE', name); }
  // Explicitly reviewed, literal dummy values. No blanket exemption for tests.
  const fixtures = {
    'editor/editor.test.js': ['appSecret:' + "'synthetic'", 'access_token:' + "'test-access'"],
    'ledger/index.test.js': ['secret:' + "'not stored'"],
    'outbox.test.js': ['secret:' + "'sensitive-card'"],
    'search/search.test.js': ["'招生 139" + "00000000'"],
  };
  const scanned = (fixtures[name] || []).reduce((s, fixture) => s.replace(fixture, ''), text);
  check(!blocked.some(re => re.test(scanned)), 'POSSIBLE_SECRET', name);
  if (name === 'package.json') {
    const p = JSON.parse(text);
    check(p.private === true && !p.publishConfig && Object.keys(p.scripts).every(k => ['start', 'test', 'check'].includes(k)), 'PACKAGE_UNSAFE', name);
  }
  if (name === 'package-lock.json') {
    const p = JSON.parse(text);
    check(p.lockfileVersion === 3 && p.packages?.[''], 'LOCK_INVALID', name);
    for (const [dep, pkg] of Object.entries(p.packages)) if (dep) {
      check(dep.startsWith('node_modules/') && /^https:\/\/registry\.npmjs\.org\//.test(pkg.resolved) &&
        /^sha512-/.test(pkg.integrity), 'LOCK_SOURCE', name);
    }
  }
  return sha(data);
}

async function inspect(dir = root) {
  const entries = new Map();
  const omitted = [];
  async function walk(folder) {
    const location = join(dir, folder);
    const stat = await fs.lstat(location);
    check(stat.isDirectory() && !stat.isSymbolicLink(), 'INVALID_TREE');
    for (const node of await fs.readdir(location, { withFileTypes: true })) {
      const name = folder ? `${folder}/${node.name}` : node.name;
      if (name === 'node_modules' && node.isDirectory()) { omitted.push(name); continue; }
      if (['editor/mobile.png', 'editor/desktop.png', 'editor/review.png'].includes(name) && node.isFile()) { omitted.push(name); continue; }
      if (!folder && Object.hasOwn(files, name) && node.isDirectory()) { await walk(name); continue; }
      check(node.isFile() && allowed.has(name), 'NOT_ALLOWLISTED', name);
      const path = join(location, node.name);
      const f = await fs.open(path, require('node:fs').constants.O_RDONLY | require('node:fs').constants.O_NOFOLLOW);
      try {
        const st = await f.stat();
        check(st.isFile() && st.nlink === 1 && st.size <= 2 ** 21, 'INVALID_FILE', name);
        const data = await f.readFile();
        auditFile(name, data);
        entries.set(name, data);
      } finally { await f.close(); }
    }
  }
  await walk('');
  for (const name of required) check(entries.has(name), 'MISSING_REQUIRED', name);
  const pkg = JSON.parse(entries.get('package.json'));
  const lock = JSON.parse(entries.get('package-lock.json'));
  for (const [name, buffer] of entries) {
    if (!name.endsWith('.js')) continue;
    const imports = buffer.toString().matchAll(/\brequire\(\s*['"](\.[^'"]*)['"]\s*\)/g);
    for (const [, specifier] of imports) {
      const path = require('node:path').posix;
      const dependency = path.join(path.dirname(name), specifier);
      check([dependency, dependency + '.js', path.join(dependency, 'index.js')].some(f => entries.has(f)), 'UNPACKAGED_IMPORT', name);
    }
  }
  check(pkg.version === lock.version && pkg.name === lock.name &&
    require('node:util').isDeepStrictEqual(pkg.dependencies, lock.packages[''].dependencies), 'LOCK_MISMATCH');
  return { entries, omitted };
}

async function build(dir = root) {
  const { entries, omitted } = await inspect(dir);
  const files = [...entries.keys()].sort().map(name => ({ name, sha256: sha(entries.get(name)) }));
  const zip = new JSZip();
  const date = new Date('2000-01-01T00:00:00Z');
  for (const { name } of files) zip.file(name, entries.get(name), { date, createFolders: false });
  zip.file('manifest.json', JSON.stringify({ schema: 1, files }), { date });
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE', platform: 'DOS' });
  return { bytes, digest: sha(bytes), count: files.length, omitted };
}

async function verify(bytes, digest) {
  check(Buffer.isBuffer(bytes) && bytes.length < 32 * 1024 ** 2 && sha(bytes) === digest, 'HASH_MISMATCH');
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files);
  for (const name of names) {
    const entry = zip.files[name];
    check((name === 'manifest.json' || allowed.has(name)) && entry.unsafeOriginalName === name && !entry.dir &&
      entry._data.uncompressedSize <= 2 ** 21 && entry._data.compressedSize === entry._data.uncompressedSize, 'INVALID_ARCHIVE');
  }
  check(names.includes('manifest.json'), 'NO_MANIFEST');
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  const files = manifest.files;
  check(manifest.schema === 1 && Array.isArray(files) && files.length === names.length - 1 &&
    new Set(files.map(f => f.name)).size === files.length && required.every(k => names.includes(k)), 'INVALID_MANIFEST');
  for (const f of files) {
    check(allowed.has(f.name) && names.includes(f.name), 'NOT_ALLOWLISTED');
    check(auditFile(f.name, await zip.file(f.name).async('nodebuffer')) === f.sha256, 'ENTRY_MISMATCH', f.name);
  }
  return { digest, count: files.length };
}

async function cli([action, path, digest]) {
  if (action === 'verify') return verify(await fs.readFile(path), digest);
  check(['check', 'build'].includes(action), 'UNKNOWN_ACTION');
  const { bytes, ...summary } = await build();
  await verify(bytes, summary.digest);
  if (action === 'build') {
    check(path && require('node:path').isAbsolute(path) && !resolve(path).startsWith(root + '/'), 'OUTPUT_PATH');
    await fs.writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  }
  return summary;
}

if (require.main === module) cli(process.argv.slice(2)).then(report => console.log(JSON.stringify(report))).catch(e => {
  process.exitCode = 1;
  console.error(JSON.stringify({ code: e.code || 'RELEASE_FAILED', file: e.file }));
});
module.exports = { auditFile, inspect, build, verify };
