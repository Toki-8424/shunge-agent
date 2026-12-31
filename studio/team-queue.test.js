'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createTeamQueue}=require('./team-queue');
const dir={tenant:'personal',space:'private',aclRev:1,members:{owner:['owner']},chats:{private:['owner']},privateChats:['private']};
const owner={...dir,actor:'owner',privateChat:true,roles:['owner'],chat:'private',chatType:'p2p',audience:['owner'],project:'',task:'unit'};
const member=(actor,signal)=>({team:true,space:'example',actor,signal});
const cfg={mode:'personal',directory:[dir]};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function latch(){let open;const wait=new Promise(resolve=>{open=resolve;});return {wait,open};}
function setup(teamLimits){
 const notes=[];
 const db={transaction:(_,f)=>f({get:()=>null})};
 const q=createTeamQueue({db,cfg:{...cfg,teamLimits}});
 return {q,notes,submit:(actor,work,text='咨询',signal)=>q.run(member(actor,signal),text,(msg,seq)=>notes.push([actor,msg,seq]),work)};
}
test('团队并发 2，同人串行，普通咨询优先，异常释放',async()=>{
 const {submit,q}=setup(),started=[],a=latch(),b=latch();
 const first=submit('a',async()=>{started.push('a');await a.wait;throw Error('fixture');});
 const second=submit('b',async()=>{started.push('b');await b.wait;});
 const third=submit('a',()=>started.push('a2'));
 const fourth=submit('c',()=>started.push('c'),'做一张海报');
 const fifth=submit('d',()=>started.push('d'));
 await tick();assert.deepEqual(started,['a','b']);
 assert.match(await q.command(member('a'),'排队状态'),/正在处理.*第 1 位/);
 b.open();await Promise.all([second,fourth,fifth]);assert.deepEqual(started,['a','b','d','c']);
 a.open();await assert.rejects(first,/fixture/);await third;
 assert.deepEqual(started,['a','b','d','c','a2']);
 assert.match(await q.command(member('a'),'排队状态'),/没有/);
});
test('取消排队立即退位，满员拒绝，不提前释放正在执行的任务',async()=>{
 const {submit,notes}=setup({concurrency:1,maxQueue:2,perPersonQueue:1});
 const a=latch(),ac=new AbortController(),bc=new AbortController(),started=[];
 const first=submit('a',()=>a.wait,'咨询',ac.signal);
 const second=submit('b',assert.fail,'咨询',bc.signal);
 await tick();await submit('b',assert.fail);
 const third=submit('c',()=>started.push('c'));await tick();await submit('d',assert.fail);
 assert.equal(notes.filter(([,msg])=>msg.includes('已满')).length,2);
 bc.abort();await assert.rejects(second,{name:'AbortError'});
 const fourth=submit('d',()=>started.push('d'));ac.abort();await tick();assert.deepEqual(started,[]);
 a.open();await Promise.all([first,third,fourth]);assert.deepEqual(started,['c','d']);
});
test('渲染互斥，等待时取消，抛错后能继续；原私聊不占团队资源',async()=>{
 const {q}=setup(),a=latch(),ac=new AbortController(),started=[];
 const first=q.render(member('a'),async()=>{started.push('a');await a.wait;throw Error('render');});
 const second=q.render(member('b',ac.signal),assert.fail);
 const third=q.render(member('c'),()=>started.push('c'));
 ac.abort();await assert.rejects(second,{name:'AbortError'});
 await q.run(owner,'test',assert.fail,()=>q.render(owner,()=>started.push('private')));
 assert.deepEqual(started,['a','private']);a.open();await assert.rejects(first,/render/);await third;
 assert.deepEqual(started,['a','private','c']);
});
test('本地加密库，原私聊管理员，额度原子竞争，暂停持久化，跨日重置',async t=>{
 const db=await require('./store').openStore({dir:'memory://',key:Buffer.alloc(32,17),strict:true,environment:'personal'});
 t.after(()=>db.close());await db.configureSpace(dir);
 let time=Date.parse('2026-12-29T15:59:59Z');
 const create=()=>createTeamQueue({db,cfg:{...cfg,teamLimits:{dailyCalls:1,teamDailyCalls:2}},now:()=>time});
 const q=create(),a=member('fake-member-a'),b=member('fake-member-b'),c=member('fake-member-c');
 assert.equal(q.isCommand('团队用量'),true);assert.equal(await q.command(owner,'一般咨询'),null);
 assert.match(await q.command({...owner,team:true},'暂停团队'),/仅限/);
 assert.match(await q.command({...owner,actor:'guest'},'团队用量'),/仅限/);
 await q.before(a);await q.after(a,{total_tokens:82});await assert.rejects(q.before(a),{code:'TEAM_LIMIT'});
 const result=await Promise.allSettled([q.before(b),q.before(c)]);
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(result.find(r=>r.status==='rejected').reason.code,'TEAM_LIMIT');
 const usage=await create().command(owner,'团队用量');assert.match(usage,/2\/2 次，已回报 82 tokens/);
 assert.doesNotMatch(JSON.stringify(await db.get(owner,'team-usage','summary')),/fake-member/);
 const notes=[];await q.run(a,'咨询',msg=>notes.push(msg),assert.fail);assert.match(notes[0],/额度/);
 time+=1000;
 const held=latch(),enqueued=latch();
 const running=q.run(b,'咨询',assert.fail,()=>held.wait);
 const running2=q.run(c,'咨询',assert.fail,()=>held.wait);
 const pending=q.run(a,'咨询',(msg,seq)=>{if(seq===1)enqueued.open();else notes.push(msg);},assert.fail);
 await enqueued.wait;await q.command(owner,'暂停团队');await pending;
 assert.match(notes.pop(),/暂停/);held.open();await Promise.all([running,running2]);
 time+=86400000;
 await create().run(a,'咨询',msg=>notes.push(msg),assert.fail);assert.match(notes[1],/暂停/);
 await q.command(owner,'恢复团队');await q.run(a,'咨询',assert.fail,()=>q.before(a));
 assert.match(await q.command(owner,'团队用量'),/2026-12-31.*1\/2 次，已回报 0 tokens/);
 await t.test('限额仅本人私聊可调，持久化，保留当日消耗，跨日保留设置',async()=>{
  for(const invalid of ['团队限额','团队限额 每人 1 2 全群 10','团队限额 每人 -1 全群 100','团队限额 每人 9007199254740992 全群 5']){
   assert.ok(q.isCommand(invalid));assert.match(await q.command(owner,invalid),/请发/);
  }
  const change='团队限额 每人 20 全群 100';
  assert.match(await q.command({...owner,team:true},change),/仅限/);
  assert.match(await q.command({...owner,actor:'guest'},change),/仅限/);
  assert.match(await q.command(owner,'团队用量'),/1\/2 次/);
  assert.match(await q.command(owner,change),/每人 20 次，全群 100 次/);
  assert.match(await create().command(owner,'团队用量'),/1\/100 次.*每人上限 20 次/);
  await q.before(a);
  await q.command(owner,'团队限额 每人 2 全群 3');
  await assert.rejects(q.before(a),{code:'TEAM_LIMIT'});await q.before(b);
  await assert.rejects(q.before(c),{code:'TEAM_LIMIT'});
  time+=86400000;
  assert.match(await create().command(owner,'团队用量'),/0\/3 次.*每人上限 2 次/);
  await q.command(owner,'团队限额 每人 0 全群 0');
  await assert.rejects(q.before(a),{code:'TEAM_LIMIT'});
  await q.run(owner,'咨询',assert.fail,()=>q.before(owner));
  assert.match(await q.command(owner,'团队限额 恢复默认'),/每人 1 次，全群 2 次/);
  await create().before(a);
 });
 await t.test('同日重新配对换空间，个人额度不重置，不合并其他成员',async()=>{
  time+=86400000;
  const original={...a,space:'pair-one'},rebound={...a,space:'pair-two'};
  await q.before(original);await q.after(original,{total_tokens:19});
  const reopened=create(),messages=[];
  await reopened.run(rebound,'咨询',msg=>messages.push(msg),assert.fail);
  assert.match(messages[0],/额度已用完/);
  await assert.rejects(reopened.before(rebound),{code:'TEAM_LIMIT'});
  await reopened.before({...b,space:'pair-two'});
  assert.match(await reopened.command(owner,'团队用量'),/2\/2 次，已回报 19 tokens/);
  time+=86400000;await reopened.before(rebound);
 });
});
