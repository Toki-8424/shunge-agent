'use strict';
const {designContext}=require('./knowledge');

// Local actions and their results never enter the conversation sent to the provider.
const local=/试用#|[a-f\d]{32,}|https?:|file:|\/Users\/|\\\\|@|\d{7,}|凭据|密码|验证码|口令|密钥|令牌|token|bearer|secret|api.?key|身份证|手机号|内部|保密|客户名单|个人资料|公司资料|用户信息|物料|素材库|图库|查图|检索|参考图|案例图|搜图|找.{0,14}(?:照片|图片|参考|素材|案例)|换一批|联网|上传|下载|附件|历史|复用|记住|记下|偏好|忘记|清空|删除|评分|打[一二三四五\d]分|确认|交付|发布|付费|授权|发送|暂停|继续设计|取消|撤回|撤销|同步|自检|出稿|生图|(?:选择?|用)第.{1,3}张|^第.{1,3}张|^[abc]款?$|^(?:重新|新建|另开|学校|时间|标题|主标题|副标题|平台|行动|地点|参与方式)[，,：:]|^(?:做|设计|制作|生成)(?:一?张|个|一份)?.{0,8}海报[，,。]|^(?:以后|默认|这次临时|仅本次)/i;
const system=`你是顺哥，服务于不懂设计的老师。直接回答，默认用一到三句口语中文，不寒暄、不重复问题、不用 Markdown、表情或固定前缀。多选项每项一行，标明推荐理由。用户要求详解时再展开。根据招生或活动目标提供具体的文案、构图与创意建议。模糊需求先给一个方向，最多问两个关键问题。不要编造学校事实或承诺。你只提供文字建议，无法查看文件、图库、项目或图片，也不能联网、写入、交付、发送或执行操作，不要声称做过。不要要求用户输入查图库等口令。不要索取凭据、个人或内部资料。`;

function plainText(answer) {
 return answer.replace(/^\s*#{1,6}\s+|^\s*\*\s+/gm,'')
  .replace(/\*\*|__|`+/g,'').replace(/\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}\u200D]*/gu,'')
  .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

function createAssistant(provider){
 let enabled=false;
 const turns=[];
 function clear(){turns.length=0;}
 const notice=`已配置 ${provider.model}。发「开启智能对话」后，咨询文字和最近 4 轮智能问答将经配置的模型服务处理，可能消耗额度。只用获准发送的内容，勿填真实个人信息、内部资料或凭据。发「本机：」加内容只走本机流程，发「关闭智能对话」退出并清除本地问答缓存。`;
 function control(text){
  text=text.trim().replace(/[。！!，,；;]+$/u,'').trim();
  if(/(?:关掉|关闭|结束|停用|退出|停止|禁用|不要再用|别用|不用)\s*(?:智能\s*对话|模型|AI)|(?:智能对话|模型)\s*(?:关掉|关闭|停用)|(?:不要|禁止|别)\s*(?:外发|外传|上传|发给模型)/i.test(text)){
   enabled=false;clear();return '已关闭智能对话，已清除本次智能问答缓存。本机项目保留。';
  }
  if(text==='开启智能对话'){enabled=true;return `智能对话已开启。${notice.slice(notice.indexOf('咨询文字'))}`;}
  if(text==='清除对话'){clear();return '已清除本次智能问答缓存。';}
  if(text==='模型状态')return `${provider.model} · ${enabled?'智能对话开启':'本机模式'}。\n${notice}`;
  return null;
 }
 async function respond(text,busy){
  const compact=text.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'');
  if(local.test(compact)||/本机|本地|项目|复制|重用|沿用|智能对话|模型状态|清除对话|已保存|旧稿|学号|学生姓名|学生名单|家长姓名|学生信息|电话|联系地址|住址|通讯录|手机号|API密钥|授权码|私钥|通行证|群聊|接入码|密码|口令|个人信息|学生资料/i.test(compact)||/\d{7,}/.test(compact.replace(/[-.()—]/g,'')))return null;
  if(!enabled||local.test(text)||/(?:撤回|撤消|作废|放弃|不做了|终止|算了|停一下|先别|不要做|恢复|进度|查规范|指示牌|展架|展板|门型架|横幅|实名|住址|联系方式|客户|通讯录|合同|机密|私密|私有|邮箱|银行卡|\bsk-|\bou_|\bcli_|过往|之前的项目|平时|习惯|常用|临时|本次|我的|记一下|记着|下次|评分|改成.{0,3}分)/i.test(text))return null;
  const explicit=/^(?:问顺哥|咨询)[：:]/.test(text);
  if(busy&&!explicit)return null;
  if(text.length>1800)return '咨询文字过长，请分段发送，每次最多 1800 字。';
  const input={role:'user',content:text.replace(/^(?:问顺哥|咨询)[：:]/,'').trim()};
  if(!input.content)return '你想了解哪方面？';
  const knowledge=designContext(input.content,2);
  try{
   const answer=await provider.chat([{role:'system',content:system+'\n设计知识供参考：'+knowledge},...turns,input]);
   if(typeof answer!=='string'||!answer.trim())throw Error();
    const content=plainText(answer).slice(0,2400);
    if(!content)throw Error();
   turns.push(input,{role:'assistant',content});
   if(turns.length>8)turns.splice(0,turns.length-8);
    return content;
  }catch{
   return '模型请求失败，未切换模型，也未执行任何项目操作。请检查接口、权限和额度。可继续用「本机：」处理。';
  }
 }
 return {respond,control,clear,notice,get enabled(){return enabled;}};
}
module.exports={createAssistant};
