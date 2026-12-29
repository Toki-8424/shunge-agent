# 费用与生成接口 · SG-20261228-FULL

`const { createLedger, createGateway, digest } = require('./ledger')`，CommonJS。`digest(jsonOrBuffer)` 返回稳定 SHA-256。示例金额全部用最小货币单位整数，默认关闭外部生成。先验明发言者、成员、受众、项目、用途、媒体授权。ctx 仅由运行时签发，不接受模型或卡片传入的角色及身份。

```js
const ledger = createLedger({db, providers:{}, limits:{tenant:0,space:0,task:0,currency:'CNY'},
  authorize:async (ctx, action, record)=>false,
  current:async ctx=>({version:'v1',digest:digest(doc)})})
// 可单独使用。每个真实调用唯一且稳定的 callId，模型用量不等同于已知费用。
await ledger.recordUsage(ctx,{callId:'id',kind:'text',model:'model',usage:{total_tokens:10},actual:null,estimated:null})
await ledger.summary(ctx) // 当前任务，已结算、未知、预留、各项消耗
// 仅已接入获准媒体服务时。spec 和 inputs 都由服务端从已确认项目构造。
const spec={version:'v1',digest:digest(doc),scope:'背景',provider:'corp',kind:'image',quantity:1,
  inputs:{prompt:'原创描述',size:'1024x1024'}}
const q=await ledger.quote(ctx,spec) // {id,provider,model,scope,version,digest,kind,quantity,unitPrice,currency,maxAmount,expiresAt,...}
await ledger.confirm(ctx,q.id) // 展示原型后，明确的人类确认事件。免费也需要
await ledger.approve(ctx,q.id) // 另一个明确的人类费用批准事件，仅 budget，免费无需
const op=await ledger.generate(ctx,{quoteId:q.id,operationId:'intent-id',inputs:spec.inputs,quantity:1})
await ledger.status(ctx,op.operationId) // 只查单，永不补发生成
```

所有方法为 async。`current` 校验最新项目版本及内容，`authorize` 对生成/出域和审批身份实时判权，任一缺失或非 true 拒绝生成。只注册经批准的适配器。ctx.roles 包含 owner/reviewer 可确认，budget 可批费，owner/editor 可执行。不得将 confirm 或 approve 暴露为模型自主工具。审批与确认必须通过独立可认证的用户动作进入。工具回包和文本推断均不能调用审批。模型可见内容不得含凭据、原始存储路径或密钥。

`providers` 键名等于 spec.provider，值 `{model,kind,unitPrice,currency,submit(request),status(request)}`，或 `createGateway({baseURL,token,model,kind,unitPrice,currency})` 的结果。kind 支持 image、edit、video。request 为 `{operationId,kind,model,quantity,inputs,signal,...}`，查单不含 inputs。生成输入只含提议参数和获授权资产引用，报价只存输入摘要。返回 `{state:'accepted'|'settled'|'not_charged'|'unknown',receipt,actual,outputs:[{id,mime}],usage}`。settled 需唯一供应商交易号、实付整数且同币种。未能证明未受理和未计费时保留 unknown。客户端只消费 settled 且已复核权限的输出。异常抛带 `code` 的脱敏 Error。

## 运行入口

生成服务以报价 ID 作为本地操作 ID，适配器只向网关传其租户、空间和项目绑定摘要。`source` 回调可按 `record.blobId` 核对媒体，`reason` 为 image、mask 或 reference，`phase` 为 quote、generate、submit 或 delivery。交付前后都需有效授权。输入总计不超过 16 MiB，单图不超过 1600 万像素，自动旋转、移除元数据并转 PNG 后总计也不超过 16 MiB，蒙版与原图尺寸相同。输出许可要求展示和持有两项，商业许可缺省为否。视频仅核对容器头和声明类型，交付前仍须另验播放、内容和政策。若已受理后出现相互矛盾的未扣回执，保留预留继续对账。

### 局部修补

`edit` 需要两份已授权文件，原图 `assetId` 及不透明的纯黑白 PNG 蒙版 `maskId`。两者按图片方向校正后宽高必须完全一致。白色像素允许修改，黑色像素保留原图，禁止灰色、彩色、透明和全黑或全白蒙版。可省略 size，填写时必须是与原图相符的 `宽x高`。上传时保留 PNG，不经有损 JPEG 转码。授权卡注明白色像素数量和外接框，实际合成按逐像素蒙版处理，框内黑色点也受保护。

提交和查单使用相同的合成校验。解码到 8 位 sRGB RGBA，原图、蒙版、供应商结果宽高一致后，只把白色点对应的新值写回原图，导出无损 PNG 再解码逐字节比较。返回 `edit:{range,changed,restored,outsideChanged}`，记录范围、白区实际变化数、供应商在黑区产生且已纠正的差异数及最终黑区差异数。校验失败不交付，保留已结算金额。核验对象是服务端输出 PNG，飞书客户端二次转码后的预览另行验收。

