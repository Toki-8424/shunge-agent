# 存储合同 · SG-20261228-FULL

CommonJS `const {openStore}=require('./store')`。`await openStore({dir,key,connectionString?,strict?,environment?})`。`dir` 为独立绝对目录（测试可用 `memory://`），`key` 为 32 字节 Buffer。默认 PGlite，配置连接串则用 pg 且强制严格目录。运行私聊的本地模式默认信任入口已验证的 ctx，首次注册空间后该空间也启用严格目录。严禁将客户端或模型提供的身份当 ctx。

`ctx={tenant,space,actor,chat,project:'',roles:[],audience:[actor],aclRev:1,task,signal}`。群聊 audience 必须是当前全部成员的内部 ID 数组。群聊不读写 private。单人私聊由入口保证 chat 为绑定私聊。严格模式必须 `await db.configureSpace({tenant,space,aclRev:1,members:{[actor]:['owner','editor','reviewer','budget','admin']},chats:{[chat]:[actor,...]},projects?:{[project]:[actor,...]}})`，此管理操作仅限受信任目录同步，按更高 aclRev 替换全量，`await db.authorize(ctx)` 核权，旧版本停用。目录管理接口禁止注册为模型工具。未传 projects 表示项目使用空间成员范围。

- `await db.put(ctx,kind,id,json,{ifRev?,scope?})` → `{id,value,rev}`。`ifRev:0` 要求不存在，未给则覆盖（并发写推荐显式 rev）。scope 可为 `space`（默认）、`project`（要求 project）、`private`（个人且同 chat）。租户、空间内同 kind/id 唯一，不能隐式换归属，已删除 ID 禁止再用。kind/id 为非空字符串，最长 256 字符，JSON 不带 Buffer、函数或 BigInt。
- `await db.get(ctx,kind,id)` → `{id,value,rev}` 或 null；`await db.list(ctx,kind)` → 数组；`await db.remove(ctx,kind,id,{ifRev?})` → boolean。`await db.blob(ctx,buffer,mime,{scope?})` 返回随机 id，`await db.readBlob(ctx,id)` 返回 Buffer 或 null，`await db.removeBlob(ctx,id)` 删除。
- `await db.transaction(ctx,async tx=> { ... })` 同一租户写入串行，回调中用 `tx.get(ctx,...)` 等与 db 相同的签名。不可嵌套，不要从回调直接调用外层 db 方法。抛错即回滚。只在事务内做数据库操作，勿执行外部模型、HTTP、付款或发信。
- 访问失败抛带 `code` 的 Error，`DENIED`、`STALE`、`INVALID`、`DELETED` 等；定稿、付费、分享等动作另由服务按角色核准。关闭用 `await db.close()`。

## 身份与部署

1. PGlite 落盘目录必须独占、属本人、权限 0700，进程关闭后才能再打开。生产 PostgreSQL 由数字化采用独立 schema owner 一次性执行同目录 `schema.sql`，参照末尾授权语句创建无超级、无绕过行安全、无所有权的独立运行角色。运行时验证三表启用了强制行安全。连接串只允许无参数或 `?sslmode=verify-full`，客户端明确强制证书校验。公司 CA 可通过 `ssl.ca` 提供。外部 PostgreSQL 主机、证书、正常与拒绝用例仍需现场核验。
2. 两端均在当前租户事务内设置 RLS 会话参数并取得事务级互斥锁。数据库仅允许本租户当前空间及组织财务分区，业务接口再核对当前受众、项目、私聊。`scope:'tenant'` 仅限内部 `ledger-org`，读写都必须显式传此 scope，不能供模型查询。`db.directory({tenant,space})` 仅供运维读取；`db.configureSpace` 是目录管理权限，禁止向会话公开。建议显式设置 `privateChats:['p1']`，群上下文必须填 `chatType:'group'`，项目若有限制必须设置完整 `projects`。角色只允许目录成员拥有的子集，权限判断来自可信入口。撤销或换群用更高版本替换，同版本写入返回 `STALE`。已发出或已下载的客户端副本无法强制收回。
3. 媒体暂用公司控制的 PostgreSQL 加密二进制对象，单项上限 128 MiB。`db.blobMeta(ctx,id)` 返回 `{scope,mime,size}` 或 null。`removeBlob` 一并清理引用该媒体的 visual 和关联 feedback、decision，直接删除 visual 也清理对应反馈和决定。其余工具必须维护自己的删除关系。所有业务内容、目录及备份通过 Node 原生 AES-256-GCM 加密，环境、租户、空间、记录ID、类型、范围、归属和版本绑定验证。查找键、归属标识、时间和大小等元数据可见，使用不透明内部 ID，另由部署侧保护磁盘、数据库传输和备份介质。

