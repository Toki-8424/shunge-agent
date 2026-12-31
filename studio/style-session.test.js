'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decideStyle } = require('./style-session');
const { getStyle } = require('./style-catalog');

const ask = (text, state = {}, hasDocument = false) => decideStyle({
  text, session: state.session, preferences: state.preferences, hasDocument
});
const brief = '帮我做一张星河小学春季开放日海报，4月2日，操场';
const draft = { session: { styleId: 's1', brief }, preferences: { lastStyleId: 's1' } };

test('老师一句话看三款，选序号按实际展示顺序，原话保留', () => {
  const list = ask(brief);
  assert.equal(list.action, 'show');
  assert.equal(list.unsolicited, true);
  assert.deepEqual([...list.options].sort(), ['s1', 's2', 's3']);
  for (const id of list.options) assert.ok(list.reply.includes(getStyle(id).name));
  const reordered = { session: { ...list.session, options: ['s3', 's1', 's2'] } };
  for (const text of ['第二个', '就用第二种吧', '2', '选第2款', '我要第二个', '用2号']) {
    const choice = ask(text, reordered);
    assert.equal(choice?.styleId, 's1', text);
    assert.equal(choice.action, 'apply');
    assert.equal(choice.brief, brief);
    assert.equal(choice.newProject, true);
  }
  assert.equal(ask('第四个', list).action, 'clarify');
  assert.equal(ask('第二个'), null);
  assert.equal(ask('第二张', list), null);
  assert.equal(ask('这个', draft, true), null);
  assert.equal(ask('太花了'), null);
});

test('直接点名、代选与指代，缺少主题时先追问', () => {
  const list = ask(brief);
  for (const text of ['替我选', '你来选吧', '就用推荐的']) assert.equal(ask(text, list)?.styleId, list.options[0]);
  assert.equal(ask('刚才那个', list).action, 'clarify');
  assert.equal(ask('刚才那个', draft, true).styleId, 's1');
  assert.equal(ask('用上次那个', draft, true).styleId, 's1');
  assert.equal(ask('上次', draft, true).styleId, 's1');
  assert.equal(ask('上次那个').action, 'clarify');
  assert.equal(ask('用蓝白书卷做读书节海报').styleId, 's3');
  assert.equal(ask('用S2', list).styleId, 's2');
  const browsing = ask('有什么风格可以选？');
  assert.equal(browsing.unsolicited, false);
  const wait = ask('第二个', browsing);
  assert.equal(wait.action, 'clarify');
  assert.equal(ask('星河读书节', wait).styleId, browsing.options[1]);
});

test('拒绝单款可重选，拒绝所有预设可自由创作，也能取消', () => {
  const list = ask(brief);
  const declined = ask('不要第二个', list);
  assert.equal(declined.action, 'show');
  assert.ok(!declined.options.includes(list.options[1]));
  for (const text of ['自由创作', '不用模板', '请自由发挥']) {
    const choice = ask(text, list);
    assert.equal(choice.styleId, 'free');
    assert.equal(choice.brief, brief);
  }
  const cancelled = ask('先不做了', list);
  assert.equal(cancelled.action, 'feedback');
  assert.ok(!cancelled.session.pending);
  assert.equal(ask('取消'), null);
});

test('老师的复合表达区分选择、补充、追问和否定', () => {
  const list = ask(brief);
  const pick = ask('第二个挺好，就按这个来。', list);
  assert.equal(pick.action, 'apply');
  assert.equal(pick.styleId, list.options[1]);
  assert.equal(pick.preferences.scores[pick.styleId], 1);
  assert.equal(ask('我想要上次那个感觉。', { ...draft, preferences: { lastStyleId: 's3' } }, true).styleId, 's3');
  assert.equal(ask('有没有我们品牌部以前常用的那种风格？').action, 'show');
  assert.equal(ask('你帮我挑一个最合适的吧。', list).styleId, list.options[0]);
  const more = ask('第二个吧，学校叫星河实验学校，4月10日早上9点', list);
  assert.equal(more.styleId, list.options[1]);
  assert.ok(more.brief.startsWith(brief));
  assert.match(more.brief, /学校叫星河实验学校，4月10日早上9点/);
  for (const text of ['不要换风格', '不要自由发挥', '不用了', '都不要', '第二个可以吗？', '深蓝叠浪怎么样？']) {
    assert.notEqual(ask(text, list)?.action, 'apply', text);
  }
  assert.equal(ask('只把标题改为「深蓝叠浪」', draft, true), null);
  assert.equal(ask('做一张发布会海报').action, 'show');
  assert.equal(ask('帮我改海报', draft, true), null);
  assert.equal(ask('帮忙找海报'), null);
});

