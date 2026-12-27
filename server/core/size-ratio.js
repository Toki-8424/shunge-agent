'use strict';

/**
 * size-ratio · 尺寸文本解析共享叶子（V4-M5 新建，评审 🟡-3 落点）。
 *
 * 职责：把物料清单的尺寸原文（如 "1.2*2.2m"、"85*340cm"、"12000*1000"、"A3"）
 * 解析为宽高比与五比例就近映射——**导入脚本**（scripts/import-material-list.js 的
 * ratio 推断字段）与 **A7 场景适配分析兜底**（defaultRatioMapping，M6 追加）共用
 * 同一实现。纯函数叶子：零依赖（含 node 内置都不需要），两侧可安全 require。
 *
 * 禁止 A7 import scripts/（评审 🟡-3）——共享实现唯一落点即本文件。
 */

/** 内置五比例 → 宽高比数值（与 A6 RATIO_SIZE_PRESETS 键域一致）。 */
const RATIO_ASPECTS = Object.freeze({
    '1:1': 1,
    '16:9': 16 / 9,
    '4:3': 4 / 3,
    '3:4': 3 / 4,
    '9:16': 9 / 16,
});

/** 尺寸分隔符（* × x X 、空格连接的"数字 数字"形态）。 */
// 三维（展陈 400*155*80cm）与带数量后缀（3000*2400*5个）取前两维主立面
const SIZE_SPLIT_RE = /^\s*(\d+(?:\.\d+)?)\s*[*×xX]\s*(\d+(?:\.\d+)?)(?:\s*[*×xX]\s*\d+(?:\.\d+)?\s*\S{0,4})?\s*([a-zA-Z]{0,4})\s*$/;

/** A 系纸型（mm：短边×长边；A 系恒 竖向比例 √2 ≈ 0.707）。 */
const A_SERIES_MM = Object.freeze({
    A3: { w: 297, h: 420 },
    A4: { w: 210, h: 297 },
    A5: { w: 148, h: 210 },
    A6: { w: 105, h: 148 },
});

/** 延展阈值：映射到 16:9 且宽高比 > 16/9 → 横向延展；映射到 9:16 且 < 9/16 → 纵向延展。 */
const EXTEND_HIGH = 16 / 9;
const EXTEND_LOW = 9 / 16;

/** 把数值规整为最短十进制表示（消浮点噪声：20.399999999999999 → '20.4'）。 */
function cleanNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) {
        return String(value);
    }
    const rounded = Math.round(n * 100) / 100;
    return String(rounded);
}

/**
 * 几何最近映射：|ln(aspect) - ln(candidate)| 最小者（比例空间对称）。
 * @param {number} aspect 宽/高（>0）
 * @returns {string} 五比例键之一
 */
function nearestRatio(aspect) {
    let best = '1:1';
    let bestDist = Number.POSITIVE_INFINITY;
    for (const [key, value] of Object.entries(RATIO_ASPECTS)) {
        const dist = Math.abs(Math.log(aspect) - Math.log(value));
        if (dist < bestDist) {
            bestDist = dist;
            best = key;
        }
    }
    return best;
}

/**
 * 解析尺寸原文（纯函数）。
 *
 * 规则：
 *   - "W*H" / "W×H" / "WxH"（可带单位后缀 m/cm/mm；三维 "400*155*80cm" 取前两维主立面）；
 *   - A 系纸型（"A3"/"A4"/"A5"/"A6"，大小写容忍）按标准毫米尺寸换算；
 *   - aspect = 宽/高；aspect ≥ 1 → orientation '横'（表述 "12:1"）；< 1 → '竖'
 *     （表述倒数化 "0.55:1"）；= 1 → '方'（"1:1"）；
 *   - ratio = 五比例就近映射（几何距离）；延展注记：映射 16:9 且 aspect > 16/9 →
 *     extend '横向延展'；映射 9:16 且 aspect < 9/16 → '纵向延展'；否则 ''；
 *   - 无法解析（"/"、空串、自由文本）→ 返回 null（调用方附行号进核对报告）。
 *
 * @param {string} sizeText 尺寸原文（seq 转录原文，不改写）
 * @returns {{ aspect: number, orientation: '横'|'竖'|'方', aspectText: string,
 *             ratio: string, extend: string }|null}
 */
function parseSizeText(sizeText) {
    const raw = typeof sizeText === 'string' ? sizeText.trim() : '';
    if (raw === '' || raw === '/') {
        return null;
    }
    // A 系纸型
    const aKey = raw.toUpperCase().replace(/(\d)\s*纸?$/, '$1').match(/^(A[3-6])$/);
    if (aKey !== null) {
        const dim = A_SERIES_MM[aKey[1]];
        return finishParse(dim.w / dim.h, `${aKey[1]}（${dim.w}×${dim.h}mm）`);
    }
    // W*H 形态
    const m = SIZE_SPLIT_RE.exec(raw);
    if (m !== null) {
        const w = Number(m[1]);
        const h = Number(m[2]);
        if (w > 0 && h > 0) {
            return finishParse(w / h, raw);
        }
    }
    return null;
}

/** 由 aspect 组装解析结果（orientation/就近映射/延展注记）。 */
function finishParse(aspect, sourceText) {
    void sourceText;
    let orientation = '方';
    if (aspect > 1) {
        orientation = '横';
    } else if (aspect < 1) {
        orientation = '竖';
    }
    // aspectText 直写宽高比（w/h；§6.5 "0.55:1（竖）"形态，测试锚点一致）
    const aspectText = `${cleanNumber(aspect)}:1`;
    const ratio = nearestRatio(aspect);
    let extend = '';
    if (ratio === '16:9' && aspect > EXTEND_HIGH) {
        extend = '横向延展';
    } else if (ratio === '9:16' && aspect < EXTEND_LOW) {
        extend = '纵向延展';
    }
    return { aspect, orientation, aspectText, ratio, extend };
}

/**
 * 场景适配分析的本地兜底映射（V4-M6 落点，d11；与导入脚本同一 parseSizeText）。
 * 返回五比例 + 构图方向 + 延展适配说明；无法解析 → 1:1（正方形兜底，附"尺寸无法解析"注记）。
 * @param {string} sizeText 尺寸原文
 * @returns {{ ratio: string, orientation: '横'|'竖'|'方', note: string }}
 */
function defaultRatioMapping(sizeText) {
    const parsed = parseSizeText(sizeText);
    if (parsed === null) {
        return { ratio: '1:1', orientation: '方', note: '尺寸原文无法解析，按正方形概念图兜底' };
    }
    const note = parsed.extend !== ''
        ? `原始比例 ${parsed.aspectText}，生成后需${parsed.extend}适配`
        : '';
    return { ratio: parsed.ratio, orientation: parsed.orientation, note };
}

module.exports = {
    parseSizeText,
    defaultRatioMapping,
    RATIO_ASPECTS,
};
