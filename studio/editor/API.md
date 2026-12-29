# 顺哥 · 私有画布接入合同

`const { createEditor } = require('./editor')`。在受信任服务内实例化 `createEditor(options)`。挂接 `if (req.url.startsWith('/editor/')) return editor.handler(req,res)`，服务监听由宿主负责。`editor.issue(ctx,version)` 同步返回 10 分钟内单次兑换的 URL，只发给当前授权人。兑换后原浏览器可在一小时内凭两枚不同路径的 HttpOnly Cookie 重开原链接，回到该会话最新保存的版本。重新打开不会延长有效期。`editor.close()` 撤销所有本进程会话。`editor.revoke(ctx)` 撤销此租户下当前账号的所有画布令牌。

|选项|合同|
|---|---|
|`origin`|精确公网 HTTPS origin 或 `http://127.0.0.1:端口`。仅后者支持无 SSO 的本机个人验证，须只监听本机。|
|`authorize(ctx,{version,action})`|必填。每次操作重查权限和受众，只有 `true` 允许。action 取 `view`、`edit`、`comment`、`upload`、`review`。|
|`submitReview(ctx,version)`|可选。提供时显示“提交审核”。收到 `{ok:true}` 表示已将预览和审核卡送达原会话。成功与在途请求在进程内按租户、空间、项目、会话、用户、版本合并一小时。宿主须持久去重并在通知前重新核权，未知状态查回执。|
|`load(ctx,version)`|按原项目读不可变版本。返回 design doc 或 `{doc, comments}`。|
|`render(ctx,doc)`|只渲染由服务端 load 及 patch 得到的图层。返回 PNG Buffer。所有资产在宿主按权读取。|
|`patch(doc,ops)`|可选，默认 `require('../design').patch`。保存前校验整批变更。|
|`save(ctx,{baseVersion,ops,comments,requestId})`|必须在宿主事务复查版本和权限，requestId 去重。返回 `{version}` 或 `{version,conflict:true}`（冲突分支），不允许覆盖较新主版。只评论可返回原版本。`comments` 为本次新增的 `{version,layer,rect:{x,y,w,h},text}`，坐标按图面归一化，原始版本不可改，评论人由宿主取 ctx.actor。|
|`upload(ctx,{buffer,mime})`|可选。只允许 JPG/PNG，宿主再次验权并保存为当前项目内临时素材，返回 `{id}`。|
|`loginUrl({state,redirectUri})` 和 `exchange(ctx,{code,state,redirectUri})`|公网必填。使用企业飞书 OAuth，前者返回 HTTPS 授权网址，后者用服务端凭据验证后返回 `{actor,tenant}`，均须与签发时一致。回调为 `${origin}/editor/callback`。|

企业接入在 options 内展开 `...require('./editor').feishuLogin({appId,appSecret})`。在同一飞书应用登记精确回调地址，使用该应用的 open_id 和 tenant_key 作为 actor 和 tenant。OAuth 仅在 HTTPS 上启用。测试可注入 fetchImpl，真实凭据只从宿主安全配置提供。

单实例短期会话只驻内存，服务重启后须重发链接。企业多实例需按会话粘性路由或将此模块独立单实例部署。禁记录 URL、原始请求、OAuth 回调及图片正文，不把会话链接放群里。未开放公共代理。画布仅承担图层编辑、标注与请求审稿，生成、发布和审批由独立工具处理。

## 编辑及送审

老师在同一工作台拖动和输入，先看即时近似效果，停手 300 毫秒再核对服务端预览。叠放图像、旋转和不同设备字体可能有偏差，保存前等待最新渲染。顶部保留撤销与重做，独立提供保存和提交审核。送审自动先保存，有分支暂停确认。进度旋转、按钮反馈和结果弹窗沿用原色系，支持减少动效。保存失败保留页面输入，审核失败保留已保存版本。重开恢复已保存内容，未保存的改动仅在当前页面保留。
