'use strict';

/**
 * S7 material · 物料适配（数字员工技能层 module-s；封装实施计划 §4-S7）。
 *
 * 职责：物料规范查询（A8 物料库只读服务包装）+ 裁切预案（真实比例 → 豆包常规比例
 * 就近映射 + 居中裁切窗计算）。零 LLM、零路由。
 *
 * 裁切预案规则（三实例验证，封装实施计划 §4-S7 原文）：
 *   - 真实比例 vs 豆包常规比例（1:1/3:4/4:3/9:16/16:9）选最近者（几何距离）；
 *   - 裁切窗「保留中心、损失最小」；
 *   - note 写明提示词配套约束（意象集中中央带/两端干净——为裁切设计）。
 *   三实例：指示牌 0.545 → 9:16 居中裁宽损失 ~3%；羽毛旗 0.25 → 9:16 裁中央竖带
 *   保留 44% 宽；横幅 7.143 → 16:9 裁中央横带保留 25% 高。
 */

const { parseSizeText, RATIO_ASPECTS } = require('../core/size-ratio.js');

/**
 * 构造带 WBE 码的错误对象（C1 契约形状）。
 * @param {string} code WBE_XXX
 * @param {string} message 人类可读中文
 * @param {object=} detail 附带明细
 * @returns {Error & { code: string, detail: object }}
 */
function makeError(code, message, detail) {
    const err = new Error(message);
    /** @type {any} */ (err).code = code;
    /** @type {any} */ (err).detail = detail === undefined ? {} : detail;
    return /** @type {Error & { code: string, detail: object }} */ (err);
}

/** 比例文本 → 数值（RATIO_ASPECTS 键域）。 */
function ratioValue(key) {
    return RATIO_ASPECTS[key];
}

/** 数值规整为最短十进制（消浮点噪声，展示层友好）。 */
function cleanNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
        return String(value);
    }
    return String(Math.round(n * 10000) / 10000);
}

/**
 * 裁切预案（纯函数）：真实比例 vs 豆包常规比例就近映射 + 居中裁切窗。
 *
 * @param {string|number} sizeTextOrAspect 尺寸原文（"1.2*2.2m"）或宽高比数值（0.545）
 * @param {string=} targetGenRatio 强制生成比例（'9:16' 等；缺省 = 就近映射）
 * @returns {{suggestGenRatio: string, aspect: number, aspectText: string,
 *            cropWindow: {x:number, y:number, w:number, h:number}, cropSide: '宽'|'高'|'无',
 *            lossRatio: number, note: string}}
 *     cropWindow 为生成图上的归一化裁切窗（保留中心、损失最小）；lossRatio = 裁掉面积占比
 * @throws {{ code, message, detail }} 尺寸无法解析 / 生成比例非法 → WBE_API_ERROR
 */
function cropPlan(sizeTextOrAspect, targetGenRatio) {
    let aspect = null;
    let aspectText = '';
    let nearest = '';
    if (typeof sizeTextOrAspect === 'number' && Number.isFinite(sizeTextOrAspect) && sizeTextOrAspect > 0) {
        aspect = sizeTextOrAspect;
        aspectText = `${cleanNumber(aspect)}:1`;
        // 数值形态直接算最近比例（与 size-ratio.nearestRatio 同口径）
        let bestDist = Number.POSITIVE_INFINITY;
        for (const [key, value] of Object.entries(RATIO_ASPECTS)) {
            const dist = Math.abs(Math.log(aspect) - Math.log(value));
            if (dist < bestDist) {
                bestDist = dist;
                nearest = key;
            }
        }
    } else {
        const parsed = parseSizeText(typeof sizeTextOrAspect === 'string' ? sizeTextOrAspect : '');
        if (parsed === null) {
            throw makeError('WBE_API_ERROR',
                `无法从尺寸原文解析宽高比：${JSON.stringify(sizeTextOrAspect)}（支持 "W*H" 带单位与 A 系纸型）`);
        }
        aspect = parsed.aspect;
        aspectText = parsed.aspectText;
        nearest = parsed.ratio;
    }
    // 生成比例：显式指定优先（校验键域），否则就近
    let genRatio = nearest;
    if (typeof targetGenRatio === 'string' && targetGenRatio !== '') {
        if (!(targetGenRatio in RATIO_ASPECTS)) {
            throw makeError('WBE_API_ERROR',
                `生成比例 ${targetGenRatio} 不在豆包常规比例内（${Object.keys(RATIO_ASPECTS).join('/')}）`);
        }
        genRatio = targetGenRatio;
    }
    const genAspect = ratioValue(genRatio);

    // 居中裁切窗（保留中心、损失最小）：窄的维度裁、宽的维度满
    let cropWindow = { x: 0, y: 0, w: 1, h: 1 };
    let cropSide = '无';
    let lossRatio = 0;
    if (Math.abs(aspect - genAspect) / genAspect < 1e-9) {
        cropSide = '无';
    } else if (aspect < genAspect) {
        // 真实比生成图更窄 → 裁宽（保中心竖带）
        const w = aspect / genAspect;
        cropWindow = { x: round4((1 - w) / 2), y: 0, w: round4(w), h: 1 };
        cropSide = '宽';
        lossRatio = 1 - w;
    } else {
        // 真实比生成图更宽 → 裁高（保中心横带）
        const h = genAspect / aspect;
        cropWindow = { x: 0, y: round4((1 - h) / 2), w: 1, h: round4(h) };
        cropSide = '高';
        lossRatio = 1 - h;
    }
    const lossPct = Math.round(lossRatio * 1000) / 10;
    let note;
    if (cropSide === '无') {
        note = `比例与 ${genRatio} 一致，无需裁切；生成时构图正常铺满即可`;
    } else {
        const band = cropSide === '宽' ? '中央竖带' : '中央横带';
        const sides = cropSide === '宽' ? '左右两端' : '上下两端';
        note = `按 ${genRatio} 生成后居中裁切至 ${aspectText}（裁${cropSide}，损失约 ${lossPct}%）。`
            + `提示词配套约束：构图意象集中于${band}，${sides}保持干净背景以便裁切。`;
    }
    return { suggestGenRatio: genRatio, aspect, aspectText, cropWindow, cropSide, lossRatio, note };
}

