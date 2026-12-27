'use strict';
const {subjectOf,illustration:drawSubject}=require('./illustrations');

const liveFields = {
  school: ['学校', 22, '学校名称待确认'], title: ['主标题', 20, '招生直播'],
  subtitle: ['副标题', 30, '走进校园，了解招生信息'], time: ['直播时间', 24, '时间待确认'],
  platform: ['直播平台', 22, '平台待确认'], action: ['行动提示', 14, '关注直播']
};
function fieldsOf(input) {
  if (input?.kind!=='event') return liveFields;
  return {
    school:liveFields.school,
    title:['主标题',20,typeof input.topic==='string' && input.topic.trim() || '校园开放日'],
    subtitle:['副标题',30,'走进校园，和我们面对面交流'],
    time:['活动时间',24,'时间待确认'],platform:['活动地点',22,'地点待确认'],
    action:['参与方式',14,'参与方式待确认']
  };
}
const scriptData = value=>JSON.stringify(value).replace(/</g,'\\u003c');
const themes = {
  A: ['蓝白简约', '#f3f9ff', '#072c5c', '#007BFF', '#fff', '#fff'],
  B: ['暖橘插画', '#fff2d5', '#592e20', '#954419', '#ffdf91', '#fff9e7'],
  C: ['深紫科技', '#130e32', '#f5f2ff', '#77f6e5', '#241d4d', '#130e32']
};
const xml = value => value.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'}[c]));
const repeat = (n, fn) => Array.from({length:n}, (_, i) => fn(i)).join('');
const styleOf = input => ['A','B','C'].includes(input?.style) ? input.style : 'A';

function phrases(event) {
  const common=['机器人','实验室','小升初','幼升小','报名','开放日','亲子','家长','校园','专场','课程'];
  return event?common:common.concat('招生','直播');
}

// Shared with the offline editor. Keep it independent of the surrounding module.
function layout(value, limit, width, size, headline, words) {
  const chars = Array.from(value.replace(/[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff\u202a-\u202e\u2066-\u2069]/gu, ' ').trim());
  const clipped = chars.length > limit;
  if (clipped) chars.splice(limit - 1, chars.length, '…');
  let split = headline && chars.length > 8 ? Math.ceil(chars.length / 2) : chars.length;
  if (split < chars.length) {
    const text=chars.join('');
    const cost=i=>{
      const left=chars.slice(0,i).join(''), right=chars.slice(i).join('');
      const broken=words.some(w=>text.includes(w) && Array.from(w).some((_,j)=>j && left.endsWith(w.slice(0,j)) && right.startsWith(w.slice(j))));
      return Math.abs(i-split)+(broken?8:0)+(/^[·，。！？：、）】]/.test(right)?12:0);
    };
    split=[split,split-1,split+1,split-2,split+2].sort((a,b)=>cost(a)-cost(b))[0];
  }
  const lines = [chars.slice(0, split).join('')];
  if (split < chars.length) lines.push(chars.slice(split).join(''));
  const units=s=>Array.from(s).reduce((sum,c)=>sum+(/[0-9]/.test(c) ? .64 : /[ :./-]/.test(c) ? .42 : 1),0);
  const fit = Math.floor(width / Math.max(1, ...lines.map(units)) / 1.06);
  return {lines, size:Math.min(size, fit, lines.length > 1 ? 96 : 180), clipped};
}

function architecture() {
  return `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#ecf7ff"/><stop offset="1" stop-color="#81c7ff"/></linearGradient>
  <linearGradient id="glass"><stop stop-color="#004ec4"/><stop offset="1" stop-color="#159aff"/></linearGradient></defs>
  <circle cx="687" cy="981" r="382" fill="url(#sky)"/>
  <g stroke="#66baff" fill="none" stroke-width="2">${repeat(5,i=>`<ellipse cx="550" cy="995" rx="${620+i*17}" ry="${227+i*13}" transform="rotate(-23 550 995)"/>`)}</g>
  <path fill="#b7ddff" d="M0 1070L276 959V1220L0 1300Z"/>
  <path fill="url(#glass)" d="M0 1212L668 839V1341H0Z"/>
  <path fill="#074797" d="M668 839L1080 1048V1341H668Z"/>
  <g stroke="#c5ebff" stroke-width="5">${repeat(16,i=>`<path d="M${i*41} ${1212-i*23}V1340"/>`)}</g>
  <g stroke="white" stroke-width="24" fill="none">${repeat(4,i=>`<path d="M-30 ${1205+i*58}L668 ${821+i*112}L1120 ${1052+i*75}"/>`)}</g>
  <path d="M410 1342V1140A160 160 0 0 1 730 1140V1342H676V1140A106 106 0 0 0 464 1140V1342Z" fill="#fff"/>
  <path d="M-5 1342Q435 1199 1100 1302V1390H-5Z" fill="#f3f9ff"/>
  <path d="M95 971Q254 741 445 821T750 682" stroke="#007BFF" stroke-dasharray="10 14" stroke-width="4" fill="none"/>
  <g transform="translate(0 48)"><path d="M589 672L936 564L779 792L747 701Z" fill="#007BFF"/><path d="M747 701L936 564L707 680Z" fill="#fff"/><path d="M747 701L713 765L779 792Z" fill="#0046a8"/></g>`;
}

