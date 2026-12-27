'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { interpret } = require('./model');

const model = 'zcode/GLM-5.3-Flash';
const input = { text: '活动改在东厅，凭票参加', kind: 'event', step: 'review',
  missing: ['platform', 'action'], lastQuestion: 'platform', brief: { school: '示例学校' } };
const edit = { intent: 'edit', kind: 'event', fields: { platform: '东厅', action: '凭票参加' } };
function response(value = edit, extra = {}) {
  return Response.json({ model, choices: [{ finish_reason: 'stop', message: {
    content: JSON.stringify(value), reasoning_content: 'omit' } }], ...extra });
}

async function run(mock, data = input) {
  const reports = [];
  let calls = 0;
  const result = await interpret(data, { synthetic: true, fetchImpl: () => { calls++; return mock(); },
    onUsage: event => reports.push(event) });
  assert.equal(calls, 1);
  assert.equal(reports.length, 1);
  return { result, report: reports[0] };
}

test('explicit synthetic flag required, reject empty and sensitive input before fetch', async () => {
  let calls = 0;
  const fetchImpl = () => { calls++; };
  for (const synthetic of [undefined, false, 1, 'true']) {
    assert.equal(await interpret(input, { synthetic, fetchImpl }), null);
  }
  for (const text of ['', '   ', '验证码：000000', ['a','example.invalid'].join('@'), 'x'.repeat(2049)]) {
    assert.equal(await interpret({ text }, { synthetic: true, fetchImpl }), null);
  }
  assert.equal(calls, 0);
});

test('fixed request, minimal context and counters only', async () => {
  let request;
  let report;
  const result = await interpret({ ...input, user: 'omit', missing: [...input.missing, 'omit'],
    brief: { ...input.brief, account: 'omit', path: 'omit', title: { value: 'omit' } } }, {
    synthetic: true, fetchImpl(url, options) {
      request = { url, ...options };
      return response(edit, { usage: { prompt_tokens: 10, completion_tokens: 9, total_tokens: 19,
        completion_tokens_details: { reasoning_tokens: 3 }, metadata: 'omit' } });
    }, onUsage(event) { report = event; },
  });
  assert.deepEqual(result, edit);
  assert.equal(request.url, 'http://127.0.0.1:3425/v1/chat/completions');
  assert.equal(request.method, 'POST');
  assert.equal(request.redirect, 'error');
  assert.equal(request.credentials, 'omit');
  assert.deepEqual(request.headers, { 'Content-Type': 'application/json' });
  const body = JSON.parse(request.body);
  assert.deepEqual(body.messages.map(m => m.role), ['system', 'user']);
  assert.deepEqual(JSON.parse(body.messages[1].content), input);
  assert.deepEqual(body, { model, messages: body.messages, response_format: { type: 'json_object' }, stream: false });
  assert.deepEqual(report, { model, status: 200, usage: { prompt_tokens: 10, completion_tokens: 9,
    total_tokens: 19, reasoning_tokens: 3 } });
});

test('merge caller cancellation and 25 second deadline, report once', async t => {
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  for (const error of ['aborted', 'timeout']) {
    const caller = new AbortController();
    const reports = [];
    const result = await interpret({ ...input, signal: caller.signal }, {
      synthetic: true, onUsage: event => reports.push(event),
      fetchImpl(url, { signal, body }) {
        assert.equal('signal' in JSON.parse(JSON.parse(body).messages[1].content), false);
        (error === 'timeout' ? deadline : caller).abort();
        signal.throwIfAborted();
        return response();
      },
    });
    assert.equal(result, null);
    assert.deepEqual(reports, [{ model, status: 0, usage: {}, error }]);
  }
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments), [[25000], [25000]]);
});

test('normalize topic from either location, reject conflicts or inventions', async () => {
  const data = { text: '青芽示例学校的阅读节，请写标题' };
  const expected = { intent: 'copy', fields: { school: '青芽示例学校' }, topic: '阅读节', suggestion: { title: '青芽悦读节' } };
  const nested = { intent: 'copy', fields: { ...expected.fields, topic: expected.topic }, suggestion: expected.suggestion };
  for (const value of [expected, nested, { ...nested, topic: expected.topic }]) {
    assert.deepEqual((await run(() => response(value), data)).result, expected);
  }
  for (const value of [{ ...nested, topic: '阅读' }, { ...nested, fields: { topic: '音乐节' } }]) {
    assert.equal((await run(() => response(value), data)).result, null);
  }
});

test('speaker can be extracted only from this turn', async () => {
  const answer = { intent: 'edit', fields: { speaker: '林老师' } };
  const data = { text: '改成林老师', brief: { speaker: '王老师' }, lastQuestion: 'speaker' };
  assert.deepEqual((await run(() => response(answer), data)).result, answer);
  assert.equal((await run(() => response(answer))).result, null);
});

test('copy candidates stay separate, unknown cannot mutate facts', async () => {
  const copy = { intent: 'copy', fields: {}, topic: '阅读', suggestion: { title: '一起阅读', subtitle: '从第一页开始' } };
  assert.deepEqual((await run(() => response(copy), { text: '围绕阅读拟文案' })).result, copy);
  assert.deepEqual((await run(() => response({ ...edit, intent: 'unknown' }))).result, { intent: 'unknown', fields: {} });
});

test('reject unsupported operations, extraneous keys, fabricated facts and broken responses', async () => {
  for (const value of [null, 'bad', { ...edit, intent: 'deliver' }, { ...edit, authorized: true },
    { ...edit, fields: { location: '东厅' } }, { ...edit, fields: { time: '明天' } },
    { ...edit, fields: { school: '示例学校' } }, { ...edit, topic: '招生' }, { ...edit, kind: 'other' },
    { ...edit, suggestion: { title: '东厅' } }, { intent: 'copy', fields: {}, suggestion: { title: '限20人' } }]) {
    const { result, report } = await run(() => response(value));
    assert.equal(result, null);
    assert.equal(report.error, 'invalid_response');
  }
  for (const choices of [[], [{ message: { content: '{' } }], [{ finish_reason: 'length', message: { content: JSON.stringify(edit) } }],
    [{ message: { content: JSON.stringify(edit), tool_calls: [{}] } }]]) {
    assert.equal((await run(() => response(edit, { choices }))).result, null);
  }
});

test('429 distinguishes quota exhaustion without echoing body or retrying', async () => {
  for (const body of [{ error: { code: '1113', message: 'omit' } },
    { error: { type: 'insufficient_quota', message: 'omit' } }, '额度已耗尽，omit']) {
    const { result, report } = await run(() => Response.json(body, { status: 429 }));
    assert.equal(result, null);
    assert.deepEqual(report, { model, status: 429, usage: {}, error: 'quota_exhausted' });
  }
});

test('no retries, error callback excludes raw response and exceptions', async () => {
  for (const [mock, status, error] of [
    [() => new Response('omit', { status: 429, headers: { 'Retry-After': '17' } }), 429, 'rate_limit'],
    [() => new Response('omit', { status: 503 }), 503, 'http_error'],
    [() => ({ ok: true, redirected: true, status: 200 }), 200, 'http_error'],
    [() => response(edit, { model: 'other' }), 200, 'model_mismatch'],
    [() => { throw Error('omit'); }, 0, 'request_failed'],
  ]) {
    const { result, report } = await run(mock);
    assert.equal(result, null);
    assert.deepEqual(report, { model, status, usage: {}, error, ...(status === 429 && { retryAfter: '17' }) });
  }
});