/** 4 位小数规整。 */
function round4(v) {
    return Math.round(v * 10000) / 10000;
}

/**
 * 单条物料规范卡文本（多行，飞书消息可直接发送）。
 * @param {object} hit lookupMaterial 命中条目
 * @param {number} index 序号
 * @returns {string} 卡片文本
 */
function formatMaterialCard(hit, index) {
    const lines = [`【${index}. ${hit.name}】`];
    if (hit.detail) {
        lines.push(hit.detail);
    }
    const dims = [];
    if (hit.sizeText) {
        dims.push(`尺寸：${hit.sizeText}`);
    }
    if (hit.ratio || hit.orientation) {
        dims.push(`比例：${hit.ratioAspect || '—'}（${hit.orientation || '—'}）→ 生成 ${hit.ratio || '—'}`);
    }
    if (dims.length > 0) {
        lines.push(dims.join(' ｜ '));
    }
    if (hit.quantity || hit.unit) {
        lines.push(`数量：${hit.quantity}${hit.unit}`);
    }
    if (Array.isArray(hit.craft) && hit.craft.length > 0) {
        lines.push(`工艺：${hit.craft.join('、')}`);
    }
    if (Array.isArray(hit.designTags) && hit.designTags.length > 0) {
        lines.push(`设计类：${hit.designTags.join('、')}`);
    }
    lines.push(`编号：${hit.id}${hit.categoryId ? `（分区 ${hit.categoryId}）` : ''}`);
    return lines.join('\n');
}

/**
 * 物料规范查询（S7 主入口）：包装 A8 materialLibrary.search。
 *
 * @param {string} keyword 关键词（name/detail/sizeText 子串，大小写不敏感）
 * @param {{materialLibrary?: {search: Function}}} deps 物料库依赖（index.js 缺省装配）
 * @returns {Promise<{ok: boolean, hits: Array<object>, card: string|null,
 *            code?: string, message?: string}>}
 *     hits = {id, name, detail, sizeText, quantity, unit, craft, ratio, ratioAspect,
 *             orientation, designTags, ratioNote, categoryId}；card = 规范卡文本（前 5 条）
 */
async function lookupMaterial(keyword, deps) {
    const d = deps !== null && typeof deps === 'object' ? deps : {};
    if (typeof keyword !== 'string' || keyword.trim() === '') {
        return { ok: false, hits: [], card: null, code: 'WBE_API_ERROR', message: '缺少查询关键词' };
    }
    const library = d.materialLibrary !== null && typeof d.materialLibrary === 'object' ? d.materialLibrary : null;
    if (library === null || typeof library.search !== 'function') {
        return { ok: false, hits: [], card: null, code: 'WBE_API_ERROR', message: '缺少 deps.materialLibrary（未装配且无法按 paths 构造）' };
    }
    let raw = [];
    try {
        raw = await library.search(keyword.trim());
    } catch (err) {
        // A8 数据包缺失/损坏 → WBE_LIBRARY_INVALID 同口径透传
        const code = err !== null && typeof err === 'object' && typeof err.code === 'string' ? err.code : 'WBE_LIBRARY_INVALID';
        return { ok: false, hits: [], card: null, code, message: err instanceof Error ? err.message : String(err) };
    }
    const hits = raw.map(({ categoryId, item }) => ({
        id: item.id,
        name: item.name,
        detail: item.detail,
        sizeText: item.sizeText,
        quantity: item.quantity,
        unit: item.unit,
        craft: Array.isArray(item.craft) ? item.craft : undefined,
        ratio: item.ratio,
        ratioAspect: item.ratioAspect,
        orientation: item.orientation,
        designTags: Array.isArray(item.designTags) ? item.designTags : undefined,
        ratioNote: item.ratioNote,
        noDesign: item.noDesign === true,
        categoryId,
    }));
    // 规范卡：全部命中计数 + 前 5 条明细（消息体可控）
    let card = null;
    if (hits.length > 0) {
        const head = hits.length > 1 ? `（共 ${hits.length} 条命中，列前 5 条）\n\n` : '';
        card = head + hits.slice(0, 5).map((hit, index) => formatMaterialCard(hit, index + 1)).join('\n\n');
    }
    return { ok: true, hits, card };
}

module.exports = {
    cropPlan,
    lookupMaterial,
    formatMaterialCard,
};