### 真人卡片

`const a=require('./actions').actions({db,media,projects,check,may,memory})`。在受控入口调用 `await a.issue(ctx,{type:'review'|'rate'|'quote',version,quoteId?})` 获取卡片本体，封装为 `{kind:'card',card,project,version}` 回复。仅飞书鉴权通过的卡片点击事件可调用 `await a.handle(ctx,action.value)`，返回带 project、version 的回复数组。票据含两个随机字段 ticket 和 choice，不接受角色、金额或自定义动作。严禁将回调注册为模型工具或把点击字段纳入模型上下文。入口负责事件验真、事件去重和回复前复核。回调上下文项目留空会从票据恢复，指定项目必须与票据一致。

票据有效期最长 10 分钟，绑定空间、会话、受众、权限版本和稿件摘要，私聊同时绑定本人。每张限用一次。审核需逐项重新点击，三项通过且自动检查通过后才发交付按钮。群内允许不同有权成员分步确认原型、批准费用、执行生成。生成后原报价只查单。卡片异常或过期可用原始版本及报价重新签发。不得通过新报价重试未知扣费。评分在私聊仅限本人，群聊记入当前项目。首次使用需在飞书开放平台配置卡片事件并在真实客户端核实点击回调。

```js
const { createMedia } = require('./ledger/service')
const svc = createMedia({db,cfg,authorize,current})
const q = await svc.quote(ctx,{version:'v1',scope:'背景',kind:'image',prompt:'暖色原创插画'})
// 经两次相互独立的授权操作后，才能提交。审批不能由模型发起。
await svc.confirm(ctx,q.id)
if(q.maxAmount>0) await svc.approve(ctx,q.id)
const result = await svc.generate(ctx,q.id)
// accepted 或 unknown 时仅调用 svc.status(ctx,q.id)
```

`cfg.media` 为空时禁用所有生成，不影响 `svc.ledger.recordUsage` 和 `svc.summary(ctx)`。启用时由部署方配置 `{origins:['https://corp.example'],limits:{tenant,space,task,currency:'CNY'},image:{baseURL:'https://corp.example/v1',tokenEnv:'SG_MEDIA_KEY',model:'已批准型号',unitPrice:200,rights:{license:'许可号',display:true,store:true,commercial:false}},edit:{...},video:{...}}`。仅示意，密钥由企业环境注入，不存配置文件。每次报价固定一幅或一段，价格必须覆盖当前范围含时长和分辨率。动态定价服务需由网关返回固定上限或单独适配。生成参数可含 assetId、maskId、referenceIds、size、duration、seed，edit 必须有原图和蒙版。assetId 等为授权 blob 引用，传出前逐件核验摘要、用途和授权，禁止未授权学生影像。`current(ctx)` 返回 `{version,digest}`，绑定展示过的草稿。`authorize(ctx,action,record)` 须覆盖 `source`（逐件外发）、`quote`、`confirm`、`approve`、`generate`、`submit`、`read`、`status`、`revoke`，仅返回 true 允许。特别核对 confirm 为真实草稿确认，approve 为人类费用批准，submit 为授权范围内的媒体出域并检查成员及批准人未撤权。调用方须保证版本与摘要来自受控主档而非模型。拒绝或撤回后仍可通过重新核权的预算人员查单。`svc.generate/status` 返回 `{state,operationId,actual,currency,buffer?,mime?,rights?,reason?}`，仅 settled 且有展示权限并下载验证后附媒体。商业发布、外部发送仍须另行批准。

网关在指定 baseURL 下提供 `POST /jobs`，接收 `{operationId,model,kind,quantity,inputs,maxAmount,currency}`。幂等键与 operationId 一致。`inputs.assets` 为获准的 `{id,mime,base64}` 数组。必须在服务端执行最高价与幂等约束。`GET /jobs/{operationId}` 只查状态。两个响应都须含相同的 `operationId,model,kind,currency` 和上述状态结构。`not_charged` 要求 `accepted:false,actual:0`。`GET /assets/{id}` 用同一凭据获取媒体，校验固定域、响应类型、签名及体积，不接受任意 URL。所有 HTTP 或返回结构未知的错误均不会重新提交。仅对账能解除未知占用。费用异常需由财务在停用支付后核对原始凭证并受控修正，不能由对话解除冻结。

`ledger.pending(ctx)` 为项目内未结操作；`ledger.getQuote(ctx,id)`、`ledger.revoke(ctx,id)` 可读及撤销审批。付费文本等工具调用应先用 `reserveUsage(ctx,{callId,kind,model,estimated})` 预留最高金额，仅 fresh 为 true 时调用服务，`recordUsage` 用相同键结算。未知保留预留，证实免费需明确传 0。钱包按租户、空间及报价任务三层累计，当前不自动重置，跨周期由财务另审。私聊订阅只报告已知 token，未回报金额保持未知。没有任何接口会自动切换模型。
