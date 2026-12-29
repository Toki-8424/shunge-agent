'use strict';

// Offline administration only. Never register this module as an agent tool.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { isAbsolute } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { openStore } = require('../store');
const { createMemory } = require('../memory');
const { authorize, validateDeployment } = require('../eval');

const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const sha = b => createHash('sha256').update(b).digest('hex');
function ensure(ok, code = 'DENIED') {
  if (!ok) throw Object.assign(new Error(code), { code });
}

async function readPrivate(path, max = 1024 * 1024) {
  ensure(nonempty(path) && isAbsolute(path), 'ABSOLUTE_PATH_REQUIRED');
  const f = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = await f.stat();
    ensure(st.isFile() && st.uid === process.getuid() && (st.mode & 0o077) === 0 && st.nlink === 1, 'PRIVATE_FILE_REQUIRED');
    ensure(st.size > 0 && st.size <= max, 'INVALID_SIZE');
    return await f.readFile();
  } finally { await f.close(); }
}

async function savePrivate(path, bytes) {
  ensure(nonempty(path) && isAbsolute(path), 'ABSOLUTE_PATH_REQUIRED');
  const f = await fs.open(path, 'wx', 0o600);
  try { await f.writeFile(bytes); await f.sync(); } finally { await f.close(); }
  return { bytes: bytes.length, sha256: sha(bytes) };
}

function context(config, binding, project = '') {
  ensure(typeof project === 'string', 'INVALID_PROJECT');
  const base = { project, task: randomUUID() };
  if (config.mode === 'personal') return { ...base, tenant: 'personal', space: 'private', actor: 'owner',
    chat: 'private', audience: ['owner'], roles: ['owner', 'editor', 'admin', 'reviewer', 'budget'],
    privateChat: true, chatType: 'private', aclRev: 1 };
  ensure(config.mode === 'enterprise' && binding && [binding.tenant, binding.space, binding.actor, binding.chat].every(nonempty));
  const { tenant, space, actor, chat } = binding;
  const dir = config.directory.find(d => d.tenant === tenant && d.space === space);
  ensure(dir && Object.hasOwn(dir.members, actor) && Object.hasOwn(dir.chats, chat));
  const privateChat = dir.privateChats?.includes(chat) === true;
  const ctx = { ...base, tenant, space, actor, chat, roles: dir.members[actor], audience: dir.chats[chat],
    aclRev: dir.aclRev, privateChat, chatType: privateChat ? 'private' : 'group' };
  ensure(authorize(config.policy, ctx, { action: 'chat', isGroup: !privateChat }));
  return ctx;
}

function checkRights(config, ctx, rights, minor) {
  ensure(rights?.view === true && rights.store === true && typeof minor === 'boolean', 'RIGHTS_REQUIRED');
  const fields = ['view', 'store', 'edit', 'commercial', 'publish', 'minors', 'sourceExport', 'model', 'media'];
  ensure(Object.keys(rights).every(k => fields.includes(k) && typeof rights[k] === 'boolean'), 'INVALID_RIGHTS');
  ensure(!minor || rights.minors === true, 'MINOR_DENIED');
  if (config.mode !== 'enterprise') return;
  const asset = { ...rights, preview: true, save: true };
  for (const action of ['preview', 'save', 'edit', 'commercial', 'publish', 'sourceExport']) {
    if (asset[action]) ensure(authorize(config.policy, ctx, { action, asset, minor, isGroup: !ctx.privateChat }), 'LICENSE_DENIED');
  }
  for (const action of ['model', 'media']) if (asset[action]) ensure(config.policy.egress[action], 'LICENSE_DENIED');
}

async function normalizeMask(input) {
  const { PNG } = require('pngjs');
  const sharp = require('sharp');
  try {
    const meta = await sharp(input, { limitInputPixels: 16000000, failOn: 'warning' }).metadata();
    ensure(meta.format === 'png' && (meta.pages || 1) === 1 && (meta.orientation || 1) === 1 &&
      input[24] <= 8 && !meta.hasProfile, 'INVALID_MASK');
    // Reject APNG even where the decoder advertises only its first frame.
    for (let offset = 8; offset + 12 <= input.length; offset += 12 + input.readUInt32BE(offset)) {
      ensure(!['acTL', 'fcTL', 'fdAT'].includes(input.toString('ascii', offset + 4, offset + 8)), 'INVALID_MASK');
    }
    const { data, width, height } = PNG.sync.read(input, { checkCRC: true });
    ensure(width === meta.width && height === meta.height && data.length === width * height * 4, 'INVALID_MASK');
    let white = 0;
    for (let p = 0; p < data.length; p += 4) {
      const v = data[p];
      ensure((v === 0 || v === 255) && v === data[p + 1] && v === data[p + 2] && data[p + 3] === 255, 'INVALID_MASK');
      if (v === 255) white++;
    }
    ensure(white > 0 && white < width * height, 'INVALID_MASK');
    const buffer = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
    ensure((await sharp(buffer).ensureAlpha().raw().toBuffer()).equals(data), 'INVALID_MASK');
    return buffer;
  } catch { ensure(false, 'INVALID_MASK'); }
}

