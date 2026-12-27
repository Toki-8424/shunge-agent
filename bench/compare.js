'use strict';
// No personal data, file paths, actual conversations or private library items in model input.
// Usage: node bench/compare.js A --glm-synthetic (repeat for B, C, D).
const fs = require('node:fs');
const path = require('node:path');
const {renderDraft,inspectLayout} = require('../trial/art');
const group = process.argv[2];
const model = 'zcode/GLM-5.3-Flash';
const task = '为青芽示例学校的小学家长设计手机竖版招生直播海报。主题是机器人实验室的课程与入学答疑。6月9日 19:00，视频号，行动为搜索学校视频号。不要虚构优惠、承诺或嘉宾。参考素材仅供观察，不要声称是活动实景。';
const format = '只返回 JSON 对象 {"title":"主标题，最多14字","subtitle":"副标题，最多22字","style":"A 或 B 或 C 中的一个字母","reason":"设计选择原因，最多80字"}。A 蓝白建筑，B 暖色自然，C 深紫科技。';
const role = '你是校园视觉设计师。让家长三秒内读懂这场直播的主题和收获，主副标题信息互补，优先准确、清晰、可读。';
async function compare(){
 if(!/^[ABCD]$/.test(group)||process.argv[3]!=='--glm-synthetic')throw Error('Choose A, B, C or D and explicitly enable the synthetic model test');
 const extended=process.argv[4]==='--extended';
 const out=path.resolve(__dirname,'../outputs',group+(extended?'-extended':''));
 if(fs.existsSync(out))throw Error('Output exists, stop to avoid duplicate requests');
 const file=path.resolve(__dirname,'../trial/references/蓝天钟楼.jpg');
 const buffer=fs.readFileSync(file);
 if(require('node:crypto').createHash('sha256').update(buffer).digest('hex').slice(0,16)!=='192ef9467ad8234c')throw Error('Reference changed');
 const instructions=[task,format];
 if(group!=='A')instructions.push(role);
 if(['C','D'].includes(group)){
   const {designContext}=require('../trial/knowledge');
   const refs=require('../trial/references');
   const matches=await refs.findReferences({query:'机器人',style:'C'},{synthetic:true});
   instructions.push(JSON.stringify(designContext(task)).slice(0,1100),JSON.stringify(matches.slice(0,2).map(item=>({label:item.label,style:item.style,matchNote:item.matchNote,analysis:refs.referencePreview(item,{synthetic:true})?.analysis}))));
 }
 if(group==='D'){
   const {memoryContext}=require('./memory-context');
   instructions.push(await memoryContext());
 }
 fs.mkdirSync(out,{recursive:true});
 const start=Date.now();
 const response=await fetch('http://127.0.0.1:3425/v1/chat/completions',{method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(extended?150000:90000),headers:{'Content-Type':'application/json'},body:JSON.stringify({model,stream:false,max_tokens:extended?8192:4096,response_format:{type:'json_object'},messages:[{role:'user',content:[{type:'text',text:instructions.join('\n')},{type:'image_url',image_url:{url:`data:image/jpeg;base64,${buffer.toString('base64')}`}}]}]})});
 if(!response.ok)throw Error(`HTTP ${response.status}, Retry-After ${response.headers.get('retry-after')}`);
 const result=await response.json();
 if(result.model!==model)throw Error('Unexpected route');
 const usage=result.usage;
 fs.writeFileSync(path.join(out,'usage.json'),JSON.stringify({group,extended,usage,finish:result.choices?.[0]?.finish_reason}));
 const answer=JSON.parse(result.choices[0].message.content);
 if(!answer)throw Error('No usable JSON, check usage and finish reason');
 if(!['A','B','C'].includes(answer.style)||!['title','subtitle','reason'].every(k=>typeof answer[k]==='string'&&answer[k].length<200&&!/[<>\x00-\x1f]/.test(answer[k])))throw Error('Invalid response');
 const data={school:'青芽示例学校',time:'6月9日 19:00',platform:'视频号',action:'搜索学校视频号',title:answer.title,subtitle:answer.subtitle,style:answer.style};
 const report={group,model,ms:Date.now()-start,usage:{input:usage?.prompt_tokens,output:usage?.completion_tokens,total:usage?.total_tokens},data,reason:answer.reason,issues:inspectLayout(data)};
 fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(out,'poster.svg'),renderDraft(data));
 console.log(report);
}
compare().catch(e=>{console.error(e.message.slice(0,100));process.exitCode=1;});
