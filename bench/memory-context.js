'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createPreferences}=require('../trial/preferences');
const {createProjects}=require('../trial/projects');
async function memoryContext(){
 const parent=fs.realpathSync(os.tmpdir());
 const root=fs.mkdtempSync(path.join(parent,'synthetic-preference-'));
 try {
  const memory=createPreferences(root);
  memory.handle('以后海报默认用深紫色，帮我记住');
  const saved=createPreferences(root).current('招生直播');
  assert.match(JSON.stringify(saved),/深紫|紫色/);
  const sample={school:'青芽示例学校',time:'6月9日 19:00',platform:'视频号',action:'搜索学校视频号',title:'机器人实验室',subtitle:'课程与入学答疑',style:'C'};
  const audit=createProjects(root).check(sample);
  assert.ok(audit.ok);
  const date=sample.time.match(/^(\d+)月(\d+)日 (\d+):(\d+)$/);
  assert.ok(date);
  const [,month,day,hour,minute]=date.map(Number);
  const stamp=new Date(Date.UTC(2026,month-1,day,hour,minute));
  assert.deepEqual([stamp.getUTCMonth()+1,stamp.getUTCDate(),stamp.getUTCHours(),stamp.getUTCMinutes()],[month,day,hour,minute]);
  return `本机虚构用户确认的偏好为${JSON.stringify(saved)}。工具已校验样稿的日期、时间和版式。成品会另列时间、平台和行动，不要在副标题中重复。请自行核对主题、对象、课程和入学答疑是否齐全。`;
 } finally {
  assert.equal(path.dirname(root),parent);
  assert.match(path.basename(root),/^synthetic-preference-[a-zA-Z0-9]{6}$/);
  assert.equal(fs.realpathSync(root),root);
  fs.rmSync(root,{recursive:true});
 }
}
module.exports={memoryContext};
