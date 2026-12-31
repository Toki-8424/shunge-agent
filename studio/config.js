'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const MODEL='codex/gpt-6.3-astra';
const roles=['owner','editor','reviewer','budget','admin'];
function hash(...args){return createHash('sha256').update(JSON.stringify(args)).digest('hex');}
function ensure(condition,code='DENIED'){if(!condition)throw Object.assign(Error(code),{code});}
function bytes(file,strict=true){
  ensure(path.isAbsolute(file),'FILE_PATH');const stat=fs.lstatSync(file);
  ensure(stat.isFile() && stat.nlink===1 && (!strict || (stat.mode&0o077)===0),'FILE_PERMISSIONS');
  return fs.readFileSync(file);
}
function resource(file,strict=true){return JSON.parse(bytes(file,strict).toString('utf8'));}
function personalOwner(){
  const dir=path.resolve(__dirname,'../trial/个人项目');ensure(fs.realpathSync(dir)===dir);
  const ids=fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isDirectory()&&/^[a-f0-9]{64}$/.test(f.name));
  ensure(ids.length===1,'BINDING');return ids[0].name;
}
function endpoint(url,local=false){const u=new URL(url);ensure(!u.username&&!u.password&&!u.hash&&!u.search&&(u.protocol==='https:'||local&&u.protocol==='http:'&&u.hostname==='127.0.0.1'),'ENDPOINT');return u;}
function teamLimits(env){
 const limits={};
 for(const [key,name,min,max=Number.MAX_SAFE_INTEGER] of [['concurrency','CONCURRENCY',1,2],['perPersonQueue','PER_PERSON_QUEUE',1],['maxQueue','MAX_QUEUE',1],['dailyCalls','DAILY_CALLS',0],['teamDailyCalls','TOTAL_DAILY_CALLS',0]]){
  const raw=env['SG_TEAM_'+name];if(raw===undefined)continue;
  const n=Number(raw);ensure(/^\d+$/.test(raw)&&Number.isSafeInteger(n)&&n>=min&&n<=max,'CONFIG');limits[key]=n;
 }
 return limits;
}
const studioDefaults=Object.freeze({stylePresets:true,interactive:true});
async function config(env=process.env){
 const mode=env.SG_MODE||'personal';ensure(['personal','enterprise'].includes(mode),'MODE');const local=mode==='personal';
 const dir=env.SG_DATA_DIR||path.join(os.homedir(),'Library','Application Support','ShungeLocal','studio');
 ensure(path.isAbsolute(dir)&&!dir.startsWith(path.resolve(__dirname,'..')+'/'),'DATA_DIR');
 if(!local)ensure(env.SG_DATA_DIR&&env.SG_SECRET_FILE&&env.SG_DIRECTORY_FILE&&env.SG_POLICY_FILE&&env.SG_FEISHU_CONFIG&&env.SG_DATABASE_URL&&env.SG_MODEL_URL&&env.SG_MODEL_ID&&env.SG_MODEL_KEY_FILE,'CONFIG');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});ensure(fs.lstatSync(dir).isDirectory()&&(fs.statSync(dir).mode&0o077)===0,'DATA_DIR');
 const keyFile=env.SG_SECRET_FILE||path.join(dir,'master.key');
 if(local&&!fs.existsSync(keyFile)){ensure(!fs.existsSync(path.join(dir,'db')),'MISSING_KEY');fs.writeFileSync(keyFile,randomBytes(32),{flag:'wx',mode:0o600});}
 const key=bytes(keyFile);ensure(key.length===32,'KEY_LENGTH');
 const owner=local?personalOwner():null;
 if(local){const pin=path.join(dir,'binding.sha256');
  if(!fs.existsSync(pin)){ensure(!fs.existsSync(path.join(dir,'db')),'BINDING');fs.writeFileSync(pin,owner,{flag:'wx',mode:0o600});}
  ensure(bytes(pin).toString()===owner,'BINDING');
 }
 const directory=local?[{tenant:'personal',space:'private',aclRev:1,members:{owner:roles},chats:{private:['owner']},privateChats:['private']}]:resource(env.SG_DIRECTORY_FILE);
 const policy=local?{version:1,retentionDays:30,budget:{currency:'CNY',tenant:0,space:0,task:0},egress:{model:true,search:true,media:false},approvals:{generate:false,paid:false,publish:false}}:resource(env.SG_POLICY_FILE);
 const model={id:local?MODEL:env.SG_MODEL_ID,url:local?'http://127.0.0.1:3425/v1/chat/completions':env.SG_MODEL_URL,effort:env.SG_MODEL_EFFORT||undefined,key:local?undefined:bytes(env.SG_MODEL_KEY_FILE).toString().trim(),vision:local||env.SG_VISION==='1',tools:local||env.SG_TOOLS==='1'};
 if(!local){ensure(/^\d+$/.test(env.SG_MODEL_MAX_CHARGE||''),'BUDGET');model.maxCharge=Number(env.SG_MODEL_MAX_CHARGE);model.currency=policy.budget.currency;ensure(Number.isSafeInteger(model.maxCharge)&&model.maxCharge<=policy.budget.task,'BUDGET');}
 endpoint(model.url,local);ensure(/\/(chat\/completions|responses)$/.test(model.url),'PROTOCOL');
 const origin=endpoint(local?'http://127.0.0.1:39388':env.SG_PUBLIC_URL,local).origin;
 if(!local){const v=require('./eval').validateDeployment(env,policy);ensure(v.ok,'DEPLOYMENT');ensure(directory.every(d=>d.tenant===policy.tenant)&&model.key,'DIRECTORY');}
 const feishu=resource(local?path.resolve(__dirname,'../data/feishu.json'):env.SG_FEISHU_CONFIG,!local);
 ensure([feishu.appId,feishu.appSecret].every(s=>typeof s==='string'&&s.trim()),'APP');
 const library=env.SG_MATERIAL_FILE?resource(env.SG_MATERIAL_FILE):undefined;
 const transition=local&&/^[\p{Script=Han} ]{2,32}$/u.test(env.SG_PREVIOUS_TOPIC||'')?env.SG_PREVIOUS_TOPIC:undefined;
 if(!local&&env.SG_CATALOG_URL){const url=endpoint(env.SG_CATALOG_URL);ensure(policy.egress.search&&policy.egress.origins.includes(url.origin));model.catalog={endpoint:url.href,key:bytes(env.SG_CATALOG_KEY_FILE).toString().trim(),origins:policy.egress.origins};}
  return {...studioDefaults,mode,owner,library,transition,teamLimits:local?teamLimits(env):undefined,verifyOwner:local?()=>personalOwner()===owner:undefined,store:{dir:path.join(dir,'db'),guardDir:env.SG_GUARD_DIR||path.join(dir,'revocations'),key,environment:mode,strict:true,connectionString:local?undefined:env.SG_DATABASE_URL},directory,model,feishu,policy,origin,editorPort:local?39388:Number(env.SG_EDITOR_PORT||39388),directoryFile:local?null:env.SG_DIRECTORY_FILE,policyFile:local?null:env.SG_POLICY_FILE,media:!local&&env.SG_MEDIA_CONFIG?resource(env.SG_MEDIA_CONFIG):null};
}
function context(cfg,{tenant,user,chat,group,task}){
 const local=cfg.mode==='personal';
 if(local&&!group){ensure(hash(chat,user)===cfg.owner);tenant='personal';user='owner';chat='private';}
 if(local&&group){
  ensure(cfg.team?.botId&&tenant&&tenant===cfg.directory.find(d=>d.team&&Object.hasOwn(d.chats,chat))?.sourceTenant);
  tenant='team';
 }
 const spaces=cfg.directory.filter(d=>d.tenant===tenant&&Object.hasOwn(d.chats,chat)&&d.chats[chat].includes(user));ensure(spaces.length===1);
 const {space,aclRev,chats,members,privateChats=[]}=spaces[0];ensure(privateChats.includes(chat)===!group);
 ensure(Object.hasOwn(members,user)&&chats[chat].length&& (group||chats[chat].length===1));
 if(local&&group)ensure(spaces[0].team===true&&user!==cfg.team.botId);
 return {tenant,space,actor:user,chat,chatType:group?'group':'p2p',privateChat:!group,project:'',roles:members[user],audience:chats[chat],aclRev,task,...(local&&group?{team:true,discussion:spaces[0].discussion===true}:{})};
}
module.exports={config,context,hash,ensure,endpoint,resource,MODEL,teamLimits,studioDefaults};
