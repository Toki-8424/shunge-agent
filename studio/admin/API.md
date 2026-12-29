# 本机与企业管理命令

入口为 `node studio/admin/index.js /绝对路径/请求.json`。一次执行一个动作，收到退出码 0 才可使用回执。失败只打印错误码，不打印凭据、内容或文件路径。命令不接收聊天或模型输入。所有示例为虚构格式，不能据此授权。

## 运行边界

由已验证的个人本机账号或企业独立维护进程执行。只在隔离、加密、访问受限的工作目录准备文件，所有路径为绝对路径，属执行账号所有，目录权限 0700，文件 0600，拒绝软链和多重硬链。输入文件与输出文件均放在仓库之外。输出路径必须尚不存在。退出异常后先查原回执与目标文件，勿覆盖或盲目重试。导出文件是明文，限受控卷内使用，备份和清单由存储层加密。

使用与服务相同的配置，见 [企业部署](../eval/DEPLOY.md)。PGlite 运行时独占存储，先安全停主进程并确认没有未处理事件，再运行 CLI。企业另配 `SG_ADMIN_BINDING` 指向受控身份文件，含 `tenant,space,actor,chat`。企业身份文件和目录由独立运维注入，命令不能自报角色。私聊必须列入目录 `privateChats`。执行账号、启动环境与可访问的密钥必须由公司权限系统隔离，禁止允许普通用户自行修改环境或身份文件。CLI 本身不是登录系统。

每个请求给 `action`，涉及项目给 `project`。下表中注明确认的动作另给 `confirm` 等于动作原名、`evidence` 为可独立复核的授权或证据号。人工批准须先在组织系统完成。回执、请求摘要、审批号、操作员与时间记入受控审计库，不保存输入原文到普通日志。

## 素材、反馈与项目

```json
{
  "action": "asset-add", "confirm": "asset-add", "evidence": "fixture-permit",
  "file": "/approved/example.png", "sha256": "填写该文件的64位十六进制摘要",
  "title": "示例开放日", "source": "授权编号", "scope": "private", "minor": false,
  "rights": {"store":true,"view":true,"edit":true,"commercial":false,"publish":false,"sourceExport":false,"model":false,"media":false},
  "tags": ["竖版", "蓝绿色"]
}
```

|动作|输入、权限和结果|
|---|---|
|`asset-add` 确认|负责人指定来源、标题、授权、是否含未成年人及摘要。限 32 MiB 内单帧 PNG、JPEG、WebP，最多 4000 万像素。`scope` 取 private、project、space。`expires` 是毫秒时间戳，缺省无单独过期日，仅适用于许可允许的期限。原件与清元数据图分存，后者进入视觉索引，返回 `id,rev,sha256`。|
|`asset-list`|负责人给 `out`，列当前可见素材的 ID、版本、权利和期限。|
|`asset-rights` 确认|负责人给 `id,ifRev,rights`，可给 `expires`。整组替换许可，未给的选项视为关闭，索引与资产同事务修改。`view,store` 为保留前提。撤销保存或展示时执行删除。`sourceExport` 允许原件导出或源包嵌入，`model,media` 分别指模型、媒体服务处理，均不代替出域许可。未成年人另需 `minors:true` 和对应用途证据。|
|`asset-export` 确认|负责人给 `id,out`。核源文件导出许可及过期时间，优先取经摘要验证的原件。|
|`asset-delete` 确认|负责人给 `id,ifRev`，永久删除素材、原件、转换图和关联索引，生成墓碑。事先核对依赖作品并处理已复制衍生图、已交付文件和其他受限副本。原批准并不自动涵盖这些副本。|
|`version-audit`|负责人给 `project,out`，导出当前主版、缺失父版和逐版主档摘要，用于对账。|
|`feedback`、`preferences`|给 `out`，前者可按 `version` 查有效意见和更正轨迹，后者查看当前生效偏好。|
|`rate`、`withdraw` 确认|前者 `data` 含 `version,score,reason`，按需给 `feature,direction,scope`。改分须加 `supersedes` 指最近有效事件号，重复提交使用原 `eventId`。撤销给反馈 `id`，只允许本人。|
|`propose`、`review` 确认，`candidates` 查询|提案 `data` 见 [记忆接口](../memory/API.md)。候选查询给 `out`。审核给 `id,decision`，依次 validate、approve、regression、publish，另可 reject 或 rollback。验证与回归归独立 reviewer，批准和发布归 owner，作者不可自审。|
|`directory-sync` 确认|企业已有目录的管理员才可将公司签发、更高 `aclRev` 的完整配置同步到当前空间。账号须在旧、新两版均为管理员。禁止在请求里传成员表。同步后复测离职、换群及存量链接访问。|

### 局部编辑蒙版

`asset-add` 另给 `mask:true` 和允许 `edit,media` 的许可。只收单帧无色彩配置、无旋转的 PNG，最多 1600 万像素、每通道不超过 8 位。**白色修改，黑色保留。** 每个像素必须为不透明纯白或纯黑，且两色都存在。拒绝灰阶、彩色、半透明、完全透明、全白和全黑。清元数据后重新解码逐像素核对，原图单独保存。将返回的 ID 用作 `maskId`，须与底图不同且两者宽高完全一致。最终生成时再次检查权限、尺寸、选区和蒙版外像素，上传蒙版本身不消耗生图额度。

## 受控迁移和灾备

1. `export` 给 `out`，负责人导出当前可见的版本、项目、评价、决定和档案 JSON。媒体另核权导出。`import` 需 admin 和 owner、确认、`file,sha256`，只接收审核过的历史档案数组，每项 `{kind:"archive",id,scope,value:{source,license,owner,...}}`。不得直接导入生效规则、账单或授权。原业务导出不作为可执行导入包。按总数核成功、失败、跳过、待查，记录旧新 ID 映射。整库恢复走下一步。
2. admin 依次执行 `backup`、`safeguards`，分别指定全新 `out`。独立保存两个摘要，删除或换权后必须再取最新保全清单。生产必须独立挂载 `SG_GUARD_DIR`。切勿以旧清单覆盖当前保全目录。
3. 组织账另用 `backup-ledger` 确认且给 `out`。需企业 admin 与 budget 双角色，另由公司独立配置 `SG_LEDGER_AUTH_FILE`，内容为获准托管人的 `[{tenant,space,actor}]`。停写后按同一水位取快照，普通空间快照不含组织账。
4. 新的空空间中执行 `restore` 确认，给 `backup,backupHash,guards,guardsHash`，保全目录必须仍是最新副本。先恢复受托人所在空间与目录，再用同一受托空间 `restore-ledger` 确认并给 `backup,backupHash`，仅能向空组织账恢复。任意摘要、权限、代际或水位不一致立即停用，不允许重置余额。恢复后重放已审计增量并对账。
5. 换钥前做完整可恢复备份。`SG_SECRET_FILE` 指向新钥，`SG_OLD_SECRET_FILE` 指向旧钥，逐空间 `rekey` 确认。组织账由配置了独立名单的受托人处理。重新生成空间和组织账备份及最新清单，再去掉旧钥引用，验证新钥单独重开。旧档依留存制度托管历史钥。

验证用 `node --test studio/admin/*.test.js`。测试仅创建虚构临时库，不读实际账号或飞书配置。命令行调用的真实目录、外部 PostgreSQL、运维权限、独立保全卷和备份容量需在获批现场核验。
