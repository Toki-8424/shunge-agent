'use strict';

// U04: exact width/height and normalized centre crop. No provider ratio snapping.
const paper = [[841,1189],[594,841],[420,594],[297,420],[210,297],[148,210],[105,148]];
const units = { mm: 1, cm: 10, m: 1000, px: 1, 毫米: 1, 厘米: 10, 米: 1000, 像素: 1 };
const pixel = u => u === 'px' || u === '像素';
const normalize = x => x.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const failure = (code, message) => ({ ok: false, code, message });
const positive = v => Number.isFinite(v) && v > 0 && v <= 1e8;

function parseSize(raw) {
  if (typeof raw !== 'string' || raw.length > 100) return failure('INVALID_SIZE', '请给成品宽×高及单位。');
  const size = normalize(raw);
  const a = /^a([0-6])纸?(横版?|竖版?)?$/.exec(size);
  let width, height, unit;
  if (a) {
    [width, height] = paper[+a[1]];
    if (a[2]?.startsWith('横')) [width, height] = [height, width];
    unit = 'mm';
  } else {
    const axes = size.replace(/px/g, '').split(/[x×*]/);
    if (axes.length === 3) return failure('THREE_DIMENSIONS', '含第三个尺寸，请确认需要设计哪个展开面及其宽高。');
    const m = /^(\d+(?:\.\d+)?)([a-z\p{Script=Han}]*)[x×*](\d+(?:\.\d+)?)([a-z\p{Script=Han}]*)$/u.exec(size);
    if (!m) return failure('INVALID_SIZE', '请给成品宽×高及单位。');
    const u = m[2] || m[4], v = m[4] || m[2];
    if (!u || !Object.hasOwn(units, u) || !Object.hasOwn(units, v) || pixel(u) !== pixel(v)) {
      return failure('INVALID_UNIT', '请确认单位，可用毫米、厘米、米或像素，像素不能直接与物理尺寸混算。');
    }
    width = +m[1] * units[u]; height = +m[3] * units[v]; unit = pixel(u) ? 'px' : 'mm';
  }
  if (![width, height].every(positive) || (unit === 'px' && ![width, height].every(Number.isInteger))) {
    return failure('INVALID_SIZE', '宽高须为有效正数，像素用整数。');
  }
  return { width, height, unit, aspect: width / height, orientation: width > height ? '横' : width < height ? '竖' : '方' };
}

function cropPlan(size, ratio, regions) {
  const pair = typeof ratio === 'string' && /^(\d+(?:\.\d+)?)[/:](\d+(?:\.\d+)?)$/.exec(normalize(ratio));
  const source = pair && +pair[1] > 0 && +pair[2] > 0 ? +pair[1] / +pair[2] : ratio;
  if (!positive(source)) return failure('INVALID_RATIO', '请指定原图宽高比，例如 16:9。');
  const w = Math.min(1, size.aspect / source), h = Math.min(1, source / size.aspect);
  const x = (1 - w) / 2, y = (1 - h) / 2;
  if (!Array.isArray(regions) || regions.some(r => !r || ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
      r.x < 0 || r.y < 0 || !positive(r.w) || !positive(r.h) || r.x + r.w > 1 || r.y + r.h > 1)) {
    return failure('INVALID_REGION', '关键区域必须位于原图内并以 0–1 表示。');
  }
  const clipped = regions.map((r, i) => r.x < x || r.y < y || r.x + r.w > x + w || r.y + r.h > y + h ? i : -1).filter(i => i !== -1);
  const lossRatio = 1 - w * h;
  return { cropWindow: { x, y, w, h }, lossRatio, clipped,
    note: clipped.length ? '会裁掉关键内容，请调整构图或留边。' : lossRatio ? '居中裁切建议，出稿前复核人脸、文字和二维码安全区。' : '无需裁切。' };
}

// U05: inject already scoped catalogue data. Never read local settings or return raw rows.
async function material({ query, size, ratio, regions = [], bleed } = {}, { library } = {}) {
  const result = { ok: true };
  if (!Array.isArray(regions)) return failure('INVALID_REGION', '关键区域应为数组。');
  if (query != null) {
    if (typeof query !== 'string' || !query.trim() || query.length > 200) return failure('INVALID_QUERY', '请给物料名称。');
    if (!Array.isArray(library)) {
      if (!size) return failure('NO_LIBRARY', '没有接入获准物料库，可提供尺寸单独计算。');
      result.catalogue = 'NO_LIBRARY';
    } else {
      const now = Date.now();
      result.hits = library.filter(r => r?.approved === true && Number.isSafeInteger(r.expires) && r.expires > now &&
        [r.id, r.name, r.source, r.sizeText].every(x => typeof x === 'string' && x.trim()) &&
        (Number.isSafeInteger(r.version) || (typeof r.version === 'string' && r.version.trim())) &&
        normalize(r.name).includes(normalize(query))).map(r => ({
        id: r.id, name: r.name, source: r.source, version: r.version, expires: r.expires,
        size: parseSize(r.sizeText), craft: Array.isArray(r.craft) ? r.craft.filter(x => typeof x === 'string') : [],
      }));
      result.conflict = new Set(result.hits.map(h => JSON.stringify([h.size, h.craft]))).size > 1;
      if (result.conflict) result.message = '候选规格不同，请负责人确认用途和版本。';
      if (!size && result.hits.length === 1) result.size = result.hits[0].size;
    }
  }
  if (size != null) result.size = parseSize(size);
  if (result.size?.ok === false) return { ...result, ...result.size };
  if (!result.size && (query == null || ratio != null || bleed != null || regions.length)) return failure('SIZE_REQUIRED', '请确认成品尺寸。');
  if (bleed != null) {
    if (result.size.unit !== 'mm' || !Number.isFinite(bleed) || bleed < 0) return failure('INVALID_BLEED', '印刷出血须按单边毫米提供。');
    result.print = { unit: 'mm', bleed, width: result.size.width + 2 * bleed, height: result.size.height + 2 * bleed };
  }
  if (ratio != null) {
    const target = result.print ? { aspect: result.print.width / result.print.height } : result.size;
    result.crop = cropPlan(target, ratio, regions);
    if (result.crop.ok === false) return result.crop;
    if (result.crop.clipped.length) return { ...result, ...failure('CLIPPED', result.crop.note) };
  } else if (regions.length) return failure('RATIO_REQUIRED', '核对原图关键区域需要原图比例。');
  return result;
}

module.exports = { material };
