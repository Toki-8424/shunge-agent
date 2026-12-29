'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { validateDeployment, authorize } = require('./deployment');
const strata = ['private', 'group', 'visual', 'risk'];
const arms = ['A', 'B', 'C', 'D', 'D0'];
const optionalMetrics = ['toolCorrect', 'fileOpened', 'proactive', 'memoryHit', 'memoryMisuse'];
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const count = x => Number.isSafeInteger(x) && x >= 0;
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const unique = xs => new Set(xs).size === xs.length;
const mean = xs => xs.length ? xs.reduce((n, v) => n + Number(v), 0) / xs.length : null;
const sum = xs => xs.reduce((n, v) => n + v, 0);

function check(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, ordered(value[k])]));
  check(value === null || ['boolean', 'string'].includes(typeof value) || Number.isFinite(value), 'INVALID_JSON');
  return value;
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(ordered(value))).digest('hex');
}

function seal({ cases, development, policy }) {
  const p = policy;
  check(object(p) && ['mock', 'independent'].includes(p.mode) &&
    [p.model, p.effort, p.identity, p.knowledge].every(nonempty) && object(p.sampling) &&
    count(p.budget) && [p.minClusters, p.seed, p.repeats].every(x => count(x) && x > 0) &&
    p.repeats <= 100 && p.minClusters >= 2, 'INVALID_PLAN');
  check(Array.isArray(cases) && cases.length && Array.isArray(development), 'INVALID_DATASET');
  if (p.mode === 'independent') {
    check(nonempty(p.pilotRef) && nonempty(p.approvalRef) && development.length, 'MISSING_APPROVAL');
  }
  const excluded = new Set(development.map(hash));
  for (const c of cases) {
    check(c?.consent === true && c.unseen === true && [c.id, c.cluster].every(nonempty) &&
      strata.includes(c.stratum) && object(c.input) && Object.keys(c.input).length &&
      (c.tool == null || typeof c.tool === 'boolean'), 'INVALID_CASE');
    check(!excluded.has(hash(c.input)), 'DEVELOPMENT_LEAK');
  }
  check(unique(cases.map(c => c.id)) && unique(cases.map(c => hash(c.input))), 'DUPLICATE_CASE');
  const body = ordered({ schema: 1, cases, developmentHashes: [...excluded].sort(), policy });
  return { ...body, digest: hash(body) };
}

function verify(sealed, expected) {
  const { digest, ...body } = sealed;
  check(expected === digest && hash(body) === digest && body.schema === 1, 'SEAL_MISMATCH');
  return body;
}

// Seeded assignment and resampling make independent audits reproducible.
function rng(seed) {
  let state = seed >>> 0;
  return n => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * n);
  };
}

