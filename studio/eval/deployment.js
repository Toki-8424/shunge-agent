'use strict';

const { isAbsolute } = require('node:path');
const id = x => typeof x === 'string' && x.length > 0 && !/[\s*]/u.test(x);
const whole = x => Number.isSafeInteger(x) && x >= 0;
const ids = xs => Array.isArray(xs) && xs.every(id) && xs.length === new Set(xs).size;
const purposes = ['preview', 'save', 'edit', 'commercial', 'publish', 'sourceExport'];
const egress = ['model', 'search', 'media'];
const flags = (obj, fields) => fields.every(k => typeof obj?.[k] === 'boolean');

function httpsOrigin(value) {
  if (!id(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) return null;
    return url.origin;
  } catch { return null; }
}

const origins = xs => ids(xs) && xs.every(x => httpsOrigin(x) === x);

function policyIssues(p) {
  const issues = [];
  if (p?.version !== 1 || !id(p.tenant) || !id(p.region) || !whole(p.retentionDays) || !p.retentionDays) issues.push('POLICY_HEADER');
  if (!flags(p?.assets, ['preview', 'save', 'edit', 'commercial', 'publish', 'minors']) ||
      (p.assets.sourceExport !== undefined && typeof p.assets.sourceExport !== 'boolean')) issues.push('ASSETS');
  if (!flags(p?.egress, egress) || !origins(p?.egress?.origins)) issues.push('EGRESS');
  if (!flags(p?.audience, ['private', 'group']) || !ids(p?.audience?.chats)) issues.push('AUDIENCE');
  if (!ids(p?.access?.spaces) || !origins(p?.access?.origins)) issues.push('ACCESS');
  const b = p?.budget;
  if (!b || !/^[A-Z]{3}$/.test(b.currency) || ![b.tenant, b.space, b.task].every(whole) ||
      b.task > b.space || b.space > b.tenant) issues.push('BUDGET');
  if (!flags(p?.approvals, ['generate', 'paid', 'publish']) ||
      (p.approvals.paid && (!p.approvals.generate || !b?.task)) ||
      (p.approvals.generate && !p.egress?.media) || (p.approvals.publish && !p.assets?.publish)) issues.push('APPROVALS');
  return issues;
}

// Pure startup checks. Secret values are deliberately not opened or returned.
function validateDeployment(env, policy) {
  if (env?.SG_MODE !== 'enterprise') return { ok: false, issues: ['ENTERPRISE_ONLY'] };
  const issues = policyIssues(policy);
  const files = ['SG_DATA_DIR', 'SG_SECRET_FILE', 'SG_FEISHU_CONFIG', 'SG_MODEL_KEY_FILE', 'SG_DIRECTORY_FILE', 'SG_POLICY_FILE'];
  if (env.SG_MATERIAL_FILE) files.push('SG_MATERIAL_FILE');
  if (!/^\d+$/.test(env.SG_MODEL_MAX_CHARGE || '') || !whole(Number(env.SG_MODEL_MAX_CHARGE)) ||
      Number(env.SG_MODEL_MAX_CHARGE) > policy?.budget?.task) issues.push('SG_MODEL_MAX_CHARGE');
  if (policy?.egress?.media) files.push('SG_MEDIA_CONFIG');
  for (const key of files) if (typeof env[key] !== 'string' || !isAbsolute(env[key])) issues.push(key);
  for (const key of ['SG_MODEL_ID', 'SG_MODEL_EFFORT']) if (!id(env[key])) issues.push(key);
  const url = env.SG_MODEL_URL;
  if (!httpsOrigin(url) || !/\/(chat\/completions|responses)$/.test(url) ||
      (policy?.egress?.model && !policy.egress.origins?.includes?.(httpsOrigin(url)))) issues.push('SG_MODEL_URL');
  if (!httpsOrigin(env.SG_PUBLIC_URL) || httpsOrigin(env.SG_PUBLIC_URL) !== env.SG_PUBLIC_URL ||
      !policy?.access?.origins?.includes?.(env.SG_PUBLIC_URL)) issues.push('SG_PUBLIC_URL');
  try {
    const db = new URL(env.SG_DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(db.protocol) || !db.hostname || db.pathname.length < 2 ||
        db.searchParams.getAll('sslmode').length !== 1 || db.searchParams.get('sslmode') !== 'verify-full') issues.push('SG_DATABASE_URL');
  } catch { issues.push('SG_DATABASE_URL'); }
  return { ok: !issues.length, issues };
}

// Policy is a ceiling. Live directory, object licence and ledger checks are additional gates.
function authorize(p, ctx, { action, origin, isGroup, asset, minor = false } = {}) {
  if (policyIssues(p).length || typeof isGroup !== 'boolean' || typeof minor !== 'boolean' || !Array.isArray(ctx?.roles) ||
      ctx?.tenant !== p.tenant || !id(ctx.actor) || !ids(ctx.audience) || !ctx.audience.includes(ctx.actor) ||
      !p.access.spaces.includes(ctx.space) || !p.audience.chats.includes(ctx.chat) ||
      !p.audience[isGroup ? 'group' : 'private'] || (!isGroup && ctx.audience.length !== 1)) return false;
  if ((minor || asset?.minor) && (!p.assets.minors || asset?.minors !== true)) return false;
  if (action === 'chat') return true;
  if (egress.includes(action)) return p.egress[action] && p.egress.origins.includes(origin) && (!asset || asset[action] === true);
  if (action === 'editor') return !!ctx.project && p.access.origins.includes(origin);
  if (purposes.includes(action)) return p.assets[action] === true && asset?.[action] === true &&
    (action !== 'publish' || (p.approvals.publish && !!ctx.project && ctx.roles?.includes('owner') === true));
  if (action === 'generate' || action === 'paid') {
    if (!id(ctx.project) || !p.approvals[action] || !Array.isArray(ctx.roles)) return false;
    return action === 'paid' ? ctx.roles.includes('budget') : ctx.roles.some(r => ['owner', 'editor'].includes(r));
  }
  return false;
}

module.exports = { validateDeployment, authorize };
