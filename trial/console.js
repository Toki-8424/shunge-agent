'use strict';
const {createInterface}=require('node:readline');
const path=require('node:path');
const {connect}=require('./provider');
const {createWorkspace}=require('./design');
async function run(){
 const provider=await connect();
 if(!provider)throw Error('请通过 SHUNGE_API 指定模型网关，个人 Magpie 可填 magpie。');
 if(process.argv[2]==='--check'){
  const result=await provider.chat([{role:'user',content:'接口测试，请只回复“连接成功”。'}]);
  console.log(`模型 ${provider.model} 返回有效文字（${result.length} 字符）。`);
  return;
 }
 const app=createWorkspace(path.join(__dirname,'个人项目','console'),{provider,showFile:file=>console.info(file)});
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
 try{
  console.log(await app.talk('帮助'),'\n输入 /exit 退出。');
  for await(const line of lines){
   const text=line.trim();
   if(text==='/exit')break;
   if(text)console.log(await app.talk(text));
  }
 }finally{lines.close();await app.close();}
}
run().catch(e=>{console.error(/^(?:请通过 SHUNGE_API|请明确指定|模型|喜鹊模式|返回模型)/.test(e.message)?e.message:'启动失败，请检查配置和项目目录。');process.exitCode=1;});
