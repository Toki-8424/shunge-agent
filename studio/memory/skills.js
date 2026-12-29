'use strict';
// Curated, read-only reference material. Lookup never dispatches an action.
const doubleDiamond='https://www.designcouncil.org.uk/our-resources/the-double-diamond/';
const needs='https://www.gov.uk/service-manual/user-research/start-by-learning-user-needs';
const writing='https://www.w3.org/WAI/tips/writing/';
const wcag=section=>'https://www.w3.org/TR/WCAG22/#'+section;
const catalog=[
  ['planning','策划','受众、传播目标、报名路径与验收',[
    ['校园招生直播与开放日','分别写出家长在做的决定和学生想体验的内容。只选一个首要受众，把最影响决定的问题写在首屏，用可核实的课堂场景作证。直播预约、到校报名分开记录，不能用浏览量代替报名。',needs],
    ['传播任务与渠道','先确认受众在哪里看到作品、停留多久、下一步如何行动。校门远视横幅只保留事件和方向，群分享卡留下时间与入口，详情页承接日程和条件。请未参与设计的人复述活动并实际找到入口。',needs]
  ]],
  ['visual','视觉','版式、色彩、焦点和可读性',[
    ['海报对比度与色彩','按实际背景最难辨认处核对字色。网页 WCAG 2.2 AA 普通文本至少 4.5∶1，大文本至少 3∶1。照片底亮度变化大时加实色衬底再测。印刷须另看打样，屏幕阈值只能参考。',wcag('contrast-minimum')],
    ['中文排版与阅读顺序','先按语义切标题，再调字号和行距。避免句首出现句末标点，检查日期、数字与单位是否误断。缩到手机预览检查主标题、日期、入口的阅读次序，长文移到详情页。','https://www.w3.org/TR/clreq/'],
    ['构图与图像裁切','先标记照片中传达信息的动作、人物和物件。为横幅与竖屏分别选裁切框。主体缺失就换图或扩展留白。信息图提供文字等价内容，装饰图在网页使用空替代文本。','https://www.w3.org/WAI/tutorials/images/']
  ]],
  ['creative','创意','分歧方向、参考图拆解和小样验证',[
    ['参考图与创意方向','用同一事实试三条叙事线。以招生直播为例，可突出老师现场答疑、实验过程或学生提问。分别画黑白小样，写出每版依赖的真实素材和误解风险，再比较主次关系。',doubleDiamond],
    ['筛选与混合方案','从用户选中的参考图分别抽取视线动线、文字密度、光线。每次只换一个变量做对照，记录哪项帮助观众理解活动。保留原图来源，未获授权只分析方法。',doubleDiamond]
  ]],
  ['copy','文案','标题、信息层次和行动文案',[
    ['标题与正文','先写能核实的具体活动，再加一句受众能获得什么。把时间、地点、参与条件分组，删掉无法证实的承诺。只保留标题和小标题朗读一遍，确认能讲清整件事。',writing],
    ['报名入口与链接','给入口写具体动作和对象，如“预约开放日直播”。多个活动同时出现时补上场次或日期。海报配文同时放可点击的同一目标地址，便于在本机打开。',wcag('link-purpose-in-context')]
  ]],
  ['review','审稿','核对信息、识别障碍和扫码验证',[
    ['二维码留白与扫码','标准 QR Code 四周各留至少 4 个模块宽的安静区。以最终导出尺寸和压缩后的分享图分别扫码，核对解码地址、目标活动、开放时间及访问权限。仅看见方块图案不能证明入口可用。','https://www.qrcode.com/en/howto/code.html'],
    ['颜色和状态审查','转灰度检查已满、可约、必填等状态能否分清。对只用红绿区分的项目补文字或不同形状，再核对小尺寸截图。',wcag('use-of-color')]
  ]],
  ['delivery','交付','出血、源档、印前与多端检查',[
    ['印刷尺寸与出血','先取得承印方成品尺寸、出血、安全边距和色彩配置。背景铺满出血，正文和标志避开裁切边。导出后对照成品框与出血框，检查字体、链接图和有效分辨率，最后看实物样。','https://helpx.adobe.com/indesign/using/printers-marks-bleeds.html'],
    ['可编辑源档与归档','以确定版本打包文档、允许再分发的字体和链接图，附上预览、许可清单与替代字体说明。换到空目录重开，编辑一处标题再导出，与原图比对其他图层。','https://helpx.adobe.com/indesign/using/preflighting-files-handoff.html']
  ]],
  ['motion','动效','字幕、静音播放和运动风险',[
    ['短视频字幕与静音回放','为预录内容中理解所需的对白、发言者和重要声音配同步字幕。静音回看，确认时间、入口和关键信息完整，字幕不遮脸或二维码。',wcag('captions-prerecorded')],
    ['动画闪烁与暂停','优先用淡入、位移代替闪烁，避免一秒内超过三次闪烁。网页自动运动超过五秒并与其他内容并行展示时，检查能否暂停、停止或隐藏，另备静态版。',wcag('pause-stop-hide')]
  ]]
];
// Method notes are subordinate to verified local facts, binding brand rules and channel specifications.
const checks={
  planning:['受众、目标、渠道、已核实事实','验证报名全路径','用点赞数代替到场人数'],
  visual:['原图、成品尺寸、文字层级','缩略预览与背景最弱处检查','只测纯色样本就判整图合格'],
  creative:['活动事实、允许参考的样图','黑白小稿仍有不同叙事','只换配色当作多个创意'],
  copy:['受众、活动、已批准表述','核实标题、场次与入口','用猜测补齐时间或成绩'],
  review:['最终尺寸实稿、目标地址、验收条件','在实际目标设备上验证','只检查设计原稿就认定压缩图可扫'],
  delivery:['工艺要求、源档与许可清单','换目录重开并导出','无许可打包第三方字体'],
  motion:['分镜、字幕、输出渠道','静音观看并检查逐帧变化','音轨单独承载报名时间']
};
function listSkills(){return catalog.map(([id,title,description])=>({id,title,description}));}
const norm=s=>s.normalize('NFKC').toLowerCase().trim();
function guide({skill='',query=''}={}){
  const output={items:[]};
  if(typeof skill!=='string'||typeof query!=='string')return output;
  const requested=norm(skill.slice(0,64)),text=norm(query.slice(0,512));
  if(!requested&&!text)return output;
  const terms=new Set();
  for(const word of text.match(/[\p{Script=Han}]+|[a-z0-9]+/gu)||[]){
    if(word.length<2||/^[a-z0-9]/.test(word))terms.add(word);
    else for(let i=1;i<word.length;i++)terms.add(word.slice(i-1,i+1));
  }
  const matches=[];
  for(const [id,name,,entries] of catalog){
    if(requested&&requested!==id&&requested!==name)continue;
    for(const [title,method,source] of entries){
      let score=0;
      for(const token of terms)score+=norm(title).includes(token)?4:norm(method).includes(token)?1:name.includes(token)?1:0;
      const [inputs,check,counterexample]=checks[id];
      if(score||!text)matches.push({score,item:{skill:id,title,method,source,version:'2026.12.1',inputs,check,counterexample,tools:[],onFailure:'缺证据标待核，冲突列出处交负责人确认'}});
    }
  }
  for(const {item} of matches.sort((a,b)=>b.score-a.score)){
    output.items.push(item);
    if(JSON.stringify(output).length>1600){output.items.pop();break;}
  }
  return output;
}
module.exports={listSkills,guide};
