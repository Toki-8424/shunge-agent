'use strict';
const $=id=>document.getElementById(id);
const main=document.querySelector('main');
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
const messages={EXPIRED:'请用首次打开链接的浏览器。会话过期或服务重启后，请回飞书对顺哥说“重新发一个画布链接”。',DENIED:'当前账号没有此操作权限，请联系项目负责人。',STALE:'版本已有变化，请先回到原私聊核对新版。',SIZE:'图片不能超过 8 MB。',MIME:'请换用清晰、有效的 JPG 或 PNG。',INVALID_LAYOUT:'修改超出允许范围，请撤销或调整参数。',LIMIT:'当前请求过多，请稍后重试。',INVALID:'内容未通过检查，请核对修改项。',FAILED:'操作未完成，请检查连接后重试。',REVIEW_FAILED:'没有收到审核回执，请先检查飞书原会话。'};
async function api(action,data={},image=false){
  const upload=data instanceof File;
  const res=await fetch(action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':upload?data.type:'application/json'},body:upload?data:JSON.stringify(data),signal:AbortSignal.timeout(60000)});
  if(!res.ok){let code;try{code=(await res.json()).error;}catch{}throw new Error(messages[code]||messages.FAILED);}
  return image?res.blob():res.json();
}
const labels={title:'主标题',subtitle:'副标题',school:'学校',action:'行动提示',location:'地点',date:'日期',hero:'主画面',qr:'二维码',background:'背景'};
const names={image:'图片',rect:'色块',path:'矢量路径',text:'文本',qr:'二维码',art:'插画'};
let original,doc,current,version,canUpload,prior=[],changes=[],cursor=0,marks=[],mode='edit',region,drag,done=false,saving=false,invalid=false;
let originalUrl,editedUrl,rendering=false,pending=false,serial=0,requestId,timer,renderTask,reviewed=false,saved=false,branch=false,typing=false;
const live=$('local'),uploads=new Map();
const canvas=$('canvas'),selection=$('selection');
const status=(s,bad=false)=>{ $('status').textContent=s;$('status').classList.toggle('bad',bad);$('status').classList.toggle('busy',s.endsWith('…')); };
const resting=()=>dirty()?'修改未保存':reviewed?'审核卡已发到飞书':branch?'分支已保存，请回飞书确认主版':saved?'已保存':'已同步原稿';
const errorText=(e,fallback=messages.FAILED)=>Object.values(messages).includes(e.message)?e.message:fallback;
const fail=e=>status(errorText(e),true);
const layer=()=>doc.layers.find(x=>x.id===current);
const dirty=()=>cursor>0;
const ops=()=>changes.slice(0,cursor).flatMap(c=>c.op?[c.op]:[]);
function locate(el,b){Object.assign(el.style,{left:b.x*100+'%',top:b.y*100+'%',width:b.w*100+'%',height:b.h*100+'%'});}
function fit(){
  const {w,h}=doc.canvas,box=$('surface').getBoundingClientRect();const k=Math.min(box.width/w,box.height/h);
  canvas.style.width=w*k+'px';canvas.style.height=h*k+'px';
  live.style.transform=`scale(${k})`;
}
// Compose a temporary, non-exportable frame from the authorized preview and layer data.
function localFrame(){
  // Keep the last full server render visible for effects that CSS cannot reproduce.
  live.hidden=!originalUrl||mode!=='edit'||!(pending||rendering||drag?.box||invalid)||doc.layers.some(l=>!l.hidden&&(l.type==='path'||['mask','texture','glow','gradient','blur'].some(k=>l.style?.[k])));
  if(live.hidden)return;
  const {w,h}=doc.canvas;
  live.style.width=w+'px';live.style.height=h+'px';live.style.setProperty('--badge',Math.max(12,w*.023)+'px');
  const fragment=document.createDocumentFragment();
  const byId=new Map(doc.layers.map(l=>[l.id,l]));
  for(const l of [...doc.layers].sort((a,b)=>a.z-b.z)){
    let p=l;while(p&&!p.hidden)p=byId.get(p.parent);if(p)continue;
    const node=document.createElement('div'),s=l.style||{},b=l.box;
    node.dataset.id=l.id;
    Object.assign(node.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px',transform:`rotate(${l.rotation||0}deg)`,borderRadius:(s.radius||0)+'px'});
    if(l.type==='rect')node.style.background=s.fill;
    else if(l.type==='text'){
      const span=document.createElement('span');span.textContent=l.text;node.append(span);
      Object.assign(node.style,{color:s.fill,fontFamily:(s.font==='serif'?'"Songti SC","Noto Serif CJK SC",':'')+'"PingFang SC","Noto Sans CJK SC",sans-serif',fontSize:s.fontSize+'px',fontWeight:s.weight||500,letterSpacing:(s.spacing||0)+'px',textAlign:s.align||'left'});
    }else if(uploads.has(l.assetRef)){
      const img=document.createElement('img');img.src=uploads.get(l.assetRef);img.style.objectFit=l.crop||'cover';node.append(img);
    }else{
      const src=original.layers.find(a=>a.id===l.id).box;
      const img=document.createElement('img');img.src=originalUrl;img.style.cssText=`position:absolute;left:${-src.x/src.w*100}%;top:${-src.y/src.h*100}%;width:${w/src.w*100}%;height:${h/src.h*100}%;object-fit:fill`;node.append(img);
    }
    fragment.append(node);
  }
  live.replaceChildren(fragment);
}
function selectedBox(b=layer()?.box){
  const l=layer();selection.hidden=mode!=='edit'||!l||l.hidden||l.lock||done;
  if(selection.hidden)return;
  const {w,h}=doc.canvas;
  locate(selection,{x:b.x/w,y:b.y/h,w:b.w/w,h:b.h/h});
  selection.style.transform=`rotate(${l.rotation||0}deg)`;
}
function toggleButtons(){
  $('undo').disabled=!cursor||saving||done;$('redo').disabled=cursor===changes.length||saving||done;
  $('save').disabled=!dirty()||saving||done;
  $('review').disabled=!originalUrl||saving||branch||reviewed&&!dirty();
  if(!saving){$('review').textContent=reviewed&&!dirty()?'已送审':'提交审核';$('save').textContent='保存';}
  $('add').disabled=!region||!$('comment').value.trim()||saving||done;
  $('tools').disabled=!originalUrl||!!layer()?.lock||saving||done||mode!=='edit';
  for(const k of ['mark','compare','edit'])$(k).disabled=!originalUrl||saving;
}
function renderMarks(){
  $('marks').replaceChildren();$('list').replaceChildren();
  if(mode==='mark')for(const [n,item] of [...prior,...marks].entries()){
    const pin=document.createElement('div');pin.className='pin';locate(pin,item.rect);
    const b=document.createElement('b');b.textContent=n+1;pin.append(b);$('marks').append(pin);
    const li=document.createElement('li');li.textContent=item.text;$('list').append(li);
  }
  $('area').hidden=!region||mode!=='mark';if(region)locate($('area'),region);
}
function update(){
  const l=layer();const editing=mode==='edit';
  $('mark').setAttribute('aria-pressed',String(mode==='mark'));$('edit').setAttribute('aria-pressed',String(editing));
  $('compare').setAttribute('aria-pressed',String(mode==='compare'));$('compare').textContent=mode==='compare'?'回到修改稿':'看原稿';
  $('properties').hidden=mode==='mark';$('comments').hidden=mode!=='mark';canvas.classList.toggle('marking',mode==='mark');
  const url=editing?editedUrl||originalUrl:originalUrl;if(url&&$('photo').getAttribute('src')!==url)$('photo').src=url;
  $('layer').replaceChildren();
  for(const a of [...doc.layers].sort((a,b)=>b.z-a.z)){
    const name=(labels[a.id]||names[a.type]||'元素')+' · '+(a.text||a.id).slice(0,18)+(a.hidden?'（已隐藏）':a.lock?'（已锁定）':'');
    $('layer').add(new Option(name,a.id,false,a.id===current));
  }
  $('hint').textContent=mode==='compare'?'当前显示初始原稿，回到修改稿后继续编辑。':l.lock?'此图层已锁定，可以在原稿上标注修改意见。':'点选图层后拖动位置，拖动右下角调整大小。';
  $('copy').hidden=$('font').hidden=l.type!=='text';$('text').value=l.text||'';
  $('fontSize').value=l.style?.fontSize||32;$('align').value=l.style?.align||'left';
  $('colorGroup').hidden=!['rect','text','path'].includes(l.type)||!!l.style?.gradient||l.style?.fill==='none';$('color').value=/^#[0-9a-f]{6}$/i.test(l.style?.fill)?l.style.fill:'#142e39';
  $('paintColors').replaceChildren();
  function paint(label,value,style){
    const el=document.createElement('label'),input=document.createElement('input');
    el.textContent=label;input.type='color';input.value=value;input.onchange=()=>apply({op:'setStyle',style:style(input.value)});
    el.append(input);$('paintColors').append(el);
  }
  if(l.style?.stroke)paint('描边颜色',l.style.stroke,stroke=>({stroke}));
  const g=l.style?.gradient;
  g?.colors.forEach((v,i)=>paint('渐变颜色 '+(i+1),v,color=>({gradient:{...g,colors:g.colors.with(i,color)}})));
  $('replace').hidden=!canUpload||!['art','image'].includes(l.type);
  for(const k of ['x','y','w','h'])$(k).value=Math.round(l.box[k]);
  $('hide').textContent=l.hidden?'显示图层':'隐藏图层';
  selectedBox();renderMarks();toggleButtons();localFrame();
}
function rebuild(){
  doc=structuredClone(original);marks=[];
  for(const step of changes.slice(0,cursor)){
    if(step.comment){marks.push(step.comment);continue;}
    const op=step.op,l=doc.layers.find(a=>a.id===op.layer);
    if(op.op==='setBox')l.box=op.box;
    if(op.op==='replaceText')l.text=op.value;
    if(op.op==='setStyle')l.style={...l.style,...op.style};
    if(op.op==='hide')l.hidden=op.value;
    if(op.op==='lock')l.lock=op.value;
    if(op.op==='replaceImage'){l.type='image';l.assetRef=op.assetRef;}
  }
}
function previews(){
  clearTimeout(timer);timer=null;
  if(rendering)return renderTask;
  return renderTask=renderFrames();
}
async function renderFrames(){
  rendering=true;
  while(pending&&!timer){
    pending=false;const thisId=serial;toggleButtons();status(saving?'正在核对修改…':originalUrl?'正在更新预览…':'正在载入原稿…');
    try{
      const operations=ops();let source=originalUrl;
      if(operations.length||!originalUrl){
        const blob=await api('preview',{baseVersion:version,ops:operations},true);
        if(thisId!==serial)continue;
        source=URL.createObjectURL(blob);
        if(!operations.length)originalUrl=source;
      }
      if(thisId!==serial)continue;
      if(editedUrl&&editedUrl!==originalUrl)URL.revokeObjectURL(editedUrl);
      editedUrl=source;$('photo').src=mode==='edit'?editedUrl:originalUrl;
      invalid=false;status(resting());
    }catch(e){if(thisId===serial){invalid=true;fail(e);}}
  }
  rendering=false;toggleButtons();if(!drag)localFrame();
}
function changed(input=false){
  requestId=undefined;rebuild();pending=true;invalid=false;serial++;clearTimeout(timer);
  if(input){localFrame();toggleButtons();}else update();
  status('修改未保存');timer=setTimeout(previews,300);
}
function append(step){
  if(saving||done)return;
  if(cursor>=512){status('请先提交这一批修改。',true);return;}
  changes.splice(cursor);changes.push(step);cursor++;changed();
}
function apply(op){if(mode==='edit'&&!layer().lock)append({op:{...op,layer:current}});}
function point(e){const r=canvas.getBoundingClientRect();return {x:clamp((e.clientX-r.left)/r.width,0,1),y:clamp((e.clientY-r.top)/r.height,0,1)};}
function hit(p,d){return [...d.layers].sort((a,b)=>b.z-a.z).find(l=>{
  if(l.hidden)return false;const b=l.box,rad=-(l.rotation||0)*Math.PI/180;
  const dx=p.x*d.canvas.w-b.x-b.w/2,dy=p.y*d.canvas.h-b.y-b.h/2;
  return Math.abs(dx*Math.cos(rad)-dy*Math.sin(rad))<=b.w/2&&Math.abs(dx*Math.sin(rad)+dy*Math.cos(rad))<=b.h/2;
});}
function wire(){
  $('layer').onchange=()=>{current=$('layer').value;update();};
  $('undo').onclick=()=>{if(cursor){cursor--;changed();}};$('redo').onclick=()=>{if(cursor<changes.length){cursor++;changed();}};
  $('text').oninput=()=>{
    if(saving||mode!=='edit'||layer().lock)return;
    if(typing)cursor--;
    if(cursor>=512){$('text').value=layer().text;return status('请先保存这一批修改。',true);}
    changes.splice(cursor);changes.push({op:{op:'replaceText',layer:current,value:$('text').value}});cursor++;typing=true;changed(true);
  };
  $('text').onblur=()=>{typing=false;};
  for(const k of ['color','fontSize','x','y','w','h'])$(k).oninput=()=>{
    if(saving||!originalUrl||layer().lock)return;
    const l=layer(),field=k==='color'?'fill':k,subject=['color','fontSize'].includes(k)?l.style:l.box;
    const value=k==='color'?$(k).value:Math.round(Number($(k).value));
    if(k!=='color'&&(!Number.isFinite(value)||value<0||value>50000))return;
    const old=subject[field],before=pending;subject[field]=value;pending=true;
    localFrame();selectedBox();subject[field]=old;pending=before;
  };
  for(const k of ['x','y','w','h'])$(k).onchange=()=>apply({op:'setBox',box:{...layer().box,[k]:Math.round(Number($(k).value))}});
  $('color').onchange=()=>apply({op:'setStyle',style:{fill:$('color').value}});
  $('fontSize').onchange=()=>apply({op:'setStyle',style:{fontSize:Math.round(Number($('fontSize').value))}});
  $('align').onchange=()=>apply({op:'setStyle',style:{align:$('align').value}});
  $('hide').onclick=()=>apply({op:'hide',value:!layer().hidden});$('lock').onclick=()=>apply({op:'lock',value:true});
  $('file').onchange=async()=>{
    const f=$('file').files[0];if(!f)return;$('file').value='';
    if(f.size>8*1024*1024)return status(messages.SIZE,true);
    status('正在验证图片…');const id=current;saving=true;toggleButtons();
    try{const {id:assetRef}=await api('upload',f);uploads.set(assetRef,URL.createObjectURL(f));saving=false;append({op:{op:'replaceImage',layer:id,assetRef}});}
    catch(e){fail(e);}finally{saving=false;toggleButtons();}
  };
  for(const id of ['edit','mark','compare'])$(id).onclick=()=>{mode=id==='compare'&&mode==='compare'?'edit':id;drag=null;update();status(mode==='edit'?resting():mode==='mark'?'标注定位于原稿':'原稿对照中');};
  $('comment').oninput=toggleButtons;
  $('add').onclick=()=>{
    const text=$('comment').value.trim();if(!region||!text)return;
    if(marks.length>=50||cursor>=512)return status('请先提交这一批修改。',true);
    const selected=hit({x:region.x+region.w/2,y:region.y+region.h/2},original);
    const comment={text,version,layer:selected?.id||null,rect:region};region=null;$('comment').value='';append({comment});
  };
  canvas.onpointerdown=e=>{
    if(!originalUrl||done||saving||mode==='compare'||!e.isPrimary||e.button!==0)return;
    const p=point(e),resize=e.target===$('handle');
    if(mode==='edit'){
      const item=resize?layer():hit(p,doc);if(!item)return;
      current=item.id;update();if(item.lock)return;
    }
    canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,p,resize,b:{...layer().box}};
  };
  canvas.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const p=point(e),{b,p:start,resize}=drag;
    if(mode==='mark'){
      const w=Math.max(.025,Math.abs(p.x-start.x)),h=Math.max(.025,Math.abs(p.y-start.y));
      region={x:Math.min(1-w,p.x,start.x),y:Math.min(1-h,p.y,start.y),w,h};renderMarks();toggleButtons();return;
    }
    const {w,h}=doc.canvas,dx=Math.round((p.x-start.x)*w),dy=Math.round((p.y-start.y)*h);
    drag.box=resize?{...b,w:clamp(b.w+dx,1,w-b.x),h:clamp(b.h+dy,1,h-b.y)}:{...b,x:clamp(b.x+dx,0,w-b.w),y:clamp(b.y+dy,0,h-b.h)};
    if(!drag.node){localFrame();drag.node=[...live.children].find(n=>n.dataset.id===current);}
    if(drag.node){const box=drag.box;Object.assign(drag.node.style,{transform:`translate(${box.x-b.x}px,${box.y-b.y}px) rotate(${layer().rotation||0}deg)`,width:box.w+'px',height:box.h+'px'});}
    selectedBox(drag.box);
  };
  canvas.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    canvas.onpointermove(e);const d=drag;drag=null;
    if(mode==='edit'&&JSON.stringify(d.b)!==JSON.stringify(d.box))apply({op:'setBox',box:d.box});else localFrame();
  };
  canvas.onpointercancel=()=>{drag=null;selectedBox();localFrame();};
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!['INPUT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();$(e.shiftKey?'redo':'undo').click();}});
  $('dismiss').onclick=()=>$('result').close();
  function notice(title,text){$('resultTitle').textContent=title;$('resultDetail').textContent=text;$('result').showModal();}
  async function submit(review){
    if(saving||!review&&!dirty()||review&&(branch||reviewed&&!dirty()))return;
    if($('comment').value.trim())return notice('还有一条意见未添加','请先添加标注或清空意见，再继续。');
    saving=true;toggleButtons();let sending=false;
    try{
      if(dirty()){
        $('save').textContent='保存中';status('正在保存…');
        if(invalid)pending=true;
        if(rendering||pending)await previews();
        if(invalid)return notice('修改还没保存',$('status').textContent);
        requestId??=crypto.randomUUID();status('正在保存…');
        const result=await api('save',{baseVersion:version,ops:ops(),comments:marks,requestId});
        prior=result.version===version?[...prior,...marks]:[];
        if(result.version!==version)reviewed=false;
        saved=true;version=result.version;branch=result.conflict;$('version').textContent=version;
        original=doc;changes=[];cursor=0;marks=[];region=null;requestId=undefined;
        if(originalUrl!==editedUrl)URL.revokeObjectURL(originalUrl);originalUrl=editedUrl;
        for(const url of uploads.values())URL.revokeObjectURL(url);uploads.clear();
        update();status(resting());$('save').textContent='保存';
        if(branch)return notice('已保留为独立分支',`其他人已修改原稿，你的版本 ${version} 已单独保存。请回飞书确认采用哪一稿，再打开主版提交审核。`);
        if(!review)return notice('已保存修改',`版本 ${version} 已保存。${$('review').hidden?'可以回飞书继续修改。':'需要审核时，点击“提交审核”。'}`);
      }
      sending=true;$('review').textContent='送审中';status('正在等待飞书回执…');
      const result=await api('review',{baseVersion:version});
      if(!result?.ok||result.version!==version)throw Error(messages.REVIEW_FAILED);
      reviewed=true;status(resting());notice('已提交审核',`版本 ${version} 的预览和审核卡已发到飞书。请回到原会话查看。`);
    }catch(e){
      const title=sending?'未确认送审状态':'保存未确认';status(title,true);
      notice(title,(sending?`版本 ${version} 已保留。`:'当前修改仍在本页。')+errorText(e,sending?messages.REVIEW_FAILED:messages.FAILED));
    }finally{saving=false;toggleButtons();}
  }
  $('save').onclick=()=>submit(false);$('review').onclick=()=>submit(true);
  window.addEventListener('beforeunload',e=>{if(dirty()&&!done){e.preventDefault();e.returnValue=true;}});
  new ResizeObserver(fit).observe($('surface'));
}
async function start(){
  if(location.pathname==='/editor/'){
    const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);
    if(!ticket)throw new Error(messages.EXPIRED);
    const {target}=await api('start',{ticket});location.replace(target);return;
  }
  const data=await api('load');version=data.version;canUpload=data.canUpload;original=data.doc;prior=data.comments;rebuild();
  reviewed=data.reviewed;saved=data.saved;branch=data.conflict;$('review').hidden=!data.canReview;
  if(data.canReview)$('help').textContent='提交审核会先保存修改，再把预览和审核卡发回飞书原会话。1 小时内可用同一浏览器重开原链接。';
  current=(doc.layers.find(l=>l.id==='title')||doc.layers.find(l=>!l.lock&&!l.hidden)||doc.layers[0]).id;
  $('version').textContent=version;$('size').textContent=`${doc.canvas.w} × ${doc.canvas.h} px`;
  $('welcome').hidden=true;main.hidden=false;wire();fit();update();pending=true;await previews();
}
start().catch(e=>{$('opening').textContent=e.message||messages.FAILED;});
