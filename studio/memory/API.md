# 视觉与决策记忆接口

`const m = require('./memory').createMemory({db})`。可选 `now`、`halfLifeDays`（默认 120）及 `timezone`（默认 Asia/Shanghai）。方法都是异步的，首参为服务端核验过的 `ctx`。也可传 `db:tx` 加入存储事务。私聊要求 `ctx.chatType==='p2p'` 或 `ctx.privateChat===true`，同时排除 group，受众只有本人。项目另由 `ctx.project` 绑定。不要把用户或模型填的身份、日期、许可或审批声明直接当凭据。

## 视觉索引

- `index(ctx,{id,buffer,title,source,rights,tags?,version?,blobId?,scope?,expires?,description?,region?,layout?,approvedBy?,minor?})`。默认私聊 private，其他有项目时 project，无项目时 space。非私有写入须 owner 或 editor。`region` 为方向纠正后归一化 `{x,y,w,h}`。`expires` 用未来毫秒时间戳或可解析日期，省略或 null 表示无到期日。仅获准长期存储及展示的图片可入库。仅供浏览的外站图禁止留存。涉及未成年人，调用方必须额外核实授权、受众和用途，`minor` 只是标记。
- `rights` 要求 `{store:true,view:true}`，其余 `edit,commercial,publish,export` 默认 false。省略 `blobId` 会保存独立原始字节，调用方应先清除不需要的元数据。传既存 `blobId` 时复核数据及可见范围，禁止扩大。返回记录含 `id,blobId,scope,rights` 和分析摘要。`setRights(ctx,id,rights,{expires?})` 仅 owner 可用。撤权调用 `forget(ctx,id)`，限创建人或 owner，删除索引和关联反馈、决策。模块自管图同时删除，外部引用的源对象由其所有服务统一 `db.removeBlob`。管理端原图和工作副本须同步撤权。
- `search(ctx,{query?,buffer?,region?,limit?,color?,layout?,year?,approvedBy?,tags?,purpose?,threshold?})` 返回 `[{id,title,source,rights,blobId,version,score,reasons,...}]`，默认 8 条，最多 100 条。按登记年份、确认人、授权用途、标签、构图等筛选，再对文字、图片、色彩、构图及已关联 `assetId` 的有效历史评价排序，按图像摘要去重。`color` 为 #RRGGBB，`purpose` 默认 view。`analyze(buffer,{region?})` 是单独导出的本地栅格分析，边缘重心与色彩网格不能证明人物、仰俯拍或画面语义，须另行复核。

## 反馈与决定

- `rate(ctx,{version,score,reason?,dimension?,direction?,feature?,scope?,supersedes?,eventId?,assetId?,confidence?,expires?})` 为整数 1–5。默认私聊 private、群 project，空间级需 owner。每人每个项目、版本、范围、维度、资产有一个有效值。改分须给 `supersedes:上次返回的eventId`，旧事件冲突返回 STALE，原事件重放幂等。`feedback(ctx,{version?,assetId?,history?})` 查看，`history:true` 包括撤销和修订。`withdraw(ctx,id)` 撤销本人的记录。
- `preferences(ctx)` 只统计明确给出特征且方向为 ±1 的可见个人、空间偏好。项目评论不扩展至其他项目。可信度为 0–1，默认 1。权重按半衰期衰减，返回样本数、反例数和原因。整稿分不能推断风格偏好。
- `decide(ctx,{version,action,reason,scope?,eventId?,parents?,assetId?,evidence?})` 记 accept、reject、revise、adopt、download、publish、result 或 confirm。`history(ctx,{version?,assetId?})` 查询可见版本祖先及决策。决定只记录事实，不产生发布、支付、下载动作。

## 知识与指南

- `propose(ctx,{title,body,source,scenario,counterexample,consent:true,redacted:true,eventId?,type?,replaces?,expires?})` 限 owner 或 editor 提交已获授权、脱敏的 knowledge、experience 或 skill。`review(ctx,id,{action,evidence})` 顺序为 validate（非作者 reviewer）→ approve（owner）→ regression（非作者 reviewer）→ publish（owner）。证据必填，独立验证报告及实际授权由审核端核验。owner/reviewer 可 reject，owner 可 rollback 恢复被替代版本。`knowledge(ctx,{query?,limit?})` 仅返回当前有效项，`candidates(ctx)` 限 owner/reviewer。无法改写生产权限和规则。
- `require('./memory/skills')` 导出同步 `listSkills()` 与 `guide({skill?,query?})`。按方法 ID、中文名或检索词查七类十五条原创指南。返回 `{items:[...]}`，序列化不超过 1600 字符。条目给出处、输入、检查、反例、版本和失败处理。引用网址作为依据，不自动联网。专业建议服从已核验的校方事实、集团规定及实际工艺。

## R16 离线对照

运行 `node studio/memory/benchmark.js`。虚构留出集 11 张同色构图，3 个有答案查询及 1 个无可用项，混入错误确认人、缺编辑权、不可见图。三组前五命中依次为 1/3、3/3、3/3，错图为 14/15、12/15、12/15。每题只有一个相关项，返回五张时即使首位正确也有四张错图。三组各正确拒答 1/1，越权 0。第三组加本地 16×16 灰度向量，没有观察到额外收益。仅是计算回归，不能代表真实图库、语义模型或生产时延。

`benchmark({assets,queries,encoder,split:'holdout',now?})` 适用于预先获准的离线手标集。`encoder` 提供 `{licensed:true,source,revision}`。每行有唯一 id、`project,nearDuplicate,split`（dev 或 holdout）、`authorizedForEvaluation:true,buffer,vector,encoderRev`。向量必须非零、同维、同版本。项目、近重复组或相同图像摘要跨集会拒绝执行。资产行另给 `text,visible,rights,year,approvedBy,business?,expires?,rating?`。查询行另给 `query,allowed,relevant,year?,purpose?,approvedBy?,business?,region?`，两个 ID 数组由独立标注产生。三组均在同池按相同规则硬筛。向量组在结构分上加 35% 归一化余弦相似度。时延包含查询图特征计算与排序，不含预生成向量和索引。`metrics(rows)` 也可统计外部返回的 `{id,ranked,relevant,allowed,ms}`，仅取去重前五，空分母为 null。独立标注和真实候选权限不可由此工具代替。
