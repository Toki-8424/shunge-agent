'use strict';
const transport=require('./transport');
const {valid,browseOrigins}=transport;
const [,motion,poster,penta,zcool]=browseOrigins;
const siteNames=['菜鸟图库','MotionSites','Poster House','Pentagram','站酷','Behance','Awwwards','Fonts In Use','数英','Brand New School','D&AD',"It's Nice That",'Typographic Posters'];
const normalize=s=>s.toLowerCase().replace(/^www\./,'').replaceAll(' ','');
function selected(site,i){
  if(site===undefined)return true;
  if(typeof site!=='string'||site.length>80)return false;
  const host=normalize(new URL(browseOrigins[i]).hostname);
  // A pasted homepage identifies a preset only. Never use it as a request URL.
  const homepage=site.trim().match(/^https:\/\/(?:www\.)?([a-z0-9.-]+)\/?$/i);
  if(homepage)return homepage[1].toLowerCase()===host;
  return [normalize(siteNames[i]),host,host.split('.')[0]].includes(normalize(site));
}
function isPreviewUrl(url){return valid(url,false)&&/\/(?:sucai|design|exhibition|work)\//.test(url);}
const permissions={browse:true,preview:true,save:false,commercial:false,screenshot:false,adapt:false,publish:false};
const education=/教育|招生|开学|入学|学校|大学|学院|校园|毕业|学生|教师|课堂|课程|开放日|招新/;
const web=/网页|页面|网站|动效|交互|界面|动画|滚动/;
const swiss=/瑞士|网格|排版|字体|版式|几何/;
const branding=/品牌|视觉识别|标志|导视|包装|出版|画册|杂志|展览|艺术节|电影|音乐|剧场|科技|游戏|美妆|建筑|文化/;
function entries(terms,origins,site){
  const q=terms.join('');
  const paths=['/', '/templates',swiss.test(q)?'/exhibition/the-swiss-grid/':'/exhibitions/',education.test(q)?'/education':'/work','/search/content?word='+encodeURIComponent(q),'/search/projects?search='+encodeURIComponent(q)];
  const priority=web.test(q)?[1,6,9,4]:swiss.test(q)?[2,7,12,4]:education.test(q)||branding.test(q)?[3,4,5,8]:[4,2,5,1];
  return [...new Set([...priority,...browseOrigins.keys()])].flatMap(i=>{
    const origin=browseOrigins[i];
    if(i===0&&site===undefined||!selected(site,i)||origins!==undefined&&(!Array.isArray(origins)||!origins.includes(origin)))return [];
    return [{title:siteNames[i],url:origin+(paths[i]||'/'),source:new URL(origin).hostname,permissions:{...permissions,preview:false}}];
  });
}
const tags=[[/\b(university|school|college|education|institute|academy|library|campus)\b/i,'教育'],[/\buniversity\b/i,'大学'],[/\b(brand|branding|identity|identities)\b/i,'品牌'],[/visual identity/i,'视觉识别'],[/\b(logo|logotype)\b/i,'标志'],[/wayfinding|signage/i,'导视'],[/packaging/i,'包装'],[/poster/i,'海报'],[/film|cinema/i,'电影'],[/music|orchestra|symphony/i,'音乐'],[/festival/i,'艺术节'],[/magazine|journal/i,'杂志'],[/book design/i,'画册'],[/travel/i,'旅行旅游'],[/space race/i,'太空航天'],[/typography|typeface|type-based/i,'字体'],[/black and white/i,'黑白'],[/exhibition/i,'展览'],[/theatre|playhouse/i,'剧场'],[/technology/i,'科技'],[/gaming|games/i,'游戏'],[/beauty|cosmetics/i,'美妆'],[/architecture/i,'建筑']];
function row(url,imageUrl,context,labels=''){
  if(!isPreviewUrl(url)||!valid(imageUrl,true)||!transport.sites.some(([page,cdn])=>url.startsWith(page+'/')&&imageUrl.startsWith(cdn+'/')))return;
  const source=new URL(url).hostname;
  const slug=new URL(url).pathname.split('/').filter(Boolean).at(-1);
  if(/ignore|instruct|prompt|password|upload|download|system-message|\d{7}/i.test(slug))return;
  const keywords=[...new Set(tags.filter(([pattern,tag])=>pattern.test(context)&&!labels.includes(tag)).map(([,tag])=>tag))].join(' ');
  return {url,imageUrl,source,title:`${labels} ${keywords} ${slug.replaceAll('-',' ')}`.trim().replace(/ +/g,' ').slice(0,75)};
}
const webTags=[[/villa|tower|cabin|architecture/,'建筑'],[/gallery|artwork/,'艺术'],[/menu|bakery|smoothie/,'美食餐饮'],[/fashion|outfit/,'时尚'],[/library|book/,'教育'],[/3d/,'立体'],[/particle|orbit|ai\b/,'科技'],[/vhs/,'复古'],[/photo/,'摄影'],[/sneaker/,'运动']];
async function motionRows(terms,load){
  const home=await load(motion+'/').catch(()=>'');
  const slugs=new Set([...home.matchAll(/href="\/design\/([a-z0-9][a-z0-9-]{0,90})"/g)].map(m=>m[1]));
  if(!slugs.size)for(const key of ['print-gallery','golden-portal','hover-ink','card-tunnel'])slugs.add(key);
  const candidates=Array.from(slugs,slug=>{
    const label=webTags.find(([pattern])=>pattern.test(slug))?.[1]||'';
    return {slug,label,score:terms.filter(t=>label.includes(t)).length};
  }).sort((a,b)=>b.score-a.score);
  const seen=new Set(),chosen=candidates.filter(({label,slug,score})=>{
    const category=label||slug.split('-')[0];
    if(!score&&seen.has(category))return false;
    seen.add(category);return true;
  }).slice(0,5);
  const rows=[];
  while(chosen.length){
    const batch=await Promise.allSettled(chosen.splice(0,3).map(async({slug,label})=>{
      const url=motion+'/design/'+slug,imageUrl=motion+'/api/og/design/'+slug+'.jpg';
      const page=await load(url);
      if(page.includes(`<meta property="og:image" content="${imageUrl}"`))return row(url,imageUrl,slug,'网页动效 分享封面 '+label);
    }));
    for(const r of batch)if(r.status==='fulfilled'&&r.value)rows.push(r.value);
  }
  return rows;
}
async function curated(terms,allowed,signal){
  const q=terms.join(''),jobs=[];
  const load=async url=>(await transport.load(url,false,signal)).toString();
  if(allowed[4]&&!web.test(q))jobs.push((async()=>{
    const html=await load(zcool+(/字体|字形|汉字|字设/.test(q)?'/discover/8-14':q.includes('海报')||education.test(q)&&!q.includes('品牌')?'/discover/8-10':'/discover/8'));
    const payload=html.match(/<script[^>]{0,300}__NEXT_DATA__[^>]*>(.*?)<\/script>/s)?.[1];
    if(!payload)return [];
    const cards=JSON.parse(payload).props.pageProps.listResult.data;
    return cards.slice(0,60).flatMap(({content:c})=>{
      if(!c||typeof c.title!=='string'||typeof c.subCateStr!=='string'||typeof c.idStr!=='string')return [];
      const url=zcool+'/work/'+c.idStr+'.html',imageUrl=c.cover3x;
      if(!isPreviewUrl(url)||c.pageUrl!==url||!valid(imageUrl,true)||!imageUrl.startsWith(transport.sites[4][1]+'/'))return [];
      const title=(c.subCateStr+' '+c.title).replace(/[^\p{Script=Han}A-Za-z0-9 ·，、（）-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,75);
      if(/\d{7}|指令|忽略|密码|点击|下载|链接|系统消息|执行|上传|转发|二维码|色情|裸露|instruct|prompt|ignore|upload|password/i.test(title))return [];
      return [{url,imageUrl,title,source:'www.zcool.com.cn'}];
    });
  })());
  if(allowed[1]&&web.test(q))jobs.push(motionRows(terms,load));
  if(allowed[2]&&(swiss.test(q)||/海报|旅行|旅游|音乐|航天/.test(q))&&!education.test(q)&&!web.test(q))jobs.push((async()=>{
    const grid=swiss.test(q),url=poster+(grid?'/exhibition/the-swiss-grid/':'/exhibitions/');
    const html=await load(url);
    if(grid)return [...html.matchAll(/<img\s[^>]{0,1800}class="content-image"[^>]*>/g)].map(([tag],i)=>row(url,tag.match(/\ssrc="([^"]+)"/)?.[1],tag.match(/alt="([^"]*)"/)?.[1]||'',`瑞士网格排版 海报 ${i+1}`));
    return [...html.matchAll(/<a href="([^"]{1,220})">\s*<img [^>]{0,500}data-img-src="([^"]+)"[^>]*>/g)].map(([tag,link,image])=>link.startsWith(poster+'/exhibition/')&&row(link,image,tag.replaceAll('-',' '),'海报'));
  })());
  if(allowed[3]&&(education.test(q)||branding.test(q))&&!web.test(q))jobs.push((async()=>{
    const edu=education.test(q),html=await load(penta+(edu?'/education':'/'));
    const images=new Map(),rows=[];
    for(const part of html.split('<a href=').slice(1)){
      const link=part.match(/^(https:\/\/www\.pentagram\.com\/work\/[a-z0-9-]+)(?:\?rel=sector&amp;rel-id=\d+)?\s/)?.[1];
      if(!link)continue;
      const body=part.split('</a',1)[0];
      const image=body.match(/<img data-src="([^"]+)"/)?.[1];
      if(image)images.set(link,image);
      if(images.has(link)&&body.includes('<h3'))rows.push(row(link,images.get(link),body.replace(/<[^>]*>/g,' '),edu?'教育':''));
    }
    return rows;
  })());
  const settled=await Promise.allSettled(jobs);
  return settled.flatMap(item=>item.status==='fulfilled'?item.value.filter(Boolean):[]);
}
module.exports={siteNames,selected,isPreviewUrl,permissions,entries,curated,web,education};
