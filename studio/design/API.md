# 设计工具接口 · v0.9.0

`require('./design')`。纯 Node 22 CommonJS，输出用内存 Buffer。图片解码用 sharp，固定本机 Chromium 断网渲染，默认 macOS Google Chrome / PingFang SC，Linux 需设置 `SHUNGE_CHROME` 并安装 Noto Sans CJK SC。字体由宿主授权安装，不打包分发。未安装中文字体应阻止正式交付。

## 创建和编辑

`create({title,school,subtitle,date,location,action,qrUrl?,assetRef?,theme:'paper'|'orbit'|'garden'|'swatches',palette?:['#RRGGBB',...],w?:1080,h?:1440,dpi?:144,bleed?:0,layers?})` 同步。缺字段留空，不编造事实。海报 palette 顺序为背景、正文、强调色、辅助色、浅色，色卡可选 2–8 色。hero 接受授权素材 ID，缺省为原创矢量画面。二维码确有目标时设置 qrUrl 为 https 网址。完全自定义时传 layers 取代预设图层。常用 id 为 school、title、subtitle、hero、date、location、action、qr。`swatches` 仅作方向探索。

`doc={schema:1,canvas:{w,h,unit:'px',dpi,bleed,colorSpace:'sRGB'},layers:[{id,type:'text'|'image'|'rect'|'path'|'art'|'qr',z,box:{x,y,w,h},rotation:0,style:{fill:'#RRGGBB',fontSize?,weight?,align?:'left'|'center'|'right'},text?,d?,assetRef?,crop?:'cover'|'contain',lock:boolean,hidden:boolean}],assets:{},fonts:[],...}`。box 使用左上角像素坐标，bleed 为单侧像素。`validate(doc)` 同步校验。`patch(doc,ops,options={})` 同步返回新稿，失败抛错误含 code，旧稿不变。主循环负责维护版本号、双亲、作用范围、并发冲突。撤回重用旧稿另存为新版本。

`design.guidance` 提供精简的自由构图参数说明。自定义图层按底到顶排列，可省略 z、rotation、lock 和 hidden。path 的 `d` 使用局部 0–100 坐标和绝对 MLHVCSQTAZ 指令，最多 200 段，超出框的路径会裁切。仅描线时传 `style:{fill:'none',stroke:'#FFFCEC',strokeWidth:2}`。rect 和 path 都可以在 style 内设置 `gradient:{type:'radial',colors:['#FFE88A','#FFA300'],alphas:[0.6,0],cx:0.5,cy:0.5,r:0.5}`，或 `gradient:{type:'linear',colors:['#FFFFFF','#0A2452'],angle:90}`，颜色默认均匀分布。所有图层可用 opacity 和 radius。文字可调 `font:'serif'|'sans'`、`spacing` 像素、`lineHeight` 倍数与 `valign:'top'|'center'|'bottom'`。图层字段禁止嵌入标记和样式代码。

### SVG 自由绘图入口

`create({svg})` 与 `layers` 互斥。仅解析以下绘图语法，转换成原有 rect、path 或 text 层并再次校验，主档不保存输入标记。指定 `id` 后可直接用该编号编辑。可省略画布宽高并使用同尺寸、原点为 0 0 的 viewBox。

```js
const doc = design.create({svg:`<svg width="720" height="960">
  <rect width="720" height="960" fill="#172645"/>
  <g transform="translate(180 360)" fill="#FFD883">
    <circle id="sun" cx="170" cy="100" r="92"/>
    <path d="M0 240 L100 120 L190 240 Z"/>
  </g>
  <text id="title" x="42" y="152" font-size="86" fill="#FFF">海岸</text>
</svg>`});
```

支持 rect、circle、ellipse、line、polygon、polyline、绝对坐标 path、纯文字 text 和平移分组 g。使用无单位数字和三位或六位十六进制色值。文字支持数字字重、字号、字距、`text-anchor` 与 serif、sans-serif。可在 defs 定义均匀色标的 linearGradient、radialGradient，或由 feGaussianBlur 和零偏移 feDropShadow 组成的 filter。引用仅允许 `url(#本地编号)`。分组展平，透明度相乘、滤镜逐层应用，渐变按方向填满，文字基线近似，复杂曲线可能保留整画布层框。需要精确布局、纹理或路径遮罩时可在导入后 `setBox`、`setStyle` 调整。

最多 128 KiB、1200 个节点、16 层嵌套、每个标签 8192 个字符。拒绝 XML 声明、实体、注释、脚本、事件、样式、图片、外链、use 与未知属性。完整导出 SVG 用于其他编辑器，导回本引擎请使用源包 `reopen`。

### 可编辑效果

保留 schema 1，上限为 512 层，每次 patch 最多 512 项，最多引用 100 个不同素材。使用 `setStyle` 设置或替换完整效果对象，设为 `null` 清除。以下均为 style 内的字段。

