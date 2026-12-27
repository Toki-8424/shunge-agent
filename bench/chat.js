'use strict';
// This sandbox has no access to any real Feishu conversation or project.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createInterface}=require('node:readline/promises');
const {createWorkspace}=require('../trial/design');
const {interpret}=require('../trial/model');
async function main(){
  const glm=process.argv[2]==='--glm-synthetic';
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sg-play-'));
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let stop=false;
  const app=createWorkspace(dir,{
    synthetic:true,showFile:file=>console.info(file),
    interpret:glm?input=>interpret(input,{synthetic:true,onUsage:event=>{
      console.info('GLM',event.status,event.error||'OK',event.usage.total_tokens??'未知','tokens');
      if(event.error && event.error!=='invalid_response')stop=true;
    }}):undefined,
  });
  try{
    console.info('本次试验保存在临时目录，关闭后文件仍可能保留。',dir);
    if(glm){
      console.info('仅用虚构材料。输入与本轮文案可能经本机 Magpie 发送到 GLM 订阅服务，消耗额度。请先核实账户、费用与模型路由。');
      if(await rl.question('同意后输入「仅用虚构材料」继续\n')!=='仅用虚构材料')return;
    }
    console.info('输入需求开始，输入 /exit 退出。');
    for await(const line of rl){
      if(line.trim()==='/exit'||stop)break;
      if(!line.trim())continue;
      console.info(await app.talk(line.trim()));
      if(stop){console.info('模型请求异常，已停止本次试验。');break;}
    }
  } finally {rl.close();await app.close();}
}
main().catch(()=>{console.error('演练未完成');process.exitCode=1;});