function landscape() {
  return `<circle cx="520" cy="1000" r="365" fill="#ffc150"/>
  <g fill="none" stroke="#eea746" stroke-width="4">${repeat(27,i=>`<path transform="rotate(${i*7-91} 520 1000)" d="M520 632v-${i%2?7:14}"/>`)}</g>
  <g fill="#fffbeb">${[[-40,805],[736,864],[55,967]].map(([x,y])=>`<path transform="translate(${x} ${y})" d="M0 0Q20-53 92-40C105-147 255-130 262-43Q341-57 362 0Z"/>`).join('')}</g>
  <path fill="#f59747" d="M0 1160Q243 844 621 1082T1080 947V1357H0Z"/>
  <path fill="#438979" d="M0 1060C207 997 371 1243 659 1104S987 947 1080 979V1357H0Z"/>
  <path fill="#155c55" d="M0 1187Q310 1088 590 1213T1080 1112V1357H0Z"/>
  <g stroke="#522f21" stroke-width="6" stroke-linejoin="round"><path fill="#ef8a39" d="M128 1089L491 1195L886 1056L984 1148L549 1323L77 1177Z"/>
  <path fill="#ffce89" d="M120 1032L531 1169L922 1012L947 1132L542 1294L105 1155Z"/>
  <path fill="#fff9df" d="M120 1032Q368 979 531 1169Q633 958 922 1012L942 1107Q734 1096 542 1260Q364 1116 108 1130Z"/>
  <path fill="none" d="M531 1169L542 1260M355 915q34-10 48 20q15-42 49-43M702 779q23-7 36 19q12-33 38-32"/>
  <path stroke-width="4" fill="none" d="M540 1158C687 948 457 963 531 829"/>
  <path fill="#ff873d" d="M531 850L426 727L506 641L625 706Z"/><path fill="#fff7da" d="M531 850L506 641L625 706Z"/><path d="M426 727L625 706"/></g>
  <path fill="#fff2d5" d="M0 1274Q204 1310 303 1350H785L1080 1264V1370H0Z"/>`;
}

function cosmos() {
  return `<defs><radialGradient id="aura"><stop stop-color="#8340fd"/><stop offset="1" stop-color="#130e32" stop-opacity="0"/></radialGradient>
  <linearGradient id="beam" x2="1" y2="1"><stop stop-color="#77f6e5"/><stop offset=".52" stop-color="#9683ff"/><stop offset="1" stop-color="#502fcd"/></linearGradient></defs>
  <circle cx="540" cy="959" r="565" fill="url(#aura)"/>
  ${repeat(70,i=>`<circle cx="${(i*199)%1080}" cy="${620+(i*i*29)%699}" r="${i%4+1}" fill="#dddbff"/>`)}
  <g fill="none" stroke="url(#beam)" transform="rotate(-22 540 960)">
  <circle cx="540" cy="960" r="291" fill="#211350" stroke-width="8"/>
  ${repeat(10,i=>`<ellipse cx="540" cy="960" rx="${28+i*26}" ry="290" stroke-width="2"/><ellipse cx="540" cy="960" rx="290" ry="${23+i*26}" stroke-width="2"/>`)}
  <ellipse cx="540" cy="960" rx="563" ry="139" stroke-width="13"/><ellipse cx="540" cy="960" rx="601" ry="170" stroke-width="2"/>
  <circle cx="89" cy="1044" r="29" fill="#77f6e5"/><circle cx="937" cy="861" r="17" fill="#fff"/></g>
  <path fill="#77f6e5" d="M452 823L685 960L452 1097Z"/><path fill="#fff" d="M452 823L685 960L502 959Z"/>
  <path fill="#fff" d="M844 620Q845 679 913 684Q847 688 844 771Q838 692 771 684Q839 678 844 620Z"/>`;
}

