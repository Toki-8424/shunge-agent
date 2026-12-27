# 校园海报咨询 · 公开参考索引

2026-12-28 核对下列 9 个公开页面，均返回 HTTP 200。只阅读页面文字，未取图、下载模板或评判未见画面。左列是出处和可复核的内容，右列是本地应用建议。高校目录只证明相应物料类别存在，相关文案、检查顺序和场景调整由本项目整理。

| 公开材料与核对点 | 适用场景与用法 |
| --- | --- |
| [GOV.UK 社交媒体排版](https://brand.design-system.service.gov.uk/typography/social/) 以大小、字重区分标签、标题和正文，讨论左右及居中对齐 | 家长群预览先读主题，再找时间与动作。长说明靠左，短标题可居中。 |
| [开罗美国大学活动传单](https://www.aucegypt.edu/services/editorial-style-guide/poster-template) 列出活动名、讲者、时间、会场与联络信息 | 讲座核对讲者和楼室。改作开放日时，先给适用年级与体验内容，再给预约入口。 |
| [密苏里大学品牌模板目录](https://brand.missouri.edu/brand-visuals/brand-templates/) 列出多种社交尺寸、证书、研究海报、临时标牌、LED 和展架 | 按阅读距离和用途选参考。喜报核奖项，研究展板标数据来源，导视沿路线试走，大屏从最远点试读。 |
| [奥古斯塔大学摄影指南](https://brand.augusta.edu/photography/) 讨论横竖幅、焦点、负空间、干扰标识和拍摄地点限制 | 合影保人脸和动作，文字避开主体。另核对学校授权、肖像范围和隐私。 |
| [W3C 对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum) 解释 WCAG 2.2 AA 1.4.3 | 屏幕普通信息文字至少 4.5:1。大字可按 3:1，参考最终显示的 18 pt 或粗体 14 pt，中文看等效字号。标志等有例外。印刷另看打样。 |
| [W3C 中文排版需求草案](https://www.w3.org/TR/clreq/) 第 6 节列出换行、标点禁则、中西文混排和基线等议题 | 双语标题逐行看标点和断词，保留完整时间段。草案仍在修订，具体约定服从投放地区与学校规范。 |
| [英国国家统计局内容结构指南](https://service-manual.ons.gov.uk/content/writing-for-users/structuring-content) 提倡要点前置、精简和消除重复 | 招生通知先放对象与动作，删套话，保留资格条件。 |
| [DENSO WAVE 码区指南](https://www.qrcode.com/en/howto/code.html/index.html) 标准 QR 码四周各需四模块静区 | 每格若宽 5 像素，每边至少留空 20 像素。以最终显示或印刷尺寸试扫，核对跳转目标。 |
| [科罗拉多州立大学 FastPrint](https://fastprint.colostate.edu/bleed-printing-at-fast-print/) 说明满版印刷、裁切和出血 | 展架或传单先取得承印方规范，再延伸背景，内收关键信息。该校出血尺寸只适用于其服务。 |

## 引用和使用边界

保留原机构、页面名和链接。引用内容以各站声明为准。公开可见不授予复制图片、字体、校徽、模板或整版的权利。复用具体素材前核实许可范围和署名要求。没有原图时只谈方法，没有实测结果时标明待核，不能据此宣称通过审核。

## 离线调用

在项目根目录执行 `node --test trial/knowledge.test.js`。测试覆盖 18 类咨询、来源字段、返回数量和未命中情形，不访问网页或调用模型。

```js
const { searchDesign, designContext } = require('./trial/knowledge');
const hits = searchDesign('招生海报二维码周围留白', 2);
const context = designContext('讲座海报中英排版', 2);
```

第一个接口返回按关键词加权排序的 `{id, title, advice, source, url}` 列表。第二个接口只拼接静态建议及出处，每条一行，可作模型参考。默认最多三条。未命中分别返回空列表和空字符串，通用海报问题可用“海报”取小屏层级建议。关键词检索无法判断否定语义、真实图片质量或授权状态。
