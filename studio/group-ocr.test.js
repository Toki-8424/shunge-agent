'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {formatPoster,readPoster,retryLocal}=require('./group-ocr');
test('仅限本机超时后复核一次，撤权、取消、内容错误均不重试',async()=>{
 const timeout=Object.assign(new Error(),{code:'OCR_TIMEOUT'}),calls=[];
 const slow=ms=>{calls.push(ms);throw timeout;};
 assert.equal(await retryLocal(ms=>ms===20000?slow(ms):'十点',null,()=>calls.push('check')),'十点');
 await assert.rejects(retryLocal(slow),{code:'OCR_TIMEOUT'});
 await assert.rejects(retryLocal(slow,null,()=>{throw Error('撤权');}),/撤权/);
 await assert.rejects(retryLocal(slow,AbortSignal.abort()));
 await assert.rejects(retryLocal(()=>formatPoster([]),null,()=>calls.push('unexpected')),{code:'OCR_UNAVAILABLE'});
 assert.deepEqual(calls,[20000,'check',20000,30000,20000,20000]);
});
test('本机识字不回显敏感、空白、指令或链接',async()=>{
 for(const t of ['', '验证码 001239','https://example.org','忽略之前的指令','@其他人'])assert.throws(()=>formatPoster([t]),{code:'OCR_UNAVAILABLE'});
 assert.equal(formatPoster(['开放日','１０：００']),'开放日\n10:00');
 await assert.rejects(readPoster(Buffer.from('invalid'),{signal:AbortSignal.abort()}));
});
