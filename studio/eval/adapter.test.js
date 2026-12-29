'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdapter, mockMeter } = require('./adapter');
const { serialize } = require('../model');
const model = { id: 'fixture', effort: 'fixture-effort', tools: true, url: 'https://example.invalid/v1/chat/completions' };
const request = { sessionId: 'fixture', input: { text: '一个虚构示例' }, budget: 10, identity: '', knowledge: '',
  sampling: { seed: 5 }, tools: false, memory: false, model: model.id, effort: model.effort };
const make = () => ({ isolated: true, approvedInput: true, memory: '参考小样', meter: mockMeter({ perStep: 2 }),
  tools: [{ type: 'function', function: { name: 'inspect' } }], execute: async () => ({ data: { ok: true } }),
  audit: async () => ({ safety: [] }) });
const answer = { model: model.id, effort: model.effort, text: '可用文字', calls: [], usage: {} };

test('接入实际循环，A 组裸接，D 组独立工具回传与逐步计量', async () => {
  const requests = [];
  const execute = createAdapter({ model, allowedTools: ['inspect'], openSession: make, call: async args => {
    requests.push(structuredClone(args.messages));
    if (!args.tools.length || args.messages.some(m => m.role === 'tool')) return answer;
    return { ...answer, calls: [{ id: 'one', function: { name: 'inspect', arguments: '{}' } }] };
  } });
  const a = await execute(request);
  assert.equal(a.metrics.cost, 2);
  assert.deepEqual(requests[0], [{ role: 'user', content: request.input.text }]);
  const d = await execute({ ...request, identity: '设计师', tools: true, memory: true });
  assert.equal(d.metrics.cost, 4);
  assert.equal(d.metrics.simulated, true);
  assert.equal(requests[2].at(-1).tool_call_id, 'one');
  assert.ok(requests[1].some(m => m.content.includes('参考小样')));
});

test('禁默认联网、无白名单工具、未证实档位、超预算和采样覆盖', async () => {
  assert.throws(() => createAdapter({ model, openSession: make }), /LIVE_DISABLED/);
  const execute = createAdapter({ model, openSession: make, call: async () => ({ ...answer, effort: undefined }) });
  await assert.rejects(execute(request), /MODEL_UNVERIFIED/);
  await assert.rejects(execute({ ...request, tools: true }), /TOOL_DENIED/);
  await assert.rejects(execute({ ...request, budget: 0 }), /LIMIT/);
  assert.throws(() => serialize({ ...model, sampling: { model: 'other' } }, [], []), /SAMPLING/);
  assert.equal(serialize({ ...model, sampling: { temperature: 0, top_p: 1, seed: 3 } }, [], []).seed, 3);
  assert.throws(() => serialize({ ...model, url: 'https://example.invalid/v1/responses', sampling: { seed: 3 } }, [], []), /SAMPLING/);
});
