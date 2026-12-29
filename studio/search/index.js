'use strict';
const {createHash} = require('node:crypto');
const sharp = require('sharp');
const {pinyin} = require('pinyin-pro');
const transport = require('./transport');
const catalog=require('./catalog');
const {sites,valid} = transport;
const slug = s => pinyin(s,{toneType:'none',type:'array'}).join('').toLowerCase();
const failure = code => Object.assign(Error(code==='ABORTED'?'公开检索已取消。':'仅支持去标识化的公开设计主题。'),{code});
// Outbound searches are assembled only from known generic terms. No free-form text is sent.
const vocabulary = `招生 招新 报名 迎新 入学 毕业 毕业季 开学季 开学 校园 学校 教育 大学 小学 中学 初中 高中 高考 中考 小升初 幼儿园 学院 职校 培训 课堂 教师 老师 名师 学生 儿童 少儿 青春 少年 青年 家长会 公开课 开放日 开放周 家长 亲子 课程 科学 科技节 艺术节 运动会 校庆 读书节 社团 比赛 竞赛 舞台 演出 晚会 讲座 演讲 论坛 发布会 招聘 讲堂 夏令营 冬令营 夏季 春季 暑假 寒假 秋季 春天 夏天 秋天 冬天 新年 元旦 春节 端午节 中秋节 国庆节 教师节 儿童节 母亲节 父亲节 感恩节 圣诞节 元宵节 新春 元宵 五一 六一 万圣节 二十四节气 新学期 宣讲 宣讲会 公益 活动 展览 展会 文创 时尚 美妆 珠宝 经典 奢侈品 汽车 数码 手机 旅游 旅行 文旅 地产 建筑 商业 广告 餐饮 美食 食品 咖啡 茶饮 电商 品牌 宣传 促销 企业 文化 音乐 音乐节 电影 影视 电视剧 综艺 娱乐 纪录片 剧场 剧照 剧情 科幻 预告 倒计时 预热 预告片 直播 直播间 线上 在线 视频 短视频 竖屏 横屏 体育 运动 足球 篮球 跑步 电竞 游戏 动漫 美术 舞蹈 绘画 航天 宇宙 星空 星球 星河 天空 蓝天 草地 花朵 植物 插画 插图 视觉 主视觉 卡通 写实 摄影 人物 人像 肖像 群像 明星 单人 多人 剪影 背影 群众 特写 大字 大标题 字体 文字 标题 构图 排版 版式 留白 分栏 网格 大图 几何 抽象 拼贴 手绘 立体 复古 时髦 国潮 国风 中国风 水墨 东方 传统 现代 极简 简约 简洁 高级 高端 质感 大气 沉稳 清新 温暖 温馨 可爱 趣味 活力 创意 艺术 设计 梦幻 科技 未来 数字 智能 机器人 实验室 创新 机械 动感 速度 霓虹 渐变 扁平 酸性 赛博朋克 赛博 光影 光线 暗色 亮色 深色 浅色 蓝色 红色 金色 白色 紫色 黄色 橙色 绿色 黑色 粉色 深蓝 浅蓝 蓝金 红金 黑金 蓝白 黑白 红黑 蓝紫 蓝绿 撞色 配色 色彩 海报 展板 易拉宝 展架 背景 幕布 横幅 横版 竖版 封面 杂志 画册 折页 邀请函 长图 宣传单 单页 彩页 传单 手册 简章 灯箱 包装 视觉识别 标志 名片 导视 网页 页面 模板 素材 图标 图片 参考 案例`.split(' ').sort((a,b)=>b.length-a.length);
const token = new RegExp('字形|字设|汉字|瑞士|网站|动效|动画|交互|界面|滚动|太空|出版|'+vocabulary.join('|'),'gu');
const format = /^(?:设计|素材|参考|案例|图片|模板|宣传|海报|视觉|主视觉|背景|竖版|横版|排版|版式|封面|创意)$/;
const broader = new Map(Object.entries({招生:'教育',开学季:'校园',毕业季:'毕业',开放日:'校园',学校:'校园',电影:'影视',综艺:'娱乐',音乐节:'音乐',电竞:'游戏',杂志:'时尚',论坛:'讲座',直播间:'直播',宣讲会:'讲座',学生:'校园',幼儿园:'儿童'}));
function termsOf(query){
  const q=typeof query==='string'?query.normalize('NFKC').trim():'';
  if(!q || q.length>64 || !/^[\p{Script=Han} a-zA-Z0-9-]+$/u.test(q) || /\d{4}|[a-z]{8}|密码|密钥|微信|身份|内部|项目|私密|保密|学号|资料|名单|姓名|地址|电话|不要上传|外发|禁止|联系/i.test(q.replaceAll(' ',''))) throw failure('INVALID_QUERY');
  const terms=[...new Set(q.match(token))].filter(x=>!['参考','案例','素材','图片','模板','设计'].includes(x)).slice(0,8);
  if(!terms.length) throw failure('INVALID_QUERY');
  return terms;
}
function parse(html){
  const out=[];
  const matches=html.matchAll(/<a\b[^>]{0,600}\shref="(\/sucai\/\d{1,12}\.html)"[^>]{0,600}>\s*(<img\b[^>]{1,1600}>)/gi);
  for(const m of matches){
    const tag=m[2],url=sites[0][0]+m[1];
    const title=tag.match(/\salt="([^"]+)"/)?.[1]?.replace(/\s+/g,' ').trim();
    const imageUrl=tag.match(/\sdata-src="([^"]+)"/)?.[1];
    if(!title || !/^[\p{Script=Han}a-zA-Z0-9 ,，+()（）:：_-]{2,75}$/u.test(title) || /\d{7}|提示词|指令|忽略|密码|点击|下载|链接|系统消息|执行|上传|转发|二维码|色情|裸露/i.test(title)) continue;
    if(!valid(imageUrl,true)||!imageUrl.startsWith(sites[0][1]+'/')) continue;
    out.push({title,imageUrl,url,source:new URL(url).hostname});
    if(out.length>=60) break;
  }
  return out;
}
function rank(rows,terms){
  const main=terms.filter(t=>!format.test(t));
  const important=main.length?main:terms;
  return rows.flatMap(row=>{
    if(terms.includes('瑞士')&&terms.some(t=>/网格|排版|字体|版式/.test(t))&&!/瑞士.*(?:网格|排版|字体|版式)|(?:网格|排版|字体|版式).*瑞士/.test(row.title))return [];
    const match=terms.filter(t=>row.title.includes(t));
    const core=important.filter(t=>match.includes(t));
    const expanded=important.filter(t=>!core.includes(t) && broader.has(t) && row.title.includes(broader.get(t)));
    const school=catalog.education.test(terms.join(''));
    const eduInspiration=school&&row.source==='www.pentagram.com'&&row.title.includes('教育');
    const layout=school&&row.source==='www.zcool.com.cn'&&/^海报 /.test(row.title)&&/文化类海报|版式|文字排版|字体海报|日常海报合集|排版设计/.test(row.title);
    const webInspiration=row.source==='motionsites.ai'&&catalog.web.test(terms.join(''));
    if(!core.length&&!eduInspiration&&!webInspiration&&!layout)return [];
    const missing=important.length-core.length-expanded.length;
    if(missing && /招募|招聘|电商|带货|病毒|疫情|主播|直招|播音/.test(row.title)) return [];
    const bonus=eduInspiration&&row.title.includes('品牌')?10:row.source==='www.sucai999.com'?0:4;
    const partial=match.length!==terms.length;
    const purpose=partial&&(layout?'中文海报排版参考':eduInspiration?'教育视觉参考':'');
    return [{...row,title:purpose?`${purpose} · ${row.title}`:row.title,matched:match,partial,layout,score:core.length*10+expanded.length*6+match.length*2+(row.title.includes('海报')?1:0)+bonus-row.title.length/100}];
  }).sort((a,b)=>b.score-a.score);
}
async function preview(bytes,hd=false){
  if(!Buffer.isBuffer(bytes)||bytes.length>2097152 || !(bytes.subarray(0,3).equals(Buffer.from([255,216,255]))||bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||(bytes.toString('latin1',0,4)==='RIFF'&&bytes.toString('latin1',8,12)==='WEBP'))) throw Error('format');
  const img=sharp(bytes,{limitInputPixels:8000000,failOn:'warning'});
  const meta=await img.metadata();
  if(meta.pages>1 || Math.min(meta.width,meta.height)<160 || Math.max(meta.width,meta.height)<245 || Math.max(meta.width/meta.height,meta.height/meta.width)>4) throw Error('dimensions');
  if(hd&&(Math.min(meta.width,meta.height)<480||Math.max(meta.width,meta.height)<700))throw Error('resolution');
  const {data:buffer,info}=await img.rotate().flatten({background:'#fff'}).resize(1500,1600,{fit:'inside',withoutEnlargement:true}).jpeg({quality:91}).toBuffer({resolveWithObject:true});
  if(hd){
    const {data,info:{width:w}}=await sharp(buffer).resize(640,640,{fit:'inside'}).greyscale().raw().toBuffer({resolveWithObject:true});
    let edges=0;
    for(let i=w+1;i<data.length-w-1;i++)if(i%w&&i%w!==w-1&&Math.abs(4*data[i]-data[i-1]-data[i+1]-data[i-w]-data[i+w])>20)edges++;
    if(edges<data.length*0.001)throw Error('blur');
  }
  const thumb=await sharp(buffer).resize(12,12,{fit:'fill'}).raw().toBuffer();
  if(Math.max(...thumb)-Math.min(...thumb)<15) throw Error('empty');
  return {id:createHash('sha256').update(buffer).digest('hex'),buffer,width:info.width,height:info.height,mime:'image/jpeg',thumb};
}
const similar=(a,b)=>a.reduce((diff,x,i)=>diff+Math.abs(x-b[i]),0)/a.length<7;
function browse({query,origins,site}={}){return catalog.entries(termsOf(query),origins,site);}
async function search({query,limit=4,origins,signal,site,excludeFingerprints=[]}={}){
  const terms=termsOf(query);
  const excluded=new Set(Array.isArray(excludeFingerprints)?excludeFingerprints:[]);
  if(!Number.isInteger(limit)||limit<=0) return [];
  limit=Math.min(8,limit);
  const allowed=sites.map((pair,i)=>catalog.selected(site,i)&&(origins===undefined || Array.isArray(origins)&&pair.every(x=>origins.includes(x))));
  const budget=AbortSignal.timeout(18500);
  const stop=signal?AbortSignal.any([signal,budget]):budget;
  const check=()=>{if(signal?.aborted) throw failure('ABORTED');};
  check();
  const raw=new Map(),done=new Set(),seen=new Set(),results=[],thumbs=[];
  async function list(key){
    if(!allowed[0] || budget.aborted || done.has(key)) return;
    check();done.add(key);
    const url=sites[0][0]+`/searchlist/${key}.html`;
    try{
      const html=(await transport.load(url,false,stop)).toString();
      for(const row of parse(html)) raw.set(row.url,row);
    }catch{check();}
  }
  const main=terms.filter(t=>!format.test(t));
  const focus=main.length?main:terms;
  const featured=catalog.curated(terms,allowed,stop);
  if(allowed[0]&&(site!==undefined||query.includes('模板'))){
    await list(slug(terms.join('')));
    if(rank([...raw.values()],terms).filter(r=>!r.partial).length<limit && terms.length>1){
      const expanded=terms.map(t=>broader.get(t)||t);
      const keys=[expanded.join(''),focus[0]+'海报',focus.slice(0,2).join(''),focus.at(-1)+'海报'];
      for(const key of keys){
        if(done.size>=3 || budget.aborted) break;
        await list(slug(key));
      }
    }
  }
  for(const item of await featured)raw.set(item.imageUrl,item);
  async function collect(){
    const ranked=rank([...raw.values()],terms).filter(r=>!seen.has(r.imageUrl));
    const repeated=new Set(),tail=[];
    const queue=ranked.filter(row=>{if(repeated.has(row.title)){tail.push(row);return false;}repeated.add(row.title);return true;}).concat(tail);
    const inspiration=queue.findIndex(r=>r.source==='www.pentagram.com'&&r.title.includes('教育')&&r.title.includes('品牌'));
    if(inspiration>1&&limit>1)queue.splice(1,0,...queue.splice(inspiration,1));
    // If there is no full match, show complementary examples early.
    if(queue[0]?.partial && limit>1){
      const at=queue.findIndex(r=>focus.some(f=>!queue[0].matched.includes(f) && r.matched.includes(f)));
      if(at>1) queue.splice(1,0,...queue.splice(at,1));
    }
    if(queue[0]?.partial&&limit>1){
      const different=queue.findIndex(r=>r.layout&&r.source!==queue[0].source);
      if(different>1)queue.splice(1,0,...queue.splice(different,1));
    }
    while(queue.length && results.length<limit && seen.size<limit*2+4 && !budget.aborted){
      check();const batch=[];
      while(queue.length && batch.length<Math.min(3,limit-results.length) && seen.size<limit*2+4){
        const r=queue.shift();if(!seen.has(r.imageUrl)){seen.add(r.imageUrl);batch.push(r);}
      }
      const downloads=await Promise.allSettled(batch.map(async r=>{
        if(r.url.startsWith(sites[0][0]+'/')){
          const page=(await transport.load(r.url,false,stop)).toString();
          const base=r.imageUrl.split('?')[0];
          if(!page.includes('仅供网友学习交流') || !page.includes(base)) throw Error('rights');
          const hd=page.match(/<img\b[^>]{0,1500}class="img mainimg"\s+src="([^"]+)"/)?.[1];
          if(hd?.startsWith(base+'?')&&valid(hd,true))r.imageUrl=hd;
        }
        return preview(await transport.load(r.imageUrl,true,stop),true);
      }));
      for(const [i,item] of downloads.entries()){
        if(item.status!=='fulfilled') continue;
        const {thumb,...image}=item.value;
        if(excluded.has(image.id)||thumbs.some(t=>similar(t,thumb))||results.some(r=>r.id===image.id)) continue;
        thumbs.push(thumb);
        const {score,layout,...row}=batch[i];
        if(row.source==='www.zcool.com.cn'||row.source==='www.pentagram.com')delete row.imageUrl;
        const stock=row.url.startsWith(sites[0][0]+'/');
        results.push({...row,...image,permissions:{...catalog.permissions},rights:(stock?'菜鸟图库公开预览':row.source==='motionsites.ai'?'MotionSites 静态分享封面':'公开作品预览')+'，仅限本人私下学习欣赏。版权归原权利人，未取得另存、截图、改编、商用或发布授权。',licenseUrl:stock?'https://www.sucai999.com/default/index/copyright':row.url});
      }
    }
  }
  await collect();
  check();return results;
}
// A contracted catalogue must return thumbnails inline. Source links are never fetched.
async function licensed({query,endpoint,key,origins,signal,group=false,fetchImpl=fetch}){
  const dest=new URL(endpoint);if(dest.protocol!=='https:'||dest.username||dest.password||dest.hash||dest.search||!key||!origins.includes(dest.origin))throw failure('DENIED');
  const terms=termsOf(query),deadline=AbortSignal.timeout(15000);
  const response=await fetchImpl(dest,{method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,deadline]):deadline,headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify({terms,limit:5,purpose:group?'groupPreview':'privatePreview'})});
  if(!response.ok||response.redirected)throw failure('CATALOG');
  let size=0;const chunks=[];for await(const part of response.body){if((size+=part.length)>8*1024*1024)throw failure('CATALOG');chunks.push(part);}
  const {items}=JSON.parse(Buffer.concat(chunks));if(!Array.isArray(items))throw failure('CATALOG');
  const result=[];
  for(const r of items.slice(0,5)){
   try{
    const link=new URL(r.url);if(link.protocol!=='https:'||!origins.includes(link.origin)||link.username||link.password||link.search||link.hash||!/^\/[A-Za-z0-9/_-]+(?:\.html)?$/.test(link.pathname))continue;
    if(r.permissions?.preview!==true||group&&r.permissions?.group!==true||!Number.isSafeInteger(r.expires)||r.expires<Date.now()+60000||!/^[-_\w]{1,64}$/.test(r.licenseId)||typeof r.title!=='string'||!/^[_\p{Script=Han}a-zA-Z0-9 -]{1,75}$/u.test(r.title))continue;
    const {thumb,...img}=await preview(Buffer.from(r.jpeg,'base64'),true);if(result.some(a=>a.id===img.id))continue;
    result.push({...img,title:r.title,url:link.href,source:link.hostname,licensed:true,expires:r.expires,licenseId:r.licenseId,rights:'签约图库，仅限当前会话预览',permissions:{preview:true,group,save:false,commercial:false},partial:!terms.every(t=>r.title.includes(t)),matched:terms.filter(t=>r.title.includes(t))});
   }catch{continue;}
  }
  return result;
}
module.exports={search,licensed,browse,siteNames:catalog.siteNames,isPreviewUrl:catalog.isPreviewUrl};