test('招生口语区别选定、色调评价和希望微调', () => {
  const list = ask('顺哥，帮我做个招生海报呗。');
  assert.equal(ask('第二个就行', list).styleId, list.options[1]);
  const evaluation = ask('第二个太暗了', list);
  assert.equal(evaluation.action, 'feedback');
  assert.equal(evaluation.preferences.scores[list.options[1]], -1);
  const change = ask('第二个再亮点', list);
  assert.equal(change.action, 'clarify');
  assert.match(change.reply, /再亮点/);
  assert.equal(change.session.adjustment.id, list.options[1]);
  assert.match(ask('自由创作', change).brief, /招生海报.*\n.*再亮点/s);
  assert.equal(ask('按原样做', change).styleId, list.options[1]);
  assert.equal(ask('第二行再亮点', list), null);
});

test('拒绝、疑问、比较都不得替老师选定或改稿', () => {
  const list = ask(brief);
  const existing = ask('第一个', list);
  for (const [state, hasDocument] of [[list, false], [existing, true]]) {
    for (const text of [
      '别替我选', '我不想选第二个', '第一种，还是第二种', '先不要换一种感觉', '不想换风格',
      '别改成第三种风格', '有没有第二种风格', '第二种风格和第三种风格有什么不同', '不要用上次那个',
      '不要自由发挥', '要不要换成深蓝叠浪？', '上次那个吗', '第二个，还是选第一个？',
      '我不想用深蓝叠浪', '不考虑深蓝叠浪', '还是先别做第二种风格', '不想要第二种风格',
      '想知道第二种风格是什么样', '上次那个叫什么名字', '先不画，第二种风格', '我不需要深蓝叠浪',
      '第二种风格还是海天光弧', '第一种和第二种哪个好', '我没让你选风格',
      '谁让你选风格的', '不是让你选风格', '谁叫你选的', '谁要你替我选', '哪有让你选',
      '不是叫你帮我选', '又擅自替我选', '不该让你选', '这话的意思是你选风格', '我说让你选了吗'
    ]) {
      const answer = ask(text, state, hasDocument);
      assert.ok(['clarify', 'feedback'].includes(answer?.action), text);
      assert.deepEqual(answer.session, state.session, text);
      assert.deepEqual(answer.preferences, state.preferences, text);
    }
  }
});

test('换风格沿用原稿，独立的新主题走新项目，局部修改交还原流程', () => {
  for (const text of ['换一种感觉', '换成深蓝叠浪，内容不变', '用蓝白书卷']) {
    const choice = ask(text, draft, true);
    assert.equal(choice.action, 'apply');
    assert.notEqual(choice.styleId, 's1');
    assert.equal(choice.brief, brief);
    assert.equal(choice.newProject, false);
  }
  assert.equal(ask('风格保持不变', draft, true).session.styleId, 's1');
  const next = ask('另做一张毕业季海报', draft, true);
  const choice = ask('第一个', next, true);
  assert.equal(choice.newProject, true);
  assert.equal(choice.brief, '另做一张毕业季海报');
});

test('反馈有界，不修改原始输入，不串用其他人的偏好', () => {
  const state = structuredClone(draft);
  state.preferences.scores = { s1: 4 };
  const copy = structuredClone(state);
  const liked = ask('喜欢这个风格', state, true);
  assert.equal(liked.action, 'feedback');
  assert.equal(ask('很喜欢', liked, true).preferences.scores.s1, 5);
  assert.equal(ask('不喜欢这个风格', liked, true).preferences.scores.s1, 4);
  const privateChoice = ask('看看风格', { preferences: { scores: { s3: 5 } } });
  assert.equal(privateChoice.options[0], 's3');
  assert.doesNotMatch(privateChoice.reply, /好评|评分|之前|偏好/);
  assert.equal(ask('上次那个').action, 'clarify');
  assert.deepEqual(state, copy);
});

test('检索、旧指令、局部修改和无关聊天不被风格规则接管', () => {
  for (const state of [draft, ask(brief)]) {
    for (const text of ['', '你好', '找三张招生直播海报', '找站酷开放日海报参考', '第三张呢', '画张海报怎么做', '打开编辑器', '审稿', '查版本', '只改标题颜色', '保留风格，只把日期改成周五', '第二个标题改成蓝色', '第二张图换掉', '我喜欢数学', '我想知道今天几号', '项目列表']) {
      assert.equal(ask(text, state, true), null, text);
    }
  }
});
