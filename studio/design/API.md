# 设计工具接口 · SG-20261228-FULL

`require('./design')`。纯 Node 22 CommonJS，输出用内存 Buffer。图片解码用 sharp，固定本机 Chromium 断网渲染，默认 macOS Google Chrome / PingFang SC，Linux 需设置 `SHUNGE_CHROME` 并安装 Noto Sans CJK SC。字体由宿主授权安装，不打包分发。未安装中文字体应阻止正式交付。

## 创建和编辑

`create({title,school,subtitle,date,location,action,qrUrl?,assetRef?,theme:'paper'|'orbit'|'garden'|'swatches',palette?:['#RRGGBB',...],w?:1080,h?:1440,dpi?:144,bleed?:0,layers?})` 同步。缺字段留空，不编造事实。海报 palette 顺序为背景、正文、强调色、辅助色、浅色，色卡可选 2–8 色。hero 接受授权素材 ID，缺省为原创矢量画面。二维码确有目标时设置 qrUrl 为 https 网址。完全自定义时传 layers 取代预设图层。常用 id 为 school、title、subtitle、hero、date、location、action、qr。`swatches` 仅作方向探索。

`doc={schema:1,canvas:{w,h,unit:'px',dpi,bleed,colorSpace:'sRGB'},layers:[{id,type:'text'|'image'|'rect'|'path'|'art'|'qr',z,box:{x,y,w,h},rotation:0,style:{fill:'#RRGGBB',fontSize?,weight?,align?:'left'|'center'|'right'},text?,d?,assetRef?,crop?:'cover'|'contain',lock:boolean,hidden:boolean}],assets:{},fonts:[],...}`。box 使用左上角像素坐标，bleed 为单侧像素。`validate(doc)` 同步校验。`patch(doc,ops,options={})` 同步返回新稿，失败抛错误含 code，旧稿不变。主循环负责维护版本号、双亲、作用范围、并发冲突。撤回重用旧稿另存为新版本。

`design.guidance` 提供精简的自由构图参数说明。自定义图层按底到顶排列，可省略 z、rotation、lock 和 hidden。path 的 `d` 使用局部 0–100 坐标和绝对 MLHVCSQTAZ 指令，最多 200 段，超出框的路径会裁切。仅描线时传 `style:{fill:'none',stroke:'#FFFCEC',strokeWidth:2}`。rect 和 path 都可以在 style 内设置 `gradient:{type:'radial',colors:['#FFE88A','#FFA300'],alphas:[0.6,0],cx:0.5,cy:0.5,r:0.5}`，或 `gradient:{type:'linear',colors:['#FFFFFF','#0A2452'],angle:90}`，颜色默认均匀分布。所有图层可用 opacity 和 radius。文字可调 `font:'serif'|'sans'`、`spacing` 像素、`lineHeight` 倍数与 `valign:'top'|'center'|'bottom'`。禁止直接传 HTML、SVG 字符串或样式代码。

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