async function admin({ db, config, binding }, request) {
  ensure(request && nonempty(request.action), 'INVALID_ACTION');
  const { action, id, project, evidence } = request;
  const ctx = context(config, binding, project);
  const role = r => ensure(ctx.roles.includes(r));
  const confirm = () => ensure(request.confirm === action && nonempty(evidence), 'CONFIRM_REQUIRED');
  const output = value => savePrivate(request.out, Buffer.from(JSON.stringify(value)));
  const fetchBackup = async (file, digest, max = 1024 ** 3) => {
    const bytes = await readPrivate(file, max);
    ensure(sha(bytes) === digest, 'HASH_MISMATCH');
    return bytes;
  };
  if (action === 'restore') {
    role('admin'); confirm();
    return db.restore(ctx, await fetchBackup(request.backup, request.backupHash), await fetchBackup(request.guards, request.guardsHash));
  }
  if (action === 'directory-sync') {
    ensure(config.mode === 'enterprise'); confirm(); role('admin');
    const current = await db.directory(ctx);
    const next = config.directory.find(d => d.tenant === ctx.tenant && d.space === ctx.space);
    ensure(current && next.aclRev > current.aclRev && current.members[ctx.actor]?.includes('admin'), 'STALE');
    ensure(current.chats[ctx.chat]?.includes(ctx.actor));
    await db.configureSpace(next);
    return { aclRev: next.aclRev };
  }
  if (action === 'backup-ledger' || action === 'restore-ledger') {
    ensure(config.mode === 'enterprise'); role('admin'); role('budget'); confirm();
    await db.authorize(ctx);
    if (action === 'backup-ledger') return savePrivate(request.out, await db.backupLedger(ctx));
    return db.restoreLedger(ctx, await fetchBackup(request.backup, request.backupHash));
  }
  await db.authorize(ctx);
  const m = createMemory({ db });
  switch (action) {
    case 'backup': case 'safeguards':
      role('admin');
      return savePrivate(request.out, await db[action](ctx));
    case 'rekey':
      role('admin'); confirm();
      return db.rekey(ctx);
    case 'export': {
      role('owner');
      const visible = await db.exportData(ctx);
      // Never export credentials, billing, recipient lists or arbitrary operational state.
      const kinds = new Set(['project', 'version', 'feedback', 'decision', 'archive']);
      return output(visible.filter(r => kinds.has(r.kind) && (r.kind !== 'project' || r.id === ctx.project)));
    }
    case 'import': {
      role('admin'); role('owner'); confirm();
      const records = JSON.parse(await fetchBackup(request.file, request.sha256));
      ensure(Array.isArray(records) && records.every(r => r.kind === 'archive' &&
        ['private', 'space', 'project'].includes(r.scope) && r.value?.source && r.value?.license && r.value?.owner), 'ARCHIVE_ONLY');
      return db.importData(ctx, records);
    }
    case 'asset-add': {
      role('owner'); confirm();
      const { title, source, rights, minor, expires = null, mask = false } = request;
      ensure(typeof mask === 'boolean', 'INVALID_MASK');
      ensure(nonempty(title) && nonempty(source), 'SOURCE_REQUIRED');
      checkRights(config, ctx, rights, minor);
      ensure(expires === null || (Number.isSafeInteger(expires) && expires > Date.now()), 'EXPIRED');
      const scope = request.scope ?? (ctx.project ? 'project' : 'private');
      ensure(['private', 'space', 'project'].includes(scope) && (scope !== 'private' || ctx.privateChat) &&
        (scope !== 'project' || ctx.project));
      const input = await fetchBackup(request.file, request.sha256, 32 * 1024 * 1024);
      const sharp = require('sharp');
      const image = sharp(input, { limitInputPixels: 40000000 });
      const info = await image.metadata();
      ensure(['jpeg', 'png', 'webp'].includes(info.format) && !(info.pages > 1), 'INVALID_IMAGE');
      // The source bytes remain private. Only the orientation-corrected, metadata-free derivative is indexed.
      const buffer = mask ? await normalizeMask(input) : await image.rotate().png().toBuffer();
      return db.transaction(ctx, async tx => {
        const blobId = await tx.blob(ctx, buffer, 'image/png', { scope });
        const assetId = blobId;
        const original = await tx.blob(ctx, input, `image/${info.format}`, { scope });
        const item = { id: assetId, blobId, original, title, source, rights, minor, mask, expires, mime: 'image/png',
          version: request.version || assetId, sha256: sha(input), evidence };
        const saved = await tx.put(ctx, 'asset', assetId, item, { ifRev: 0, scope });
        await createMemory({ db: tx }).index(ctx, { ...item, buffer, tags: request.tags || [], scope });
        return { id: assetId, rev: saved.rev, sha256: item.sha256 };
      });
    }
    case 'asset-list': {
      role('owner');
      const rows = await db.list(ctx, 'asset');
      return output(rows.map(({ id, rev, value: v }) => ({ id, rev, title: v.title, mask: v.mask === true, rights: v.rights, expires: v.expires, sha256: v.sha256 })));
    }
    case 'asset-export': {
      role('owner'); confirm();
      return db.transaction(ctx, async tx => {
        const asset = (await tx.get(ctx, 'asset', id))?.value;
        ensure(asset?.rights?.sourceExport === true && (!asset.expires || asset.expires > Date.now()));
        checkRights(config, ctx, asset.rights, asset.minor ?? false);
        const bytes = await tx.readBlob(ctx, asset.original || asset.blobId);
        ensure(bytes && (!asset.original || sha(bytes) === asset.sha256), 'HASH_MISMATCH');
        return savePrivate(request.out, bytes);
      });
    }
    case 'asset-rights': case 'asset-delete': {
      role('owner'); confirm();
      return db.transaction(ctx, async tx => {
        const row = await tx.get(ctx, 'asset', id);
        ensure(row && row.rev === request.ifRev, 'STALE');
        const memory = createMemory({ db: tx });
        if (action === 'asset-delete') {
          if (await tx.get(ctx, 'visual', id)) await memory.forget(ctx, id);
          for (const blob of new Set([row.value.blobId, row.value.original].filter(Boolean))) await tx.removeBlob(ctx, blob);
          await tx.remove(ctx, 'asset', id, { ifRev: row.rev });
          return { id, deleted: true };
        }
        const { rights, expires = row.value.expires ?? null } = request;
        checkRights(config, ctx, rights, row.value.minor ?? false);
        ensure(expires === null || (Number.isSafeInteger(expires) && expires > Date.now()), 'EXPIRED');
        if (await tx.get(ctx, 'visual', id)) await memory.setRights(ctx, id, rights, { expires });
        const next = await tx.put(ctx, 'asset', id, { ...row.value, rights, expires, evidence }, { ifRev: row.rev });
        return { id, rev: next.rev };
      });
    }
    case 'version-audit': {
      role('owner'); ensure(nonempty(ctx.project), 'PROJECT_REQUIRED');
      const doc = await db.get(ctx, 'project', ctx.project);
      ensure(doc, 'NOT_FOUND');
      const rows = (await db.list(ctx, 'version')).filter(r => r.value.project === ctx.project);
      const ids = new Set(rows.map(r => r.id));
      return output({ project: ctx.project, head: doc.value.head, headMissing: !!doc.value.head && !ids.has(doc.value.head),
        versions: rows.map(({ id, value: v }) => ({ id, author: v.author, createdAt: v.createdAt, parents: v.parents,
          missing: v.parents.filter(parent => !ids.has(parent)), docHash: sha(JSON.stringify(v.doc)) })) });
    }
    case 'preferences': return output(await m.preferences(ctx));
    case 'feedback': return output(await m.feedback(ctx, { version: request.version, history: true }));
    case 'rate': case 'propose': {
      confirm();
      const result = await m[action](ctx, request.data);
      return action === 'rate' ? { id: result.id, eventId: result.eventId } : { id: result.id };
    }
    case 'withdraw': confirm(); await m.withdraw(ctx, id); return { id, withdrawn: true };
    case 'candidates': return output(await m.candidates(ctx));
    case 'review': confirm(); await m.review(ctx, id, { action: request.decision, evidence }); return { id, decision: request.decision };
    default: ensure(false, 'INVALID_ACTION');
  }
}

