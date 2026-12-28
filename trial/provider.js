'use strict';

const { isIPv4 } = require('node:net');
const MAGPIE_MODEL = 'codex/gpt-6.3-astra';
const MAX_BYTES = 1024 * 1024;

function baseUrl(raw) {
  const invalid = new Error('模型服务地址无效。');
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\\?#\s\x00-\x1f]/.test(raw) || raw.split('/')[2].includes('@')) throw invalid;
  let url;
  try { url = new URL(raw); } catch { throw invalid; }
  const host = url.hostname;
  const local = host === 'localhost' || host === '[::1]' || (isIPv4(host) && host.startsWith('127.'));
  if (url.username || url.password || (url.protocol !== 'https:' && !local)) throw invalid;
  const path = url.pathname.replace(/\/+$/, '') || '/v1';
  return url.origin + path.replace(/\/chat\/completions$/, '');
}

async function readJson(response) {
  if (!response.ok || response.redirected || !response.body) throw new Error();
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error();
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

async function connect(env = process.env, fetchImpl = global.fetch) {
  const api = env.SHUNGE_API?.trim();
  if (!api) return null;
  const magpie = api === 'magpie';
  const base = magpie ? 'http://127.0.0.1:3425/v1' : baseUrl(api);
  const key = magpie ? undefined : env.SHUNGE_API_KEY?.trim();
  let model = env.SHUNGE_MODEL?.trim();
  if (magpie) {
    if (model && model !== MAGPIE_MODEL) throw new Error('喜鹊模式仅支持指定模型。');
    model = MAGPIE_MODEL;
  }

  async function request(path, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const headers = {};
      if (key) headers.Authorization = `Bearer ${key}`;
      if (payload) headers['Content-Type'] = 'application/json';
      const response = await fetchImpl(base + path, {
        method: payload ? 'POST' : 'GET', headers, redirect: 'error',
        body: JSON.stringify(payload), signal: controller.signal,
      });
      return await readJson(response);
    } catch {
      throw new Error(controller.signal.aborted ? '模型请求超时。' : '模型请求失败，请检查服务和配置。');
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  if (!model) {
    const result = await request('/models');
    if (!Array.isArray(result?.data) || result.data.length !== 1) throw new Error('请明确指定一个模型。');
    model = result.data[0]?.id;
  }
  if (typeof model !== 'string' || !model || model.length>160 || /[\s\x00-\x1f]/.test(model) || (key && model.includes(key))) throw new Error('模型名称无效。');

  async function chat(messages) {
    if (!Array.isArray(messages) || !messages.length || messages.some(m =>
      typeof m?.role !== 'string' || !m.role.trim() || typeof m.content !== 'string')) {
      throw new Error('对话格式无效。');
    }
    const result = await request('/chat/completions', { model, messages, stream: false });
    if (magpie && result?.model !== MAGPIE_MODEL) throw new Error('返回模型不符，已停止。');
    const text = Array.isArray(result?.choices) && result.choices[0]?.message?.content;
    if (result?.error || typeof text !== 'string' || !text.trim()) throw new Error('模型回复无效。');
    return text;
  }
  return { model, chat };
}

module.exports = { connect };
