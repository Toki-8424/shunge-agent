'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('./provider');
const messages = [{ role: 'user', content: '虚构对话' }];
const model = 'codex/gpt-6.3-astra';
const reply = { choices: [{ message: { content: '收到' } }] };
const env = { SHUNGE_API: 'https://example.invalid', SHUNGE_API_KEY: 'fake-key' };

test('不配置时关闭，拒绝不安全地址和冲突型号，均不发请求', async () => {
  let calls = 0;
  const mock = () => { calls++; };
  assert.equal(await connect({}, mock), null);
  for (const api of ['http://example.invalid', 'http://127.0.0.1.example.invalid', 'file:///tmp',
    ['https://user:pass','example.invalid'].join('@'), 'https://@example.invalid', 'https://example.invalid/?',
    'https://example.invalid/#', 'https://example.invalid/?fake-key', 'bad']) {
    await assert.rejects(connect({ SHUNGE_API: api }, mock), /^Error: 模型服务地址无效。$/);
  }
  await assert.rejects(connect({ SHUNGE_API: 'magpie', SHUNGE_MODEL: 'other' }, mock), /仅支持/);
  assert.equal(calls, 0);
});

test('仅单个型号可自动选用，发现和对话均携带认证并禁用跳转', async () => {
  const calls = [];
  const client = await connect(env, async (url, options) => {
    calls.push([url, options]);
    return Response.json(calls.length === 1 ? { data: [{ id: 'one' }] } : reply);
  });
  assert.equal(client.model, 'one');
  assert.equal(await client.chat(messages), '收到');
  assert.deepEqual(calls.map(([url, o]) => [url, o.method]), [
    ['https://example.invalid/v1/models', 'GET'], ['https://example.invalid/v1/chat/completions', 'POST'],
  ]);
  for (const [, options] of calls) {
    assert.equal(options.headers.Authorization, 'Bearer fake-key');
    assert.equal(options.redirect, 'error');
  }
  assert.deepEqual(JSON.parse(calls[1][1].body), { model: 'one', messages, stream: false });
  for (const data of [null, [], [{}], [{ id: ' ' }], [{ id: 'one' }, { id: 'two' }]]) {
    await assert.rejects(connect(env, async () => Response.json({ data })), /模型/);
  }
});

test('显式型号跳过发现并保留自定义路径', async () => {
  for (const base of ['http://localhost:8080/v1', 'http://[::1]/custom', 'https://example.invalid']) {
    const calls = [];
    const client = await connect({ SHUNGE_API: base + '/chat/completions///', SHUNGE_MODEL: 'one' }, async (url, o) => {
      calls.push([url, o.method, o.headers.Authorization]);
      return Response.json(reply);
    });
    await assert.rejects(client.chat([]), /格式/);
    assert.equal(await client.chat(messages), '收到');
    assert.deepEqual(calls, [[base + '/chat/completions', 'POST', undefined]]);
  }
});

test('喜鹊锁定请求和回复型号，缺失或不同即停止', async () => {
  for (const returned of [model, undefined, 'other', model + ' ']) {
    const calls = [];
    const client = await connect({ SHUNGE_API: 'magpie' }, async (url, o) => {
      calls.push([url, JSON.parse(o.body).model]);
      return Response.json({ ...reply, model: returned });
    });
    assert.equal(client.model, model);
    if (returned === model) assert.equal(await client.chat(messages), '收到');
    else await assert.rejects(client.chat(messages), /模型不符/);
    assert.deepEqual(calls, [['http://127.0.0.1:3425/v1/chat/completions', model]]);
  }
});

test('拒绝超限、错误和无效回复，无重试且不泄漏内容', async () => {
  const secret = 'fake-key https://example.invalid 虚构对话';
  for (const mock of [() => { throw new Error(secret); }, () => new Response(secret, { status: 429 }),
    () => new Response(secret), () => Response.json({ ...reply, error: secret }),
    () => Response.json({ choices: [{ message: { content: 42 } }] }),
    () => Response.json(reply, { headers: { 'content-length': '1048577' } }),
    () => Response.json({ ...reply, padding: 'x'.repeat(1048576) })]) {
    let calls = 0;
    const client = await connect({ ...env, SHUNGE_MODEL: 'one' }, async () => { calls++; return mock(); });
    await assert.rejects(client.chat(messages), /^Error: 模型(请求失败，请检查服务和配置|回复无效)。$/);
    assert.equal(calls, 1);
  }
});

test('超时中止请求', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = connect(env, (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  t.mock.timers.tick(60000);
  await assert.rejects(pending, /超时/);
});
