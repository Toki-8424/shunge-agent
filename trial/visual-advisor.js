'use strict';

const galleryWord = /参考|图库|样图|图片库|案例图|素材|配图|样张|图案|图片|照片|灵感|设计案例|海报案例|库里|物料库|背景图|找.{0,10}(?:张.{0,8}图|做背景|当背景|[《“「"])|(?:只看|仅看).{0,8}主题/;
const action = /找|搜|检索|查|看|挑|推荐|匹配|有没有|有无|有哪些|来几|给我|发几|列出|浏览|展示|筛选|看看|提供|先来/;
const changeBatch = /换(?:一|个|下|几|另)?(?:批|组|拨|些|几张)|下一(?:批|组|页)|再来(?:一批|几张)|还有别的|更多参考|再找几张/;
const refine = /排除|不要|不含|不带|不想要|去掉|不要有|只看|只找|只要|仅限|只保留|筛选|收窄|缩小范围|换成|改找|改搜|精确|名字叫|叫做|名为/;
const exact = /[《“「"]([^》”」"]{1,60})[》”」"]/;
const themes = /图书馆|阅览室|操场|运动会|跑步|教学楼|校门|建筑|机器人|科技|实验室|亲子|阅读|开放日|山景|自然|招生|招新|校园|蓝色|蓝白|红色|简约|插画|绿色|暖色|留白|深紫|食堂|走廊|宿舍|校长|雪景|游泳馆|泳池|实拍|航拍|夜景|真实照片/g;

function selectIndex(text) {
    text = text.replace(/^(?:那就|那|我想|我们|我|请|帮我)?先/,'').replace(/(?:来|当|做|作为|当作|用作)(?:个|一张)?参考图?(?:吧|就行)?[，,。！!]?.*$/,'').replace(/[，,](?:记住|先不出稿|不出稿|先别做|是哪张|叫什么).*$/,'');
    const match = /^(?:我想|我|请|帮我)?(?:选择|选中|选|就用|用|要|喜欢|挑|看中|定|按|照着)?\s*(?:参考图?|图片?|图库里?的?)?\s*第?\s*([1-9]\d*|[一二两三四五六七八九十])\s*(?:张|幅|号|个)?(?:参考图?|图片?|样图)?(?:做|吧|就好|那张|的风格|的配色)?[。！!]*$/u.exec(text);
    if (!match) return null;
    return Number(match[1]) || '零一二三四五六七八九十'.indexOf(match[1].replace('两','二'));
}

function createGallery(refs, synthetic) {
    let items = [], query = '', chosen, viewed = false, strictQuery = false;
    const seen = new Set();
    function reset() { items = []; chosen = undefined; query = ''; viewed = strictQuery = false; seen.clear(); }
    function set(list, filter = '', strict = false) {
        strictQuery = strict;
        items = list;
        viewed = true;
        query = filter;
        for (const item of list) seen.add(item.id);
    }
    function list() {
        return items.map((item, i) => `${i+1}. ${item.label}${item.id === chosen?.id ? '（已选）' : ''}${item.matchNote ? ' · 没有精确匹配，' + item.matchNote : ''}`).join('\n');
    }
    function inspect(item) {
        return refs.referencePreview(item,{synthetic});
    }
    function choose(index) {
        const item = items[index-1];
        if (!item) return '没有该编号。请先查看本机图库，再按当前列表编号选图。';
        const preview = inspect(item);
        if (!preview?.palette) return '这张参考已不可用，请重新检索。';
        chosen = item;
        return [`已选第${index}张「${item.label}」。`,preview.analysis?.summary,preview.analysis?.advice,
            `主色 ${preview.palette[0]}。只借鉴色彩和构图，不复制原图。`,preview.analysis?.limitation].filter(Boolean).join('\n');
    }
    async function conversation(raw) {
        const text = raw.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'');
        if (/^已选参考|^(?:我|刚才|我刚才)?选(?:了|中|的)(?:是|的是)?哪(?:一)?张/.test(text)) {
            return chosen ? `已选「${chosen.label}」。` : '目前没有选定参考。';
        }
        if (/偏好|记住|以后|下次|默认|清空|撤销|评分|取消|出稿|交付|历史|项目|复用|复制|授权|版权|商用|来源|原图|精确|名字叫|名为|《|联网|网上|外网|站酷|花瓣|behance|^咨询:|^问顺哥:/i.test(text)) return null;
        const poster = /海报|宣传单|宣传画|招贴|案例|样稿|样例|范例|模板|别[人家].{0,8}怎么设计/.test(text);
        const want = /找|搜|查.{0,6}(?:几张|参考|案例|图)|挑|推荐|参考一下|看看|看下|看一看|看一下|想看|能看|先看|有没有|有没|^有.{0,18}(?:海报|图|照片|案例)吗|展示|发我|给我(?:几|一|两|三|\d)张|来几|发几/.test(text);
        const request = want && (poster || /找图|搜图|参考图|样图|背景图|图片|照片|素材|[几两三四五\d]张.{0,8}图|找.{0,12}做背景/.test(text));
        const more = changeBatch.test(text) || /再给我几张|换些别的图|再看看别的图|还有其他的图/.test(text);
        if ((request || more) && /(?:不用|不要|不必|不想|别|不需要|先不|禁止|暂不)(?:再|去|帮我|给我|继续|先)*(?:找|搜|查|看|换|发|推荐)|假设|假如|比如|举例|如果|转述/.test(text)) return '没有继续找图。';
        if (/尺寸|规格|规范|标准|多大|多宽|比例|物料|设计方向|创意方向|思路|建议|方案|自检|审稿|评价|分析|检查|这张海报|这份海报|怎么写|怎么做|如何设计|该怎么设计|怎么找|去哪找|哪里找|在哪找|怎么搜|怎么选|有什么区别|为什么|推荐.{0,12}(?:配色|颜色|风格|字体|排版|构图)/.test(text)) return null;
        if (/^(?:请|帮我|给我)?(?:写|拟|修改|做|制作|生成|设计|改成|换成)|标题|文案/.test(text) && !/(?:找|搜|看看).{0,18}(?:参考图|案例|样张)/.test(text)) return null;

        const choice = text.match(/^(?:那|就选|就|我|还是|比较|更|最|挺|蛮|很|喜欢|中意|偏爱|看中|觉得|想看|看看|看下|给我看|帮我看看)*第([一二两三四五六七八九十\d]+)张(?:图|参考图)?(?:不错|好看|挺好|更好|怎么样|好在哪儿?|好在哪里|如何|可以吗|的风格|的配色|吧)?[。!?]*$/);
        if (choice && /就选|喜欢|中意|偏爱|看中|觉得|不错|好看|挺好|更好|怎么样|好在哪|如何|可以吗|看|\?/.test(text)) {
            const index = selectIndex('第'+choice[1]+'张');
            const item = items[index-1];
            if (!item) return viewed ? '当前列表没有该编号。' : '还没有参考图列表。你想看什么主题？';
            if (/\?|怎么样|好在哪|如何|可以吗|想看|看看|看下|给我看/.test(text)) {
                const analysis = inspect(item)?.analysis;
                return [`第${index}张「${item.label}」`,analysis?.advice || analysis?.summary].filter(Boolean).join('\n');
            }
            const answer = choose(index);
            return answer.startsWith('已选') ? `已选第${index}张「${item.label}」作本次参考，未出稿。` : answer;
        }
        const keywords = [...new Set(text.match(themes))];
        const refineRequest = viewed && keywords.length && /^(?:我想看|有没有|再来|只看|看看|换点|换个|来点|想要|我想要)/.test(text) && !/做|制作|设计|改成/.test(text);
        if (!request && !refineRequest && !(viewed && more)) return null;
        if (more && viewed && !keywords.length) return browse('换一批');
        if (/不要|不含|不想要|排除|去掉|不带|别用|不喜欢|不看|避开|除了|实拍|真实|原片|同名|完全匹配/.test(text)) return browse('找参考图，'+text);
        if (!poster && !refineRequest) return browse(galleryWord.test(text) ? text : '找参考图，'+text);
        const generic = /^(?:我想|想|先|帮我|给我|麻烦|请|看一看|看看|看下|想看|找|搜|几张|一些|几份|优秀的|好看的|别人的|别人是怎么设计的|海报|设计|案例|参考|模板|样稿|[?,。!])+$/u.test(text);
        const result = await browse('找参考图，'+(keywords.join('') || (generic ? '海报' : text)), true);
        if (!items.length || !result) return '本机图库没有找到匹配的参考。'+(/标题/.test(text)?'标题可放在画面上方留白处，时间单独一行。':'');
        return (poster ? '本机没有可核实的成品案例。以下是构图参考素材，未联网。' : `本机图库找到 ${items.length} 张参考图，未联网。`)+'\n'+list();
    }
    async function browse(text, strict = false) {
        if (/(?:参考|图|素材|海报|案例)/.test(text) && /来源|出处|版权|许可|商用|授权|照搬|直接用|原图|谁的|哪来的/.test(text) && !/^(?:确认|授权)/.test(text)) {
            const index=text.match(/第([1-9一二三四五六七八九])张/)?.[1];
            const entry=index?items[(Number(index)||'零一二三四五六七八九'.indexOf(index))-1]:chosen;
            return (entry?`「${entry.label}」标注来源为${entry.source||'未知'}。`:'请先指定参考图编号。')+'来源标注不代表已获商用授权。只参考构图和配色，不直接复制原图。发布前请核验作者、许可范围、署名要求和肖像权。';
        }
        if (!refs || /联网|网上|外网|网络搜索|记住我的|记下我的|记住我|偏好|以后都|以后默认|忘记|长期记住|下次默认/.test(text)) return null;
        if (/^(?:取消|撤销|清空)(?:刚才的?)?(?:选择|选图|参考图?选择|已选参考图?)[，,。\s]*.*换(?:一)?批/.test(text)) chosen = undefined;
        if (/^(?:请|帮我)?(?:先)?(?:取消|清空|清除|撤销|撤回|放弃|去掉)(?:刚才的?|上次的?|当前的?|已选的?)?(?:参考图?选择|选图|选择|已选参考图?|参考图?|选中的?参考图?)(?:吧|了)?[。！!]*$|^(?:这张|这幅)(?:参考图?)?不要了$/.test(text)) {
            chosen = undefined;
            return '已取消参考选择，当前文案和已有草稿保持不变。';
        }
        if (/(?:不想|不要|不用|先别|不需要|别)(?:再|去|帮我)?(?:找|查|搜|看|选|用|换)/.test(text)) return null;
        if (/(?:选的|选了|选中|用的|挑的|当前参考|刚才那张|刚才的参考|选过|选择的).{0,10}(?:哪张|哪一张|哪幅|哪个|什么|名字|叫啥|第几)|^已选参考/.test(text)) return chosen ? `已选「${chosen.label}」。` : '目前没有选定参考。';
        const next = changeBatch.test(text);
        if (next) strict = strictQuery;
        const narrow = viewed && (refine.test(text) && !/改成|平台|标题|时间|讲者|学校|地点|受众|文案/.test(text) || /^(?:运动|体育|校园|科技|自然|建筑|蓝色|插画|风景|人像|人物)(?:类|相关|主题|风|的|一点|方向|类的)?[。！!]*$/.test(text));
        if (!next && !narrow && !(galleryWord.test(text) && (action.test(text) || refine.test(text) || /^(?:参考图?|图库|本机图库|图册|样图|素材库)$/.test(text)))) return null;
        if (/(?:参考图?|图库|素材|图片).*(?:版权|能商用|能直接用|如何使用|侵权|正当授权)/.test(text)) return null;
        const previous = query;
        const exactName = text.match(exact)?.[1];
        const exclusion = /^(?:再|请|同时|也)?(?:排除|不要|不含|不带|不想要|去掉)/.test(text);
        const cleaned = text.replace(/^(?:请|麻烦|可以|帮我|我想|先|想要|我只想|能否|能不能|能|在|从|去|到|给我|把|咱们|本地|本机|图片库|图库|物料库|素材库|参考库|库)(?:里边|里面|里|中)?/g,'')
            .replace(/(?:物料库|素材库|图库|参考库|库)(?:里边|里面|里|中)?|(?:做|用作|作为|当|作)(?:海报)?背景|照片|(?:只|仅)(?:看|要|找|限|保留)|筛选|缩小范围|收窄|换成|改找|改搜|给我|有没有|有无|能否|几幅|有哪些|列出|浏览|展示|样张|样图|先|之前|方向|备选|示意|先别做|先不做|不要出稿/g,'').trim();
        const filter = next ? previous : narrow && exclusion && previous ? `${previous}，${cleaned}` : cleaned;
        if (!next) seen.clear();
        const options={synthetic,online:false,limit:4,offset:0,excludeIds:next ? [...seen] : []};
        let result = await refs.findReferences({query:filter},options);
        let close='';
        if (!strict && !result.length && !exactName && !/精确|同名|文件名|完全匹配|走廊|食堂|宿舍|泳池|游泳馆|校长|实拍|原片|真实照片/.test(filter)) {
            const parts=filter.split(/[，,。；;！!？?]/);
            const exclude=parts.filter(s=>/不要|不含|不想要|排除|别给|去掉|不带|别用/.test(s));
            const positive=parts.filter(s=>!exclude.includes(s)).join('');
            const key=positive.match(/图书馆|阅览室|运动会|跑步|操场|田径|教学楼|校门|建筑|机器人|实验室|亲子|阅读|开放日|山景|自然/)?.[0] || positive.match(/招生|校园/)?.[0];
            const color=positive.match(/蓝色|蓝白|暖橘|红色|绿色|深紫/)?.[0];
            if (key||color) {
                const q=[key,color,...exclude].filter(Boolean).join('，');
                result=await refs.findReferences({query:q},options);
                if(result.length)close='按主题找到相近素材，仅作构图参考，不代表活动实景。\n';
            }
        }
        const matches = result.filter(item => !next || !seen.has(item.id)).filter(item => !exactName || !/精确|名称|名字|名为|叫做|全名|叫[“「《"]/.test(text) || item.label === exactName);
        if (!matches.length) {
            if (!next) set([], filter, strict);
            return next ? '符合条件的本机参考已看完，没有新一批。可换个主题或放宽限制。' : '本机图库没有找到符合条件的参考图。可试「查图库」「找运动素材」或「找建筑参考图」，也可以提供一张已获授权的本地图片。'+(/标题|排版/.test(text)?'仅作排版建议，主标题在上方留白处左对齐，放大关键词，时间单列一行。未制作成品。':'');
        }
        set(matches,filter,strict);
        return `${close}本机图库找到 ${items.length} 张参考图，未联网。\n${list()}\n回复「选第1张」或「换一批」。不会改动文案和已保存作品。`;
    }
    return {reset,set,list,inspect,choose,browse,conversation,remember(item){chosen=item;},get items(){return items;},get chosen(){return chosen;},get viewed(){return viewed;}};
}

function compare(text) {
    const match = text.match(/(?:方案)?([甲AB])(?:版|方案|图)?[为是：:\s、.]*([^\n]{2,140}?)[，,；;。\s]+(?:方案)?([乙B])(?:版|方案|图)?[为是：:\s、.]*([\s\S]{2,140})/i);
    if (!match || match[1] === match[3] || !/选|比较|对比|哪个|哪个更好|哪种|更适合|更合适|更好|优缺点/.test(text)) return '';
    const score = desc => (desc.match(/醒目|突出|清晰|清楚|留白|简洁|大字|大标题|对比强|高对比|易读|显眼|时间放大|重点|层级分明|一眼/g)||[]).length - (desc.match(/拥挤|小字|密集|满屏|太多|太小|浅色字|看不清|一大段|压住|不突出|字小|小标题|花哨|铺满|弱对比|堆满|遮挡|不清楚/g)||[]).length;
    const delta=score(match[2])-score(match[4].split(/哪|你选|你觉得|怎么选|更适合|帮我选/)[0]);
    if(!delta)return '仅凭描述无法判断哪版更好。请把两版缩到同一手机尺寸，比较标题、时间和入口是否清楚。';
    const winner = delta>0 ? match[1] : match[3];
    return `按文字描述，我建议先用${winner}方案。把两版缩到同一手机缩略图尺寸，比较能否先读出主题、时间和参与入口，再看装饰。若两版都不清楚，先减字再选。`;
}

function practical(text) {
    if (/家长|学生|孩子|长辈|老人/.test(text) && /推荐|哪款|哪种|选什么|什么风格|选哪|哪套|为什么|哪个风格/.test(text) && !/校训/.test(text)) {
        if (/机器人|科技|编程/.test(text)) return '推荐 C 深紫科技风，用机器人或实验器材说明课程内容。给家长看的时间和参与入口用大字高对比，手机缩略图上复查。';
        if (/亲子|幼儿|低年级/.test(text)) return '推荐 B 暖色插画，亲子同行更容易让家长看懂活动内容。时间、地点和报名方式要比装饰醒目。';
        return '推荐 A 蓝白简约风。家长在手机上扫读时，清楚的层级比装饰更重要。先放大主题与时间，保留参与入口，再用真机预览。';
    }
    if (/太挤|长段|[百千]字/.test(text)) return '把长段介绍精简成一句核心卖点，保留活动名、时间和参与入口。详情移到配文或单独的第二张图，别缩小字号硬塞。';
    if (/校训|口号|标语/.test(text) && /开播|时间|日期|几点/.test(text)) return '优先保留开播时间，和主标题放在同一视线范围；校训缩成页脚一行或移到群消息里。缩到家长群小图再看，确保不点开也能读出时间。';
    if (/白字|白色字|白色文字|白标题|字是白/.test(text) && /浅|白底|淡色|看不清/.test(text)) return '保留浅色底，把白字换成深蓝或深灰；若必须用白字，只在文字后加深色实底条，检查最浅处的对比度。';
    if (/预约码|二维码|报名码|扫码/.test(text) && /压|挤|遮|挡|小|重叠|叠字|字/.test(text)) return '把预约码移到独立的白底区域，文字移到码外，不要压住标题或时间。四周留至少四个模块的净空，用另一台手机实扫。';
    if (/方图|正方形|1[:：]1|裁成方|裁方/.test(text)) return '先套 1:1 方框，保住人物脸部和主视觉，再把标题、时间和二维码移进安全区。放不下就补边重排，不要直接拉伸或居中硬裁。';
    if (/减字|字太多|文字太多|字多|文案太长|长文|一大段|压缩文案|太多字|塞不下|文字太长|精简文字/.test(text)) return '先删重复口号和长段介绍，保留一行主题、一行时间地点、一句参与方式。课程细节放群消息或报名页，不靠缩小字号塞满。';
    return '';
}

function designAdvice(text, data, check = () => []) {
    if (/准备哪些|要准备什么|需要哪些信息|要提供什么/.test(text)) return null;
    const opening = compare(text) || practical(text);
    const review = /自审|自检|检查(?:一下|下)?(?:这|我|海报|草稿|版式|设计|作品)|审稿|审一下|帮我审|交付前|检查清单|验收|体检|排查|哪里(?:有问题|需要改)/.test(text) || (data && /检查|核查|有没有.{0,8}(?:重叠|遮挡|越界|错字|漏字)/.test(text));
    const visual = /海报|画面|视觉|配色|颜色|色彩|色调|对比度|饱和度|字体|字号|字重|字距|行距|版式|排版|留白|构图|元素|层级|风格|二维码|图标|标志|logo|品牌|版权|设计|可读性|印刷|出血|分辨率|对齐|标题太|字太|太挤|太花|裁切|照片|图文|背景|主色|素材授权|可商用/i.test(text);
    if (!opening && !review && !(visual && /怎么|如何|为何|为什么|哪些|什么|哪种|有没有|好不好|适合|建议|咨询|讲讲|讲解|原则|技巧|要点|注意|能否|能不能|应该|教我|分析|看不清|太挤|太花|不够|太小|太大|看不懂|显得|好看|[?？]|吗$/.test(text))) return null;
    if (/尺寸规范|物料规范|(?:查|想知道).{0,6}尺寸|标题怎么写|文案怎么写/.test(text)) return null;
    const knowledge = require('./knowledge');
    const issues = review && data ? check() : [];
    const advice = knowledge.designContext(text, 2) || knowledge.designContext('海报', 2);
    const context = data ? `针对「${data.title || data.topic || '当前海报'}」，先保证${data.kind === 'event' ? '时间、地点和参与方式' : '时间、平台和观看方式'}一眼可见。` : '';
    const audit = review ? [data ? issues.length ? `待处理：${issues.join('、')}` : data.style ? '自检未发现缺项、时间格式错误、明显越界、重叠或文字对比度风险。' : '已核对当前字段。选择风格出稿后才能检查文字排版。' : '还没有草稿，以下是交付前检查清单。', manual].join('\n') : '';
    return [opening,context,advice,audit].filter(Boolean).join('\n');
}
const manual = '请人工核对校名、讲者、时间与报名方式的真实性，检查图片与字体授权、品牌规范，并在手机上预览文字、实扫二维码。手动上传的照片内容、遮挡和肖像许可无法自动验证。';
module.exports = { createGallery, selectIndex, designAdvice, compare, manual };