function paletteOf(input) {
  const p = input?.palette;
  return Array.isArray(p) && p.length===4 && Array.from(p).every(c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c)) ? Array.from(p) : null;
}

function contrast(bg, preferred) {
  function light(color) {
    if(color.length===4) color=color.replace(/[^#]/g,c=>c+c);
    return color.slice(1).match(/../g).reduce((sum,hex,i)=>{
      const c=parseInt(hex,16)/255;
      return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
    },.05);
  }
  const a=light(bg), b=light(preferred);
  return Math.max(a/b,b/a)>=4.5 ? preferred : a>.229 ? '#000000' : '#ffffff';
}

function poster(input, style, boxes) {
  const event=input?.kind==='event';
  const fields=fieldsOf(input);
  const palette=paletteOf(input);
  let [,paper, ink, accent, panel, reverse] = themes[style];
  const subject=subjectOf(input);
  const analysis=input?.referenceAnalysis;
  const ratio=(value,fallback)=>Number.isFinite(value) && value>=0 && value<=1?value:fallback;
  const offset=Math.round((ratio(analysis?.focusX,.5)-.5)*160);
  const rise=Math.round((ratio(analysis?.focusY,.5)-.5)*70);
  const scale=1-ratio(analysis?.spaceRatio,0)*.12;
  const fallback=subject==='general';
  let illustration = fallback ? {A:architecture,B:landscape,C:cosmos}[style]() : drawSubject(subject,style,palette,{scale,offset,rise});
  if (palette) {
    const [main,dark,light,highlight]=palette;
    paper=style==='C'?dark:light;
    panel=paper;
    ink=contrast(paper,style==='C'?light:dark);
    accent=main;
    reverse=contrast(main,light);
    const colors={'#f3f9ff':paper,'#fff2d5':paper,'#130e32':paper,'#007BFF':main,'#004ec4':dark,'#159aff':highlight,'#ffc150':highlight,'#438979':main,'#155c55':dark,'#77f6e5':highlight,'#8340fd':main,'#9683ff':main};
    if (fallback) illustration=illustration.replace(/#[0-9a-f]{6}/gi,color=>colors[color]||color);
  }
  if(fallback && analysis) illustration=`<svg y="615" width="1080" height="740" viewBox="0 615 1080 740" overflow="hidden"><g transform="translate(${540+offset} ${985+rise}) scale(${scale}) translate(-540 -985)">${illustration}</g></svg>`;
  const longTitle=Array.from(input?.title||fields.title[2]).length>8;
  const shortAlign=['left','center','right'].includes(analysis?.layout)?analysis.layout:style==='B'?'center':'left';
  const align=longTitle?'left':shortAlign;
  const center=align==='center', end=align==='right';
  const headingX=center?540:end?1004:76;
  const buttonColor=style==='A'&&!palette?'#0065d4':accent;
  const onAccent=contrast(buttonColor,reverse);
  const english=event?'CAMPUS EVENT':subject==='robot'?'ROBOTICS LAB':subject==='family'?'CAMPUS LIVE':'ADMISSIONS LIVE';
  function layer(key, x, y, width, maxSize, color=ink, middle=false, weight=700) {
    const [,limit,fallback] = fields[key];
    const raw = typeof input?.[key] === 'string' && input[key].trim() ? input[key] : fallback;
    const pos=input?.layout?.[key];
    const bounded=(n,min,max,otherwise)=>Number.isInteger(n)&&n>=min&&n<=max?n:otherwise;
    const dx=bounded(pos?.x,-1080,1080,0),dy=bounded(pos?.y,-1920,1920,0);
    const transform=dx||dy?` transform="translate(${dx} ${dy})"`:'';
    const {lines,size} = layout(raw,limit,width,bounded(pos?.size,16,180,maxSize),key==='title',phrases(event));
    if (boxes) lines.forEach((line,i)=>{
      const w=Array.from(line).reduce((n,c)=>n+(/[\x20-\x7e]/.test(c) ? 0.59 : 1)*size,0);
      const left=x+dx-(middle==='end'?w:middle?w/2:0), baseline=y+dy+(i-(lines.length-1)/2)*size*1.15;
      const surface=key==='action'?buttonColor:(key==='time'&&style==='C')?accent:['time','platform'].includes(key)?panel:paper;
      boxes.push([fields[key][0],left,baseline-size*.88,left+w,baseline+size*.12,key,size,color,surface]);
    });
    return `<text data-field="${key}" data-width="${width}" data-max="${maxSize}"${transform} x="${x}" y="${y}" font-weight="${weight}" font-size="${size}" fill="${color}" text-anchor="${middle==='end'?'end':middle?'middle':'start'}">${lines.map((line,i)=>`<tspan x="${x}" dy="${(i ? 1 : -(lines.length-1)/2)*size*1.15}">${xml(line)}</tspan>`).join('')}</text>`;
  }
  return `<g font-family="PingFang SC, Microsoft YaHei, sans-serif" fill="${ink}" data-short-align="${shortAlign}">
  <rect width="1080" height="1920" fill="${paper}"/>
  ${illustration}
  <path d="M76 152H1004" stroke="${ink}" opacity=".23" stroke-width="2"/>
  <circle id="${style}-mark" cx="90" cy="95" r="13" fill="${accent}"/>
  <text x="1005" y="106" text-anchor="end" font-size="28" font-weight="700" letter-spacing="4">${event?'EVENT':'LIVE'}</text>
  <text data-eyebrow="true" x="${headingX}" y="222" text-anchor="${end?'end':center?'middle':'start'}" fill="${contrast(paper,accent)}" font-size="28" letter-spacing="6">${english}</text>
  <rect x="60" y="1368" width="960" height="265" rx="${style==='C'?12:42}" fill="${panel}" stroke="${accent}" stroke-opacity=".27" stroke-width="2"/>
  ${style==='C'?`<path d="M60 1498V1368H1020V1498Z" fill="${accent}"/>`:style==='A'?`<rect x="60" y="1403" width="12" height="63" rx="6" fill="${accent}"/>`:`<path d="M100 1499H980" stroke="${ink}" stroke-dasharray="9 12" stroke-width="3" opacity=".45"/>`}
  <path d="M105 1500H975" stroke="${ink}" opacity=".21"/>
  <g fill="${ink}" font-size="36" font-weight="600"><text x="101" y="1449" fill="${style==='C'?onAccent:ink}">${fields.time[0]}</text><text x="101" y="1580">${fields.platform[0]}</text></g>
  <rect x="60" y="1672" width="960" height="134" rx="${style==='B'?67:22}" fill="${buttonColor}"/>
  <text x="540" y="1876" text-anchor="middle" font-size="26" letter-spacing="3">具体信息以校方发布为准</text>
  <g data-slot="photo"></g><g data-slot="logo"></g><g data-slot="qr"></g>
  ${layer('school',124,108,680,39)}
  ${layer('title',headingX,421,928,166,ink,end?'end':center,900)}
  ${layer('subtitle',headingX,576,922,46,ink,end?'end':center,500)}
  ${layer('time',280,1454,705,68,style==='C'?onAccent:ink,false,900)}${layer('platform',280,1583,705,49)}
  ${layer('action',540,1761,855,66,onAccent,true,800)}</g>`;
}

// Conservative glyph estimates for offline preflight, based on the actual rendered lines.
function inspectLayout(input={}) {
  const style=styleOf(input);
  const event=input?.kind==='event';
  const boxes=[[event?'活动标记':'直播标记',event?892:925,80,1004,112],['英文标记',76,195,1004,227],
    ['时间标签',101,1417,245,1454],[event?'地点标签':'平台标签',101,1548,245,1585],['底部说明',380,1852,700,1882]];
  poster(input,style,boxes);
  const issues=new Set();
  for (let i=5;i<boxes.length;i++) {
    const [name,l,t,r,b,key,size,color,surface]=boxes[i];
    if ((key==='time'||key==='action') && size<30) issues.add(name+'字号偏小，请精简文字或放大字号');
    if (key==='action' && (l<60||r>1020||t<1672||b>1806)) issues.add(name+'超出行动提示区');
    if (key==='time' && style==='C' && (l<60||r>1020||t<1368||b>1498)) issues.add(name+'超出时间色块');
    if (contrast(surface,color)!==color) issues.add(name+'文字与背景对比不足');
    if (l<0 || t<0 || r>1080 || b>1920) issues.add(name+'可能越界');
    if (r>0 && l<1080 && b>615 && t<1358) issues.add(name+'侵入主插画区域');
    for (const [other,x,y,x2,y2] of boxes.slice(0,i)) {
      if (name!==other && Math.min(r,x2)-Math.max(l,x)>4 && Math.min(b,y2)-Math.max(t,y)>4) issues.add(name+'与'+other+'可能重叠');
    }
  }
  return [...issues];
}

function renderDraft(input={}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">${poster(input,styleOf(input))}</svg>`;
}
function renderStyles(input={}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1720" height="1110" viewBox="0 0 1720 1110"><rect width="1720" height="1110" fill="#dfe6ef"/>${Object.keys(themes).map((key,i)=>`<g transform="translate(${30+560*i} 0)"><text x="0" y="71" font-family="sans-serif" font-size="36" font-weight="700" fill="#152d49">${key}　${themes[key][0]}</text><svg y="106" width="540" height="960" viewBox="0 0 1080 1920">${poster(input,key)}</svg></g>`).join('')}</svg>`;
}

function bindImages() {
  const svg=document.querySelector('svg');
  const file=document.getElementById('picture');
  const mode=document.getElementById('kind');
  const message=document.getElementById('pictureNote');
  const undo=document.getElementById('undoPicture');
  const remove=document.getElementById('removePicture');
  const mark=svg.querySelector('circle[id$="-mark"]');
  const history=[];
  const slots={photo:[60,620,960,720],logo:[18,42,92,92],qr:[758,1038,288,288]};
  const slot=key=>svg.querySelector('[data-slot="'+key+'"]');
  const make=(name,attrs)=>{
    const node=document.createElementNS(svg.namespaceURI,name);
    for (const [attr,value] of Object.entries(attrs)) node.setAttribute(attr,value);
    return node;
  };
  function refresh() {
    undo.disabled=!history.length;
    remove.disabled=!slot(mode.value).childElementCount;
    mark.setAttribute('visibility',slot('logo').childElementCount?'hidden':'visible');
  }
  function replace(key,...nodes) {
    const target=slot(key);
    history.push([key,...target.children]);
    if (history.length>6) history.shift();
    target.replaceChildren(...nodes);
    refresh();
  }
  mode.onchange=refresh;
  undo.onclick=()=>{
    const [key,...previous]=history.pop();
    mode.value=key;
    slot(key).replaceChildren(...previous);
    refresh();
    message.textContent='已撤销上次图片操作。';
  };
  remove.onclick=()=>{
    replace(mode.value);
    message.textContent='已移除所选图片。';
  };
  file.onchange=async()=>{
    const selected=file.files[0];
    if (!selected) return;
    file.value='';
    const key=mode.value;
    const [x,y,w,h]=slots[key];
    file.disabled=mode.disabled=undo.disabled=remove.disabled=true;
    message.textContent='正在本机处理图片…';
    let bitmap;
    try {
      if (selected.size>20*1024*1024) throw Error();
      const header=new Uint8Array(await selected.slice(0,8).arrayBuffer());
      const png=[137,80,78,71,13,10,26,10].every((v,i)=>v===header[i]);
      const jpeg=header[0]===255 && header[1]===216 && header[2]===255;
      if (!png && !jpeg) throw Error();
      bitmap=await createImageBitmap(selected);
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,(key==='photo'?2400:1200)/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext('2d');
      context.imageSmoothingEnabled=key!=='qr';
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const href=canvas.toDataURL(jpeg && key==='photo'?'image/jpeg':'image/png',.95);
      if (!href.startsWith('data:image/')) throw Error();
      const pad=key==='qr'?42:key==='logo'?6:0;
      const backing=make('rect',{x,y,width:w,height:h,fill:'#fff',rx:key==='photo'?0:12});
      const image=make('image',{x:x+pad,y:y+pad,width:w-2*pad,height:h-2*pad,href,
        preserveAspectRatio:key==='photo'?'xMidYMid slice':'xMidYMid meet',overflow:'hidden'});
      if (key==='qr') image.setAttribute('image-rendering','pixelated');
      replace(key,backing,image);
      message.textContent=key==='qr'?'二维码已留白，请下载后扫码核验。':key==='photo'?'已居中裁切填入插画区，请检查构图。':'已按原比例放置 Logo。';
    } catch {
      message.textContent='无法读取，请选用 20 MB 以内的 PNG 或 JPEG。';
    } finally {
      bitmap?.close();
      file.disabled=mode.disabled=false;
      refresh();
    }
  };
  refresh();
}

function editor(fields, layout, filename, words) {
  const el = id => document.getElementById(id);
  const svg = document.querySelector('svg');
  const select = el('field'), copy = el('copy'), size = el('size');
  const edits = new Map();
  let layer, drag;
  function choose(key) {
    if (layer) layer.classList.remove('active');
    select.value = key;
    layer = svg.querySelector('[data-field="'+key+'"]');
    layer.classList.add('active');
    copy.value = edits.get(key) ?? layer.textContent;
    size.value = layer.getAttribute('font-size');
    el('note').textContent = '最多 '+fields[key][1]+' 字，字号随字数自动适配。';
    el('value').textContent = size.value+' px';
  }
  function move(x,y) {
    const box = layer.getBBox();
    const dx = Math.max(12-box.x, Math.min(x,1068-box.x-box.width));
    const dy = Math.max(12-box.y, Math.min(y,1908-box.y-box.height));
    layer.setAttribute('transform',`translate(${dx} ${dy})`);
  }
  function refresh(event) {
    const key = select.value;
    edits.set(key,copy.value);
    const result = layout(copy.value, fields[key][1], +layer.dataset.width,
      event.target === copy ? +layer.dataset.max : +size.value, key==='title',words);
    if (key==='title' && layer.parentNode) {
      const align=result.lines.length>1?'left':layer.parentNode.dataset.shortAlign;
      const x=align==='center'?540:align==='right'?1004:76;
      for (const text of svg.querySelectorAll('[data-eyebrow],[data-field="title"],[data-field="subtitle"]')) {
        text.setAttribute('x',x);
        text.setAttribute('text-anchor',align==='center'?'middle':align==='right'?'end':'start');
        for (const span of text.children) span.setAttribute('x',x);
      }
    }
    size.value = result.size;
    el('value').textContent = size.value+' px';
    el('note').textContent = result.clipped ? '超出 '+fields[key][1]+' 字，预览和下载将显示省略号。' : '字号已按可用宽度适配。';
    layer.replaceChildren(...result.lines.map((line,i)=>{
      const span = document.createElementNS(svg.namespaceURI,'tspan');
      span.setAttribute('x',layer.getAttribute('x'));
      span.setAttribute('dy',(i ? 1 : -(result.lines.length-1)/2)*result.size*1.15);
      span.textContent = line;
      return span;
    }));
    layer.setAttribute('font-size',result.size);
    const {e,f} = layer.getCTM().inverse().multiply(svg.getCTM());
    move(-e,-f);
  }
  select.onchange = ()=>choose(select.value);
  copy.oninput = size.oninput = refresh;
  const point = e => new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  svg.onpointerdown = e => {
    const target = e.target.closest('[data-field]');
    if (!target || !e.isPrimary) return;
    choose(target.dataset.field);
    const p = point(e).matrixTransform(layer.getCTM().inverse().multiply(svg.getCTM()));
    drag = {id:e.pointerId,p};
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const p = point(e);
    move(p.x-drag.p.x,p.y-drag.p.y);
  };
  svg.onlostpointercapture = ()=>{drag=null;};
  el('reset').onclick = ()=>{layer.removeAttribute('transform');};
  let snapshot;
  el('tidy').onclick = ()=>{
    const nodes = Array.from(svg.querySelectorAll('[data-field]'));
    const zones = {
      school:[122,30,804,134], title:[40,246,1040,513], subtitle:[40,525,1040,599],
      time:[267,1380,990,1488], platform:[267,1512,990,1620], action:[90,1680,990,1798]
    };
    const placements = [];
    const boxes = Array.from(svg.querySelectorAll('text:not([data-field])'),node=>node.getBBox());
    // Keep every layer in its own band. Commit only when every box fits.
    for (const node of nodes) {
      const box = node.getBBox();
      if (!box.width) continue;
      const matrix = node.getCTM().inverse().multiply(svg.getCTM());
      const [left,top,right,bottom] = zones[node.dataset.field];
      const dx = Math.max(left-box.x,Math.min(Math.round(-matrix.e/12)*12,right-box.x-box.width));
      const x = box.x+dx;
      let best, distance = Infinity;
      for (let dy=Math.ceil(top-box.y); dy+box.y+box.height<=bottom; dy++) {
        const y=box.y+dy;
        if (boxes.some(b=>x<b.x+b.width+12 && x+box.width+12>b.x && y<b.y+b.height+12 && y+box.height+12>b.y)) continue;
        const score=Math.abs(dy+matrix.f);
        if (score<distance) {best=dy;distance=score;}
      }
      if (best===undefined || box.width>right-left) {
        el('note').textContent=fields[node.dataset.field][0]+'区域空间不足，请先缩小字号。';
        return;
      }
      boxes.push({x,y:box.y+best,width:box.width,height:box.height});
      placements.push([node,`translate(${dx} ${best})`]);
    }
    snapshot = nodes.map(node=>[node,node.getAttribute('transform')]);
    for (const [node,transform] of placements) node.setAttribute('transform',transform);
    el('undo').disabled=false;
    el('note').textContent='已将文字整理到各自区域，避开插画。';
  };
  el('undo').onclick = ()=>{
    for (const [node,transform] of snapshot) {
      if (transform===null) node.removeAttribute('transform');
      else node.setAttribute('transform',transform);
    }
    el('undo').disabled=true;
    el('note').textContent='已撤回整理。';
  };
  function source() {
    const clone = svg.cloneNode(true);
    clone.querySelectorAll('[class]').forEach(node=>node.removeAttribute('class'));
    return new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml;charset=utf-8'});
  }
  function download(blob,ext) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename+'.'+ext;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
  el('save').onclick = ()=>download(source(),'svg');
  el('png').onclick = async ()=>{
    const button=el('png');
    button.disabled=true;
    const url=URL.createObjectURL(source());
    try {
      const img=new Image();
      img.setAttribute('src',url);
      await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=2160;
      canvas.height=3840;
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if (!blob) throw Error();
      download(blob,'png');
      el('status').textContent='已生成 2160 × 3840 PNG，请查看浏览器下载。';
    } catch {
      el('status').textContent='高清导出未完成，可先下载 SVG 保存。';
    } finally {
      URL.revokeObjectURL(url);
      button.disabled=false;
    }
  };
  choose('title');
}

function connectEditor(brief,revision,fields) {
  if (location.protocol!=='http:' || location.hostname!=='127.0.0.1') return;
  const button=document.getElementById('sync');
  const status=document.getElementById('status');
  const svg=document.querySelector('svg');
  button.hidden=false;
  document.getElementById('mode').textContent='本机同步 · 点击「保存到本机项目」写入修改。下载图片不会同步。';
  button.onclick=async()=>{
    const payload={...brief,layout:{}};
    for (const node of svg.querySelectorAll('[data-field]')) {
      const key=node.dataset.field;
      const value=node.textContent.trim();
      if (!value || value.endsWith('…') || Array.from(value).length>fields[key][1]) {
        status.textContent='请检查'+fields[key][0]+'内容，补全或缩短后再保存。';
        return;
      }
      payload[key]=value;
      const {e,f}=node.getCTM().inverse().multiply(svg.getCTM());
      payload.layout[key]={x:Math.round(-e),y:Math.round(-f),size:Number(node.getAttribute('font-size'))};
    }
    button.disabled=true;
    status.textContent='正在保存到本机…';
    try {
      const response=await fetch(location.pathname,{method:'POST',mode:'same-origin',redirect:'error',credentials:'omit',
        headers:{'Content-Type':'application/json','If-Match':String(revision)},body:JSON.stringify(payload)});
      if (response.status===409) {
        status.textContent='已有更新版本，请先下载当前作品，再打开最新画布。';
        return;
      }
      if (response.status===422) {
        status.textContent='未保存，请核对'+fields.time[0]+'并整理排版后重试。';
        button.disabled=false;
        return;
      }
      const result=await response.json();
      if (!response.ok || result.ok!==true || !Number.isSafeInteger(result.revision)) throw Error();
      revision=result.revision;
      status.textContent='已保存本次提交到本机，版本 '+revision+'。';
    } catch {
      status.textContent='未确认保存，请检查本机服务或先下载作品。';
    }
    button.disabled=false;
  };
}

function renderEditor(input={},options={}) {
  const event=input?.kind==='event';
  const fields=fieldsOf(input);
  const name=event?'校园活动':'招生直播';
  const palette=paletteOf(input);
  const brief={style:styleOf(input)};
  if (event) {
    brief.kind='event';
    if (typeof input.topic==='string') brief.topic=input.topic;
  }
  if (palette) brief.palette=palette;
  if (typeof input?.referenceId==='string' && /^[\w.-]{1,160}$/.test(input.referenceId)) brief.referenceId=input.referenceId;
  const online=Number.isSafeInteger(options?.revision)&&options.revision>=0;
  const connect=online?`;(${connectEditor.toString()})(${scriptData(brief)},${options.revision},${scriptData(fields)})`:'';
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; connect-src ${online?"'self'":"'none'"}; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${name} · ${online?'本机项目':'离线编辑'}</title><style>
  *{box-sizing:border-box}body{margin:0;background:radial-gradient(#ced9e6 1px,transparent 1px) 0 0/18px 18px,#edf2f7;color:#102845;font:15px/1.5 system-ui,sans-serif}main{display:flex;justify-content:center;align-items:center;gap:36px;padding:24px;min-height:100vh}
  svg{width:min(48vw,51vh);height:auto;box-shadow:0 12px 40px #1233;user-select:none}aside{width:360px;padding:24px;background:white;border-radius:16px;box-shadow:0 12px 40px #17385f15}aside p{margin:8px 0}#status{margin-bottom:0;text-align:center}#note{font-size:13px}
  [data-field]{cursor:move;touch-action:none}.active{outline:3px dashed #ec8c05;outline-offset:7px}h1{font-size:24px;margin:0}p{font-size:14px;color:#49627d}label{display:block;margin-top:18px;font-weight:600}
  select,input,button{width:100%;font:inherit;min-height:44px;border:1px solid #b2c5db;border-radius:8px;background:white;padding:8px;margin-top:6px;color:inherit;accent-color:#0565ce}button{cursor:pointer}button:hover{border-color:#0565ce;background:#edf6ff}button:disabled{opacity:.5;cursor:default}#sync{background:#102845;color:white;border:0}#save{margin-top:14px}output{float:right;color:#045fc7;font-variant-numeric:tabular-nums}input[type=range]{padding:0;margin:0}input:focus-visible,button:focus-visible,select:focus-visible{outline:3px solid #75b9ff;outline-offset:2px}
  details{margin:12px 0;padding:12px;border-radius:10px;background:#eff5fc}summary{font-weight:600;cursor:pointer}#picture{font-size:13px}#pictureNote{color:#0553a6}
  @media(min-width:741px){svg{position:sticky;top:24px;align-self:flex-start}main{padding-top:max(24px,4.66vh)}}
  @media(max-width:740px){main{flex-direction:column;padding:14px;gap:14px}svg{width:min(94vw,33vh)}aside{width:min(100%,420px);padding:16px}label{margin-top:8px}}</style>
  <main>${renderDraft(input)}<aside><h1>编辑${event?'活动':'直播'}海报</h1><p>${themes[styleOf(input)][0]} · 1080 × 1920<br>拖动预览中的文字，或在下方选择文字层。</p><p id="mode">离线编辑 · 修改不会同步到项目。关闭前请下载 SVG 或 PNG。</p>
  ${palette?`<p>参考配色 · 仅取色，未使用原图</p><div style="display:flex;border-radius:8px;overflow:hidden">${palette.map(c=>`<span title="${c}" style="flex:1;height:22px;background:${c}"></span>`).join('')}</div>`:''}
  <label>文字层<select id="field">${Object.entries(fields).map(([key,[label]])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
  <label>内容<input id="copy" autocomplete="off"></label><p role="status" id="note"></p>
  <label>字号<output id="value"></output><input type="range" id="size" min="16" max="180"></label>
  <button id="reset">还原所选文字的位置</button><div style="display:flex;gap:8px"><button id="tidy">整理排版</button><button id="undo" disabled>撤回整理</button></div>
  <details><summary>本机图片 · 照片 / Logo / 二维码</summary><p>请使用已获授权并核实的图片。图片仅保留在下载的 SVG / PNG 中，不上传，不写入对话、项目或历史记录。</p>
  <select id="kind" aria-label="图片位置"><option value="photo">照片 · 覆盖主插画</option><option value="logo">Logo · 左上角</option><option value="qr">二维码 · 插画右下角</option></select>
  <input id="picture" type="file" accept="image/png,image/jpeg" aria-label="选择 PNG 或 JPEG 图片"><p id="pictureNote" role="status">PNG 或 JPEG，最大 20 MB。</p>
  <div style="display:flex;gap:8px"><button id="removePicture" disabled>移除此图</button><button id="undoPicture" disabled>撤销图片操作</button></div></details>
  <button hidden id="sync">保存到本机项目</button><div style="display:flex;gap:8px"><button id="save">下载 SVG</button><button id="png" style="background:#045fc7;color:white;margin-top:14px">高清 PNG</button></div><p id="status" role="status">高清 PNG · 2160 × 3840</p></aside></main>
  <script>(${editor.toString()})(${scriptData(fields)},${layout.toString()},${scriptData(name+'海报')},${scriptData(phrases(event))});(${bindImages.toString()})()${connect}</script></html>`;
}

module.exports = {renderDraft,renderStyles,renderEditor,inspectLayout};
