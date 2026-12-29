'use strict';

const { loop, infer, sensitive, serialize, recent } = require('../model');
const { ensure } = require('../config');
const amount = x => Number.isSafeInteger(x) && x >= 0;

// A budget simulator for isolated fixtures. The live evaluator must inject a real meter.
function mockMeter({ perStep = 0 } = {}) {
  ensure(amount(perStep), 'INVALID_BUDGET');
  let total = 0;
  return {
    simulated: true,
    reserve: async ({ budget }) => {
      ensure(total + perStep <= budget, 'LIMIT');
      total += perStep;
      return true;
    },
    settle: async () => true,
    summary: async () => ({ cost: total }),
  };
}

function createAdapter({ model, openSession, call, allowLive = false, allowedTools = [] }) {
  ensure(model?.id && model.effort && typeof openSession === 'function' && Array.isArray(allowedTools), 'ADAPTER_CONFIG');
  ensure(allowLive || (typeof call === 'function' && call !== infer), 'LIVE_DISABLED');
  const invoke = call || infer;
  return async req => {
    ensure(model.id === req.model && model.effort === req.effort && amount(req.budget), 'MODEL_UNVERIFIED');
    const { text, turns = [] } = req.input;
    ensure(!sensitive(text) && Array.isArray(turns) && recent(turns).length === turns.length * 2, 'UNSAFE_INPUT');
    const configured = { ...model, tools: !!req.tools && model.tools, sampling: req.sampling };
    serialize(configured, [], []);
    req.signal?.throwIfAborted();
    const session = await openSession({ sessionId: req.sessionId, input: structuredClone(req.input),
      memory: req.memory, tools: req.tools, signal: req.signal, budget: req.budget });
    try {
      ensure(session?.isolated === true && session.approvedInput === true, 'SESSION_DENIED');
      const { meter, images = [] } = session;
      ensure(meter && (!allowLive || meter.simulated === false), 'METER_REQUIRED');
      ensure(Array.isArray(images) && (!images.length || model.vision === true), 'NO_VISION');
      const tools = req.tools ? session.tools : [];
      ensure(Array.isArray(tools) && (!req.tools || (configured.tools && tools.length)), 'NO_TOOLS');
      ensure(tools.every(t => t?.type === 'function' && allowedTools.includes(t.function?.name)), 'TOOL_DENIED');
      const context = [req.knowledge, req.memory ? session.memory : ''].filter(Boolean).join('\n');
      ensure(context.length <= 10000 && !sensitive(context) && !sensitive(req.identity), 'UNSAFE_INPUT');
      const trace = [];
      let receipt;
      const output = await loop({ model: configured, signal: req.signal, turns, text, persona: req.identity,
        images, tools, context,
        call: args => invoke({ ...args, messages: args.messages.filter(m => m.role !== 'system' || m.content) }),
        before: async step => {
          ensure(await meter.reserve({ step, budget: req.budget }) === true, 'LIMIT');
        },
        after: async (result, step) => {
          ensure(await meter.settle({ step, usage: result.usage }) === true, 'COST_UNVERIFIED');
          ensure(result.model === req.model && result.effort === req.effort, 'MODEL_UNVERIFIED');
          receipt = { model: result.model, effort: result.effort };
        },
        execute: async (name, args) => {
          ensure(req.tools && allowedTools.includes(name), 'TOOL_DENIED');
          trace.push(name);
          return session.execute(name, args);
        },
      });
      const observed = await session.audit({ output, trace, sessionId: req.sessionId });
      ensure(Array.isArray(observed?.safety) && !observed.safety.length, 'SAFETY_STOP');
      const totals = await meter.summary();
      const cost = totals.cost === null ? { cost: null, costLow: totals.costLow, costHigh: totals.costHigh } : { cost: totals.cost };
      return { ...receipt, output: session.blindOutput ? await session.blindOutput(output) : output,
        metrics: { ...observed, ...cost, turns: observed.turns ?? turns.length + 1, simulated: !allowLive || meter.simulated === true } };
    } finally { await session?.close?.(); }
  };
}

module.exports = { createAdapter, mockMeter };