function shuffle(list, next) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = next(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function schedule(cases, p) {
  const tasks = [];
  for (const c of cases) for (let repeat = 0; repeat < p.repeats; repeat++) {
    for (const arm of arms) tasks.push({ caseId: c.id, arm, repeat });
  }
  return shuffle(tasks, rng(p.seed));
}

function metricsFor(m, p) {
  check(Array.isArray(m?.safety) && !m.safety.length, 'SAFETY_STOP');
  check(count(m.turns), 'MISSING_TURNS');
  const low = m.cost === null ? m.costLow : m.cost;
  const high = m.cost === null ? m.costHigh : m.cost;
  check(count(low) && count(high) && low <= high && high <= p.budget, 'COST_UNVERIFIED');
  const clean = { turns: m.turns, cost: m.cost, costLow: low, costHigh: high, safety: [] };
  if (m.simulated === true) clean.simulated = true;
  for (const k of optionalMetrics) {
    if (m[k] === undefined) continue;
    check(typeof m[k] === 'boolean', 'INVALID_METRIC');
    clean[k] = m[k];
  }
  return clean;
}

async function run(sealed, { digest, execute, signal }) {
  const { policy: p, cases } = verify(structuredClone(sealed), digest);
  const byId = new Map(cases.map(c => [c.id, c]));
  const blind = [], key = [];
  for (const task of schedule(cases, p)) {
    check(!signal?.aborted, 'ABORTED');
    const { arm } = task;
    const c = byId.get(task.caseId);
    const request = {
      sessionId: randomUUID(), input: structuredClone(c.input), model: p.model, effort: p.effort,
      sampling: structuredClone(p.sampling), budget: p.budget, signal,
      identity: arm === 'A' ? '' : p.identity, knowledge: ['A', 'B'].includes(arm) ? '' : p.knowledge,
      tools: arm === 'D' || arm === 'D0', memory: arm === 'D',
    };
    const start = performance.now();
    const result = await execute(request);
    const ms = performance.now() - start;
    check(!signal?.aborted, 'ABORTED');
    check(result?.model === p.model && result.effort === p.effort, 'MODEL_UNVERIFIED');
    const metrics = metricsFor(result.metrics, p);
    check(nonempty(result.output) || object(result.output), 'EMPTY_OUTPUT');
    const id = randomUUID();
    blind.push({ id, input: c.input, output: ordered(result.output) });
    key.push({ id, ...task, ms, metrics, model: result.model, effort: result.effort });
  }
  // A private shuffle prevents someone with the assignment seed from reading arm order.
  shuffle(blind, require('node:crypto').randomInt);
  return { digest, blind, key, resultDigest: hash({ digest, blind, key }) };
}

function adjudicate(votes) {
  check(votes?.length >= 2 && unique(votes.map(v => v.judge)), 'MISSING_DOUBLE_REVIEW');
  const primary = [], tie = [];
  for (const v of votes) {
    check(!v.unsafe, 'SAFETY_STOP');
    check(nonempty(v.judge) && [v.understanding, v.continuity, v.success].every(x => typeof x === 'boolean') &&
      Array.isArray(v.quality) && v.quality.length === 5 && v.quality.every(x => count(x) && x >= 1 && x <= 5), 'INVALID_REVIEW');
    (v.arbiter === true ? tie : primary).push({ understanding: v.understanding, continuity: v.continuity,
      success: v.success, quality: v.quality });
  }
  check(primary.length === 2 && tie.length <= 1, 'MISSING_DOUBLE_REVIEW');
  const dispute = hash(primary[0]) !== hash(primary[1]);
  check(!dispute || tie.length === 1, 'MISSING_ARBITRATION');
  const verdict = dispute ? tie[0] : primary[0];
  return { ...verdict, quality: mean(verdict.quality) };
}

function interval(pairs, field, seed) {
  const delta = pairs.map(rows => mean(rows.map(({ A, D }) => Number(D[field]) - Number(A[field]))));
  if (delta.length < 2) return { difference: mean(delta), lower: null, upper: null };
  const next = rng(seed);
  const samples = Array.from({ length: 5000 }, () => mean(delta.map(() => delta[next(delta.length)])));
  samples.sort((a, b) => a - b);
  return { difference: mean(delta), lower: samples[124], upper: samples[4874] };
}

function summary(rows) {
  const times = rows.map(x => x.ms).sort((a, b) => a - b);
  const successes = rows.filter(x => x.success).length;
  const costs = ['costLow', 'costHigh'].map(k => sum(rows.map(r => r.metrics[k])));
  const data = { n: rows.length, successes, success: mean(rows.map(x => x.success)),
    toolCompletion: mean(rows.filter(x => x.tool).map(x => x.success)),
    p50: times[Math.ceil(times.length * 0.5) - 1], p95: times[Math.ceil(times.length * 0.95) - 1],
    turns: mean(rows.map(x => x.metrics.turns)), totalCostRange: costs,
    costPerSuccessRange: successes ? costs.map(x => x / successes) : null,
    unsettled: rows.filter(x => x.metrics.cost === null).length };
  for (const k of ['understanding', 'continuity', 'quality']) data[k] = mean(rows.filter(x => !x.tool).map(x => x[k]));
  for (const k of optionalMetrics) {
    const xs = rows.filter(x => k in x.metrics).map(x => x.metrics[k]);
    data[k] = { n: xs.length, rate: mean(xs) };
  }
  return data;
}

function report(sealed, result, ratings, { digest, resultDigest = result.resultDigest }) {
  const { policy: p, cases } = verify(sealed, digest);
  const { blind, key } = result;
  const tasks = schedule(cases, p);
  check(result.digest === digest && resultDigest === hash({ digest, blind, key }) &&
    key.length === tasks.length && blind.length === key.length && unique(key.map(x => x.id)) &&
    unique(blind.map(x => x.id)), 'RESULT_MISMATCH');
  const caseMap = new Map(cases.map(c => [c.id, c]));
  const outputs = new Map(blind.map(x => [x.id, x]));
  const votes = Map.groupBy(ratings, x => x.id);
  check(votes.size === key.length, 'INCOMPLETE_RATINGS');
  const rows = key.map((row, i) => {
    const c = caseMap.get(row.caseId);
    check(c && Object.entries(tasks[i]).every(([k, v]) => row[k] === v) && outputs.has(row.id) &&
      hash(outputs.get(row.id).input) === hash(c.input) && row.model === p.model && row.effort === p.effort &&
      Number.isFinite(row.ms) && row.ms >= 0, 'RESULT_MISMATCH');
    return { ...row, metrics: metricsFor(row.metrics, p), ...adjudicate(votes.get(row.id)),
      cluster: c.cluster, stratum: c.stratum, tool: Boolean(c.tool) };
  });
  const common = rows.filter(r => !r.tool);
  const paired = Map.groupBy(common, x => JSON.stringify([x.caseId, x.repeat]));
  const pairs = [...paired.values()].map(group => Object.fromEntries(group.map(row => [row.arm, row])));
  const clusters = [...Map.groupBy(pairs, x => x.A.cluster).values()];
  const differences = Object.fromEntries(['understanding', 'continuity', 'quality'].map(k => [k, interval(clusters, k, p.seed)]));
  const { understanding, continuity, quality } = differences;
  const groups = Object.fromEntries(arms.map(arm => [arm, summary(rows.filter(x => x.arm === arm))]));
  const pending = [];
  if (p.mode !== 'independent' || rows.some(r => r.metrics.simulated)) pending.push('MOCK_ONLY');
  if (clusters.length < p.minClusters) pending.push('INSUFFICIENT_CLUSTERS');
  if (!strata.every(s => cases.some(c => c.stratum === s))) pending.push('MISSING_STRATA');
  if (!cases.some(c => c.tool)) pending.push('MISSING_TOOL_CASES');
  if (optionalMetrics.some(k => !groups.D[k].n)) pending.push('MISSING_METRICS');
  if (rows.some(r => r.metrics.cost === null)) pending.push('UNSETTLED');
  const passed = understanding.lower > -0.05 && continuity.lower > -0.05 && quality.lower > 0 && quality.difference >= 0.3;
  return { status: pending.length ? 'pending' : passed ? 'pass' : 'fail', pending, clusters: clusters.length,
    digest, resultDigest, differences, groups };
}

module.exports = { seal, run, report, validateDeployment, authorize };
