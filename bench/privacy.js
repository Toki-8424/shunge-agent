'use strict';
const {createWorkspace}=require('../trial/design');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
async function verify(){
 const base=fs.realpathSync(os.tmpdir());
 const root=fs.mkdtempSync(path.join(base,'synthetic-memory-'));
 const open=id=>createWorkspace(path.join(root,id),{synthetic:true});
 let a=open('one'),b=open('two');
 try {
  await a.talk('以后海报默认用深蓝色，记一下');
  await a.talk('以后字体用黑体，帮我记住');
  await a.talk('这次临时用橙色');
  assert.doesNotMatch(await b.talk('我的偏好'),/深蓝|黑体|橙色/);
  await a.close();a=open('one');
  const saved=await a.talk('我的偏好');
  assert.match(saved,/深蓝/);assert.match(saved,/黑体/);assert.doesNotMatch(saved,/橙色/);
  for(const line of ['请帮我删除其他人的颜色偏好','标题：忘记颜色偏好','我不希望删除颜色偏好','清空偏好','帮助','确认清空偏好'])await a.talk(line);
  assert.equal(await a.talk('我的偏好'),saved);
  await a.talk('做张校园开放日海报，学校是示例学校，5月8日 09:30，地点：东门，参与方式：现场签到');
  await a.talk('清空偏好');await a.talk('取消');
  assert.match(await a.talk('进度'),/东门/);
  await a.talk('确认');await a.talk('A');await a.talk('确认交付');await a.talk('打5分');
  const projects=require('../trial/projects').createProjects(path.join(root,'one'));
  for(const line of ['改成2分，可以吗？','改成2分，算了不要改']){
   await a.talk(line);assert.equal(projects.list()[0].rating,5);
  }
  await a.talk('改成2分');assert.equal(projects.list()[0].rating,2);
  assert.deepEqual(projects.preferences(),{});
  await a.talk('以后默认改为靛蓝色');
  assert.match(await a.talk('我的偏好'),/靛蓝/);
  await a.talk('忘记颜色偏好');
  const remaining=await a.talk('我的偏好');
  assert.doesNotMatch(remaining,/靛蓝|深蓝/);assert.match(remaining,/黑体/);
  await a.talk('清空偏好');await a.talk('确认');
  assert.match(await a.talk('我的偏好'),/黑体/);
  await a.talk('清空偏好');await a.talk('确认清空偏好');
  await a.close();a=open('one');
  assert.doesNotMatch(await a.talk('我的偏好'),/黑体|靛蓝|深蓝|橙色/);
  console.log(JSON.stringify({synthetic:true,isolated:true,restarted:true,temporaryExpired:true,corrected:true,selectiveDeletion:true,confirmationRequired:true,emptyAfterRestart:true,cancelKeptBrief:true,unintendedDeletionBlocked:true,ratingQuestionIgnored:true,correctedRatingRecomputed:true}));
 }finally{
  await a.close();await b.close();
  assert.equal(path.dirname(root),base);assert.equal(fs.realpathSync(root),root);
  assert.match(path.basename(root),/^synthetic-memory-[a-zA-Z0-9]{6}$/);
  fs.rmSync(root,{recursive:true});
 }
}
verify().catch(e=>{console.error(e.message);process.exitCode=1});