|字段|适用图层|示例与范围|
|---|---|---|
|gradient|rect、path、text|沿用上面的线性、径向渐变，文字按排版区域着色，保留可编辑文字|
|blur|rect、path、text|`blur:8`，标准差 0–64 像素|
|glow|rect、path、text|`glow:{color:'#FFE9BA',blur:12,opacity:0.7}`，标准差 0.1–64，透明度默认 1|
|mask|rect、path|`mask:{d:'M0 0 H100 L0 100 Z',invert:false}`，路径内保留，反选为 true 时挖空，坐标同 path|
|texture|rect|`texture:{type:'stars',seed:17,count:800,size:2}`，`grain` 为圆点颗粒，`stars` 混合四角星。背景透明，粒子色取 fill，渐变背景另放一层|

纹理随机种子为 0–2147483647 的整数，默认 1。数量 1–5000，默认 300，整稿最多 20000。基础半径 0.1–32 像素，默认 1。滤镜按图层框裁切，图形与文字应留出光晕空间。模糊与发光各计一次图层框面积，整稿合计不超过 9600 万像素。跨软件打开 SVG 时请比对预览，尤其是字体、文字渐变范围和滤镜支持。主档重开以同环境 PNG 为准。

### 编辑操作

|op|属性（均需 layer 为图层 id）|
|---|---|
|replaceText|value 为文字|
|move|x,y 绝对位置|
|resize|w,h|
|setBox|box 完整四项|
|setStyle|传要改变的 style 属性。去除渐变传 gradient:null|
|setPath|path 层的 d 字符串|
|replaceImage|assetRef，可将 hero 矢量换成授权图片|
|hide、lock|value 布尔值；解锁须由调用端核权后单独给 options.allowUnlock=true|
|copy|version 为来源版本，源图层 id 默认同名，可给 from；由调用端核权后传 options.versions={v5:otherDoc}，目标图层保留原 id、z，记录 sourceVersion。锁定源或目标不可取用。|

## 预览与交付

文字检查分批对同一画面做隐藏、换色和单独显示笔画的渲染。对比测量只采实心笔画，使用合成后的实际前景和背景亮度。抗锯齿边缘也参与遮挡检查。`measured[].ink` 记录实心采样数、遮挡像素、对比不足数量及近似最低比值，过密或无可测笔画的层需人工处理。二维码另做前景覆盖和最终像素解码检查。透明装饰只碰到文字框内的留白不会报告遮字。

下列函数均异步。`opts.asset(id)` 必须是返回获准图片 Buffer 的异步函数。调用方先核展示权，无权或敏感时不要传给渲染。`render(doc,opts)` 返回 PNG Buffer，可选 `scale` 0.1–3 及 `annotations:[{box:{x,y,w,h},text?}]`，标注框为 0–1 归一化坐标，预览使用编号，评论按列表另行发送。`draft:true` 增加草稿角标。`diff(before,after,{...opts,layers:['date']})` 返回局部修改检查结果（相同画布、层盒位置和大小时，仅检查允许层原矩形及抗锯齿边界）。

`review(doc,opts)` 返回 `{issues:[{severity:'error'|'warning',message,layer?,code}],pass}`。正式放行须显式提供 `approvedFacts:true`、`approvedRights:true`、`approvedVisual:true`，分别来自校方事实核对、许可审核、品牌与实际尺寸视觉复核。可传 `expected:{title:'原文',...}`、`expectedQr:'https://...'`、`print:{dpi,bleed,colorSpace:'sRGB',widthMm?,heightMm?}` 指定核对内容和工艺。缺签核时仅可发受控草稿。无 CMYK 转换或厂商打样。需人工确认印刷工艺、特殊字形、复杂图片上的文字可读性和实际扫码落地页。

`bundle(doc,{...opts,rights:async id=>boolean})` 返回包含 document.json、preview.png、editable.svg、说明、清单和获准嵌入素材的 ZIP。`editableSvg(doc,opts)` 可单独导出含文字和矢量的 SVG，导出所嵌素材同样必须有源文件分发权。调用端须先 review 并核权。SVG 在不同软件中的字体和行距可能变化。`reopen(zip)` 返回 `{doc,asset}`，后续可 `patch` 和 `render`。`animate(doc,{...opts,seconds:3,fps:15})` 返回无声 H.264 MP4，支持 1–6 秒、8–30 帧每秒，按图层依次入场，长边最多 1280。调用方单独核验动态发布许可。

## 项目接入

`save(c,{spec,baseVersion,requestId})` 与 `doc`、`restore`、`ops` 三种输入互斥。请求重放需参数一致，并发修改保留冲突版本。私聊按本人和私聊隔离，群稿按项目隔离。`sign(c,v,'approvedFacts',{expectedQr})` 的扫码目标来自已呈现并经人工确认的地址，授权改变后需重新签核。`grant(c,id,{commercial,sourceExport,evidence,expires?})` 只供可信审批入口为本人在画布上传的素材记录授权。不得暴露给模型。`deliver(c,v)` 复核项目当前版本、三项签核、素材使用和源文件分发许可，在同一环境重开源包并比对 PNG 字节后才返回成品。该函数仅生成内存交付物，发送前需再次核对受众与权限。
