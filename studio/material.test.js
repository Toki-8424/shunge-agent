'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { material } = require('./material');

test('版面保留原始比例，横向 A4、像素、物理单位转换与出血', async () => {
  assert.equal((await material({ size: 'A4' })).size.aspect, 210 / 297);
  assert.equal((await material({ size: 'A4横版' })).size.width, 297);
  assert.equal((await material({ size: '1080px × 1920px' })).size.aspect, 9 / 16);
  const r = await material({ size: '0.85米 * 340厘米', bleed: 3 });
  assert.equal(r.size.aspect, 0.25);
  assert.equal(r.print.height, 3406);
});

test('无效或缺失单位、立体物料、零尺寸、像素出血均不兜底', async () => {
  for (const size of ['85*340zz', '0×100cm', '20×30', '1m×30px', '100*200*300cm', '5.2×6px']) {
    assert.equal((await material({ size })).ok, false);
  }
  assert.equal((await material({ size: '100×200px', bleed: 1 })).code, 'INVALID_BLEED');
});

test('居中裁切保留面积与损失互补，关键区域受损须阻断', async () => {
  for (const size of ['85x340cm', '1x1m', '16*9mm', '12×1cm']) {
    const { crop: { cropWindow: box, lossRatio } } = await material({ size, ratio: '9:16' });
    assert.ok(Math.abs(box.w * box.h + lossRatio - 1) < 1e-8);
  }
  const r = await material({ size: '85*340cm', ratio: '9:16', regions: [{ x: 0, y: 0, w: 0.1, h: 0.1 }] });
  assert.equal(r.code, 'CLIPPED');
  assert.ok(Math.abs(r.crop.cropWindow.w - 4 / 9) < 1e-8);
});

test('库缺失、无命中和授权命中区分，保留全部七条并提示冲突', async () => {
  const query = '海报';
  assert.equal((await material({ query })).code, 'NO_LIBRARY');
  assert.deepEqual((await material({ query }, { library: [] })).hits, []);
  const library = Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: query, approved: i !== 8,
    expires: i === 7 ? 1 : Date.now() + 60000, source: 'fixture', version: 1, sizeText: i ? 'A3' : 'A4', private: 'private' }));
  const result = await material({ query }, { library });
  assert.equal(result.hits.length, 7);
  assert.equal(result.conflict, true);
  assert.equal(result.hits[0].private, undefined);
});
