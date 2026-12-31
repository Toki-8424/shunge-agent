'use strict';
const {decideStyle}=require('./style-session');
const {getStyle,previewStyle,abstractRules}=require('./style-catalog');
const {ensure}=require('./config');

// Only the three synthetic examples are shared. No user input enters this cache.
const previews=new Map();
function sample(id){
 if(!previews.has(id))previews.set(id,previewStyle(id).catch(error=>{previews.delete(id);throw error;}));
 return previews.get(id);
}
function refersToAsset(text,state,upload){
 if(!state.styleReference&&(!upload||state.styleSession?.pending))return false;
 return /^(?:就|用|选|要|按|看|还是|帮我|我想要)*(?:刚才那个|上次那个|那个|这个|第?[一二三123](?:个|张|款|号)?)(?:吧|呢|做|来做|。)?$/.test(text);
}
function displayName(id){return getStyle(id)?.name||'自由创作';}

// This state belongs only to the caller's conversation, never the shared project.
function decide({state,text,project,doc,automatic}){
 const session=state.styleProject===project?structuredClone(state.styleSession||{}):{};
 if(doc&&!session.awaitingBrief)session.styleId=doc.styleId;
 const result=decideStyle({text,session,preferences:structuredClone(state.stylePreferences||{}),hasDocument:!!doc});
 if(!result||result.unsolicited&&!automatic)return null;
 if(result.action==='apply'&&result.styleId!=='free')ensure(getStyle(result.styleId),'STYLE');
 return result;
}
function remember(state,choice,project){
 state.styleSession=choice.session;state.styleProject=project;state.stylePreferences=choice.preferences;
}
async function samples(choice,allowed){
 const parts=[{kind:'text',text:choice.reply}];
 if(choice.action==='show'&&choice.options?.length&&allowed){
  for(const [i,id] of choice.options.entries()){
   const style=getStyle(id);if(!style)continue;
   const buffer=await sample(id);
   parts.push({kind:'text',text:`${i+1} · ${style.name}（原创示意图）`},{kind:'image',buffer});
  }
 }
 return parts;
}
function instruction(choice){
 if(choice.styleId==='free')return '请用 create_draft 自由创作，不使用预设。\n'+(choice.newProject?choice.brief:'保留原稿所有文字及二维码，完整重排。');
 const action=choice.newProject?'使用 create_draft 提交标题、日期等实际文案，theme 传 paper。请勿杜撰未提供的信息。':'用 create_draft 和 theme paper 发起换风格。系统会沿用当前稿件全部文案和素材。';
 return `${action}本地系统负责套用以下规则，请对照实际画面复核。\n${abstractRules(choice.styleId)}\n${choice.newProject?choice.brief:''}`;
}
module.exports={decide,remember,samples,instruction,displayName,refersToAsset,abstractRules};