async function main(path, env = process.env) {
  const config = await require('../config').config(env);
  const request = JSON.parse(await readPrivate(path));
  let binding;
  if (config.mode === 'enterprise') {
    ensure(validateDeployment(env, config.policy).ok, 'INVALID_DEPLOYMENT');
    binding = JSON.parse(await readPrivate(env.SG_ADMIN_BINDING));
  }
  const store = { ...config.store };
  if (env.SG_GUARD_DIR) store.guardDir = env.SG_GUARD_DIR;
  if (['backup-ledger', 'restore-ledger'].includes(request.action) || (request.action === 'rekey' && env.SG_LEDGER_AUTH_FILE)) {
    ensure(config.mode === 'enterprise');
    store.ledgerAuthorities = JSON.parse(await readPrivate(env.SG_LEDGER_AUTH_FILE));
  }
  if (env.SG_OLD_SECRET_FILE) store.oldKeys = [await readPrivate(env.SG_OLD_SECRET_FILE, 32)];
  if (request.action === 'rekey') ensure(store.oldKeys, 'MISSING_OLD_KEY');
  const db = await openStore(store);
  try { return await admin({ db, config, binding }, request); }
  finally { await db.close(); }
}

if (require.main === module) main(process.argv[2]).then(result => {
  process.stdout.write(JSON.stringify(result) + '\n');
}).catch(err => {
  process.exitCode = 1;
  process.stderr.write((/^[A-Z_]{2,48}$/.test(err.code) ? err.code : 'ADMIN_FAILED') + '\n');
});

module.exports = { admin, main, context, normalizeMask };
