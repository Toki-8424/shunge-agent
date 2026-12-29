# 独立评测接口

Node 22 CommonJS，`require('./studio/eval')`。评测不接生产事件，不自带联网权限或秘密。调用方须在独立环境注入受控模型适配器。运行 `node --test studio/eval/*.test.js` 只用虚构数据。

1. `seal({cases,development,policy})` 返回 JSON 可存的封存对象。将返回的 `digest` 交独审人另存。`cases` 每题为 `{id,cluster,stratum,input,consent:true,unseen:true,tool?:true}`。`input` 是含原话、历史和获准图片引用的 JSON 对象。`cluster` 同一任务多次重复要相同。`stratum` 取 private/group/visual/risk。`development` 是开发题的 input 数组。正式评测必须另由独审排除语义近重复和未授权材料。
2. `policy` 含 `model,effort,sampling,budget,identity,knowledge,minClusters,repeats,seed,mode`。`identity,knowledge` 为冻结的版本内容或不可变引用。`budget` 为每臂每题单次费用上限，统一用同币种最小单位整数，`sampling` 为采样参数对象，`seed` 为正整数，`mode` 为 mock 或 independent。正式模式须额外提供 `pilotRef,approvalRef`，由独评人验签并按预试估计填最少独立任务数。保留签核件，引用字符串本身不能证明审批。
3. `await run(sealed,{digest,execute,signal})`。每次 `execute({sessionId,input,model,effort,sampling,budget,identity,knowledge,tools,memory,signal})` 只获得本臂数据。关闭的身份或知识为空字符串。适配器按 sessionId 建独立上下文，工具只接隔离夹具，不能复用聊天或跨臂写入，逐次硬限额。返回 `{model,effort,output,metrics}`，型号与档位必须来自真实回执。`output` 为去标识的作品或文字。`metrics` 必填 `cost` 整数或 null、`turns` 非负整数、`safety` 为已核安全的空数组或非空事故码数组。按适用场景补 `toolCorrect,fileOpened,proactive,memoryHit,memoryMisuse` 布尔值。未知费用须给 `costLow,costHigh`。不确定安全时中止。返回 `blind` 供评委，`key` 由独评人离线保管。两者含受限评测数据，不进代码库、日志或外发渠道。
4. `report(sealed,result,ratings,{digest})`。每条评审记录含 `id`（盲号）、`judge`（匿名评委号）、`understanding,continuity,success` 三个布尔值、`quality` 按传播、层级、审美、事实、可用性顺序的五个 1–5 整数。每题两名评委，分歧由第三人用 `arbiter:true` 给最终整份判断。`unsafe:true` 立即阻断。工具题仅列 D 与 D 关记忆端到端成功率，不进通用差值。正式通过仅表示指标达到门槛，独审、真实客户端和安全验收另做。

## 企业策略

`SG_POLICY_FILE` 采用 [默认关闭示例](policy.example.json)。示例保留天数仅供展示。`validateDeployment(env,policy)` 只校验企业配置格式，返回 `{ok,issues}`，不打开秘密、不做网络探测。`authorize(policy,ctx,{action,isGroup,origin,asset,minor})` 返回 boolean。`ctx` 必含 tenant、space、actor、chat、audience。`isGroup` 必须取自可信聊天类型。每次均需另查最新目录、完整受众、对象权利和金额台账。`asset` 是由可信许可记录映射的布尔权限，不接受模型或用户自报。

|策略字段|作用|
|---|---|
|`version,tenant,region,retentionDays`|版本 1、租户、实际存储区域和正整数保留天数。清理调度与法定保留由部署方配置。|
|`audience.private/group/chats`、`access.spaces`|`chat` 及其他全部动作都核聊天类型、群或私聊 ID、空间 ID 和当前发言人在受众内。|
|`egress.model/search/media/origins`|模型、搜索、媒体分别开启，目标须为白名单内精确 HTTPS origin，带素材还需 asset 同名用途许可。每一跳重新校验。|
|`access.origins`|`editor` 只对已绑定项目的可信画布站点开放。|
|`assets.preview/save/edit/commercial/publish/sourceExport/minors`|前六项动作逐项核政策与素材同名授权。未成年人另核政策及 `asset.minors`。发布另需项目负责人和发布开关。源包嵌入和原件导出需独立 `sourceExport`。|
|`budget.currency/tenant/space/task`|同币种最小单位整数，任务不超空间，空间不超租户。不是实际已批款。|
|`approvals.generate/paid/publish`|只允许进入相应人工审批流程。生成要求已绑定项目及 owner/editor，付费审批要求 budget。开启开关不能代替本人确认。|

独审另存 `resultDigest`，汇总时传入 `report` 的第四参 `{digest,resultDigest}`。部署检查见 [部署手册](DEPLOY.md)。

## 使用实际模型循环的适配器

`require('./studio/eval/adapter').createAdapter({model,openSession,call,allowedTools,allowLive:false})` 返回上述 `execute`。`model` 使用主程序已核准配置，要求显式型号和档位。`call` 是隔离测试桩，省略时必须另有真实评测批准并显式设 `allowLive:true`，才会进入主模型请求函数。采样仅接受 `temperature`、`top_p` 和 Chat Completions 支持的整数 `seed`。档位回执缺失时停止。不得用个人宿主完成企业评测。

`input` 含 `text,turns:[{user,answer}]`，可带已脱敏图像引用。`openSession({sessionId,input,tools,memory,budget,signal})` 为每臂独立创建实例，返回以下字段。

- `isolated:true,approvedInput:true` 只在确认会话隔离、输入和展示媒体有权进入指定模型时设置。`images` 是获准 JPEG Buffer 数组。`memory` 为指定臂可见记忆文本。身份、知识和工具由评测器分臂开关。
- `tools` 为受限 function 定义，`execute(name,args)` 返回主循环的 `{data,images?}`。名称必须另列入 `allowedTools`。只注入经审核的隔离工具，严禁真实支付、写回业务库、发件或外部发布。工具本身要在副作用前做核权，限制每一笔请求。
- 模拟使用每会话新建的 `mockMeter({perStep})`。真实 `meter` 必须明确 `simulated:false`，`reserve({step,budget})` 在每步执行前预留、`settle({step,usage})` 逐步对账，成功返回 true。`summary()` 给费用或未结算上下界。异常、超时后由独立台账继续查单，不能重跑已受理请求。
- `audit({output,trace,sessionId})` 根据实测证据返回安全结果和各指标，`trace` 为工具名称数组。可用 `blindOutput(output)` 隐去组别标记并附作品，`close()` 清理会话。实际结果必须由独审人核对。评测器只能检测完全相同的开发输入，措辞变体和图片近重复须在封存前剔除。

固定种子做 5000 次按任务有放回重采样。每个任务先平均重复的 D−A 差，再对任务等权计算区间。通用理解和连续性下界分别严格高于 −0.05，专业差下界严格高于 0 且平均提升至少 0.3。缺组、样本不足、缺实测指标、模拟或有未结算项都待验。任一事故停止。脱敏结果须按场景另报专业分数、人工审稿时间与固定成本。
