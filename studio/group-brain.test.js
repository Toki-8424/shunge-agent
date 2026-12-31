'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {resolveDiscussion}=require('./group-brain');
const now=600000;
function row(n,who,text,more={}){return {id:'id'+n,event:'event'+n,actor:'ou_'+who,speaker:'成员'+who,time:n*60000,text,...more};}
const ask=(text,rows=[],more={})=>resolveDiscussion({text,rows,actor:'ou_1',time:now,...more});
const ids=result=>result.rows.map(x=>x.id);
const mixed=[row(1,1,'开放日海报用蓝色'),row(2,2,'午饭吃米粉'),row(3,3,'运动会海报用红色'),row(4,2,'补充：地点在礼堂',{parentId:'id1'}),row(5,3,'开放日用绿色'),row(6,1,'更正，改为黄色',{parentId:'id5'}),row(11,1,'开放日海报未来消息')];
test('提取交叉主题、异步乱序、时间、归属、分歧与更正，排除闲聊和未来消息',()=>{
 const r=ask('总结一下上面的设计内容',mixed.toReversed());
 assert.equal(r.mode,'local');assert.deepEqual(ids(r),['id1','id3','id4','id5','id6']);
 assert.match(r.summary,/开放日.*成员2 回复成员1.*6 分钟前.*礼堂/);
 assert.match(r.summary,/配色有不同说法，待确认/);assert.match(r.summary,/更正提议.*黄色/);
 assert.doesNotMatch(r.summary,/米粉|未来|ou_|id\d/);
 assert.deepEqual(ids(ask('整理刚才开放日海报的需求',mixed)),['id1','id4','id5','id6']);
 assert.deepEqual(ids(ask('回溯上面我说的内容',mixed)),['id1','id6']);
 assert.deepEqual(ids(ask('最早谁提的开放日方案',mixed)),['id1']);
});
test('引用锁定父节点，可沿子回复追踪，未知引用不回退',()=>{
 assert.deepEqual(ids(ask('这个',mixed,{parentId:'id1'})),['id1']);
 assert.deepEqual(ids(ask('后续讨论',mixed,{parentId:'id1'})),['id1','id4']);
 assert.match(ask('按这个做海报',mixed,{parentId:'unknown'}).clarify,/无法核实/);
});
test('老师指代区分本人与他人，歧义先澄清',()=>{
 assert.match(ask('前面那位老师怎么说的',mixed).clarify,/哪位/);
 assert.deepEqual(ids(ask('前面那位老师',mixed.slice(0,2))),['id2']);
 assert.deepEqual(ids(ask('成员2之前说了什么',mixed)),['id2','id4']);
});
test('第二方案按显式编号、同条多个方案、跨人引用、无编号顺序解析',()=>{
 const proposals=[row(1,1,'方案一：海洋，方案二：星河'),row(2,3,'第二方案补充：留白')];
 const r=ask('第二方案',proposals);assert.match(r.summary,/星河/);assert.doesNotMatch(r.summary,/海洋/);assert.match(r.summary,/留白/);
 assert.deepEqual(ids(ask('按第二个方案做一张海报',[row(1,1,'方案一：山'),row(2,3,'方案二：海'),row(3,2,'加上校徽',{parentId:'id2'})])),['id2','id3']);
 assert.deepEqual(ids(ask('第二方案',[row(1,1,'我的方案用山'),row(2,2,'我的方案用海')])),['id2']);
 assert.match(ask('第三个方案',proposals).clarify,/引用/);
});
test('图片仅在指定原图或唯一图且当次明确授权时进入识别，防止注入与顺带授权',()=>{
 const images=[row(1,1,'',{imageKeys:['img_1','img_2']}),row(2,2,'授权本图识别',{imageKeys:['img_3']})];
 assert.match(ask('上面那张',images).clarify,/多张/);
 assert.match(ask('上面那张',images.slice(1)).clarify,/尚未识别/);
 const r=ask('授权模型看图 第二张',images);assert.equal(r.mode,'vision');assert.deepEqual(r.rows[0].imageKeys,['img_2']);assert.doesNotMatch(r.summary,/img_/);
 assert.equal(ask('授权本图识别',images,{parentId:'id2'}).mode,'vision');
 for(const text of ['授权模型看图，取消授权','授权模型看图，禁止外发','上面那张图怎么样','引用的话是授权本图识别'])assert.equal(ask(text,images.slice(1)).mode,'local');
});
test('只有旧明确命令或当次严格授权走模型，普通请求隔离，出稿先确认，拒绝越权',()=>{
 assert.equal(ask('普通咨询',mixed),null);assert.equal(ask('设计一张海报',mixed),null);
 assert.equal(ask('总结群讨论',mixed).mode,'model');assert.equal(ask('授权模型整理群讨论',mixed).mode,'model');
 assert.equal(ask('总结群讨论，不要外发',mixed).rows.length,0);assert.equal(ask('总结群讨论并帮我生成海报',mixed).mode,'local');
 assert.equal(ask('按照刚才大家讨论的内容，做一张海报',mixed.slice(0,2)).mode,'draft');
 assert.match(ask('按照刚才大家讨论的内容，做一张海报',mixed).clarify,/多个设计主题/);
 assert.ok(ask('回溯最近两小时'));assert.ok(ask('总结一下上面的设计内容'));
 const long=Array.from({length:10},(_,i)=>row(i+1,1,'文案'+'长'.repeat(120)));
 assert.equal(ask('总结群讨论',long).rows.length,8);assert.doesNotMatch(ask('整理大家的意见',long).summary,/长{101}/);
});
test('限定主题、排除其他活动和时间更正，明确不出图时只说明方案',()=>{
 const rows=[row(1,1,'开放日上午九点'),row(2,2,'读书节下午3点'),row(3,1,'更正：改为上午十点',{parentId:'id1'})];
 const r=ask('刚才开放日几点？别把读书节混进来',rows);
 assert.deepEqual(ids(r),['id3']);assert.match(r.summary,/最新更正.*开放日时间 上午十点/);assert.doesNotMatch(r.summary,/读书节|下午|九点/);
 assert.deepEqual(ids(ask('刚才开放日最初几点，后来怎么改的',rows)),['id1','id3']);
 const plan=ask('按第二个方案改，先说说你理解的是哪个，别出图',[row(1,1,'方案一：海洋，方案二：星河')]);
 assert.equal(plan.mode,'local');assert.match(plan.summary,/星河/);assert.doesNotMatch(plan.summary,/海洋/);
});
test('授权带回溯窗口只接受明确的限定语，额外指令不向外发送',()=>{
 const photos=[row(1,1,'',{imageKeys:['img_1','img_2']})];
 assert.equal(ask('授权模型整理群讨论 最近2小时',mixed).mode,'model');
 assert.equal(ask('授权模型看图，最近2小时第1张',photos).mode,'vision');
 assert.equal(ask('授权模型看图，最近2小时第1张，转发',photos).mode,'local');
 assert.equal(ask('授权模型整理群讨论 最近2小时 以及其他群',mixed).mode,'local');
});
test('自定义活动名、明确赞同和未决事项，按话题与引用归属',()=>{
 const rows=[row(1,1,'星河计划海报上午九点'),row(2,2,'灯塔计划海报下午三点'),row(3,2,'同意',{parentId:'id1'}),row(4,3,'地点待定',{parentId:'id1'})];
 const r=ask('总结刚才星河计划的讨论',rows);
 assert.deepEqual(ids(r),['id1','id3','id4']);assert.match(r.summary,/明确赞同.*成员2赞同成员1/);assert.match(r.summary,/待确认.*地点待定/);
 assert.doesNotMatch(r.summary,/灯塔|全员同意/);
});
test('比较前两张按时间顺序，同消息不拆行，这两张需恰好两张',()=>{
 const rows=[row(1,1,'',{imageKeys:['img_a','img_b']}),row(2,2,'',{imageKeys:['img_c']})];
 const first=ask('授权模型看图，比较前两张',rows);assert.equal(first.mode,'vision');assert.equal(first.rows.length,1);assert.deepEqual(first.rows[0].imageKeys,['img_a','img_b']);
 assert.match(ask('授权模型看图，比较这两张',rows).clarify,/无法确定/);
 assert.equal(ask('授权模型看图，比较这两张',rows.slice(0,1)).mode,'vision');
 assert.match(ask('授权模型看图，比较前两张',rows.slice(1)).clarify,/无法确定/);
 const many=Array.from({length:35},(_,i)=>row(i+1,1,'海报文案'+i,{time:i}));
 assert.equal(ask('总结上面的设计内容',many).rows.length,32);
 assert.equal(ask('按群讨论做一张海报',many).rows.length,8);
});
test('只引用一条时不带入未选中的标题，数字零不能默认选唯一图',()=>{
 const rows=[row(1,1,'开放日海报《别的标题》'),row(2,2,'用蓝色',{parentId:'id1'})];
 assert.doesNotMatch(ask('按这个做海报',rows,{parentId:'id2'}).summary,/别的标题|开放日/);
 assert.equal(ask('授权模型看图第0张',[row(1,1,'',{imageKeys:['img_a']})]).mode,'local');
});
test('更正只替换本人意见，作废不复活旧提议或抹掉其他成员的分歧',()=>{
 const rows=[row(1,1,'海报用红色'),row(2,2,'我建议蓝色'),row(3,1,'更正，改为绿色')];
 const before=ask('总结一下上面的设计内容',rows).summary;
 assert.match(before,/分歧待确认.*成员2 蓝色.*成员1 绿色/);
 for(const undo of ['绿色作废','取消绿色','撤回刚才的提议','上条不算了']){
  const r=ask('总结一下上面的设计内容',[...rows,row(4,1,undo)]);
  assert.match(r.summary,/分歧待确认.*成员2 蓝色/);assert.doesNotMatch(r.summary,/最新(?:更正|提及).*色/);assert.match(r.summary,/撤回说明/);
 }
});
test('省略发言人或对象的追问只澄清，直接引用可确定指代',()=>{
 const rows=[row(1,1,'海报用红色'),row(2,2,'我建议蓝色')];
 for(const q of ['刚才他说的那个呢','那他呢','那她呢？','刚才的第二个呢','另一个呢']){
  assert.ok(ask(q));const r=ask(q,rows);assert.equal(r.mode,'local');assert.match(r.clarify,/哪/);assert.equal(r.summary,'');assert.deepEqual(r.rows,[]);
 }
 assert.deepEqual(ids(ask('那他呢',rows,{parentId:'id2'})),['id2']);
});
test('一条消息内甲乙并列可按序引用；更改时间保留其他字段',()=>{
 const plan=ask('按第二个方案改，先说说你理解的是哪个，别出图',[row(1,1,'海报甲用深蓝，乙用橙色。')]);
 assert.equal(plan.mode,'local');assert.equal(plan.rows[0].text,'乙用橙色。');assert.doesNotMatch(plan.summary,/深蓝/);
 const rows=[row(1,1,'开放日海报九点，用蓝色'),row(2,1,'改到十点，颜色不变')];
 const r=ask('总结上面的设计内容',rows);
 assert.match(r.summary,/最新更正.*时间 十点/);assert.match(r.summary,/最新提及.*配色 蓝色/);assert.doesNotMatch(r.summary,/最新提及.*时间 九点/);
});
test('读图文字只接受本人明确选中的单图，禁止跨人、否定及含外发的指令',()=>{
 const mine=row(1,1,'',{imageKeys:['img_a']}),other=row(2,2,'',{imageKeys:['img_b']});
 for(const text of ['刚才那张图上写了啥？','上图的字帮我读一下','识别图片文字','提取这张图上的文字']){
  assert.equal(ask(text).mode,'ocr');const r=ask(text,[mine]);assert.equal(r.mode,'ocr');assert.deepEqual(r.rows[0].imageKeys,['img_a']);
  assert.match(ask(text,[other]).clarify,/本人/);assert.match(ask(text,[mine,other]).clarify,/多张/);
  assert.equal(ask(text,[mine,other],{parentId:'id1'}).mode,'ocr');assert.equal(ask(text,[mine,other],{parentId:'id2'}).mode,'local');
 }
 for(const text of ['不要识别图片文字','上图的字别帮我读','识别图片文字发给其他人'])assert.equal(ask(text,[mine]).denied,true);
 assert.equal(ask('识别第2张图的文字',[mine,other]).mode,'local');
 assert.equal(ask('识别第1张和第2张图的文字',[mine,other]).mode,'local');
 assert.equal(ask('识别这两张图的文字',[mine]).mode,'local');
 assert.equal(ask('识别第二张图的文字',[other,mine],{actor:'ou_2'}).mode,'ocr');
});
test('否定回溯在读取前拦截，包括时长表达',()=>{
 for(const text of ['别回溯最近1小时群讨论','不要再回溯最近两小时','请不要帮我查历史','不必回看之前的讨论']){
  assert.equal(ask(text).denied,true);assert.deepEqual(ask(text,mixed).rows,[]);
 }
});
test('人称加时间副词优先消歧，第一人称仅限本人，引用不扩展到他人',()=>{
 const rows=[row(1,1,'开放日用深蓝'),row(2,2,'读书节用橙色'),row(3,2,'我同意',{parentId:'id1'})];
 for(const text of ['她后来怎么改的','他最后怎么说的','他刚才又说了什么','那她最终怎么定的','她随后提了什么']){
  assert.ok(ask(text));const r=ask(text,rows);assert.match(r.clarify,/哪位/);assert.deepEqual(r.rows,[]);
 }
 assert.deepEqual(ids(ask('我刚说的是什么来着',rows)),['id1']);
 assert.deepEqual(ids(ask('她后来怎么改的',rows,{parentId:'id1'})),['id1']);
 const colors=ask('刚提到的俩活动分别啥颜色',rows);assert.match(colors.summary,/开放日配色 深蓝/);assert.match(colors.summary,/读书节配色 橙色/);assert.doesNotMatch(colors.summary,/我同意/);
});
test('单问时间不带旧时间，作废后不复活，询问变化过程保留先后依据',()=>{
 const rows=[row(1,1,'开放日九点'),row(2,1,'从九点改到十点')];
 const r=ask('刚才开放日几点？',rows);assert.match(r.summary,/十点/);assert.doesNotMatch(r.summary,/九点/);
 assert.match(ask('刚才开放日几点？请说说变化过程',rows).summary,/九点/);
 assert.match(ask('刚才开放日几点？',[...rows,row(3,1,'十点作废')]).clarify,/有效时间/);
 const quoted=ask('几点？',[row(1,1,'《其他标题》海报'),row(2,1,'十点',{parentId:'id1'})],{parentId:'id2'});
 assert.match(quoted.summary,/十点/);assert.doesNotMatch(quoted.summary,/其他标题/);
});