## 导入、导出与恢复

- `db.exportData(ctx)` 返回当前有权访问的业务 JSON 数组，媒体通过已核权的引用单独读取。导出物须加密管理。`db.importData(ctx,records)` 只给 admin，输入 `{kind,id,scope,value}` 数组，返回 `{total,success,skipped,pending,failed,issues}`。使用批准过的独立批次，先消除重复和未知归属，每个私有批次绑定到已核对的本人上下文，保留原 ID 映射。未知 scope 进入待查，不覆盖冲突或已删除项目。该接口不能代替整库恢复。
- `db.backup(ctx)` 输出含空间全部记录和媒体的加密 Buffer，包括空间内个人记录，仅供获批受托管理员离线保管。`db.safeguards(ctx)` 另存最新授权目录与删除记录的加密 Buffer，先生成数据备份再取保全清单。每次撤权与删除后更新独立保全副本。`db.restore(ctx,backupBuffer,safeguardsBuffer)` 仅向空空间恢复，要求当前管理员有效、保全清单不早于备份，重放删除和撤权后才可查。恢复前停业务，恢复后核验在途支付、重复消息、审批状态、可见性和文件摘要，核对原件与备份间增量，再授权开放。
- `guardDir` 可指定受保护的独立 0700 持久挂载目录，不能随业务库一起回滚。目录及删除清单变化时事务提交前写入额外加密副本，在每一笔访问和恢复前校验。若在提交前异常断电而两侧清单不一致，则拒读，先由数字化在隔离副本核对。恢复环境必须复用同一套最新保全目录。禁止把旧备份配套的旧清单同时恢复到该挂载，否则无法判定最新状态。未配置时由管理员另行证明独立清单新鲜度。单空间备份不含 `ledger-org`，不可据此把租户余额重设为零。
- 组织账本只由运维 CLI 通过 `openStore({ledgerAuthorities:[{tenant,space,actor}],...})` 单独授权。名单来自独立受控文件，仅空间 admin 与 budget 双角色仍会被拒绝。操作人在最新目录及当前 ctx 均需双角色，受众仅本人。`db.backupLedger(ctx)` 返回加密 Buffer，`db.restoreLedger(ctx,buffer)` 返回 `{restored}`，限定同环境、租户和授权空间且组织账本为空。先恢复最新目录与空间数据，再恢复组织账本。启用 `guardDir` 后逐次核对账本版本和内容摘要，账本回退、旧快照或清单缺失时禁止使用，需恢复匹配的账本。变更频繁时建议使用数据库连续归档。主库与独立清单提交之间故障会阻止继续访问，需在隔离环境核对最后成功交易和账单，不可通过删除保全文件或取消挂载绕过。未配置 `guardDir` 时须另行核验快照新鲜度。所有支付在恢复后对账完毕前保持关闭。
- 轮换用 `openStore({key:新密钥,oldKeys:[旧密钥],environment:同一环境名,...})`，逐空间由 admin 调 `db.rekey(ctx)`，覆盖目录、内容和媒体。组织财务分区由上述独立授权人执行同一方法时一并轮换。重新生成备份及保全清单，验证以新钥独立重开，按留存策略托管历史密钥。无对应历史密钥无法读取旧备份。

## 复查

从项目根目录执行 `node --test studio/store/store.test.js`。测试用虚构成员、内存实例和隔离临时目录，覆盖停权、私聊隔离、跨空间限额竞争、事务回滚、代际备份清除、独立清单、导入和换钥。无真实私料，不涉及外部服务。正式部署需在目标数据库验证证书、角色权限及故障切换，并按实际容量评估事务串行、备份峰值内存和大对象成本。
